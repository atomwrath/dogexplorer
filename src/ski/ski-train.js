/* Draws the Present Express: the line (a stretch at a time, on trestles where the ground
   falls away), the train and what's in its wagon, the smoke, and what there is to see from
   the back of it -- log cabins, and the light going from day through sunset
   to a night of stars and northern lights and round again. Where things ARE comes from train.js. */
import { clamp, lerp, mulberry32 } from '../core/math.js';
import { scene, sun, hemi } from '../core/render.js';
import { M, toon } from '../core/materials.js';
import { TRAIN, MISSION } from './tuning.js';
import { trackAt, terrainAt } from './terrain.js';
import { trainPoint, presentKey } from './train.js';
import { SCN, mergeGeos, mt, privateToon, textTexture } from './ski-scene.js';
import { giftMesh } from './figures.js';
import { missionAt } from './mission.js';

const TR = { cars: null, gifts: [], count: -1, puffs: [], nextPuff: 0, puffAcc: 0, wagon: null, mood: [1, 0, 0], mat: null };

/* ------------------------------------------------------------------ the line */
function beam(B, a, b, w, h, col){
  // a box from a to b, w wide and h deep, its top along the line a-b
  let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const L = Math.hypot(dx, dy, dz) || 1; dx /= L; dy /= L; dz /= L;
  let sx = dz, sz = -dx; const sl = Math.hypot(sx, sz);
  if(sl < 1e-3){ sx = 1; sz = 0; }else{ sx /= sl; sz /= sl; }
  const ux = -sz*dy, uy = sz*dx - sx*dz, uz = sx*dy, sg = uy < 0 || (Math.abs(uy) < 1e-3 && ux + uz < 0) ? -1 : 1;
  const P = [];
  for(const e of [a, b]) for(const [q, r] of [[-1, 0], [1, 0], [1, -1], [-1, -1]])
    P.push([e[0] + sx*q*w/2 + ux*sg*r*h, e[1] + uy*sg*r*h, e[2] + sz*q*w/2 + uz*sg*r*h]);
  const quad = (i, j, k, l, nx, ny, nz) => { for(const v of [i, j, k, i, k, l]){ B.p.push(...P[v]); B.n.push(nx, ny, nz); B.c.push(col[0], col[1], col[2]); } };
  quad(0, 4, 5, 1, ux*sg, uy*sg, uz*sg);
  quad(1, 5, 6, 2, sx, 0, sz);
  quad(3, 7, 4, 0, -sx, 0, -sz);
  quad(2, 6, 7, 3, -ux*sg, -uy*sg, -uz*sg);
  quad(0, 1, 2, 3, -dx, -dy, -dz); quad(5, 4, 7, 6, dx, dy, dz);
}
const RAIL_C = [0.5, 0.53, 0.58], TIE_C = [0.3, 0.2, 0.13], POST_C = [0.42, 0.28, 0.17];
function trackMesh(Mtn, z0, z1){
  const B = { p: [], n: [], c: [] };
  z1 = Math.min(z1, TRAIN.end);
  const at = (z, off, drop) => { const a = trackAt(Mtn, z), L = Math.hypot(a.dx, 1); return [a.x + off/L, a.y - (drop || 0), z - off*a.dx/L]; };
  const step = 4;
  for(let z = z0; z < z1 - 0.01; z += step){
    const e = Math.min(z1, z + step);
    for(const o of [-0.72, 0.72]) beam(B, at(z, o), at(e, o), 0.1, 0.14, RAIL_C);
    const a = trackAt(Mtn, z);
    if(a.y - terrainAt(Mtn.G, a.x, z) > 1.3) for(const o of [-0.85, 0.85]) beam(B, at(z, o, 0.26), at(e, o, 0.26), 0.26, 0.4, POST_C);
  }
  for(let z = Math.ceil(z0/1.15)*1.15; z < z1; z += 1.15) beam(B, at(z, -1.3, 0.13), at(z, 1.3, 0.13), 0.34, 0.16, TIE_C);
  for(let z = Math.ceil(z0/8)*8; z < z1; z += 8){
    const a = trackAt(Mtn, z), gy = terrainAt(Mtn.G, a.x, z);
    if(a.y - gy < 1.3) continue;
    const foot = o => { const q = at(z, o); q[1] = terrainAt(Mtn.G, q[0], q[2]) - 0.5; return q; };
    const spread = 1 + Math.min(1.6, (a.y - gy)*0.14);
    beam(B, at(z, -1.5, 0.6), at(z, 1.5, 0.6), 0.34, 0.34, POST_C);
    for(const o of [-1, 1]) beam(B, at(z, o, 0.7), foot(o*spread), 0.3, 0.3, POST_C);
    if(a.y - gy > 4){
      const mid = o => { const p = at(z, o, 0.7), q = foot(o*spread); return [lerp(p[0], q[0], 0.55), lerp(p[1], q[1], 0.55), lerp(p[2], q[2], 0.55)]; };
      beam(B, mid(-1), mid(1), 0.24, 0.24, POST_C);
      beam(B, at(z, -1, 0.9), mid(1), 0.16, 0.16, POST_C);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
  if(!TR.mat) TR.mat = privateToon('#ffffff', { vertexColors: true, side: THREE.DoubleSide });
  const m = new THREE.Mesh(g, TR.mat);
  m.castShadow = true;
  return m;
}

/* ------------------------------------------------------------------ the cars, each built facing +z about its own middle, rail top at y = 0 */
function carOf(parts){
  const g = new THREE.Group(), by = new Map();
  for(const [col, geo, m] of parts){ if(!by.has(col)) by.set(col, []); by.get(col).push({ geo, m }); }
  for(const [col, list] of by){
    const glow = col[0] === '!';
    const mesh = new THREE.Mesh(mergeGeos(list), glow ? new THREE.MeshBasicMaterial({ color: col.slice(1) }) : toon(col));
    mesh.castShadow = !glow; mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}
const bx = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n || 14);
function wheels(parts, zs, r){
  for(const z of zs) for(const sx of [-1, 1]){
    parts.push(['#2b2f3a', cyl(r, r, 0.14, 16), mt(sx*0.74, r, z, 0, 0, Math.PI/2)]);
    parts.push(['#d8b04a', cyl(r*0.35, r*0.35, 0.18, 8), mt(sx*0.76, r, z, 0, 0, Math.PI/2)]);
  }
}
function buildEngine(){
  const red = '#c8322f', green = '#1f7a4a', gold = '#d8b04a', dark = '#2b2f3a', P = [];
  P.push([dark, bx(1.7, 0.35, 7.6), mt(0, 0.95, 0)]);
  P.push([green, cyl(0.78, 0.78, 4.4, 20), mt(0, 1.85, 1.2, Math.PI/2)]);
  P.push([dark, cyl(0.82, 0.82, 0.7, 20), mt(0, 1.85, 3.5, Math.PI/2)]);
  for(const z of [-0.6, 0.8, 2.2]) P.push([gold, cyl(0.81, 0.81, 0.1, 20), mt(0, 1.85, z, Math.PI/2)]);
  P.push([dark, cyl(0.34, 0.2, 1.1), mt(0, 3.0, 3.3)], [red, cyl(0.42, 0.34, 0.28), mt(0, 3.6, 3.3)]);
  P.push([gold, new THREE.SphereGeometry(0.36, 12, 8), mt(0, 2.62, 1.5)], [gold, new THREE.SphereGeometry(0.26, 12, 8), mt(0, 2.6, 0.2)]);
  P.push(['!#fff3b0', new THREE.SphereGeometry(0.24, 12, 8), mt(0, 2.35, 3.95)], [gold, cyl(0.3, 0.3, 0.3), mt(0, 2.35, 3.75, Math.PI/2)]);
  // cab
  P.push([red, bx(2.1, 1.2, 2.2), mt(0, 1.75, -2.1)], [red, bx(2.1, 0.25, 2.2), mt(0, 3.15, -2.1)]);
  for(const x of [-0.97, 0.97]) for(const z of [-3.1, -1.1]) P.push([red, bx(0.16, 1, 0.16), mt(x, 2.7, z)]);
  P.push(['!#ffd77a', bx(1.8, 0.72, 1.9), mt(0, 2.68, -2.1)]);
  P.push([dark, bx(2.5, 0.14, 2.7), mt(0, 3.34, -2.1)], ['#f6f9ff', bx(2.3, 0.12, 2.5), mt(0, 3.46, -2.1)]);
  // snowplough, and a wreath on the front for the season
  P.push([red, bx(1.9, 0.7, 0.2), mt(-0.45, 0.55, 4.15, 0.25, 0.55, 0, 0.6, 1, 1)], [red, bx(1.9, 0.7, 0.2), mt(0.45, 0.55, 4.15, 0.25, -0.55, 0, 0.6, 1, 1)]);
  P.push(['#2fae5a', new THREE.TorusGeometry(0.42, 0.13, 8, 18), mt(0, 1.72, 3.92)], ['#ff3b4b', new THREE.SphereGeometry(0.12, 8, 6), mt(0, 1.3, 4.05)]);
  wheels(P, [2.9, 1.6, 0.3], 0.52); wheels(P, [-2.6], 0.4);
  const g = carOf(P);
  // the coupling rods go round with the wheels
  const rods = new THREE.Group();
  for(const sx of [-1, 1]){ const r = M(bx(0.08, 0.12, 3), toon('#c9ccd2')); r.position.set(sx*0.88, 0.52, 1.6); rods.add(r); }
  g.add(rods); g.userData.rods = rods;
  return g;
}
function buildWagon(){
  const P = [], wood = '#a8713f', dark = '#5b3a22', green = '#1f7a4a', H = 0.85;
  P.push(['#2b2f3a', bx(1.6, 0.25, 9), mt(0, 0.88, 0)], [wood, bx(2.5, 0.14, 9.2), mt(0, 1.08, 0)]);
  for(const sx of [-1, 1]) P.push([wood, bx(0.1, H, 9.2), mt(sx*1.25, 1.1 + H/2, 0)], [green, bx(0.14, 0.14, 9.3), mt(sx*1.25, 1.1 + H, 0)]);
  for(const z of [-4.6, 4.6]) P.push([wood, bx(2.5, H, 0.1), mt(0, 1.1 + H/2, z)], [green, bx(2.6, 0.14, 0.14), mt(0, 1.1 + H, z)]);
  for(const sx of [-1, 1]) for(let z = -4.4; z <= 4.41; z += 2.2) P.push([dark, bx(0.14, H, 0.14), mt(sx*1.3, 1.1 + H/2, z)]);
  P.push(['#2b2f3a', bx(0.2, 0.15, 1.4), mt(0, 0.85, 5)], ['#2b2f3a', bx(0.2, 0.15, 1.4), mt(0, 0.85, -5)]);
  wheels(P, [-3.4, -2.3, 2.3, 3.4], 0.4);
  const g = carOf(P);
  TR.board = [];
  for(const sx of [-1, 1]){
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.72), new THREE.MeshBasicMaterial());
    b.position.set(sx*1.39, 1.53, 0); b.rotation.y = sx*Math.PI/2;
    g.add(b); TR.board.push(b);
  }
  return g;
}
/* the skier's: low sides, and a great heap of snowballs either end */
function buildSnowCar(){
  const P = [], wood = '#8f5d34', blue = '#2f7fd8', H = 0.62;
  P.push(['#2b2f3a', bx(1.6, 0.25, 7), mt(0, 0.88, 0)], [wood, bx(2.5, 0.14, 7.2), mt(0, 1.08, 0)]);
  for(const sx of [-1, 1]) P.push([wood, bx(0.1, H, 7.2), mt(sx*1.25, 1.1 + H/2, 0)], [blue, bx(0.14, 0.14, 7.3), mt(sx*1.25, 1.1 + H, 0)]);
  for(const z of [-3.6, 3.6]) P.push([wood, bx(2.5, H, 0.1), mt(0, 1.1 + H/2, z)], [blue, bx(2.6, 0.14, 0.14), mt(0, 1.1 + H, z)]);
  P.push(['#eaf1fb', bx(2.3, 0.62, 7), mt(0, 1.42, 0)]);
  const ball = new THREE.IcosahedronGeometry(0.21, 1), rnd = mulberry32(9);
  for(const e of [-1, 1]) for(let row = 0; row < 3; row++) for(let a = 0; a < 5 - row; a++) for(let b = 0; b < 5 - row; b++)
    P.push([(a + b)%3 ? '#ffffff' : '#dfe9f8', ball, mt((a - (4 - row)/2)*0.42 + (rnd() - 0.5)*0.05, 1.85 + row*0.32, e*(1.6 + (b + row/2)*0.4) + (rnd() - 0.5)*0.05)]);
  P.push(['#2b2f3a', bx(0.2, 0.15, 1.2), mt(0, 0.85, -4)]);
  wheels(P, [-2.4, 2.4], 0.4);
  return carOf(P);
}
function buildPlatform(){
  const P = [], wood = '#b07a45', rail = '#7a4e2a', red = '#c8322f';
  P.push(['#2b2f3a', bx(1.6, 0.25, 5.6), mt(0, 0.95, 0)], [wood, bx(2.5, 0.16, 5.8), mt(0, 1.17, 0)]);
  for(const sx of [-1, 1]){
    P.push([rail, bx(0.09, 0.09, 5.6), mt(sx*1.18, 1.95, 0)], [rail, bx(0.07, 0.07, 5.6), mt(sx*1.18, 1.6, 0)]);
    for(let z = -2.75; z <= 2.8; z += 1.1) P.push([rail, bx(0.09, 0.8, 0.09), mt(sx*1.18, 1.6, z)]);
    P.push([rail, bx(0.12, 2.3, 0.12), mt(sx*1.18, 2.35, 2.75)], [rail, bx(0.12, 2.3, 0.12), mt(sx*1.18, 2.35, -2.75)]);
    // strings of lights between the posts
    for(let k = 0; k <= 10; k++){ const u = k/10; P.push([['!#ff5a5a', '!#ffd23f', '!#5fd08a', '!#7fd4ff'][k%4], new THREE.SphereGeometry(0.075, 6, 5), mt(sx*1.18, 3.4 - 0.55*4*u*(1 - u), -2.75 + 5.5*u)]); }
  }
  P.push([red, bx(1.9, 0.3, 0.7), mt(0, 1.4, 2.35)], ['#e8d9a8', bx(1.1, 0.12, 1.3), mt(0, 1.3, -0.3)], [red, bx(1.12, 0.13, 0.25), mt(0, 1.3, -0.3)]);
  P.push(['!#ff3b3b', new THREE.SphereGeometry(0.13, 8, 6), mt(-1.18, 3.55, -2.75)], ['!#ff3b3b', new THREE.SphereGeometry(0.13, 8, 6), mt(1.18, 3.55, -2.75)]);
  wheels(P, [-1.9, 1.9], 0.4);
  return carOf(P);
}
function buildStation(Mtn){
  const g = new THREE.Group(), x = TRAIN.x + 6.8, z = TRAIN.rear + 5;           // beside the line, facing up the hill
  g.position.set(x, terrainAt(Mtn.G, x, z), z);
  const tex = textTexture(['🎁 PRESENT EXPRESS 🎁', '8 presents + 1 skier and we\'re off!'], { w: 1024, h: 220, bg: '#c8322f', fg: '#ffffff', border: '#d8b04a', font: 'bold 82px system-ui, sans-serif' });
  const face = new THREE.MeshBasicMaterial({ map: tex }), edge = toon('#c8322f');
  const b = new THREE.Mesh(bx(7.6, 1.63, 0.16), [edge, edge, edge, edge, face, face]);
  b.position.y = 4.1; g.add(b);
  for(const sx of [-1, 1]){ const p = M(cyl(0.14, 0.18, 4.2, 8), toon('#7a4e2a')); p.position.set(sx*3.2, 1.9, 0); g.add(p); }
  SCN.root.add(g);
}

