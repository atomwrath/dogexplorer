/* The Present Express. A little train waits in the village while you bring presents down, one at
   a time, into its open wagon. With MISSION.need of them aboard, and a skier brought down too to
   man the snowball wagon, it's ready: jump on the back and it sets off for the orphanage at the
   bottom of the mountain, and mission.js takes over. It never leaves without you. PURE:
   ski-train.js draws it.

   The line is a formula like the rest of the valley (terrain.js trackAt). `T.z` is where the
   BACK of the train is; everything else hangs off that. */
import { clamp, lerp } from '../core/math.js';
import { SKI, TRAIN, PRESENTS, TRAILS, MISSION } from './tuning.js';
import { trackAt, angDiff } from './terrain.js';
import { makeMission, stepMission } from './mission.js';

const ALL_PRESENTS = TRAILS.reduce((n, sd) => n + PRESENTS[sd.key].length, 0);
function presentKey(side, id){ return TRAILS[side].key + ':' + id; }
function trainReady(S){ return S.depot.size >= MISSION.need && S.gunners.length > 0; }

function makeTrain(){ return { state: 'station', z: TRAIN.rear, v: 0, t: 0 }; }
/* a point `ahead` metres along the line from the back of the train */
function trainPoint(M, T, ahead){
  const a = trackAt(M, T.z), L = Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy);
  return trackAt(M, T.z + ahead/L);
}
/* where a present is handed over */
function dropOff(S){
  return S.cargo && !S.ride ? trainPoint(S.M, S.train, TRAIN.wagonAt) : null;
}
function tEmit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }

function stepTrain(S, dt){
  const T = S.train, d = S.dog;
  T.t += dt;
  if(T.state === 'station'){
    if(trainReady(S) && d.z > SKI.finishZ - 40 && Math.hypot(d.x - TRAIN.x, d.z - T.z) < 150){
      T.state = 'boarding'; T.t = 0;
      tEmit(S, 'allaboard', {});
    }
  }else if(T.state === 'boarding'){
    // steam up, and more presents welcome, until you jump on
    if(S.ride && S.ride.t > 1.6){ T.state = 'rolling'; T.t = 0; tEmit(S, 'depart', {}); }
  }else if(T.state === 'rolling'){
    const a = trackAt(S.M, T.z), L = Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy);
    const to = (TRAIN.stopZ - T.z)*L;
    T.v = Math.min(T.v + TRAIN.accel*dt, TRAIN.top, Math.sqrt(2*TRAIN.brake*Math.max(0, to)));
    if(to < 0.02){ T.v = 0; T.state = 'home'; }
    T.z += T.v*dt/L;
  }
}

/* it's solid: bodies slide along its side */
function collideTrain(S, b, rad){
  const T = S.train;
  if(b.z < T.z - 2 || b.z > T.z + TRAIN.len + 2) return;
  const a = trackAt(S.M, b.z), off = b.x - a.x, min = 1.35 + rad;
  if(Math.abs(off) >= min || b.y > a.y + 3 || b.y < a.y - 2.2) return;
  if(b.z < T.z && b.pz <= b.z || b.z > T.z + TRAIN.len){                 // into the buffers
    b.z = b.z < T.z ? T.z - 2 : T.z + TRAIN.len + 2;
    b.vz = b.z < T.z ? Math.min(0, b.vz) : Math.max(0, b.vz);
    return;
  }
  const sg = off < 0 ? -1 : 1;
  b.x = a.x + sg*min;
  if(b.vx*sg < 0) b.vx = 0;
}

function canBoardTrain(S){
  const T = S.train;
  if(S.ride || S.toss || T.state !== 'boarding') return false;
  const p = trainPoint(S.M, T, 1.5);
  return Math.hypot(p.x - S.dog.x, p.z - S.dog.z) < TRAIN.reach;
}
/* on the back. Whatever was on the leash stays behind (sim.js lets go of it first). */
function boardTrain(S){
  const d = S.dog;
  S.ride = { t: 0, x0: d.x, y0: d.y, z0: d.z, barked: false, m: makeMission(S) };
  S.wild.list.length = 0; S.trick = null; S.airTricks = [];
}
function stepRide(S, inp, dt){
  const R = S.ride, d = S.dog, T = S.train;
  R.t += dt;
  const p = trainPoint(S.M, T, TRAIN.perch), yaw = Math.atan2(p.dx, 1), y = p.y + TRAIN.deck;
  d.px = d.x; d.pz = d.z; R.tilt = p.dy;
  d.running = false; d.sprinting = false; d.stunT = 0; d.tumbleT = 0; d.ice = 0; d.gPrev = d.tPrev = null;
  if(R.t < 0.55){
    // the leap aboard
    const u = R.t/0.55;
    d.x = lerp(R.x0, p.x, u); d.z = lerp(R.z0, p.z, u); d.y = lerp(R.y0, y, u) + Math.sin(u*Math.PI)*1.3;
    d.air = true; d.vy = 3*(1 - 2*u); d.speed = 0;
  }else{
    d.x = p.x; d.z = p.z; d.y = y; d.air = false; d.speed = 0; d.vy = 0;
    // on guard: facing whoever's nearest, and jumping up at anyone on the wagon
    let near = null, nd = 40;
    for(const f of R.m.foes) if(f.state !== 'tumble'){ const q = Math.hypot(f.x - d.x, f.z - d.z); if(q < nd){ nd = q; near = f; } }
    const want = near ? Math.atan2(near.x - d.x, near.z - d.z) : R.m.state === 'run' ? yaw - 0.5*Math.sin(R.t*0.4) : yaw + 1.3;
    d.yaw += clamp(angDiff(want, d.yaw), -5*dt, 5*dt);
  }
  d.vx = p.dx*T.v; d.vz = T.v;
  stepMission(S, inp, dt);
}

export { ALL_PRESENTS, presentKey, trainReady, makeTrain, trainPoint, dropOff, stepTrain, collideTrain, canBoardTrain, boardTrain, stepRide };
