/* Draws the chairlift lift.js describes: a station at each end with its big wheel turning, the
   towers, both cables, and the chairs going round, some with people in. When you ride it, your
   chair is simply the next one along, and the whole line speeds up a little to get you there. */
import { M, toon } from '../core/materials.js';
import { LIFT } from './tuning.js';
import { terrainAt } from './terrain.js';
import { liftPath, sagOf } from './lift.js';
import { mergeGeos, mt, textTexture } from './ski-scene.js';
import { carOf, bx, cyl } from './ski-train.js';

const LF = { loop: null, total: 0, n: 0, at: 0, chairs: null, riders: null, wheels: [], was: null, mate: null };
const _lm = new THREE.Matrix4(), _lq = new THREE.Quaternion(), _lp = new THREE.Vector3(), _ls = new THREE.Vector3(1, 1, 1), _le = new THREE.Euler();

/* someone sitting in a chair: skis dangling, poles across the lap */
function sitter(coat){
  const sph = (r) => new THREE.SphereGeometry(r, 10, 8);
  return [[coat, cyl(0.19, 0.24, 0.62, 9), mt(0, 0.36, -0.02)], ['#f0c8a0', sph(0.16), mt(0, 0.82, 0.02)], [coat, new THREE.SphereGeometry(0.19, 10, 8, 0, 6.3, 0, 1.6), mt(0, 0.86, 0)], ['#20242e', bx(0.26, 0.08, 0.1), mt(0, 0.84, 0.15)],
    ['#2b3a55', bx(0.15, 0.15, 0.5), mt(-0.12, 0.1, 0.24)], ['#2b3a55', bx(0.15, 0.15, 0.5), mt(0.12, 0.1, 0.24)], ['#2b3a55', bx(0.13, 0.5, 0.14), mt(-0.12, -0.18, 0.46)], ['#2b3a55', bx(0.13, 0.5, 0.14), mt(0.12, -0.18, 0.46)],
    ['#ffd23f', bx(0.1, 0.04, 1.6), mt(-0.12, -0.46, 0.55, 0.12)], ['#ffd23f', bx(0.1, 0.04, 1.6), mt(0.12, -0.46, 0.55, 0.06)]];
}
/* the end stations: an A-frame each side, a long roof with snow on it, the drive housing */
function station(Mtn, p, yaw, top){
  const H = LIFT.stationH, g = new THREE.Group();
  g.position.set(p.x, terrainAt(Mtn.G, p.x, p.z), p.z); g.rotation.y = yaw;
  const red = '#c8322f', steel = '#aeb7c4', dark = '#2b2f3a', P = [];
  // z runs along the line, + up the hill; the wheel is at the origin
  const out = top ? 1 : -1;
  P.push([dark, cyl(0.32, 0.45, H + 1.2, 10), mt(0, (H + 1.2)/2 - 0.1, out*1.2)], [red, bx(3.1, 1.15, 4.2), mt(0, H + 1.35, out*0.7)], ['#f6f9ff', bx(3.5, 0.22, 4.7), mt(0, H + 2.02, out*0.7)], ['#ffd77a', bx(3.14, 0.4, 1.5), mt(0, H + 1.45, out*0.7)]);
  for(const sx of [-1, 1]) P.push([steel, cyl(0.1, 0.13, H + 1.1, 8), mt(sx*3.5, (H + 1.1)/2 - 0.1, out*2.4)], [steel, bx(3.6, 0.14, 0.14), mt(sx*1.8, H + 1, out*2.4)]);
  // the hut where the lift attendant keeps warm
  P.push(['#8a5a3a', bx(2.6, 2.4, 2.4), mt(6.6, 1.1, out*1.4)], ['#f6f9ff', bx(3, 0.3, 2.8), mt(6.6, 2.42, out*1.4)], ['!#ffd77a', bx(0.06, 0.8, 1.2), mt(5.28, 1.4, out*1.4)], ['!#ffd77a', bx(1.2, 0.8, 0.06), mt(6.6, 1.4, out*1.4 - out*1.22)]);
  // rope lanes to queue in, or to ski off through
  for(const sx of [-5.2, 5.2]) for(let k = 0; k < 4; k++) P.push(['#ff7a2a', cyl(0.05, 0.05, 1, 6), mt(sx, 0.45, -out*(3 + k*2.6))], ...(k < 3 ? [['#20242e', bx(0.03, 0.03, 2.6), mt(sx, 0.85, -out*(4.3 + k*2.6))]] : []));
  g.add(carOf(P));
  const wheel = carOf([['#e9eef5', new THREE.TorusGeometry(LIFT.gauge, 0.12, 8, 28), mt(0, 0, 0, Math.PI/2)], ...[0, 1, 2].map(k => [steel, bx(LIFT.gauge*2, 0.1, 0.16), mt(0, 0, 0, 0, k*Math.PI/3)]), [dark, cyl(0.3, 0.3, 0.3, 10), mt(0, 0, 0)]]);
  wheel.position.y = H; g.add(wheel); LF.wheels.push(wheel);
  // the name over the way in, readable as you ski up to it
  const face = new THREE.MeshBasicMaterial({ map: textTexture(top ? ['PUP SLOPES SUMMIT', 'mind the step!'] : ['🚡 SUMMIT LIFT', 'ski in and sit down'], { w: 1024, h: 200, bg: '#1757b0', fg: '#ffffff', border: '#ffffff', font: 'bold 92px system-ui, sans-serif' }) }), edge = toon('#1757b0');
  const b = new THREE.Mesh(new THREE.BoxGeometry(top ? 5.2 : 8, top ? 1.02 : 1.56, 0.14), [edge, edge, edge, edge, face, face]);
  b.position.set(0, H + (top ? 2.7 : 2.95), out*-1.4*(top ? 0 : 1)); g.add(b);
  return g;
}

