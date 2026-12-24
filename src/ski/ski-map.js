/* The trail map in the corner: the whole mountain from above, front at the bottom like a
   resort piste map -- the five trails in their colours winding down to the village, forest,
   the lift, and you. Painted once into an offscreen canvas; each frame only blits it, draws
   the trail you're on a little bolder, and puts the dots on top. */
import { clamp } from '../core/math.js';
import { SKI, SIDES, TRAILS, END, TRAIN } from './tuning.js';
import { terrainAt, centrePoint, trailLen, endCentre, endHalf, endLine, END_Z0, trackX } from './terrain.js';

// framed on the trails, not the whole disc of the map: (0, CZ) at the centre, R to the rim
const MAP = { bg: null, size: 360, cv: null, ctx: null }, MAP_CZ = 285, MAP_R = 690;

function tracePath(x, pts, scale){
  x.beginPath();
  pts.forEach((p, i) => { if(i) x.lineTo(p[0]*scale, p[1]*scale); else x.moveTo(p[0]*scale, p[1]*scale); });
}

function buildMap(Mtn, canvas){
  const N = MAP.size, R = MAP_R;
  const bg = document.createElement('canvas');
  bg.width = bg.height = N;
  const x = bg.getContext('2d');
  const img = x.createImageData(N, N);
  for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
    const wx = (i/(N - 1)*2 - 1)*R, wz = (j/(N - 1)*2 - 1)*R + MAP_CZ;
    const r = Math.hypot(wx, wz - MAP_CZ);
    const o = (j*N + i)*4;
    if(r > R){ img.data[o + 3] = 0; continue; }
    const e = 8;
    const gx = (terrainAt(Mtn.G, wx + e, wz) - terrainAt(Mtn.G, wx - e, wz))/(2*e);
    const gz = (terrainAt(Mtn.G, wx, wz + e) - terrainAt(Mtn.G, wx, wz - e))/(2*e);
    const shade = clamp(0.88 + (-gx*0.6 - gz*0.4)*0.9, 0.55, 1.08);
    const c = [226, 236, 247];
    img.data[o] = clamp(c[0]*shade, 0, 255);
    img.data[o + 1] = clamp(c[1]*shade, 0, 255);
    img.data[o + 2] = clamp(c[2]*shade, 0, 255);
    img.data[o + 3] = 235;
  }
  x.putImageData(img, 0, 0);
  const P = (wx, wz) => [(wx/R*0.5 + 0.5)*(N - 1), ((wz - MAP_CZ)/R*0.5 + 0.5)*(N - 1)];
  // forest
  x.fillStyle = 'rgba(60,120,90,0.4)';
  for(const o of Mtn.obstacles){
    if(o.kind !== 'tree') continue;
    const [px, py] = P(o.x, o.z);
    x.fillRect(px - 0.8, py - 0.8, 1.7, 1.7);
  }
  // the lift
  x.strokeStyle = 'rgba(40,44,54,0.75)'; x.lineWidth = 1.4; x.setLineDash([4, 3]);
  for(const L of Mtn.lifts){
    const a = P(L.a.x, L.a.z), b = P(L.b.x, L.b.z);
    x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke();
  }
  x.setLineDash([]);
  // trails: hardest last, so the black is on top where they cross
  MAP.paths = TRAILS.map((sd, i) => {
    const pts = [];
    for(let s = 0; s <= trailLen(i); s += 12){ const c = centrePoint(i, s); pts.push([c.x/R*0.5 + 0.5, (c.z - MAP_CZ)/R*0.5 + 0.5]); }
    return pts;
  });
  for(const i of [4, 0, 1, 3, 2]){
    const sd = SIDES[i];
    for(const [w, col] of [[7, 'rgba(255,255,255,0.9)'], [4, sd.key === 'black' ? '#111' : sd.color]]){
      x.strokeStyle = col; x.lineWidth = w; x.lineJoin = 'round';
      if(sd.wild && w === 4) x.setLineDash([7, 4]);
      tracePath(x, MAP.paths[i], N - 1); x.stroke(); x.setLineDash([]);
    }
  }
  // summit and finish
  const c0 = P(0, 0);
  x.fillStyle = 'rgba(255,255,255,0.75)'; x.strokeStyle = 'rgba(255,122,42,0.95)'; x.lineWidth = 2;
  x.beginPath(); x.arc(c0[0], c0[1], SKI.plateauR/R*0.5*(N - 1), 0, Math.PI*2); x.fill(); x.stroke();
  const f = P(0, SKI.finishZ);
  x.fillStyle = '#ff8f2d'; x.fillRect(f[0] - 15, f[1] - 2.5, 30, 5);
  x.font = 'bold 14px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  TRAILS.forEach((sd, i) => {
    const c = centrePoint(i, trailLen(i)*[0.62, 0.3, 0.22, 0.45, 0.35][i]);
    const [px, py] = P(c.x, c.z);
    x.fillStyle = 'rgba(255,255,255,0.95)';
    x.beginPath(); x.arc(px, py, 9, 0, Math.PI*2); x.fill();
    x.fillStyle = sd.key === 'black' ? '#111' : sd.color;
    x.fillText(sd.sym, px, py + 1);
  });
  // outline
  x.strokeStyle = 'rgba(40,60,90,0.6)'; x.lineWidth = 2;
  x.beginPath(); x.arc((N - 1)/2, (N - 1)/2, (N - 1)/2 - 1, 0, Math.PI*2); x.stroke();
  MAP.bg = bg;
  MAP.cv = canvas;
  MAP.ctx = canvas.getContext('2d');
}

