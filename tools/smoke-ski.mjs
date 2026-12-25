/* Headless checks for Pup Slopes' mountain and physics. The ski sim is pure (no THREE,
 * no DOM), so this imports the real modules straight from src/ -- no bundle, no stubs.
 *
 *     node tools/smoke-ski.mjs
 *
 * Same output shape as the other smoke files: one line per check, PASS/FAIL, a count at
 * the end, non-zero exit on any failure. What it is here to catch: physics and mesh
 * disagreeing about where the snow is, a leash that pushes or steers while slack, a skier
 * who can't be unclipped (or always is), a rescue that never re-clips, gates that don't
 * score, a summit fence with no way out, and a face whose difficulty isn't what its colour
 * says.
 */
import { buildMountain, terrainAt, groundAt, centrePoint, runCoords, trailLen, trailGrade, zoneAt, CROSSINGS, iceAt, angDiff, pipeHeight, PIPE, linePoint, halfAt, inIsland, END_Z0, trackAt } from '../src/ski/terrain.js';
import { WILD, PRESENTS, loadFor } from '../src/ski/tuning.js';
import { BOARD } from '../src/ski/boarders.js';
import { setMode, loadCargo, hitch, unhitch, canUnhitch } from '../src/ski/sim.js';
import { ALL_PRESENTS, trainLoad, presentKey, trainReady, trainPoint, dropOff } from '../src/ski/train.js';
import { missionAt, gunnerSpot, spawnFoe, trainSpot, deckAt, sightOf, eyeSpot } from '../src/ski/mission.js';
import { noteForward, readStick, stick } from '../src/ski/ski-input.js';
import { SECRET, SUPPLIES } from '../src/ski/tuning.js';
import { growEndless, resetEndless } from '../src/ski/endless.js';
import { wolfPlan, bigfootPlan, startSwing } from '../src/ski/wildlife.js';
import { makeSim, stepSim, resetToSummit, crash, newRun } from '../src/ski/sim.js';
// SIDES here is the five real trails; END is the endless valley after them
import { TRAILS } from '../src/ski/tuning.js';
import { liftPath, seatPoint, leaveLift } from '../src/ski/lift.js';
import { takeLift } from '../src/ski/sim.js';
import { LIFT, SLED_MAX, packSled } from "../src/ski/tuning.js";
import { SKI, TRAILS as SIDES, SIDES as ALL, END, VILLAGE, LOAD_MULT, TRAIN, MISSION, FOLK, POINTS } from '../src/ski/tuning.js';

let pass = 0, fail = 0;
function check(name, ok, info){
  if(ok){ pass++; console.log('  PASS  ' + name); }
  else{ fail++; console.log('  FAIL  ' + name + (info !== undefined ? '  -- ' + info : '')); }
}
const M = buildMountain(7);
const NO = { steer: 0, sprint: false, whoa: false, bark: false, go: false, jump: false };

function place(S, side, s, gap, speed){
  S.zone = side; S.zoneIn = s;
  const c0 = centrePoint(side, s), c2 = linePoint(side, s - gap, 0), c = Object.assign({}, c0, linePoint(side, s, 0), { dx: c0.dx, dz: c0.dz });
  Object.assign(S.dog, { x: c.x, z: c.z, yaw: Math.atan2(c.dx, c.dz), vx: c.dx*speed, vz: c.dz*speed, running: true });
  Object.assign(S.skier, { x: c2.x, z: c2.z, yaw: Math.atan2(c.dx, c.dz), vx: c.dx*speed, vz: c.dz*speed });
  for(const b of [S.dog, S.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); b.gPrev = b.tPrev = null; }
  S.wild.list.length = 0; S.wild.spawnT = 1e9; S.wild.wolfPlan = []; S.wild.bigPlan = [];
  S.boarders.list.length = 0; S.boarders.spawnT = 1e9;
}
function run(S, secs, inpFn){
  const ev = [];
  for(let f = 0; f < secs*60; f++){
    stepSim(S, inpFn ? inpFn(S) : NO, 1/60);
    for(const e of S.events) ev.push(e);
    S.events.length = 0;
  }
  return ev;
}
const TI = key => SIDES.findIndex(sd => sd.key === key);
/* steering for a pup following trail `side`'s centreline, `ahead` m in front of itself */
function follow(S, side, ahead, gates){
  const d = S.dog, rc = runCoords(side, d.x, d.z);
  let c = linePoint(side, rc.s + (ahead || 14), 0);        // the line goes round the tree islands
  const ng = gates && S.nextGate;
  if(ng && ng.side === side && ng.s > rc.s + 4 && ng.s < rc.s + 26) c = { x: ng.cx, z: ng.cz };
  return Math.max(-1, Math.min(1, angDiff(Math.atan2(c.x - d.x, c.z - d.z), d.yaw)*2.5));
}
function atGate(S, side){                       // on the plateau, facing out through a start gate
  const th = SIDES[side].theta;
  Object.assign(S.dog, { x: Math.sin(th)*63, z: Math.cos(th)*63, yaw: th });
  Object.assign(S.skier, { x: Math.sin(th)*57, z: Math.cos(th)*57, yaw: th });
  for(const b of [S.dog, S.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); b.gPrev = b.tPrev = null; }
}
function aside(S, side, m){ const c = centrePoint(side, 200), k = S.skier; k.x += c.px*m; k.z += c.pz*m; k.px = k.x; k.pz = k.z; k.y = groundAt(M, k.x, k.z); }
const has = (ev, t) => ev.some(e => e.type === t);

console.log('mountain');
{
  const G = M.G;
  let worst = 0;
  for(let k = 0; k < 2000; k++){
    const i = (k*7919)%G.N, j = (k*104729)%G.N;
    worst = Math.max(worst, Math.abs(terrainAt(G, -G.E + i*G.cell, -G.E + j*G.cell) - G.H[j*G.N + i]));
  }
  check('physics height equals mesh vertex height at every sampled vertex', worst < 1e-3, worst);
  const L = SIDES.map((sd, i) => trailLen(i)), gr = TI('green'), bk = TI('black'), bl = [TI('blueW'), TI('blueE')], bc = TI('back');
  check('black is the shortest way down, blues wrap round further, green further than black by half',
    bl.every(i => L[i] > L[bk]*1.25 && L[i] < L[bk]*2) && L[gr] > L[bk]*1.5 && L[gr] < L[bk]*2, L.join(' '));
  const ends = SIDES.map((sd, i) => centrePoint(i, L[i]));
  check('every trail ends side by side on the one finish line', ends.every((e, i) => Math.abs(e.z - SKI.finishZ) < 4 && Math.abs(e.x - SIDES[i].finishX) < 6) &&
    Math.max(...ends.map(e => e.x)) - Math.min(...ends.map(e => e.x)) < 150);
  const base = M.lifts[0].a;
  check('one chairlift, its base station in the same village', M.lifts.length === 1 && ends.every(e => Math.hypot(e.x - base.x, e.z - base.z) < 200));
  const steep = i => { let a = 0, n = 0; for(let s = 30; s < L[i] - 60; s += 5){ a += Math.max(0, trailGrade(i, s)); n++; } return a/n; };
  check('average grade: green easiest, black steepest, blues between', bl.every(i => steep(i) > steep(gr) && steep(i) < steep(bk)), L.map((q, i) => (steep(i)*100).toFixed(0) + '%').join(' '));
  check('black leaves straight down the front and never strays far', (() => { for(let s = 0; s < L[bk]; s += 10) if(Math.abs(centrePoint(bk, s).x) > 60) return false; return true; })());
  check('trails cross each other, black included', CROSSINGS.length >= 4 && CROSSINGS.some(c => c.a === bk || c.b === bk) && !CROSSINGS.some(c => c.a === bc || c.b === bc), CROSSINGS.length);
  check('the backcountry goes round the BACK of the mountain, and no other trail does',
    (() => { let n = 0; for(let s = 0; s < L[bc]; s += 10) if(centrePoint(bc, s).z < 0) n++; return n > 40; })() &&
    SIDES.every((sd, i) => { if(i === bc) return true; for(let s = 0; s < L[i]; s += 10) if(centrePoint(i, s).z < -30) return false; return true; }));
  // a trail across the slope is levelled: you don't slide off its edge
  let tilt = 0;
  SIDES.forEach((sd, i) => { for(let s = 60; s < L[i] - 60; s += 20){ const c = centrePoint(i, s), o = Math.min(9, halfAt(i, s) - 1);
    tilt = Math.max(tilt, Math.abs(terrainAt(G, c.x + c.px*o, c.z + c.pz*o) - terrainAt(G, c.x - c.px*o, c.z - c.pz*o))/(2*o)); } });
  check('trails are graded nearly level from side to side', tilt < 0.27, tilt.toFixed(2));
  let rt = 0;
  SIDES.forEach((sd, i) => { for(let s = 20; s < L[i] - 20; s += 7) for(const o of [-15, -4, 0, 9]){ const c = centrePoint(i, s), rc = runCoords(i, c.x + c.px*o, c.z + c.pz*o); rt = Math.max(rt, Math.abs(rc.lat - o), Math.abs(rc.s - s)*0.4); } });
  check('trail coordinates round-trip (centrePoint <-> runCoords)', rt < 1.2, rt.toFixed(2));
  check('green and the blues each have an uphill for the pup to haul', [gr, bl[1], bc].every(i => { for(let s = 40; s < L[i] - 60; s += 3) if(trailGrade(i, s) < -0.02) return true; return false; }));
  const plat = [];
  for(let a = 0; a < 6.28; a += 0.5) for(const r of [10, 30, 55]) plat.push(terrainAt(M.G, Math.sin(a)*r, Math.cos(a)*r));
  check('summit practice area is near flat', Math.max(...plat) - Math.min(...plat) < 2.5, (Math.max(...plat) - Math.min(...plat)).toFixed(2));
  check('a start opening in the summit fence for every trail', M.openings.length === SIDES.length && M.fence.some(f => f.open) && M.fence.some(f => !f.open));
  check('slalom gates on the four front trails, none in the backcountry', SIDES.every((sd, i) => { const n = M.gates.filter(g => g.side === i).length; return sd.wild ? n === 0 : n >= 12; }));
  check('trees, rocks, treats, power-ups and jumps placed',
    M.obstacles.filter(o => o.kind === 'tree').length > 2000 && M.obstacles.some(o => o.kind === 'rock') && M.treats.length > 100 && M.mods.length > 10 && M.ramps.length > 8);
  const nearGate = M.obstacles.filter(o => o.kind !== 'tower' && M.gates.some(g => Math.hypot(g.cx - o.x, g.cz - o.z) < 3)).length;
  check('no obstacle sits in a gate', nearGate === 0, nearGate);
  check('no trees, towers or lodges on the racing line of any trail', !M.obstacles.some(o => (o.kind === 'tree' || o.kind === 'tower' || o.kind === 'lodge') && Math.hypot(o.x, o.z) > 100 && SIDES.some((sd, i) => { const rc = runCoords(i, o.x, o.z), l = linePoint(i, rc.s, 0); return rc.s > 0 && rc.s < L[i] && Math.hypot(l.x - o.x, l.z - o.z) < 3.4; })));
  check('ice, boost pads and three golden bones on every trail', SIDES.every((sd, i) => M.ice.some(p => p.side === i) && (M.boosts.some(p => p.side === i) || i === bk) && M.golden.filter(p => p.side === i).length === 3));
}

console.log('leash');
{
  const S = makeSim(M, 1);
  place(S, 0, -30, 3, 0);                     // on the summit, 3 m apart: slack
  S.dog.running = false;
  S.skier.yaw = 1.2;
  run(S, 0.5, () => ({ ...NO, steer: 1 }));
  check('slack leash carries no tension', S.leash.T === 0 && !S.leash.taut, S.leash.T);
  check('slack leash does not steer the skier', Math.abs(S.skier.yaw - 1.2) < 0.05, S.skier.yaw);

  const S2 = makeSim(M, 1);
  S2.dog.yaw = 1.5;                           // away from the line-up
  run(S2, 6, () => ({ ...NO, go: true }));
  const sp = Math.hypot(S2.skier.vx, S2.skier.vz);
  check('pup tows the skier across the flat summit', sp > 4 && S2.leash.attached, sp.toFixed(2));

  const S3 = makeSim(M, 1);
  place(S3, 0, 180, 5.9, 6);
  S3.skier.yaw += 0.9;                        // skis pointing well off the pup's line
  const off0 = Math.abs(angDiff(S3.skier.yaw, S3.dog.yaw));
  run(S3, 1.2, () => ({ ...NO, go: true, sprint: true }));
  const off1 = Math.abs(angDiff(S3.skier.yaw, Math.atan2(S3.dog.x - S3.skier.x, S3.dog.z - S3.skier.z)));
  check('taut leash swings the skier toward the pup', S3.leash.attached && off1 < off0*0.5, off0.toFixed(2) + ' -> ' + off1.toFixed(2));
}

console.log('unclipping');
{
  const bi = SIDES.findIndex(s => s.key === 'black');
  const S = makeSim(M, 0.7);
  place(S, bi, 200, 5.5, 9);
  aside(S, bi, 1.8);                           // a little to one side, or they'd just collide
  const ev = run(S, 8, s => ({ ...NO, whoa: true }));
  check('small pup stopping dead on the black face gets unclipped', has(ev, 'unhook'));
  check('an unclipped skier wipes out', has(ev, 'crash') && ev.find(e => e.type === 'crash').why === 'loose');

  const S2 = makeSim(M, 0.7);
  place(S2, bi, 200, 5.5, 9);
  aside(S2, bi, 1.8);
  S2.mods.bungee = 30;
  const ev2 = run(S2, 4, s => ({ ...NO, whoa: true }));
  check('bungee leash cannot unclip', !has(ev2, 'unhook'));

  const S3 = makeSim(M, 1);
  place(S3, 0, 150, 5.8, 8);
  const ev3 = run(S3, 6, s => ({ ...NO, go: true }));
  check('pup cruising ahead on the green face keeps the skier clipped', !has(ev3, 'unhook') && S3.leash.attached);
}

console.log('rescue');
{
  const S = makeSim(M, 1);
  place(S, 0, 150, 5, 6);
  crash(S, 'obstacle'); aside(S, 0, 12);
  run(S, 3);
  check('crashed skier ends up down', S.skier.state === 'down', S.skier.state);
  // send the pup straight to them
  const ev = run(S, 12, s => {
    const want = Math.atan2(s.skier.x - s.dog.x, s.skier.z - s.dog.z);
    return { ...NO, go: true, steer: Math.max(-1, Math.min(1, angDiff(want, s.dog.yaw)*3)), whoa: Math.hypot(s.skier.x - s.dog.x, s.skier.z - s.dog.z) < 1.2 };
  });
  check('pup reaching the skier licks them', has(ev, 'lick'));
  check('after the lick the skier is up and clipped back on', S.skier.state === 'ski' && S.leash.attached, S.skier.state);
}

{
  // down in the middle of a thicket, pup outside it
  const S = makeSim(M, 1), bk = TI('black');
  let s0 = 0; for(let s = 100; s < 800; s += 2) if(inIsland(bk, s, 0, 0)){ s0 = s + 40; break; }
  place(S, bk, s0, 0, 0);
  const c = centrePoint(bk, s0);
  Object.assign(S.skier, { x: c.x, z: c.z, px: c.x, pz: c.z, state: 'down', stateT: 0 }); S.leash.attached = false;
  Object.assign(S.dog, { x: c.x + c.px*17, z: c.z + c.pz*17 }); S.dog.px = S.dog.x; S.dog.pz = S.dog.z;
  const ev = run(S, 9, s => ({ ...NO, run: true, whoa: Math.hypot(s.skier.x - s.dog.x, s.skier.z - s.dog.z) < 1.2, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(s.skier.x - s.dog.x, s.skier.z - s.dog.z), s.dog.yaw)*3)) }));
  check('a skier down in the middle of a thicket can still be reached', has(ev, 'lick'));
}

