/* Defend the train! You're the skiers in the snowball wagon: look about, put the sight where you
   want a snowball to land, and throw. Nothing bends in flight, so for somebody on the move you
   aim a bit ahead of him. Bigfoots come out of the woods:

     runner   runs alongside, jinking, leaps onto the present wagon, rummages, and makes off with
              one, slowly, with his arms full. Hit him and the present flies back aboard
     grabber  hangs off the side, or the back, and digs his heels in: the train slows down for
              every one of them. Left there he works his way along to the presents. Takes two
     thrower  stands by the line up ahead, or further on runs along beside you, and throws back.
              A skier who's hit is out of it for a few seconds
     alpha    bigger, slower, takes three

   The pup looks after itself (train.js): it patrols the cars, runs to anyone who grabs hold or
   climbs on, and barks him off (guardBark); or digs out a skier who's down. It needs its breath
   back in between, so it can't do the job alone. And if you're losing presents, fewer come (m.ease); if
   nobody's laid a hand on one for a while they get bolder (m.bold).

   Foes live in the train's own terms: `u` metres along it from the back, `l` metres out to the
   side (+ is the uphill side), so they keep pace by default. PURE: ski-mission.js draws it. */
import { clamp, lerp } from '../core/math.js';
import { MISSION, TRAIN } from './tuning.js';
import { trackAt, groundAt, angDiff } from './terrain.js';

function makeMission(S){
  const left = [...S.depot, ...S.supplies];
  return { state: 'run', t: 0, aim: -0.7, tip: -0.2, sight: { x: 0, y: 0, z: 0, d: 0, on: 0, near: 9 }, rise: 0, fireWait: 0, heat: 0, ease: 0, bold: 0,
    cools: [0, 0], down: [0, 0], safe: [0, 0], shakeCd: 0, rush: 0, next: MISSION.first, n: 0, nextId: 1, target: 0, hang: 0,
    foes: [], balls: [], left, total: left.length, who: 0, face: [-0.5, -0.5], lost: 0, hits: 0, saves: 0, thrown: 0, landed: 0, unloaded: 0, unT: 0, z0: S.train.z, time: 0, score: 0, stars: [false, false, false] };
}
function mEmit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }
function ease(m, by){ m.ease = clamp(m.ease + by, 0, 1); }
/* how far along the journey, 0..1 */
function missionAt(S){ const m = S.ride.m; return clamp((S.train.z - m.z0)/(TRAIN.stopZ - m.z0), 0, 1); }

/* a place in the train's terms -> the world */
function trainSpot(S, u, l, out){
  const T = S.train, a = trackAt(S.M, T.z), z = T.z + u/Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy), p = trackAt(S.M, z);
  out.x = p.x + l; out.z = z; out.rail = p.y; out.yaw = Math.atan2(p.dx, 1);
  return out;
}
const _ms = {}, _mg = {}, _mb = {};
/* the skiers' side of the snowball wagon; with `i`, where skier i of the crew stands in it */
function gunnerSpot(S, out, i){ trainSpot(S, TRAIN.snowAt + (i == null || S.gunners.length < 2 ? 0 : i ? 0.75 : -0.75), -0.55, out); out.y = out.rail + TRAIN.deck + 0.55; return out; }

/* Where the pup's feet go, `u` metres along the train: down the middle of the platform, over the
   plate, along the planks beside the snowballs, between the presents, and up onto the coal.
   `y` is above the rail, `l` out to the side, `dy` the slope of it. */
const DECK = [[0, 1.25, 0], [5.9, 1.25, 0], [6.7, 1.3, 0.1], [7.6, 1.82, 0.62], [13, 1.82, 0.62], [13.9, 1.3, 0.1], [14.7, 1.15, 0], [23.5, 1.15, 0], [25.2, 2.62, 0], [40, 2.62, 0]];
function deckAt(u, out){
  let i = 0;
  while(i < DECK.length - 2 && u > DECK[i + 1][0]) i++;
  const [a, b] = [DECK[i], DECK[i + 1]], f = clamp((u - a[0])/(b[0] - a[0]), 0, 1), e = f*f*(3 - 2*f);
  out.y = lerp(a[1], b[1], e); out.l = lerp(a[2], b[2], e); out.dy = (b[1] - a[1])/(b[0] - a[0])*6*f*(1 - f);
  return out;
}

