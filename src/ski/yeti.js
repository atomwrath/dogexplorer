/* The Bigfoots, winter coat and all: an abominable snowman, built facing +z (the sim's forward) and
   about 2.9 m tall. Barrel chest and hunched shoulders, arms down to his knees, a shaggy white
   coat made of hanging tufts, slate-blue hide where the fur's worn thin, short curved horns, an
   underbite, and icicles in his beard. A dark rim round the whole of him keeps him easy to see
   against the snow. Six moving parts, each merged by colour; every one after the first is a clone. */
import { mulberry32 } from '../core/math.js';
import { mt, mergeGeos } from './ski-scene.js';
import { carOf, ballGeo, bx, cyl } from './ski-train.js';

const FUR = '#f3f8ff', FUR2 = '#bcd4ee', FUR3 = '#7fa5d0', HIDE = '#3d6596', HIDE2 = '#2a4468', HORN = '#4a4440', TUSK = '#fff6dc';
const YETI = { parts: null, rim: null };

/* Tufts all over an ellipsoid (centre c, radii r), hanging down and outwards. `rows` is a list of
   [height -1..1, how many, length]; skip(angle, height) leaves places bare (angle 0 is his front). */
function shag(P, rnd, c, r, rows, skip){
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion();
  rows.forEach(([h, n, len], k) => {
    for(let i = 0; i < n; i++){
      const a = (i + (k%2)*0.5 + (rnd() - 0.5)*0.5)/n*Math.PI*2, w = Math.sqrt(Math.max(0, 1 - h*h));
      const nx = Math.sin(a)*w, nz = Math.cos(a)*w;
      if(skip && skip(Math.atan2(nx, nz), h)) continue;
      const L = len*(0.8 + rnd()*0.45), wide = L*0.36;
      dir.set(nx*0.75, -1 + Math.max(0, h)*0.35, nz*0.75).normalize();
      q.setFromUnitVectors(up, dir);
      const at = new THREE.Vector3(c[0] + nx*r[0]*0.93, c[1] + h*r[1]*0.93, c[2] + nz*r[2]*0.93).addScaledVector(dir, L*0.3);
      const tone = h < -0.45 ? FUR3 : (i + k)%3 === 0 ? FUR2 : FUR;
      P.push([tone, new THREE.ConeGeometry(wide, L, 5), new THREE.Matrix4().compose(at, q.clone(), new THREE.Vector3(1, 1, 1))]);
    }
  });
}
function yetiParts(){
  const rnd = mulberry32(77), body = [], head = [], arms = [], legs = [], egg = (P, col, c, r, n) => P.push([col, ballGeo(1, n || 14), mt(c[0], c[1], c[2], 0, 0, 0, r[0], r[1], r[2])]);
  // the middle of him: hips, a big chest leaning forward, and a hump of shoulders
  egg(body, FUR, [0, 0.22, 0], [0.6, 0.56, 0.5]);
  egg(body, FUR, [0, 0.82, 0.03], [0.82, 0.62, 0.58]);
  egg(body, FUR2, [0, 1.22, -0.14], [0.66, 0.42, 0.46]);
  egg(body, HIDE, [0, 0.62, 0.34], [0.46, 0.5, 0.32]);
  for(const s of [-1, 1]) egg(body, HIDE, [s*0.2, 0.9, 0.42], [0.25, 0.2, 0.2], 10);
  egg(body, HIDE2, [0, 0.42, 0.645], [0.045, 0.045, 0.03], 8);
  const bare = (a, h) => Math.abs(a) < 0.62 && h < 0.62 && h > -0.7;
  shag(body, rnd, [0, 0.22, 0], [0.6, 0.56, 0.5], [[0.05, 13, 0.4], [-0.5, 13, 0.42], [-0.85, 8, 0.38]], (a, h) => Math.abs(a) < 0.5 && h > -0.3);
  shag(body, rnd, [0, 0.82, 0.03], [0.82, 0.62, 0.58], [[0.6, 14, 0.36], [0.15, 17, 0.42], [-0.35, 16, 0.42]], bare);
  shag(body, rnd, [0, 1.22, -0.14], [0.66, 0.42, 0.46], [[0.75, 9, 0.34], [0.2, 14, 0.42], [-0.3, 12, 0.4]], a => Math.abs(a) < 0.5);
  // head: low between the shoulders, jaw first
  egg(head, FUR, [0, 0.06, -0.03], [0.4, 0.42, 0.38]);
  egg(head, HIDE, [0, -0.02, 0.17], [0.32, 0.31, 0.27]);
  egg(head, HIDE, [0, -0.21, 0.27], [0.29, 0.17, 0.21]);
  egg(head, HIDE2, [0, 0.01, 0.45], [0.1, 0.07, 0.07], 10);
  for(const s of [-1, 1]) head.push([HIDE2, ballGeo(0.024, 6), mt(s*0.045, -0.02, 0.505)]);
  head.push(['#241a2b', ballGeo(1, 12), mt(0, -0.17, 0.4, 0, 0, 0, 0.2, 0.065, 0.1)]);
  for(const x of [-0.09, -0.03, 0.03, 0.09]) head.push([TUSK, bx(0.045, 0.045, 0.03), mt(x, -0.135, 0.485 - Math.abs(x)*0.25)]);
  for(const s of [-1, 1]){
    head.push([TUSK, new THREE.ConeGeometry(0.04, 0.17, 7), mt(s*0.145, -0.13, 0.46, 0.1, 0, -s*0.12)]);
    head.push(['#ffe45c', ballGeo(0.066, 10), mt(s*0.125, 0.1, 0.4)], ['#1a1420', ballGeo(0.03, 7), mt(s*0.118, 0.095, 0.458)]);
    // brows, knitted
    head.push([FUR2, new THREE.ConeGeometry(0.075, 0.32, 6), mt(s*0.15, 0.205, 0.41, 0, 0, s*1.95, 1, 1, 0.8)], [FUR, new THREE.ConeGeometry(0.06, 0.24, 6), mt(s*0.2, 0.25, 0.38, 0, 0, -s*1.05)]);
    // horns: out, then up
    head.push([HORN, cyl(0.075, 0.095, 0.17, 9), mt(s*0.36, 0.28, -0.02, 0, 0, -s*1.15)], [HORN, cyl(0.05, 0.077, 0.17, 9), mt(s*0.47, 0.38, -0.01, 0, 0, -s*0.55)], [HORN, new THREE.ConeGeometry(0.052, 0.2, 9), mt(s*0.5, 0.54, 0, 0, 0, s*0.12)]);
    egg(head, HIDE, [s*0.4, 0.06, 0.02], [0.07, 0.11, 0.05], 8);
  }
  shag(head, rnd, [0, 0.06, -0.03], [0.4, 0.42, 0.38], [[0.85, 6, 0.24], [0.45, 11, 0.28], [0, 12, 0.32], [-0.45, 11, 0.34]], (a, h) => Math.abs(a) < 0.95 && h < 0.7);
  for(let i = -3; i <= 3; i++){       // beard, and what's frozen into it
    head.push([i%2 ? FUR : FUR2, new THREE.ConeGeometry(0.085, 0.34, 5), mt(i*0.085, -0.4 + Math.abs(i)*0.03, 0.36 - Math.abs(i)*0.045, Math.PI + 0.12, 0, -i*0.08)]);
    if(i%2) head.push(['#a9e4ff', new THREE.ConeGeometry(0.028, 0.26, 6), mt(i*0.075, -0.46, 0.43 - Math.abs(i)*0.04, Math.PI)]);
  }
  head.push([FUR, new THREE.ConeGeometry(0.12, 0.34, 6), mt(0, 0.52, -0.02, -0.35)], [FUR2, new THREE.ConeGeometry(0.09, 0.26, 6), mt(0.1, 0.48, 0.06, 0.3, 0, -0.4)], [FUR, new THREE.ConeGeometry(0.09, 0.26, 6), mt(-0.1, 0.48, 0.05, 0.2, 0, 0.4)]);
  // an arm, hanging from the shoulder: the fur's longest on the forearm
  egg(arms, FUR, [0, -0.08, 0], [0.3, 0.32, 0.3]);
  egg(arms, FUR, [0, -0.42, 0], [0.2, 0.36, 0.21]);
  egg(arms, FUR, [0, -0.86, 0.02], [0.24, 0.36, 0.24]);
  shag(arms, rnd, [0, -0.08, 0], [0.3, 0.32, 0.3], [[0.5, 8, 0.3], [-0.1, 10, 0.34]]);
  shag(arms, rnd, [0, -0.42, 0], [0.2, 0.36, 0.21], [[-0.2, 8, 0.32]]);
  shag(arms, rnd, [0, -0.86, 0.02], [0.24, 0.36, 0.24], [[0.35, 9, 0.34], [-0.15, 10, 0.36], [-0.55, 9, 0.28]]);
  egg(arms, HIDE, [0, -1.27, 0.04], [0.19, 0.19, 0.15], 10);
  for(const f of [-1, 0, 1]) arms.push([HIDE, ballGeo(1, 8), mt(f*0.115, -1.44, 0.08, 0.25, 0, f*0.2, 0.06, 0.13, 0.065)], [HORN, new THREE.ConeGeometry(0.034, 0.12, 6), mt(f*0.14, -1.58, 0.12, Math.PI - 0.25, 0, f*0.2)]);
  // a leg, from the hip, and a foot to leave a proper print
  egg(legs, FUR, [0, -0.32, 0], [0.31, 0.46, 0.32]);
  shag(legs, rnd, [0, -0.32, 0], [0.31, 0.46, 0.32], [[0.2, 10, 0.36], [-0.25, 11, 0.38], [-0.62, 10, 0.34]]);
  egg(legs, HIDE, [0, -0.93, 0.13], [0.23, 0.13, 0.38], 12);
  for(const f of [-1, 0, 1]) legs.push([HIDE, ballGeo(0.095, 8), mt(f*0.135, -0.96, 0.46 - Math.abs(f)*0.05)], [HORN, new THREE.ConeGeometry(0.036, 0.12, 6), mt(f*0.14, -0.975, 0.58 - Math.abs(f)*0.05, Math.PI/2)]);
  return { body, head, arms, legs };
}
/* the same shape a little fatter, dark, and inside out: only its edges show */
function rimMesh(list){
  const g = mergeGeos(list.map(([, geo, m]) => ({ geo, m }))), p = g.attributes.position.array, n = g.attributes.normal.array;
  for(let i = 0; i < p.length; i++) p[i] += n[i]*0.036;
  if(!YETI.rim) YETI.rim = new THREE.MeshBasicMaterial({ color: '#22395c', side: THREE.BackSide });
  return new THREE.Mesh(g, YETI.rim);
}
function buildYeti(){
  if(!YETI.parts){
    const P = yetiParts(); YETI.parts = {};
    for(const k in P){ const g = carOf(P[k]); g.add(rimMesh(P[k])); YETI.parts[k] = g; }
  }
  const T = YETI.parts, g = new THREE.Group(), arms = [], legs = [];
  const joint = (to, part, x, y, z) => { const o = new THREE.Group(); o.position.set(x, y, z); o.add(part.clone()); to.add(o); return o; };
  const body = joint(g, T.body, 0, 1.05, 0), head = joint(body, T.head, 0, 1.36, 0.42);
  for(const s of [-1, 1]){ arms.push(joint(body, T.arms, s*0.78, 1.08, 0.02)); legs.push(joint(g, T.legs, s*0.33, 1.05, 0)); }
  return { g, refs: { body, head, arms, legs }, biped: true };
}

export { buildYeti };
