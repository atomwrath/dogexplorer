/* The whole game state and its physics: pup, skier, leash, crashes, pickups, gates,
   runs and scoring. PURE (no THREE, no DOM) -- main.js reads the state to pose the scene
   and drains S.events for sounds, toasts and particles. tools/smoke-ski.mjs drives it
   headless.

   THE LEASH is the game. It is a rope, not a rod: below its length it does nothing at
   all; at its length it becomes a stiff damped spring (k*stretch + c*stretch-rate, never
   pushing). So the pup only steers the skier while the leash is TAUT, and then the skier
   swings toward the pull at a rate that scales with tension. Slack, the skier just runs on
   their skis -- straight, picking up speed down the fall line.

   UNCLIPPING. The pup is the motor and the anchor. When the skier is BEHIND, tension is
   the pup hauling them and the clip holds any load. When the skier is AHEAD of the pup and
   the tension is more than the pup can resist (the steeps, or a pup that stopped dead), the
   skier is towing the dog -- hold that for unhookHold seconds and the clip lets go. A loose
   skier cannot steer: the skis drift to the fall line, wobble, and within a couple of
   seconds it's a yard sale. The pup has to catch up, lick them back to their feet, and
   the clip goes back on.

   WHO'S ON THE LEASH (S.mode): 'solo' -- nobody, just the pup; 'ski' -- a skier; 'sled' -- a
   sled, with or without a present. You start solo at the summit and pick by running up to
   one (hitch / loadCargo), and can let go again there (unhitch). Solo, the "skier" body is
   simply glued to the pup, so gates, treats, zones and scoring need no second version. */
import { clamp, lerp } from '../core/math.js';
import { SECRET, FOLK, SKI, SIDES, TRAILS, END, VILLAGE, WILD, POINTS, TRICKS, DAMAGE, LOAD_MULT, TRAIN, MISSION, SLED_MAX, packSled, comboOf, pupHandling, loadFor } from './tuning.js';
import { terrainAt, groundAt, groundGrad, surfaceAt, pipeHeight, PIPE, obstaclesNear, zoneAt, nearestTrail, trailLen, centrePoint, runCoords, angDiff, rampLiftAt, iceAt, inEndless, END_Z0 } from './terrain.js';
import { makeEndless, growEndless, resetEndless } from './endless.js';
import { boardLift, stepLift } from './lift.js';
import { makeFolk, stepFolk, hailFolk } from './summit.js';
import { supplyKey, trainLoad, presentKey, trainReady, trainPoint, makeTrain, dropOff, stepTrain, collideTrain, canBoardTrain, boardTrain, stepRide } from './train.js';
import { makeWild, stepWild, resetWild, stepToss } from './wildlife.js';
import { makeBoarders, stepBoarders, resetBoarders } from './boarders.js';

const GROUND_STATES = { down: 1, lick: 1, getup: 1, wait: 1 };
const _g = [0, 0];
const _ob = [];

function makeBody(){
  return { x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, air: false, airT: 0, yaw: 0, px: 0, pz: 0, yawRate: 0 };
}

function makeSim(M, pupSize){
  const S = {
    M, time: 0, events: [],
    size: pupSize || 1,
    hand: pupHandling(pupSize || 1),
    dog: Object.assign(makeBody(), { running: false, stamina: SKI.staminaMax, sprinting: false,
      stunT: 0, speed: 0, locked: false, jumpCd: 0 }),
    skier: Object.assign(makeBody(), { state: 'ski', stateT: 0, crashIn: 0, plowT: 0,
      wobble: 0, spinA: 0, spinB: 0, speed: 0, why: '' }),
    wild: null, chaseMul: 1, chasing: null,
    mode: 'ski', cargo: null, hitched: -1, hitchLock: false, banked: null, endGrabs: 0, powderM: 0, load: loadFor('ski'), palletLock: false,
    depot: new Set(), supplies: new Set(), folk: [], gunners: [], lift: null, push: 0, train: makeTrain(), ride: null, rode: false, riding: false, mount: null, hop: null,
    leash: { attached: true, T: 0, dist: 0, len: SKI.leashLen, taut: false, strain: 0, pullT: 0 },
    mods: {},
    barkCd: 0,
    zone: -1, zoneIn: 0, trailS: 0, offTrail: false, nextGate: null,
    trick: null, airTricks: [], boostT: 0, boostCd: {}, patrolT: 0, golden: new Set(),
    run: null, lastRun: null, finished: false,
    taken: new Set(), modTaken: new Set(), gateDone: new Set(), gateMissed: new Set(),
    stats: { crashes: 0, treats: 0 },
  };
  if(!M.end) makeEndless(M);
  S.wild = makeWild();
  S.boarders = makeBoarders();
  resetToSummit(S);
  return S;
}

function setPupSize(S, size){ S.size = size; S.hand = pupHandling(size); }

/* Back to the top: everything on the hill restocked, pup sitting, skier clipped on. */
function resetToSummit(S){
  const d = S.dog, k = S.skier;
  // facing the front gates: black dead ahead, green to one side, blue to the other
  const a0 = -0.62, sx = Math.sin(a0), sz = Math.cos(a0);
  Object.assign(d, { x: sx*20, z: sz*20, tumbleT: 0, popT: 0, offRamp: false, landImpact: null, vx: 0, vz: 0, vy: 0, yaw: a0, air: false, running: false,
    stamina: SKI.staminaMax, stunT: 0, locked: false });
  Object.assign(k, { x: sx*16.5, z: sz*16.5, vx: 0, vz: 0, vy: 0, yaw: a0, air: false, popT: 0, rampVy: 0, airT: 0,
    state: 'ski', stateT: 0, plowT: 0, wobble: 0 });
  d.y = groundAt(S.M, d.x, d.z); k.y = groundAt(S.M, k.x, k.z);
  d.gPrev = d.tPrev = k.gPrev = k.tPrev = null;
  if(S.wild) resetWild(S);
  if(S.boarders) resetBoarders(S);
  S.chaseMul = 1; S.chasing = null;
  d.px = d.x; d.pz = d.z; k.px = k.x; k.pz = k.z;
  S.leash.attached = S.mode !== 'solo'; S.leash.pullT = 0; S.leash.T = 0; S.leash.taut = false; S.leash.strain = 0;
  S.hitched = -1; S.hitchLock = false; S.banked = null; S.endGrabs = 0; S.powderM = 0;
  resetEndless(S.M);
  S.folk = makeFolk(S);
  S.train = makeTrain(); S.ride = null;
  // that trainload has been delivered: fifteen new presents on the pallets
  if(S.rode){ S.rode = false; S.depot.clear(); S.supplies.clear(); S.gunners = []; S.events.push({ type: 'restock' }); }
  S.mods = {}; S.barkCd = 0;
  S.taken.clear(); S.modTaken.clear(); S.gateDone.clear(); S.gateMissed.clear();
  S.run = null; S.finished = false; S.zone = -1; S.zoneIn = 0; S.offTrail = false; S.nextGate = null;
  S.trick = null; S.airTricks = []; S.boostT = 0; S.boostCd = {}; S.patrolT = 0;
  // a present that didn't make it to the train is back on its pallet
  S.cargo = null; S.load = loadFor(S.mode, null); S.palletLock = false; k.tipT = 0;
  S.riding = false; S.mount = null; S.hop = null; S.push = 0; S.lift = null;
  if(S.mode === 'solo') glueSolo(S);
  S.events.push({ type: 'summit' });
}

/* take the chairlift: everything at the top restocked, and the pup in a chair at the bottom */
function takeLift(S, mate){
  setMode(S, 'solo');
  resetToSummit(S);
  boardLift(S, mate);
  glueSolo(S);
}

function emit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }
function mod(S, k){ return (S.mods[k] || 0) > 0; }

/* ------------------------------------------------------------------ helpers */
function speedOf(b){ return Math.hypot(b.vx, b.vz); }
function newRun(side){
  return { active: true, side, t: 0, score: 0, gates: 0, missed: 0, treats: 0, crashes: 0, air: 0, tricks: 0, golden: 0,
    pure: true, offT: 0, sOn: null,                     // kept to the trail it set out on, all the way
    streak: 0, best: 0, metres: SIDES.map(() => 0) };
}
/* score `pts` with the combo (and Super Wax) applied; returns what was actually added */
function award(S, pts, build){
  const run = S.run && S.run.active ? S.run : null;
  if(!run) return 0;
  if(build){ run.streak += build; run.best = Math.max(run.best, run.streak); }
  const v = Math.round(pts*comboOf(run)*(mod(S, 'wax') ? 2 : 1));
  run.score += v;
  return v;
}

/* Shared vertical model. On the ground a body rides the surface; if the ground under it
   falls away faster than gravity could follow (a jump's lip, a sharp roller at speed), it
   leaves the ground and flies until it meets the snow again.

   The vertical speed a grounded body carries (and so launches with) is the terrain's own
   rise under it plus the ramp's slope along its fall line (rampLiftAt) -- not a difference
   of total ground height, which turns a ramp's side edge into a catapult. A landing is
   judged by the speed INTO the slope (along its normal), so touching down on a steep
   landing slope matching its pitch is soft, and only coming down flat-footed hurts. */
