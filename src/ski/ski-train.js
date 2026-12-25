/* Draws the Present Express: the line (a stretch at a time, on trestles where the ground
   falls away), the train and what's in its wagon, the smoke, and what there is to see from
   the back of it -- log cabins, and the light going from day through sunset
   to a night of stars and northern lights and round again. Where things ARE comes from train.js. */
import { clamp, lerp, mulberry32 } from '../core/math.js';
import { scene, sun, hemi } from '../core/render.js';
import { M, toon } from '../core/materials.js';
import { SUPPLIES, SECRET, TRAIN, MISSION } from './tuning.js';
import { trackAt, terrainAt } from './terrain.js';
import { trainPoint, trainLoad, supplyKey, presentKey } from './train.js';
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
/* a bar from a to b */
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sq = new THREE.Quaternion(), _s1 = new THREE.Vector3(1, 1, 1), _sy = new THREE.Vector3(0, 1, 0);
function strut(col, a, b, r, n){
  _sa.set(...a); _sb.set(...b);
  const L = _sa.distanceTo(_sb), d = _sb.clone().sub(_sa).normalize();
  return [col, new THREE.CylinderGeometry(r, r, L, n || 6), new THREE.Matrix4().compose(_sa.add(_sb).multiplyScalar(0.5), _sq.setFromUnitVectors(_sy, d), _s1)];
}
const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), n || 18);
const ballGeo = (r, n) => new THREE.SphereGeometry(r, n || 10, n ? n - 2 : 8);
const IRON = '#23262f', STEEL = '#aab2bf', BRASS = '#e0b341', CRIMSON = '#a8231f', PINE = '#17553a', SNOWY = '#f6f9ff';
/* a bogie: four wheels, the side frames, the springs and axle boxes */
function truck(P, z, r, gap){
  for(const sx of [-1, 1]){
    for(const e of [-gap, gap]){
      P.push([IRON, cyl(r, r, 0.1, 18), mt(sx*0.74, r, z + e, 0, 0, Math.PI/2)], [STEEL, new THREE.TorusGeometry(r*0.94, 0.035, 6, 20), mt(sx*0.8, r, z + e, 0, Math.PI/2)], [BRASS, cyl(r*0.24, r*0.24, 0.16, 8), mt(sx*0.79, r, z + e, 0, 0, Math.PI/2)]);
      for(let k = 0; k < 3; k++) P.push([CRIMSON, bx(0.05, r*1.75, 0.07), mt(sx*0.79, r, z + e, k*Math.PI/3)]);
      P.push([IRON, bx(0.16, 0.2, 0.22), mt(sx*0.93, r + 0.03, z + e)]);
    }
    P.push([IRON, bx(0.09, 0.1, gap*2 + 0.5), mt(sx*0.93, r + 0.2, z)], [IRON, bx(0.07, 0.07, gap*1.1), mt(sx*0.93, r - 0.1, z)]);
    for(const q of [-0.1, 0, 0.1]) P.push([STEEL, cyl(0.05, 0.05, 0.2, 6), mt(sx*0.93, r + 0.07, z + q)]);
  }
}
/* a coupling hook and chain, and the plate the pup crosses by */
function coupling(P, z, plate){
  P.push([IRON, bx(0.2, 0.16, 0.9), mt(0, 0.82, z)], [IRON, new THREE.TorusGeometry(0.1, 0.035, 6, 12), mt(0, 0.82, z + Math.sign(z)*0.5, 0, Math.PI/2)]);
  if(plate) P.push([STEEL, bx(1.02, 0.05, 1.15), mt(plate[0], plate[1], z, plate[2] || 0)], ...[-0.3, 0, 0.3].map(q => [IRON, bx(0.96, 0.03, 0.05), mt(plate[0], plate[1] + 0.035, z + q, plate[2] || 0)]));
}
function lantern(P, x, y, z, col){
  P.push([BRASS, cyl(0.1, 0.13, 0.08, 8), mt(x, y, z)], [col || '!#ffd77a', cyl(0.085, 0.085, 0.2, 8), mt(x, y + 0.14, z)], [BRASS, new THREE.ConeGeometry(0.14, 0.13, 8), mt(x, y + 0.3, z)], [BRASS, new THREE.TorusGeometry(0.06, 0.014, 5, 10), mt(x, y + 0.4, z)]);
}
/* gold lines round a panel on the side of something: x is out to the side */
function lining(P, x, y, z, h, d){
  for(const e of [-1, 1]) P.push([BRASS, bx(0.02, 0.035, d), mt(x, y + e*h/2, z)], [BRASS, bx(0.02, h, 0.035), mt(x, y, z + e*d/2)]);
}
function driver(r){
  // a big spoked driving wheel, either side of an axle, with the counterweight opposite the crank pin
  const P = [[IRON, cyl(0.07, 0.07, 1.6, 8), mt(0, 0, 0, 0, 0, Math.PI/2)]];
  for(const sx of [-1, 1]){
    const q = sx > 0 ? 0 : Math.PI/2, tr = r - 0.05;
    P.push([STEEL, new THREE.TorusGeometry(tr, 0.06, 8, 30), mt(sx*0.76, 0, 0, 0, Math.PI/2)], [CRIMSON, new THREE.TorusGeometry(tr - 0.09, 0.05, 6, 28), mt(sx*0.76, 0, 0, 0, Math.PI/2)], [CRIMSON, cyl(0.15, 0.15, 0.16, 12), mt(sx*0.78, 0, 0, 0, 0, Math.PI/2)]);
    for(let k = 0; k < 7; k++) P.push([CRIMSON, bx(0.06, (tr - 0.06)*2, 0.06), mt(sx*0.76, 0, 0, k*Math.PI/7)]);
    P.push([CRIMSON, new THREE.CylinderGeometry(tr - 0.05, tr - 0.05, 0.1, 10, 1, false, -0.6, 1.2), new THREE.Matrix4().makeRotationX(q + Math.PI/2).premultiply(new THREE.Matrix4().makeTranslation(sx*0.76, 0, 0)).multiply(new THREE.Matrix4().makeRotationZ(Math.PI/2)).multiply(new THREE.Matrix4().makeScale(0.6, 1, 0.6))]);
    P.push([BRASS, cyl(0.06, 0.06, 0.24, 8), mt(sx*0.9, Math.cos(q)*CRANK, Math.sin(q)*CRANK, 0, 0, Math.PI/2)]);
  }
  return carOf(P);
}
const CRANK = 0.27, DR = 0.7, DZ = [1.05, -0.75], ROD = 1.32;
/* An old American: a long boiler with brass bands, a balloon stack, two domes and a bell, a big
   square lamp, a cowcatcher, and four tall driving wheels with the rods going round. */
