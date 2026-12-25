/* Draws the chairlift lift.js describes: a station at each end with its big wheel turning, the
   towers, both cables, and the chairs going round, some with people in. When you ride it, your
   chair is simply the next one along, and the whole line speeds up a little to get you there. */
import { M, toon } from '../core/materials.js';
import { LIFT } from './tuning.js';
import { terrainAt } from './terrain.js';
import { liftPath, sagOf } from './lift.js';
import { mergeGeos, mt, textTexture } from './ski-scene.js';
import { carOf, bx, cyl, strut, lantern, ballGeo, IRON, STEEL, BRASS, CRIMSON } from './ski-train.js';

const LF = { loop: null, total: 0, n: 0, at: 0, chairs: null, riders: null, wheels: [], was: null, mate: null };
const _lm = new THREE.Matrix4(), _lq = new THREE.Quaternion(), _lp = new THREE.Vector3(), _ls = new THREE.Vector3(1, 1, 1), _le = new THREE.Euler();

/* someone sitting in a chair: skis dangling, poles across the lap */
function sitter(coat){
  const sph = (r) => new THREE.SphereGeometry(r, 10, 8);
  return [[coat, cyl(0.19, 0.24, 0.62, 9), mt(0, 0.36, -0.02)], ['#f0c8a0', sph(0.16), mt(0, 0.82, 0.02)], [coat, new THREE.SphereGeometry(0.19, 10, 8, 0, 6.3, 0, 1.6), mt(0, 0.86, 0)], ['#20242e', bx(0.26, 0.08, 0.1), mt(0, 0.84, 0.15)],
    ['#2b3a55', bx(0.15, 0.15, 0.5), mt(-0.12, 0.1, 0.24)], ['#2b3a55', bx(0.15, 0.15, 0.5), mt(0.12, 0.1, 0.24)], ['#2b3a55', bx(0.13, 0.5, 0.14), mt(-0.12, -0.18, 0.46)], ['#2b3a55', bx(0.13, 0.5, 0.14), mt(0.12, -0.18, 0.46)],
    ['#ffd23f', bx(0.1, 0.04, 1.6), mt(-0.12, -0.46, 0.55, 0.12)], ['#ffd23f', bx(0.1, 0.04, 1.6), mt(0.12, -0.46, 0.55, 0.06)]];
}
/* the end stations, built like the railway: a timber engine house on posts over a big spoked
   wheel, shingles and snow, brass lamps, and a hut where the attendant keeps warm */