function placeFoe(S, f, dt){
  const px = f.x, py = f.y, pz = f.z;
  trainSpot(S, f.u, f.l, _ms);
  f.x = _ms.x; f.z = _ms.z;
  const ground = groundAt(S.M, f.x, f.z), deck = _ms.rail + TRAIN.deck + 0.5, rung = _ms.rail + 0.35;
  f.y = f.state === 'wagon' ? deck : f.state === 'hang' ? rung + (f.hop || 0) : f.state === 'leap' ? lerp(f.y0, f.spot ? rung : deck, f.k) + Math.sin(f.k*Math.PI)*(f.spot ? 1.2 : 2.4)
      : f.state === 'off' ? lerp(deck, ground, Math.min(1, f.k)) + Math.sin(Math.min(1, f.k)*Math.PI)*1.5 : ground + (f.hop || 0);
  if(px != null && dt > 0){ f.vx = (f.x - px)/dt; f.vy = (f.y - py)/dt; f.vz = (f.z - pz)/dt; }else f.vx = f.vy = f.vz = 0;
}
const GRIPS = [{ u: -0.75, l: 0.75, s: 0 }, { u: -0.75, l: -0.75, s: 0 }, ...[-1, 1].flatMap(s => [2.4, 7.6, 12.6, 17, 21.6, 26.2].map(u => ({ u, l: s*1.85, s })))];
function spawnFoe(S, kind){
  const m = S.ride.m, side = (Math.random() < MISSION.sly) === (m.aim > 0) ? -1 : 1;       // (more often than not, from the side you're not looking at)
  const f = { id: m.nextId++, kind, side, state: 'run', t: 0, k: 0, hp: kind === 'alpha' ? 3 : kind === 'grabber' ? 2 : 1, sc: kind === 'alpha' ? 1.4 : 0.95 + Math.random()*0.15,
    u: TRAIN.wagonAt + 14 + Math.random()*26, l: side*(32 + Math.random()*6), to: TRAIN.wagonAt + (Math.random() - 0.5)*6, toL: side*0.55, gift: null, spot: null, flinch: 0, jink: 0, jinkT: 0, ph: Math.random()*6 };
  if(kind === 'thrower'){
    if(missionAt(S) > 0.4 && Math.random() < 0.6){ f.state = 'pace'; f.to = TRAIN.snowAt + (Math.random() - 0.3)*16; f.pl = 11 + Math.random()*6; f.nextBall = 1.2; }
    else{ f.state = 'wait'; f.u = 92; f.l = side*(8.5 + Math.random()*3); f.threw = false; }
  }
  if(kind === 'grabber'){
    // somewhere nobody else is hanging: the back rail, or the side of one of the cars
    const free = GRIPS.filter(g => !m.foes.some(q => q.spot === g && q.state !== 'tumble')), mine = free.filter(g => g.s === side || !g.s);
    const g = mine.length ? mine[Math.floor(Math.random()*mine.length)] : null;
    if(g){ f.spot = g; f.to = g.u; f.toL = g.l; if(!g.s) f.u = -6 - Math.random()*10; }
    else f.kind = 'runner';
  }
  placeFoe(S, f, 0);
  m.foes.push(f);
  mEmit(S, 'foe', { kind, x: f.x, z: f.z });
}
/* off he goes, head over heels. If he had a present it's back where it belongs */
function knockFoe(S, f, how){
  const m = S.ride.m;
  if(f.gift){
    m.left.push(f.gift); m.saves++; ease(m, MISSION.easeSaved);
    mEmit(S, 'saved', { key: f.gift, x: f.x, y: f.y, z: f.z });
    f.gift = null;
  }
  f.state = 'tumble'; f.t = 0;
  m.hits++;
  mEmit(S, 'foeHit', { x: f.x, y: f.y, z: f.z, kind: f.kind, how, down: true });
}
function hitFoe(S, f){
  f.hp--;
  if(f.hp <= 0){ knockFoe(S, f, 'ball'); return; }
  f.flinch = 0.55;
  if(f.state === 'hang') f.t = Math.max(0, f.t - 2);
  mEmit(S, 'foeHit', { x: f.x, y: f.y, z: f.z, kind: f.kind, how: 'ball', down: false });
}
function guardBark(S){
  const m = S.ride.m, u = S.ride.u;
  if(m.shakeCd > 0) return 0;
  let n = 0;
  for(const f of m.foes){
    if(f.state === 'tumble' || f.state === 'wait' || f.state === 'pace' || Math.hypot(f.u - u, f.l) > MISSION.shake) continue;
    n++;
    if(f.kind === 'alpha' && f.hp > 1){
      // it takes more than that: he lets go, and comes again
      f.hp--; f.flinch = 1.2;
      if(f.state === 'wagon' || f.state === 'leap' || f.state === 'hang'){ f.state = 'run'; f.l = f.side*7; }
      mEmit(S, 'foeHit', { x: f.x, y: f.y, z: f.z, kind: f.kind, how: 'bark', down: false });
    }else if(f.state === 'wagon' || f.state === 'leap' || f.state === 'hang' || f.gift) knockFoe(S, f, 'bark');
    else{ f.flinch = 1.8; if(f.state === 'run') f.back = 1.2; }
  }
  for(const b of m.balls) if(b.foe && Math.hypot(b.x - S.dog.x, b.z - S.dog.z) < 12){ b.life = 0; n++; mEmit(S, 'splat', { x: b.x, y: b.y, z: b.z }); }
  if(n) m.shakeCd = MISSION.shakeCd;
  return n;
}