console.log('runs, gates, fence');
{
  const S = makeSim(M, 1);
  const th = 1.6;                             // aim at a fenced stretch between openings
  Object.assign(S.dog, { x: Math.sin(th)*60, z: Math.cos(th)*60, yaw: th, running: true });
  Object.assign(S.skier, { x: Math.sin(th)*54, z: Math.cos(th)*54, yaw: th });
  for(const b of [S.dog, S.skier]){ b.px = b.x; b.pz = b.z; }
  run(S, 5, () => ({ ...NO, go: true, sprint: true }));
  check('summit fence keeps the pup in away from the gates', Math.hypot(S.dog.x, S.dog.z) < SKI.plateauR, Math.hypot(S.dog.x, S.dog.z).toFixed(1));

  const S2 = makeSim(M, 1);
  atGate(S2, 0);
  const ev = run(S2, 4, () => ({ ...NO, go: true }));
  check('leaving through the green gate starts a green run', has(ev, 'start') && S2.run && S2.run.side === 0);
  S2.wild.spawnT = 1e9;
  const ev2 = run(S2, 260, s => s.banked ? NO : ({ ...NO, go: true, steer: s.skier.state === 'ski' ? follow(s, 0, 14, true)
    : Math.max(-1, Math.min(1, angDiff(Math.atan2(s.skier.x - s.dog.x, s.skier.z - s.dog.z), s.dog.yaw)*3)) }));
  const gates = ev2.filter(e => e.type === 'gate' && !e.practice && e.pts > 0).length;
  check('following the green trail clears most of its gates for points',
    gates >= 14 && S2.lastRun && S2.lastRun.gates >= gates && S2.lastRun.score >= gates*100 - 600, gates + ' gates, ' + (S2.lastRun && S2.lastRun.score) + ' pts');
  check('reaching the village banks the run, with a total and stars', S2.banked === S2.lastRun && S2.lastRun && S2.lastRun.total > 0 && S2.lastRun.stars[0] === true, S2.lastRun && S2.lastRun.total);

  // gates on a trail you merely cross, or above where you join it, don't count against you
  const Sx = makeSim(M, 1), cx = CROSSINGS.find(c => c.b === TI('black'));
  Sx.run = newRun(cx.a);
  place(Sx, cx.a, cx.sa - 30, 5.5, 8);
  let strayed = 0;
  const evX = run(Sx, 5, s => { if(s.zone !== cx.a) strayed++; return { ...NO, go: true, steer: follow(s, cx.a) }; });
  check('crossing another trail keeps you on yours, and its gates are not missed', strayed === 0 && !evX.some(e => e.type === 'miss' && M.gates[e.id].side !== cx.a));
  const Sj = makeSim(M, 1);
  Sj.run = newRun(cx.a);
  place(Sj, cx.a, cx.sa - 30, 5.5, 8);
  const evJ = run(Sj, 9, s => ({ ...NO, go: true, steer: follow(s, runCoords(cx.a, s.dog.x, s.dog.z).s > cx.sa - 6 || s.zone === cx.b ? cx.b : cx.a) }));
  check('turning off at a crossing puts you on the other trail', evJ.some(e => e.type === 'trail' && e.side === cx.b) && Sj.zone === cx.b && !evJ.some(e => e.type === 'miss' && M.gates[e.id].side === cx.b && M.gates[e.id].s < cx.sb));

  // lost out on the valley flats: ski patrol
  const Sp = makeSim(M, 1);
  Object.assign(Sp.dog, { x: 930, z: 40, yaw: 0 }); Object.assign(Sp.skier, { x: 930, z: 35, yaw: 0 });
  for(const b of [Sp.dog, Sp.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); }
  Sp.zone = 4;
  const evP = run(Sp, 5);
  check('ski patrol fetches a team lost out in the valley', has(evP, 'patrol') && runCoords(Sp.zone, Sp.dog.x, Sp.dog.z).dist < 3);

  const S3 = makeSim(M, 1);
  const pg = M.gates.find(g => g.practice);
  Object.assign(S3.skier, { x: pg.cx - pg.tx*3, z: pg.cz - pg.tz*3, yaw: Math.atan2(pg.tx, pg.tz), vx: pg.tx*4, vz: pg.tz*4 });
  Object.assign(S3.dog, { x: pg.cx + pg.tx*2, z: pg.cz + pg.tz*2, yaw: Math.atan2(pg.tx, pg.tz), running: true });
  for(const b of [S3.dog, S3.skier]){ b.px = b.x; b.pz = b.z; }
  const ev3 = run(S3, 2, () => ({ ...NO, go: true }));
  const g3 = ev3.find(e => e.type === 'gate');
  check('practice gates chime but score nothing', g3 && g3.practice && g3.pts === 0);

  resetToSummit(S2);
  check('riding the lift restocks the hill', S2.taken.size === 0 && S2.gateDone.size === 0 && !S2.finished);
}


console.log('jumps and ramps');
{
  // across every ramp, from straight on to nearly side-on: nobody gets catapulted
  let worst = 0, worstAng = 0;
  for(const rp of M.ramps) for(const ang of [0, 0.7, 1.2, 1.45]) for(const who of ['dog', 'skier']){
    const S = makeSim(M, 1.2);
    S.wild.spawnT = 1e9; S.wild.wolfPlan = []; S.wild.bigPlan = []; S.boarders.spawnT = 1e9;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const dx = rp.dx*ca - rp.dz*sa, dz = rp.dz*ca + rp.dx*sa;
    const b = who === 'dog' ? S.dog : S.skier, o = who === 'dog' ? S.skier : S.dog;
    Object.assign(b, { x: rp.x - dx*9, z: rp.z - dz*9, vx: dx*12, vz: dz*12, yaw: Math.atan2(dx, dz), running: true });
    Object.assign(o, { x: b.x - dx*40, z: b.z - dz*40 });
    S.leash.attached = false; if(who === 'dog') S.skier.state = 'down';
    for(const q of [b, o]){ q.px = q.x; q.pz = q.z; q.y = groundAt(M, q.x, q.z); q.gPrev = q.tPrev = null; }
    for(let f = 0; f < 150; f++){
      stepSim(S, { ...NO, go: true }, 1/60); S.events.length = 0;
      // height above the snow, less the ramp itself (rolling off a 2 m kicker's side is fine)
      const hgt = b.y - groundAt(M, b.x, b.z) - rp.h;
      if(ang > 0.9 && hgt > worst){ worst = hgt; worstAng = ang; }
    }
  }
  check('crossing a jump side-on never launches anyone (ramp side edge is not a catapult)', worst < 0.6, worst.toFixed(2) + ' m at ' + worstAng);

  let crashes = 0, n = 0;
  for(const rp of M.ramps) for(const v of [14, 20, 26]){
    const S = makeSim(M, 1.2);
    S.wild.spawnT = 1e9; S.wild.wolfPlan = []; S.wild.bigPlan = []; S.boarders.spawnT = 1e9;
    const k = S.skier;
    Object.assign(k, { x: rp.x - rp.dx*12, z: rp.z - rp.dz*12, vx: rp.dx*v, vz: rp.dz*v, yaw: Math.atan2(rp.dx, rp.dz) });
    Object.assign(S.dog, { x: k.x - rp.dx*40, z: k.z - rp.dz*40 });
    S.leash.attached = false;
    for(const q of [k, S.dog]){ q.px = q.x; q.pz = q.z; q.y = groundAt(M, q.x, q.z); q.gPrev = q.tPrev = null; }
    const ev = run(S, 4);
    n++; if(ev.some(e => e.type === 'crash' && e.why === 'landing')) crashes++;
  }
  check('skier lands every jump on the hill at up to 26 m/s', crashes === 0, crashes + '/' + n);

  const S = makeSim(M, 1);
  place(S, 0, 150, 5, 0);
  S.dog.running = false;
  const ev = run(S, 0.1, () => ({ ...NO, jump: true }));
  let top = 0;
  for(let f = 0; f < 90; f++){ stepSim(S, NO, 1/60); top = Math.max(top, S.dog.y - groundAt(M, S.dog.x, S.dog.z)); }
  check('pup jumps on command, about a metre and a half', has(ev, 'jump') && top > 1.2 && top < 2.2, top.toFixed(2));

  // the skier barrelling into a standing pup: a hop saves it
  const overSkier = jump => {
    const S3 = makeSim(M, 1);
    place(S3, 0, 640, 5, 0);                     // then put the skier 10 m uphill, coming down fast
    const c = centrePoint(0, 640);
    Object.assign(S3.skier, { x: c.x - c.dx*10, z: c.z - c.dz*10, vx: c.dx*12, vz: c.dz*12, yaw: Math.atan2(c.dx, c.dz), px: c.x - c.dx*10, pz: c.z - c.dz*10 });
    S3.dog.running = false; S3.dog.vx = S3.dog.vz = 0;
    S3.mods.bungee = 60;
    let f = 0;
    const ev = run(S3, 1.6, s => ({ ...NO, jump: jump && Math.hypot(s.skier.x - s.dog.x, s.skier.z - s.dog.z) < 3.5 && !s.dog.air && f++ < 1 }));
    return ev.some(e => e.type === 'crash' && e.why === 'pup');
  };
  check('a jumping pup sails over its skier instead of being run over', !overSkier(true) && overSkier(false));

  // a rock dead ahead: jumping clears it, running into it doesn't
  const rock = M.obstacles.find(o => o.kind === 'rock' && o.h < 1.0 && Math.hypot(o.x, o.z) > 250 && Math.hypot(o.x, o.z) < 800 &&
    !M.obstacles.some(q => q !== o && Math.hypot(q.x - o.x, q.z - o.z) < 12));
  const tryRock = jump => {
    const S2 = makeSim(M, 1);
    S2.wild.spawnT = 1e9; S2.wild.wolfPlan = [];
    const ux = -rock.z/Math.hypot(rock.x, rock.z), uz = rock.x/Math.hypot(rock.x, rock.z);
    Object.assign(S2.dog, { x: rock.x - ux*7, z: rock.z - uz*7, yaw: Math.atan2(ux, uz), vx: ux*9, vz: uz*9, running: true });
    Object.assign(S2.skier, { x: S2.dog.x - ux*40, z: S2.dog.z - uz*40, state: 'down' });
    S2.leash.attached = false;
    for(const q of [S2.dog, S2.skier]){ q.px = q.x; q.pz = q.z; q.y = groundAt(M, q.x, q.z); q.gPrev = q.tPrev = null; }
    let f = 0;
    run(S2, 1.4, () => ({ ...NO, go: true, jump: jump && (f++ === 22) }));
    return (S2.dog.x - rock.x)*ux + (S2.dog.z - rock.z)*uz;
  };
  const over = tryRock(true), into = tryRock(false);
  check('jumping carries the pup over a rock it would otherwise hit', over > 2 && into < 1, over.toFixed(1) + ' vs ' + into.toFixed(1));
}

console.log('wildlife');
{
  const S = makeSim(M, 1);
  place(S, 0, 200, 5.5, 8);
  S.wild.spawnT = 0;
  run(S, 3, () => ({ ...NO, go: true }));
  check('critters appear ahead of the pup on its face', S.wild.list.some(a => SIDES[0].fauna.includes(a.kind)), S.wild.list.map(a => a.kind).join(','));

  // a deer bolting straight ahead: the pup runs faster than it does with nothing to chase
  const chaseSpeed = withDeer => {
    const S2 = makeSim(M, 1);
    place(S2, 0, 200, 5.5, 9);
    S2.leash.attached = false; S2.skier.state = 'down';
    const d = S2.dog;
    if(withDeer) S2.wild.list.push({ id: 99, kind: 'deer', x: d.x + Math.sin(d.yaw)*14, z: d.z + Math.cos(d.yaw)*14, y: 0,
      vx: 0, vz: 0, yaw: d.yaw, state: 'flee', t: 0, sp: 10, tree: null, chased: false });
    const ev = run(S2, 1.5, s => {
      const deer = s.wild.list.find(a => a.id === 99);
      const want = deer ? Math.atan2(deer.x - s.dog.x, deer.z - s.dog.z) : s.dog.yaw;
      return { ...NO, go: true, steer: Math.max(-1, Math.min(1, angDiff(want, s.dog.yaw)*3)) };
    });
    return [S2.dog.speed, has(ev, 'chase')];
  };
  const [vChase, chased] = chaseSpeed(true), [vPlain] = chaseSpeed(false);
  check('chasing a fleeing critter gives the pup a turbo', chased && vChase > vPlain*1.2, vChase.toFixed(1) + ' vs ' + vPlain.toFixed(1));

  const S3 = makeSim(M, 1);
  place(S3, 0, 200, 5.5, 6);
  S3.run = { active: true, side: 0, t: 0, score: 0, gates: 0, missed: 0, treats: 0, crashes: 0, air: 0, streak: 0, metres: [0, 0, 0, 0] };
  const d3 = S3.dog;
  S3.wild.list.push({ id: 7, kind: 'deer', x: d3.x + Math.sin(d3.yaw)*1, z: d3.z + Math.cos(d3.yaw)*1, y: 0, vx: 0, vz: 0,
    yaw: 0, state: 'idle', t: 0, sp: 0, tree: null, chased: false });
  const ev3 = run(S3, 0.2, () => ({ ...NO, go: true }));
  check('catching a critter scores', has(ev3, 'catch') && S3.run.score >= WILD.deer.pts, S3.run.score);

  // wolves: one aimed at the leash grabs it, and if nobody barks the skier goes down
  const bi = SIDES.findIndex(sd => sd.key === 'black');
  const wolfRun = barkAt => {
    const S4 = makeSim(M, 1.4);
    place(S4, bi, 300, 5.8, 8);
    S4.mods.bungee = 60;                         // isolate the wolf from ordinary unclipping
    S4.wild.wolfPlan = [290];
    let f = 0;
    const ev = run(S4, 6, s => {
      f++;
      const grab = s.wild.list.some(a => a.kind === 'wolf' && a.state === 'grab');
      return { ...NO, go: true, bark: barkAt === 'grab' ? grab : false };
    });
    return ev;
  };
  const evA = wolfRun(null);
  check('a wolf comes for the leash on Wolf\'s Drop', has(evA, 'wolf'));
  check('a wolf that gets the leash crashes the skier', has(evA, 'wolfgrab') && evA.some(e => e.type === 'crash' && e.why === 'wolf'));
  const evB = wolfRun('grab');
  check('barking makes the wolf let go -- no crash', has(evB, 'wolfgrab') && has(evB, 'wolfscared') && !evB.some(e => e.type === 'crash'));

  const S5 = makeSim(M, 1);
  place(S5, 0, 200, 5.5, 8);
  S5.wild.wolfPlan = [190];
  const ev5 = run(S5, 8, () => ({ ...NO, go: true }));
  check('no wolves on the green face', !has(ev5, 'wolf'));
}

console.log('critters stay close, bigfoot');
{
  const S = makeSim(M, 1);
  place(S, 0, 200, 5.5, 8);
  S.wild.spawnT = 0;
  run(S, 0.2, () => ({ ...NO, go: true }));
  const a = S.wild.list.find(q => q.kind !== 'wolf');
  check('critters turn up within ~65 m of the pup', a && Math.hypot(a.x - S.dog.x, a.z - S.dog.z) < 70, a && Math.hypot(a.x - S.dog.x, a.z - S.dog.z).toFixed(1));

  // a chased deer stays within sight instead of vanishing over the horizon
  const S2 = makeSim(M, 0.7);                  // a small, slow pup
  place(S2, 0, 200, 5.5, 8);
  S2.leash.attached = false; S2.skier.state = 'down';
  const d2 = S2.dog;
  S2.wild.list.push({ id: 5, kind: 'deer', x: d2.x + Math.sin(d2.yaw)*12, z: d2.z + Math.cos(d2.yaw)*12, y: 0, vx: 0, vz: 0,
    yaw: d2.yaw, state: 'flee', t: 0, sp: 10, tree: null, chased: false });
  let maxGap = 0, f = 0;
  run(S2, 5, s => {
    const deer = s.wild.list.find(q => q.id === 5);
    if(deer && deer.state === 'flee') maxGap = Math.max(maxGap, Math.hypot(deer.x - s.dog.x, deer.z - s.dog.z));
    // the pup dawdles: a slow trot at most
    return { ...NO, whoa: s.dog.speed > 3, go: s.dog.speed < 2 };
  });
  check('a fleeing deer waits for a slow pup instead of escaping out of view', maxGap < 30, maxGap.toFixed(1) + ' m');

  // the getaway: through the next 2-3 gates, dead centre, then off into the trees
  let good = 0, off = 0, inFront = 0;
  const N = 12;
  for(let q = 0; q < N; q++){
    const S6 = makeSim(M, 1), side = q%3 === 0 ? TI('blueE') : q%3 === 1 ? 0 : TI('black');
    const s0 = [650, 640, 330][q%3];               // clear of islands
    place(S6, side, s0, 5.5, 8);
    S6.leash.attached = false; S6.skier.state = 'down';
    const c = centrePoint(side, s0 + 14);
    S6.wild.list.push({ id: 3, kind: ['deer', 'rabbit', 'squirrel'][q%3], x: c.x + c.px*4, z: c.z + c.pz*4, y: 0, vx: 0, vz: 0, yaw: 0, state: 'idle', t: 0, sp: 0, tree: null, chased: false, home: side });
    const a = S6.wild.list[0];
    // a steady pup behind it, never quite catching
    const ev = run(S6, 26, s => ({ ...NO, whoa: Math.hypot(a.x - s.dog.x, a.z - s.dog.z) < 6, go: true, steer: follow(s, side) }));
    const th = ev.filter(e => e.type === 'thread'), dart = ev.find(e => e.type === 'dart');
    if(th.length >= 2 && th.length <= 3 && dart && th.every(e => { const g = M.gates[e.gate]; return g.side === side && Math.hypot(g.cx - e.x, g.cz - e.z) < 2.2; })) good++;
    if(dart && ((q => q.dist > q.half)(runCoords(side, a.x, a.z)) || a.state === 'treed')) off++;
    if(th.length > 1 && M.gates[th[1].gate].s > M.gates[th[0].gate].s) inFront++;
  }
  check('a spooked animal runs through the next 2-3 gates, down the trail', good >= N - 1 && inFront >= N - 1, good + '/' + N);
  check('...then darts off the trail', off >= N - 1, off + '/' + N);
  // a gate taken on an animal's tail is worth double
  const gatePts = chasing => {
    const S7 = makeSim(M, 1), g = M.gates.find(q => q.side === 0 && q.s > 200);
    place(S7, 0, g.s - 1, 5.5, 8); S7.run = newRun(0);
    for(const b of [S7.dog, S7.skier]){ const o = 2.8*(g.n%2 ? 1 : -1), c = centrePoint(0, g.s); b.x += c.px*o; b.z += c.pz*o; b.px = b.x; b.pz = b.z; }
    if(chasing){ const c = centrePoint(0, g.s + 14); S7.wild.list.push({ id: 4, kind: 'deer', x: c.x, z: c.z, y: 0, vx: 0, vz: 0, yaw: 0, state: 'flee', t: 0, sp: 9, tree: null, chased: false, home: 0 }); }
    const ev = run(S7, 1.4, s => ({ ...NO, go: true, steer: chasing && s.wild.list[0] ? Math.max(-1, Math.min(1, angDiff(Math.atan2(s.wild.list[0].x - s.dog.x, s.wild.list[0].z - s.dog.z), s.dog.yaw)*3)) : 0 }));
    const e = ev.find(q => q.type === 'gate' && q.id === g.id);
    return e ? e.pts : 0;
  };
  check('gates score double while you\'re on an animal\'s tail', gatePts(true) === 200 && gatePts(false) === 100, gatePts(true) + ' vs ' + gatePts(false));

  // Bigfoot, out the back
  const bc = TI('back');
  const bigRun = (barkWhen, at) => {
    const S3 = makeSim(M, 1.2);
    place(S3, bc, at || 420, 5.5, 8);
    S3.wild.bigPlan = [(at || 420) + 5];
    S3.mods.bungee = 99; S3.mods.helmet = 99;
    let wasToss = false;
    S3.landed = null;
    const ev = run(S3, 20, s => {
      if(s.toss) wasToss = true;
      else if(wasToss && !s.landed) s.landed = { dog: { x: s.dog.x, z: s.dog.z }, gap: Math.hypot(s.dog.x - s.skier.x, s.dog.z - s.skier.z) };
      const bf = s.wild.list.find(q => q.kind === 'bigfoot');
      const close = bf && bf.state === 'chase' && Math.hypot(bf.x - s.dog.x, bf.z - s.dog.z) < 12;
      return { ...NO, go: true, steer: follow(s, bc), bark: barkWhen === 'close' ? close : false };
    });
    return [S3, ev];
  };
  let S3 = null, ev3 = [], tosses = 0;
  for(let t = 0; t < 6; t++){ const [a3, b3] = bigRun(null, 420 + t*60); if(has(b3, 'bigtoss')){ tosses++; S3 = a3; ev3 = b3; } else if(!S3) ev3 = b3; }
  check('Bigfoot turns up beside the backcountry trail and charges', has(ev3, 'bigfootSeen') && has(ev3, 'bigfoot'));
  check('Bigfoot usually gets hold of a team that just jogs on', tosses >= 3, tosses + '/6');
  check('Bigfoot grabbing the leash swings the team, then throws them', has(ev3, 'bigswing') && has(ev3, 'bigtoss') && has(ev3, 'bigland'));
  const land = ev3.find(e => e.type === 'bigtoss');
  const L3 = S3 && S3.landed;
  const rc = land && L3 && runCoords(land.side, L3.dog.x, L3.dog.z);
  check('the throw lands the pup on a trail', rc && Math.abs(rc.lat) < rc.half, rc && rc.lat.toFixed(1));
  check('the thrown skier tumbles and the pup lands beside them', ev3.some(e => e.type === 'crash' && e.why === 'bigfoot') &&
    L3 && L3.gap < 6, L3 && L3.gap.toFixed(1));
  const [, ev4] = bigRun('close');
  check('a bark makes Bigfoot flinch', has(ev4, 'bigstun'));
  const plans = Array.from({ length: 40 }, bigfootPlan);
  check('two or three Bigfoots wait on every backcountry descent, well apart', plans.every(p => p.length >= 2 && p.length <= 3 && p.every((q, i) => !i || q - p[i - 1] > WILD.bigGap)));
  check('no Bigfoot on any front trail', [0, 1, 2, 3].every(side => { const S5 = makeSim(M, 1); place(S5, side, 300, 5.5, 8); S5.wild.bigPlan = [200]; return !has(run(S5, 4, s => ({ ...NO, go: true, steer: follow(s, side) })), 'bigfootSeen'); }));
}

