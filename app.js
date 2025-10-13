// Privacy Masker by SWC
const fileInput = document.getElementById('fileInput');
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const placeholder = document.getElementById('placeholder');
const exportBtn = document.getElementById('exportBtn');
const clearBtn = document.getElementById('clearBtn');
const undoBtn = document.getElementById('undoBtn');
const zoom = document.getElementById('zoom');
const zoomHint = document.getElementById('zoomHint');
const effectSelect = document.getElementById('effectSelect');
const intensity = document.getElementById('intensity');
const intensityHint = document.getElementById('intensityHint');

let mode = 'draw'; // draw or move
let image = null;
let imgNaturalW = 0, imgNaturalH = 0;
let view = { x: 0, y: 0, scale: 1 };
let isPanning = false;
let panStart = { x: 0, y: 0 };
let drawing = false;
let startPt = null;
let annotations = []; // {x,y,w,h,effect,intensity}
let history = [];

document.querySelectorAll('input[name="mode"]').forEach(r => {
  r.addEventListener('change', e => {
    mode = e.target.value;
  });
});

function updateIntensityHint(){
  const eff = effectSelect.value;
  const v = +intensity.value;
  if(eff === 'blur') intensityHint.textContent = `Blur ${v}px`;
  else if(eff === 'pixelate') intensityHint.textContent = `Pixel size ${v}px`;
  else intensityHint.textContent = `Solid block strength ${v}`;
}
updateIntensityHint();
intensity.addEventListener('input', updateIntensityHint);
effectSelect.addEventListener('change', updateIntensityHint);

zoom.addEventListener('input', () => {
  const s = +zoom.value / 100;
  const prev = view.scale;
  // Zoom towards centre
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  view.x = cx - (cx - view.x) * (s / prev);
  view.y = cy - (cy - view.y) * (s / prev);
  view.scale = s;
  zoomHint.textContent = `${zoom.value} percent`;
  render();
});

fileInput.addEventListener('change', async e => {
  const file = e.target.files[0];
  if(!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    image = img;
    imgNaturalW = img.naturalWidth;
    imgNaturalH = img.naturalHeight;
    // Fit image into canvas
    const maxW = 1280, maxH = 720;
    const ratio = Math.min(maxW / imgNaturalW, maxH / imgNaturalH, 1);
    canvas.width = Math.round(imgNaturalW * ratio);
    canvas.height = Math.round(imgNaturalH * ratio);
    view = { x: 0, y: 0, scale: 1 };
    zoom.value = 100;
    zoomHint.textContent = `100 percent`;
    annotations = [];
    history = [];
    placeholder.style.display = 'none';
    render();
  };
  img.src = url;
});

// Mouse helpers
function toImageSpace(clientX, clientY){
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left);
  const y = (clientY - rect.top);
  // Inverse transform
  const ix = (x - view.x) / view.scale;
  const iy = (y - view.y) / view.scale;
  return { x: ix, y: iy };
}

canvas.addEventListener('mousedown', e => {
  if(!image) return;
  const spaceHeld = e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.button === 1 || e.buttons === 4 || e.buttons === 2 || e.buttons === 5;
  if(mode === 'move' || spaceHeld){
    isPanning = true;
    panStart = { x: e.clientX - view.x, y: e.clientY - view.y };
    canvas.style.cursor = 'grabbing';
  } else {
    drawing = true;
    startPt = toImageSpace(e.clientX, e.clientY);
  }
});

window.addEventListener('mousemove', e => {
  if(!image) return;
  if(isPanning){
    view.x = e.clientX - panStart.x;
    view.y = e.clientY - panStart.y;
    render();
  } else if(drawing){
    render();
    const cur = toImageSpace(e.clientX, e.clientY);
    drawSelection(startPt, cur);
  }
});

window.addEventListener('mouseup', e => {
  if(isPanning){
    isPanning = false;
    canvas.style.cursor = 'default';
    return;
  }
  if(drawing){
    drawing = false;
    const endPt = toImageSpace(e.clientX, e.clientY);
    const x = Math.min(startPt.x, endPt.x);
    const y = Math.min(startPt.y, endPt.y);
    const w = Math.abs(endPt.x - startPt.x);
    const h = Math.abs(endPt.y - startPt.y);
    if(w > 3 && h > 3){
      pushHistory();
      annotations.push({ x, y, w, h, effect: effectSelect.value, intensity: +intensity.value });
      render();
    }
  }
});

function pushHistory(){
  history.push(JSON.stringify(annotations));
  if(history.length > 50) history.shift();
}

undoBtn.addEventListener('click', () => {
  if(history.length){
    annotations = JSON.parse(history.pop());
    render();
  }
});