/* where someone is, seen from the snowball wagon, as an angle off the train's own heading */
function sightOf(S, f){ trainSpot(S, TRAIN.snowAt, 0, _mb); return angDiff(Math.atan2(f.x - _mb.x, f.z - _mb.z), _mb.yaw); }
/* Where you're looking FROM: over the skiers' shoulders, and higher where the line's up on trestles
   so the train isn't in the way. The camera stands exactly here (main.js), so the middle of the
   screen is the sight. */
const _me = {};
function eyeSpot(S, out){
  const m = S.ride.m, E = MISSION.eye, p = trainSpot(S, TRAIN.snowAt, 0, _mb), yaw = p.yaw + m.aim, along = Math.abs(Math.cos(m.aim)), pair = S.gunners.length > 1;
  const fx = Math.sin(yaw), fz = Math.cos(yaw), back = E.back + along*0.6, side = E.side*(pair ? 0.25 + along*0.75 : 1);       // a pair: out between them; or past one shoulder
  // looking out over the skiers' own side, a bit higher, to see past their hats
  const over = clamp(-Math.sin(m.aim)*2, 0, 1);
  out.x = p.x - fx*back - fz*side; out.z = p.z - fz*back + fx*side; out.y = p.rail + 1.8 + E.up + over*0.5 + along*0.5 + m.rise*0.4;
  out.y = Math.max(out.y, groundAt(S.M, out.x, out.z) + 1.4);
  const tip = m.tip - m.rise*0.035, c = Math.cos(tip);
  out.dx = fx*c; out.dy = Math.sin(tip); out.dz = fz*c;
  return out;
}
/* What's under the sight. The snow, usually; or a Bigfoot, or (if there's one nearly under it) a
   point beside him and just as far off, so aiming ahead of him sends it ahead of him and not way
   off into the field behind. */
function takeSight(S){
  const m = S.ride.m, e = eyeSpot(S, _me), s = m.sight;
  let d = 62;
  for(let r = 3; r < 62; r += 1.5) if(e.y + e.dy*r < groundAt(S.M, e.x + e.dx*r, e.z + e.dz*r)){ d = r - 0.75; break; }
  s.on = 0; s.near = 9;
  let bd = d + 9, best = 0.36;
  const look = (x, y, z, r, h, id) => {
    const rx = x - e.x, ry = y - e.y, rz = z - e.z, t = rx*e.dx + ry*e.dy + rz*e.dz;
    if(t < 2 || t > MISSION.range) return;
    const ox = rx - e.dx*t, oy = ry - e.dy*t, oz = rz - e.dz*t, side = Math.hypot(ox, oz), off = Math.hypot(side, oy)/t;
    s.near = Math.min(s.near, off);
    if(side < r && Math.abs(oy) < h){ if(!s.on || t < bd){ s.on = id; bd = t; best = -1; } }
    else if(off < best){ best = off; bd = t; }
  };
  for(const f of m.foes) if(f.state !== 'tumble') look(f.x, f.y + 1.45*f.sc, f.z, 0.8*f.sc*MISSION.fat, 1.6*f.sc, f.id);
  for(const b of m.balls) if(b.foe) look(b.x, b.y, b.z, 0.7, 0.7, -1);
  if(best < 0.36) d = s.on ? bd : Math.min(bd, d + 9);
  s.x = e.x + e.dx*d; s.y = e.y + e.dy*d; s.z = e.z + e.dz*d; s.d = d;
  m.target = Math.max(0, s.on);
}
/* A snowball at the sight, from whichever skier's ready. They allow for the train's own speed (it's
   standing on it that they throw from), but not for anybody else's. */