function buildEngine(){
  const P = [], by = 2.12;
  // frame, running boards, steps
  for(const sx of [-1, 1]) P.push([IRON, bx(0.16, 0.28, 7.2), mt(sx*0.52, 1.05, -0.2)], [IRON, bx(0.36, 0.07, 4.7), mt(sx*0.98, 1.62, 0.95)], [BRASS, bx(0.03, 0.1, 4.7), mt(sx*1.16, 1.62, 0.95)], [IRON, bx(0.4, 0.05, 0.34), mt(sx*1.02, 0.6, -3.5)], [IRON, bx(0.05, 0.6, 0.05), mt(sx*1.16, 0.85, -3.5)]);
  for(const z of [3.55, 1.9, -1.7, -3.7]) P.push([IRON, bx(1.2, 0.24, 0.14), mt(0, 1.05, z)]);
  // boiler: barrel, the taper up to the firebox, the bands
  P.push([PINE, cyl(0.7, 0.7, 3.1, 26), mt(0, by, 1.15, Math.PI/2)], [PINE, cyl(0.7, 0.86, 0.6, 26), mt(0, by + 0.08, -0.7, Math.PI/2)], [PINE, cyl(0.86, 0.86, 0.9, 26), mt(0, by + 0.08, -1.45, Math.PI/2)], [PINE, bx(1.45, 1.1, 1.3), mt(0, 1.6, -1.3)]);
  for(const z of [2.62, 1.9, 1.1, 0.3, -0.38]) P.push([BRASS, cyl(0.722, 0.722, 0.07, 26), mt(0, by, z, Math.PI/2)]);
  P.push([BRASS, cyl(0.882, 0.882, 0.07, 26), mt(0, by + 0.08, -1.02, Math.PI/2)]);
  // smokebox, rivets, its door with the hinges and the wheel, and a wreath for the season
  P.push([IRON, cyl(0.76, 0.76, 0.95, 26), mt(0, by, 3.12, Math.PI/2)], ['#343946', cyl(0.66, 0.72, 0.1, 26), mt(0, by, 3.63, Math.PI/2)], [BRASS, new THREE.TorusGeometry(0.66, 0.03, 6, 28), mt(0, by, 3.67)]);
  for(let k = 0; k < 18; k++){ const a = k*Math.PI/9; P.push([STEEL, ballGeo(0.028, 5), mt(Math.sin(a)*0.77, by + Math.cos(a)*0.77, 3.5)], [STEEL, ballGeo(0.028, 5), mt(Math.sin(a)*0.77, by + Math.cos(a)*0.77, 2.76)]); }
  for(const y of [-0.22, 0.22]) P.push([STEEL, bx(0.7, 0.07, 0.04), mt(-0.3, by + y, 3.7)]);
  P.push(['#2c8a4e', new THREE.TorusGeometry(0.4, 0.12, 8, 22), mt(0, by - 0.05, 3.74)], [BRASS, cyl(0.17, 0.17, 0.05, 16), mt(0, by - 0.05, 3.74, Math.PI/2)]);
  for(let k = 0; k < 9; k++){ const a = k*Math.PI*2/9; P.push([k%3 ? '#ff3b4b' : '#ffd23f', ballGeo(0.05, 6), mt(Math.sin(a)*0.4, by - 0.05 + Math.cos(a)*0.4, 3.86)]); }
  P.push(['#ff3b4b', bx(0.3, 0.14, 0.05), mt(-0.12, by - 0.5, 3.88, 0, 0, 0.35)], ['#ff3b4b', bx(0.3, 0.14, 0.05), mt(0.12, by - 0.5, 3.88, 0, 0, -0.35)]);
  // the balloon stack
  const top = by + 0.66;
  P.push([IRON, lathe([[0.36, 0], [0.24, 0.14], [0.2, 0.5], [0.24, 0.72], [0.56, 1.12], [0.6, 1.24], [0.46, 1.5], [0.4, 1.54], [0.3, 1.5]], 22), mt(0, top, 3.1)], [BRASS, new THREE.TorusGeometry(0.595, 0.035, 6, 24), mt(0, top + 1.2, 3.1, Math.PI/2)], [BRASS, new THREE.TorusGeometry(0.43, 0.035, 6, 24), mt(0, top + 1.53, 3.1, Math.PI/2)], [CRIMSON, new THREE.TorusGeometry(0.25, 0.04, 6, 20), mt(0, top + 0.7, 3.1, Math.PI/2)]);
  // domes, whistle, safety valves
  const dome = (r, h) => lathe([[r*1.25, 0], [r, h*0.18], [r, h*0.62], [r*0.82, h*0.84], [r*0.4, h*0.98], [0.001, h]], 18);
  P.push([PINE, dome(0.34, 0.8), mt(0, by + 0.6, 1.5)], [BRASS, cyl(0.36, 0.36, 0.07, 18), mt(0, by + 1.0, 1.5)], [BRASS, cyl(0.42, 0.44, 0.08, 18), mt(0, by + 0.68, 1.5)], [BRASS, ballGeo(0.07), mt(0, by + 1.42, 1.5)]);
  P.push([BRASS, dome(0.38, 0.95), mt(0, by + 0.6, -0.1)], [CRIMSON, cyl(0.4, 0.4, 0.08, 18), mt(0, by + 0.95, -0.1)], [CRIMSON, cyl(0.47, 0.49, 0.08, 18), mt(0, by + 0.67, -0.1)]);
  P.push([BRASS, cyl(0.045, 0.045, 0.34, 8), mt(0.2, by + 1.1, -1.2)], [BRASS, cyl(0.075, 0.075, 0.2, 10), mt(0.2, by + 1.34, -1.2)]);
  for(const x of [-0.24, -0.06]) P.push([BRASS, cyl(0.05, 0.07, 0.3, 8), mt(x, by + 1.05, -1.35)]);
  // the lamp: a box on a bracket, glass in front, a little chimney
  P.push([IRON, bx(0.5, 0.08, 0.5), mt(0, by + 0.82, 3.72)], [CRIMSON, bx(0.52, 0.56, 0.46), mt(0, by + 1.14, 3.7)], [BRASS, new THREE.TorusGeometry(0.21, 0.045, 8, 20), mt(0, by + 1.14, 3.95)], ['!#fff3b0', cyl(0.19, 0.19, 0.05, 18), mt(0, by + 1.14, 3.94, Math.PI/2)], [BRASS, new THREE.ConeGeometry(0.34, 0.16, 4), mt(0, by + 1.5, 3.7, 0, Math.PI/4)], [BRASS, cyl(0.07, 0.07, 0.14, 8), mt(0, by + 1.6, 3.7)]);
  for(const sx of [-1, 1]) P.push(strut(IRON, [sx*0.2, by + 0.8, 3.85], [sx*0.3, by + 0.45, 3.6], 0.03));
  // handrails on brass posts, with fairy lights along them
  for(const sx of [-1, 1]){
    P.push(strut(BRASS, [sx*0.84, by + 0.38, 3.3], [sx*0.84, by + 0.38, -0.5], 0.026));
    for(const z of [3.3, 2.2, 1.1, 0, -0.5]) P.push(strut(BRASS, [sx*0.62, by + 0.34, z], [sx*0.85, by + 0.38, z], 0.022));
    for(let k = 0; k < 14; k++) P.push([['!#ff5a5a', '!#ffd23f', '!#5fd08a', '!#7fd4ff'][k%4], ballGeo(0.05, 6), mt(sx*0.87, by + 0.3 - Math.abs(Math.sin(k*Math.PI/3.5))*0.12, 3.2 - k*0.28)]);
    // cylinder and steam chest, the slide bars the crosshead runs on, sand pipes
    P.push([IRON, cyl(0.3, 0.3, 0.85, 18), mt(sx*1.02, 0.78, 2.95, Math.PI/2)], [BRASS, cyl(0.315, 0.315, 0.07, 18), mt(sx*1.02, 0.78, 3.36, Math.PI/2)], [BRASS, cyl(0.315, 0.315, 0.07, 18), mt(sx*1.02, 0.78, 2.55, Math.PI/2)], [CRIMSON, bx(0.42, 0.3, 0.62), mt(sx*1.0, 1.2, 2.95)], [BRASS, bx(0.44, 0.04, 0.64), mt(sx*1.0, 1.36, 2.95)]);
    for(const y of [0.62, 0.94]) P.push([STEEL, bx(0.07, 0.05, 1.05), mt(sx*1.02, y, 2.02)]);
    P.push([IRON, bx(0.1, 0.5, 0.06), mt(sx*1.02, 0.78, 1.48)], strut(STEEL, [sx*0.45, by + 0.62, 1.5], [sx*0.72, 0.95, 0.55], 0.025));
  }
  // cowcatcher
  P.push([CRIMSON, bx(2.05, 0.24, 0.2), mt(0, 0.96, 3.95)], [BRASS, bx(2.07, 0.04, 0.22), mt(0, 1.09, 3.95)], [CRIMSON, bx(0.1, 0.1, 1.05), mt(0.48, 0.2, 4.4, 0, -0.86)], [CRIMSON, bx(0.1, 0.1, 1.05), mt(-0.48, 0.2, 4.4, 0, 0.86)]);
  for(let k = -5; k <= 5; k++){ const x = k*0.19; P.push(strut(k%2 ? CRIMSON : '#c8322f', [x*0.95, 0.9, 4.04], [x*0.86, 0.2, 4.78 - Math.abs(x)*0.86], 0.036)); }
  P.push([IRON, bx(0.16, 0.14, 0.5), mt(0, 0.82, 4.2)]);
  // cab: panelled sides, arched windows with somebody's lamp lit inside, a curved roof
  for(const sx of [-1, 1]){
    P.push([CRIMSON, bx(0.09, 1.02, 2.1), mt(sx*1.12, 1.82, -2.95)], [CRIMSON, bx(0.09, 0.34, 2.1), mt(sx*1.12, 3.3, -2.95)]);
    for(const z of [-3.95, -2.95, -1.95]) P.push([CRIMSON, bx(0.1, 0.95, 0.12), mt(sx*1.12, 2.72, z)]);
    P.push(['!#ffd77a', bx(0.02, 0.8, 1.9), mt(sx*1.08, 2.72, -2.95)]);
    for(const z of [-3.45, -2.45]) P.push([BRASS, bx(0.12, 0.05, 0.9), mt(sx*1.13, 2.34, z)], [BRASS, bx(0.12, 0.05, 0.9), mt(sx*1.13, 3.12, z)], [CRIMSON, bx(0.05, 0.78, 0.04), mt(sx*1.12, 2.72, z)]);
    lining(P, sx*1.175, 1.82, -2.95, 0.78, 1.86);
    P.push(strut(BRASS, [sx*1.2, 1.4, -4.02], [sx*1.2, 2.9, -4.02], 0.025));
  }
  P.push([CRIMSON, bx(2.3, 1.02, 0.09), mt(0, 1.82, -1.92)], [CRIMSON, bx(0.5, 1.5, 0.09), mt(-0.92, 2.8, -1.92)], [CRIMSON, bx(0.5, 1.5, 0.09), mt(0.92, 2.8, -1.92)], [IRON, bx(2.3, 0.12, 2.2), mt(0, 1.28, -2.95)], ['#ff8a2a', bx(0.5, 0.35, 0.05), mt(0, 1.75, -2.0)]);
  P.push([IRON, new THREE.CylinderGeometry(1.75, 1.75, 2.75, 22, 1, false, -0.82, 1.64), mt(0, 2.28, -2.98, Math.PI/2, 0, 0, 1, 1, 0.92).multiply(new THREE.Matrix4().makeRotationY(Math.PI))]);
  P.push([SNOWY, new THREE.CylinderGeometry(1.8, 1.8, 2.5, 22, 1, false, -0.66, 1.32), mt(0, 2.29, -2.98, Math.PI/2, 0, 0, 1, 1, 0.92).multiply(new THREE.Matrix4().makeRotationY(Math.PI))]);
  // the leading truck
  truck(P, 2.95, 0.34, 0.5);
  const g = carOf(P), U = g.userData;
  // number plates
  const nm = textTexture('Nº 25', { w: 256, h: 128, bg: CRIMSON, fg: '#ffd97a', font: 'bold 78px Georgia, serif' });
  for(const sx of [-1, 1]){ const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshBasicMaterial({ map: nm })); p.position.set(sx*1.185, 1.82, -2.95); p.rotation.y = sx*Math.PI/2; g.add(p); }
  // everything that moves
  U.axles = DZ.map(z => { const w = driver(DR); w.position.set(0, DR, z); g.add(w); return w; });
  U.side = []; U.main = []; U.cross = [];
  for(const sx of [-1, 1]){
    const L = DZ[0] - DZ[1];
    const s = carOf([[STEEL, bx(0.06, 0.13, L), mt(0, 0, 0)], ...[-1, 1].map(e => [STEEL, cyl(0.12, 0.12, 0.08, 12), mt(0, 0, e*L/2, 0, 0, Math.PI/2)]), [CRIMSON, bx(0.065, 0.05, L - 0.4), mt(0, 0, 0)]]);
    const r = carOf([[STEEL, bx(0.06, 0.11, ROD), mt(0, 0, ROD/2)], [STEEL, cyl(0.12, 0.12, 0.09, 12), mt(0, 0, 0, 0, 0, Math.PI/2)], [STEEL, cyl(0.08, 0.08, 0.09, 10), mt(0, 0, ROD, 0, 0, Math.PI/2)]]);
    const c = carOf([[IRON, bx(0.15, 0.27, 0.26), mt(0, 0, 0)], [BRASS, bx(0.17, 0.06, 0.12), mt(0, 0.12, 0)], [STEEL, cyl(0.035, 0.035, 0.8, 8), mt(0, 0, 0.45, Math.PI/2)]]);
    g.add(s, r, c); U.side.push(s); U.main.push(r); U.cross.push(c);
  }
  U.bell = new THREE.Group(); U.bell.position.set(0, by + 1.22, 0.72);
  U.bell.add(carOf([[BRASS, lathe([[0.001, 0.02], [0.09, 0], [0.13, -0.12], [0.16, -0.24], [0.23, -0.32], [0.2, -0.32], [0.001, -0.2]], 16), mt(0, 0, 0)], [IRON, ballGeo(0.05), mt(0, -0.33, 0)]]));
  g.add(U.bell, carOf([strut(CRIMSON, [-0.3, by + 0.6, 0.72], [-0.27, by + 1.24, 0.72], 0.035), strut(CRIMSON, [0.3, by + 0.6, 0.72], [0.27, by + 1.24, 0.72], 0.035), strut(BRASS, [-0.3, by + 1.24, 0.72], [0.3, by + 1.24, 0.72], 0.03)]));
  return g;
}
/* water in the tank, coal on top, and a plank up from the present wagon for the pup */
function buildTender(){
  const P = [], rnd = mulberry32(17), L = 3.2;
  P.push([IRON, bx(1.7, 0.22, L), mt(0, 0.98, 0)], [PINE, bx(2.3, 1.15, L - 0.1), mt(0, 1.66, 0)], [IRON, bx(2.4, 0.08, L), mt(0, 2.25, 0)]);
  for(const sx of [-1, 1]){
    lining(P, sx*1.16, 1.66, 0, 0.88, L - 0.45);
    P.push([PINE, bx(0.07, 0.34, L - 0.1), mt(sx*1.16, 2.42, 0, 0, 0, -sx*0.22)], strut(BRASS, [sx*1.21, 2.6, -L/2 + 0.05], [sx*1.21, 2.6, L/2 - 0.05], 0.028));
    for(let z = -1.4; z <= 1.41; z += 0.35) P.push([BRASS, ballGeo(0.022, 5), mt(sx*1.16, 1.15, z)]);
  }
  P.push(['#1d1f27', bx(2.05, 0.3, L - 0.35), mt(0, 2.4, 0.1)]);
  const lump = new THREE.IcosahedronGeometry(0.16, 0);
  for(let k = 0; k < 74; k++){ const x = (rnd() - 0.5)*1.95, z = 0.1 + (rnd() - 0.5)*(L - 0.6); P.push([k%4 ? '#262934' : '#3a3f4e', lump, mt(x, 2.52 + rnd()*0.07 + Math.max(0, Math.abs(x) - 0.45)*0.28, z, rnd()*3, rnd()*3, 0, 0.8 + rnd()*0.6)]); }
  // the plank, with cleats
  const a = Math.atan2(2.62 - 1.15, 1.7), mz = -1.95, my = 1.86;
  P.push(['#a8713f', bx(0.72, 0.07, 2.35), mt(0, my, mz, -a)]);
  for(let k = -4; k <= 4; k++) P.push(['#6b4528', bx(0.72, 0.05, 0.07), mt(0, my + k*0.25*Math.sin(a) + 0.05, mz + k*0.25*Math.cos(a), -a)]);
  coupling(P, -1.9); coupling(P, 1.9);
  truck(P, -0.9, 0.36, 0.42); truck(P, 0.9, 0.36, 0.42);
  lantern(P, -1.0, 2.62, -1.5, '!#ff5a4a'); lantern(P, 1.0, 2.62, -1.5, '!#ff5a4a');
  const g = carOf(P), map = textTexture('PRESENT EXPRESS', { w: 1024, h: 180, bg: PINE, fg: '#ffd97a', font: 'bold 100px Georgia, serif' });
  for(const sx of [-1, 1]){ const b = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.44), new THREE.MeshBasicMaterial({ map })); b.position.set(sx*1.165, 1.68, 0); b.rotation.y = sx*Math.PI/2; g.add(b); }
  return g;
}
/* the wagon ends have a doorway in the middle for the pup; `x` is where it stands */
function endWall(P, col, cap, z, H, x){
  const w0 = x - 0.52 + 1.25, w1 = 1.25 - x - 0.52;
  if(w0 > 0.05) P.push([col, bx(w0, H, 0.1), mt(-1.25 + w0/2, 1.1 + H/2, z)], [cap, bx(w0 + 0.06, 0.12, 0.16), mt(-1.25 + w0/2, 1.1 + H, z)]);
  if(w1 > 0.05) P.push([col, bx(w1, H, 0.1), mt(1.25 - w1/2, 1.1 + H/2, z)], [cap, bx(w1 + 0.06, 0.12, 0.16), mt(1.25 - w1/2, 1.1 + H, z)]);
}
/* planks along the side, posts with iron straps, and truss rods underneath */
function wagonBody(P, L, H, wood, dark, trim){
  P.push([IRON, bx(1.6, 0.22, L - 0.2), mt(0, 0.9, 0)], [dark, bx(2.56, 0.13, L), mt(0, 1.05, 0)]);
  const n = Math.round(L/0.3);
  for(let k = 0; k < n; k++) P.push([k%2 ? wood : dark, bx(1.96, 0.03, L/n - 0.02), mt(0, 1.125, -L/2 + (k + 0.5)*L/n)]);
  for(const sx of [-1, 1]){
    const rows = Math.round(H/0.21);
    for(let k = 0; k < rows; k++) P.push([wood, bx(0.09, H/rows - 0.025, L), mt(sx*1.25, 1.1 + (k + 0.5)*H/rows, 0)]);
    P.push([dark, bx(0.05, H, L - 0.04), mt(sx*1.24, 1.1 + H/2, 0)], [trim, bx(0.17, 0.11, L + 0.1), mt(sx*1.25, 1.12 + H, 0)], [BRASS, bx(0.03, 0.03, L + 0.1), mt(sx*1.345, 1.12 + H, 0)]);
    for(let z = -L/2 + 0.12; z <= L/2 - 0.1; z += (L - 0.24)/Math.round(L/1.5)) P.push([dark, bx(0.12, H + 0.1, 0.13), mt(sx*1.3, 1.08 + H/2, z)], [IRON, bx(0.02, 0.07, 0.15), mt(sx*1.37, 1.2, z)], [IRON, bx(0.02, 0.07, 0.15), mt(sx*1.37, 1 + H, z)]);
    P.push(strut(IRON, [sx*0.95, 0.88, -L/2 + 1.3], [sx*0.95, 0.42, -L*0.12], 0.028), strut(IRON, [sx*0.95, 0.42, -L*0.12], [sx*0.95, 0.42, L*0.12], 0.028), strut(IRON, [sx*0.95, 0.42, L*0.12], [sx*0.95, 0.88, L/2 - 1.3], 0.028));
    for(const e of [-1, 1]) P.push([IRON, bx(0.07, 0.46, 0.07), mt(sx*0.95, 0.66, e*L*0.12)]);
  }
}
/* An open cardboard box with its name on the side, and what's in it sticking out of the top. */
function supplyMesh(q, k){
  const P = [], W = 0.76, H = 0.5, D = 0.84, card = '#c99a62', dark = '#a87c48', rnd = mulberry32(k*7 + 3);
  P.push([card, bx(W, H, D), mt(0, H/2, 0)], ['#8a6236', bx(W - 0.07, 0.02, D - 0.07), mt(0, H + 0.002, 0)], ['#e8d6a8', bx(0.1, H + 0.004, D + 0.006), mt(0, H/2, 0)]);
  for(const s of [-1, 1]) P.push([dark, bx(0.3, 0.02, D - 0.02), mt(s*(W/2 + 0.1), H - 0.05, 0, 0, 0, -s*0.75)], [card, bx(W - 0.04, 0.02, 0.26), mt(0, H + 0.08, s*(D/2 + 0.05), s*0.95)]);
  for(let i = 0; i < 7; i++){
    const x = (i%3 - 1)*0.21 + (rnd() - 0.5)*0.05, z = (Math.floor(i/3) - 1)*0.24 + (rnd() - 0.5)*0.06 + (i === 6 ? 0.1 : 0), a = rnd()*6.3, l = (rnd() - 0.5)*0.5, y = H, alt = i%2 ? q.c : '#ffffff';
    if(q.k === 'sock'){ const c = ['#e2453f', '#2f9be8', '#ffd23f', '#35b36a', '#a259ff'][Math.floor(rnd()*5)]; const S = [0.75, 1, 1.35], c1 = Math.cos(a), s1 = Math.sin(a);      // (toes up, so you can see what they are)
      P.push([c, cyl(0.075, 0.075, 0.3, 9), mt(x, y + 0.1, z, 0, a, 0, S[0], S[1], S[2])], [c, ballGeo(0.085, 8), mt(x, y + 0.25, z, 0, a, 0)], [c, ballGeo(0.085, 8), mt(x + s1*0.1, y + 0.27, z + c1*0.1, 0, a, 0, 0.85, 0.85, 1.35)], ['#ffffff', ballGeo(0.066, 8), mt(x + s1*0.17, y + 0.275, z + c1*0.17)], ['#ffffff', cyl(0.082, 0.082, 0.04, 9), mt(x, y + 0.12, z, 0, a, 0, S[0], 1, S[2])]); }
    else if(q.k === 'cup') P.push(['#fff6e6', cyl(0.12, 0.09, 0.24, 12), mt(x, y + 0.08, z, 0, 0, l*0.4)], [q.c, cyl(0.117, 0.105, 0.1, 12), mt(x, y + 0.09, z, 0, 0, l*0.4)], ['#ffd23f', cyl(0.125, 0.125, 0.02, 12), mt(x - l*0.05, y + 0.2, z, 0, 0, l*0.4)]);
    else if(q.k === 'tube') P.push(['#ffffff', new THREE.CylinderGeometry(0.03, 0.09, 0.34, 8), mt(x, y + 0.12, z, l, a, l)], [q.c, cyl(0.045, 0.045, 0.07, 8), mt(x - Math.sin(l)*0.2, y + 0.31, z + Math.sin(l)*0.2, l, a, l)]);
    else if(q.k === 'roll') P.push(['#ffffff', cyl(0.14, 0.14, 0.2, 14), mt(x, y + 0.08, z, i%2 ? Math.PI/2 : 0, 0, l*0.3)], ['#b98a5a', cyl(0.05, 0.05, 0.205, 10), mt(x, y + 0.08, z, i%2 ? Math.PI/2 : 0, 0, l*0.3)]);
    else if(q.k === 'can') P.push([q.c, cyl(0.1, 0.1, 0.24, 12), mt(x, y + 0.09, z, 0, 0, l*0.3)], ['#d8dee6', cyl(0.095, 0.1, 0.04, 12), mt(x - l*0.03, y + 0.225, z, 0, 0, l*0.3)]);
    else if(q.k === 'bar') P.push([i%2 ? q.c : '#bfe6ff', bx(0.24, 0.1, 0.16), mt(x, y + 0.05 + i*0.012, z, 0, a, 0)]);
    else if(q.k === 'tape') P.push([STEEL, new THREE.TorusGeometry(0.1, 0.045, 7, 14), mt(x, y + 0.08, z, l + 1.2, a, 0)]);
    else if(q.k === 'fold') P.push([['#7fb4ff', '#ffffff', '#ff9be0'][i%3], bx(0.32, 0.07, 0.26), mt(x*0.8, y + 0.03 + (i%3)*0.07, z*0.8, 0, l, 0)]);
    else if(q.k === 'stick') P.push([STEEL, bx(0.03, 0.4, 0.02), mt(x, y + 0.1, z, l*0.6, a, l*0.6)], [STEEL, new THREE.SphereGeometry(0.055, 8, 6), mt(x - Math.sin(l*0.6)*0.2, y + 0.31, z, l, a, l, 1, 1.4, 0.4)]);
    else if(q.k === 'broc') P.push(['#8cc06a', cyl(0.035, 0.05, 0.2, 7), mt(x, y + 0.05, z)], [q.c, ballGeo(0.11, 7), mt(x, y + 0.2, z)], ['#3a9c55', ballGeo(0.08, 7), mt(x + 0.07, y + 0.17, z + 0.04)]);
    else P.push([alt, ballGeo(0.085, 7), mt(x, y + 0.05, z)], [q.c, cyl(0.03, 0.05, 0.14, 7), mt(x, y + 0.14, z, l, 0, l)]);
  }
  const g = carOf(P), map = textTexture(`${q.e} ${q.n}`, { w: 512, h: 150, bg: '#fff6e0', fg: '#4a2f1c', border: '#a87c48', font: `bold ${q.n.length > 9 ? 50 : 66}px system-ui, sans-serif` }), mat = new THREE.MeshBasicMaterial({ map });
  for(const s of [-1, 1]){ const b = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.25), mat); b.position.set(s*(W/2 + 0.004), 0.25, 0); b.rotation.y = s*Math.PI/2; g.add(b); const c = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.23), mat); c.position.set(0, 0.25, s*(D/2 + 0.006)); c.rotation.y = s > 0 ? 0 : Math.PI; g.add(c); }
  return g;
}
function buildWagon(){
  const P = [], L = 9.2, H = 0.85;
  wagonBody(P, L, H, '#a8713f', '#6d4526', PINE);
  for(const z of [-1, 1]) endWall(P, '#a8713f', PINE, z*L/2, H, 0);
  for(const sx of [-1, 1]) for(const z of [-1, 1]) lantern(P, sx*1.25, 1.17 + H, z*(L/2 - 0.08));
  // holly and ribbon along the rail
  for(const sx of [-1, 1]) for(let k = 0; k < 17; k++){ const u = k/16, z = -4.2 + u*8.4, d = Math.abs(Math.sin(u*Math.PI*4))*0.2; P.push([k%2 ? '#2c8a4e' : '#37a35f', ballGeo(0.095, 6), mt(sx*1.36, 1.98 - d, z)]); if(k%4 === 0) P.push(['#ff3b4b', ballGeo(0.085, 7), mt(sx*1.42, 2, z)]); }
  coupling(P, 5, [0, 1.13]); coupling(P, -5);
  truck(P, -3.1, 0.38, 0.55); truck(P, 3.1, 0.38, 0.55);
  const g = carOf(P);
  TR.board = [];
  for(const sx of [-1, 1]){
    const b = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.6), new THREE.MeshBasicMaterial());
    b.position.set(sx*1.385, 1.46, 0); b.rotation.y = sx*Math.PI/2;
    g.add(b); TR.board.push(b);
  }
  return g;
}
/* the skiers': snow to the brim, a stack of snowballs either end, and planks down one side for the pup */
function buildSnowCar(){
  const P = [], L = 7.2, H = 0.62, lane = 0.62;
  wagonBody(P, L, H, '#7d9cc4', '#4a6a96', '#2f5fa8');
  for(const z of [-1, 1]) endWall(P, '#7d9cc4', '#2f5fa8', z*L/2, H, 0.1);
  P.push(['#eaf1fb', bx(2.3, 0.62, 5.5), mt(0, 1.42, 0)]);
  P.push(['#a8713f', bx(0.7, 0.08, 5.5), mt(lane, 1.77, 0)]);
  for(let z = -2.6; z <= 2.61; z += 0.4) P.push(['#6b4528', bx(0.7, 0.02, 0.05), mt(lane, 1.815, z)]);
  for(const e of [-1, 1]) P.push(['#a8713f', bx(0.7, 0.07, 1.15), mt(0.36, 1.52, e*3.12, e*0.5, -e*0.5)]);
  const ball = new THREE.IcosahedronGeometry(0.2, 1), rnd = mulberry32(9);
  for(const e of [-1, 1]) for(let row = 0; row < 3; row++) for(let a = 0; a < 3 - row; a++) for(let b = 0; b < 4 - row; b++)
    P.push([(a + b)%3 ? '#ffffff' : '#dfe9f8', ball, mt(-0.62 + (a - (2 - row)/2)*0.4 + (rnd() - 0.5)*0.05, 1.86 + row*0.31, e*(1.42 + (b + row/2)*0.38) + (rnd() - 0.5)*0.05)]);
  for(const sx of [-1, 1]) for(const z of [-1, 1]) lantern(P, sx*1.25, 1.17 + H, z*(L/2 - 0.08), '!#bfe6ff');
  coupling(P, 4, [0.05, 1.25]); coupling(P, -4);
  truck(P, -2.3, 0.38, 0.5); truck(P, 2.3, 0.38, 0.5);
  return carOf(P);
}
/* the open platform on the back: scrolled iron railings, a lamp at each corner, and the train's
   name on a drum on the back rail, lit up */
