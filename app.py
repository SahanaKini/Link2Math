# backend/app.py
import os
import base64
import tempfile
import traceback
from io import BytesIO
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from PIL import Image

# Globals for model and import error message
latex_model = None
latex_import_error = None

# Try to import and instantiate pix2tex (LatexOCR). If it fails, record the error.
try:
    from pix2tex.cli import LatexOCR
    # instantiate the model (this may download weights the first time)
    try:
        latex_model = LatexOCR()
        print("[INFO] pix2tex LatexOCR loaded successfully.")
    except Exception as inst_e:
        latex_model = None
        latex_import_error = f"Failed to instantiate LatexOCR: {inst_e}"
        print("[WARN] latex_model instantiation failed:", latex_import_error)
        traceback.print_exc()
except Exception as imp_e:
    latex_model = None
    latex_import_error = f"pix2tex import failed: {imp_e}"
    print("[WARN] pix2tex import failed:", latex_import_error)
    traceback.print_exc()

app = Flask(__name__, static_folder="../frontend", static_url_path="/")

# Directory to save received cropped images
SAVE_DIR = os.path.join(os.path.dirname(__file__), "saved_crops")
os.makedirs(SAVE_DIR, exist_ok=True)

@app.route("/")
def index():
    # serve frontend/index.html
    return app.send_static_file("index.html")

@app.route("/health")
def health():
    """
    Health endpoint to check if pix2tex is available.
    Returns JSON: {"pix2tex_available": bool, "import_error": "...optional..."}
    """
    status = {"pix2tex_available": latex_model is not None}
    if latex_model is None and latex_import_error:
        status["import_error"] = latex_import_error
    return jsonify(status), 200

def infer_latex_from_pil(img_pil):
    """
    Attempt inference using several strategies.
    Returns (latex_string_or_None, debug_list).
    """
    debug = []
    if latex_model is None:
        debug.append("latex_model is None; pix2tex not available.")
        if latex_import_error:
            debug.append(f"import_error: {latex_import_error}")
        return None, debug

    # Method 1: direct call with PIL image
    try:
        debug.append("Method1: calling latex_model(img_pil)")
        res = latex_model(img_pil)
        debug.append(f"Method1 returned type {type(res)}")
        if isinstance(res, (list, tuple)):
            res = " ".join(res)
        res = (res or "").strip()
        debug.append(f"Method1 result length: {len(res)}")
        if res:
            return res, debug
    except Exception as e:
        debug.append(f"Method1 raised exception: {repr(e)}")
        debug.append(traceback.format_exc())

    # Method 2: save PIL to temp file and call model with file path
    try:
        fd, tmp_path = tempfile.mkstemp(suffix=".png")
        os.close(fd)
        img_pil.save(tmp_path)
        debug.append(f"Method2: saved temp file {tmp_path}")
        try:
            debug.append("Method2: calling latex_model(tmp_path)")
            res2 = latex_model(tmp_path)
            debug.append(f"Method2 returned type {type(res2)}")
            if isinstance(res2, (list, tuple)):
                res2 = " ".join(res2)
            res2 = (res2 or "").strip()
            debug.append(f"Method2 result length: {len(res2)}")
            # cleanup temp file
            try:
                os.remove(tmp_path)
            except Exception:
                pass
            if res2:
                return res2, debug
        except Exception as e2:
            debug.append(f"Method2 inner call exception: {repr(e2)}")
            debug.append(traceback.format_exc())
            try:
                os.remove(tmp_path)
            except Exception:
                pass
    except Exception as save_e:
        debug.append(f"Method2 saving temp file failed: {repr(save_e)}")
        debug.append(traceback.format_exc())

    # No result
    debug.append("All inference methods exhausted; no LaTeX produced.")
    return None, debug

@app.route("/upload_cropped", methods=["POST"])
def upload_cropped():
    """
    Expects JSON:
      { "imageBase64": "data:image/png;base64,......" }
    Returns JSON with fields:
      ok: bool
      filename: saved filename
      path: path to saved image (frontend can open)
      latex: optional latex string
      debug: list of debug messages (very helpful for troubleshooting)
      model_import_error: optional import error summary (if applicable)
    """
    data = request.get_json(silent=True)
    if not data or "imageBase64" not in data:
        return jsonify({
            "ok": False,
            "error": "No image provided (missing imageBase64 in JSON)",
            "debug": ["No imageBase64 key in request JSON"]
        }), 400

    img_b64 = data["imageBase64"]
    if "," in img_b64:
        # strip data URL header if present
        _, img_b64 = img_b64.split(",", 1)

    try:
        img_bytes = base64.b64decode(img_b64)
        img = Image.open(BytesIO(img_bytes)).convert("RGB")
    except Exception as e:
        tb = traceback.format_exc()
        return jsonify({
            "ok": False,
            "error": f"Invalid image data: {e}",
            "debug": [tb]
        }), 400

    # Save the image to disk
    ts = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    filename = f"crop_{ts}.png"
    saved_path = os.path.join(SAVE_DIR, filename)
    try:
        img.save(saved_path)
    except Exception as e:
        return jsonify({
            "ok": False,
            "error": f"Failed to save image: {e}",
            "debug": [traceback.format_exc()]
        }), 500

    debug = [f"Saved image to {saved_path}"]

    # Attempt inference
    latex = None
    try:
        latex, infer_debug = infer_latex_from_pil(img)
        debug.extend(infer_debug)
        if latex:
            debug.append(f"Final latex length: {len(latex)}")
        else:
            debug.append("Inference completed but produced no latex.")
    except Exception as e:
        debug.append(f"Inference raised exception: {repr(e)}")
        debug.append(traceback.format_exc())

    resp = {
        "ok": True,
        "filename": filename,
        "path": f"/saved/{filename}",
        "debug": debug
    }
    if latex:
        resp["latex"] = latex
    if latex_model is None and latex_import_error:
        resp["model_import_error"] = latex_import_error

    return jsonify(resp), 200

@app.route("/saved/<filename>")
def get_saved(filename):
    # Return saved image (so frontend can preview saved file if needed)
    return send_from_directory(SAVE_DIR, filename)

if __name__ == "__main__":
    # Use debug=True only during development
    app.run(host="0.0.0.0", port=5000, debug=True, threaded=True)
