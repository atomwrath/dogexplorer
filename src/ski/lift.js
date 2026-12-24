/* The chairlift, as a thing you ride: the shape of its cable from the village to the summit, and
   the trip up it. PURE: ski-lift.js draws the stations, the towers and the chairs, along the
   same cable. */
import { clamp } from '../core/math.js';
import { LIFT } from './tuning.js';
import { terrainAt, groundAt } from './terrain.js';

/* the up-going cable: straight runs from tower to tower, low at each station to load */
function liftPath(M){
  const L = M.lifts[0];
  if(L.path) return L.path;
  const px = L.dz, pz = -L.dx, last = L.towers.length - 1, pts = [];
  L.towers.forEach((t, i) => pts.push({ x: t.x - px*LIFT.gauge, z: t.z - pz*LIFT.gauge, y: terrainAt(M.G, t.x, t.z) + (i === 0 || i === last ? LIFT.stationH : LIFT.towerH) }));
  let len = 0;
  const seg = [];
  for(let i = 0; i < last; i++){ const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); seg.push({ a, b, len: l, at: len }); len += l; }
  return L.path = { pts, seg, len, yaw: Math.atan2(L.dx, L.dz) };
}
function sagOf(len){ return Math.min(1.2, len*0.016); }
/* the clamp on the cable, u metres up it */
function cablePoint(M, u, out){
  const P = liftPath(M), q = clamp(u, 0, P.len);
  let s = P.seg[P.seg.length - 1];
  for(const g of P.seg) if(q < g.at + g.len){ s = g; break; }
  const f = clamp((q - s.at)/s.len, 0, 1);
  out.x = s.a.x + (s.b.x - s.a.x)*f; out.z = s.a.z + (s.b.z - s.a.z)*f;
  out.y = s.a.y + (s.b.y - s.a.y)*f - Math.sin(f*Math.PI)*sagOf(s.len);
  out.yaw = P.yaw;
  return out;
}
/* where a chair's seat is */
function seatPoint(M, u, out){ cablePoint(M, u, out); out.y -= LIFT.hang; return out; }

/* how far up after t seconds: eases away, runs steadily, eases in */
function liftAt(len, t){
  const T = LIFT.ride, r = LIFT.ramp, v = len/(T - r);
  if(t < r) return v*t*t/(2*r);
  if(t > T - r){ const q = Math.max(0, T - t); return len - v*q*q/(2*r); }
  return v*(t - r/2);
}
function sitOnLift(S){
  const d = S.dog, L = S.lift, p = seatPoint(S.M, L.u, {});
  if(L.mate){ p.x -= Math.cos(p.yaw)*0.45; p.z += Math.sin(p.yaw)*0.45; }          // budge up
  Object.assign(d, { x: p.x, y: p.y, z: p.z, px: p.x, pz: p.z, vx: 0, vz: 0, vy: 0, yaw: p.yaw, air: false, speed: 0,
    running: false, sprinting: false, stunT: 0, tumbleT: 0, ice: 0, locked: false, gPrev: null, tPrev: null });
}
/* Call on a sim that's just been reset: the pup is in a chair at the bottom. */
function boardLift(S, mate){ S.lift = { t: 0, u: LIFT.board, mate: !!mate }; sitOnLift(S); }
function stepLift(S, dt){
  const L = S.lift, len = liftPath(S.M).len;
  L.t += dt;
  L.u = LIFT.board + liftAt(len - LIFT.board - LIFT.off, L.t);
  sitOnLift(S);
  if(L.t >= LIFT.ride) leaveLift(S);
}
/* off at the top: a hop down, already running clear of the chair */
function leaveLift(S){
  const d = S.dog, L = S.lift;
  if(!L) return;
  L.u = liftPath(S.M).len - LIFT.off;
  sitOnLift(S);
  S.lift = null;
  d.yaw = liftPath(S.M).yaw + LIFT.turn;
  d.vx = Math.sin(d.yaw)*4; d.vz = Math.cos(d.yaw)*4; d.vy = 2.2; d.air = true; d.airT = 0;
  d.y = Math.max(d.y, groundAt(S.M, d.x, d.z) + 0.3);
  S.events.push({ type: 'topped', x: d.x, z: d.z });
}

export { liftPath, cablePoint, seatPoint, sagOf, boardLift, stepLift, leaveLift };