const _rl = { h: 0, vy: 0 }, _gn = [0, 0];
function stepVertical(S, b, h){
  const terr = surfaceAt(S.M, b.x, b.z);            // terrain + half pipe
  rampLiftAt(S.M, b.x, b.z, b.vx, b.vz, _rl);
  const gnd = terr + _rl.h;
  const g = SKI.g;
  if(b.air){
    b.vy -= g*h;
    b.y += b.vy*h;
    b.airT += h;
    if(b.y <= gnd){
      groundGrad(S.M, b.x, b.z, _gn);
      const surfVy = _gn[0]*b.vx + _gn[1]*b.vz + _rl.vy;
      const impact = Math.max(0, (surfVy - b.vy)/Math.sqrt(1 + _gn[0]*_gn[0] + _gn[1]*_gn[1]));
      b.y = gnd; b.air = false;
      b.landImpact = impact;
      b.landAir = b.airT;
      b.vy = surfVy;
    }
  }else{
    const follow = (b.tPrev == null ? 0 : (terr - b.tPrev)/h) + _rl.vy;
    const gv = b.gPrev == null ? follow : (gnd - b.gPrev)/h;
    const sp = speedOf(b);
    if(sp > 4 && gv < b.vy - (g*h + 0.6)){
      b.air = true; b.airT = 0;
      // a kicker throws harder than its slope alone would, harder still off a well-timed jump
      if(b.rampVy > 0.4){
        b.vy += b.rampVy*(SKI.rampPop + (b.popT > 0 ? SKI.jumpPop : 0));
        b.offRamp = true; b.popT = 0;
      }else b.offRamp = false;
      /* Off the coping of the half pipe: a real wall is vertical at the lip, so the rider
         goes straight UP and comes back down into the pipe. Drop the velocity carrying
         them out over the deck; keep what's along the pipe. */
      const ph = pipeHeight(b.x, b.z);
      if(ph > PIPE.H*0.5){
        const e = 0.35;
        const gx = pipeHeight(b.x + e, b.z) - pipeHeight(b.x - e, b.z), gz = pipeHeight(b.x, b.z + e) - pipeHeight(b.x, b.z - e);
        const gl = Math.hypot(gx, gz);
        if(gl > 1e-4){
          const nx = gx/gl, nz = gz/gl;
          const out = b.vx*nx + b.vz*nz;
          if(out > 0){
            b.vx -= nx*out; b.vz -= nz*out;
            // air above the coping is what the speed across the floor buys: u^2/2g - H
            const u = b.pipeU != null ? b.pipeU : 6;
            b.vy = Math.min(b.vy, Math.sqrt(Math.max(0, u*u - 2*g*PIPE.H))*0.8 + 0.5);
          }
        }
      }
      b.y += b.vy*h;
      if(b.y < gnd){ b.y = gnd; b.air = false; }
    }else{
      b.y = gnd; b.vy = follow;
      // on the half pipe's floor: remember the speed across it (sets the air at the coping)
      if(terr - terrainAt(S.M.G, b.x, b.z) < 0.02){
        const rc = runCoords(PIPE.side, b.x, b.z);
        if(rc.dist < PIPE.half && rc.s > PIPE.s0 && rc.s < PIPE.s1){
          const c = centrePoint(PIPE.side, rc.s);
          b.pipeU = Math.abs(b.vx*c.px + b.vz*c.pz);
        }
      }
    }
  }
  b.rampVy = b.air ? 0 : _rl.vy;
  b.gPrev = gnd; b.tPrev = terr;
}

/* ------------------------------------------------------------------ who's on the leash */
function glueSolo(S){
  const d = S.dog, k = S.skier;
  k.x = d.x; k.z = d.z; k.y = d.y; k.px = d.px; k.pz = d.pz;
  k.vx = d.vx; k.vz = d.vz; k.vy = d.vy; k.yaw = d.yaw; k.speed = d.speed;
  k.air = d.air; k.airT = d.airT; k.offRamp = d.offRamp; k.ice = 0;
  k.state = 'ski'; k.yawRate = 0;
}
/* clip on to a skier, or the sled, wherever it is at the moment (S.folk[i]) */
function hitch(S, i){
  const h = S.folk[i], d = S.dog, k = S.skier;
  setMode(S, h.kind);
  S.hitched = i; S.leash.attached = true; S.leash.T = 0; S.leash.pullT = 0;
  Object.assign(k, { x: h.x, z: h.z, px: h.x, pz: h.z, vx: 0, vz: 0, vy: 0, air: false, airT: 0, popT: 0, rampVy: 0,
    yaw: Math.atan2(d.x - h.x, d.z - h.z), state: 'ski', stateT: 0, gPrev: null, tPrev: null, landImpact: null, gMag: null });
  k.y = groundAt(S.M, k.x, k.z);
  emit(S, 'hitch', { kind: h.kind, i, x: h.x, z: h.z });
}
/* let go of whatever it is: only at the summit, and it goes back to its place in the line. Skier, sled or
   nobody: change your mind as often as you like until you pass under a gate (and coming back up
   through one gives you the choice again, see checkRun). */
function canUnhitch(S){ return S.mode !== 'solo' && S.zone < 0 && !S.run && S.skier.state === 'ski' && !S.toss; }
function unhitch(S){
  if(!canUnhitch(S)) return false;
  const was = S.mode, k = S.skier, f = S.folk[S.hitched];
  // a skier carries on from here; the sled goes back to its parking place, its present to its pallet
  if(f && f.kind === 'ski'){ f.x = k.x; f.z = k.z; f.y = k.y; f.yaw = k.yaw; f.speed = 0; f.state = 'rest'; f.t = 0; f.restT = 1.5; }
  S.palletLock = true; S.lockAt = null;
  if(S.riding || S.mount){ S.riding = false; S.mount = null; S.dog.air = false; S.dog.y = groundAt(S.M, S.dog.x, S.dog.z); }
  S.hop = null;
  setMode(S, 'solo');
  S.leash.attached = false; S.leash.T = 0; S.leash.taut = false; S.leash.strain = 0;
  // standing right by someone's place? don't clip straight back on: step away first
  S.hitchLock = true;
  S.hitched = -1;
  glueSolo(S);
  emit(S, 'unhitch', { was, x: S.dog.x, z: S.dog.z });
  return true;
}
/* What the pup can pick up at the summit just by running up to it: a present off its pallet
   (its sled comes with it), the empty sled, or a skier who has stopped for a bark. */
function onPallet(S, p){
  return !S.depot.has(presentKey(p.side, p.id)) && !(S.cargo && S.cargo.items.some(q => q.dest === p.side && q.id === p.id));
}
function checkLineup(S){
  const d = S.dog;
  if(S.zone >= 0 || S.run || S.riding || S.mount) return;
  const near = (o, r) => Math.hypot(d.x - o.x, d.z - o.z) < r;
  // a pallet you've just taken from (or put back on) doesn't grab you again until you've stepped away
  if(S.palletLock && !S.M.pallets.some(p => near(p, 3.4) && (!S.lockAt || S.lockAt === p.side + ':' + p.id))) S.palletLock = false;
  if(!S.palletLock && !(S.cargo && S.cargo.items.length >= SLED_MAX)) for(const p of S.M.pallets) if(near(p, 2.1) && onPallet(S, p)){
    loadCargo(S, p.side, p.present);
    return;
  }
  if(S.hitchLock && !S.folk.some(f => f.kind === 'sled' && near(f, 2.7))) S.hitchLock = false;
  const had = S.mode !== 'solo';
  if(had && !canUnhitch(S)) return;
  for(const f of S.folk) if(f.i !== S.hitched && (f.kind === 'sled' ? !S.hitchLock && near(f, 2) : f.state === 'hail' && near(f, 2.3))){
    // already got someone? swap: the old one's let go as the new one's clipped on
    if(had){ unhitch(S); S.events.pop(); }
    hitch(S, f.i);
    return;
  }
}
/* the pup on its own takes the falls itself: a roll in the snow and back on its feet */
function soloCrash(S, why){
  const d = S.dog;
  if(d.tumbleT > 0) return;
  S.trick = null; S.airTricks = []; S.airPts = 0;
  d.tumbleT = 1.1; d.stunT = Math.max(d.stunT, 1.4);
  d.spinS = Math.random() < 0.5 ? -1 : 1;
  d.vx *= 0.35; d.vz *= 0.35;
  S.stats.crashes++;
  if(S.run && S.run.active){ S.run.crashes++; S.run.score += POINTS.crash; S.run.streak = 0; }
  emit(S, 'soloCrash', { why, x: d.x, z: d.z });
}

/* The pup's own jump: hop a rock, a snowman, or the skier. Trees are too tall. */
function dogJump(S, inp){
  const d = S.dog, k = S.skier;
  if(canBoardTrain(S)){ takeTrain(S); return; }
  if(S.riding){ hopOff(S, inp); return; }
  if(startTrick(S)) return;                          // skier's in the air: throw a trick
  if(d.air || d.locked || d.jumpCd > 0 || S.mount) return;
  // next to an empty sled: the jump goes ONTO it
  if(canBoard(S) && Math.hypot(k.x - d.x, k.z - d.z) < SKI.boardReach){
    const far = Math.hypot(k.x - d.x, k.z - d.z);
    S.mount = { t: 0, x0: d.x, y0: d.y, z0: d.z, dur: 0.35 + far*0.07, peak: 0.8 + far*0.15 };
    d.air = true; d.jumpCd = 0.3;
    emit(S, 'jump', { x: d.x, z: d.z });
    return;
  }
  // jumping off a kicker tells the skier to pop it too
  rampLiftAt(S.M, d.x, d.z, d.vx, d.vz, _rl);
  d.offRamp = _rl.vy > 0.4;                          // (tricks need a real jump, not a hop on the flat)
  if(d.offRamp){ k.popT = 1.2; emit(S, 'pop', { x: d.x, z: d.z }); }
  d.air = true; d.airT = 0; d.vy += SKI.dogJumpV; d.jumpCd = 0.25;
  emit(S, 'jump', { x: d.x, z: d.z });
}

/* ------------------------------------------------------------------ tricks
   JUMP while the skier is flying throws a trick: the biggest one that still fits before the
   snow arrives (picked at random among those that do, so it isn't always the same). Land it
   and it scores; chain more if there's air left; start one too low and you land on your head. */