function throwBall(S){
  const m = S.ride.m, T = S.train, n = Math.max(1, S.gunners.length);
  let i = -1;
  for(let k = 0; k < n; k++){ const q = (m.who + k)%n; if(m.down[q] <= 0 && m.cools[q] <= 0){ i = q; break; } }
  if(i < 0 || m.fireWait > 0) return false;
  m.who = i + 1;
  const g = gunnerSpot(S, _mg, i), wild = MISSION.spread + m.heat*MISSION.heat;
  const yaw = Math.atan2(m.sight.x - g.x, m.sight.z - g.z);
  m.face[i] = angDiff(yaw, g.yaw);
  const x = g.x + Math.sin(yaw)*0.5, y = g.y + 1.55, z = g.z + Math.cos(yaw)*0.5, D = Math.hypot(m.sight.x - x, m.sight.z - z), r = () => (Math.random() + Math.random() - 1)*2*wild*D;
  const t = Math.max(0.08, Math.hypot(D, m.sight.y - y)/MISSION.ballV), a = trackAt(S.M, T.z + TRAIN.snowAt), V = T.v/Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy);
  m.balls.push({ x, y, z, vx: (m.sight.x + r() - x)/t + a.dx*V, vy: (m.sight.y + r()*0.6 - y)/t + 0.5*MISSION.g*t + a.dy*V, vz: (m.sight.z + r() - z)/t + V, life: 3.2, foe: false });
  m.cools[i] = MISSION.reload; m.fireWait = MISSION.gap; m.heat = Math.min(3, m.heat + 1); m.thrown++;
  mEmit(S, 'throw', { x, y, z, who: i });
  return true;
}
/* one of theirs, at whichever skier's still on their feet */
function throwBack(S, f){
  const m = S.ride.m, n = Math.max(1, S.gunners.length), up = []; for(let i = 0; i < n; i++) if(m.down[i] <= 0) up.push(i);
  const who = up.length ? up[Math.floor(Math.random()*up.length)] : 0;
  m.balls.push({ foe: true, who, k: 0, dur: 1.3, x0: f.x, y0: f.y + 2.6*f.sc, z0: f.z, u0: f.u, l0: f.l, x: f.x, y: f.y + 2.6, z: f.z, life: 9 });
  mEmit(S, 'foeThrow', { x: f.x, y: f.y, z: f.z });
}
function stepBalls(S, dt){
  const m = S.ride.m;
  for(const b of m.balls){
    b.life -= dt;
    if(b.foe){
      // theirs: a slow lob that always arrives, unless a bark or a snowball gets it first
      b.k += dt/b.dur;
      const g = gunnerSpot(S, _mg, b.who), u = Math.min(1, b.k);
      b.x = lerp(b.x0, g.x, u); b.z = lerp(b.z0, g.z, u); b.y = lerp(b.y0, g.y + 1.2, u) + Math.sin(u*Math.PI)*4;
      if(u >= 1 && b.life > 0){
        b.life = 0;
        if(m.safe[b.who] > 0) mEmit(S, 'splat', { x: g.x, y: g.y + 1.2, z: g.z });        // ducked that one
        else if(m.down[b.who] <= 0){ m.down[b.who] = MISSION.down; ease(m, MISSION.easeDown); mEmit(S, 'dazed', { x: g.x, y: g.y + 1.2, z: g.z, who: b.who, all: S.gunners.every((q, i) => m.down[i] > 0) }); }
      }
      continue;
    }
    b.vy -= MISSION.g*dt;
    b.x += b.vx*dt; b.y += b.vy*dt; b.z += b.vz*dt;
    for(const f of m.foes){
      if(f.state === 'tumble') continue;
      const h = b.y - f.y;
      if(Math.hypot(b.x - f.x, b.z - f.z) < (0.85*f.sc + 0.15)*MISSION.fat && h > -0.3 && h < 3.2*f.sc){ b.life = 0; m.landed++; hitFoe(S, f); break; }
    }
    if(b.life > 0) for(const q of m.balls) if(q.foe && q.life > 0 && Math.hypot(b.x - q.x, b.y - q.y, b.z - q.z) < 1.5){ b.life = q.life = 0; m.landed++; mEmit(S, 'splat', { x: q.x, y: q.y, z: q.z }); }
    if(b.life > 0 && b.y < groundAt(S.M, b.x, b.z)){ b.life = 0; mEmit(S, 'puff', { x: b.x, y: b.y, z: b.z }); }
  }
  m.balls = m.balls.filter(b => b.life > 0);
}