function buildTrain(Mtn){
  SCN.root.add(trackMesh(Mtn, TRAIN.start, Mtn.G.E));
  buildStation(Mtn);
  const engine = buildEngine(), wagon = buildWagon(), platform = buildPlatform(), snow = buildSnowCar();
  TR.wagon = wagon;
  TR.cars = [[platform, 2.9], [snow, TRAIN.snowAt], [wagon, TRAIN.wagonAt], [engine, TRAIN.engineAt]];
  for(const [c] of TR.cars) SCN.root.add(c);
  // every present has its own place in the wagon, three abreast, a row to a trail
  TR.gifts = Mtn.pallets.map((p, k) => {
    const g = giftMesh(p.present), sc = Math.min(1, 0.86/p.present.size);
    g.scale.setScalar(sc);
    g.position.set((k%3 - 1)*0.78, 1.16, 3.5 - Math.floor(k/3)*1.75);
    g.rotation.y = ((k*37)%7 - 3)*0.06;
    g.visible = false;
    wagon.add(g);
    return { g, sc, pos: g.position.clone(), yaw: g.rotation.y, key: presentKey(p.side, p.id) };
  });
  const map = SCN.spray.pts.material.map;
  for(let i = 0; i < 34; i++){
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, color: '#ffffff' }));
    sp.visible = false; SCN.root.add(sp);
    TR.puffs.push({ sp, life: 0, max: 1, size: 1, vx: 0, vy: 0, vz: 0 });
  }
  buildNight();
}

