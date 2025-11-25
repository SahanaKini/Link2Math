// frontend/app.js  (REPLACE your existing app.js with this)

const fileInput = document.getElementById('fileInput');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const previewContainer = document.getElementById('previewContainer');
const uploadBtn = document.getElementById('uploadCroppedBtn');
const statusEl = document.getElementById('status');
const latexOutput = document.getElementById('latexOutput');
const copyBtn = document.getElementById('copyLatexBtn');

let img = new Image();
let isDragging = false;
let startCanvasX = 0, startCanvasY = 0;
let curCanvasX = 0, curCanvasY = 0;
let scale = 1; // image -> canvas scale (canvas pixels = img.width * scale)

function clearAndDrawImage() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (img && img.src) {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
}

fileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  img = new Image();
  img.onload = () => {
    // Keep responsive layout but compute canvas internal pixel size.
    const maxDisplayWidth = 800;
    let displayWidth = img.width;
    if (displayWidth > maxDisplayWidth) {
      scale = maxDisplayWidth / img.width;
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
    } else {
      scale = 1;
      canvas.width = img.width;
      canvas.height = img.height;
    }
    // Remove any inline CSS that could force a different pixel aspect (leave responsive CSS)
    // Draw
    clearAndDrawImage();

    previewContainer.innerHTML = "";
    latexOutput.value = "";
    copyBtn.disabled = true;
    uploadBtn.disabled = true;
    statusEl.innerText = "";
  };
  img.src = url;
});

// Helper: convert a mouse event to canvas coordinates (account for CSS scaling)
function getCanvasCoordsFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  // CSS-to-canvas scale factors
  const cssToCanvasX = canvas.width / rect.width;
  const cssToCanvasY = canvas.height / rect.height;
  const xDisplay = e.clientX - rect.left;
  const yDisplay = e.clientY - rect.top;
  const xCanvas = xDisplay * cssToCanvasX;
  const yCanvas = yDisplay * cssToCanvasY;
  return { xCanvas, yCanvas };
}

canvas.addEventListener('mousedown', (e) => {
  if (!img || !img.src) return;
  isDragging = true;
  const p = getCanvasCoordsFromEvent(e);
  startCanvasX = p.xCanvas;
  startCanvasY = p.yCanvas;
  curCanvasX = p.xCanvas;
  curCanvasY = p.yCanvas;
});

canvas.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const p = getCanvasCoordsFromEvent(e);
  curCanvasX = p.xCanvas;
  curCanvasY = p.yCanvas;

  // redraw image then rectangle
  clearAndDrawImage();
  const x = Math.min(startCanvasX, curCanvasX);
  const y = Math.min(startCanvasY, curCanvasY);
  const w = Math.abs(curCanvasX - startCanvasX);
  const h = Math.abs(curCanvasY - startCanvasY);

  ctx.save();
  ctx.strokeStyle = 'red';
  ctx.lineWidth = 2;
  ctx.setLineDash([6]);
  ctx.strokeRect(x, y, w, h);
  ctx.restore();
});

canvas.addEventListener('mouseup', (e) => {
  if (!isDragging) return;
  isDragging = false;
  const p = getCanvasCoordsFromEvent(e);
  curCanvasX = p.xCanvas;
  curCanvasY = p.yCanvas;

  // normalize rectangle in canvas pixel coordinates
  const x = Math.min(startCanvasX, curCanvasX);
  const y = Math.min(startCanvasY, curCanvasY);
  const w = Math.abs(curCanvasX - startCanvasX);
  const h = Math.abs(curCanvasY - startCanvasY);

  // small selection guard (in canvas pixels). 5 is fine; adjust if you like.
  if (w < 5 || h < 5) {
    statusEl.innerText = "Selection too small. Try again.";
    uploadBtn.disabled = true;
    return;
  }

  // Convert canvas coordinates back to original image coordinates:
  // canvas.width = img.width * scale  => originalImageX = canvasX / scale
  const sx = Math.round(x / scale);
  const sy = Math.round(y / scale);
  const sw = Math.round(w / scale);
  const sh = Math.round(h / scale);

  // create an offscreen canvas at original crop resolution
  const off = document.createElement('canvas');
  off.width = sw;
  off.height = sh;
  const offCtx = off.getContext('2d');
  // draw from original image (use original image pixel coords)
  offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  const dataUrl = off.toDataURL('image/png');
  previewContainer.innerHTML = `<img src="${dataUrl}" alt="crop" />`;
  statusEl.innerText = "Crop ready. You can upload it.";
  uploadBtn.disabled = false;
  uploadBtn.dataset.cropped = dataUrl;
});

// Also handle mouseleave as cancel-of-drag
canvas.addEventListener('mouseleave', (e) => {
  if (isDragging) {
    isDragging = false;
    clearAndDrawImage();
  }
});

// Upload cropped image to backend (same as your existing code)
uploadBtn.addEventListener('click', async () => {
  const dataUrl = uploadBtn.dataset.cropped;
  if (!dataUrl) return;
  statusEl.innerText = "Uploading...";
  try {
    const res = await fetch('/upload_cropped', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ imageBase64: dataUrl })
    });
    const j = await res.json();
    console.log("upload_cropped response:", j); // helpful for debugging
    if (j.ok) {
      statusEl.innerText = `Saved as ${j.filename}`;
      latexOutput.value = j.latex || "";
      copyBtn.disabled = !j.latex;
      previewContainer.innerHTML += `<div><a href="${j.path}" target="_blank">Open saved file</a></div>`;
      // show debug if provided (optional)
      if (j.debug) {
        console.log("Server debug:", j.debug);
      }
    } else {
      statusEl.innerText = `Upload error: ${j.error || 'unknown'}`;
      latexOutput.value = "";
      copyBtn.disabled = true;
      if (j.debug) console.log("Server debug:", j.debug);
    }
  } catch (err) {
    console.error(err);
    statusEl.innerText = `Upload failed: ${err.message}`;
    latexOutput.value = "";
    copyBtn.disabled = true;
  }
});

copyBtn.addEventListener('click', async () => {
  if (!latexOutput.value) return;
  try {
    await navigator.clipboard.writeText(latexOutput.value);
    statusEl.innerText = "LaTeX copied";
  } catch (err) {
    statusEl.innerText = "Copy failed";
  }
});