function stepFoe(S, f, dt){
  const m = S.ride.m, v = S.train.v;
  f.t += dt; f.flinch = Math.max(0, f.flinch - dt); f.back = Math.max(0, (f.back || 0) - dt);
  const big = f.kind === 'alpha';
  if(f.state === 'tumble'){ f.u -= v*0.85*dt; f.l += f.side*2.5*dt; if(f.t > 2.2) f.gone = true; }
  else if(f.state === 'wait'){
    // his feet are planted: the train comes to him
    f.u -= v*dt;
    const near = f.u - TRAIN.snowAt;
    if(!f.threw && near < 46 && near > -5 && f.flinch <= 0){
      f.wind = (f.wind || 0) + dt;                         // arm back: there's time to get him first
      if(f.wind > MISSION.windup){
        f.threw = true; throwBack(S, f);
      }
    }
    if(f.u < -30) f.gone = true;
  }else if(f.state === 'pace'){
    // running along beside the snowballs, ducking about, and throwing
    f.u += clamp(f.to + Math.sin(f.t*1.3 + f.ph)*3.5 - f.u, -9*dt, 9*dt) - (f.flinch > 0 ? 3*dt : 0);
    f.l += clamp(f.side*(f.pl + Math.sin(f.t*0.9 + f.ph)*2) - f.l, -8*dt, 8*dt);
    if(Math.abs(f.l) < f.pl + 4 && f.flinch <= 0){
      if(f.wind > 0){ f.wind += dt; if(f.wind > MISSION.windup){ f.wind = 0; f.nextBall = lerp(MISSION.pitchGap[0], MISSION.pitchGap[1], Math.random()); throwBack(S, f); } }
      else if((f.nextBall -= dt) <= 0) f.wind = 1e-3;
    }else f.wind = 0;
  }else if(f.state === 'run'){
    const sp = (big ? 5.2 : lerp(6, 9.5, missionAt(S)))*(f.flinch > 0 ? 0 : 1)*(1 - MISSION.easeSlow*m.ease + MISSION.boldFast*m.bold)*(1 + 0.3*Math.sin(f.t*2.1 + f.ph));
    // he doesn't come in a straight line
    if((f.jinkT -= dt) <= 0){ f.jinkT = 0.6 + Math.random()*0.9; f.jink = big ? 0 : (Math.random()*2 - 1)*4.5; }
    if(Math.abs(f.l) > 6 && f.flinch <= 0) f.u += f.jink*dt;
    if(f.back > 0) f.l += f.side*6*dt;
    f.l -= f.side*Math.min(sp*dt, Math.max(0, Math.abs(f.l) - 3.4));
    f.u += clamp(f.to - f.u, -(Math.abs(f.l) > 6 ? 4 : 10)*dt, (Math.abs(f.l) > 6 ? 4 : 10)*dt) - (f.flinch > 0 ? 3*dt : 0);
    if(Math.abs(f.l) < 3.6 && Math.abs(f.u - f.to) < 1.5 && f.flinch <= 0){ f.state = 'leap'; f.t = 0; f.k = 0; f.y0 = f.y; f.l0 = f.l; f.u0 = f.u; }
  }else if(f.state === 'leap'){
    f.k = Math.min(1, f.t/0.7);
    f.l = lerp(f.l0, f.toL, f.k); f.u = lerp(f.u0, f.to, f.k);
    if(f.k >= 1){
      f.state = f.spot ? 'hang' : 'wagon'; f.t = 0;
      if(f.spot) mEmit(S, 'hung', { x: f.x, y: f.y, z: f.z, back: !f.spot.s });
      else mEmit(S, 'aboard', { x: f.x, y: f.y, z: f.z });
    }
  }else if(f.state === 'hang'){
    // heels dug in, holding the whole train back; and by and by, along the side to the presents
    if(f.flinch > 0) f.t -= dt;
    f.hop = Math.abs(Math.sin(f.t*9 + f.ph))*0.12;
    if(f.spot.s && f.t > MISSION.hang && f.flinch <= 0 && m.left.length){
      const at = TRAIN.wagonAt + (f.ph - 3);
      f.u += clamp(at - f.u, -MISSION.shimmy*dt, MISSION.shimmy*dt);
      if(Math.abs(f.u - at) < 0.2){ f.spot = null; f.state = 'leap'; f.t = 0; f.k = 0; f.y0 = f.y; f.l0 = f.l; f.u0 = f.u; f.to = f.u; f.toL = f.side*0.55; }
    }
  }else if(f.state === 'wagon'){
    if(f.flinch > 0) f.t -= dt;
    if(f.t > (big ? 0.8 : 1)*MISSION.rummage*(1 - MISSION.boldGrab*m.bold)){
      f.gift = m.left.length ? m.left.splice(Math.floor(Math.random()*m.left.length), 1)[0] : null;
      f.state = 'off'; f.t = 0; f.k = 0;
      if(f.gift){ ease(m, MISSION.easeStolen); m.bold *= 0.5; }
      if(f.gift) mEmit(S, 'grabbed', { key: f.gift, x: f.x, y: f.y, z: f.z });
    }
  }else if(f.state === 'off'){
    f.k = f.t/0.7;
    f.l += f.side*(f.t < 0.7 ? 4 : f.gift ? MISSION.loot : 7)*dt*(f.flinch > 0 ? 0.3 : 1);
    if(f.t > 0.7) f.u -= 0.8*dt;
    if(Math.abs(f.l) > MISSION.away){
      f.gone = true;
      if(f.gift){ m.lost++; m.bold = 0; ease(m, MISSION.easeLost); mEmit(S, 'lost', { key: f.gift, x: f.x, y: f.y, z: f.z, left: m.left.length }); }
    }
  }
}