/* one puff of smoke or steam: chimneys use it too */
function puff(x, y, z, size, life, vx, vy, vz, col){
  const p = TR.puffs[TR.nextPuff]; TR.nextPuff = (TR.nextPuff + 1)%TR.puffs.length;
  p.sp.position.set(x, y, z); p.sp.visible = true; p.sp.material.color.set(col || '#ffffff');
  p.life = p.max = life; p.size = size; p.vx = vx || 0; p.vy = vy || 1; p.vz = vz || 0;
}

/* ------------------------------------------------------------------ night falls: stars and northern lights */
function buildNight(){
  const rnd = mulberry32(41), pos = [];
  for(let i = 0; i < 700; i++){ const a = rnd()*Math.PI*2, u = 0.04 + rnd()*0.96, r = Math.sqrt(1 - u*u); pos.push(Math.sin(a)*r*2500, u*2500, Math.cos(a)*r*2500); }          // behind the far peaks
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  TR.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  TR.stars.renderOrder = -1.8; TR.stars.frustumCulled = false;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  for(let i = 0; i < 256; i++){
    const k = 0.45 + 0.3*Math.sin(i*0.21) + 0.25*Math.sin(i*0.57 + 2), g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(150,80,255,0)'); g.addColorStop(0.35, `rgba(120,110,255,${0.35*k})`); g.addColorStop(0.75, `rgba(60,255,170,${0.95*k})`); g.addColorStop(1, 'rgba(40,255,150,0)');
    x.fillStyle = g; x.fillRect(i, 0, 1, 128);
  }
  const tex = new THREE.CanvasTexture(cv);
  TR.aurora = [];
  for(let k = 0; k < 3; k++){
    const geo = new THREE.PlaneGeometry(2600, 420, 40, 1);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, side: THREE.DoubleSide, fog: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.renderOrder = -1.6; m.frustumCulled = false;
    m.userData = { x: [-280, 430, 70][k], y: 620 + k*130, z: 1400 + k*90, yaw: [0.35, -0.3, 0.05][k] };
    TR.aurora.push(m); SCN.root.add(m);
  }
  SCN.root.add(TR.stars);
  // day, sunset, night: [sky tint, haze, sun colour, sun strength, sky light, its strength, far peaks]
  const c = s => new THREE.Color(s);
  TR.moods = [
    [c('#ffffff'), scene.fog.color.clone(), sun.color.clone(), sun.intensity, hemi.color.clone(), hemi.intensity, SCN.far.material.color.clone()],
    [c('#ffb287'), c('#f0ae8c'), c('#ff9c5a'), 0.8, c('#d9a4b4'), 0.5, c('#e0a28f')],
    [c('#15224d'), c('#1d2d58'), c('#9ab8ff'), 0.36, c('#7f9ce0'), 0.42, c('#1a2950')],
  ];
}
const _mc = new THREE.Color();
function mixMood(k, out){
  out.setRGB(0, 0, 0);
  for(let i = 0; i < 3; i++){ _mc.copy(TR.moods[i][k]).multiplyScalar(TR.mood[i]); out.add(_mc); }
}
/* t: 0..1 along the journey: set off by day, through the sunset, and arrive by starlight */
function moodAt(t){
  const K = [[0, 0], [0.22, 0], [0.42, 1], [0.58, 1], [0.82, 2], [1.01, 2]];
  let i = 0; while(t > K[i + 1][0]) i++;
  const u = (t - K[i][0])/(K[i + 1][0] - K[i][0]), v = lerp(K[i][1], K[i + 1][1], u*u*(3 - 2*u));
  return [clamp(1 - v, 0, 1), 1 - Math.abs(v - 1), clamp(v - 1, 0, 1)];
}
function setMood(want, dt, now){
  let off = 0;
  for(let i = 0; i < 3; i++){ TR.mood[i] = dt < 0 ? want[i] : lerp(TR.mood[i], want[i], Math.min(1, dt*0.5)); }
  const sum = TR.mood[0] + TR.mood[1] + TR.mood[2];
  for(let i = 0; i < 3; i++) TR.mood[i] /= sum;
  off = 1 - TR.mood[0];
  if(off < 0.002 && TR.lit === 0) return;
  TR.lit = off < 0.002 ? 0 : 1;
  mixMood(0, SCN.dome.material.color); mixMood(1, scene.fog.color); scene.background.copy(scene.fog.color);
  mixMood(2, sun.color); mixMood(4, hemi.color); mixMood(6, SCN.far.material.color);
  const f = k => TR.moods[0][k]*TR.mood[0] + TR.moods[1][k]*TR.mood[1] + TR.moods[2][k]*TR.mood[2];
  sun.intensity = f(3); hemi.intensity = f(5);
  const n = TR.mood[2], D = SCN.dome.position;
  TR.stars.visible = n > 0.02; TR.stars.material.opacity = n; TR.stars.position.copy(D);
  TR.aurora.forEach((m, k) => {
    m.visible = n > 0.02;
    if(!m.visible) return;
    m.material.opacity = n*(0.5 + 0.25*Math.sin(now*0.4 + k*2));
    m.position.set(D.x + m.userData.x + Math.sin(now*0.05 + k)*60, D.y + m.userData.y, D.z + m.userData.z);
    m.rotation.y = Math.PI + m.userData.yaw;
    const p = m.geometry.attributes.position;
    for(let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i)*0.0052 + now*0.35 + k)*120 + Math.sin(p.getX(i)*0.012 - now*0.22)*50);
    p.needsUpdate = true;
  });
}