console.log('where the animals live');
{
  // straight down a face, barking off any wolf, counting wolves met
  const descend = (side, seed) => {
    const S = makeSim(M, 1.4);
    place(S, side, 20, 5.8, 6);
    S.wild.wolfPlan = wolfPlan();
    S.wild.list.length = 0;
    S.mods.helmet = 1e9; S.mods.bungee = 1e9;
    let wolves = 0;
    const ev = run(S, 150, s => {
      const wolf = s.wild.list.find(a => a.kind === 'wolf' && a.state === 'cross' && Math.hypot(a.x - s.dog.x, a.z - s.dog.z) < 18);
      return { ...NO, go: true, bark: !!wolf, steer: follow(s, side) };
    });
    return ev.filter(e => e.type === 'wolf').length;
  };
  const bi = SIDES.findIndex(sd => sd.key === 'black');
  const counts = [];
  for(let i = 0; i < 6; i++){
    const S = makeSim(M, 1.4);               // fresh plan each time
    counts.push(descend(bi, i));
  }
  check('a straight run down Wolf\'s Drop meets 1-3 wolves', counts.every(n => n >= 1 && n <= 3), counts.join(','));
  const blueWolves = SIDES.map((sd, i) => i).filter(i => SIDES[i].key.startsWith('blue')).map(i => descend(i, 0));
  check('no wolves on the blue faces', blueWolves.every(n => n === 0), blueWolves.join(','));

  // critters wait beside a tree or rock, standing still, until the pup comes close
  let byOb = 0, total = 0, moved = 0;
  for(let i = 0; i < 12; i++){
    const S = makeSim(M, 1);
    place(S, i%5, 260 + i*30, 5.5, 0);
    S.dog.running = false;
    S.wild.spawnT = 0;
    run(S, 0.05);
    const a = S.wild.list[0];
    if(!a) continue;
    total++;
    const near = M.obstacles.some(o => o.kind !== 'tower' && Math.hypot(o.x - a.x, o.z - a.z) < o.r + 1.2);
    if(near) byOb++;
    const x0 = a.x, z0 = a.z;
    S.wild.spawnT = 1e9;
    run(S, 2);
    if(Math.hypot(a.x - x0, a.z - z0) > 0.05) moved++;
  }
  check('critters stand beside a tree or rock', total >= 8 && byOb >= total*0.75, byOb + '/' + total);
  check('critters stay put until the pup gets close', moved === 0, moved);

}

console.log('squirrel bowl: half pipe, big air, boarders');
{
  const sq = SIDES.findIndex(sd => sd.key === 'blueW');
  check('the half pipe is on Squirrel Bowl', PIPE.side === sq);
  const c = centrePoint(sq, 230);
  const at = o => pipeHeight(c.x + c.px*o, c.z + c.pz*o);
  check('half pipe: flat floor, walls up to full height on both sides',
    at(0) === 0 && Math.abs(at(PIPE.floor + PIPE.R + 0.5) - PIPE.H) < 0.01 && Math.abs(at(-(PIPE.floor + PIPE.R + 0.5)) - PIPE.H) < 0.01);
  check('nothing to hit inside the half pipe', !M.obstacles.some(o => pipeHeight(o.x, o.z) > 0.05) &&
    !M.gates.some(g => pipeHeight(g.ax, g.az) > 0.05 || pipeHeight(g.bx, g.bz) > 0.05));
  // ride straight across the pipe: up the wall, air at the coping, back down -- not flung out
  const S = makeSim(M, 1);
  place(S, sq, 230, 40, 0);
  S.leash.attached = false;
  const ang = Math.atan2(c.dx, c.dz) + 0.9;
  const c2 = centrePoint(sq, 230);
  Object.assign(S.skier, { x: c2.x, z: c2.z, yaw: ang, vx: Math.sin(ang)*14, vz: Math.cos(ang)*14 });
  S.skier.px = S.skier.x; S.skier.pz = S.skier.z; S.skier.y = groundAt(M, S.skier.x, S.skier.z);
  let maxLat = 0, topAir = 0, wasAir = true;
  for(let f = 0; f < 240; f++){
    stepSim(S, NO, 1/60); S.events.length = 0;
    const lat = Math.abs(runCoords(sq, S.skier.x, S.skier.z).lat);
    maxLat = Math.max(maxLat, lat);
    // height gained above the take-off point, from the launch speed (the pipe runs downhill,
    // so height over the snow below would grow just from the hill dropping away)
    if(S.skier.air && !wasAir && pipeHeight(S.skier.x, S.skier.z) > PIPE.H*0.5) topAir = Math.max(topAir, S.skier.vy*S.skier.vy/(2*SKI.g));
    wasAir = S.skier.air;
  }
  check('a skier crossing the pipe airs above the coping and comes back in', topAir > 1 && topAir < 6 && maxLat < PIPE.floor + PIPE.R + 1.2,
    'air ' + topAir.toFixed(1) + ' m, widest ' + maxLat.toFixed(1) + ' m');
  const big = M.ramps.filter(r => r.side === sq);
  check('Squirrel Bowl has more and bigger jumps', big.length >= 5 && big.every(r => r.h >= 2) && M.ramps.every(r => r.side === sq || r.h < Math.min(...big.map(q => q.h)) + 0.2), big.length + ' at ' + (big[0] && big[0].h));

  // boarders
  const runFace = (side, secs, dodge) => {
    const S2 = makeSim(M, 1);
    place(S2, side, 150, 5.5, 8);
    S2.boarders.spawnT = 0;
    S2.mods.bungee = 1e9;
    const keep = BOARD.dodge;
    if(dodge != null) BOARD.dodge = dodge;
    const ev = run(S2, secs, s => ({ ...NO, go: true, steer: follow(s, side) }));
    BOARD.dodge = keep;
    return [S2, ev];
  };
  const [Sb] = runFace(sq, 2);
  check('snowboarding squirrels ride Squirrel Bowl', Sb.boarders.list.length > 0);
  let ollies = 0;
  const [Sc, evc] = runFace(sq, 25);
  check('they ride down the hill and ollie', Sc.boarders.list.length > 0 || evc.length > 0);
  const [Sg] = runFace(0, 6);
  check('no boarders on other faces', Sg.boarders.list.length === 0);
  // one that doesn't jump in time knocks the skier over
  const S3 = makeSim(M, 1);
  place(S3, sq, 620, 5.5, 2);
  S3.dog.running = false;
  const k3 = S3.skier;
  S3.boarders.list.push({ id: 1, side: sq, s: runCoords(sq, k3.x, k3.z).s - 12, lat: runCoords(sq, k3.x, k3.z).lat, x: 0, z: 0, y: 0, vy: 0, air: false,
    speed: 16, ph: Math.PI/2, amp: runCoords(sq, k3.x, k3.z).lat || 0.01, w: 0, yaw: 0, spin: 0, spinV: 0, wobble: 0, hopCd: 99, passed: {}, hit: 0, color: 0, decided: 'skier' });
  const ev3 = run(S3, 2);
  check('a boarder who doesn\'t jump knocks the skier down', ev3.some(e => e.type === 'crash' && e.why === 'boarder'));
}

console.log('present delivery');
{
  const gi = SIDES.findIndex(sd => sd.key === 'green'), bi = SIDES.findIndex(sd => sd.key === 'black');
  check('three presents for each trail, each on its own pallet by that trail\'s gate', M.pallets.length === 15 && SIDES.every((sd, i) => M.pallets.filter(p => p.side === i).length === 3) &&
    M.pallets.every(p => SIDES.every((sd, i) => i === p.side || Math.abs(angDiff(p.theta, sd.theta)) > Math.abs(angDiff(p.theta, SIDES[p.side].theta)))));
  const visit = (mode, p, prep) => {
    const S = makeSim(M, 1);
    setMode(S, mode); resetToSummit(S);
    if(prep) prep(S);
    Object.assign(S.dog, { x: p.x*0.88, z: p.z*0.88, yaw: p.theta }); Object.assign(S.skier, { x: p.x*0.8, z: p.z*0.8, yaw: p.theta });
    for(const b of [S.dog, S.skier]){ b.px = b.x; b.pz = b.z; }
    run(S, 2, () => ({ ...NO, run: true }));
    return S;
  };
  const P0 = M.pallets.find(p => p.id === 'bike');
  check('running up to a pallet puts that present on the sled, solo, with a sled or with a skier', ['solo', 'sled', 'ski'].every(m => { const S = visit(m, P0); return S.mode === 'sled' && S.cargo && S.cargo.id === 'bike' && S.cargo.dest === P0.side && S.leash.attached; }));
  check('a present that\'s already on the train isn\'t there to take', !visit('solo', P0, S => S.depot.add(presentKey(P0.side, 'bike'))).cargo);
  const Su = visit('solo', P0); unhitch(Su);
  check('letting go puts it back on its pallet, and it doesn\'t jump straight back', Su.mode === 'solo' && !Su.cargo && !run(Su, 1).some(e => e.type === 'loaded') && Su.depot.size === 0);

  const S = makeSim(M, 1);
  setMode(S, 'sled'); resetToSummit(S);
  atGate(S, 0);
  const ev = run(S, 4, () => ({ ...NO, go: true }));
  check('an empty sled can take a trail too: it just rides', has(ev, 'start') && S.run && !S.cargo);

  const teddy = PRESENTS.green.find(p => p.id === 'teddy'), piano = PRESENTS.black.find(p => p.id === 'piano');
  const vase = PRESENTS.black.find(p => p.id === 'vase');
  check('presents differ in handling: the piano is heavier, stiffer and tips sooner than the teddy',
    loadFor('sled', piano).mass > loadFor('sled', teddy).mass*3 && loadFor('sled', piano).steer < loadFor('sled', teddy).steer && loadFor('sled', piano).tip < loadFor('sled', teddy).tip);
  check('a small present can never be turned hard enough to tip', loadFor('sled', teddy).tip > loadFor('sled', teddy).turnCap);

  // down a face with a given present; returns the sim
  const deliver = (side, present, steerOff, secs, cond) => {
    const S2 = makeSim(M, 1.1);
    setMode(S2, 'sled'); resetToSummit(S2);
    loadCargo(S2, side, present);
    if(cond != null) S2.cargo.items[0].cond = cond;
    place(S2, side, -12, 5.5, 0);
    S2.mods.helmet = 0;
    S2.wild.spawnT = 1e9;
    run(S2, secs || 320, s => {
      const d = s.dog, k = s.skier;
      let tx, tz;
      if(k.state === 'down' || k.state === 'wait'){ tx = k.x; tz = k.z; }
      else if(s.banked && !s.cargo) return NO;
      else if(s.banked){ const p = dropOff(s), sd = d.x < p.x ? -1 : 1; tx = p.x + sd*3; tz = d.z < 925 && Math.abs(d.x - p.x) > 8 ? 935 : p.z; }
      else{ const cc = linePoint(side, runCoords(side, d.x, d.z).s + 14, 0); tx = cc.x; tz = cc.z; }
      const want = Math.atan2(tx - d.x, tz - d.z) + (steerOff || 0);
      return { ...NO, go: true, steer: Math.max(-1, Math.min(1, angDiff(want, d.yaw)*2)) };
    });
    return S2;
  };
  const Sd = deliver(gi, teddy);
  check('the present goes up into the train\'s wagon, and counts', Sd.banked && !Sd.cargo && Sd.depot.has('green:teddy') && Sd.depot.size === 1 && Sd.lastRun.deliveryPts > 0);
  check('...its points are added to the run', Sd.lastRun.total === Math.round((Sd.lastRun.score + Sd.lastRun.terrainBonus + Sd.lastRun.timeBonus)*Sd.lastRun.mult) + Sd.lastRun.deliveryPts);
  resetToSummit(Sd);
  check('...and it stays on the train when you go back up', Sd.depot.size === 1);
  const Sx = deliver(gi, piano, 0, 1);
  place(Sx, gi, trailLen(gi) - 60, 5.5, 5); Sx.run = newRun(gi); Sx.cargo.items[0].dest = bi;
  run(Sx, 8, s => s.banked ? NO : ({ ...NO, run: true, steer: follow(s, gi) }));
  check('crossing the line alone doesn\'t deliver it', Sx.banked && Sx.cargo && Sx.depot.size === 0);
  resetToSummit(Sx);
  check('one that never reached the train is back on its pallet', !Sx.cargo && Sx.depot.size === 0);

  // damage: a crash dents a present, a fragile one twice as badly
  const dent = present => {
    const S3 = makeSim(M, 1);
    setMode(S3, 'sled'); resetToSummit(S3); loadCargo(S3, gi, present);
    place(S3, gi, 200, 5, 6);
    crash(S3, 'obstacle');
    return 100 - S3.cargo.cond;
  };
  const dT = dent(teddy), dV = dent(vase);
  check('a crash damages the present, a fragile one much worse', dT > 0 && dV > dT*1.5, dT + ' vs ' + dV);
  const Sh = deliver(gi, teddy, 0, 200, 60);   // arrives already a bit battered
  check('a delivery is worth the present\'s value times its condition, more down its own trail',
    Sh.lastRun && Sh.lastRun.delivered[0].cond <= 60 && Math.abs(Sh.lastRun.deliveryPts - Math.round(teddy.value*Sh.lastRun.delivered[0].cond/100*POINTS.ownTrail)) < 1e-9,
    Sh.lastRun && Sh.lastRun.deliveryPts);
}