function airLeft(S){
  // just fly it: the snow ahead rises and falls too much to guess
  const k = S.skier;
  let y = k.y, vy = k.vy;
  for(let t = 0.04; t < 4; t += 0.04){
    vy -= SKI.g*0.04; y += vy*0.04;
    if(y <= groundAt(S.M, k.x + k.vx*t, k.z + k.vz*t)) return t;
  }
  return 4;
}
function startTrick(S){
  const k = S.skier;
  if(S.mode === 'sled' || k.state !== 'ski' || !k.air || S.toss || k.airT < 0.08) return false;
  if(S.trick) return true;                           // one at a time; swallow the press
  const left = airLeft(S);
  if(left < 0.22) return false;
  const fit = TRICKS.filter(t => t.dur < left*0.92 && !S.airTricks.includes(t.id));
  if(!k.offRamp && (!fit.length || S.mode === 'solo')) return false;         // just a bump in the snow: let the pup have its jump
  const big = fit.slice(-3);
  const T = big.length ? big[Math.floor(Math.random()*big.length)] : TRICKS[0];
  S.trick = { id: T.id, label: T.label, pts: T.pts, dur: T.dur, t: 0, dir: Math.random() < 0.5 ? -1 : 1 };
  emit(S, 'trickStart', { id: T.id, x: k.x, z: k.z });
  return true;
}
function stepTrick(S, dt){
  const T = S.trick;
  if(!T) return;
  T.t += dt;
  if(T.t < T.dur) return;
  S.trick = null;
  S.airTricks.push(T.id);
  S.airPts = (S.airPts || 0) + T.pts;
  emit(S, 'trick', { label: T.label, x: S.skier.x, y: S.skier.y, z: S.skier.z, n: S.airTricks.length });
}
/* back on the snow: pay out what was landed. True if the skier was still mid-trick. */
function landTricks(S){
  const n = S.airTricks.length, pts = S.airPts || 0, T = S.trick;
  S.airTricks = []; S.airPts = 0; S.trick = null;
  if(T && T.t < T.dur*0.8) return true;
  const total = pts + (T ? T.pts : 0), m = n + (T ? 1 : 0);
  if(m){
    if(S.run) S.run.tricks += m;
    const got = award(S, total*(1 + (m - 1)*0.5), m);
    emit(S, 'trickLand', { n: m, pts: got, x: S.skier.x, z: S.skier.z });
  }
  return false;
}

/* ------------------------------------------------------------------ riding the sled
   With an EMPTY sled (present delivery, nothing loaded) the pup can jump on and ride it
   like a toboggan. It only coasts: a slope keeps it going but never speeds it up. Hold forward and
   the pup gets behind and shoves, and THEN it goes. Steering leans it; down drags the paws as a
   brake. Jump again to hop off: touch nothing and the sled carries on under you and you land
   back on it; hold any direction (steer, forward, back) and you jump clear that way. Crash the sled
   and the pup is thrown off. While riding the leash is just slack rope between them. */
/* the ridden sled carries the pup's weight: more momentum, the same as a 28 kg present */
function rideLoad(S, on){ S.load = loadFor('sled', on ? { kg: SKI.dogMass, size: 0.6 } : S.cargo); }
function canBoard(S){
  return S.mode === 'sled' && !S.cargo && S.skier.state === 'ski' && S.leash.attached && !S.toss;
}
function hopOff(S, inp){
  const d = S.dog, k = S.skier;
  S.riding = false;
  rideLoad(S, false);
  S.hop = { steered: false, t: 0 };
  d.air = true; d.airT = 0; d.vy = SKI.dogJumpV; d.jumpCd = 0.25;
  d.vx = k.vx; d.vz = k.vz;
  d.gPrev = d.tPrev = null;
  emit(S, 'jump', { x: d.x, z: d.z, hop: true });
}
/* the pup on the deck: wherever the sled goes, at its speed and heading */
function sitOnSled(S){
  const d = S.dog, k = S.skier;
  const back = 0.15 + 1.05*S.push;                   // shoving: hind legs in the snow, front paws on the deck
  d.x = k.x - Math.sin(k.yaw)*back; d.z = k.z - Math.cos(k.yaw)*back;
  d.px = d.x; d.pz = d.z;
  d.y = lerp(k.y + 0.25, k.air ? k.y : groundAt(S.M, d.x, d.z), S.push);
  d.vx = k.vx; d.vz = k.vz; d.vy = 0;
  d.yaw = k.yaw; d.air = false; d.speed = k.speed; d.running = S.push > 0.5;
  d.gPrev = d.tPrev = null;
}
function stepMount(S, h){
  const M = S.mount, d = S.dog, k = S.skier;
  M.t += h;
  const u = Math.min(1, M.t/M.dur);
  const tx = k.x, tz = k.z, ty = k.y + 0.25;
  d.x = M.x0 + (tx - M.x0)*u; d.z = M.z0 + (tz - M.z0)*u;
  d.y = M.y0 + (ty - M.y0)*u + Math.sin(u*Math.PI)*M.peak;
  d.px = d.x; d.pz = d.z; d.vx = k.vx; d.vz = k.vz; d.air = true;
  d.yaw += clamp(angDiff(k.yaw, d.yaw), -8*h, 8*h);
  if(u >= 1){
    S.mount = null;
    if(canBoard(S)){ S.riding = true; rideLoad(S, true); sitOnSled(S); emit(S, 'boarded', { x: k.x, z: k.z }); }
    else{ d.air = false; }
  }
}

/* Trees, rocks, towers. Returns the speed of the hardest impact (velocity INTO the thing). */
function collideObstacles(S, b, rad, bounce){
  let worst = 0;
  // a skier can come to rest deep in a thicket: the pup worms its way in under the branches
  const k = S.skier, rescue = b === S.dog && (k.state === 'down' || k.state === 'wait') && Math.hypot(b.x - k.x, b.z - k.z) < 9;
  obstaclesNear(S.M, b.x, b.z, rad, _ob);
  for(const o of _ob){
    if(b.air && b.y - terrainAt(S.M.G, b.x, b.z) > o.h*0.85) continue;   // jumped or flew over it
    if(S.freeT > 0 || rescue && o.kind === 'tree') continue;
    const dx = b.x - o.x, dz = b.z - o.z;
    const d = Math.hypot(dx, dz), min = o.r + rad;
    if(d >= min || d < 1e-6) continue;
    const nx = dx/d, nz = dz/d;
    b.x = o.x + nx*min; b.z = o.z + nz*min;
    const vn = b.vx*nx + b.vz*nz;
    if(vn < 0){
      worst = Math.max(worst, -vn);
      b.vx -= (1 + bounce)*vn*nx; b.vz -= (1 + bounce)*vn*nz;
    }
  }
  return worst;
}

/* The summit's snow fence: you leave the practice area through one of the five start
   gates. A radial wall at plateauR except where the openings are. Also the map edge. */
function fenceConstrain(S, b){
  const R = SKI.plateauR;
  const r0 = Math.hypot(b.px, b.pz), r1 = Math.hypot(b.x, b.z);
  let hit = 0;
  if((r0 < R) !== (r1 < R) && r1 > 1e-3){
    const th = Math.atan2(b.x, b.z);
    let open = false;
    for(const o of S.M.openings) if(Math.abs(angDiff(th, o.theta)) < o.half) open = true;
    if(!open){
      const want = r0 < R ? R - 0.35 : R + 0.35;
      const nx = b.x/r1, nz = b.z/r1;
      b.x = nx*want; b.z = nz*want;
      const vr = b.vx*nx + b.vz*nz;
      hit = Math.abs(vr);
      b.vx -= 1.15*vr*nx; b.vz -= 1.15*vr*nz;
    }
  }
  /* The bottom of the village: the way on is through the ENDLESS gate, and only once this run
     is in the bag. Through it, you're in the valley, and it only goes down. */
  if(b.z > END_Z0 - 3 && Math.abs(b.x - VILLAGE.endless.x) < VILLAGE.endless.w/2 + (b.pz > END_Z0 ? 200 : -1)){
    if(b.pz <= END_Z0 && b.z > END_Z0 && !S.banked){ b.z = END_Z0; if(b.vz > 0) b.vz = 0; return hit; }
    if(b.z > END_Z0){
      if(S.zone === END && b.z < END_Z0 + 6){ b.z = END_Z0 + 6; if(b.vz < 0) b.vz = 0; }
      const rc = runCoords(END, b.x, b.z), max = rc.half + 40*clamp((rc.s - 10)/60, 0, 1) + 1;
      if(rc.dist > max){
        const c = centrePoint(END, rc.s), sg = Math.sign(rc.lat), nx = c.px*sg, nz = c.pz*sg;
        b.x = c.x + nx*max; b.z = c.z + nz*max;
        const vr = b.vx*nx + b.vz*nz;
        if(vr > 0){ b.vx -= vr*nx; b.vz -= vr*nz; }
      }
      return hit;
    }
  }
  if(S.zone === END) return hit;
  const lim = SKI.worldR - 4;
  if(r1 > lim){
    const nx = b.x/r1, nz = b.z/r1;
    b.x = nx*lim; b.z = nz*lim;
    const vr = b.vx*nx + b.vz*nz;
    if(vr > 0){ b.vx -= vr*nx; b.vz -= vr*nz; }
  }
  return hit;
}

function crash(S, why){
  const k = S.skier;
  if(S.mode === 'solo') return soloCrash(S, why);
  if(!(k.state === 'ski' || k.state === 'loose')) return;
  S.trick = null; S.airTricks = []; S.airPts = 0;
  k.state = 'tumble'; k.stateT = 0; k.why = why;
  const sp = speedOf(k);
  k.spinA = (Math.random() < 0.5 ? -1 : 1)*(4 + sp*0.45);      // forward flips
  k.spinB = (Math.random() - 0.5)*(3 + sp*0.3);                // cartwheel
  S.leash.attached = false; S.leash.T = 0; S.leash.pullT = 0;
  if(S.riding || S.mount){
    // thrown off the sled
    const d = S.dog;
    S.riding = false; S.mount = null; rideLoad(S, false);
    d.air = true; d.vy = 4; d.vx = k.vx*0.6 + Math.cos(k.yaw)*3; d.vz = k.vz*0.6 - Math.sin(k.yaw)*3;
    d.stunT = 0.8; d.gPrev = d.tPrev = null;
    emit(S, 'thrown', { x: d.x, z: d.z });
  }
  S.stats.crashes++;
  if(S.run && S.run.active){ S.run.crashes++; S.run.score += POINTS.crash; S.run.streak = 0; }
  emit(S, 'crash', { why, x: k.x, z: k.z, speed: sp });
  damageCargo(S, DAMAGE[why] || 20, why);
}

