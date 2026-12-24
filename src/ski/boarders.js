/* Squirrels on snowboards, ripping down Squirrel Bowl. PURE (no THREE, no DOM).

   They are kinematic riders, not physics bodies: each carves S-turns about the run's
   centreline at its own speed, and through the half pipe it swings wall to wall, popping
   air off each coping. They appear uphill of a slow team so they come zipping past
   (ahead of a fast one), and ollie over obstacles -- and, mostly, over you. Mostly: one
   that doesn't jump in time is a collision. Passing close without one is a near-miss
   bonus.

   Only on trails with SIDES[].boarders > 0 (the most riding at once). */
import { clamp } from '../core/math.js';
import { SKI, SIDES, comboOf } from './tuning.js';
import { groundAt, centrePoint, runCoords, trailLen, lineAt, halfAt, zoneAt, obstaclesNear, PIPE } from './terrain.js';

const _bob = [];
const BOARD = {
  speedMin: 13, speedMax: 18,
  hopV: 5.2,               // ollie take-off, m/s
  dodge: 0.7,              // chance a rider ollies a pup or skier in its way
  hitSpeed: 4.5,           // m/s closing speed that knocks the skier down
  nearPts: 50,
};

function bEmit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }

function makeBoarders(){ return { list: [], spawnT: 1, nextId: 1 }; }

function spawnBoarder(S, side){
  const B = S.boarders, d = S.dog, k = S.skier;
  const sTeam = runCoords(side, (d.x + k.x)/2, (d.z + k.z)/2).s;
  const team = Math.hypot(d.vx + k.vx, d.vz + k.vz)/2;
  // a slow team gets passed from behind; a fast one catches riders up from in front
  const s = team < 13 ? sTeam - 45 - Math.random()*30 : sTeam + 55 + Math.random()*30;
  if(s < 20 || s > trailLen(side) - 60) return false;
  const inPipe = s > PIPE.s0 && s < PIPE.s1 && side === PIPE.side;
  B.list.push({ id: B.nextId++, side, s, lat: 0, x: 0, z: 0, y: 0, vy: 0, air: false,
    speed: BOARD.speedMin + Math.random()*(BOARD.speedMax - BOARD.speedMin),
    ph: Math.random()*Math.PI*2, amp: inPipe ? 6.6 : 6 + Math.random()*8, w: 0.45 + Math.random()*0.3,
    yaw: 0, spin: 0, spinV: 0, wobble: 0, hopCd: 0, passed: {}, hit: 0, color: Math.floor(Math.random()*5) });
  const b = B.list[B.list.length - 1];
  b.lat = b.amp*Math.sin(b.ph);
  const c = boarderPlace(b, S);
  b.y = groundAt(S.M, b.x, b.z);
  b.yaw = Math.atan2(c.dx, c.dz); b.vx = c.dx*b.speed; b.vz = c.dz*b.speed;
  return true;
}

function boarderPlace(b, S){
  const c = centrePoint(b.side, b.s);
  // round an island with the gates; never wider than the trail is here
  const h = halfAt(b.side, b.s) - 3, o = clamp(lineAt(b.side, b.s) + b.lat*(Math.abs(lineAt(b.side, b.s)) > 3 ? 0.45 : 1), -h, h);
  b.x = c.x + c.px*o; b.z = c.z + c.pz*o;
  return c;
}

function hop(b, v){
  if(b.air || b.hopCd > 0) return;
  b.air = true; b.vy = v; b.hopCd = 0.6;
  b.spinV = Math.random() < 0.5 ? (Math.random() < 0.5 ? -1 : 1)*Math.PI*2/0.9 : 0;   // a 360, sometimes
}