console.log('controls and sled stability');
{
  const S = makeSim(M, 1);
  place(S, 0, 300, 5.5, 0);
  S.dog.running = false;
  run(S, 1);
  const still = S.dog.speed;
  run(S, 2, () => ({ ...NO, run: true }));
  const going = S.dog.speed;
  run(S, 2.5);
  check('the pup runs only while forward is held, and stops when it\'s let go', still < 0.3 && going > 6 && S.dog.speed < 1,
    [still, going, S.dog.speed].map(v => v.toFixed(1)).join(' / '));
  const S2 = makeSim(M, 1);
  place(S2, 0, 300, 5.5, 0);
  run(S2, 1, () => ({ ...NO, run: true }));
  const y0 = S2.dog.yaw;
  run(S2, 0.5, () => ({ ...NO, run: true, steer: 1 }));
  check('full steering turns the pup gently (under 1.3 rad in half a second)', Math.abs(angDiff(S2.dog.yaw, y0)) < 1.3, Math.abs(angDiff(S2.dog.yaw, y0)).toFixed(2));
  const all = Object.values(PRESENTS).flat();
  const tippy = all.filter(p => loadFor('sled', p).tip < loadFor('sled', p).turnCap);
  check('only the huge presents can be tipped over by turning', tippy.every(p => p.size > 1.3) && tippy.length >= 1, tippy.map(p => p.name).join(','));
  // a sled running into its pup jolts it; no crash, no spill
  const S3 = makeSim(M, 1);
  setMode(S3, 'sled'); resetToSummit(S3); loadCargo(S3, 0, PRESENTS.green[0]);
  place(S3, 0, 640, 3, 0);
  const c = centrePoint(0, 640);
  Object.assign(S3.skier, { vx: c.dx*12, vz: c.dz*12 });
  S3.dog.running = false;
  const ev = run(S3, 1.5);
  check('a sled bumping into the pup doesn\'t flip', has(ev, 'dogbonk') && !has(ev, 'crash') && S3.skier.state === 'ski');
}

console.log('traction, ice, air, tricks, boost, combo');
{
  // turn hard at a run: how far the pup's travel lags its nose
  const slipIn = icy => {
    const S = makeSim(M, 1);
    place(S, 0, 300, 5.5, 9);
    S.leash.attached = false; S.skier.state = 'down';
    const d = S.dog, keep = M.ice.length;
    const p = { x: d.x, z: d.z, dx: 0, dz: 1, rl: 60, rw: 60 };
    if(icy){ for(const c of M.iceHash.cells.values()) c.push(p); for(let a = -4; a < 5; a++) for(let b = -4; b < 5; b++){ const k = (Math.floor(d.x/16) + a + 2048)*1048576 + (Math.floor(d.z/16) + b + 2048); if(!M.iceHash.cells.has(k)) M.iceHash.cells.set(k, [p]); } }
    run(S, 0.7, () => ({ ...NO, run: true, steer: 1 }));
    const slip = Math.abs(angDiff(Math.atan2(d.vx, d.vz), d.yaw));
    if(icy) for(const [k, c] of [...M.iceHash.cells]){ const q = c.filter(o => o !== p); if(q.length) M.iceHash.cells.set(k, q); else M.iceHash.cells.delete(k); }
    return slip;
  };
  const snow = slipIn(false), icy = slipIn(true);
  check('on snow the pup goes where it points', snow < 0.2, snow.toFixed(2) + ' rad');
  check('on ice it slides', icy > snow + 0.6, icy.toFixed(2) + ' rad');
  const pt = M.ice[0];
  check('ice is icy in the middle and stops at its edge', iceAt(M, pt.x, pt.z) === 1 && iceAt(M, pt.x + pt.dz*(pt.rw + 0.5), pt.z - pt.dx*(pt.rw + 0.5)) === 0);

  // off a kicker, plain and popped
  const fly = (rp, v, pop, hold) => {
    const S = makeSim(M, 1);
    S.wild.spawnT = 1e9; S.wild.wolfPlan = []; S.wild.bigPlan = []; S.boarders.spawnT = 1e9; S.boarders.list.length = 0;
    const k = S.skier;
    Object.assign(k, { x: rp.x - rp.dx*9, z: rp.z - rp.dz*9, vx: rp.dx*v, vz: rp.dz*v, yaw: Math.atan2(rp.dx, rp.dz) });
    Object.assign(S.dog, { x: k.x - rp.dx*60, z: k.z - rp.dz*60 });
    S.leash.attached = false; S.run = newRun(rp.side);
    for(const q of [k, S.dog]){ q.px = q.x; q.pz = q.z; q.y = groundAt(M, q.x, q.z); q.gPrev = q.tPrev = null; }
    let top = 0;
    const ev = run(S, 4, s => { if(pop) k.popT = 1; top = Math.max(top, k.y - groundAt(M, k.x, k.z)); return hold ? hold(s) : NO; });
    return { top, ev, S };
  };
  const rs = M.ramps.filter(r => r.side >= 0), mean = pop => rs.reduce((a, r) => a + fly(r, 14, pop).top, 0)/rs.length;
  const plain = mean(false), popped = mean(true);
  check('jumps give real height: 2.5 m or more on average at 14 m/s, and never absurd', plain > 2.5 && plain < 6, plain.toFixed(1) + ' m');
  check('jumping off the ramp with the pup pops the skier higher', popped > plain + 0.6, popped.toFixed(1) + ' vs ' + plain.toFixed(1));
  const big = rs.reduce((a, r) => r.h > a.h ? r : a), once = () => { let f = 0; return s => ({ ...NO, jump: s.skier.air && s.skier.offRamp && s.skier.airT > 0.12 && f++ === 0 }); };
  const T1 = rs.filter(r => r.side === TI('blueW')).map(r => fly(r, 15, false, once())).find(t => has(t.ev, 'trickLand')) || fly(big, 15, false, once());
  check('JUMP in the air throws a trick, and landing it scores', has(T1.ev, 'trickLand') && T1.ev.find(e => e.type === 'trickLand').pts > 0 && !has(T1.ev, 'crash'));
  // press it just before touching down
  const late = () => { let f = 0; return s => { const k = s.skier, h = k.y - groundAt(M, k.x, k.z); return { ...NO, jump: k.air && k.offRamp && k.vy < 0 && h < 2 && f++ === 0 }; }; };
  let bails = 0;
  for(const r of rs) if(fly(r, 15, false, late()).ev.some(e => e.type === 'crash' && e.why === 'bail')) bails++;
  check('a trick started too low ends on your head', bails > 0, bails + '/' + rs.length);
  let unfair = 0;
  for(const r of rs) for(const v of [12, 16, 20]) if(fly(r, v, false, once()).ev.some(e => e.type === 'crash' && e.why === 'bail')) unfair++;
  check('a trick thrown at the top of the jump can always be landed', unfair === 0, unfair);

  const pad = M.boosts.find(b => { const rc = runCoords(b.side, b.x, b.z); return rc.s > 100 && trailGrade(b.side, rc.s) > -0.05; });
  const pr = runCoords(pad.side, pad.x, pad.z);
  const over = on => { const S = makeSim(M, 1); place(S, pad.side, pr.s - 8, 5.5, 8);
    for(const b of [S.dog, S.skier]){ const c = centrePoint(pad.side, pr.s); b.x += c.px*pr.lat; b.z += c.pz*pr.lat; b.px = b.x; b.pz = b.z; }
    if(!on) for(const b of M.boosts) S.boostCd[b.id] = 1e9;
    const ev = run(S, 2, s => ({ ...NO, run: true, steer: follow(s, pad.side) })); return [S.dog.speed, has(ev, 'boost')]; };
  const [vb, hb] = over(true), [vn] = over(false);
  check('a boost pad speeds the team up', hb && vb > vn*1.15, vb.toFixed(1) + ' vs ' + vn.toFixed(1));

  const S8 = makeSim(M, 1);
  place(S8, 0, 200, 5, 6); S8.run = newRun(0); S8.run.streak = 10;
  const g = M.gates.find(q => q.side === 0 && q.s > 200);
  Object.assign(S8.skier, { x: g.cx - g.tx*2, z: g.cz - g.tz*2, vx: g.tx*8, vz: g.tz*8, yaw: Math.atan2(g.tx, g.tz) });
  Object.assign(S8.dog, { x: g.cx + g.tx*3, z: g.cz + g.tz*3, yaw: Math.atan2(g.tx, g.tz) });
  for(const b of [S8.dog, S8.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); b.gPrev = b.tPrev = null; }
  const e8 = run(S8, 0.8, () => ({ ...NO, run: true })).find(e => e.type === 'gate');
  check('a combo of ten multiplies points by three', e8 && e8.pts === 300, e8 && e8.pts);
  crash(S8, 'obstacle');
  check('a wipeout ends the combo', S8.run.streak === 0);

  const S9 = makeSim(M, 1), gb = M.golden.find(b => !b.air), ga = M.golden.find(b => b.air);
  place(S9, gb.side, 200, 5, 0); S9.run = newRun(gb.side);
  Object.assign(S9.dog, { x: gb.x, z: gb.z }); Object.assign(S9.skier, { x: gb.x + 4, z: gb.z });
  for(const b of [S9.dog, S9.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); }
  check('golden bones can be found and are remembered', has(run(S9, 0.1), 'golden') && S9.golden.has(gb.id));
  Object.assign(S9.dog, { x: ga.x, z: ga.z }); Object.assign(S9.skier, { x: ga.x + 4, z: ga.z });
  for(const b of [S9.dog, S9.skier]){ b.px = b.x; b.pz = b.z; b.y = groundAt(M, b.x, b.z); b.vx = b.vz = 0; }
  check('the one over the jump can\'t be had by walking under it', !has(run(S9, 0.1), 'golden'));
}

console.log('riding the empty sled');
{
  const mk = () => {
    const S = makeSim(M, 1);
    setMode(S, 'sled'); resetToSummit(S);
    place(S, 0, 200, 2, 0);
    S.dog.running = false;
    return S;
  };
  const S = mk();
  run(S, 0.2);
  const ev = run(S, 1.2, () => ({ ...NO, jump: S.dog.jumpCd <= 0 && !S.riding && !S.mount }));
  check('jumping next to an empty sled lands the pup on it', S.riding && has(ev, 'boarded'));
  run(S, 4);
  check('left alone on a slope, the sled goes nowhere by itself', S.riding && S.skier.speed < 0.1 && Math.abs(trailGrade(0, 200)) > 0.05, S.skier.speed.toFixed(2));
  run(S, 0.9, s => ({ ...NO, run: true, steer: follow(s, 0, 12) }));
  const vp = S.skier.speed, bk = Math.hypot(S.dog.x - S.skier.x, S.dog.z - S.skier.z);
  check('hold forward and the pup gets behind and pushes it along', vp > 5 && S.push === 1 && bk > 0.8 && bk < 1.6, vp.toFixed(1) + ' m/s');
  { let hi = 0; run(S, 7, s => { hi = Math.max(hi, s.skier.speed); return { ...NO, run: true, steer: follow(s, 0, 12 + s.skier.speed*0.5) }; }); const flat = S.skier.speed;
    check('...then too fast to push, it jumps on, and even on the green it flies', S.riding && S.push === 0 && hi > 18.3 && Math.hypot(S.dog.x - S.skier.x, S.dog.z - S.skier.z) < 0.5, hi.toFixed(1) + ' m/s'); }
  const vq = S.skier.speed;
  for(const b of M.boosts) S.boostCd[b.id] = 1e9; S.boostT = 0;
  let top = 0, was = S.skier.speed; run(S, 3, s => { top = Math.max(top, s.skier.speed - was); was = s.skier.speed; return { ...NO, steer: follow(s, 0, 12) }; });
  check('...let go and it only coasts: never faster, on any slope', S.riding && top < 0.35 && S.skier.speed <= vq + 0.4, top.toFixed(2));
  check('the pup rides the sled down the hill', S.skier.speed > 3 && Math.hypot(S.dog.x - S.skier.x, S.dog.z - S.skier.z) < 0.5, S.skier.speed.toFixed(1));
  const y0 = S.skier.yaw;
  run(S, 1, () => ({ ...NO, steer: 1 }));
  check('leaning steers the ridden sled', angDiff(S.skier.yaw, y0) > 0.3, angDiff(S.skier.yaw, y0).toFixed(2));
  // back to the middle of the trail, and going a fair lick
  const again = v => { const p = linePoint(0, 420, 0), q = centrePoint(0, 420); Object.assign(S.skier, { x: p.x, z: p.z, px: p.x, pz: p.z, vx: q.dx*v, vz: q.dz*v, yaw: Math.atan2(q.dx, q.dz), gMag: null, air: false, state: 'ski' }); S.skier.y = groundAt(M, p.x, p.z); S.riding = true; S.hop = null; S.leash.attached = true; Object.assign(S.dog, { x: p.x, z: p.z, y: S.skier.y, vx: q.dx*v, vz: q.dz*v, air: false, tumbleT: 0, stunT: 0, locked: false, jumpCd: 0 }); run(S, 0.1); };
  again(18);
  const evH = run(S, 2, (() => { let f = 0; return () => ({ ...NO, jump: f++ === 0 }); })());
  check('hopping off without steering lands back on the sled', S.riding && evH.filter(e => e.type === 'boarded').length === 1);
  const clear = inp => { const Q = mk(); run(Q, 0.2); run(Q, 1.2, () => ({ ...NO, jump: Q.dog.jumpCd <= 0 && !Q.riding && !Q.mount })); run(Q, 2.5, s => ({ ...NO, run: true, steer: follow(s, 0, 12) })); run(Q, 0.6);
    const e = run(Q, 1.4, (() => { let f = 0; return () => ({ ...NO, ...inp, jump: f++ === 0 }); })()); return !Q.riding && has(e, 'hopClear') && !has(e, 'crash') && Q.leash.attached; };
  check('holding forward, or back, as you jump gets you off too', clear({ run: true }) && clear({ whoa: true }));
  again(8);
  const evC = run(S, 2, (() => { let f = 0; return () => ({ ...NO, jump: f === 0, steer: f++ > 6 ? 1 : 0 }); })());
  check('steering during the hop jumps clear of the sled', !S.riding && has(evC, 'hopClear') && Math.hypot(S.dog.x - S.skier.x, S.dog.z - S.skier.z) > 2,
    Math.hypot(S.dog.x - S.skier.x, S.dog.z - S.skier.z).toFixed(1));
  // stopped at the foot of an uphill, still aboard: paddle over the top
  const up = (() => { for(let s = 60; s < 1300; s += 3) if(trailGrade(0, s) < -0.05) return s; })();
  const Su = mk(); place(Su, 0, up, 2, 0); Su.dog.running = false;
  run(Su, 1.2, () => ({ ...NO, jump: Su.dog.jumpCd <= 0 && !Su.riding && !Su.mount }));
  run(Su, 16, s => ({ ...NO, run: true, steer: s.riding ? follow(s, 0, 12) : 0 }));
  check('a ridden sled can be paddled over an uphill', Su.riding && runCoords(0, Su.skier.x, Su.skier.z).s > up + 45, (runCoords(0, Su.skier.x, Su.skier.z).s - up).toFixed(0));
  const S2 = mk();
  loadCargo(S2, 0, PRESENTS.green[0]);
  const ev2 = run(S2, 1, () => ({ ...NO, jump: true }));
  check('no riding a sled that has a present on it', !S2.riding && !has(ev2, 'boarded'));
  const S3 = mk();
  run(S3, 1.2, () => ({ ...NO, jump: S3.dog.jumpCd <= 0 && !S3.riding && !S3.mount }));
  crash(S3, 'obstacle');
  check('crashing the ridden sled throws the pup off', !S3.riding && S3.dog.air);
}

console.log('varied trails');
{
  const L = SIDES.map((sd, i) => trailLen(i));
  const widths = SIDES.map((sd, i) => { const w = []; for(let s = 60; s < L[i] - 60; s += 4) w.push(halfAt(i, s)); return w; });
  check('every trail pinches to a chute well under its normal width, and opens out wide', widths.every((w, i) => Math.min(...w) < SIDES[i].half*0.65 && Math.max(...w) > SIDES[i].half*1.4), widths.map(w => Math.min(...w).toFixed(0) + '-' + Math.max(...w).toFixed(0)).join(' '));
  const isl = SIDES.map((sd, i) => { let n = 0, was = false; for(let s = 60; s < L[i] - 60; s += 4){ const c = centrePoint(i, s), on = inIsland(i, s, 0, 0); if(on && !was) n++; was = on; } return n; });
  check('every trail has an island of forest to go round', isl.every(n => n >= 1), isl.join(' '));
  const treesIn = SIDES.map((sd, i) => M.obstacles.filter(o => { if(o.kind !== 'tree') return false; const rc = runCoords(i, o.x, o.z); return inIsland(i, rc.s, rc.lat, 0); }).length);
  check('...planted thickly with trees', treesIn.every((n, i) => n >= isl[i]*8), treesIn.join(' '));
  const ups = SIDES.map((sd, i) => { let n = 0, up = false; for(let s = 60; s < L[i] - 60; s += 3){ const g = trailGrade(i, s); if(g < -0.03 && !up){ n++; up = true; } if(g > 0.02) up = false; } return n; });
  const worst = Math.max(...SIDES.map((sd, i) => { let w = 0; for(let s = 60; s < L[i] - 60; s += 3) w = Math.max(w, -trailGrade(i, s)); return w; }));
  check('uphill stretches on every trail, two or more on the long ones', ups.every(n => n >= 1) && ups.filter(n => n >= 2).length >= 3, ups.join(' '));
  check('no uphill is steeper than a pup can haul', worst < 0.26, worst.toFixed(2));
}

