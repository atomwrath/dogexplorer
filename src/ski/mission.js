/* Defend the train! The skier rides in a wagon full of snowballs and you do the throwing; the
   pup stands guard on the back and barks. Bigfoots come out of the woods, run alongside, leap
   onto the present wagon, rummage, and make off with one:

     runner   one snowball. Hit him on the wagon and he's off it; hit him running away and the
              present flies back aboard
     alpha    bigger, slower, takes three
     thrower  stands by the line up ahead and throws back: a hit leaves your skier wiping snow
              out of their goggles

   A BARK shakes off whoever is on the wagon, makes everyone near it flinch or drop what they're
   carrying, and bursts any snowball in the air; then the pup needs a moment to get its breath.

   Foes live in the train's own terms: `u` metres along it from the back, `l` metres out to the
   side (+ is the uphill side), so they keep pace by default. PURE: ski-mission.js draws it. */
import { clamp, lerp } from '../core/math.js';
import { MISSION, TRAIN } from './tuning.js';
import { trackAt, groundAt, angDiff } from './terrain.js';

function makeMission(S){
  const left = [...S.depot];
  return { state: 'run', t: 0, aim: -0.5, rush: 0, cool: 0, daze: 0, next: MISSION.first, n: 0, nextId: 1, target: 0,
    foes: [], balls: [], left, total: left.length, who: 0, face: [-0.5, -0.5], lost: 0, hits: 0, saves: 0, thrown: 0, unloaded: 0, unT: 0, z0: S.train.z, score: 0, stars: [false, false, false] };
}
function mEmit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }
/* how far along the journey, 0..1 */
function missionAt(S){ const m = S.ride.m; return clamp((S.train.z - m.z0)/(TRAIN.stopZ - m.z0), 0, 1); }

/* a place in the train's terms -> the world */
function trainSpot(S, u, l, out){
  const T = S.train, a = trackAt(S.M, T.z), z = T.z + u/Math.sqrt(1 + a.dx*a.dx + a.dy*a.dy), p = trackAt(S.M, z);
  out.x = p.x + l; out.z = z; out.rail = p.y; out.yaw = Math.atan2(p.dx, 1);
  return out;
}
const _ms = {}, _mg = {};
/* the middle of the snowball wagon; with `i`, where skier i of the crew stands in it */
function gunnerSpot(S, out, i){ trainSpot(S, TRAIN.snowAt + (i == null || S.gunners.length < 2 ? 0 : i ? 0.75 : -0.75), 0, out); out.y = out.rail + TRAIN.deck + 0.55; return out; }

