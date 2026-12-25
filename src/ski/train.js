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
import { makeMission, stepMission, deckAt } from './mission.js';

const ALL_PRESENTS = TRAILS.reduce((n, sd) => n + PRESENTS[sd.key].length, 0);
function presentKey(side, id){ return TRAILS[side].key + ':' + id; }
/* what's aboard: presents, and whatever the control box put in the empty places */
function trainLoad(S){ return S.depot.size + S.supplies.size; }
function supplyKey(key){ return 'x:' + key; }
function trainReady(S){ return trainLoad(S) >= MISSION.need && S.gunners.length > 0; }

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
    // every Bigfoot hanging on holds it back
    const top = TRAIN.top*(S.ride ? Math.max(MISSION.crawl, 1 - MISSION.drag*S.ride.m.hang) : 1);
    T.v = Math.min(T.v > top ? Math.max(top, T.v - 3*dt) : Math.min(top, T.v + TRAIN.accel*dt), Math.sqrt(2*TRAIN.brake*Math.max(0, to)));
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

const _deck = {};
function canBoardTrain(S){
  const T = S.train;
  if(S.ride || S.toss || T.state !== 'boarding') return false;
  const p = trainPoint(S.M, T, 1.5);
  return Math.hypot(p.x - S.dog.x, p.z - S.dog.z) < TRAIN.reach;
}
/* on the back. Whatever was on the leash stays behind (sim.js lets go of it first). */
function boardTrain(S){
  const d = S.dog;
  S.ride = { t: 0, x0: d.x, y0: d.y, z0: d.z, barked: false, u: TRAIN.perch, v: 0, goal: 5, wait: 0, mate: 0, yap: 0, m: makeMission(S) };
  S.wild.list.length = 0; S.trick = null; S.airTricks = [];
}
/* The pup's in charge of the pup. Somebody climbing about on the presents, or hanging on: run to him
   and bark. A skier flat on their back: go and dig. Nobody: stroll about, stop, have a look.
   Returns where it wants to be, how fast, and whoever it has its eye on. */
const _task = {};
function guardThink(S, dt){
  const R = S.ride, m = R.m;
  let best = null, bs = 1e9;
  if(m.state === 'run') for(const f of m.foes){
    if(f.state !== 'wagon' && f.state !== 'hang' && f.state !== 'leap') continue;
    const q = (f.state === 'wagon' ? 0 : 5) + Math.abs(f.u - R.u)*0.6 - (f.id === R.mate ? 3 : 0);
    if(q < bs){ bs = q; best = f; }
  }
  R.mate = best ? best.id : 0;
  _task.foe = best; _task.sp = MISSION.trot;
  if(best){
    _task.u = best.u;
    const near = Math.abs(best.u - R.u) < MISSION.shake*0.6 && best.state !== 'leap';
    R.yap = near && m.shakeCd <= 0 ? R.yap + dt : 0;
    if(R.yap > MISSION.yap){ R.yap = 0; R.barked = true; tEmit(S, 'bark', { x: S.dog.x, z: S.dog.z }); }
    return _task;
  }
  R.yap = 0;
  if(m.state === 'run' && S.gunners.some((g, i) => m.down[i] > 0)){ _task.u = TRAIN.snowAt; return _task; }
  if(Math.abs(R.goal - R.u) < 0.3 && (R.wait -= dt) <= 0){ R.goal = lerp(1.2, 25.5, Math.random()); R.wait = 1.5 + Math.random()*2.5; }
  _task.u = R.goal; _task.sp = MISSION.stroll;
  return _task;
}
function stepRide(S, inp, dt){
  const R = S.ride, d = S.dog, T = S.train, m = R.m;
  R.t += dt;
  const aboard = R.t >= 0.55, w = guardThink(S, dt), gap = w.u - R.u;
  const want = !aboard ? 0 : Math.abs(gap) < 0.15 ? 0 : clamp(gap*5, -w.sp, w.sp);
  R.v += clamp(want - R.v, -30*dt, 30*dt);
  R.u = clamp(R.u + R.v*dt, TRAIN.walk[0], TRAIN.walk[1]);
  if(R.u === TRAIN.walk[0] && R.v < 0 || R.u === TRAIN.walk[1] && R.v > 0) R.v = 0;
  const p = trainPoint(S.M, T, R.u), yaw = Math.atan2(p.dx, 1), D = deckAt(R.u, _deck), y = p.y + D.y, x = p.x + D.l;
  d.px = d.x; d.pz = d.z; R.tilt = p.dy + D.dy; R.surface = R.u > 7.2 && R.u < 13.4 ? 'wood' : R.u > 24 ? 'ballast' : 'wood';
  d.running = false; d.sprinting = false; d.stunT = 0; d.tumbleT = 0; d.ice = 0; d.gPrev = d.tPrev = null;
  if(!aboard){
    // the leap aboard
    const u = R.t/0.55;
    d.x = lerp(R.x0, x, u); d.z = lerp(R.z0, p.z, u); d.y = lerp(R.y0, y, u) + Math.sin(u*Math.PI)*1.3;
    d.air = true; d.vy = 3*(1 - 2*u); d.speed = 0;
  }else{
    d.x = x; d.z = p.z; d.y = y; d.air = false; d.speed = Math.abs(R.v); d.vy = 0;
    // nose the way it's going; standing still, at whoever it's barking at, or out over the side
    const face = d.speed > 0.6 ? yaw + (R.v > 0 ? 0 : Math.PI) : w.foe ? Math.atan2(w.foe.x - d.x, w.foe.z - d.z) : m.state === 'run' ? yaw + Math.sin(R.goal*9)*1.8 : yaw + 1.3;
    d.yaw += clamp(angDiff(face, d.yaw), -11*dt, 11*dt);
  }
  d.vx = p.dx*T.v; d.vz = T.v;
  stepMission(S, inp, dt);
}

export { ALL_PRESENTS, presentKey, supplyKey, trainLoad, trainReady, makeTrain, trainPoint, dropOff, stepTrain, collideTrain, canBoardTrain, boardTrain, stepRide };