function station(Mtn, p, yaw, top){
  const H = LIFT.stationH, g = new THREE.Group();
  g.position.set(p.x, terrainAt(Mtn.G, p.x, p.z), p.z); g.rotation.y = yaw;
  const wood = '#9a6238', dark = '#5b3a22', snow = '#f6f9ff', P = [];
  // z runs along the line, + up the hill; the wheel is at the origin
  const out = top ? 1 : -1, zz = out*0.8, y0 = H + 0.85;
  // the shaft down to the bearing, bolted to a stone footing, and the braced timber legs
  P.push(['#8d939e', cyl(0.75, 0.95, 0.6, 12), mt(0, 0.05, out*1.2)], [IRON, cyl(0.2, 0.24, H + 1, 14), mt(0, (H + 1)/2, out*1.2)], [BRASS, cyl(0.3, 0.3, 0.12, 14), mt(0, 0.45, out*1.2)], [BRASS, cyl(0.3, 0.3, 0.12, 14), mt(0, H - 0.5, out*1.2)]);
  for(const sx of [-1, 1]) for(const sz of [-1, 1]){
    const z = zz + sz*2.35;
    P.push(strut(wood, [sx*3.35, -0.5, z], [sx*2.75, y0, z], 0.17, 8), strut(dark, [sx*3.1, H*0.55, z], [sx*1.6, y0 - 0.05, z], 0.08), ['#8d939e', bx(0.7, 0.35, 0.7), mt(sx*3.35, 0, z)]);
    if(sz > 0) P.push(strut(dark, [sx*3.3, 0.5, zz - 2.35], [sx*2.9, y0 - 0.4, zz + 2.35], 0.07), strut(dark, [sx*3.3, 0.5, zz + 2.35], [sx*2.9, y0 - 0.4, zz - 2.35], 0.07));
  }
  // the house: sills, weatherboards, trim, lit windows, a cupola with a flag
  P.push([dark, bx(6.1, 0.24, 5.2), mt(0, y0 + 0.05, zz)]);
  for(let k = 0; k < 6; k++) P.push([k%2 ? wood : '#8d5932', bx(3.6, 0.22, 4.5), mt(0, y0 + 0.28 + k*0.225, zz)]);
  for(const sx of [-1, 1]) for(const sz of [-1, 1]) P.push([CRIMSON, bx(0.2, 1.42, 0.2), mt(sx*1.8, y0 + 0.85, zz + sz*2.25)], strut(CRIMSON, [sx*1.85, y0 + 0.75, zz + sz*2.2], [sx*2.65, y0 + 1.55, zz + sz*2.2], 0.06));
  for(const sx of [-1, 1]) for(const z of [-1.2, 0, 1.2]) P.push(['!#ffd77a', bx(0.05, 0.62, 0.62), mt(sx*1.81, y0 + 0.9, zz + z)], [CRIMSON, bx(0.1, 0.07, 0.8), mt(sx*1.83, y0 + 1.25, zz + z)], [CRIMSON, bx(0.1, 0.07, 0.8), mt(sx*1.83, y0 + 0.56, zz + z)], [CRIMSON, bx(0.1, 0.62, 0.05), mt(sx*1.83, y0 + 0.9, zz + z)]);
  // roof: two pitches of shingles, snow lying on top, icicles along the eaves
  for(const sx of [-1, 1]){
    P.push([dark, bx(3.05, 0.12, 5.5), mt(sx*1.35, y0 + 2.02, zz, 0, 0, -sx*0.5)], [snow, bx(2.75, 0.2, 5.3), mt(sx*1.27, y0 + 2.19, zz, 0, 0, -sx*0.5)]);
    for(let k = 0; k < 15; k++) P.push([snow, new THREE.ConeGeometry(0.055, 0.22 + (k*7%5)*0.07, 5), mt(sx*2.64, y0 + 1.18 - (k*7%5)*0.03, zz - 2.6 + k*0.37, Math.PI)]);
  }
  P.push([wood, bx(0.9, 0.7, 0.9), mt(0, y0 + 2.95, zz)], ['!#ffd77a', bx(0.92, 0.3, 0.5), mt(0, y0 + 3, zz)], [CRIMSON, new THREE.ConeGeometry(0.85, 0.7, 4), mt(0, y0 + 3.65, zz, 0, Math.PI/4)], strut(BRASS, [0, y0 + 3.9, zz], [0, y0 + 5, zz], 0.03), [BRASS, ballGeo(0.07), mt(0, y0 + 5, zz)], ['#ffd23f', bx(0.03, 0.4, 0.75), mt(0, y0 + 4.72, zz + 0.4)]);
  for(const sx of [-1, 1]) lantern(P, sx*2.75, y0 - 0.65, zz - out*2.55);
  // the counterweight that keeps the rope tight, on its chain
  P.push([IRON, bx(1, 1, 0.8), mt(0, 1.6, out*4.3)], [BRASS, bx(1.02, 0.08, 0.82), mt(0, 1.75, out*4.3)], strut(IRON, [0, 2.1, out*4.3], [0, y0, out*3.2], 0.045));
  // the attendant's hut: stove pipe, a bench, skis against the wall
  const hz = out*1.4;
  for(let k = 0; k < 8; k++) P.push([k%2 ? '#8a5a3a' : '#7d5032', bx(2.6, 0.29, 2.4), mt(6.6, 0.1 + k*0.29, hz)]);
  for(const s of [-1, 1]) P.push([dark, bx(1.75, 0.1, 2.9), mt(6.6 + s*0.76, 2.72, hz, 0, 0, -s*0.42)], [snow, bx(1.6, 0.18, 2.75), mt(6.6 + s*0.72, 2.86, hz, 0, 0, -s*0.42)]);
  P.push([IRON, cyl(0.09, 0.09, 1.1, 8), mt(7.2, 3.1, hz + 0.5)], [IRON, new THREE.ConeGeometry(0.18, 0.14, 8), mt(7.2, 3.72, hz + 0.5)], ['!#ffd77a', bx(0.06, 0.7, 0.9), mt(5.28, 1.45, hz - 0.45)], [CRIMSON, bx(0.09, 0.06, 1.05), mt(5.27, 1.83, hz - 0.45)], [CRIMSON, bx(0.09, 0.06, 1.05), mt(5.27, 1.07, hz - 0.45)], [CRIMSON, bx(0.09, 0.7, 0.05), mt(5.27, 1.45, hz - 0.45)], [CRIMSON, bx(0.08, 1.75, 0.8), mt(5.28, 0.9, hz + 0.6)], [BRASS, ballGeo(0.05, 6), mt(5.21, 0.95, hz + 0.32)]);
  for(const [q, c] of [[0, '#2f7fd8'], [0.22, '#2f7fd8'], [0.6, '#ffb020'], [0.82, '#ffb020']]) P.push([c, bx(0.04, 1.7, 0.09), mt(5.02, 0.85, hz + 1.35 + q, 0, 0, -0.14)]);
  // somebody to see you on
  P.push(['#a8231f', cyl(0.2, 0.27, 0.75, 10), mt(4.4, 1.0, hz)], ['#2b3a55', cyl(0.1, 0.1, 0.65, 7), mt(4.4, 0.32, hz - 0.12)], ['#2b3a55', cyl(0.1, 0.1, 0.65, 7), mt(4.4, 0.32, hz + 0.12)], ['#f0c8a0', ballGeo(0.18, 12), mt(4.4, 1.56, hz)], [CRIMSON, cyl(0.19, 0.2, 0.16, 12), mt(4.4, 1.7, hz)], [IRON, bx(0.2, 0.03, 0.26), mt(4.27, 1.64, hz)], strut('#a8231f', [4.35, 1.28, hz - 0.2], [4.05, 1.62, hz - 0.42], 0.065), strut('#a8231f', [4.35, 1.28, hz + 0.2], [4.3, 0.85, hz + 0.34], 0.065));
  // rope lanes to queue in, or to ski off through: turned posts with brass knobs
  for(const sx of [-5.2, 5.2]) for(let k = 0; k < 4; k++){
    const z = -out*(3 + k*2.6);
    P.push([CRIMSON, cyl(0.05, 0.07, 1.05, 8), mt(sx, 0.45, z)], [BRASS, ballGeo(0.085), mt(sx, 1.02, z)]);
    if(k < 3) for(let j = 0; j < 5; j++){ const h = u => 0.88 - 0.22*4*u*(1 - u), u = j/5, v = (j + 1)/5; P.push(strut('#e8d9a8', [sx, h(u), z - out*2.6*u], [sx, h(v), z - out*2.6*v], 0.025, 5)); }
  }
  g.add(carOf(P));
  // the bullwheel: rim, groove, spokes with a truss ring, hub
  const W = [[IRON, new THREE.TorusGeometry(LIFT.gauge, 0.11, 8, 40), mt(0, 0, 0, Math.PI/2)], [CRIMSON, new THREE.TorusGeometry(LIFT.gauge - 0.14, 0.09, 6, 40), mt(0, 0, 0, Math.PI/2)], [CRIMSON, new THREE.TorusGeometry(LIFT.gauge*0.5, 0.05, 6, 30), mt(0, 0.08, 0, Math.PI/2)], [BRASS, cyl(0.32, 0.36, 0.42, 16), mt(0, 0, 0)], [IRON, cyl(0.16, 0.16, 0.6, 12), mt(0, 0, 0)]];
  for(let k = 0; k < 8; k++){ const a = k*Math.PI/4; W.push(strut(CRIMSON, [0, 0.05, 0], [Math.sin(a)*(LIFT.gauge - 0.1), 0, Math.cos(a)*(LIFT.gauge - 0.1)], 0.055, 7)); }
  const wheel = carOf(W);
  wheel.position.y = H; g.add(wheel); LF.wheels.push(wheel);
  // the name over the way in, readable as you ski up to it
  const face = new THREE.MeshBasicMaterial({ map: textTexture(top ? ['PUP SLOPES SUMMIT', 'mind the step!'] : ['🚡 SUMMIT LIFT', 'ski in and sit down'], { w: 1024, h: 200, bg: CRIMSON, fg: '#ffe9b0', border: BRASS, font: 'bold 92px Georgia, serif' }) }), edge = toon(CRIMSON);
  const b = new THREE.Mesh(new THREE.BoxGeometry(top ? 4.4 : 5.4, top ? 0.86 : 1.05, 0.14), [edge, edge, edge, edge, face, face]);
  b.position.set(0, H + (top ? 1.62 : 1.75), zz - out*2.62); g.add(b);
  return g;
}

