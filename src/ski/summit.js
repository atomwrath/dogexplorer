/* The people at the top of the mountain. Skiers potter about the summit on their own: glide
   somewhere, carve a lazy turn, stop for a breather, set off again, keeping out of the way
   of the hut, the pallets, each other and your pup. BARK near one and they pull up and wave
   the pup over; run up to them while they wait and they're on your leash. PURE. */
import { clamp } from '../core/math.js';
import { SKI, FOLK } from './tuning.js';
import { angDiff, groundAt, obstaclesNear } from './terrain.js';

const _fo = [];
function pickGoal(f){
  const a = Math.random()*Math.PI*2, r = FOLK.r0 + Math.sqrt(Math.random())*(FOLK.r1 - FOLK.r0);
  f.gx = Math.sin(a)*r; f.gz = Math.cos(a)*r; f.goalT = 14;
}
/* one per M.hitch entry, so S.hitched indexes both; the sled is in the list but never moves */
function makeFolk(S){
  return S.M.hitch.map((h, i) => {
    const f = { i, kind: h.kind, jacket: h.jacket, x: h.x, z: h.z, y: groundAt(S.M, h.x, h.z), yaw: h.yaw || 0,
      speed: 0, yawRate: 0, state: h.kind === 'ski' ? 'roam' : 'still', t: 0, gx: 0, gz: 0, goalT: 0,
      cruise: 2.3 + (i*0.37)%1.3, wv: i*1.7 };
    if(h.kind === 'ski') pickGoal(f);
    return f;
  });
}
/* the pup barked: the nearest skier in earshot stops for it */
function hailFolk(S){
  const d = S.dog;
  let best = null, bd = FOLK.hear;
  for(const f of S.folk){
    if(f.kind !== 'ski' || S.hitched === f.i) continue;
    const q = Math.hypot(f.x - d.x, f.z - d.z);
    if(q < bd){ bd = q; best = f; }
  }
  for(const f of S.folk) if(f !== best && f.state === 'hail'){ f.state = 'roam'; pickGoal(f); }     // changed its mind
  if(best){ best.state = 'hail'; best.t = 0; }
  return best;
}
function stepFolk(S, dt){
  const d = S.dog;
  for(const f of S.folk){
    if(f.kind !== 'ski' || S.hitched === f.i) continue;
    f.t += dt;
    let want = 0, turn = 0;
    const away = Math.hypot(d.x - f.x, d.z - f.z);
    if(f.state === 'hail'){
      turn = clamp(angDiff(Math.atan2(d.x - f.x, d.z - f.z), f.yaw)*2.5, -2, 2);
      if(f.t > FOLK.patience && away > 5){ f.state = 'roam'; pickGoal(f); }
    }else if(f.state === 'rest'){
      if(f.t > f.restT){ f.state = 'roam'; f.t = 0; pickGoal(f); }
    }else{
      f.goalT -= dt;
      const gd = Math.hypot(f.gx - f.x, f.gz - f.z);
      if(gd < 3.5 || f.goalT < 0){
        if(Math.random() < 0.45){ f.state = 'rest'; f.t = 0; f.restT = 2 + Math.random()*5; }
        else pickGoal(f);
      }
      want = f.cruise;
      f.wv += dt*0.9;
      // towards the goal in lazy S-turns, bending round anything in the way
      let sx = (f.gx - f.x)/(gd || 1), sz = (f.gz - f.z)/(gd || 1);
      const shy = (x, z, r, k) => {
        const dx = f.x - x, dz = f.z - z, q = Math.hypot(dx, dz) || 1e-3, gap = q - r;
        if(gap > 5) return;
        const w = k*(1 - Math.max(0, gap)/5);
        // away from it, and round it on whichever side the goal is
        const side = Math.sign(dx*(f.gz - f.z) - dz*(f.gx - f.x)) || 1;
        sx += (dx/q + side*-dz/q*-0.8)*w; sz += (dz/q + side*dx/q*-0.8)*w;
      };
      for(const o of obstaclesNear(S.M, f.x, f.z, 6, _fo)) shy(o.x, o.z, o.r + 0.4, 1.8);
      for(const o of S.folk) if(o !== f && S.hitched !== o.i) shy(o.x, o.z, 0.9, 1.3);
      shy(d.x, d.z, 0.7, 1.5);
      turn = clamp(angDiff(Math.atan2(sx, sz), f.yaw)*1.8 + Math.sin(f.wv)*0.55, -1.5, 1.5);
    }
    f.speed += clamp(want - f.speed, -4.5*dt, 1.6*dt);
    f.yawRate += (turn - f.yawRate)*Math.min(1, dt*4);
    f.yaw += f.yawRate*dt;
    f.x += Math.sin(f.yaw)*f.speed*dt; f.z += Math.cos(f.yaw)*f.speed*dt;
    // nothing solid is ever skied through
    for(const o of obstaclesNear(S.M, f.x, f.z, 1, _fo)){
      const q = Math.hypot(f.x - o.x, f.z - o.z) || 1e-3, min = o.r + 0.45;
      if(q < min){ f.x = o.x + (f.x - o.x)/q*min; f.z = o.z + (f.z - o.z)/q*min; }
    }
    const r = Math.hypot(f.x, f.z), lim = SKI.plateauR - 5;
    if(r > lim){ f.x *= lim/r; f.z *= lim/r; if(f.state === 'roam') pickGoal(f); }
    f.y = groundAt(S.M, f.x, f.z);
  }
}

export { makeFolk, stepFolk, hailFolk };