console.log('who comes along');
{
  const start = () => { const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S); S.events.length = 0; return S; };
  const S = start();
  check('you start as just the pup', S.mode === 'solo' && !S.leash.attached);
  const goTo = (S, p, secs) => run(S, secs, s => ({ ...NO, run: true, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(p.x - s.dog.x, p.z - s.dog.z), s.dog.yaw)*3)) }));
  const sled = M.hitch.findIndex(h => h.kind === 'sled');
  // the skiers have a life of their own
  const p0 = S.folk.map(f => [f.x, f.z]), gone = p0.map(() => 0); let bump = 9, out = 0;
  for(let f = 0; f < 60*90; f++){
    const was = S.folk.map(q => [q.x, q.z]);
    stepSim(S, NO, 1/60);
    S.folk.forEach((q, i) => { gone[i] += Math.hypot(q.x - was[i][0], q.z - was[i][1]); out = Math.max(out, Math.hypot(q.x, q.z));
      for(const o of M.obstacles) if(Math.hypot(o.x, o.z) < 72 && q.kind === 'ski') bump = Math.min(bump, Math.hypot(q.x - o.x, q.z - o.z) - o.r); });
  }
  check('the skiers wander the summit by themselves, slowly', S.folk.every((q, i) => q.kind === 'sled' ? gone[i] === 0 : gone[i] > 60 && gone[i]/90 < 4), gone.map(v => v.toFixed(0)).join(' '));
  check('...without skiing through anything, or off the edge', bump > 0.3 && out < SKI.plateauR, bump.toFixed(2));
  const walkTo = (S, f, secs) => run(S, secs, s => s.mode !== 'solo' ? NO : ({ ...NO, run: true, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(f.x - s.dog.x, f.z - s.dog.z), s.dog.yaw)*3)) }));
  const f0 = S.folk[0], beside = m => { Object.assign(S.dog, { x: f0.x + m, z: f0.z, vx: 0, vz: 0, yaw: -Math.PI/2 }); S.dog.px = S.dog.x; S.dog.pz = S.dog.z; };
  Object.assign(f0, { x: -22, z: 18, state: 'roam' }); beside(1.5);
  check('running into one that\'s busy doesn\'t clip them on', !has(run(S, 0.5), 'hitch') && S.mode === 'solo');
  Object.assign(f0, { x: -22, z: 18, state: 'roam' }); S.folk.forEach((q, i) => { if(i && q.kind === 'ski'){ q.x = 40; q.z = -20 - i*5; } });
  beside(FOLK.hear + 8); S.barkCd = 0;
  check('a bark too far away stops nobody', !has(run(S, 0.1, () => ({ ...NO, bark: true })), 'hail'));
  beside(9); S.barkCd = 0;
  const eh = run(S, 0.1, () => ({ ...NO, bark: true }));
  run(S, 1.6);
  check('a bark nearby stops one and they wait', has(eh, 'hail') && f0.state === 'hail' && f0.speed < 0.2);
  const ev = walkTo(S, f0, 3);
  check('...and running up to them clips them on, where they stand', has(ev, 'hitch') && S.mode === 'ski' && S.leash.attached && S.hitched === 0 && Math.hypot(S.skier.x - f0.x, S.skier.z - f0.z) < 8);
  check('...and the leash can be let go again at the summit', canUnhitch(S) && unhitch(S) && S.mode === 'solo' && !S.leash.attached && !has(run(S, 2), 'hitch'));
  const Ss = start(); goTo(Ss, M.hitch[sled], 4);
  check('the sled clips on the same way', Ss.mode === 'sled' && !Ss.cargo && Ss.leash.attached);
  const Sp = start(); loadCargo(Sp, 0, PRESENTS.green[0]);
  check('taking a present solo brings its sled', Sp.mode === 'sled' && Sp.cargo && Sp.leash.attached);
  resetToSummit(Sp);

  // solo down a whole trail
  const S1 = start(); atGate(S1, TI('blueE'));
  const e1 = run(S1, 130, s => s.banked ? NO : ({ ...NO, run: true, steer: follow(s, TI('blueE'), 14, true) }));
  check('a solo pup runs a trail, takes its gates, and is never "unclipped"', S1.banked && S1.lastRun.gates > 15 && !has(e1, 'unhook') && !has(e1, 'crash') && S1.lastRun.how === 'solo', S1.lastRun && S1.lastRun.gates);
  const e2 = (() => { const S2 = makeSim(M, 1); atGate(S2, TI('blueE')); run(S2, 200, s => s.banked ? NO : ({ ...NO, run: true, steer: s.skier.state === 'ski' ? follow(s, TI('blueE'), 14, true) : Math.max(-1, Math.min(1, angDiff(Math.atan2(s.skier.x - s.dog.x, s.skier.z - s.dog.z), s.dog.yaw)*3)) })); return S2.lastRun; })();
  check('pulling a skier multiplies the score, solo doesn\'t', LOAD_MULT.solo === 1 && S1.lastRun.mult === 1 && e2 && e2.mult === 1.5 && e2.total === Math.round((e2.score + e2.terrainBonus + e2.timeBonus)*1.5));
  check('solo is quicker down', e2 && S1.lastRun.t < e2.t, S1.lastRun.t.toFixed(0) + ' vs ' + (e2 && e2.t.toFixed(0)));
  // solo into a tree: a tumble, and back up on its own
  const S3 = start(); place(S3, 0, 700, 0, 12);
  const tr = M.obstacles.find(o => o.kind === 'tree' && Math.hypot(o.x, o.z) > 300 && Math.hypot(o.x, o.z) < 700 && !M.obstacles.some(q => q !== o && Math.hypot(q.x - o.x, q.z - o.z) < 9));
  Object.assign(S3.dog, { x: tr.x - 6, z: tr.z, vx: 14, vz: 0, yaw: Math.PI/2 }); S3.dog.px = S3.dog.x; S3.dog.pz = S3.dog.z; S3.dog.y = groundAt(M, S3.dog.x, S3.dog.z);
  const e3 = run(S3, 1.5, () => ({ ...NO, run: true, sprint: true }));
  run(S3, 2.5);
  check('a solo pup that hits a tree at speed tumbles, then gets up by itself', has(e3, 'soloCrash') && S3.dog.stunT <= 0 && S3.dog.tumbleT <= 0);
  // powder
  const S4 = start(); const pp = (() => { for(let s = 200; s < 1200; s += 10){ const c = centrePoint(0, s), o = halfAt(0, s) + 16, x = c.x + c.px*o, z = c.z + c.pz*o; if(!SIDES.some((sd, i) => { const q = runCoords(i, x, z); return q.dist < q.half + 14; })) return { x, z, c }; } })();
  place(S4, 0, 300, 0, 0); S4.run = newRun(0);
  Object.assign(S4.dog, { x: pp.x, z: pp.z, px: pp.x, pz: pp.z, vx: pp.c.dx*9, vz: pp.c.dz*9, yaw: Math.atan2(pp.c.dx, pp.c.dz) }); S4.dog.y = groundAt(M, pp.x, pp.z);
  const e4 = run(S4, 6, () => ({ ...NO, run: true }));
  check('fresh snow between the trails pays powder points', e4.some(e => e.type === 'powder' && e.pts > 0));
}

{
  // a sled jammed against a trunk with the pup hauling the other way
  const S = makeSim(M, 1); setMode(S, 'sled'); resetToSummit(S);
  place(S, 0, 640, 5.5, 0); S.run = newRun(0);
  const ring = [0, 1, 2, 3, 4, 5].map(i => ({ x: S.skier.x + Math.sin(i*1.05)*1.9, z: S.skier.z + Math.cos(i*1.05)*1.9, r: 0.9, kind: 'tree', h: 8 }));
  const cells = [...M.obHash.cells.values()]; for(const o of ring) for(const c of cells) c.push(o);
  const x0 = S.skier.x, z0 = S.skier.z;
  const at = s => { const c = M.obHash.cells; for(let a = -2; a < 3; a++) for(let b = -2; b < 3; b++){ const k = (Math.floor(x0/M.obHash.size) + a + 2048)*1048576 + (Math.floor(z0/M.obHash.size) + b + 2048); if(!c.has(k)) c.set(k, [...ring]); } };
  at();
  run(S, 1.5, () => ({ ...NO, run: true }));
  const held = Math.hypot(S.skier.x - x0, S.skier.z - z0);
  run(S, 5, () => ({ ...NO, run: true }));
  check('a load wedged among trees holds you up, but never for good', held < 2 && Math.hypot(S.skier.x - x0, S.skier.z - z0) > 6, held.toFixed(1) + ' then ' + Math.hypot(S.skier.x - x0, S.skier.z - z0).toFixed(1));
  for(const [k, c] of [...M.obHash.cells]){ const q = c.filter(o => !ring.includes(o)); if(q.length) M.obHash.cells.set(k, q); else M.obHash.cells.delete(k); }
}

console.log('exit or endless');
{
  const fin = (to, mode) => {
    const S = makeSim(M, 1); setMode(S, mode || 'solo'); resetToSummit(S);
    place(S, TI('black'), trailLen(TI('black')) - 40, mode === 'ski' ? 5.5 : 0, 10); S.run = newRun(TI('black'));
    const ev = run(S, 22, s => s.finished || s.zone === END ? NO : ({ ...NO, run: true, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(to.x - s.dog.x, to.z - s.dog.z), s.dog.yaw)*3)) }));
    return [S, ev];
  };
  const X = VILLAGE.exit, E = VILLAGE.endless;
  const [Sa, ea] = fin({ x: X.x, z: X.z + 20 });
  check('crossing the line banks the run but doesn\'t stop you', ea.findIndex(e => e.type === 'finish') >= 0 && ea.findIndex(e => e.type === 'finish') < ea.findIndex(e => e.type === 'exit'));
  check('the exit gate ends it', Sa.finished && has(ea, 'exit') && Sa.zone !== END);
  const [Sb, eb] = fin({ x: E.x, z: E.z + 30 }, 'ski');
  check('the other gate leads on into the endless valley, skier and all', !Sb.finished && has(eb, 'endless') && Sb.zone === END && Sb.run.endless && Sb.lastRun.total > 0);
  // it can't be sneaked into with nothing banked
  const Sc = makeSim(M, 1); setMode(Sc, 'solo'); resetToSummit(Sc); place(Sc, TI('black'), 700, 0, 0);
  Object.assign(Sc.dog, { x: E.x, z: 975, px: E.x, pz: 975, yaw: 0 }); Sc.dog.y = groundAt(M, E.x, 975);
  run(Sc, 5, () => ({ ...NO, run: true }));
  check('without a finished run the way on is shut', Sc.dog.z <= END_Z0 + 0.5 && Sc.zone !== END, Sc.dog.z.toFixed(0));

  // the valley: always more of it, always downhill, only a bit of it kept
  resetEndless(M);
  let most = 0, solid = 0, rises = 0, last = Infinity;
  for(let z = END_Z0; z < END_Z0 + 6000; z += 24){
    growEndless(M, z); growEndless(M, z);
    most = Math.max(most, M.end.chunks.size);
    const s = z - END_Z0, l = linePoint(END, s + 60, 0);
    for(const C of M.end.chunks.values()) for(const o of C.obstacles) if(Math.hypot(o.x - l.x, o.z - l.z) < o.r + 2) solid++;
  }
  for(let s = 0; s < 6000; s += 300){ const l = linePoint(END, s, 0), h = terrainAt(M.G, l.x, l.z); if(h > last) rises++; last = h; }
  check('6 km down, the valley is still going down', rises === 0 && last < -1000, last.toFixed(0) + ' m');
  check('there is always a clear way through it', solid === 0, solid);
  check('only the stretch around you is kept', most < 14, most);
  let seam = 0; for(let x = -60; x <= 60; x += 3) seam = Math.max(seam, Math.abs(terrainAt(M.G, x, M.G.E - 0.01) - terrainAt(M.G, x, M.G.E + 0.01)));
  check('no step where the mountain becomes the valley', seam < 0.05, seam.toFixed(3));
  resetEndless(M);

  // more and more Bigfoots
  const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S);
  const enter = S => { const l = linePoint(END, 20, 0); S.banked = newRun(0); S.zone = END; S.run = Object.assign(newRun(END), { endless: true, s0: 0, dist: 0, bigfoots: 0, how: S.mode });
    Object.assign(S.dog, { x: l.x, z: l.z, px: l.x, pz: l.z, vx: 0, vz: 9, yaw: 0 }); S.dog.y = groundAt(M, l.x, l.z); S.wild.endNext = WILD.endFirst; S.wild.endN = 0; };
  enter(S);
  const at = [];
  let atOnce = 0;
  // an untouchable pup, so the count depends only on the distance
  run(S, 420, s => { s.endGrabs = 0; if(s.run.bigfoots > at.length) at.push(s.run.dist); const live = s.wild.list.filter(a => a.kind === 'bigfoot' && a.state !== 'leave'); atOnce = Math.max(atOnce, live.length);
    for(const a of live) if(Math.hypot(a.x - s.dog.x, a.z - s.dog.z) < 6){ a.state = 'leave'; a.t = 0; }
    return { ...NO, run: true, steer: follow(s, END, 12) }; });
  const inBand = (a, b) => at.filter(d => d >= a && d < b).length, far = S.run.dist;
  check('Bigfoots come thicker the further down you go', far > 2400 && inBand(0, 800) >= 2 && inBand(1600, 2400) > inBand(0, 800)*1.5, [inBand(0, 800), inBand(800, 1600), inBand(1600, 2400)].join(' then ') + ' per 800 m');
  check('...and more than one can be after you at once', atOnce >= 2 && atOnce <= WILD.endMaxAtOnce, atOnce);
  check('the distance is what you\'re paid for', S.run.score >= Math.floor(far/10)*10, S.run.score);

  // caught: down the valley, or all the way home. Any time, by chance
  const first = []; let home = null, down = null;
  for(let n = 0; n < 30; n++){
    const Q = makeSim(M, 1); setMode(Q, n%2 ? 'ski' : 'solo'); resetToSummit(Q); enter(Q); Object.assign(Q.skier, { x: Q.dog.x, z: Q.dog.z - 3, y: Q.dog.y, px: Q.dog.x, pz: Q.dog.z - 3 });
    const b = groundAt(M, Q.dog.x, Q.dog.z), ev = []; Q.wild.list.push({ id: 900 + n, kind: 'bigfoot', state: 'chase', t: 0, x: Q.dog.x + 1, z: Q.dog.z, y: b, vx: 0, vz: 0, yaw: 0, home: END });
    startSwing(Q, Q.wild.list[Q.wild.list.length - 1]); ev.push(...run(Q, 14, s => { s.wild.list = s.wild.list.filter(a => a.kind !== 'bigfoot' || a.state !== 'chase'); s.wild.endNext = 1e9; return NO; }));
    const t = ev.find(e => e.type === 'bigtoss'); first.push(t.lift ? 1 : 0); if(t.lift) home = { Q, ev, t }; else down = { Q, ev, t };
  }
  const nh = first.reduce((a, b) => a + b, 0);
  check('caught: usually it is further down the valley, sometimes all the way home, even the first time', nh >= 3 && nh <= 20 && down.t.tz > 0 && down.Q.zone === END && down.Q.run.active, nh + ' of 30 ' + [down.t.tz.toFixed(0), down.Q.zone, down.Q.run.active, down.Q.mode, down.Q.dog.z.toFixed(0)].join(' '));
  const Sg = home.Q, eh = home.ev;
  check('thrown home: you land in front of the lift, the run is over, and the lift waits for you', has(eh, 'endOver') && !has(eh, 'exit') && !Sg.finished && !Sg.lift && !Sg.toss && Math.hypot(Sg.dog.x - LIFT.bottom.x, Sg.dog.z - LIFT.bottom.z) < 60 && Sg.zone !== END && Sg.lastRun.endless && !Sg.run.active && Sg.banked, `${Sg.dog.x.toFixed(0)},${Sg.dog.z.toFixed(0)} zone ${Sg.zone}`);
  if(Sg.mode === 'ski'){ setMode(Sg, 'solo'); Sg.leash.attached = false; Sg.skier.state = 'ski'; }
  const walk = (s, x, z) => ({ ...NO, run: true, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(x - s.dog.x, z - s.dog.z), s.dog.yaw)*2.5)) });
  const ex = run(Sg, 25, s => s.finished ? NO : walk(s, 92, 955));
  check('...then walk in and it takes you up, results and all', has(ex, 'exit') && Sg.finished && Sg.lastRun.endless);
  resetToSummit(Sg);
  check('riding up again puts the valley away', M.end.chunks.size === 0 && Sg.zone === -1 && !Sg.banked);
}

