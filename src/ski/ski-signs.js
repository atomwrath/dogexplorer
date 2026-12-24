/* Signs, the way a real ski area does them: every trail has its difficulty mark (green circle,
   blue square, black diamond; two black diamonds on orange for the ungroomed backcountry), its
   name in white on its own colour, and where trails meet, an arrow for each that points the way
   it really goes. Yellow diamonds are warnings. terrain.js decides where they stand. */
import { M, toon } from '../core/materials.js';
import { SIDES } from './tuning.js';
import { terrainAt } from './terrain.js';

const GRADE = { green: 'EASIEST', blueW: 'MORE DIFFICULT', blueE: 'MORE DIFFICULT', black: 'MOST DIFFICULT', back: 'EXPERTS · UNGROOMED' };
const PAINT = { green: '#12833f', blueW: '#1757b0', blueE: '#1757b0', black: '#17181d', back: '#c8501a' };
const SIGN_TEX = new Map();
const FONT = 'system-ui, -apple-system, sans-serif';

/* the difficulty mark, r = half its size */
function drawMark(x, key, cx, cy, r){
  const dia = (a, q) => { x.beginPath(); x.moveTo(a, cy - q*1.18); x.lineTo(a + q*0.86, cy); x.lineTo(a, cy + q*1.18); x.lineTo(a - q*0.86, cy); x.closePath(); x.fill(); };
  if(key === 'green'){ x.fillStyle = '#17a34a'; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); }
  else if(key === 'black'){ x.fillStyle = '#0d0e12'; dia(cx, r); }
  else if(key === 'back'){ x.fillStyle = '#0d0e12'; dia(cx - r*0.52, r*0.78); dia(cx + r*0.52, r*0.78); }
  else{ x.fillStyle = '#1f6fe0'; x.fillRect(cx - r*0.88, cy - r*0.88, r*1.76, r*1.76); }
}
/* a fat arrow; ang in the game's sense: 0 straight on, + to the left */
function drawArrow(x, cx, cy, r, ang){
  x.save(); x.translate(cx, cy); x.rotate(-ang); x.fillStyle = '#ffffff';
  x.beginPath(); x.moveTo(0, -r); x.lineTo(r*0.78, -r*0.08); x.lineTo(r*0.3, -r*0.08); x.lineTo(r*0.3, r); x.lineTo(-r*0.3, r); x.lineTo(-r*0.3, -r*0.08); x.lineTo(-r*0.78, -r*0.08); x.closePath(); x.fill();
  x.restore();
}
function rounded(x, a, b, w, h, r){ x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
/* rows: [{ side, ang, ang2, sub }] -- one plank each */
function trailSign(rows, W, H){
  const key = JSON.stringify([rows, W, H]);
  if(SIGN_TEX.has(key)) return SIGN_TEX.get(key);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H*rows.length;
  const x = cv.getContext('2d');
  rows.forEach((q, i) => {
    const sd = SIDES[q.side], y = i*H, m = H*0.5;
    x.fillStyle = '#ffffff'; x.fillRect(0, y, W, H);
    x.fillStyle = PAINT[sd.key]; rounded(x, H*0.05, y + H*0.05, W - H*0.1, H*0.9, H*0.12); x.fill();
    x.fillStyle = '#ffffff'; rounded(x, H*0.14, y + H*0.14, H*0.72, H*0.72, H*0.1); x.fill();
    drawMark(x, sd.key, m, y + m, H*0.28);
    let right = W - H*0.2;
    for(const a of [q.ang2, q.ang]) if(a != null){ drawArrow(x, right - H*0.33, y + m, H*0.33, a); right -= H*0.76; }
    const left = H*1.02, room = right - left;
    x.fillStyle = '#ffffff'; x.textAlign = 'left'; x.textBaseline = 'middle';
    x.font = `800 ${Math.round(H*0.4)}px ${FONT}`;
    x.fillText(sd.name, left, y + H*0.4, room);
    x.font = `700 ${Math.round(H*0.2)}px ${FONT}`;
    x.fillText(q.sub || GRADE[sd.key], left, y + H*0.74, room);
  });
  const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  SIGN_TEX.set(key, t);
  return t;
}
function warnSign(kind){
  if(SIGN_TEX.has(kind)) return SIGN_TEX.get(kind);
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d');
  x.fillStyle = '#16171b'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#ffc917'; rounded(x, 9, 9, 238, 238, 22); x.fill();
  // drawn square; the board hangs from a corner, so turn the picture back
  x.translate(128, 128); x.rotate(-Math.PI/4); x.fillStyle = x.strokeStyle = '#16171b'; x.lineWidth = 15; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath();
  if(kind === 'narrow'){ x.moveTo(-62, -62); x.lineTo(-20, -14); x.lineTo(-20, 46); x.moveTo(62, -62); x.lineTo(20, -14); x.lineTo(20, 46); }
  else{ x.moveTo(-74, 42); x.lineTo(-18, 42); x.lineTo(46, -34); x.moveTo(46, -34); x.lineTo(14, -30); x.moveTo(46, -34); x.lineTo(44, 0); }
  x.stroke();
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `900 32px ${FONT}`; x.fillText(kind === 'narrow' ? 'NARROW' : 'UPHILL', 0, 84);
  const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  SIGN_TEX.set(kind, t);
  return t;
}

function buildSigns(root, Mtn){
  const wood = toon('#6b4a32'), snow = toon('#f6f9ff'), post = new THREE.CylinderGeometry(0.07, 0.08, 1, 6);
  for(const s of Mtn.signs){
    const g = new THREE.Group();
    g.position.set(s.x, terrainAt(Mtn.G, s.x, s.z), s.z);
    g.rotation.y = s.yaw + Math.PI;                       // facing whoever is coming down to it
    if(s.warn){
      const p = M(post, wood, false); p.scale.y = 2.2; p.position.y = 1.1;
      const face = new THREE.MeshBasicMaterial({ map: warnSign(s.warn) });
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 0.06), [wood, wood, wood, wood, face, wood]);
      b.rotation.z = Math.PI/4; b.position.set(0, 2.55, 0.08);
      g.add(p, b);
    }else{
      const w = s.w || 4, rowH = w*160/900, n = s.rows.length, h = rowH*n, base = s.low ? 1 : 1.5;
      const face = new THREE.MeshBasicMaterial({ map: trailSign(s.rows, 900, 160) });
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.09), [wood, wood, wood, wood, face, wood]);
      b.position.set(0, base + h/2, 0.1); b.castShadow = true;
      const cap = M(new THREE.BoxGeometry(w + 0.16, 0.12, 0.3), snow, false); cap.position.set(0, base + h + 0.05, 0.05);
      g.add(b, cap);
      for(const sx of [-1, 1]){ const p = M(post, wood, false); p.scale.set(1.3, base + h + 0.7, 1.3); p.position.set(sx*w*0.36, (base + h)/2 - 0.3, 0); g.add(p); }
    }
    root.add(g);
  }
}

export { GRADE, PAINT, trailSign, buildSigns };