/* ------------------------------------------------------------------ present delivery */
function setMode(S, mode){
  S.mode = mode;
  S.cargo = null;
  S.load = loadFor(mode, null);
}
/* take a present: `side` is the trail it belongs to. The sled turns up with it. */
function loadCargo(S, side, present){
  const k = S.skier, d = S.dog;
  if(S.riding){ S.riding = false; d.y = groundAt(S.M, d.x, d.z); }
  if(S.mode !== 'sled'){
    if(S.mode === 'ski') unhitch(S);
    hitch(S, S.folk.findIndex(f => f.kind === 'sled'));
    S.events.pop();
    const p = S.M.pallets.find(q => q.side === side && q.id === present.id);
    if(p && S.zone < 0){
      // set down beside the pallet, on the hut side
      k.x = k.px = p.x - Math.sin(p.theta)*2.6; k.z = k.pz = p.z - Math.cos(p.theta)*2.6;
      k.yaw = Math.atan2(d.x - k.x, d.z - k.z); k.y = groundAt(S.M, k.x, k.z);
    }
  }
  const item = Object.assign({}, present, { dest: side, cond: 100 });
  S.cargo = packSled((S.cargo ? S.cargo.items : []).concat([item]));
  S.load = loadFor('sled', S.cargo);
  S.palletLock = true;                                // one at a time: step away from this pile, or on to the next pallet
  S.lockAt = side + ':' + present.id;
  emit(S, 'loaded', { dest: side, name: present.name, n: S.cargo.items.length, kg: S.cargo.kg });
}
function damageCargo(S, amount, why){
  const c = S.cargo;
  if(!c || amount <= 0) return;
  const before = c.cond;
  for(const p of c.items) p.cond = Math.max(0, p.cond - amount*(p.fragile ? 1.8 : 1));
  c.cond = c.items.reduce((t, p) => t + p.cond, 0)/c.items.length;
  if(before - c.cond >= 0.5) emit(S, 'damage', { amount: before - c.cond, cond: c.cond, why: why || '', x: S.skier.x, z: S.skier.z });
}
/* In the village with a present aboard: bring the sled up beside the wagon and it's handed up.
   Worth more if it came down its own trail. */
function checkDelivery(S){
  const p = dropOff(S), k = S.skier, d = S.dog, run = S.banked;
  if(!p || !run || k.state !== 'ski' || S.riding) return;
  if(Math.min(Math.hypot(k.x - p.x, k.z - p.z), Math.hypot(d.x - p.x, d.z - p.z)) > TRAIN.load || Math.hypot(k.x - p.x, k.z - p.z) > TRAIN.load + 5) return;
  run.delivered = S.cargo.items.map(c => { const own = run.side === c.dest; return Object.assign({}, c, { own, pts: Math.round(c.value*c.cond/100*(own ? POINTS.ownTrail : 1)) }); });
  run.deliveryPts = run.delivered.reduce((t, c) => t + c.pts, 0);
  run.total += run.deliveryPts;
  for(const c of run.delivered){ const key = presentKey(c.dest, c.id); S.depot.add(key); S.supplies.delete(supplyKey(key)); }
  S.cargo = null; S.load = loadFor('sled', null);
  emit(S, 'delivered', { x: p.x, z: p.z, run, presents: run.delivered, n: trainLoad(S), ready: trainReady(S) });
}
/* ...or with a skier: they climb into the snowball wagon and wait for the off. There's room for
   two, and two throw twice as fast. */
function checkGunner(S){
  const k = S.skier, d = S.dog, run = S.banked;
  if(S.gunners.length >= MISSION.crew || !run || k.state !== 'ski' || !S.leash.attached) return;
  const p = trainPoint(S.M, S.train, TRAIN.snowAt), q = Math.hypot(k.x - p.x, k.z - p.z);
  if(q > TRAIN.load && (q > TRAIN.load + 4 || Math.hypot(d.x - p.x, d.z - p.z) > TRAIN.load)) return;
  const f = S.folk[S.hitched];
  S.gunners = S.gunners.concat([{ jacket: f && f.jacket || '#e2453f' }]);
  run.ally = MISSION.ally; run.total += run.ally;
  setMode(S, 'solo');
  S.hitched = -1; S.leash.attached = false; S.leash.T = 0; S.leash.taut = false; S.leash.strain = 0;
  glueSolo(S);
  emit(S, 'gunner', { x: p.x, z: p.z, run, ready: trainReady(S), n: trainLoad(S), crew: S.gunners.length });
}
/* all aboard: let go of whatever's on the leash and jump on the back of the train */
function takeTrain(S){
  const run = endRun(S, 'train');
  S.run = null;
  S.riding = false; S.mount = null; S.hop = null;
  setMode(S, 'solo');
  S.hitched = -1; S.leash.attached = false; S.leash.T = 0; S.leash.taut = false; S.leash.strain = 0;
  boardTrain(S);
  glueSolo(S);
  emit(S, 'ride', { run });
}
function unhook(S){
  const k = S.skier;
  S.leash.attached = false; S.leash.pullT = 0; S.leash.T = 0;
  const sp = speedOf(k);
  k.state = sp > 1.5 ? 'loose' : 'wait';
  k.stateT = 0; k.teetered = false;
  k.crashIn = lerp(SKI.looseCrashMax, SKI.looseCrashMin, clamp(sp/22, 0, 1));
  emit(S, 'unhook', { x: k.x, z: k.z });
}

/* ------------------------------------------------------------------ the leash */
function leashForce(S){
  const L = S.leash, d = S.dog, k = S.skier;
  const dx = d.x - k.x, dz = d.z - k.z;
  const dist = Math.hypot(dx, dz);
  L.dist = dist;
  const bungee = mod(S, 'bungee');
  L.len = bungee ? SKI.bungeeLen : SKI.leashLen;
  L.fx = 0; L.fz = 0; L.ux = 0; L.uz = 0;
  if(!L.attached || dist < 1e-4){ L.T = 0; L.taut = false; return; }
  const ux = dx/dist, uz = dz/dist;                 // skier -> dog
  L.ux = ux; L.uz = uz;
  const stretch = dist - L.len;
  if(stretch <= 0){ L.T = 0; L.taut = false; return; }
  const rate = (d.vx - k.vx)*ux + (d.vz - k.vz)*uz; // + while separating
  const K = bungee ? SKI.bungeeK : SKI.leashK, C = bungee ? SKI.bungeeC : SKI.leashC;
  const T = Math.max(0, K*stretch + C*rate);
  L.T = T; L.taut = true;
  L.fx = ux*T; L.fz = uz*T;                         // force ON THE SKIER; the dog gets minus
}

/* ------------------------------------------------------------------ the pup */
function stepDog(S, inp, h){
  const d = S.dog, H = S.hand, L = S.leash, k = S.skier;
  d.px = d.x; d.pz = d.z;
  let target = 0;
  if(d.locked){
    // licking: face the skier, stand still
    const want = Math.atan2(k.x - d.x, k.z - d.z);
    d.yaw += clamp(angDiff(want, d.yaw), -6*h, 6*h);
  }else{
    const steer = clamp(inp.steer || 0, -1, 1);
    const sp = speedOf(d);
    const turn = H.turn*(sp < 1 ? 1.25 : 1 - 0.25*clamp((sp - 8)/8, 0, 1));
    d.yaw += steer*turn*h;
    // the pup runs only while you hold forward; let go and it slows to a stop
    d.running = !inp.whoa && !!(inp.run || inp.sprint || inp.go);
    if(d.running){
      target = H.run;
      if(d.sprinting) target *= SKI.sprintMul;
      if(mod(S, 'zoomies')) target *= 1.35;
      if(S.boostT > 0) target *= SKI.boostRun;
      target *= S.chaseMul;                       // hot on the heels of something furry
      if(S.mode === 'solo') target *= SKI.soloRun;
      groundGrad(S.M, d.x, d.z, _g);
      const down = -(_g[0]*Math.sin(d.yaw) + _g[1]*Math.cos(d.yaw));
      target *= S.mode === 'solo' ? clamp(1 + SKI.soloSlope*down, 0.6, 1.55) : clamp(1 + 0.9*down, 0.55, 1.3);
      if(d.stunT > 0) target *= 0.35;
    }
  }
  const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  let ax = 0, az = 0;
  const ice = d.ice = d.air ? 0 : iceAt(S.M, d.x, d.z);
  if(!d.air){
    // let go of forward and it trots to a stop; WHOA (down) stops it short
    const tau = lerp(target === 0 && !inp.whoa && !d.locked ? SKI.dogCoast : SKI.dogTau, SKI.iceTau, ice);
    let Fx = SKI.dogMass*(fx*target - d.vx)/tau, Fz = SKI.dogMass*(fz*target - d.vz)/tau;
    const Fmax = H.force*(mod(S, 'zoomies') ? 1.3 : 1)*(d.locked ? 2 : 1)*(S.chaseMul > 1 ? 1.2 : 1)*(S.boostT > 0 ? 1.5 : 1)*SKI.dogPull*lerp(1, SKI.iceForce, ice)*(L.taut ? 1 : SKI.dogFree)
      *(S.mode === 'sled' && L.taut && !d.locked ? Math.pow(Math.max(1, S.load.mass/80), 0.65) : 1);      // a big stack: shoulders down and really haul
    const Fm = Math.hypot(Fx, Fz);
    if(Fm > Fmax){ Fx *= Fmax/Fm; Fz *= Fmax/Fm; }
    ax += Fx/SKI.dogMass; az += Fz/SKI.dogMass;
  }
  ax -= L.fx/SKI.dogMass; az -= L.fz/SKI.dogMass;
  d.vx += ax*h; d.vz += az*h;
  if(!d.air){
    // claws in: a pup turns by digging in, so it goes where it points instead of drifting
    // wide -- until it's on ice, where there is nothing to dig into
    const vf = d.vx*fx + d.vz*fz, keep = Math.exp(-lerp(SKI.dogGrip, SKI.iceGrip, ice)*h);
    d.vx = fx*vf + (d.vx - fx*vf)*keep; d.vz = fz*vf + (d.vz - fz*vf)*keep;
  }
  d.x += d.vx*h; d.z += d.vz*h;
  const bonk = collideObstacles(S, d, 0.42, 0.2);
  if(S.mode === 'solo' && bonk > SKI.soloBonk && !mod(S, 'helmet') && !S.boxLock) soloCrash(S, 'obstacle');
  else if(bonk > 3.5 && d.stunT <= 0){ d.stunT = 0.55; emit(S, 'dogbonk', { x: d.x, z: d.z }); }
  fenceConstrain(S, d);
  collideTrain(S, d, 0.4);
  stepVertical(S, d, h);
  d.speed = speedOf(d);
  if(d.landImpact != null){
    const airT = d.landAir;
    d.landImpact = null;
    if(S.mode === 'solo'){
      const bailed = landTricks(S);
      d.offRamp = false;
      if(bailed && !mod(S, 'helmet')) soloCrash(S, 'bail');
      else landAir(S, d, airT);
    }
  }
}
/* One of Bigfoot's snowballs, full in the face: it knocks the speed off you, which is just what he wants. */
function snowballed(S, who){
  const d = S.dog, k = S.skier;
  if(who === 'dog'){
    d.stunT = Math.max(d.stunT, 0.5); d.vx *= 0.55; d.vz *= 0.55;
    if(S.riding){ k.vx *= 0.7; k.vz *= 0.7; }
  }else{ k.vx *= 0.7; k.vz *= 0.7; k.wobble += 2.2; damageCargo(S, 6, 'snowball'); }
  const b = who === 'dog' ? d : k;
  emit(S, 'snowballed', { who, x: b.x, y: b.y, z: b.z });
}
/* The control box in the trees by the line: a box of necessities in every empty place, and a full crew. */
function checkSecret(S){
  const d = S.dog, near = Math.hypot(d.x - SECRET.x, d.z - SECRET.z);
  if(near > SECRET.r + 2) S.boxLock = false;
  if(near > SECRET.r || S.boxLock || S.train.state !== 'station' && S.train.state !== 'boarding') return;
  S.boxLock = true;
  d.vx *= 0.25; d.vz *= 0.25;                          // a nose on the lever, not a head-on crash
  const was = trainLoad(S) === S.M.pallets.length && S.gunners.length >= MISSION.crew;
  if(!was){
    for(const p of S.M.pallets){ const key = presentKey(p.side, p.id); if(!S.depot.has(key)) S.supplies.add(supplyKey(key)); }
    S.gunners = S.gunners.concat(FOLK.jackets.map(jacket => ({ jacket })).filter(g => !S.gunners.some(q => q.jacket === g.jacket))).slice(0, MISSION.crew);
  }
  emit(S, 'secret', { x: SECRET.x, z: SECRET.z, was, n: S.supplies.size });
}
/* back on the snow in one piece: points for the time off it */
function landAir(S, b, airT){
  if(airT <= 0.45 || !S.run || !S.run.active) return;
  const pts = award(S, POINTS.air*Math.round(airT/0.5), 0);
  S.run.air += airT;
  emit(S, 'air', { pts, airT, x: b.x, z: b.z });
}