/* ------------------------------------------------------------------ log cabins along the line */
let CABIN = null;
function cabinMesh(Mtn, c){
  if(!CABIN){
    const P = [['#7d5232', bx(6, 2.8, 4.6), mt(0, 1.2, 0)]];
    for(const y of [0.3, 0.9, 1.5, 2.1]) P.push(['#694427', bx(6.1, 0.1, 4.7), mt(0, y, 0)]);
    for(const s of [-1, 1]) P.push(['#f4f8ff', bx(7, 0.35, 3.5), mt(0, 3.45, s*1.35, s*0.7)]);
    for(const s of [-1, 1]) P.push(['#7d5232', cyl(1.1, 1.1, 0.1, 3), mt(s*2.9, 3.15, 0, -Math.PI/2, 0, Math.PI/2, 2.3, 1, 1)]);
    P.push(['#7b7f88', bx(0.8, 2.4, 0.8), mt(1.7, 3.9, -0.6)], ['#4a2f1c', bx(1, 1.9, 0.1), mt(0, 0.95, 2.35)]);
    for(const q of [-1.9, 1.9]) P.push(['!#ffd36a', bx(1.1, 1, 0.1), mt(q, 1.6, 2.36)], ['#4a2f1c', bx(0.08, 1, 0.14), mt(q, 1.6, 2.36)]);
    CABIN = carOf(P);
  }
  const g = CABIN.clone();                                  // shares the kit's geometry
  g.position.set(c.x, terrainAt(Mtn.G, c.x, c.z) - 0.2, c.z); g.rotation.y = c.yaw;
  return g;
}