function placeFoe(S, f, dt){
  const px = f.x, py = f.y, pz = f.z;
  trainSpot(S, f.u, f.l, _ms);
  f.x = _ms.x; f.z = _ms.z;
  const ground = groundAt(S.M, f.x, f.z), deck = _ms.rail + TRAIN.deck + 0.5;
  f.y = f.state === 'wagon' ? deck : f.state === 'leap' ? lerp(f.y0, deck, f.k) + Math.sin(f.k*Math.PI)*2.4
      : f.state === 'off' ? lerp(deck, ground, Math.min(1, f.k)) + Math.sin(Math.min(1, f.k)*Math.PI)*1.5 : ground + (f.hop || 0);
  if(px != null && dt > 0){ f.vx = (f.x - px)/dt; f.vy = (f.y - py)/dt; f.vz = (f.z - pz)/dt; }else f.vx = f.vy = f.vz = 0;
}
function spawnFoe(S, kind){
  const m = S.ride.m, side = Math.random() < 0.55 ? -1 : 1;
  const f = { id: m.nextId++, kind, side, state: 'run', t: 0, k: 0, hp: kind === 'alpha' ? 3 : 1, sc: kind === 'alpha' ? 1.4 : 0.95 + Math.random()*0.15,
    u: TRAIN.wagonAt + 14 + Math.random()*26, l: side*(32 + Math.random()*6), to: TRAIN.wagonAt + (Math.random() - 0.5)*6, gift: null, flinch: 0, ph: Math.random()*6 };
  if(kind === 'thrower'){ f.state = 'wait'; f.u = 92; f.l = side*(8.5 + Math.random()*3); f.threw = false; }
  placeFoe(S, f, 0);
  m.foes.push(f);
  mEmit(S, 'foe', { kind, x: f.x, z: f.z });
}
/* off he goes, head over heels. If he had a present it's back where it belongs */
function knockFoe(S, f, how){
  const m = S.ride.m;
  if(f.gift){
    m.left.push(f.gift); m.saves++;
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
  mEmit(S, 'foeHit', { x: f.x, y: f.y, z: f.z, kind: f.kind, how: 'ball', down: false });
}
function guardBark(S){
  const m = S.ride.m;
  let n = 0;
  for(const f of m.foes){
    if(f.state === 'tumble' || Math.hypot(f.u - TRAIN.perch, f.l) > MISSION.bark) continue;
    n++;
    if(f.kind === 'alpha' && f.hp > 1){
      // it takes more than that: he lets go, and comes again
      f.hp--; f.flinch = 1.2;
      if(f.state === 'wagon' || f.state === 'leap'){ f.state = 'run'; f.l = f.side*7; }
      mEmit(S, 'foeHit', { x: f.x, y: f.y, z: f.z, kind: f.kind, how: 'bark', down: false });
    }else if(f.state === 'wagon' || f.gift) knockFoe(S, f, 'bark');
    else{ f.flinch = 1.8; if(f.state === 'run') f.back = 1.2; }
  }
  for(const b of m.balls) if(b.foe){ b.life = 0; n++; mEmit(S, 'splat', { x: b.x, y: b.y, z: b.z }); }
  return n;
}

/* whoever you're most nearly pointing at */
function pickFoe(S, yaw, cone){
  const g = gunnerSpot(S, _mg);
  let best = null, bs = cone;
  for(const f of S.ride.m.foes){
    if(f.state === 'tumble') continue;
    const dx = f.x - g.x, dz = f.z - g.z, D = Math.hypot(dx, dz);
    if(D > MISSION.range) continue;
    const off = Math.abs(angDiff(Math.atan2(dx, dz), yaw)) - Math.min(0.25, 0.9/D);
    if(off < bs){ bs = off; best = f; }
  }
  return best;
}
/* At a Bigfoot (`foe`), at a place (`pt`), or just that way. Two skiers take turns, so the pair
   throw twice as fast. */
function throwBall(S, yaw, foe, pt){
  const m = S.ride.m, crew = Math.max(1, S.gunners.length), i = m.who%crew, g = gunnerSpot(S, _mg, i), v = MISSION.ballV;
  m.who++;
  if(foe || pt) yaw = Math.atan2((foe || pt).x - g.x, (foe || pt).z - g.z);
  m.face[i] = angDiff(yaw, g.yaw);
  const x = g.x + Math.sin(yaw)*0.5, y = g.y + 1.55, z = g.z + Math.cos(yaw)*0.5;
  let tx, ty, tz, t;
  if(foe){
    // lead him: aim where he'll be when the snowball gets there
    t = Math.hypot(foe.x - x, foe.z - z)/v;
    for(let i = 0; i < 2; i++){
      tx = foe.x + foe.vx*t; ty = foe.y + 1.7*foe.sc + foe.vy*t*0.6; tz = foe.z + foe.vz*t;
      t = Math.max(0.05, Math.hypot(tx - x, tz - z)/v);
    }
  }else if(pt){ tx = pt.x; ty = pt.y; tz = pt.z; t = Math.max(0.1, Math.hypot(tx - x, tz - z)/v); }
  else{
    tx = x + Math.sin(yaw)*30; tz = z + Math.cos(yaw)*30 + S.train.v*0.8; ty = groundAt(S.M, tx, tz) + 0.5; t = 30/v;
  }
  m.balls.push({ x, y, z, vx: (tx - x)/t, vy: (ty - y)/t + 0.5*MISSION.g*t, vz: (tz - z)/t, life: 3.2, foe: false, at: foe ? foe.id : 0, left: t });
  m.cool = MISSION.reload/(m.daze > 0 ? 1 : crew); m.thrown++;
  mEmit(S, 'throw', { x, y, z, who: i });
}
function stepBalls(S, dt){
  const m = S.ride.m;
  for(const b of m.balls){
    b.life -= dt;
    if(b.foe){
      // theirs: a slow lob that always arrives, unless a bark or a snowball gets it first
      b.k += dt/b.dur;
      const g = gunnerSpot(S, _mg), u = Math.min(1, b.k);
      b.x = lerp(b.x0, g.x, u); b.z = lerp(b.z0, g.z, u); b.y = lerp(b.y0, g.y + 1.4, u) + Math.sin(u*Math.PI)*4;
      if(u >= 1 && b.life > 0){ b.life = 0; m.daze = MISSION.daze; mEmit(S, 'dazed', { x: g.x, y: g.y + 1.4, z: g.z }); }
      continue;
    }
    // a snowball thrown AT someone bends a little to follow him if he changes pace on the way
    const q = b.at && b.left > 0.06 && m.foes.find(f => f.id === b.at && f.state !== 'tumble');
    if(q){
      const e = Math.min(1, dt*14), T = b.left;
      b.vx = lerp(b.vx, (q.x + q.vx*T - b.x)/T, e); b.vz = lerp(b.vz, (q.z + q.vz*T - b.z)/T, e);
      b.vy = lerp(b.vy, (q.y + 1.7*q.sc + clamp(q.vy, -6, 6)*T - b.y)/T + 0.5*MISSION.g*T, e);
      b.left -= dt;
    }
    b.vy -= MISSION.g*dt;
    b.x += b.vx*dt; b.y += b.vy*dt; b.z += b.vz*dt;
    for(const f of m.foes){
      if(f.state === 'tumble') continue;
      if(Math.hypot(b.x - f.x, b.y - (f.y + 1.7*f.sc), b.z - f.z) < 1.55*f.sc){ b.life = 0; hitFoe(S, f); break; }
    }
    if(b.life > 0) for(const q of m.balls) if(q.foe && q.life > 0 && Math.hypot(b.x - q.x, b.y - q.y, b.z - q.z) < 1.5){ b.life = q.life = 0; mEmit(S, 'splat', { x: q.x, y: q.y, z: q.z }); }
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
    if(!f.threw && near < 42 && near > -5 && f.flinch <= 0){
      f.wind = (f.wind || 0) + dt;                         // arm back: there's time to get him first
      if(f.wind > MISSION.windup){
        f.threw = true;
        m.balls.push({ foe: true, k: 0, dur: 1.15, x0: f.x, y0: f.y + 2.6*f.sc, z0: f.z, x: f.x, y: f.y + 2.6, z: f.z, life: 9 });
        mEmit(S, 'foeThrow', { x: f.x, z: f.z });
      }
    }
    if(f.u < -30) f.gone = true;
  }else if(f.state === 'run'){
    const sp = (big ? 5.2 : lerp(6.4, 10.5, missionAt(S)))*(f.flinch > 0 ? 0 : 1);
    if(f.back > 0) f.l += f.side*6*dt;
    f.l -= f.side*Math.min(sp*dt, Math.max(0, Math.abs(f.l) - 3.4));
    f.u += clamp(f.to - f.u, -10*dt, 10*dt) - (f.flinch > 0 ? 3*dt : 0);
    if(Math.abs(f.l) < 3.6 && Math.abs(f.u - f.to) < 1.5 && f.flinch <= 0){ f.state = 'leap'; f.t = 0; f.k = 0; f.y0 = f.y; f.l0 = f.l; }
  }else if(f.state === 'leap'){
    f.k = Math.min(1, f.t/0.7);
    f.l = lerp(f.l0, f.side*0.55, f.k);
    if(f.k >= 1){ f.state = 'wagon'; f.t = 0; mEmit(S, 'aboard', { x: f.x, y: f.y, z: f.z }); }
  }else if(f.state === 'wagon'){
    if(f.flinch > 0) f.t -= dt;
    if(f.t > (big ? MISSION.rummage*0.8 : MISSION.rummage)){
      f.gift = m.left.length ? m.left.splice(Math.floor(Math.random()*m.left.length), 1)[0] : null;
      f.state = 'off'; f.t = 0; f.k = 0;
      if(f.gift) mEmit(S, 'grabbed', { key: f.gift, x: f.x, y: f.y, z: f.z });
    }
  }else if(f.state === 'off'){
    f.k = f.t/0.7;
    f.l += f.side*(f.t < 0.7 ? 5 : 6.5)*dt*(f.flinch > 0 ? 0.3 : 1);
    if(f.t > 0.7) f.u -= 2.5*dt;
    if(Math.abs(f.l) > MISSION.away){
      f.gone = true;
      if(f.gift){ m.lost++; mEmit(S, 'lost', { key: f.gift, x: f.x, y: f.y, z: f.z, left: m.left.length }); }
    }
  }
}

/* one step of the ride. `inp`: steer looks round, fire (held) throws at whoever is
   nearest the middle of the view, point: { foe, pt } throws at a Bigfoot or a spot without
   turning the view at all, over: the id of whoever is under the crosshair */
function stepMission(S, inp, dt){
  const R = S.ride, m = R.m, T = S.train;
  m.t += dt;
  m.cool = Math.max(0, m.cool - dt); m.daze = Math.max(0, m.daze - dt);
  trainSpot(S, TRAIN.snowAt, 0, _ms);
  const base = _ms.yaw;
  if(inp.turn) m.aim += inp.turn;
  m.aim = angDiff(m.aim + (inp.steer || 0)*MISSION.turn*dt, 0);
  const q = missionAt(S);

  if(m.state === 'run'){
    if(R.barked) guardBark(S);
    const gang = MISSION.rushes[m.rush];
    if(gang && q > gang[0]){
      m.rush++;
      mEmit(S, 'rush', { n: gang[1] });
      for(let i = 0; i < gang[1]; i++){ spawnFoe(S, i === 0 && m.rush > 1 ? 'alpha' : 'runner'); m.n++; }
      m.next = m.t + 7;
    }
    const live = m.foes.filter(f => f.state !== 'tumble').length;
    if(m.t > m.next && T.z < TRAIN.stopZ - MISSION.calm && live < Math.round(lerp(MISSION.max0, MISSION.max1, q))){
      const r = Math.random();
      spawnFoe(S, q > 0.45 && r < 0.2 ? 'alpha' : q > 0.22 && r > 0.72 ? 'thrower' : 'runner');
      m.n++;
      m.next = m.t + lerp(MISSION.gap0, MISSION.gap1, Math.min(1, q*1.15))*(0.75 + Math.random()*0.5);
    }
    if(T.z > TRAIN.stopZ - 45 && !m.foes.some(f => f.gift)) for(const f of m.foes) if(f.state !== 'tumble'){ f.state = 'tumble'; f.t = 0.6; }      // the lights of the village scare them off
    for(const f of m.foes){ stepFoe(S, f, dt); if(!f.gone) placeFoe(S, f, dt); }
    m.foes = m.foes.filter(f => !f.gone);
    const tgt = pickFoe(S, base + m.aim, MISSION.cone);
    m.target = inp.over && m.foes.some(f => f.id === inp.over && f.state !== 'tumble') ? inp.over : tgt ? tgt.id : 0;
    // a face full of snow stops one skier. If there's a second, they carry on alone
    if(R.t > 1.6 && (m.daze <= 0 || S.gunners.length > 1) && m.cool <= 0){
      if(inp.point){
        const foe = inp.point.foe && m.foes.find(f => f.id === inp.point.foe && f.state !== 'tumble');
        if(foe || inp.point.pt) throwBall(S, base + m.aim, foe, inp.point.pt);
      }else if(inp.fire) throwBall(S, base + m.aim, tgt);
    }
    if(T.v < 0.05 && T.z > TRAIN.stopZ - 2 && !m.foes.some(f => f.gift)){
      m.state = 'unload'; m.foes = []; m.unT = -1.2;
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
        m.score = n*MISSION.perGift + m.hits*MISSION.perHit + m.saves*MISSION.perSave + (n && n === m.total ? MISSION.perfect : 0);
        m.stars = [n > 0, n >= m.total*0.75, n > 0 && n === m.total];
        S.rode = true;                                     // delivered: new presents on the pallets next time up
        mEmit(S, 'orphanage', { m });
      }
    }
  }else m.unT += dt;
  stepBalls(S, dt);
  R.barked = false;
}

export { makeMission, missionAt, trainSpot, gunnerSpot, stepMission, spawnFoe, pickFoe, guardBark };