function buildLift(root, Mtn){
  const L = Mtn.lifts[0], P = liftPath(Mtn), n = L.towers.length;
  root.add(station(Mtn, L.towers[0], P.yaw, false), station(Mtn, L.towers[n - 1], P.yaw, true));
  // towers: a post, a crossarm, and the little wheels the cable runs over
  const parts = [['#8b95a4', cyl(0.24, 0.38, LIFT.towerH, 8), mt(0, LIFT.towerH/2 - 0.3, 0)], ['#c8322f', bx(LIFT.gauge*2 + 0.9, 0.3, 0.4), mt(0, LIFT.towerH - 0.42, 0)], ['#ffd23f', cyl(0.4, 0.44, 0.5, 8), mt(0, 1.4, 0)]];
  for(const sx of [-1, 1]) for(const z of [-0.6, -0.2, 0.2, 0.6]) parts.push(['#20242e', cyl(0.14, 0.14, 0.12, 9), mt(sx*LIFT.gauge, LIFT.towerH - 0.16, z, 0, 0, Math.PI/2)]);
  L.towers.slice(1, n - 1).forEach(t => { const m = carOf(parts); m.position.set(t.x, terrainAt(Mtn.G, t.x, t.z), t.z); m.rotation.y = P.yaw; root.add(m); });
  // the loop: up one cable, round the wheel, and down the other
  const px = L.dz, pz = -L.dx, up = P.pts, down = up.map(p => ({ x: p.x + px*LIFT.gauge*2, y: p.y, z: p.z + pz*LIFT.gauge*2 })).reverse();
  const loop = [...up, ...down], seg = [];
  let at = 0;
  loop.forEach((a, i) => { const b = loop[(i + 1)%loop.length], len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); seg.push({ a, b, len, at, turn: i === up.length - 1 || i === loop.length - 1, down: i >= up.length }); at += len; });
  LF.loop = seg; LF.total = at;
  const line = [];
  for(const s of seg) if(!s.turn) for(let k = 0; k < 8; k++) for(const f of [k/8, (k + 1)/8]) line.push(new THREE.Vector3(s.a.x + (s.b.x - s.a.x)*f, s.a.y + (s.b.y - s.a.y)*f - Math.sin(f*Math.PI)*sagOf(s.len), s.a.z + (s.b.z - s.a.z)*f));
  root.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(line), new THREE.LineBasicMaterial({ color: '#262a33' })));
  // chairs: seat and back in wood, a steel hanger, a safety bar
  LF.n = Math.floor(LF.total/24);
  const wood = [], frame = [], h = LIFT.hang, box = (l, a, b, c, m) => l.push({ geo: new THREE.BoxGeometry(a, b, c), m });
  for(let k = 0; k < 3; k++) box(wood, 1.7, 0.06, 0.15, mt(0, -h - 0.02, -0.12 + k*0.18));
  for(let k = 0; k < 3; k++) box(wood, 1.7, 0.13, 0.05, mt(0, -h + 0.2 + k*0.18, -0.26 - k*0.03));
  box(frame, 0.07, 0.9, 0.07, mt(0, -0.45, 0)); box(frame, 1.84, 0.07, 0.07, mt(0, -0.9, 0));
  for(const s of [-1, 1]){ box(frame, 0.06, h - 0.86, 0.06, mt(s*0.9, -(h + 0.9)/2, 0)); box(frame, 0.06, 0.06, 0.62, mt(s*0.9, -h + 0.3, 0.1)); }
  const cm = (l, c) => { const m = new THREE.InstancedMesh(mergeGeos(l), toon(c), LF.n); m.frustumCulled = false; m.castShadow = true; root.add(m); return m; };
  LF.chairs = [cm(wood, '#b5793f'), cm(frame, '#2f3541')];
  // and some company: one figure in every third chair on the way up, in different coats
  LF.riders = ['#e2453f', '#2fae5a', '#ffb020'].map((c, k) => { const m = carOf(sitter(c)); root.add(m); m.userData.k = 2 + k*5; return m; });
  LF.root = root;
}
function spot(u, p){
  u = ((u%LF.total) + LF.total)%LF.total;
  const s = LF.loop.find(q => u < q.at + q.len) || LF.loop[LF.loop.length - 1], f = (u - s.at)/s.len;
  p.set(s.a.x + (s.b.x - s.a.x)*f, s.a.y + (s.b.y - s.a.y)*f - (s.turn ? 0 : Math.sin(f*Math.PI)*sagOf(s.len)), s.a.z + (s.b.z - s.a.z)*f);
  return s;
}
/* `mate`: ride with a skier beside you (their coat), if that's who you came down with */
function updateLift(S, dt, mate){
  if(!LF.chairs) return;
  const yaw = liftPath(S.M).yaw, L = S.lift;
  if(L){ if(LF.was == null) LF.at = 0; LF.at = L.u; LF.was = L.u; }
  else{ LF.at += dt*2.4; LF.was = null; }
  const sway = u => Math.sin(u*0.13 + LF.at*0.08)*0.035;
  for(let i = 0; i < LF.n; i++){
    const u = LF.at + i*LF.total/LF.n, s = spot(u, _lp);
    _lq.setFromEuler(_le.set(L && i === 0 ? 0 : sway(u), yaw + (s.down ? Math.PI : 0), 0));
    _lm.compose(_lp, _lq, _ls);
    for(const m of LF.chairs) m.setMatrixAt(i, _lm);
  }
  for(const m of LF.chairs) m.instanceMatrix.needsUpdate = true;
  for(const r of LF.riders){ const u = LF.at + r.userData.k*LF.total/LF.n, s = spot(u, _lp); r.visible = !s.down; r.position.copy(_lp); r.position.y -= LIFT.hang; r.rotation.y = yaw; }
  for(const w of LF.wheels) w.rotation.y += dt*(L ? 6 : 1.3);
  const who = L && mate || '';
  if(LF.coat !== who){
    LF.coat = who;
    if(LF.mate){ LF.root.remove(LF.mate); LF.mate.traverse(o => { if(o.geometry) o.geometry.dispose(); }); LF.mate = null; }
    if(who){ LF.mate = carOf(sitter(who)); LF.root.add(LF.mate); }
  }
  if(LF.mate){
    spot(LF.at, _lp); LF.mate.position.set(_lp.x + Math.cos(yaw)*0.5, _lp.y - LIFT.hang, _lp.z - Math.sin(yaw)*0.5); LF.mate.rotation.y = yaw;
  }
}

export { buildLift, updateLift };