/* ------------------------------------------------------------------ per frame */
function updateTrain(S, dt, t){
  const T = S.train;
  let i = 0;
  for(const [car, ahead] of TR.cars){
    const p = trainPoint(S.M, T, ahead), sway = T.v*0.0012;
    car.position.set(p.x, p.y, p.z);
    car.rotation.set(-Math.atan(p.dy), Math.atan2(p.dx, 1), Math.sin(t*5 + i*1.7)*sway, 'YXZ');
    i++;
  }
  {
    const e = TR.cars[3][0], ph = T.z/0.52, r = e.userData.rods;
    r.position.set(0, Math.cos(ph)*0.2, -Math.sin(ph)*0.2);
    TR.puffAcc += dt*(T.state === 'station' || T.state === 'home' ? 0.8 : T.state === 'boarding' ? 4 : 5 + T.v*0.3);
    while(TR.puffAcc >= 1){
      TR.puffAcc -= 1;
      const q = trainPoint(S.M, T, TRAIN.engineAt + 3.3);
      puff(q.x + (Math.random() - 0.5)*0.3, q.y + 3.9, q.z, T.state === 'station' ? 0.8 : 1.5, 1.7, (Math.random() - 0.5), 2.6, T.v*0.45, TR.mood[2] > 0.5 ? '#8fa0c8' : '#ffffff');
    }
  }
  if(!S.ride) for(const o of TR.gifts) o.g.visible = S.depot.has(o.key);          // (once it's rolling, ski-mission.js knows who has what)
  const n = S.ride ? S.ride.m.left.length : S.depot.size;
  if(TR.count !== n){
    TR.count = n;
    const full = n >= MISSION.need;
    const map = textTexture(full ? `🎁 ${n} ABOARD 🎁` : `🎁 ${n}` + (S.ride ? '' : ` / ${MISSION.need}`), { w: 820, h: 128, bg: full ? '#d8b04a' : '#1f7a4a', fg: full ? '#5b1a18' : '#ffffff', font: 'bold 84px system-ui, sans-serif' });
    for(const b of TR.board){ b.material.map = map; b.material.needsUpdate = true; }
  }
  for(const p of TR.puffs){
    if(p.life <= 0) continue;
    p.life -= dt;
    if(p.life <= 0){ p.sp.visible = false; continue; }
    const u = 1 - p.life/p.max;
    p.vy *= 1 - dt*0.6;
    p.sp.position.x += p.vx*dt; p.sp.position.y += p.vy*dt; p.sp.position.z += p.vz*dt;
    p.sp.scale.setScalar(p.size*(0.7 + u*2.2));
    p.sp.material.opacity = 0.75*(1 - u);
  }
  setMood(S.ride ? moodAt(missionAt(S)) : [1, 0, 0], dt, t);
}
/* back at the summit it's morning again, at once */
function clearMood(){ TR.lit = 1; setMood([1, 0, 0], -1, 0); }

export { TR, carOf, bx, cyl, trackMesh, buildTrain, updateTrain, puff, cabinMesh, clearMood };