/* ------------------------------------------------------------------ the skier */
function stepSkier(S, h){
  const k = S.skier, L = S.leash, d = S.dog;
  k.px = k.x; k.pz = k.z;
  k.stateT += h;
  const st = k.state;
  if(GROUND_STATES[st]){
    k.vx = 0; k.vz = 0;
    stepVertical(S, k, h);
    return;
  }
  const g = SKI.g;
  groundGrad(S.M, k.x, k.z, _g);
  const G2 = _g[0]*_g[0] + _g[1]*_g[1];
  /* Keep SURFACE speed, not horizontal speed, as the slope under the skis changes. The sim
     moves bodies horizontally and lets the height follow, which is exact on a fixed slope
     but, uncorrected, turns every steepening into free energy: curving up a steep
     half-pipe wall at 11 m/s across would carry 11 m/s horizontally AND 30 m/s up. Only
     the velocity across the contours (along the gradient) climbs, so only that part is
     rescaled, by sqrt((1+G0^2)/(1+G1^2)) for the change in steepness G -- what a real body
     sliding through the curve does. Negligible on the open hill, decisive in a half pipe. */
  const sp0 = speedOf(k);
  if(!k.air){
    const Gm = Math.sqrt(G2);
    if(Gm > 1e-4 && k.gMag != null){
      const nx = _g[0]/Gm, nz = _g[1]/Gm;
      const vn = k.vx*nx + k.vz*nz;
      const f = Math.sqrt((1 + k.gMag*k.gMag)/(1 + G2)) - 1;
      k.vx += nx*vn*f; k.vz += nz*vn*f;
    }
    k.gMag = Gm;
  }else k.gMag = null;
  let ax = 0, az = 0;
  if(!k.air){
    const gk = (st === 'tumble' ? 0.6 : 1)*g/(1 + G2);
    ax -= _g[0]*gk; az -= _g[1]*gk;
  }
  const LD = S.load, turnCap = S.riding ? SKI.rideTurnCap : S.load.turnCap;
  const ice = k.ice = k.air ? 0 : iceAt(S.M, k.x, k.z);
  if(S.boostT > 0 && st === 'ski' && !k.air && speedOf(k) < SKI.boostTop && (L.dist > 3.5 || !L.attached || S.riding)){
    ax += Math.sin(k.yaw)*SKI.boostPush; az += Math.cos(k.yaw)*SKI.boostPush;
  }
  ax += L.fx/LD.mass; az += L.fz/LD.mass;
  /* A sled doesn't go anywhere by itself. Being pulled on the leash or shoved by the pup gets it
     moving, and with forward held the slope takes over; let go, and the slope only keeps it moving. */
  const go = S.riding && st === 'ski' && !k.air && !!(S.inp && (S.inp.run || S.inp.sprint) && !S.inp.whoa), sr = (S.riding || !!S.hop && !S.hop.steered) && st === 'ski';
  const push = go && sp0 < SKI.pushTop*(S.push > 0.5 ? 1 : 0.8);        // any faster and it can't keep up: on it jumps
  S.push = S.riding ? clamp(S.push + (push ? 7 : -7)*h, 0, 1) : 0;
  let coast = Infinity;
  if(S.mode === 'sled' && !k.air && !go && S.boostT <= 0 && (st === 'ski' || st === 'loose'))
    coast = Math.hypot(k.vx + L.fx/LD.mass*h, k.vz + L.fz/LD.mass*h)*Math.min(1, (sp0 + 1e-6)/(speedOf(k) + 1e-6));
  k.vx += ax*h; k.vz += az*h;

  let sp = speedOf(k);
  // drag, always; friction only on the snow
  let dec = SKI.drag*LD.drag*sp*sp*(sr ? SKI.rideDrag*(go ? 1 : SKI.rideGlide) : 1);
  if(!k.air){
    let mu = SKI.mu*LD.mu*(sr && go ? SKI.rideMu : 1);
    if(mod(S, 'wax')) mu *= 0.3;
    if(S.offTrail) mu += SKI.muPowder;                             // soft snow in the trees
    mu *= lerp(1, SKI.iceMu, ice);
    if(k.plowT > 0 && st === 'ski') mu += SKI.muPlow*lerp(1, 0.25, ice);
    /* Coming up on the pup's heels too fast, the skier checks their speed -- well, on the
       easy trails; less and less the steeper the sign said it was. A sled can't. */
    if(st === 'ski' && L.attached && S.mode !== 'sled' && !S.riding && S.boostT <= 0){
      const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
      const gap = (d.x - k.x)*fx + (d.z - k.z)*fz, over = (k.vx - d.vx)*fx + (k.vz - d.vz)*fz;
      if(gap < SKI.checkGap && over > 0){
        const care = S.zone >= 0 ? SIDES[S.zone].assist : 1;
        k.check = clamp((SKI.checkGap - gap)/2.5, 0, 1)*clamp(over/2, 0, 1);
        mu += SKI.checkMu*care*k.check*lerp(1, 0.2, ice);
      }else k.check = 0;
    }
    if(S.riding && S.inp && S.inp.whoa) mu += SKI.rideBrake;      // paws dragging in the snow
    // hold forward: the pup is behind it, shoving. Uphill it digs in, so it always gets there.
    if(push){
      const top = SKI.pushTop*(d.sprinting ? 1.4 : 1), fade = clamp(1 - sp/top, 0, 1);
      const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), a = SKI.push*(d.sprinting ? 1.4 : 1)*fade*lerp(1, 0.4, ice) + (sp < 5 ? g*Math.max(0, _g[0]*fx + _g[1]*fz) : 0);
      k.vx += fx*a*h; k.vz += fz*a*h; sp = speedOf(k);
    }
    else if(go && d.sprinting && sp < 24){ k.vx += Math.sin(k.yaw)*2.5*h; k.vz += Math.cos(k.yaw)*2.5*h; sp = speedOf(k); }      // paddling for all it's worth
    if(st === 'tumble') mu = SKI.muTumble;
    dec += mu*g/Math.sqrt(1 + G2);
  }
  if(sp > 1e-6){
    const ns = Math.min(coast, Math.max(0, sp - dec*h));
    k.vx *= ns/sp; k.vz *= ns/sp; sp = ns;
  }
  if(sp > SKI.maxSkierSpeed){ k.vx *= SKI.maxSkierSpeed/sp; k.vz *= SKI.maxSkierSpeed/sp; sp = SKI.maxSkierSpeed; }

  // heading: where the skis point
  const yaw0 = k.yaw;
  if(st === 'ski' && S.riding){
    // the pup leans to steer; slower to respond the faster you go
    const steer = clamp((S.inp && S.inp.steer) || 0, -1, 1);
    k.yaw += steer*SKI.rideSteer/(1 + sp*0.06)*h;
  }else if(st === 'ski'){
    if(L.taut){
      const want = Math.atan2(L.ux, L.uz);
      const diff = angDiff(want, k.yaw);
      if(Math.abs(diff) < 1.95){
        const rate = SKI.steerRate*LD.steer*lerp(1, 0.45, ice)*clamp(L.T/SKI.steerTension, 0, 1);
        k.yaw += clamp(diff, -rate*h, rate*h);
      }
    }else if(sp > 1.5){
      const vdir = Math.atan2(k.vx, k.vz);
      const diff = angDiff(vdir, k.yaw);
      if(Math.abs(diff) < 1.6) k.yaw += clamp(diff, -1.2*h, 1.2*h);
    }
    if(G2 > 0.0004 && !k.air){                    // a passive skier slowly turns downhill
      const fall = Math.atan2(-_g[0], -_g[1]);
      k.yaw += clamp(angDiff(fall, k.yaw), -0.09*h, 0.09*h);
    }
  }else if(st === 'loose'){
    k.wobble += h*(5 + sp*0.4);
    const fall = Math.atan2(-_g[0], -_g[1]);
    const want = fall + Math.sin(k.wobble)*0.55;
    k.yaw += clamp(angDiff(want, k.yaw), -1.3*h, 1.3*h);
  }
  // a sled can only be swung so hard at speed: past turnCap its runners just skid
  if(isFinite(turnCap) && !k.air){
    const lim = Math.max(0.15, turnCap/Math.max(1, speedOf(k)))*h;
    k.yaw = yaw0 + clamp(angDiff(k.yaw, yaw0), -lim, lim);
  }
  k.yawNow = angDiff(k.yaw, yaw0)/h;
  k.yawRate = lerp(k.yawRate, k.yawNow, 0.08);

  // edge grip: the skis kill sideways slip, which is also how turning sheds speed
  if(!k.air && st !== 'tumble'){
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    const vf = k.vx*fx + k.vz*fz;
    const lx = k.vx - fx*vf, lz = k.vz - fz*vf;
    const keep = Math.exp(-(st === 'loose' ? SKI.looseGrip : sr ? SKI.rideGrip : LD.grip)*lerp(1, SKI.iceEdge, ice)*h);
    k.vx = fx*vf + lx*keep; k.vz = fz*vf + lz*keep;
  }

  /* A tall load rolls over if you turn it hard and fast: sideways acceleration v*omega
     past the load's limit for a moment and over it goes. The skier never tips (tip=inf). */
  if(st === 'ski' && !k.air && isFinite(LD.tip)){
    const latAcc = speedOf(k)*Math.abs(k.yawNow || 0);
    if(latAcc > LD.tip) k.tipT = (k.tipT || 0) + h;
    else k.tipT = Math.max(0, (k.tipT || 0) - 2*h);
    if(k.tipT > 0.7 && !mod(S, 'helmet')){ k.tipT = 0; k.x += k.vx*h; k.z += k.vz*h; crash(S, 'tip'); return; }
  }else k.tipT = 0;

  k.x += k.vx*h; k.z += k.vz*h;
  const helmet = mod(S, 'helmet');
  const hit = collideObstacles(S, k, LD.rad, helmet ? 0.6 : 0.15);
  if(hit > LD.crashSpeed && !helmet && (st === 'ski' || st === 'loose')) crash(S, 'obstacle');
  else if(hit > 3){ emit(S, 'thump', { x: k.x, z: k.z, helmet }); if(!helmet) damageCargo(S, 4, 'bump'); }
  collideTrain(S, k, S.load.rad);
  if(fenceConstrain(S, k) > 3) emit(S, 'thump', { x: k.x, z: k.z, helmet: true });

  stepVertical(S, k, h);
  if(k.landImpact != null){
    const imp = k.landImpact, airT = k.landAir;
    k.landImpact = null;
    const bailed = landTricks(S);
    if(bailed && k.state === 'ski' && !helmet) crash(S, 'bail');
    else if(imp > LD.hardLanding && k.state === 'ski' && !helmet) crash(S, 'landing');
    else{
      if(imp > 6 && !helmet) damageCargo(S, (imp - 6)*2.5, 'landing');
      emit(S, 'land', { impact: imp, air: airT, x: k.x, z: k.z });
      if(k.state === 'ski') landAir(S, k, airT);
    }
  }

  // running over your own pup -- unless it's in the air, hopping over you
  if(k.state === 'ski' && !S.riding && !S.mount && !S.hop && Math.hypot(k.x - d.x, k.z - d.z) < 0.75 && !(d.air && d.y - k.y > 0.45)){
    const rel = Math.hypot(k.vx - d.vx, k.vz - d.vz);
    // (the skier has to be the one doing the running over: a pup setting off past its own
    // skier's legs is just a pup)
    if(rel > 7 && speedOf(k) > 6 && !helmet){
      if(S.mode === 'sled'){
        // a sled bumping the pup jolts them both -- nothing tips over -- and the sled
        // drops back to the pup's pace so it isn't one long ramming
        if(!(k.bumpCd > 0)){
          k.bumpCd = 0.8;
          d.stunT = Math.max(d.stunT, 0.4);
          k.vx = d.vx*0.8; k.vz = d.vz*0.8;
          emit(S, 'dogbonk', { x: d.x, z: d.z });
          damageCargo(S, 3, 'bump');
        }
      }else crash(S, 'pup');
    }
  }

  if(k.state === 'loose'){
    k.crashIn -= h;
    if(k.crashIn < 0.75 && !k.teetered){ k.teetered = true; emit(S, 'teeter', { x: k.x, z: k.z }); }
    if(k.crashIn <= 0) crash(S, 'loose');
    else if(sp < 1.0 && G2 < 0.012){ k.state = 'wait'; k.stateT = 0; k.vx = k.vz = 0; }
  }else if(k.state === 'tumble'){
    if(k.stateT > SKI.tumbleTime && sp < 2.5){ k.state = 'down'; k.stateT = 0; k.vx = k.vz = 0; }
    else if(k.stateT > SKI.tumbleTime*2.5){ k.state = 'down'; k.stateT = 0; k.vx = k.vz = 0; }
  }
  k.speed = speedOf(k);
}

