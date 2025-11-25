from PIL import Image
import traceback
try:
    from pix2tex.cli import LatexOCR
    model = LatexOCR()
    print("Loaded pix2tex model OK")
    img = Image.new("RGB", (100, 30), color="white")
    try:
        res = model(img)
        print("Inference returned:", repr(res))
    except Exception as e:
        print("Inference call failed:", e)
        traceback.print_exc()
except Exception as e:
    print("Failed to import or load pix2tex:", e)
    traceback.print_exc()