/* one step of the ride. `inp`: steer and tilt (or turn and tip, from a finger) move the sight, fire
   throws at it. The pup is train.js's */
function stepMission(S, inp, dt){
  const R = S.ride, m = R.m, T = S.train, n = Math.max(1, S.gunners.length);
  m.t += dt;
  m.fireWait = Math.max(0, m.fireWait - dt); m.shakeCd = Math.max(0, m.shakeCd - dt); m.heat = Math.max(0, m.heat - dt*1.6);
  // slower when it's on or beside somebody, for a steadier hand
  const slow = m.state === 'run' ? lerp(MISSION.steady, 1, clamp((m.sight.near - 0.03)/0.07, 0, 1)) : 1;
  m.aim = angDiff(m.aim + (inp.steer || 0)*MISSION.turn*slow*dt + (inp.turn || 0), 0);
  m.tip = clamp(m.tip + (inp.tilt || 0)*MISSION.tip*slow*dt + (inp.tip || 0), MISSION.tipMin, MISSION.tipMax);
  { const p = trainSpot(S, TRAIN.snowAt, 0, _mb), yaw = p.yaw + m.aim, drop = clamp(p.rail - groundAt(S.M, p.x + Math.sin(yaw)*8, p.z + Math.cos(yaw)*8) - 0.5, 0, 6); m.rise = lerp(m.rise, drop, Math.min(1, dt*3)); }
  ease(m, -MISSION.easeOff*dt);
  m.bold = clamp(m.bold + dt/MISSION.boldIn*(m.foes.some(f => f.gift) ? 0 : 1 - m.ease), 0, 1);
  // the skiers: getting up again
  for(let i = 0; i < n; i++){
    m.cools[i] = Math.max(0, m.cools[i] - dt); m.safe[i] = Math.max(0, m.safe[i] - dt);
    if(m.down[i] > 0){
      const g = gunnerSpot(S, _mg, i), dig = Math.hypot(g.x - S.dog.x, g.z - S.dog.z) < MISSION.digR;
      m.down[i] -= dt*(dig ? MISSION.dig : 1);
      if(m.down[i] <= 0){ m.down[i] = 0; m.safe[i] = MISSION.wary; mEmit(S, 'upAgain', { who: i, x: g.x, y: g.y, z: g.z, dig }); }
    }
  }
  m.hang = m.state === 'run' ? m.foes.filter(f => f.state === 'hang').length : 0;
  const q = missionAt(S);

  if(m.state === 'run'){
    if(R.barked) guardBark(S);
    const gang = MISSION.rushes[m.rush];
    if(gang && q > gang[0]){
      m.rush++;
      mEmit(S, 'rush', {});
      const size = Math.max(2, Math.round(gang[1]*(1 - 0.5*m.ease)));
      for(let i = 0; i < size; i++){ spawnFoe(S, i === 0 && m.rush > 1 ? 'alpha' : i%2 ? 'grabber' : 'runner'); m.n++; }
      m.next = m.t + 7;
    }
    const live = m.foes.filter(f => f.state !== 'tumble').length, few = n < 2 ? 1 : 0;      // not quite so many against one skier
    if(m.t > m.next && T.z < TRAIN.stopZ - MISSION.calm && live < Math.round(Math.max(1, lerp(MISSION.max0, MISSION.max1 - few, q) + MISSION.boldMore*m.bold - MISSION.easeFewer*m.ease))){
      const r = Math.random();
      spawnFoe(S, q > 0.45 && r < 0.14*(1 - m.ease) ? 'alpha' : q > 0.18 && r > 0.8 + 0.2*m.ease ? 'thrower' : q > 0.05 && r > 0.42 ? 'grabber' : 'runner');
      m.n++;
      m.next = m.t + lerp(MISSION.gap0, MISSION.gap1, Math.min(1, q*1.15))*(1 + few*0.28)*(1 + MISSION.easeGap*m.ease)*(1 - MISSION.boldGap*m.bold)*(0.75 + Math.random()*0.5);
    }
    if(T.z > TRAIN.stopZ - 45 && !m.foes.some(f => f.gift)) for(const f of m.foes) if(f.state !== 'tumble'){ f.state = 'tumble'; f.t = 0.6; }      // the lights of the village scare them off
    for(const f of m.foes){ stepFoe(S, f, dt); if(!f.gone) placeFoe(S, f, dt); }
    m.foes = m.foes.filter(f => !f.gone);
    takeSight(S);
    if(inp.fire && R.t > 1.2) throwBall(S);
    if(T.v < 0.05 && T.z > TRAIN.stopZ - 2 && !m.foes.some(f => f.gift)){
      m.state = 'unload'; m.foes = []; m.time = m.t; m.unT = -1.2;
      mEmit(S, 'arrived', { n: m.left.length, total: m.total });
    }
  }else if(m.state === 'unload'){
    m.unT += dt;
    if(m.unT > 0.36){
      m.unT = 0;
      if(m.unloaded < m.left.length){ mEmit(S, 'unload', { key: m.left[m.unloaded], n: m.unloaded + 1 }); m.unloaded++; }
      else{
        m.state = 'done'; m.unT = 0;
        const n = m.left.length;
        m.score = n*MISSION.perGift + m.hits*MISSION.perHit + m.saves*MISSION.perSave + (n && n === m.total ? MISSION.perfect : 0) + (n && m.time < MISSION.par ? MISSION.onTime : 0);
        m.stars = [n > 0, n >= m.total*0.75, n > 0 && n === m.total];
        S.rode = true;                                     // delivered: new presents on the pallets next time up
        mEmit(S, 'orphanage', { m });
      }
    }
  }else m.unT += dt;
  stepBalls(S, dt);
  R.barked = false;
}

export { makeMission, missionAt, trainSpot, gunnerSpot, stepMission, spawnFoe, deckAt, sightOf, eyeSpot };