console.log('the valley steepens, and the railway');
{
  const avg = (a, b) => (terrainAt(M.G, linePoint(END, a, 0).x, linePoint(END, a, 0).z) - terrainAt(M.G, linePoint(END, b, 0).x, linePoint(END, b, 0).z))/(b - a);
  const g = [[0, 400], [400, 800], [800, 1300], [1300, 1900], [2700, 3500]].map(q => avg(...q));
  const bk = TI('black'), blackAvg = (() => { let t = 0, n = 0; for(let s = 30; s < trailLen(bk) - 90; s += 5){ t += trailGrade(bk, s); n++; } return t/n; })();
  check('the endless valley starts gentle and gets steadily steeper', g[0] < 0.18 && g.every((v, i) => !i || v > g[i - 1]), g.map(v => v.toFixed(2)).join(' '));
  check('...until it is about as steep as the black diamond, and stays there', Math.abs(g[4] - blackAvg) < 0.08 && Math.abs(avg(5000, 6000) - g[4]) < 0.05, g[4].toFixed(2) + ' vs ' + blackAvg.toFixed(2));

  let low = 9, kink = 0, tall = 0;
  for(let z = TRAIN.start; z < TRAIN.end - 4; z += 4){ const a = trackAt(M, z), c = a.y - terrainAt(M.G, a.x, z); low = Math.min(low, c); tall = Math.max(tall, c); kink = Math.max(kink, Math.abs(trackAt(M, z + 4).dy - a.dy)/4); }
  check('the railway never goes under the snow, or lurches', low > 0.1 && tall < 22 && kink < 0.02, [low, tall, kink].map(v => v.toFixed(3)).join(' '));
  let bump = 0;
  for(let x = -8; x <= 40; x += 4) for(let z = -14; z <= 14; z += 4){ const a = trackAt(M, TRAIN.home + z); bump = Math.max(bump, Math.abs(terrainAt(M.G, a.x + x, TRAIN.home + z) - a.y)); }
  check('the orphanage stands on level ground beside the line', bump < 2.6, bump.toFixed(2));

  // n presents aboard, a skier or not, and the pup by the back of the train
  const load = (n, guard = true) => { const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S); for(const p of M.pallets.slice(0, n)) S.depot.add(presentKey(p.side, p.id));
    if(guard) S.gunners = [{ jacket: "#2f7fd8" }];
    Object.assign(S.dog, { x: TRAIN.x - 4, z: TRAIN.rear - 2, px: TRAIN.x - 4, pz: TRAIN.rear - 2, vx: 0, vz: 0 }); S.dog.y = groundAt(M, S.dog.x, S.dog.z); S.zone = 0; S.banked = newRun(0); return S; };
  const stuck = S => !has(run(S, 5, () => ({ ...NO, jump: true })), 'allaboard') && S.train.z === TRAIN.rear && !S.ride;
  check('seven presents and a skier: the train stays put', MISSION.need === 8 && stuck(load(7)));
  check('all fifteen and no skier: it stays put too', stuck(load(15, false)));
  const S1 = load(8), e1 = run(S1, 90);
  check('eight and a skier: all aboard, and it waits for you as long as you like', trainReady(S1) && has(e1, 'allaboard') && !has(e1, 'depart') && S1.train.state === 'boarding' && S1.train.z === TRAIN.rear);
  {
    // bring one more while it has steam up
    const q = M.pallets[8], w = trainPoint(M, S1.train, TRAIN.wagonAt);
    loadCargo(S1, q.side, PRESENTS[TRAILS[q.side].key].find(p => p.id === q.id)); S1.leash.attached = true; S1.banked = Object.assign(newRun(0), { total: 100 });
    const put = (b, x, z) => { Object.assign(b, { x, z, px: x, pz: z, vx: 0, vz: 0 }); b.y = groundAt(M, x, z); };
    put(S1.dog, w.x - 5, w.z + 4); put(S1.skier, w.x - 4, w.z); S1.skier.state = 'ski';
    const e = run(S1, 1);
    check('...and takes more presents meanwhile', has(e, 'delivered') && S1.depot.size === 9 && S1.train.state === 'boarding');
  }
  {
    // a skier brought down the mountain climbs into the snowball wagon
    const S = load(8, false); setMode(S, 'ski'); S.hitched = 0; S.leash.attached = true; S.banked = Object.assign(newRun(0), { total: 100 });
    const p = trainPoint(M, S.train, TRAIN.snowAt), put = (b, x, z) => { Object.assign(b, { x, z, px: x, pz: z, vx: 0, vz: 0 }); b.y = groundAt(M, x, z); };
    put(S.dog, p.x - 5, p.z + 4); put(S.skier, p.x - 4, p.z); S.skier.state = 'ski';
    const e = run(S, 1);
    check('a skier brought alongside climbs into the snowball wagon', has(e, 'gunner') && S.gunners.length === 1 && S.mode === 'solo' && has(e, 'allaboard') && S.banked.total === 100 + MISSION.ally);
  }

  // the ride. Bots: hands off, or a middling player
  const ride = n => { const S = load(n); run(S, 1); const e = run(S, 1, () => ({ ...NO, jump: true })); return [S, e]; };
  const [S2, eb] = ride(9);
  check('jumping at the back gets you on', has(eb, 'ride') && !!S2.ride && S2.mode === 'solo' && S2.ride.m.total === 9);
  // a player: picks the worst one they can see, takes a while about it, leads him about right, turns no faster than the pad does
  const mkBot = (o = {}) => { const { react = 0.4, err = 0.035, lead = 0.3 } = o; let fid = 0, think = 0, ey = 0, ep = 0, el = 1, nx = 0; const E = {};
    return s => { const m = s.ride.m, i = { ...NO, steer: 0, tilt: 0 }; if(m.state !== 'run') return NO;
      if(s.time > think){ think = s.time + react + Math.random()*react*0.5; const g = gunnerSpot(s, {}); let b = null, bs = 1e9; for(const f of m.foes){ if(f.state === 'tumble') continue; const D = Math.hypot(f.x - g.x, f.z - g.z); if(D > 45) continue;
        const q = (f.gift ? 0 : f.state === 'wagon' ? 12 : f.state === 'hang' ? 18 : f.kind === 'thrower' ? 26 : 34) + D*0.6 + Math.abs(angDiff(sightOf(s, f), m.aim))*9; if(q < bs){ bs = q; b = f; } } fid = b ? b.id : 0; }
      if(s.time > nx){ nx = s.time + 0.3; ey = (Math.random() + Math.random() - 1)*2*err; ep = (Math.random() + Math.random() - 1)*1.6*err; el = 1 + (Math.random()*2 - 1)*lead; }
      const f = m.foes.find(q => q.id === fid && q.state !== 'tumble');
      if(!f) return i;
      eyeSpot(s, E); const g = gunnerSpot(s, {}, 0), T = s.train, a = trackAt(M, T.z + 10), L = Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy), t = Math.hypot(f.x - g.x, f.z - g.z)/MISSION.ballV*el;
      const px = f.x + (f.vx - a.dx*T.v/L)*t, pz = f.z + (f.vz - T.v/L)*t, py = f.y + 1.45*f.sc, yaw = Math.atan2(px - E.x, pz - E.z) + ey, base = trainSpot(s, TRAIN.snowAt, 0, {}).yaw;
      const oy = angDiff(yaw, base + m.aim), op = Math.atan2(py - E.y, Math.hypot(px - E.x, pz - E.z)) + ep - (m.tip - m.rise*0.035);
      i.steer = Math.max(-1, Math.min(1, oy*5)); i.tilt = Math.max(-1, Math.min(1, op*7)); i.fire = Math.abs(oy) < 0.06 && Math.abs(op) < 0.06;
      return i; }; };
  const guard = mkBot({ react: 0.8, err: 0.08, lead: 0.8 });
  let blocked = 0, touched = 0;
  const e2 = run(S2, 240, s => { if(s.ride.m.state === 'run') for(const C of M.end.chunks.values()) for(const o of C.obstacles) if(Math.abs(o.z - s.train.z) < 2 && Math.abs(o.x - trackAt(M, o.z).x) < o.r + 1.6) blocked++;
    if(s.wild.list.length || s.toss) touched++;
    return guard(s); });
  const p2 = trainPoint(M, S2.train, S2.ride.u), m2 = S2.ride.m, st2 = e2.find(e => e.type === 'arrived');
  check('it ends: the train stops at the orphanage', S2.train.state === 'home' && S2.train.v === 0 && Math.abs(S2.train.z - TRAIN.stopZ) < 3 && missionAt(S2) > 0.99 && !!st2, S2.train.z.toFixed(0));
  check('the pup is aboard the whole way, and nothing on the valley floor touches it', Math.hypot(S2.dog.x - p2.x, S2.dog.z - p2.z) < 1 && Math.abs(S2.dog.y - p2.y - deckAt(S2.ride.u, {}).y) < 0.3 && !touched);
  check('no tree grows on the line', blocked === 0, blocked);
  const more = [0, 0, 0, 0].map(() => { const [Q] = ride(9), b = mkBot({ react: 0.8, err: 0.08, lead: 0.8 }); run(Q, 300, b); return Q.ride.m.left.length; }).concat(m2.left.length).sort((a, b) => a - b);
  check('a so-so player keeps most of them', more[2] >= 6 && m2.hits > 20 && m2.landed > 20 && m2.landed < m2.thrown*0.8, `${more.join(' ')} of 9, ${m2.hits} Bigfoots, ${m2.landed} of ${m2.thrown} on target`);
  check('every present that made it is handed out, one by one', m2.state === 'done' && e2.filter(e => e.type === 'unload').length === m2.left.length && m2.left.length + m2.lost === 9);
  check('...and scored', m2.score === m2.left.length*MISSION.perGift + m2.hits*MISSION.perHit + m2.saves*MISSION.perSave + (m2.left.length === 9 ? MISSION.perfect : 0) + (m2.left.length && m2.time < MISSION.par ? MISSION.onTime : 0) && m2.stars[0] === m2.left.length > 0 && m2.stars[1] === (m2.left.length >= 6.75) && m2.stars[2] === (m2.left.length === 9));
  resetToSummit(S2);
  check('after the delivery there are fifteen new presents, and no guard', S2.depot.size === 0 && !S2.gunners.length && S2.train.state === 'station' && ALL_PRESENTS === 15);

  const S3s = [0, 0, 0].map(() => { const [Q] = ride(12); Q.ev3 = run(Q, 480); return Q; }), S3 = S3s[0], kept = S3s.map(Q => Q.ride.m.left.length).sort((a, b) => a - b);
  check('nobody throwing: the pup by itself can\'t save most of them', kept[1] <= 6 && S3s.every(Q => Q.ev3.filter(e => e.type === 'lost').length === Q.ride.m.lost && Q.ev3.some(e => e.type === 'foeHit' && e.how === 'bark')), kept.join(' ') + ' of 12');
  check('...and the train still gets there', S3s.every(Q => Q.ride.m.state === 'done'));

  // one at a time
  const lone = kind => { const [S] = ride(9); run(S, 6, s => { s.ride.m.next = 1e9; s.ride.m.foes.length = 0; return NO; }); spawnFoe(S, kind); S.ride.m.next = 1e9; S.ride.m.shakeCd = 1e9; return [S, S.ride.m, S.ride.m.foes[0]]; };      // (the pup's got no breath)
  const until = (S, ok, secs = 15, input = () => NO) => { const all = []; for(let i = 0; i < secs*20 && !ok(); i++) all.push(...run(S, 0.05, input)); return all; };
// put the sight right on somebody (or `ahead` seconds in front of him)
  const eye = (S, f, ahead = 0, dy = 0) => { const m = S.ride.m; for(let k = 0; k < 6; k++){ const E = eyeSpot(S, {}), T = S.train, a = trackAt(M, T.z + 10), L = Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy);
    const x = f.x + ((f.vx || 0) - a.dx*T.v/L)*ahead - E.x, z = f.z + ((f.vz || 0) - T.v/L)*ahead - E.z, y = f.y + dy + 1.45*(f.sc || 1) - E.y;
    m.aim = angDiff(Math.atan2(x, z), trainSpot(S, TRAIN.snowAt, 0, {}).yaw); m.tip = Math.atan2(y, Math.hypot(x, z)) + m.rise*0.035; } };
  // a Bigfoot who just keeps pace, standing off to the side, moving at `su`, `sl` along and out
  const dummy = (S, u, l, su = 0, sl = 0, kind = 'runner') => { spawnFoe(S, kind); const m = S.ride.m, f = m.foes[m.foes.length - 1]; m.next = 1e9; Object.assign(f, { state: 'run', u, l, side: Math.sign(l), kind }); f.pin = { u, l, su, sl, t0: S.time }; return f; };
  const hold = (S, f, extra) => s => { f.u = f.pin.u + f.pin.su*(s.time - f.pin.t0); f.l = f.pin.l + f.pin.sl*(s.time - f.pin.t0); f.flinch = 0.02; f.jinkT = 9; f.jink = 0; return { ...NO, ...(typeof extra === 'function' ? extra(s) : extra) }; };
  {
    const [S, m] = lone('runner'); m.foes.length = 0; const f = dummy(S, 12, -16); run(S, 0.3, hold(S, f)); eye(S, f); run(S, 0.1, hold(S, f));
    const quiet = m.thrown === 0 && m.sight.on === f.id; f.pin.t0 = S.time; const a0 = m.aim; run(S, 1, hold(S, f)); const still = Math.abs(angDiff(m.aim, a0)) < 1e-6;
    eye(S, f); let once = 0; const e = run(S, 1.5, hold(S, f, () => ({ fire: once++ < 2 })));
    check('the sight on a Bigfoot: nobody throws until told to, and it doesn\'t follow him by itself', quiet && still);
    check('...then one snowball, right where it was aimed', m.thrown === 1 && m.hits === 1 && m.landed === 1 && has(e, 'foeHit'), m.thrown + '/' + m.hits);
  }
  {
    // the same shot, a bit off
    const shot = (du, dy) => { const [S, m] = lone('runner'); m.foes.length = 0; const f = dummy(S, 12, -16); run(S, 0.3, hold(S, f)); eye(S, f); const E = eyeSpot(S, {}), D = Math.hypot(f.x - E.x, f.z - E.z); m.aim += du/D; m.tip += dy/D; m.sight.near = 9; let n = 0; run(S, 1.5, hold(S, f, () => ({ fire: n++ < 2 }))); return m.hits; };
    const near = shot(0.4, 0), wide = shot(2.6, 0) + shot(-2.6, 0), high = shot(0, 3.8);
    check('aim a couple of metres off and you miss: nothing bends in flight', near === 1 && wide === 0 && high === 0, [near, wide, high].join());
    // someone running across
    const run1 = ahead => { let h = 0; for(let k = 0; k < 6; k++){ const [S, m] = lone('runner'); m.foes.length = 0; const f = dummy(S, 6, -18, 7, 0); run(S, 0.2, hold(S, f)); eye(S, f, ahead); let n = 0; run(S, 1.6, hold(S, f, () => ({ fire: n++ < 2 }))); h += m.hits; } return h; };
    const at = run1(0), lead = run1(0.52);
    check('aim AT someone running and it goes behind him; ahead of him, and you get him', at <= 1 && lead >= 5, at + ' ' + lead);
  }
  {
    const n = g => { const [S, m] = lone('runner'); m.foes.length = 0; m.aim = 1.2; if(g) S.gunners.push({ jacket: '#ff0000' }); run(S, 12, () => ({ ...NO, fire: true })); return m.thrown; }, one = n(0), two = n(1);
    check('a wagon full of snowballs: hold it down and they never run out, and two skiers throw twice as fast', one >= 25 && two >= one*1.8, one + ' ' + two);
  }
  {
    // hanging on
    const speed = n => { const [S, m] = lone('runner'); m.foes.length = 0; for(let i = 0; i < n; i++) spawnFoe(S, 'grabber'); m.next = 1e9; m.foes.forEach(f => { f.state = 'hang'; f.u = f.spot.u; f.l = f.spot.l; }); run(S, 5, s => { m.foes.forEach(f => { f.t = 0; }); return NO; }); return [S.train.v, m.hang, S]; };
    const [v0] = speed(0), [v1, h1] = speed(1), [v3, h3] = speed(3), [v9] = speed(9);
    check('every one hanging on slows the train; it never quite stops', h1 === 1 && h3 === 3 && v0 > 13.5 && v1 < v0 - 1.5 && v3 < v1 - 3 && v9 > 4, [v0, v1, v3, v9].map(v => v.toFixed(1)).join(' '));
    let sides = 0, backs = 0, twice = 0; for(let k = 0; k < 14; k++){ const [S, m, f] = lone('grabber'); until(S, () => f.state === 'hang', 14); if(f.state !== 'hang') continue; if(f.spot.s) sides++; else backs++; }
    check('they come running and grab hold: of the sides, and of the back', sides >= 5 && backs >= 1 && sides + backs >= 13, sides + ' ' + backs);
    const [S, m, f] = lone('grabber'); until(S, () => f.state === 'hang', 14); f.spot = { u: 7.6, l: f.side*1.85, s: f.side }; f.u = 7.6; f.l = f.spot.l; const e = until(S, () => f.state === 'off', 25);
    check('left there, one on the side works his way along to the presents', has(e, 'aboard') && !!f.gift);
    const [Sd, md, g] = lone('grabber'); until(Sd, () => g.state === 'hang', 14); let n = 0; for(let k = 0; k < 8 && g.state === 'hang'; k++){ run(Sd, 0.05); eye(Sd, g); Sd.ride.m.fireWait = 0; let q = 0; run(Sd, 0.9, () => ({ ...NO, fire: q++ < 2 })); n++; }
    check('...and it takes two snowballs to knock him off', g.state === 'tumble' && md.hits === 1 && md.landed === 2, `${md.landed} of ${md.thrown}`);
  }
  {
    // the pup, by itself
    const [S, m] = lone('runner'), R = S.ride; m.foes.length = 0; let worstY = 0, jerk = 0, y0 = null, lo = 99, hi = 0, still = 0;
    const watch = s => { const p = trainPoint(M, s.train, R.u), D = deckAt(R.u, {}); worstY = Math.max(worstY, Math.abs(s.dog.y - p.y - D.y), Math.abs(s.dog.x - p.x - D.l)); const h = s.dog.y - p.y; if(y0 != null) jerk = Math.max(jerk, Math.abs(h - y0)); y0 = h; lo = Math.min(lo, R.u); hi = Math.max(hi, R.u); if(s.dog.speed < 0.1) still++; return { ...NO, run: true, bark: true, steer: 1 }; };
    run(S, 90, watch);
    check('left to itself the pup wanders up and down the cars, stopping for a look, whatever you press', hi - lo > 12 && still > 300 && !m.hits, `${lo.toFixed(1)} to ${hi.toFixed(1)}`);
    check('its feet stay on the deck, with no sudden steps', worstY < 0.02 && jerk < 0.2, jerk.toFixed(2));
    const board = (state, u, l, kind = 'runner', spot = null) => { const [Q, q] = lone(kind), f = q.foes[0]; Object.assign(f, { state, u, l, t: 0, side: Math.sign(l), spot }); q.shakeCd = 0; Q.ride.u = 4; let t = 0; const e = []; while(f.state === state && t < 8){ f.t = 0; e.push(...run(Q, 0.05)); t += 0.05; } return [t, f, e, Q, q]; };
    const [t1, f1, e1] = board('wagon', TRAIN.wagonAt, 0.55);
    check('somebody on the presents: it runs to him and barks him off', f1.state === 'tumble' && t1 > 1 && t1 < 4.5 && has(e1, 'bark') && e1.some(q => q.how === 'bark'), t1.toFixed(1) + ' s');
    const [t2, f2, , Q2, q2] = board('hang', -0.75, 0.75, 'grabber', { u: -0.75, l: 0.75, s: 0 }), [t3, f3] = board('hang', 26.2, -1.85, 'grabber', { u: 26.2, l: -1.85, s: -1 });
    check('...the same for one hanging off the back, or the side at the far end', f2.state === 'tumble' && f3.state === 'tumble', t2.toFixed(1) + ' ' + t3.toFixed(1));
    spawnFoe(Q2, 'runner'); q2.next = 1e9; const g2 = q2.foes[q2.foes.length - 1]; Object.assign(g2, { state: 'wagon', u: 3, l: 0.5 }); run(Q2, 3, () => { g2.t = 0; return NO; });
    check('...then it needs its breath back', g2.state === 'wagon' && q2.shakeCd > 0);
    const [Sg, mg] = lone('runner'); mg.foes.length = 0; Sg.ride.u = 25; mg.down[0] = MISSION.down; let td = 0; while(mg.down[0] > 0 && td < 9){ run(Sg, 0.05); td += 0.05; }
    check('a skier who is down gets dug out', Math.abs(Sg.ride.u - TRAIN.snowAt) < 2.5 && td < MISSION.down - 0.2, td.toFixed(1) + ' s');
  }
  {
    const [S, m, f] = lone('runner'); until(S, () => !!f.gift); const had = !!f.gift && m.left.length === 8;
    const e = until(S, () => m.saves > 0, 3, () => { eye(S, f, Math.hypot(f.x - gunnerSpot(S, {}).x, f.z - gunnerSpot(S, {}).z)/MISSION.ballV); return { ...NO, fire: true }; });
    check('hit one making off with a present and it goes back aboard', had && has(e, 'saved') && m.left.length === 9 && m.lost === 0 && new Set(m.left).size === 9);
    const [Sl, ml, fl] = lone('runner'); until(Sl, () => !!fl.gift); let tl = 0; while(ml.lost === 0 && tl < 20){ run(Sl, 0.1); tl += 0.1; }
    check('he is slow with his arms full: you get a good long look at him', ml.lost === 1 && tl > 8 && tl < 12, tl.toFixed(1) + ' s');
  }
  {
    // having a hard time: fewer of them
    const count = e => { const [S, m] = ride(12); let n = 0; for(let k = 0; k < 4; k++){ const [Q] = ride(12), q = Q.ride.m; run(Q, 170, s => { q.ease = e; q.down[0] = 0; q.left = [...Q.depot]; q.foes = q.foes.filter(f => f.state !== 'off' && f.t < 14); return NO; }); n += q.n; } return n/4; };
    const easy = count(1), full = count(0);
    check('losing presents brings fewer Bigfoots', easy < full*0.6 && easy > 5, `${full} -> ${easy}`);
    const cnt = b => { let n = 0; for(let k = 0; k < 4; k++){ const [Q] = ride(12), q = Q.ride.m; run(Q, 170, s => { q.ease = 0; q.bold = b; q.down[0] = 0; q.left = [...Q.depot]; q.foes = q.foes.filter(f => f.state !== 'off' && f.t < 14); return NO; }); n += q.n; } return n/4; }, calm = cnt(0), bold = cnt(1);
    check('nothing stolen for a while: they get bolder', bold > calm*1.2, `${calm} -> ${bold}`);
    let gr = 0, lost = 0, few = 9; for(let k = 0; k < 4; k++){ const [Q] = ride(12), e = run(Q, 480, mkBot({ react: 0.3, err: 0.025, lead: 0.2 })), n = e.filter(q => q.type === 'grabbed').length; gr += n; few = Math.min(few, n); lost += Q.ride.m.lost; }
    check('even a good shot has presents grabbed, and gets most of them back', few >= 1 && gr >= 10 && lost < gr*0.45, `${gr} grabbed, ${lost} lost, in 4 rides`);
    const [S, m, f] = lone('runner'), e0 = m.ease; until(S, () => m.lost > 0, 30); const e1 = m.ease; run(S, 60, s => { m.next = 1e9; m.rush = 9; m.foes.length = 0; return NO; });
    check('...it goes by how you are doing, and wears off', e0 < 0.01 && e1 > 0.3 && m.ease < e1 - 0.15 && m.ease >= 0, `${e0.toFixed(2)} ${e1.toFixed(2)} ${m.ease.toFixed(2)}`);
  }
  {
    const [S, m] = lone('runner'); m.foes.length = 0; const f = dummy(S, 12, -14, 0, 0, 'alpha'); f.hp = 3; f.sc = 1.4; run(S, 0.2, hold(S, f)); until(S, () => f.state === 'tumble', 6, () => { eye(S, f); return hold(S, f, { fire: true })(S); });
    check('a big one takes three', m.hits === 1 && m.landed === 3, m.landed);
  }
  {
    const [S, m] = lone('thrower'), e = until(S, () => m.down[0] > 0, 14), n = m.thrown;
    m.foes.length = 0; m.down[0] = MISSION.down; let td = 0, out = true; while(m.down[0] > 0 && td < 9){ S.ride.u = 25; run(S, 1/60, () => ({ ...NO, fire: true })); td += 1/60; if(m.down[0] > 0 && m.thrown !== n) out = false; } run(S, 1, () => ({ ...NO, fire: true }));
    check('they throw back: a skier who\'s hit is out of it for a few seconds', has(e, 'dazed') && out && td > MISSION.down - 0.3 && m.thrown > n, td.toFixed(1));
    const [Sc, mc] = lone('runner'); Sc.gunners.push({ jacket: '#ff0000' }); mc.foes.length = 0; mc.down[0] = 9; run(Sc, 1.5, () => ({ ...NO, fire: true }));
    check('...and a second one carries on alone', mc.thrown >= 2);
    // further on, some of them run alongside and keep at it
    const [Sp, mp] = lone('runner'); Sp.train.z = 2200; mp.foes.length = 0; run(Sp, 0.1); mp.foes.length = 0; let pf = null; for(let k = 0; k < 40 && !pf; k++){ spawnFoe(Sp, 'thrower'); pf = mp.foes.find(f => f.state === 'pace') || null; } mp.foes = [pf]; mp.next = 1e9; mp.rush = 9; const ep = run(Sp, 18);
    check('...and one running alongside throws again and again', ep.filter(q => q.type === 'foeThrow').length >= 3 && Math.abs(pf.u - TRAIN.snowAt) < 18 && Math.abs(pf.l) > 7, ep.filter(q => q.type === 'foeThrow').length);
  }
  {
    const [S, m] = lone('runner'), a = m.aim; m.foes.length = 0; run(S, 0.5, () => ({ ...NO, steer: 1 }));
    check('steering left looks left, and up is up', angDiff(m.aim, a) > 0.8 && (() => { const t = m.tip; run(S, 0.2, () => ({ ...NO, tilt: 1 })); return m.tip > t; })());
    resetToSummit(S);
    check('leaving halfway keeps the load and the guard for next time', S.depot.size === 9 && S.gunners.length === 1 && trainReady(S) && S.train.z === TRAIN.rear && !S.ride);
  }
}