function drawMap(S, skierColor){
  if(!MAP.ctx) return;
  const cv = MAP.cv, x = MAP.ctx;
  const W = cv.width, H = cv.height;
  x.clearRect(0, 0, W, H);
  if(S.zone === END){ drawEndMap(S, skierColor); return; }
  x.drawImage(MAP.bg, 0, 0, W, H);
  const px2 = W/180;                                // overlay sizes are in 180-px units; the canvas is sharper
  const R = MAP_R;
  const P = (wx, wz) => {                          // anything off the map sits on its rim
    let u = wx/R, v = (wz - MAP_CZ)/R;
    const q = Math.hypot(u, v);
    if(q > 0.95){ u *= 0.95/q; v *= 0.95/q; }
    return [(u*0.5 + 0.5)*W, (v*0.5 + 0.5)*H];
  };
  // the trail you're on, bolder
  if(S.zone >= 0){
    const sd = SIDES[S.zone];
    for(const [w, col] of [[11, '#ffffff'], [7, sd.key === 'black' ? '#111' : sd.color]]){ x.strokeStyle = col; x.lineWidth = w; x.lineJoin = 'round'; tracePath(x, MAP.paths[S.zone], W); x.stroke(); }
  }
  const d = S.dog, k = S.skier;
  const [kx, ky] = P(k.x, k.z), [dx, dy] = P(d.x, d.z);
  const solo = S.mode === 'solo';
  if(!solo){ x.strokeStyle = '#ff7a1a'; x.lineWidth = 1.5*px2; x.beginPath(); x.moveTo(kx, ky); x.lineTo(dx, dy); x.stroke(); }
  for(const a of S.wild.list){
    if(a.state === 'caught' || a.state === 'treed') continue;
    const [ax, ay] = P(a.x, a.z);
    x.fillStyle = a.kind === 'wolf' || a.kind === 'bigfoot' ? '#d0202a' : '#8a5a2e';
    x.beginPath(); x.arc(ax, ay, a.kind === 'wolf' || a.kind === 'bigfoot' ? 3.8*px2 : 2.2*px2, 0, Math.PI*2); x.fill();
  }
  // the train, and a beat on it while there's a present to bring
  {
    const [gx, gy] = P(TRAIN.x, S.train.z + TRAIN.wagonAt);
    if(S.cargo){ x.fillStyle = '#ffd23f'; x.beginPath(); x.arc(gx, gy, 8*px2 + Math.sin(performance.now()/200)*2*px2, 0, Math.PI*2); x.fill(); }
    x.font = `${11*px2}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = '#1d2b45'; x.fillText('🚂', gx, gy);
  }
  x.fillStyle = skierColor || '#e2453f';
  x.strokeStyle = '#fff'; x.lineWidth = 2;
  if(!solo){ x.beginPath(); x.arc(kx, ky, 4*px2, 0, Math.PI*2); x.fill(); x.stroke(); }
  // the pup: an arrow pointing where it's running
  x.save();
  x.translate(dx, dy);
  x.rotate(Math.atan2(Math.cos(d.yaw), Math.sin(d.yaw)));
  x.scale(px2, px2);
  x.fillStyle = '#ffb020'; x.strokeStyle = '#3a2a10'; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(8, 0); x.lineTo(-5, 5); x.lineTo(-2, 0); x.lineTo(-5, -5); x.closePath();
  x.fill(); x.stroke();
  x.restore();
}

/* There's no map of the endless valley. What you get is a look a little way down it: the next
   260 m, its thickets and jumps, and any Bigfoot that's about. Down the valley is down. */
function drawEndMap(S, skierColor){
  const x = MAP.ctx, W = MAP.cv.width, R = W/2, d = S.dog, k = S.skier, px2 = W/180;
  const s0 = d.z - END_Z0, sc = W/340, cx = endCentre(s0 + 60);
  const P = (wx, wz) => [R + (wx - cx)*sc, W*0.2 + (wz - d.z)*sc];
  x.save();
  x.beginPath(); x.arc(R, R, R - 2, 0, Math.PI*2); x.clip();
  x.fillStyle = '#8fa6c8'; x.fillRect(0, 0, W, W);
  x.fillStyle = '#eef3fb'; x.beginPath();
  for(let s = s0 - 80; s <= s0 + 290; s += 8){ const p = P(endCentre(s) - endHalf(s), s + END_Z0); x.lineTo(p[0], p[1]); }
  for(let s = s0 + 290; s >= s0 - 80; s -= 8){ const p = P(endCentre(s) + endHalf(s), s + END_Z0); x.lineTo(p[0], p[1]); }
  x.fill();
  x.strokeStyle = 'rgba(138,63,208,0.55)'; x.lineWidth = 2*px2; x.setLineDash([6, 6]); x.beginPath();
  for(let s = s0; s <= s0 + 290; s += 8){ const c = centrePoint(END, s), o = endLine(s), p = P(c.x + c.px*o, c.z + c.pz*o); x.lineTo(p[0], p[1]); }
  x.stroke(); x.setLineDash([]);
  x.fillStyle = 'rgba(40,90,60,0.6)';
  for(const C of S.M.end.chunks.values()) for(const o of C.obstacles){ const p = P(o.x, o.z); x.fillRect(p[0] - 2, p[1] - 2, 4, 4); }
  for(const a of S.wild.list){
    if(a.state === 'caught' || a.state === 'treed') continue;
    const p = P(a.x, a.z), big = a.kind === 'bigfoot';
    x.fillStyle = big ? '#d0202a' : '#8a5a2e';
    x.beginPath(); x.arc(p[0], p[1], (big ? 5 : 2.2)*px2, 0, Math.PI*2); x.fill();
  }
  // the railway, and the train on it
  x.strokeStyle = '#5b3a22'; x.lineWidth = 2.5*px2; x.setLineDash([3*px2, 2*px2]); x.beginPath();
  for(let s = s0 - 80; s <= Math.min(s0 + 290, TRAIN.end - END_Z0); s += 10){ const p = P(trackX(s + END_Z0), s + END_Z0); x.lineTo(p[0], p[1]); }
  x.stroke(); x.setLineDash([]);
  {
    x.strokeStyle = '#c8322f'; x.lineWidth = 5*px2; x.beginPath();
    for(const o of [0, TRAIN.len]){ const p = P(trackX(S.train.z + o), S.train.z + o); x.lineTo(p[0], p[1]); }
    x.stroke();
  }
  if(S.ride) for(const f of S.ride.m.foes) if(f.state !== 'tumble'){ const p = P(f.x, f.z); x.fillStyle = f.gift ? '#ffd23f' : '#d0202a'; x.beginPath(); x.arc(p[0], p[1], 5*px2, 0, Math.PI*2); x.fill(); }
  { const p = P(trackX(TRAIN.home) + 24, TRAIN.home); x.font = `${16*px2}px system-ui, sans-serif`; x.textAlign = 'center'; x.fillText('🏠', p[0], p[1]); }
  if(S.mode !== 'solo'){ const p = P(k.x, k.z); x.fillStyle = skierColor || '#e2453f'; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(p[0], p[1], 4*px2, 0, Math.PI*2); x.fill(); x.stroke(); }
  const q = P(d.x, d.z);
  x.translate(q[0], q[1]); x.rotate(Math.atan2(Math.cos(d.yaw), Math.sin(d.yaw))); x.scale(px2, px2);
  x.fillStyle = '#ffb020'; x.strokeStyle = '#3a2a10'; x.lineWidth = 1.5;
  x.beginPath(); x.moveTo(8, 0); x.lineTo(-5, 5); x.lineTo(-2, 0); x.lineTo(-5, -5); x.closePath(); x.fill(); x.stroke();
  x.restore();
  x.strokeStyle = '#6a2fb0'; x.lineWidth = 4; x.beginPath(); x.arc(R, R, R - 2, 0, Math.PI*2); x.stroke();
}

export { buildMap, drawMap };