clearBtn.addEventListener('click', () => {
  if(!annotations.length) return;
  pushHistory();
  annotations = [];
  render();
});

function render(){
  if(!image){
    ctx.clearRect(0,0,canvas.width, canvas.height);
    return;
  }
  ctx.save();
  ctx.clearRect(0,0,canvas.width, canvas.height);
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);
  // Base image
  ctx.filter = 'none';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  // Apply annotations
  for(const a of annotations){
    applyEffect(a);
  }
  ctx.restore();
}

function applyEffect(a){
  if(a.effect === 'blur'){
    const r = a.intensity;
    // Clip region then draw blurred source
    ctx.save();
    ctx.beginPath();
    ctx.rect(a.x, a.y, a.w, a.h);
    ctx.clip();
    ctx.filter = `blur(${r}px)`;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  } else if(a.effect === 'pixelate'){
    const size = Math.max(2, a.intensity);
    // Sample area into a small offscreen canvas then scale up
    const sx = a.x, sy = a.y, sw = a.w, sh = a.h;
    if(sw <= 0 || sh <= 0) return;
    const temp = document.createElement('canvas');
    const tctx = temp.getContext('2d');
    temp.width = Math.max(1, Math.round(sw / size));
    temp.height = Math.max(1, Math.round(sh / size));
    // Draw the region scaled down
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(image, sx, sy, sw, sh, 0, 0, temp.width, temp.height);
    // Draw it back scaled up with smoothing off
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(temp, 0, 0, temp.width, temp.height, sx, sy, sw, sh);
    ctx.restore();
  } else {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillRect(a.x, a.y, a.w, a.h);
    ctx.restore();
  }
}

function drawSelection(a, b){
  // Draw current frame then overlay selection
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);

  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.abs(b.x - a.x);
  const h = Math.abs(b.y - a.y);

  ctx.strokeStyle = '#00e1ff';
  ctx.lineWidth = 2;
  ctx.setLineDash([6,4]);
  ctx.strokeRect(x, y, w, h);

  // Badge
  const label = effectSelect.value === 'blur' ? `Blur ${intensity.value}px`
               : effectSelect.value === 'pixelate' ? `Pixel ${intensity.value}px`
               : `Solid`;
  const pad = 6;
  const textW = ctx.measureText(label).width;
  const bx = x;
  const by = y - 26;
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.fillRect(bx, by, textW + pad*2, 22);
  ctx.strokeRect(bx, by, textW + pad*2, 22);
  ctx.fillStyle = '#fff';
  ctx.fillText(label, bx + pad, by + 15);

  ctx.restore();
}

exportBtn.addEventListener('click', () => {
  if(!image) return;
  // Render to an output canvas at current canvas resolution.
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const octx = out.getContext('2d');
  octx.drawImage(image, 0, 0, out.width, out.height);
  // Apply annotations in order
  for(const a of annotations){
    // replicate applyEffect but writing to octx
    if(a.effect === 'blur'){
      octx.save();
      octx.beginPath();
      octx.rect(a.x, a.y, a.w, a.h);
      octx.clip();
      octx.filter = `blur(${a.intensity}px)`;
      octx.drawImage(image, 0, 0, out.width, out.height);
      octx.restore();
    } else if(a.effect === 'pixelate'){
      const size = Math.max(2, a.intensity);
      const sx = a.x, sy = a.y, sw = a.w, sh = a.h;
      if(sw <= 0 || sh <= 0) continue;
      const temp = document.createElement('canvas');
      const tctx = temp.getContext('2d');
      temp.width = Math.max(1, Math.round(sw / size));
      temp.height = Math.max(1, Math.round(sh / size));
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(image, sx, sy, sw, sh, 0, 0, temp.width, temp.height);
      octx.imageSmoothingEnabled = false;
      octx.drawImage(temp, 0, 0, temp.width, temp.height, sx, sy, sw, sh);
      octx.imageSmoothingEnabled = true;
    } else {
      octx.fillStyle = 'rgba(0,0,0,0.9)';
      octx.fillRect(a.x, a.y, a.w, a.h);
    }
  }
  const link = document.createElement('a');
  link.download = 'privacy-masked.png';
  link.href = out.toDataURL('image/png');
  link.click();
});

// Keyboard shortcuts
window.addEventListener('keydown', e => {
  if(e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)){ undoBtn.click(); }
});

// Allow drag and drop
const canvasWrap = document.getElementById('canvasWrap');
canvasWrap.addEventListener('dragover', e => { e.preventDefault(); });
canvasWrap.addEventListener('drop', e => {
  e.preventDefault();
  if(e.dataTransfer.files && e.dataTransfer.files[0]){
    fileInput.files = e.dataTransfer.files;
    const evt = new Event('change'); fileInput.dispatchEvent(evt);
  }
});