function buildPlatform(){
  const P = [], wood = '#b07a45', dark = '#7a4e2a', L = 5.8;
  P.push([IRON, bx(1.6, 0.22, 5.6), mt(0, 0.98, 0)], [dark, bx(2.52, 0.12, L), mt(0, 1.12, 0)], [CRIMSON, bx(2.6, 0.2, L - 0.1), mt(0, 1.02, 0)], [BRASS, bx(2.62, 0.03, L - 0.1), mt(0, 1.1, 0)]);
  for(let k = 0; k < 11; k++) P.push([k%2 ? wood : '#a26d3b', bx(0.21, 0.07, L), mt(-1.1 + k*0.22, 1.215, 0)]);
  const rail = (ax, az, bx2, bz) => {
    const n = Math.max(2, Math.round(Math.hypot(bx2 - ax, bz - az)/0.36));
    P.push(strut(BRASS, [ax, 2.06, az], [bx2, 2.06, bz], 0.045, 8), strut(IRON, [ax, 1.4, az], [bx2, 1.4, bz], 0.03), strut(IRON, [ax, 1.88, az], [bx2, 1.88, bz], 0.025));
    for(let k = 0; k <= n; k++){ const u = k/n, x = lerp(ax, bx2, u), z = lerp(az, bz, u); P.push(strut(IRON, [x, 1.2, z], [x, 2.06, z], 0.022)); if(k < n){ const v = (k + 0.5)/n; P.push([IRON, new THREE.TorusGeometry(0.12, 0.018, 5, 12), mt(lerp(ax, bx2, v), 1.64, lerp(az, bz, v), 0, Math.abs(bx2 - ax) > 0.1 ? 0 : Math.PI/2)]); } }
  };
  for(const sx of [-1, 1]){
    rail(sx*1.2, -2.8, sx*1.2, 2.8);
    rail(sx*1.2, 2.8, sx*0.55, 2.8);
    rail(sx*1.2, -2.8, sx*0.5, -2.8);
    for(const z of [-2.8, 2.8]) P.push([CRIMSON, cyl(0.07, 0.08, 2.35, 8), mt(sx*1.2, 2.35, z)], [BRASS, ballGeo(0.1), mt(sx*1.2, 3.56, z)]);
    for(let k = 0; k <= 12; k++){ const u = k/12; P.push([['!#ff5a5a', '!#ffd23f', '!#5fd08a', '!#7fd4ff'][k%4], ballGeo(0.07, 6), mt(sx*1.2, 3.45 - 0.55*4*u*(1 - u), -2.8 + 5.6*u)]); }
    P.push(strut(IRON, [sx*1.2, 3.42, -2.8], [sx*1.2, 2.9, -0.2], 0.012, 4), strut(IRON, [sx*1.2, 2.9, -0.2], [sx*1.2, 3.42, 2.8], 0.012, 4));
    lantern(P, sx*1.2, 2.12, -2.86, '!#ff4a3b');
    // steps down either side of the back
    for(const y of [0.85, 0.6]) P.push([IRON, bx(0.5, 0.05, 0.3), mt(sx*0.98, y, -3.05 - (0.85 - y)*0.5)]);
  }
  // a parcel shelf along one side, a rug to lie on
  P.push([CRIMSON, bx(1.0, 0.03, 1.7), mt(0.1, 1.265, -0.9)], [BRASS, bx(1.0, 0.032, 0.1), mt(0.1, 1.268, -1.6)], [BRASS, bx(1.0, 0.032, 0.1), mt(0.1, 1.268, -0.2)]);
  P.push([dark, bx(0.4, 0.36, 1.5), mt(0.95, 1.43, 1.4)], ['#d9a05a', bx(0.44, 0.06, 1.54), mt(0.95, 1.64, 1.4)], [IRON, bx(0.46, 0.4, 0.05), mt(0.95, 1.43, 1)], [IRON, bx(0.46, 0.4, 0.05), mt(0.95, 1.43, 1.8)]);
  coupling(P, 3.35, [0, 1.25]);
  truck(P, -1.7, 0.38, 0.5); truck(P, 1.7, 0.38, 0.5);
  const g = carOf(P);
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const x = cv.getContext('2d'); x.fillStyle = '#e0b341'; x.beginPath(); x.arc(128, 128, 127, 0, 7); x.fill(); x.fillStyle = CRIMSON; x.beginPath(); x.arc(128, 128, 112, 0, 7); x.fill();
  x.fillStyle = '#ffe9b0'; x.textAlign = 'center'; x.font = 'bold 40px Georgia, serif'; x.fillText('PRESENT', 128, 92); x.fillText('EXPRESS', 128, 200); x.font = '62px system-ui, sans-serif'; x.fillText('🎁', 128, 158);
  for(const sx of [-1]){ const d = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide })); d.position.set(sx*0.84, 1.7, -2.88); d.rotation.y = Math.PI; g.add(d); }
  return g;
}
/* the water tower by the line, and the control box in the trees */
function buildYard(Mtn){
  const P = [], H = 5.2, w = TRAIN.tank, y = terrainAt(Mtn.G, w.x, w.z), wood = '#8a5a35', dark = '#5b3a22';
  for(const sx of [-1, 1]) for(const sz of [-1, 1]) P.push(strut(dark, [sx*1.5, -0.6, sz*1.5], [sx*1.1, H, sz*1.1], 0.13, 7));
  for(const [a, b] of [[-1, 1], [1, -1]]) for(const s of [-1, 1]) P.push(strut(dark, [a*1.42, 0.6, s*1.42], [b*1.18, H - 0.5, s*1.18], 0.06), strut(dark, [s*1.42, 0.6, a*1.42], [s*1.18, H - 0.5, b*1.18], 0.06));
  P.push([dark, cyl(1.85, 1.85, 0.2, 20), mt(0, H, 0)], [wood, cyl(1.6, 1.7, 2.6, 22), mt(0, H + 1.4, 0)], [CRIMSON, new THREE.ConeGeometry(2, 1.2, 20), mt(0, H + 3.3, 0)], [SNOWY, new THREE.ConeGeometry(1.75, 1.02, 20), mt(0, H + 3.46, 0)]);
  for(const h of [0.5, 1.4, 2.3]) P.push([IRON, new THREE.TorusGeometry(1.69 - h*0.03, 0.035, 5, 26), mt(0, H + h, 0, Math.PI/2)]);
  for(let k = 0; k < 22; k++){ const a = k*Math.PI/11; P.push([dark, bx(0.03, 2.55, 0.03), mt(Math.sin(a)*1.66, H + 1.4, Math.cos(a)*1.66)]); }
  P.push(strut(IRON, [-1.6, H + 0.4, 0], [-3.4, H - 0.2, 0], 0.16, 10), strut(IRON, [-1.6, H + 2.4, 0], [-3.3, H, 0], 0.02));
  for(let k = 0; k < 9; k++) P.push([SNOWY, new THREE.ConeGeometry(0.06, 0.3 + (k%3)*0.16, 5), mt(Math.sin(k*0.7)*1.8, H - 0.25, Math.cos(k*0.7)*1.8, Math.PI)]);
  const t = carOf(P); t.position.set(w.x, y, w.z); SCN.root.add(t);
  // a small grey box on a post, with a lever and a lamp. Nothing to see here.
  const bxg = new THREE.Group(), by = terrainAt(Mtn.G, SECRET.x, SECRET.z);
  bxg.add(carOf([[dark, bx(0.16, 1.3, 0.16), mt(0, 0.4, 0)], ['#7d8794', bx(0.72, 0.86, 0.34), mt(0, 1.1, 0.06)], [IRON, bx(0.6, 0.72, 0.03), mt(0, 1.08, 0.24)], [SNOWY, bx(0.82, 0.13, 0.46), mt(0, 1.58, 0.06)], [BRASS, cyl(0.07, 0.07, 0.06, 10), mt(0.2, 1.3, 0.26, Math.PI/2)], ['#ffd23f', bx(0.3, 0.3, 0.02), mt(-0.13, 1.25, 0.262, 0, 0, Math.PI/4, 0.7, 0.7)],
    strut(IRON, [0, 0.7, -0.1], [-1.2, 0.02, 0.2], 0.03), strut(IRON, [-1.2, 0.04, 0.2], [-5, 0.03, -0.5], 0.03)]));
  const lev = new THREE.Group(); lev.position.set(0.44, 1.0, 0.1); lev.add(carOf([[STEEL, cyl(0.03, 0.03, 0.5, 7), mt(0, 0.25, 0)], ['#e2343b', ballGeo(0.085), mt(0, 0.52, 0)]]));
  const lamp = new THREE.Mesh(ballGeo(0.065), new THREE.MeshBasicMaterial({ color: '#ff4a3b' })); lamp.position.set(0.2, 1.3, 0.3);
  bxg.add(lev, lamp); bxg.position.set(SECRET.x, by, SECRET.z); bxg.rotation.y = Math.PI/2 + 0.2; SCN.root.add(bxg);
  TR.box = { lev, lamp };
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
  buildStation(Mtn); buildYard(Mtn);
  const engine = buildEngine(), wagon = buildWagon(), platform = buildPlatform(), snow = buildSnowCar(), tender = buildTender();
  TR.wagon = wagon;
  TR.cars = [[platform, 2.9], [snow, TRAIN.snowAt], [wagon, TRAIN.wagonAt], [tender, TRAIN.tenderAt], [engine, TRAIN.engineAt]];
  TR.engine = engine;
  for(const [c] of TR.cars) SCN.root.add(c);
  // every present has its own place in the wagon, down either side, with room for the pup between
  // ...and so has the box of something useful that the control box puts there instead
  const place = (g, sc, k, key) => {
    g.scale.setScalar(sc);
    g.position.set(k%2 ? 0.82 : -0.82, 1.14, 3.95 - Math.floor(k/2)*1.12);
    g.rotation.y = ((k*37)%7 - 3)*0.06;
    g.visible = false;
    wagon.add(g);
    return { g, sc, pos: g.position.clone(), yaw: g.rotation.y, key };
  };
  TR.gifts = Mtn.pallets.map((p, k) => place(giftMesh(p.present), Math.min(1, 0.76/p.present.size), k, presentKey(p.side, p.id)))
    .concat(Mtn.pallets.map((p, k) => place(supplyMesh(SUPPLIES[k%SUPPLIES.length], k), 1, k, supplyKey(presentKey(p.side, p.id)))));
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
    // wheels round, side rods up and over, crossheads in and out
    const U = TR.engine.userData, ph = T.z/DR;
    for(const w of U.axles) w.rotation.x = ph;
    for(let k = 0; k < 2; k++){
      const sx = k ? 1 : -1, a = ph + (k ? 0 : Math.PI/2), y = DR + Math.cos(a)*CRANK, z = Math.sin(a)*CRANK, cy = 0.78;
      U.side[k].position.set(sx*0.94, y, (DZ[0] + DZ[1])/2 + z);
      const reach = Math.sqrt(ROD*ROD - (cy - y)*(cy - y));
      U.main[k].position.set(sx*1.02, y, DZ[0] + z); U.main[k].rotation.x = -Math.asin((cy - y)/ROD);
      U.cross[k].position.set(sx*1.02, cy, DZ[0] + z + reach);
    }
    U.bell.rotation.x = T.state === 'boarding' || T.state === 'rolling' && T.z < TRAIN.rear + 60 || T.z > TRAIN.stopZ - 120 && T.state !== 'home' ? Math.sin(t*7)*0.7 : U.bell.rotation.x*(1 - Math.min(1, dt*2));
    // steam from the cylinder cocks as it gets going
    if(T.state === 'boarding' && Math.random() < dt*3 || T.state === 'rolling' && T.v < 7 && Math.random() < dt*9){
      const q = trainPoint(S.M, T, TRAIN.engineAt + 3), s = Math.random() < 0.5 ? -1 : 1;
      puff(q.x + s*1.3, q.y + 0.6, q.z, 0.55, 0.9, s*2.4, 0.5, T.v*0.8, '#ffffff');
    }
    TR.puffAcc += dt*(T.state === 'station' || T.state === 'home' ? 0.8 : T.state === 'boarding' ? 4 : 5 + T.v*0.3);
    while(TR.puffAcc >= 1){
      TR.puffAcc -= 1;
      const q = trainPoint(S.M, T, TRAIN.engineAt + 3.1);
      puff(q.x + (Math.random() - 0.5)*0.3, q.y + 4.5, q.z, T.state === 'station' ? 0.8 : 1.5, 1.7, (Math.random() - 0.5), 2.6, T.v*0.45, TR.mood[2] > 0.5 ? '#8fa0c8' : '#ffffff');
    }
  }
  if(TR.box){
    const on = trainLoad(S) >= S.M.pallets.length && S.gunners.length > 1;
    TR.box.lev.rotation.x = lerp(TR.box.lev.rotation.x, on ? 1.1 : -0.7, Math.min(1, dt*9));
    TR.box.lamp.material.color.set(on ? '#4fe07a' : Math.sin(t*3) > 0 ? '#ff4a3b' : '#5a1f1a');
  }
  if(!S.ride) for(const o of TR.gifts) o.g.visible = S.depot.has(o.key) || S.supplies.has(o.key);          // (once it's rolling, ski-mission.js knows who has what)
  const n = S.ride ? S.ride.m.left.length : trainLoad(S);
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

export { TR, carOf, bx, cyl, strut, lathe, lantern, ballGeo, IRON, STEEL, BRASS, CRIMSON, trackMesh, buildTrain, updateTrain, puff, cabinMesh, clearMood };