function stepBoarders(S, dt){
  const B = S.boarders, d = S.dog, k = S.skier;
  S.boardCrash = false;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  const zone = Math.hypot(mx, mz) < SKI.plateauR ? -1 : zoneAt(mx, mz, S.zone);
  const max = zone >= 0 ? (SIDES[zone].boarders || 0) : 0;
  B.spawnT -= dt;
  if(B.spawnT <= 0){
    B.spawnT = 2.2 + Math.random()*2;
    if(B.list.length < max) spawnBoarder(S, zone);
  }
  const run = S.run && S.run.active ? S.run : null;
  for(const b of B.list){
    const sTeam = runCoords(b.side, mx, mz).s;
    b.hopCd = Math.max(0, b.hopCd - dt);
    const inPipe = b.side === PIPE.side && b.s > PIPE.s0 + 15 && b.s < PIPE.s1 - 15;
    // carve: wall to wall in the pipe (a little past the floor, up the transition)
    const amp = inPipe ? PIPE.floor + PIPE.R*0.92 : b.amp;
    const w = inPipe ? 0.95 : b.w;
    b.ph += dt*w*(b.hit > 0 ? 0.3 : 1);
    const lat0 = b.lat;
    b.lat += (amp*Math.sin(b.ph) - b.lat)*Math.min(1, dt*4);
    b.s += b.speed*dt*(b.hit > 0 ? 0.5 : 1);
    const ox = b.x, oz = b.z;
    const c = boarderPlace(b, S);
    const vx = (b.x - ox)/Math.max(dt, 1e-4), vz = (b.z - oz)/Math.max(dt, 1e-4);
    b.vx = vx; b.vz = vz;
    if(Math.hypot(vx, vz) > 0.5) b.yaw = Math.atan2(vx, vz);
    b.carve = (b.lat - lat0)/Math.max(dt, 1e-4);
    // vertical: ride the snow; ollies and the pipe's copings send it up
    const g = groundAt(S.M, b.x, b.z);
    if(b.air){
      b.vy -= SKI.g*dt; b.y += b.vy*dt;
      b.spin += b.spinV*dt;
      if(b.y <= g){ b.y = g; b.air = false; b.spin = 0; b.spinV = 0; }
    }else{
      const gv = (g - b.y)/Math.max(dt, 1e-4);
      if(inPipe && Math.abs(b.lat) > PIPE.floor + PIPE.R*0.8 && gv > 3){ b.y = g; hop(b, 6.5); }
      else if(b.y > 0 && gv < -6 && b.y - g > 0.25){ b.air = true; b.vy = Math.max(-2, (b.vy || 0)); }
      else b.y = g;
    }
    // ollie over anything in the line ahead
    obstaclesNear(S.M, b.x + Math.sin(b.yaw)*3, b.z + Math.cos(b.yaw)*3, 2, _bob);
    for(const o of _bob) if(Math.hypot(o.x - b.x, o.z - b.z) < o.r + 3.5 && o.h < 1.8) hop(b, BOARD.hopV);
    // pup and skier in the way: usually they jump you
    for(const who of ['dog', 'skier']){
      const p = who === 'dog' ? d : k;
      const dx = p.x - b.x, dz = p.z - b.z, dist = Math.hypot(dx, dz);
      const ahead = (dx*Math.sin(b.yaw) + dz*Math.cos(b.yaw)) > 0;
      if(ahead && dist < 5 && !b.air && b.decided !== who){
        b.decided = who;
        if(Math.random() < BOARD.dodge) hop(b, BOARD.hopV);
      }
      if(!ahead && dist > 6 && b.decided === who) b.decided = null;
      const clear = b.air && b.y - p.y > 0.7;
      if(dist < (who === 'dog' ? 0.8 : 1.0) && !clear && b.hit <= 0){
        b.hit = 1.2; b.wobble = 1;
        const rel = Math.hypot(b.vx - p.vx, b.vz - p.vz);
        if(who === 'skier'){
          if(rel > BOARD.hitSpeed && k.state === 'ski' && !(S.mods.helmet > 0)) S.boardCrash = true;
          else bEmit(S, 'thump', { x: k.x, z: k.z });
        }else{
          d.stunT = Math.max(d.stunT, 0.5);
          bEmit(S, 'dogbonk', { x: d.x, z: d.z });
        }
        bEmit(S, 'boardhit', { x: b.x, z: b.z, who });
      }
      // a close pass with no harm done
      if(who === 'skier' && !b.passed.skier && dist < 3 && b.hit <= 0 && Math.abs(b.s - sTeam) < 4 && k.state === 'ski'){
        const along = dx*Math.sin(b.yaw) + dz*Math.cos(b.yaw);
        if(along < -0.5){
          b.passed.skier = true;
          if(run){ run.streak++; run.best = Math.max(run.best, run.streak); }
          const pts = BOARD.nearPts*comboOf(run);
          if(run) run.score += pts;
          bEmit(S, 'nearmiss', { x: b.x, z: b.z, pts: run ? pts : 0, air: b.air });
        }
      }
    }
    b.hit = Math.max(0, b.hit - dt);
    b.wobble = Math.max(0, b.wobble - dt);
  }
  for(let i = B.list.length - 1; i >= 0; i--){
    const b = B.list[i], sTeam = runCoords(b.side, mx, mz).s;
    if(b.s > sTeam + 160 || b.s < sTeam - 140 || b.s > trailLen(b.side) - 25) B.list.splice(i, 1);
  }
}

function resetBoarders(S){ S.boarders.list.length = 0; S.boarders.spawnT = 1; }

export { makeBoarders, stepBoarders, resetBoarders, BOARD };