/* Is the skier towing the pup? */
function checkUnhook(S, h){
  const L = S.leash, d = S.dog, k = S.skier;
  if(!L.attached || k.state !== 'ski'){ L.strain = 0; L.pullT = 0; return; }
  const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  const ahead = -(L.ux*fx + L.uz*fz);              // dog->skier along the dog's nose
  // the clip is as forgiving as the trail is easy
  const limit = S.hand.unhook*(mod(S, 'zoomies') ? 1.3 : 1)*(1 + 0.45*(S.zone >= 0 ? SIDES[S.zone].assist : 1));
  L.ahead = ahead > 0.2;
  L.strain = L.ahead ? L.T/limit : 0;
  if(mod(S, 'bungee')){ L.pullT = 0; return; }
  if(L.ahead && L.T > limit) L.pullT += h;
  else L.pullT = Math.max(0, L.pullT - 2*h);
  if(L.pullT > SKI.unhookHold) unhook(S);
}

/* Pup reaches a fallen or stranded skier. */
function checkRescue(S, dt){
  const k = S.skier, d = S.dog;
  const near = Math.hypot(k.x - d.x, k.z - d.z) < SKI.reclipDist + 0.4;
  if(k.state === 'wait' && near){
    k.state = 'ski'; k.stateT = 0;
    S.leash.attached = true;
    emit(S, 'clip', { x: k.x, z: k.z });
  }else if(k.state === 'down' && near && k.stateT > 0.25){
    k.state = 'lick'; k.stateT = 0;
    d.locked = true; d.running = false;
    emit(S, 'lick', { x: k.x, z: k.z });
  }else if(k.state === 'lick' && k.stateT > SKI.lickTime){
    k.state = 'getup'; k.stateT = 0;
    S.leash.attached = true;
    emit(S, 'getup', { x: k.x, z: k.z });
  }else if(k.state === 'getup' && k.stateT > SKI.getupTime){
    k.state = 'ski'; k.stateT = 0;
    d.locked = false;
    // stand up facing the way the pup is pointing, so the first tug is a straight one
    k.yaw = d.yaw;
    emit(S, 'clip', { x: k.x, z: k.z });
  }
}

