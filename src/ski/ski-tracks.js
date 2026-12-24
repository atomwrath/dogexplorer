/* Tracks in the snow: two ski lines behind the skier, a skid smear where they tumbled,
   and a dotted line of paw prints behind the pup. They stay for the session -- ride the
   lift and you'll see your earlier runs on the hill.

   Each trail is a ring buffer of quads in ONE preallocated BufferGeometry, written as the
   bodies move and uploaded with updateRange, so laying a metre of track costs a few dozen
   floats, not the whole buffer. Lines break wherever the skis leave the snow, so a jump
   leaves a gap between take-off and landing like a real one. Drawn a couple of cm above
   the snow with polygonOffset so they never flicker into the terrain. */
import { groundAt } from './terrain.js';

const TRACK_SET = [];

function makeTrail(scene, opt){
  const Q = opt.quads;
  const pos = new Float32Array(Q*12);
  const idx = new Uint32Array(Q*6);
  for(let q = 0; q < Q; q++){
    const v = q*4, o = q*6;
    idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
    idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3;
  }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshBasicMaterial({ color: opt.color, transparent: true, opacity: opt.opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  scene.add(mesh);
  const T = { Q, pos, attr, mesh, w: opt.width, step: opt.step, dotted: !!opt.dotted, q: 0,
              last: null, lo: Infinity, hi: -1, flip: 1 };
  TRACK_SET.push(T);
  return T;
}

function writeQuad(T, a, b, c, d){
  const o = T.q*12, p = T.pos;
  p[o] = a[0]; p[o + 1] = a[1]; p[o + 2] = a[2];
  p[o + 3] = b[0]; p[o + 4] = b[1]; p[o + 5] = b[2];
  p[o + 6] = c[0]; p[o + 7] = c[1]; p[o + 8] = c[2];
  p[o + 9] = d[0]; p[o + 10] = d[1]; p[o + 11] = d[2];
  T.lo = Math.min(T.lo, T.q); T.hi = Math.max(T.hi, T.q);
  T.q = (T.q + 1)%T.Q;
}

/* Lay track at (x, z) heading `yaw` (forward = (sin, cos)); `on` false breaks the line. */
function trailPoint(T, M, x, z, yaw, on, width){
  if(!on){ T.last = null; return; }
  if(T.last && Math.hypot(x - T.last.x, z - T.last.z) < T.step) return;
  const w = (width || T.w)/2;
  const px = Math.cos(yaw), pz = -Math.sin(yaw);
  const y = groundAt(M, x, z) + 0.025;
  if(T.dotted){
    // a paw print, alternating left and right of the line
    const ox = x + px*T.flip*w*1.4, oz = z + pz*T.flip*w*1.4;
    T.flip = -T.flip;
    const fx = Math.sin(yaw)*w*1.3, fz = Math.cos(yaw)*w*1.3;
    const yy = groundAt(M, ox, oz) + 0.025;
    writeQuad(T, [ox - px*w - fx, yy, oz - pz*w - fz], [ox + px*w - fx, yy, oz + pz*w - fz],
                 [ox + px*w + fx, yy, oz + pz*w + fz], [ox - px*w + fx, yy, oz - pz*w + fz]);
    T.last = { x, z };
    return;
  }
  const L = [x - px*w, y, z - pz*w], R = [x + px*w, y, z + pz*w];
  if(T.last && Math.hypot(x - T.last.x, z - T.last.z) < 4) writeQuad(T, T.last.L, T.last.R, R, L);
  T.last = { x, z, L, R };
}

function flushTrails(){
  for(const T of TRACK_SET){
    if(T.hi < 0) continue;
    T.attr.updateRange.offset = T.lo*12;
    T.attr.updateRange.count = (T.hi - T.lo + 1)*12;
    T.attr.needsUpdate = true;
    T.lo = Infinity; T.hi = -1;
  }
}

let TRK = null;
function buildTracks(scene){
  TRK = {
    skiL: makeTrail(scene, { quads: 3200, width: 0.1, step: 0.6, color: '#8ea6c6', opacity: 0.55 }),
    skiR: makeTrail(scene, { quads: 3200, width: 0.1, step: 0.6, color: '#8ea6c6', opacity: 0.55 }),
    skid: makeTrail(scene, { quads: 600, width: 1.0, step: 0.5, color: '#9fb4d2', opacity: 0.5 }),
    paws: makeTrail(scene, { quads: 2400, width: 0.11, step: 0.42, color: '#7f97b8', opacity: 0.55, dotted: true }),
  };
  return TRK;
}

/* Called once per frame with the sim state. */
function updateTracks(S){
  if(!TRK) return;
  const M = S.M, k = S.skier, d = S.dog;
  const onSnow = S.mode !== 'solo' && !k.air && (k.state === 'ski' || k.state === 'loose') && k.speed > 0.3 && !S.toss;
  const px = Math.cos(k.yaw), pz = -Math.sin(k.yaw);
  // in a snowplow the skis splay into a wedge, so the lines spread
  // a sled's two runners sit wider than a skier's skis
  const gap = S.mode === 'sled' ? Math.max(0.3, (S.cargo ? S.cargo.size : 0.6)*0.42) : 0.13 + (k.plowT > 0 ? 0.12 : 0);
  trailPoint(TRK.skiL, M, k.x - px*gap, k.z - pz*gap, k.yaw, onSnow);
  trailPoint(TRK.skiR, M, k.x + px*gap, k.z + pz*gap, k.yaw, onSnow);
  const sliding = k.state === 'tumble' && !k.air && k.speed > 0.5;
  const mv = Math.atan2(k.vx, k.vz);
  trailPoint(TRK.skid, M, k.x, k.z, sliding ? mv : k.yaw, sliding);
  trailPoint(TRK.paws, M, d.x, d.z, d.yaw, !d.air && d.speed > 0.4 && !S.toss && !S.riding);
  flushTrails();
}

export { buildTracks, updateTracks };