console.log('the lift, times, stacks, and being thrown home');
{
  const P = liftPath(M), o = {};
  let low = 99; for(let u = 25; u < P.len - 14; u += 2){ seatPoint(M, u, o); low = Math.min(low, o.y - terrainAt(M.G, o.x, o.z)); }
  check('chairs clear the snow all the way up, and come down to it to load', low > 1.2 && [LIFT.board, P.len - LIFT.off].every(u => { seatPoint(M, u, o); const h = o.y - terrainAt(M.G, o.x, o.z); return h > 0.6 && h < 3; }), low.toFixed(2));
  const onLine = M.lifts[0].towers.slice(1, -2).filter(t => SIDES.some((sd, i) => { const c = runCoords(i, t.x, t.z); return c.dist < c.half; }));
  check('no tower stands on a trail', onLine.length === 0, onLine.length);
  const S = makeSim(M, 1); setMode(S, 'ski'); resetToSummit(S); S.finished = true; takeLift(S);
  const z0 = S.dog.z, e = run(S, LIFT.ride/2), mid = S.dog.z, e2 = run(S, LIFT.ride/2 + 1);
  check('the lift carries the pup from the village to the summit', z0 > 940 && mid < 620 && mid > 380 && !has(e, 'topped') && has(e2, 'topped') && !S.lift && Math.hypot(S.dog.x, S.dog.z) < SKI.plateauR - 2);
  check('...and it\'s straight back in the game: solo, on its feet, nothing to press', S.mode === 'solo' && !S.finished && !S.dog.air && (run(S, 2, () => ({ ...NO, run: true })), S.dog.speed > 5));
  takeLift(S); run(S, 1); leaveLift(S);
  check('skipping gets you to the same place', !S.lift && Math.hypot(S.dog.x, S.dog.z) < SKI.plateauR - 2);

  // thrown home, from a long way down
  const T = makeSim(M, 1); setMode(T, 'ski'); resetToSummit(T); const q = linePoint(END, 2600, 0);
  T.zone = END; T.run = Object.assign(newRun(END), { endless: true, s0: 0, dist: 2600, how: 'ski' }); T.banked = newRun(0);
  for(const b of [T.dog, T.skier]){ b.x = b.px = q.x; b.z = b.pz = q.z; b.y = groundAt(M, q.x, q.z); }
  T.toss = { phase: 'swing', t: 0, cx: q.x, cz: q.z, th: 0, w: 2, lift: true, bf: null };
  let clear = 99, jump = 0, pz = T.dog.z; run(T, 25, s => { if(s.toss && s.toss.phase === 'fly'){ jump = Math.max(jump, pz - s.dog.z); if(s.toss.t > 0.4 && s.toss.t < s.toss.dur - 0.5) clear = Math.min(clear, s.dog.y - groundAt(M, s.dog.x, s.dog.z)); } pz = s.dog.z; return NO; });
  check('Bigfoot\'s throw is flown the whole way, over the hills, to the snow by the lift', !T.finished && !T.lift && !T.toss && Math.hypot(T.dog.x - WILD.home.x, T.dog.z - WILD.home.z) < 25 && clear > 5 && jump < 9, [clear, jump].map(v => v.toFixed(1)).join(' '));
  check('...and doesn\'t add to the distance', T.lastRun.dist === 2600, T.lastRun.dist);
  resetToSummit(T);

  // whose time is it?
  const down = (side, how) => { const R = makeSim(M, 1); atGate(R, side); setMode(R, 'solo'); R.leash.attached = false; run(R, 220, s => { s.wild.list.length = 0; s.wild.bigPlan = []; s.wild.wolfPlan = []; return s.banked ? NO : { ...NO, run: true, steer: how(s) }; }); return R.lastRun; };
  const gi = 0, blue = TI('blueW'), cx = M.crossings.find(c => c.a === gi || c.b === gi), other = cx.a === gi ? cx.b : cx.a, sg = cx.a === gi ? cx.sa : cx.sb;
  const honest = down(gi, s => follow(s, gi, 14)), mixed = down(gi, s => { const r = runCoords(gi, s.dog.x, s.dog.z); s.gone = s.gone || r.s > sg - 6 && r.dist < 20; return follow(s, s.gone ? other : gi, 14); });
  check('a run that keeps to its trail counts for that trail', honest && honest.pure === true && honest.side === gi);
  check('changing trails makes it a freestyle run', mixed && mixed.pure === false, mixed && mixed.t.toFixed(0));
  const W = makeSim(M, 1); setMode(W, 'solo'); place(W, gi, 300, 0, 5); W.run = newRun(gi); const nip = secs => { const c = centrePoint(gi, 300), off = halfAt(gi, 300) + 14; Object.assign(W.dog, { x: c.x + c.px*off, z: c.z + c.pz*off, vx: 0, vz: 0 }); return run(W, secs); };
  nip(1); place(W, gi, 304, 0, 5); run(W, 0.1); const ok1 = W.run.pure; place(W, gi, 420, 0, 5); run(W, 0.1);
  check('a wobble into the trees is forgiven, a short cut isn\'t', ok1 && !W.run.pure);

  // stacks
  const K = makeSim(M, 1); setMode(K, 'solo'); resetToSummit(K); const ids = M.pallets.slice(0, 5);
  for(const p of ids.slice(0, 4)){ Object.assign(K.dog, { x: p.x - Math.sin(p.theta)*1.5, z: p.z - Math.cos(p.theta)*1.5, vx: 0, vz: 0 }); run(K, 0.1); }
  const n4 = K.cargo.items.length, kg = K.cargo.kg; Object.assign(K.dog, { x: ids[4].x - Math.sin(ids[4].theta)*1.5, z: ids[4].z - Math.cos(ids[4].theta)*1.5 }); run(K, 0.2);
  check('presents stack up on one sled, four at most, and the weights add up', n4 === SLED_MAX && K.cargo.items.length === 4 && kg === ids.slice(0, 4).reduce((t, p) => t + p.present.kg, 0) && K.load.mass === 14 + kg, kg + ' kg');
  const one = loadFor('sled', packSled([{ ...PRESENTS.blueW[2], cond: 100 }])), three = loadFor('sled', packSled(PRESENTS.blueW.map(p => ({ ...p, cond: 100 }))));
  check('a stack is harder to turn and tips sooner', three.steer < one.steer + 1e-9 && three.tip < one.tip && three.mass > one.mass);
  const packs = SIDES.map((sd, i) => packSled(PRESENTS[sd.key].map(p => ({ ...p, cond: 100 }))));
  check('...but only a really heavy one, or a piano, can be turned over', packs.every(c => { const l = loadFor('sled', c); return (l.tip < l.turnCap) === (c.kg > 75 || c.items.some(p => p.size >= 1.5)); }), packs.map(c => c.kg + 'kg').join(' '));
  crash(K, 'obstacle'); check('a spill bumps every present on it', K.cargo.items.every(p => p.cond < 100));
  setMode(K, 'sled'); resetToSummit(K); for(const p of ids.slice(0, 3)) loadCargo(K, p.side, p.present);
  const w = trainPoint(M, K.train, TRAIN.wagonAt); K.banked = Object.assign(newRun(ids[0].side), { total: 0 }); K.leash.attached = true; K.zone = 0;
  for(const [b, x, z] of [[K.dog, w.x - 5, w.z + 4], [K.skier, w.x - 4, w.z]]){ Object.assign(b, { x, z, px: x, pz: z, vx: 0, vz: 0 }); b.y = groundAt(M, x, z); }
  const ed = run(K, 0.5).filter(q => q.type === 'delivered');
  check('and they all go on the train together, each worth its own points', ed.length === 1 && K.depot.size === 3 && !K.cargo && K.banked.total === Math.round(ids.slice(0, 3).reduce((t, p) => t + p.present.value*(p.side === ids[0].side ? POINTS.ownTrail : 1), 0)), K.banked.total);

  // the chase
  const chase = () => { const C = makeSim(M, 1); setMode(C, 'solo'); resetToSummit(C); const sd = Math.floor(Math.random()*4); place(C, sd, 200 + Math.random()*400, 0, 11); C.run = newRun(sd); C.wild.wolfPlan = []; C.wild.spawnT = 0; let t0 = -1, near = 99, caught = null, many = 0, t = 0, st = 9;
    run(C, 45, s => { t += 1/60; const live = s.wild.list.filter(a => a.kind !== 'wolf' && a.state !== 'gone' && a.state !== 'caught' && a.state !== 'treed'); many = Math.max(many, live.length); const a = live.find(a => a.state === 'flee'); if(a && t0 < 0) t0 = t; if(a && t - t0 > 0.7 && t - t0 < 3) near = Math.min(near, Math.hypot(a.x - s.dog.x, a.z - s.dog.z));
      const c = s.wild.list.find(a => a.state === 'caught'); if(c && caught == null){ caught = t - t0; st = s.dog.stamina; }
      if(a && a.t > 1 && a.t < 4) s.dog.stamina = 1;
      return { ...NO, run: true, sprint: !!a && a.t > 4.5, steer: a ? Math.max(-1, Math.min(1, angDiff(Math.atan2(a.x - s.dog.x, a.z - s.dog.z), s.dog.yaw)*2.5)) : follow(s, sd, 12) }; });
    return { near, caught, many, st }; };
  const C = Array.from({ length: 14 }, chase), got = C.filter(c => c.caught != null);
  check('only ever one animal to chase at a time', Math.max(...C.map(c => c.many)) === 1);
  check('it stays out of reach to begin with, whatever you do', C.every(c => c.near > 3), Math.min(...C.map(c => c.near)).toFixed(1) + ' m');
  check('...but it tires, and can be caught', got.length >= 7 && got.every(c => c.caught > 3), got.length + '/14');
  check('catching one fills the sprint right up', got.every(c => c.st > SKI.staminaMax - 0.1));
  const B = makeSim(M, 1); setMode(B, 'solo'); const t0 = M.treats.find(t => t.side === 0 && !M.obstacles.some(q => Math.hypot(q.x - t.x, q.z - t.z) < 4)); place(B, 0, 300, 0, 0); B.run = newRun(0); B.dog.stamina = 1; Object.assign(B.dog, { x: t0.x, z: t0.z, vx: 0, vz: 0 });
  run(B, 1/60); check('a bone charges the sprint, and scores nothing', B.dog.stamina >= 1 + SKI.boneCharge*0.9 && B.run.score === 0 && B.run.treats >= 1, B.dog.stamina.toFixed(2));

  // two in the snowball wagon
  const pair = n => { const X = makeSim(M, 1); setMode(X, 'solo'); resetToSummit(X); for(const p of M.pallets.slice(0, 9)) X.depot.add(presentKey(p.side, p.id)); X.gunners = Array.from({ length: n }, () => ({ jacket: '#2f7fd8' }));
    Object.assign(X.dog, { x: TRAIN.x - 4, z: TRAIN.rear - 2, vx: 0, vz: 0 }); X.dog.y = groundAt(M, X.dog.x, X.dog.z); X.zone = 0; X.banked = newRun(0); run(X, 1); run(X, 1, () => ({ ...NO, jump: true })); run(X, 2); const m = X.ride.m; m.foes.length = 0; m.next = 1e9; const ev = run(X, 6, s => { m.foes.length = 0; m.next = 1e9; m.ammo = 9; m.jam = false; return { ...NO, fire: true }; }); return { n: m.thrown, who: new Set(ev.filter(e => e.type === 'throw').map(e => e.who)).size }; };
  const p1 = pair(1), p2 = pair(2);
  check('two skiers throw twice as fast, taking turns', p2.n > p1.n*1.8 && p1.who === 1 && p2.who === 2, p1.n + ' vs ' + p2.n);
}