/* ------------------------------------------------------------------ gates & pickups */
function segCross(ax, az, bx, bz, cx, cz, dx, dz){
  const r1x = bx - ax, r1z = bz - az, r2x = dx - cx, r2z = dz - cz;
  const den = r1x*r2z - r1z*r2x;
  if(Math.abs(den) < 1e-9) return false;
  const t = ((cx - ax)*r2z - (cz - az)*r2x)/den;
  const u = ((cx - ax)*r1z - (cz - az)*r1x)/den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

const GATE_GRACE = 0.13;
function checkGates(S, fx0, fz0){
  const k = S.skier;
  if(k.state !== 'ski') return;
  const run = S.run && S.run.active ? S.run : null;
  for(const gt of S.M.gates){
    if(Math.abs(gt.cx - k.x) > 14 || Math.abs(gt.cz - k.z) > 14) continue;
    if(S.gateDone.has(gt.id)) continue;
    // a ski's length of grace either side: clipping the pole counts
    const ex = (gt.bx - gt.ax)*GATE_GRACE, ez = (gt.bz - gt.az)*GATE_GRACE;
    if(!segCross(fx0, fz0, k.x, k.z, gt.ax - ex, gt.az - ez, gt.bx + ex, gt.bz + ez)) continue;
    S.gateDone.add(gt.id);
    if(gt.practice){
      emit(S, 'gate', { practice: true, x: gt.cx, z: gt.cz, id: gt.id, pts: 0 });
      // the practice loop re-arms once you've been round it
      const prac = S.M.gates.filter(q => q.practice);
      if(prac.every(q => S.gateDone.has(q.id))){
        prac.forEach(q => S.gateDone.delete(q.id));
        emit(S, 'loop');
      }
      continue;
    }
    let pts = 0;
    if(run){
      run.gates++;
      pts = award(S, POINTS.gate*(S.chasing ? 2 : 1), 1);      // double through a gate you were led to
    }
    emit(S, 'gate', { practice: false, x: gt.cx, z: gt.cz, id: gt.id, pts, streak: run ? run.streak : 0, chase: !!S.chasing });
  }
  // the next gate down the trail you're on, for the marker over it; and gates you've gone past.
  // Only ones below where you JOINED the trail count as missed: cutting across isn't a crime.
  S.nextGate = null;
  if(S.zone >= 0){
    let bs = Infinity;
    for(const gt of S.M.gates){
      if(gt.side !== S.zone || S.gateDone.has(gt.id)) continue;
      const past = S.trailS - gt.s;
      if(run && past > 12 && past < 60 && gt.s > S.zoneIn + 4 && !S.offTrail){
        S.gateDone.add(gt.id); S.gateMissed.add(gt.id);
        run.missed++; run.streak = 0;
        emit(S, 'miss', { x: gt.cx, z: gt.cz, id: gt.id });
      }else if(past < 2 && gt.s < bs){ bs = gt.s; S.nextGate = gt; }
    }
  }
}

function checkPickups(S, dt){
  const d = S.dog, k = S.skier;
  const mag = mod(S, 'magnet');
  const run = S.run && S.run.active ? S.run : null;
  const src = S.zone === END ? S.M.end : S.M;                      // the valley's own, or the mountain's
  for(const t of src.treats){
    if(S.taken.has(t.id)) continue;
    if((Math.abs(t.x - d.x) > 16 && Math.abs(t.x - k.x) > 3) || (Math.abs(t.z - d.z) > 16 && Math.abs(t.z - k.z) > 3)) continue;
    const dd = Math.hypot(t.x - d.x, t.z - d.z), dk = Math.hypot(t.x - k.x, t.z - k.z);
    if(dd < (mag ? 13 : 1.5) || dk < 1.5){
      S.taken.add(t.id); S.stats.treats++;
      d.stamina = Math.min(SKI.staminaMax, d.stamina + SKI.boneCharge);
      if(run) run.treats++;
      emit(S, 'treat', { x: t.x, z: t.z, id: t.id, magnet: dd > 1.5 && dk >= 1.5 });
    }
  }
  // golden bones: the pup or the skier can take one, but the ones over jumps need height
  for(const b of S.M.golden){
    if(S.taken.has('g' + b.id) || Math.abs(b.x - k.x) > 14 || Math.abs(b.z - k.z) > 14) continue;
    for(const w of [d, k]){
      const by = terrainAt(S.M.G, b.x, b.z) + b.up;
      if(Math.hypot(b.x - w.x, b.z - w.z) > (b.air ? 2.6 : 2) || (b.air && by - w.y > 2)) continue;
      S.taken.add('g' + b.id);
      const fresh = !S.golden.has(b.id);
      S.golden.add(b.id);
      if(run) run.golden++;
      d.stamina = SKI.staminaMax;
      emit(S, 'golden', { x: b.x, y: by, z: b.z, id: b.id, side: b.side, fresh });
      break;
    }
  }
  for(const b of src.boosts){
    if((S.boostCd[b.id] || 0) > S.time) continue;
    for(const w of [d, k]){
      const dx = w.x - b.x, dz = w.z - b.z;
      if(w.air || Math.abs(dx*b.dx + dz*b.dz) > b.len/2 || Math.abs(dx*b.dz - dz*b.dx) > b.wid/2 + 0.3) continue;
      if(w.vx*b.dx + w.vz*b.dz < 0.5) continue;                  // it only throws you down the trail
      S.boostCd[b.id] = S.time + 4; S.boostT = SKI.boostTime;
      emit(S, 'boost', { x: b.x, z: b.z, id: b.id });
      break;
    }
  }
  for(const m of src.mods){
    if(S.modTaken.has(m.id)) continue;
    const dd = Math.hypot(m.x - d.x, m.z - d.z), dk = Math.hypot(m.x - k.x, m.z - k.z);
    if(dd < 2 || dk < 2){
      S.modTaken.add(m.id);
      S.mods[m.kind] = SKI.modTime;
      award(S, POINTS.mod, 0);
      emit(S, 'mod', { kind: m.kind, x: m.x, z: m.z, id: m.id });
    }
  }
}

/* ------------------------------------------------------------------ runs */
/* Is this still an honest run of the trail it started on? A couple of seconds in the trees is a
   wobble; longer, or coming back on well below where you left, is a short cut, and from then on
   it's a FREESTYLE run. (Being thrown by Bigfoot isn't your doing: that only counts if you come
   down on somebody else's trail.) */
function keepsTrail(S, run, dt){
  if(!run.pure) return;
  if(S.toss){ run.sOn = null; run.offT = 0; return; }
  const k = S.skier, rc = runCoords(run.side, k.x, k.z);
  let cut = false;
  if(rc.dist > rc.half + 8){ run.offT += dt; cut = run.offT > 2; }
  else{ cut = run.sOn != null && rc.s - run.sOn > 70; run.offT = 0; run.sOn = rc.s; }
  if(cut){ run.pure = false; emit(S, 'freestyle', { side: run.side, x: k.x, z: k.z }); }
}
function checkRun(S, dt, moved){
  const k = S.skier;
  const r = Math.hypot(k.x, k.z), r0 = Math.hypot(k.px0, k.pz0);
  const zone0 = S.zone;
  S.zone = r < SKI.plateauR ? -1 : zoneAt(k.x, k.z, zone0);
  if(S.zone >= 0){
    const rc = runCoords(S.zone, k.x, k.z);
    S.trailS = rc.s;
    const off = S.zone !== END && rc.dist > rc.half + 10;
    // onto a trail (a new one, or back onto this one): its gates count from here down
    if(S.zone !== zone0 || (S.offTrail && !off)) S.zoneIn = rc.s;
    if(S.zone !== zone0 && zone0 >= 0 && !off && S.zone !== END) emit(S, 'trail', { side: S.zone });
    S.offTrail = off;
  }else S.offTrail = false;
  const run = S.run;
  if(run && run.active && S.offTrail && moved < 3 && !S.toss){
    // fresh powder: a few points for every stretch of it, and a reason to leave the trail
    S.powderM += moved;
    if(S.powderM > POINTS.powderEvery){
      S.powderM -= POINTS.powderEvery;
      run.powder = (run.powder || 0) + POINTS.powderEvery;
      emit(S, 'powder', { x: k.x, z: k.z, pts: award(S, POINTS.powder, 0) });
    }
  }
  if(run && run.active && run.endless){
    run.t += dt;
    if(S.zone !== END || S.toss && S.toss.lift) return;             // flying home over the mountain isn't distance down the valley
    const far = Math.max(run.dist, S.trailS - run.s0);
    run.score += Math.floor(far/POINTS.endEvery)*POINTS.endEvery - Math.floor(run.dist/POINTS.endEvery)*POINTS.endEvery;
    if(Math.floor(far/500) > Math.floor(run.dist/500)) emit(S, 'milestone', { m: Math.floor(far/500)*500 });
    run.dist = far;
    return;
  }
  if(S.banked){ checkVillage(S); return; }
  if(run && run.active && r < SKI.plateauR - 1 && S.leash.attached === (S.mode !== 'solo') && !S.toss){
    // back up through the gate: that run never happened, and you can choose again
    S.run = null; S.nextGate = null; S.zone = -1;
    S.gateDone.clear(); S.gateMissed.clear(); S.taken.clear();
    resetWild(S);
    emit(S, 'backUp', { side: run.side });
    return;
  }
  if(run && run.active){
    run.t += dt;
    keepsTrail(S, run, dt);
    if(S.zone >= 0) run.metres[S.zone] += moved;
    const done = k.z >= SKI.finishZ && Math.abs(k.x) < 130;
    if(done){
      run.active = false;
      let terrain = 0;
      for(let i = 0; i < TRAILS.length; i++) terrain += run.metres[i]*SIDES[i].rate;
      run.terrainBonus = Math.round(terrain);
      run.timeBonus = Math.max(0, Math.round((SIDES[run.side].par*(S.cargo ? 1.25 : 1) - run.t)*15));
      run.mult = LOAD_MULT[S.mode];
      run.total = Math.max(0, Math.round((run.score + run.terrainBonus + run.timeBonus)*run.mult));
      let most = run.side, best = -1;
      for(let i = 0; i < TRAILS.length; i++) if(run.metres[i] > best){ best = run.metres[i]; most = i; }
      run.mostly = most;
      // three things to aim for: get down, stay up, beat the clock
      const par = SIDES[run.side].par*(S.cargo ? 1.25 : 1);           // a present is no racing sled
      run.par = par;
      run.stars = [true, run.crashes === 0, run.t <= par];
      // in the bag -- but you're still on your feet: the exit gate, or on down the valley
      run.how = S.mode;
      S.lastRun = S.banked = run;
      emit(S, 'finish', { run });
    }
  }else if(!S.finished && r >= SKI.plateauR + 1.5 && r0 < SKI.plateauR + 1.5){
    // which gate: the opening you came out through, not whatever trail happens to be nearest
    const th = Math.atan2(k.x, k.z);
    let side = 0;
    TRAILS.forEach((sd, i) => { if(Math.abs(angDiff(th, sd.theta)) < Math.abs(angDiff(th, SIDES[side].theta))) side = i; });
    S.zone = side; S.zoneIn = 0;
    S.run = newRun(side);
    emit(S, 'start', { side: S.run.side });
  }
}

/* Past the finish, with the run banked: out through the exit gate to the lift, or through the
   other gate and on down. */
function checkVillage(S){
  const k = S.skier, V = VILLAGE;
  if(S.finished) return;
  if(S.cargo) checkDelivery(S);
  else if(S.mode === 'ski') checkGunner(S);
  if(k.z >= V.exit.z && k.z < V.exit.z + V.exit.d && Math.abs(k.x - V.exit.x) < V.exit.w/2 + 1){
    S.finished = true;
    emit(S, 'exit', { run: S.banked });
  }else if(k.z > END_Z0 + 5 && inEndless(k.x, k.z)){
    startEndless(S, 0);
    emit(S, 'endless', { x: k.x, z: k.z });
  }
}
function startEndless(S, s0){
  S.zone = END; S.offTrail = false; S.zoneIn = 0; S.trailS = s0;
  S.run = Object.assign(newRun(END), { endless: true, s0, dist: 0, bigfoots: 0, how: S.mode });
  S.endGrabs = 0; S.wild.endNext = s0 + WILD.endFirst; S.wild.endN = 0;
  S.wild.list.length = 0;
}
/* thrown all the way back to the lift: that's the end of the endless run */
function endRun(S, how){
  const run = S.run;
  if(!run || !run.endless || !run.active) return null;
  run.active = false; run.end = how;
  run.mult = LOAD_MULT[run.how];
  run.total = Math.max(0, Math.round(run.score*run.mult));
  S.lastRun = run;
  return run;
}

/* Strayed right off the mountain, out on the valley flats a long way from the village: ski
   patrol gives the team a tow back up to the nearest trail rather than a ten-minute walk. */
function checkPatrol(S, dt){
  const k = S.skier, d = S.dog;
  const r = Math.hypot(k.x, k.z);
  const lost = S.zone !== END && r > SKI.runEnd + 12 && !(k.z > 780 && Math.abs(k.x) < 190) && (S.leash.attached || S.mode === 'solo') && k.state === 'ski' && !S.riding && !S.toss;
  if(!lost){ S.patrolT = 0; return; }
  S.patrolT += dt;
  if(S.patrolT < 3.5) return;
  S.patrolT = 0;
  const t = nearestTrail(k.x, k.z);
  const s = clamp(t.s, 60, trailLen(t.i) - 150);
  const c = centrePoint(t.i, s), c2 = centrePoint(t.i, s - 5);
  Object.assign(d, { x: c.x, z: c.z, yaw: Math.atan2(c.dx, c.dz) });
  Object.assign(k, { x: c2.x, z: c2.z, yaw: Math.atan2(c.dx, c.dz) });
  for(const b of [d, k]){
    b.vx = b.vz = b.vy = 0; b.px = b.x; b.pz = b.z; b.air = false;
    b.y = groundAt(S.M, b.x, b.z); b.gPrev = b.tPrev = null;
  }
  S.zone = t.i; S.zoneIn = s; S.wild.list.length = 0;
  if(S.run && S.run.pure){ S.run.pure = false; }
  emit(S, 'patrol', { x: c.x, z: c.z, side: t.i });
}

/* ------------------------------------------------------------------ the step */
function stepSim(S, inp, dt){
  dt = Math.min(dt, 0.05);
  S.time += dt;
  const d = S.dog, k = S.skier;
  if(S.lift){ stepFolk(S, dt); stepLift(S, dt); glueSolo(S); return; }
  if(S.finished) return;
  for(const key in S.mods) if(S.mods[key] > 0){
    S.mods[key] -= dt;
    if(S.mods[key] <= 0){ delete S.mods[key]; emit(S, 'modEnd', { kind: key }); }
  }
  S.barkCd = Math.max(0, S.barkCd - dt);
  if(inp.bark && S.barkCd <= 0 && !S.ride){                    // (on the train it barks when it sees fit)
    S.barkCd = SKI.barkCooldown;
    const plow = k.state === 'ski' && S.mode === 'ski';
    if(plow || S.mode === 'sled') k.plowT = SKI.plowTime;
    if(S.zone < 0 && !S.run && !S.riding){ const f = hailFolk(S); if(f) emit(S, 'hail', { i: f.i, x: f.x, z: f.z }); }
    emit(S, 'bark', { x: d.x, z: d.z, plow });
  }
  k.plowT = Math.max(0, k.plowT - dt);
  k.bumpCd = Math.max(0, (k.bumpCd || 0) - dt);
  d.stunT = Math.max(0, d.stunT - dt);
  d.jumpCd = Math.max(0, d.jumpCd - dt);
  S.boostT = Math.max(0, S.boostT - dt);
  k.popT = Math.max(0, (k.popT || 0) - dt);
  stepTrick(S, dt);
  d.tumbleT = Math.max(0, (d.tumbleT || 0) - dt);
  /* Wedged: the load caught behind a trunk with the pup straining on the leash, or the pup itself
     run up against something on its way back to a fallen skier. After a couple of seconds of
     getting nowhere, they squeeze through. */
  S.freeT = Math.max(0, (S.freeT || 0) - dt);
  const hung = S.zone >= 0 && !S.riding && d.stunT <= 0 && !d.locked && k.state !== 'lick' && k.state !== 'getup' && inp.run && Math.hypot(d.x - (S.hx || 0), d.z - (S.hz || 0)) < 1.6;
  if(!hung){ S.hungT = 0; S.hx = d.x; S.hz = d.z; }
  else if((S.hungT += dt) > 2){ S.hungT = 0; S.freeT = 1.6; }
  if(S.zone < 0) stepFolk(S, dt);
  checkLineup(S);
  growEndless(S.M, Math.max(d.z, k.z), S.ride ? 260 : S.toss && S.toss.lift ? 420 : 0);
  stepTrain(S, dt);
  if(S.ride){
    // on the train: no slopes to mind, only presents
    stepRide(S, inp, dt);
    glueSolo(S);
    k.speed = 0; k.air = false;
    S.zone = d.z > END_Z0 ? END : S.zone; S.trailS = Math.max(0, d.z - END_Z0); S.offTrail = false; S.nextGate = null;
    return;
  }

  // Bigfoot has them: no physics, no wildlife, just the ride
  if(S.toss){
    k.px0 = k.x; k.pz0 = k.z;
    stepToss(S, dt);
    if(S.tossLift){
      // that one went all the way back to the village: the run's over, but you're on your feet (nearly)
      // and free to take the lift, or have another go
      S.tossLift = false;
      const run = endRun(S, 'bigfoot');
      if(!S.banked) S.banked = run;
      S.zone = S.banked && S.banked.side !== END ? S.banked.side : 0; S.trailS = 0; S.offTrail = false; S.nextGate = null;
      S.wild.list.length = 0; S.wild.balls.length = 0;
      if(S.tossCrash){ S.tossCrash = false; crash(S, 'bigfoot'); if(S.mode === 'solo') glueSolo(S); }
      emit(S, 'endOver', { run });
    }
    if(S.tossCrash){ S.tossCrash = false; crash(S, 'bigfoot'); if(S.mode === 'solo') glueSolo(S); }
    checkRun(S, dt, 0);
    return;
  }
  if(inp.jump) dogJump(S, inp);
  stepWild(S, inp, dt);
  if(S.wolfCrash) crash(S, 'wolf');
  if(S.ballHit) snowballed(S, S.ballHit);
  checkSecret(S);
  stepBoarders(S, dt);
  if(S.boardCrash) crash(S, 'boarder');
  d.sprinting = !!inp.sprint && d.running && d.stamina > 0 && !d.locked;
  if(d.sprinting) d.stamina = Math.max(0, d.stamina - dt);
  else d.stamina = Math.min(SKI.staminaMax, d.stamina + SKI.staminaRegen*dt*(inp.sprint ? 0.25 : 1));

  const fx0 = k.x, fz0 = k.z;
  k.px0 = k.x; k.pz0 = k.z;
  const n = SKI.substeps, h = dt/n;
  S.inp = inp;
  for(let i = 0; i < n; i++){
    if(S.riding){
      // passenger: the sled does the moving
      S.leash.T = 0; S.leash.taut = false; S.leash.fx = S.leash.fz = 0; S.leash.strain = 0;
      stepSkier(S, h);
      if(S.riding) sitOnSled(S);
      continue;
    }
    if(S.mode === 'solo'){
      S.leash.T = 0; S.leash.taut = false; S.leash.fx = S.leash.fz = 0; S.leash.strain = 0;
      stepDog(S, inp, h);
      glueSolo(S);
      continue;
    }
    leashForce(S);
    if(S.mount) stepMount(S, h);
    else stepDog(S, inp, h);
    stepSkier(S, h);
    checkUnhook(S, h);
    // hopping off: hands off the steering and the sled stays under you; steer and you're clear
    if(S.hop){
      S.hop.t += h;
      const lean = inp.lean != null ? inp.lean : inp.steer || 0, side = Math.abs(lean) > 0.3, ahead = !!(inp.run || inp.sprint);
      if(!S.hop.steered && !side && (ahead || inp.whoa)){
        // forward: a leap out in front, already running; back: let the sled go on without you
        S.hop.steered = true;
        const f = ahead ? SKI.hopFwd : -Math.min(6, k.speed*0.7) - 1.5, w = ahead ? 1.6 : 0;
        d.vx += Math.sin(d.yaw)*f + Math.cos(d.yaw)*w; d.vz += Math.cos(d.yaw)*f - Math.sin(d.yaw)*w;
        emit(S, 'hopClear', { x: d.x, z: d.z });
      }
      if(!S.hop.steered && side){
        S.hop.steered = true;
        const px = Math.cos(d.yaw), pz = -Math.sin(d.yaw);    // the pup's left (+ steer is left)
        const sgn = Math.sign(lean);
        d.vx += px*sgn*SKI.hopSide; d.vz += pz*sgn*SKI.hopSide;
        d.yaw += sgn*0.5;
        emit(S, 'hopClear', { x: d.x, z: d.z });
      }
      if(!S.hop.steered && d.air){
        // straight up and down, as the sled sees it, however fast it's going
        const e = Math.min(1, h*8);
        d.vx = k.vx; d.vz = k.vz; d.x += (k.x - d.x)*e; d.z += (k.z - d.z)*e;
        if(d.vy < 0 && d.y < k.y + 0.3) d.air = false;
      }
      if(!d.air){
        const near = Math.hypot(k.x - d.x, k.z - d.z) < 1.8;
        if(!S.hop.steered && near && canBoard(S)){ S.riding = true; rideLoad(S, true); sitOnSled(S); emit(S, 'boarded', { x: k.x, z: k.z, back: true }); }
        S.hop = null;
      }
    }
  }
  // onto the ice: say so once per patch
  for(const w of S.mode === 'solo' ? [d] : [d, k]){
    if(w.ice > 0.5 && !w.wasIce) emit(S, 'ice', { x: w.x, z: w.z, who: w === d ? 'dog' : 'skier' });
    if(w.ice > 0.5) w.wasIce = 0.5; else w.wasIce = Math.max(0, (w.wasIce || 0) - dt);
  }
  if(S.mode !== 'solo') checkRescue(S, dt);
  checkGates(S, fx0, fz0);
  checkPickups(S, dt);
  checkRun(S, dt, Math.hypot(k.x - fx0, k.z - fz0));
  checkPatrol(S, dt);
}

export { takeLift, makeSim, stepSim, resetToSummit, setPupSize, crash, unhook, segCross, speedOf, setMode, loadCargo, damageCargo, newRun, takeTrain, onPallet, award, hitch, unhitch, canUnhitch, endRun };