function buildLift(root, Mtn){
  const L = Mtn.lifts[0], P = liftPath(Mtn), n = L.towers.length;
  root.add(station(Mtn, L.towers[0], P.yaw, false), station(Mtn, L.towers[n - 1], P.yaw, true));
  // towers: four braced legs tapering to a timber crossarm, a ladder, and a rocking train of
  // little wheels either side for the cable to run over
  const TH = LIFT.towerH, parts = [], leg = (y, sx, sz) => { const r = 0.92 - 0.66*y/TH; return [sx*r, y, sz*r]; };
  for(const sx of [-1, 1]) for(const sz of [-1, 1]) parts.push(strut('#7a828f', leg(-0.6, sx, sz), leg(TH - 0.5, sx, sz), 0.075, 7), ['#8d939e', bx(0.45, 0.4, 0.45), mt(sx*0.95, 0, sz*0.95)]);
  for(let k = 0; k < 5; k++){
    const a = 0.3 + k*1.75, b = a + 1.75;
    for(const s of [-1, 1]) parts.push(strut(STEEL, leg(a, -1, s), leg(b, 1, s), 0.032, 5), strut(STEEL, leg(a, 1, s), leg(b, -1, s), 0.032, 5), strut(STEEL, leg(a, s, -1), leg(b, s, 1), 0.032, 5), strut(STEEL, leg(a, s, 1), leg(b, s, -1), 0.032, 5), strut('#7a828f', leg(b, -1, s), leg(b, 1, s), 0.04, 5), strut('#7a828f', leg(b, s, -1), leg(b, s, 1), 0.04, 5));
  }
  for(let y = 0.6; y < TH - 0.6; y += 0.42) parts.push([IRON, bx(0.42, 0.035, 0.035), mt(0, y, -(1.0 - 0.66*y/TH))]);
  parts.push(['#9a6238', bx(LIFT.gauge*2 + 1.1, 0.3, 0.34), mt(0, TH - 0.5, 0)], [CRIMSON, bx(0.12, 0.36, 0.4), mt(LIFT.gauge + 0.55, TH - 0.5, 0)], [CRIMSON, bx(0.12, 0.36, 0.4), mt(-LIFT.gauge - 0.55, TH - 0.5, 0)], ['#f6f9ff', bx(LIFT.gauge*2 + 1.1, 0.09, 0.42), mt(0, TH - 0.31, 0)], ['#ffd23f', cyl(1.02, 1.02, 0.7, 4), mt(0, 1.1, 0, 0, Math.PI/4)]);
  for(const sx of [-1, 1]){
    parts.push(strut('#9a6238', [sx*0.3, TH - 1.5, 0], [sx*(LIFT.gauge - 0.2), TH - 0.62, 0], 0.07, 6), [CRIMSON, bx(0.09, 0.14, 1.7), mt(sx*LIFT.gauge + 0.12, TH - 0.2, 0)]);
    for(const z of [-0.7, -0.23, 0.23, 0.7]) parts.push([IRON, cyl(0.15, 0.15, 0.12, 12), mt(sx*LIFT.gauge, TH - 0.17, z, 0, 0, Math.PI/2)], [BRASS, cyl(0.06, 0.06, 0.16, 8), mt(sx*LIFT.gauge, TH - 0.17, z, 0, 0, Math.PI/2)]);
  }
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
  // chairs, for two: slatted seat and curved back, a bent iron hanger, scrolled arms, a footrest
  LF.n = Math.floor(LF.total/24);
  const wood = [], frame = [], trim = [], h = LIFT.hang, box = (l, a, b, c, m) => l.push({ geo: new THREE.BoxGeometry(a, b, c), m }), bar = (l, a, b, r) => { const [, geo, m] = strut('', a, b, r, 4); l.push({ geo, m }); };
  for(let k = 0; k < 5; k++) box(wood, 1.7, 0.045, 0.1, mt(0, -h - 0.02 + Math.abs(k - 2)*0.008, -0.2 + k*0.12));
  for(let k = 0; k < 5; k++) box(wood, 1.7, 0.1, 0.045, mt(0, -h + 0.13 + k*0.125, -0.28 - k*k*0.008, -0.05 - k*0.05));
  bar(frame, [0, 0, 0], [0, -0.55, 0], 0.045); bar(frame, [-0.94, -0.9, -0.12], [0.94, -0.9, -0.12], 0.035);
  for(const s of [-1, 1]){
    bar(frame, [0, -0.5, 0], [s*0.5, -0.78, -0.08], 0.04); bar(frame, [s*0.5, -0.78, -0.08], [s*0.94, -0.92, -0.12], 0.04);
    bar(frame, [s*0.94, -0.9, -0.12], [s*0.92, -h + 0.72, -0.38], 0.032); bar(frame, [s*0.92, -h + 0.72, -0.38], [s*0.9, -h - 0.04, -0.26], 0.032); bar(frame, [s*0.9, -h - 0.04, -0.26], [s*0.9, -h - 0.04, 0.34], 0.032);
    bar(frame, [s*0.9, -h + 0.3, -0.3], [s*0.9, -h + 0.3, 0.26], 0.03); bar(frame, [s*0.9, -h + 0.3, 0.26], [s*0.9, -h - 0.04, 0.34], 0.026);
    bar(frame, [s*0.5, -h - 0.04, 0.34], [s*0.5, -h - 0.62, 0.62], 0.022);
    trim.push({ geo: new THREE.TorusGeometry(0.09, 0.022, 4, 9), m: mt(s*0.9, -h + 0.16, 0.1, 0, Math.PI/2) }, { geo: new THREE.SphereGeometry(0.05, 5, 4), m: mt(s*0.9, -h + 0.32, 0.28) });
  }
  bar(frame, [-0.7, -h - 0.62, 0.62], [0.7, -h - 0.62, 0.62], 0.028);
  trim.push({ geo: new THREE.CylinderGeometry(0.085, 0.085, 0.16, 7), m: mt(0, -0.02, 0) }, { geo: new THREE.SphereGeometry(0.065, 5, 4), m: mt(0, -0.56, 0) });
  const cm = (l, c) => { const m = new THREE.InstancedMesh(mergeGeos(l), toon(c), LF.n); m.frustumCulled = false; m.castShadow = true; root.add(m); return m; };
  LF.chairs = [cm(wood, '#b5793f'), cm(frame, IRON), cm(trim, BRASS)];
  LF.chairs[1].castShadow = LF.chairs[2].castShadow = false;             // there are a lot of them, and the slats throw shadow enough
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