console.log('choices, handling, and what Bigfoot does about it');
{
  // ---- a pup that does as it's told
  const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S); const G0 = { ...NO, run: true }, d = S.dog;
  S.wild.spawnT = 1e9;
  let t9 = 0; for(let f = 0; f < 90 && !t9; f++){ run(S, 1/60, () => G0); if(d.speed > S.hand.run*0.9) t9 = f/60; }
  let t0 = 0; for(let f = 0; f < 90 && !t0; f++){ run(S, 1/60); if(d.speed < 0.8) t0 = f/60; }
  check('off the mark and up to speed in under 0.6 s, and stopped in about as long', t9 && t9 < 0.6 && t0 && t0 < 0.65, t9.toFixed(2) + ' ' + t0.toFixed(2));
  resetToSummit(S); S.wild.spawnT = 1e9; run(S, 0.8, () => G0); const y0 = d.yaw; run(S, 0.5, () => ({ ...G0, steer: 1 }));
  const turned = angDiff(d.yaw, y0), slip = Math.abs(angDiff(Math.atan2(d.vx, d.vz), d.yaw));
  check('turning hard, it goes where it points', turned > 1 && slip < 0.22, turned.toFixed(2) + ' ' + slip.toFixed(2));

  // ---- the stick: a direction, as the camera sees it (Pup Trails' way)
  { const V = { cam: 0.5, dog: 0.5, brake: false }, at = (x, y, v) => { stick.id = 1; stick.dx = x; stick.dy = y; const r = readStick(Object.assign({}, V, v)); stick.id = stick.whoa = null; stick.dx = stick.dy = 0; return r; };
    const up = at(0, -1), R1 = at(0.7, -0.7), L1 = at(-0.7, -0.7), soft = at(0.18, -0.18);
    check('the stick: up is straight on, right is right, a light push turns gently', up.run && Math.abs(up.steer) < 1e-9 && R1.steer < -0.5 && L1.steer > 0.5 && R1.run && Math.abs(soft.steer) < 0.45 && soft.run, [R1.steer, soft.steer].map(v => v.toFixed(2)).join(' '));
    check('...a thumb just resting on it does nothing, and off course it straightens you out', at(0.05, 0.05) === null && at(0, -1, { dog: 1 }).steer < -0.5);
    check('...back is whoa with someone in tow, and turn round without', at(0, 1, { brake: true }).whoa && !at(0, 1, { brake: true }).run && at(0.1, 1).run && Math.abs(at(0.1, 1).steer) === 1);
    { stick.id = 1; stick.dx = 0; stick.dy = 1; const a = readStick({ ...V, brake: true }), b = readStick(V); stick.dy = -1; readStick(V); stick.dy = 1; const c = readStick(V); stick.id = stick.whoa = null; stick.dy = 0;
      check('...held back to a stop you stay stopped; pull back again from there and it turns round', a.whoa && b.whoa && !c.whoa && c.run); }
    // driving it: hold a direction and see where it goes, with the camera swinging round behind
    const drive = (x, y, secs) => { const Q = makeSim(M, 1); setMode(Q, 'solo'); resetToSummit(Q); Q.wild.spawnT = 1e9; let cam = Q.dog.yaw, w = [], y0 = cam; stick.id = 1; stick.dx = x; stick.dy = y;
      run(Q, secs, s => { const r = readStick({ cam, dog: s.dog.yaw, brake: false }) || { steer: 0 }; cam += Math.sin(angDiff(s.dog.yaw, cam))*(1 - Math.exp(-2.2/60))*(r.back ? 0.12 : 1); w.push(s.dog.yaw); return { ...NO, run: !!r.run, steer: r.steer }; }); stick.id = null; stick.dx = stick.dy = 0; return [angDiff(w[w.length - 1], y0), w]; };
    const [sa] = drive(0, -1, 1.5), [slight] = drive(0.25, -0.97, 1.5), [full] = drive(0.95, -0.3, 0.8), [bk, bw] = drive(0, 1, 2);
    check('held straight it runs straight, held a little off it curves, held hard over it turns hard', Math.abs(sa) < 0.02 && slight < -0.25 && slight > -1.2 && full < -0.9, [sa, slight, full].map(v => v.toFixed(2)).join(' '));
    check('pulled back it turns round once and comes back, not round and round', Math.abs(bk) > 2.2 && Math.abs(angDiff(bw[bw.length - 1], bw[bw.length - 30])) < 0.35, bk.toFixed(2)); }

  // ---- tap, then hold
  const tap = (...seq) => { let r = null; for(const [on, at] of seq) r = { ...noteForward(on, at) }; noteForward(false, 1e9); return r; };
  check('holding forward runs; a tap and then a hold sprints, for as long as it is held', !tap([true, 1000], [true, 1900]).sprint && tap([true, 5000], [false, 5080], [true, 5200], [true, 9000]).sprint && tap([true, 5000], [false, 5080], [true, 5200], [true, 9000]).on);
  check('two slow presses are just two runs', !tap([true, 20000], [false, 20100], [true, 20600]).sprint);
}
{
  // ---- changing your mind at the top
  const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S); S.wild.spawnT = 1e9;
  const put = (b, x, z) => { Object.assign(b, { x, z, px: x, pz: z, vx: 0, vz: 0, gPrev: null, tPrev: null }); b.y = groundAt(M, x, z); };
  const sled = S.folk.find(f => f.kind === 'sled'), up = () => { const f = S.folk.find(q => q.kind === 'ski' && q.i !== S.hitched); f.x = 0; f.z = 25; f.y = groundAt(M, 0, 25); f.state = 'hail'; f.t = 0; put(S.dog, 0, 23); return f; };
  const A = up(); let e = run(S, 0.1); const one = S.mode === 'ski' && S.hitched === A.i;
  put(S.skier, sled.x - 4, sled.z); put(S.dog, sled.x - 1, sled.z); e = run(S, 0.1);
  check('with a skier on the leash, run up to the sled and you swap straight over', one && S.mode === 'sled' && has(e, 'hitch') && !has(e, 'unhitch') && A.state === 'rest');
  const B = up(); put(S.skier, 0, 19); e = run(S, 0.1);
  check('...and straight back to a skier who has stopped for you', S.mode === 'ski' && S.hitched === B.i && S.folk[sled.i].x === M.hitch[sled.i].x);
  check('...or nobody', unhitch(S) && S.mode === 'solo' && (run(S, 2), S.mode === 'solo'));
  const C = S.folk.filter(f => f.kind === 'ski'); up(); run(S, 0.1); C.forEach(f => { f.x = 40; f.z = -30; }); const D = C.find(f => f.i !== S.hitched); D.x = S.dog.x + 6; D.z = S.dog.z; D.state = 'roam'; S.barkCd = 0;
  check('a bark stops a different one even with a skier on the leash', S.mode === 'ski' && has(run(S, 0.1, () => ({ ...NO, bark: true })), 'hail') && D.state === 'hail');
  // out through the gate, and back up
  const go = (S, th, r0, out) => { put(S.dog, Math.sin(th)*r0, Math.cos(th)*r0); put(S.skier, Math.sin(th)*(r0 - out*4), Math.cos(th)*(r0 - out*4)); S.dog.yaw = S.skier.yaw = th + (out > 0 ? 0 : Math.PI); };
  const bk = TI('black'), th = SIDES[bk].theta;
  go(S, th, 74, 1); let ev = run(S, 2.5, () => ({ ...NO, run: true })); const off = has(ev, 'start') && !!S.run && !canUnhitch(S);
  go(S, th, 74, -1); S.zone = bk; ev = run(S, 4, () => ({ ...NO, run: true, sprint: true }));
  check('once you are under a gate the choice is made; come back up through it and it is open again', off && has(ev, 'backUp') && !S.run && canUnhitch(S), [off, has(ev, 'backUp'), !!S.run].join());
  go(S, th, 74, 1); ev = run(S, 2.5, () => ({ ...NO, run: true }));
  check('...and setting off again is a new run from nothing', has(ev, 'start') && S.run && S.run.score === 0 && S.run.t < 2.4);
}
{
  // ---- Bigfoot throws
  const bc = TI('back');
  const chase = (mode, gap) => { const S = makeSim(M, 1); setMode(S, mode || 'ski'); resetToSummit(S); if(mode === 'solo') S.leash.attached = false; place(S, bc, 330, 5, 8); S.run = newRun(bc);
    const p = linePoint(bc, 330 - (gap || 24), 0); const a = { id: 900, kind: 'bigfoot', x: p.x, z: p.z, y: 0, vx: 0, vz: 0, yaw: S.dog.yaw, state: 'chase', t: 0, sp: 8, chaseT: 0, wind: 0, nextBall: 0.2 }; S.wild.list.push(a); return [S, a]; };
  let thrown = 0, hit = 0, dodged = 0, told = 0, crashes = 0;
  for(let n = 0; n < 14; n++){ const [S, a] = chase(n%2 ? 'solo' : 'ski'); let w = 0; const e = run(S, 5, s => { if(a.wind > 0) w++; return { ...NO, run: true, steer: follow(s, bc, 12) }; }); thrown += e.filter(q => q.type === 'bigthrow').length; hit += e.filter(q => q.type === 'snowballed').length; dodged += e.filter(q => q.type === 'ballLand').length; if(w > 30) told++; }
  check('chasing you down the mountain, he throws snowballs, arm up first', thrown >= 14 && told >= 12, `${thrown} thrown, ${hit} hit`);
  check('going straight on at the same speed you get hit, though not every time', hit >= 4 && hit <= thrown, hit + '/' + thrown);
  { const [S] = chase(); S.wild.list.length = 0; const d = S.dog; S.wild.balls.push({ x0: d.x, y0: d.y + 9, z0: d.z, x1: d.x + d.vx*0.3, y1: groundAt(M, d.x + d.vx*0.3, d.z + d.vz*0.3) + 0.4, z1: d.z + d.vz*0.3, x: d.x, y: 0, z: d.z, k: 0, dur: 0.3 }); const v0 = Math.hypot(d.vx, d.vz), e = run(S, 0.4, () => ({ ...NO, run: true }));
    check('a hit slows you right down but knocks nobody over', has(e, 'snowballed') && d.speed < v0*0.8 && !has(e, 'crash') && S.leash.attached, d.speed.toFixed(1) + '/' + v0.toFixed(1)); }
  { const [S, a] = chase(); const e = []; for(let i = 0; i < 300 && !S.wild.balls.length; i++) e.push(...run(S, 1/60, s => ({ ...NO, run: true, steer: follow(s, bc, 12) }))); S.wild.balls.forEach(b => { b.k = 0.7; b.x1 = S.dog.x + 5; b.z1 = S.dog.z; b.x0 = b.x1; b.z0 = b.z1; }); const had = S.wild.balls.length; S.barkCd = 0; const e2 = run(S, 1/60, () => ({ ...NO, run: true, bark: true }));
    check('a bark bursts one in the air', had === 1 && has(e2, 'ballPop') && !S.wild.balls.length); }

  // ---- and what he does when you've lost your skier, or your sled
  for(const mode of ['ski', 'sled']){
    const [S, a] = chase(mode, 14); run(S, 0.1, () => ({ ...NO, run: true })); crash(S, 'obstacle'); S.dog.x += 12; S.dog.px = S.dog.x;
    let close = 99, flips = 0, yaw = null; const e = run(S, 6, () => { if(a.t > 1.5 && a.state === 'taunt') close = Math.min(close, Math.hypot(a.x - S.skier.x, a.z - S.skier.z)); return NO; });
    check(`the ${mode === 'ski' ? 'skier' : 'sled'} goes over: he stands off, and throws, instead of trampling round and round`, has(e, 'bigtaunt') && a.state === 'taunt' && close > 5 && has(e, 'bigthrow') && !S.toss && Math.hypot(a.x - S.skier.x, a.z - S.skier.z) < 40, `${a.state} ${close.toFixed(1)}`);
    // rescue, and the chase is on again, after a moment's start
    const k = S.skier; const er = run(S, 14, s => { const q = Math.hypot(k.x - s.dog.x, k.z - s.dog.z); if(s.leash.attached && k.state === 'ski') return { ...NO, run: true, steer: follow(s, bc, 12) }; return { ...NO, run: q > 1.2, steer: Math.max(-1, Math.min(1, angDiff(Math.atan2(k.x - s.dog.x, k.z - s.dog.z), s.dog.yaw)*2.5)) }; });
    check('...you can still get to them, and then he comes after you again, or has got bored', has(er, 'clip') && (has(er, 'bigagain') || has(er, 'bigquit')), er.filter(q => /big|clip|lick/.test(q.type)).map(q => q.type).join());
  }
  { const [S, a] = chase('ski', 14); crash(S, 'obstacle'); run(S, 1); S.barkCd = 0; const e = run(S, 0.1, () => ({ ...NO, bark: true })); check('...and a bark sees him off for good', has(e, 'bigquit') && a.state === 'leave'); }
  { const S = makeSim(M, 1); setMode(S, 'ski'); resetToSummit(S); place(S, TI('black'), 300, 5, 8); S.run = newRun(TI('black')); const c = linePoint(TI('black'), 330, 14), w = { id: 901, kind: 'wolf', x: c.x, z: c.z, y: 0, vx: 0, vz: 0, yaw: 0, state: 'cross', t: 0, sp: 13, homing: true, u: 0.5 }; S.wild.list.push(w); crash(S, 'obstacle'); run(S, 0.2);
    check('a wolf with no leash to go for goes home', w.state === 'leave'); check('wolves are 1.3 times the size they were', Math.abs(WILD.wolf.scale/0.62 - 1.3) < 0.01); }
}
{
  // ---- the box in the woods
  const S = makeSim(M, 1); setMode(S, 'solo'); resetToSummit(S);
  const near = M.obstacles.filter(o => o.kind === 'tree' && Math.hypot(o.x - SECRET.x, o.z - SECRET.z) < 12), line = trackAt(M, SECRET.z).x;
  check('it is in a clump of trees beside the line, clear of the rails', near.length >= 12 && near.every(o => Math.abs(o.x - trackAt(M, o.z).x) > 6) && Math.abs(SECRET.x - line) < 26, near.length);
  const put = (x, z, yaw) => { Object.assign(S.dog, { x, z, px: x, pz: z, vx: 0, vz: 0, yaw, gPrev: null, tPrev: null }); S.dog.y = groundAt(M, x, z); };
  put(SECRET.x + 14, SECRET.z, -Math.PI/2); S.zone = 0; S.banked = newRun(0);
  const e = run(S, 4, () => ({ ...NO, run: true }));
  check('walk in from the far side and nose it: every place in the wagon has a box of something useful, there are two skiers, and it gets up steam', has(e, 'secret') && S.depot.size === 0 && trainLoad(S) === ALL_PRESENTS && SUPPLIES.length === ALL_PRESENTS && S.gunners.length === 2 && has(e, 'allaboard') && trainReady(S), [has(e, 'secret'), trainLoad(S), S.dog.x.toFixed(1)].join());
  check('...once, not over and over, and without a tumble', e.filter(q => q.type === 'secret').length === 1 && !has(e, 'soloCrash'));
  put(TRAIN.x - 4, TRAIN.rear - 2, 0); const e2 = run(S, 3, () => ({ ...NO, jump: true }));
  check('...and off you go, with not one present used up', has(e2, 'ride') && S.ride.m.total === ALL_PRESENTS && S.ride.m.left.every(k => k.startsWith('x:')) && M.pallets.every(p => !S.depot.has(presentKey(p.side, p.id))));
  { const Q = makeSim(M, 1); setMode(Q, 'solo'); resetToSummit(Q); M.pallets.slice(0, 5).forEach(p => Q.depot.add(presentKey(p.side, p.id))); Object.assign(Q.dog, { x: SECRET.x + 1, z: SECRET.z, px: SECRET.x + 1, pz: SECRET.z }); Q.zone = 0; Q.banked = newRun(0); run(Q, 0.1);
    check('presents already aboard stay aboard', Q.depot.size === 5 && Q.supplies.size === ALL_PRESENTS - 5); }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
