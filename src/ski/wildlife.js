/* The mountain's locals: rabbits, squirrels, deer -- things to CHASE -- and wolves and
   Bigfoot, which chase YOU. PURE like sim.js (no THREE, no DOM); ski-fauna.js draws them.

   Critters wait beside a tree, rock or bush near the trail ahead (SIDES[].fauna) until the
   pup gets close, then bolt DOWN THE TRAIL: through the next two or three slalom gates, dead
   centre, and then a sudden dart off into the trees. While a running critter is dead ahead
   of the pup, the pup gets a TURBO (S.chaseMul, read by stepDog), and gates it leads you
   through score double -- so the chase IS the racing line, right up until it darts off and
   you have to decide not to follow. Catch one first (a friendly tag) for points.

   Wolves (Wolf's Drop only) are aimed: one sets off across the slope towards where the
   middle of your leash WILL be in a couple of seconds. If it reaches the leash it bites on
   and yanks the skier sideways; hold on long enough and the skier goes down. A bark scares
   it off -- before it gets there, or while it's hanging on. */
import { clamp, lerp } from '../core/math.js';
import { SKI, SIDES, TRAILS, END, WILD, VILLAGE, LIFT, comboOf } from './tuning.js';
import { groundAt, obstaclesNear, zoneAt, angDiff, centrePoint, runCoords, linePoint, trailLen } from './terrain.js';

const _wob = [];

/* Where down a trail this descent's wolves (or Bigfoots) wait: 1..max trigger distances, at
   least `gap` apart, so a straight run meets each once. */
function ambushPlan(key, gap, from, tail){
  const i = SIDES.findIndex(q => q[key] > 0);
  if(i < 0) return [];
  const n = 1 + Math.floor(Math.random()*SIDES[i][key]), end = trailLen(i) - tail;
  const plan = [];
  for(let tries = 0; plan.length < n && tries < 80; tries++){
    const at = from + Math.random()*(end - from);
    if(plan.every(q => Math.abs(q - at) > gap)) plan.push(at);
  }
  return plan.sort((a, b) => a - b);
}
function wolfPlan(){ return ambushPlan('wolves', 140, 80, 150); }
/* never fewer than two out the back: it's what you went there for */
function bigfootPlan(){
  let p = ambushPlan('bigfoots', WILD.bigGap, 200, 420);
  for(let t = 0; p.length < 2 && t < 20; t++) p = ambushPlan('bigfoots', WILD.bigGap, 200, 420);
  return p;
}
function makeWild(){ return { list: [], balls: [], spawnT: 0.6, wolfPlan: wolfPlan(), bigPlan: bigfootPlan(), nextId: 1, endNext: WILD.endFirst, endN: 0 }; }
function resetWild(S){
  const W = S.wild;
  W.list.length = 0; W.balls.length = 0; W.spawnT = 0.6; W.wolfPlan = wolfPlan(); W.bigPlan = bigfootPlan();
  S.chaseMul = 1; S.chasing = null; S.wolfCrash = false; S.toss = null; S.tossCrash = false; S.tossLift = false;
  W.endNext = WILD.endFirst; W.endN = 0;
}
function wEmit(S, type, extra){ S.events.push(Object.assign({ type }, extra || {})); }

function blocked(S, x, z, r){
  obstaclesNear(S.M, x, z, r, _wob);
  for(const o of _wob) if(Math.hypot(o.x - x, o.z - z) < o.r + r) return true;
  return false;
}
function dogDir(d){
  const sp = Math.hypot(d.vx, d.vz);
  return sp > 1.5 ? [d.vx/sp, d.vz/sp] : [Math.sin(d.yaw), Math.cos(d.yaw)];
}
function zoneOf(S, x, z){ return Math.hypot(x, z) < SKI.plateauR ? -1 : zoneAt(x, z, S.zone); }

function spawnCritter(S, kind, zone){
  const d = S.dog, W = S.wild;
  for(let t = 0; t < 8; t++){
    let x, z;
    if(zone < 0){
      const a = Math.random()*Math.PI*2, r = 18 + Math.random()*(SKI.plateauR - 26);
      x = Math.sin(a)*r; z = Math.cos(a)*r;
      if(Math.hypot(x - d.x, z - d.z) < 22) continue;
    }
    /* Tuck it in beside a tree, rock or bush down the trail, on the side facing you, so it's
       standing there in plain sight when you come round the bend -- not loitering in open
       snow. Prefers cover at the trail's edge; with none ahead it waits for some. */
    let yaw = Math.random()*Math.PI*2, by = null;
    if(zone >= 0){
      const me = runCoords(zone, d.x, d.z);
      if(me.dist > me.half + 25 || me.s > trailLen(zone) - 160) return false;
      const c = centrePoint(zone, me.s + 44);
      obstaclesNear(S.M, c.x, c.z, 36, _wob);
      const cand = [];
      for(const o of _wob){
        if(o.kind !== 'tree' && o.kind !== 'rock' && o.kind !== 'snowman' && o.kind !== 'bush') continue;
        const rc = runCoords(zone, o.x, o.z), away = Math.hypot(o.x - d.x, o.z - d.z);
        if(rc.s < me.s + 18 || away < 22 || away > 64 || rc.dist > rc.half + 9) continue;
        if(W.list.some(q => q.by === o)) continue;
        cand.push({ o, lat: rc.dist });
      }
      cand.sort((p, q) => p.lat - q.lat);
      if(cand.length) by = cand[Math.floor(Math.random()*Math.min(4, cand.length))].o;
      if(!by) return false;                    // no cover ahead: wait for some
    }
    if(by){
      const lx = d.x - by.x, lz = d.z - by.z, ln = Math.hypot(lx, lz) || 1;
      const side = (Math.random() < 0.5 ? -1 : 1)*0.6;
      const ux = lx/ln*Math.cos(side) - lz/ln*Math.sin(side), uz = lz/ln*Math.cos(side) + lx/ln*Math.sin(side);
      x = by.x + ux*(by.r + 0.7); z = by.z + uz*(by.r + 0.7);
      yaw = Math.atan2(-uz, ux) + (Math.random() - 0.5);          // side-on to you, browsing
    }
    if(blocked(S, x, z, 0.35)) continue;
    W.list.push({ id: W.nextId++, kind, x, z, y: groundAt(S.M, x, z), vx: 0, vz: 0,
      yaw, state: 'idle', t: 0, wanderT: 1e9, wsp: 0, sp: 0, tree: null, chased: false, by });
    return true;
  }
  return false;
}

/* The getaway: the next two or three gates down the trail from where it stands (in the
   backcountry, which has none, points along the path), then off to one side. */
function planRoute(S, a){
  const zone = a.home != null ? a.home : zoneOf(S, a.x, a.z);
  a.zone = zone; a.route = []; a.leg = 0;
  if(zone < 0) return;
  const s0 = runCoords(zone, a.x, a.z).s, n = 3;
  if(SIDES[zone].gateGap){
    const next = S.M.gates.filter(g => g.side === zone && g.s > s0 + 6).sort((p, q) => p.s - q.s).slice(0, n);
    for(const g of next) a.route.push({ x: g.cx, z: g.cz, gate: g.id });
  }else for(let i = 1; i <= n; i++){
    const c = linePoint(zone, s0 + i*42, (i%2 ? 1 : -1)*2);
    a.route.push({ x: c.x, z: c.z });
  }
}
/* the gates are done: pick a side and go. Squirrels pick a tree. */
function dartOff(S, a){
  a.state = 'dart'; a.t = 0;
  const rc = runCoords(a.zone, a.x, a.z), c = centrePoint(a.zone, rc.s);
  const side = Math.abs(rc.lat) > 3 ? Math.sign(rc.lat) : (Math.random() < 0.5 ? -1 : 1);
  a.dx = c.px*side*0.92 + c.dx*0.4; a.dz = c.pz*side*0.92 + c.dz*0.4;
  const L = Math.hypot(a.dx, a.dz); a.dx /= L; a.dz /= L;
  a.tree = null;
  if(WILD[a.kind].treeRun){
    let bd = 1e9;
    obstaclesNear(S.M, a.x + a.dx*22, a.z + a.dz*22, 22, _wob);
    for(const o of _wob){
      if(o.kind !== 'tree') continue;
      const tx = o.x - a.x, tz = o.z - a.z, td = Math.hypot(tx, tz);
      if((tx*a.dx + tz*a.dz)/td > 0.6 && td < bd){ bd = td; a.tree = o; }
    }
  }
  wEmit(S, 'dart', { kind: a.kind, x: a.x, z: a.z });
}

function spawnWolf(S){
  const d = S.dog, k = S.skier, W = S.wild;
  const [ux, uz] = dogDir(d);
  const lead = 2.6, spd = WILD.wolf.speed;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  const v = Math.max(4, Math.hypot(d.vx, d.vz));
  const tx = mx + ux*v*lead, tz = mz + uz*v*lead;
  const side = Math.random() < 0.5 ? -1 : 1;
  const x = tx + uz*side*spd*lead, z = tz - ux*side*spd*lead;
  if(Math.hypot(x, z) > SKI.worldR - 20) return false;
  W.list.push({ id: W.nextId++, kind: 'wolf', x, z, y: groundAt(S.M, x, z),
    vx: 0, vz: 0, yaw: Math.atan2(tx - x, tz - z), state: 'cross', t: 0, sp: spd, homing: true, u: 0.5 });
  wEmit(S, 'wolf', { x, z });
  return true;
}

/* distance from point to segment, and where along it (0 = a, 1 = b) */
function segDist(px, pz, ax, az, bx, bz){
  const vx = bx - ax, vz = bz - az;
  const L2 = vx*vx + vz*vz || 1;
  const u = clamp(((px - ax)*vx + (pz - az)*vz)/L2, 0, 1);
  return [Math.hypot(ax + vx*u - px, az + vz*u - pz), u];
}

function moveCritter(S, a, dirx, dirz, want, accel, dt){
  a.sp += clamp(want - a.sp, -accel*dt, accel*dt);
  a.vx = dirx*a.sp; a.vz = dirz*a.sp;
  a.x += a.vx*dt; a.z += a.vz*dt;
  if(a.sp > 0.1) a.yaw = Math.atan2(dirx, dirz);
  if(a.kind !== 'wolf'){
    obstaclesNear(S.M, a.x, a.z, 0.5, _wob);
    for(const o of _wob){
      const dx = a.x - o.x, dz = a.z - o.z, dd = Math.hypot(dx, dz), min = o.r + 0.4;
      if(dd < min && dd > 1e-4){ a.x = o.x + dx/dd*min; a.z = o.z + dz/dd*min; }
    }
    // summit critters stay inside the fence
    if(a.home === -1){
      const r = Math.hypot(a.x, a.z);
      if(r > SKI.plateauR - 3){ a.x *= (SKI.plateauR - 3)/r; a.z *= (SKI.plateauR - 3)/r; }
    }
  }
  const r = Math.hypot(a.x, a.z), lim = SKI.worldR - 5;
  if(r > lim && a.z < VILLAGE.endless.z - 30){ a.x *= lim/r; a.z *= lim/r; }
  a.y = groundAt(S.M, a.x, a.z);
}

function stepWild(S, inp, dt){
  const W = S.wild, d = S.dog, k = S.skier, L = S.leash;
  const barked = !!inp.bark && S.barkCd > SKI.barkCooldown - 1e-6;
  const zone = zoneOf(S, d.x, d.z);
  const run = S.run && S.run.active ? S.run : null;
  S.chaseMul = 1; S.chasing = null; S.wolfCrash = false;

  // ---- spawning
  W.spawnT -= dt;
  if(W.spawnT <= 0){
    W.spawnT = WILD.spawnEvery;
    let near = 0;
    for(const a of W.list) if(a.kind !== 'wolf' && a.kind !== 'bigfoot' && a.state !== 'gone') near++;
    if(near < WILD.maxNear){
      const kinds = zone < 0 ? WILD.summit : SIDES[zone].fauna;
      const kind = kinds[Math.floor(Math.random()*kinds.length)];
      if(spawnCritter(S, kind, zone)) W.list[W.list.length - 1].home = zone;
    }
  }
  // wolves and Bigfoot: only on the trail that has them, sprung by how far down it you are
  const ambush = (plan, kind, spawn) => {
    if(!plan.length) return;
    const at = runCoords(zone, (d.x + k.x)/2, (d.z + k.z)/2).s;
    if(at < plan[0]) return;
    const busy = W.list.some(a => a.kind === kind);
    if(!busy && (L.attached || (S.mode === 'solo' && kind === 'bigfoot')) && k.state === 'ski' && d.speed > 4 && spawn(S)) plan.shift();
    else if(at > plan[0] + 120) plan.shift();                  // missed its moment: skip it
  };
  if(zone >= 0 && SIDES[zone].wolves > 0) ambush(W.wolfPlan, 'wolf', spawnWolf);
  if(zone >= 0 && SIDES[zone].bigfoots > 0) ambush(W.bigPlan, 'bigfoot', spawnBigfoot);
  /* The endless valley: there's always another one. Each waits a bit less far on than the last,
     and the further down you are the more of them can be after you at once. */
  if(zone === END && S.run && S.run.endless){
    const at = runCoords(END, d.x, d.z).s;
    const max = Math.min(WILD.endMaxAtOnce, 1 + Math.floor((at - S.run.s0)/650));
    if(at > W.endNext && k.state === 'ski'){
      if(W.list.filter(a => a.kind === 'bigfoot' && a.state !== 'leave').length < max && spawnBigfoot(S)){
        W.endN++; S.run.bigfoots++;
        W.endNext = at + Math.max(WILD.endGapMin, WILD.endGap0*Math.pow(WILD.endShrink, W.endN))*(0.8 + Math.random()*0.4);
      }
    }
  }

  // ---- everyone
  let bestTurbo = 1;
  for(const a of W.list){
    a.t += dt;
    const dx = a.x - d.x, dz = a.z - d.z;
    const dd = Math.hypot(dx, dz);
    if(a.kind === 'wolf'){ stepWolf(S, a, dt, barked, dd, run); continue; }
    if(a.kind === 'bigfoot'){ stepBigfoot(S, a, dt, barked, run); continue; }
    const st = WILD[a.kind];
    if(a.state === 'idle'){
      // standing by its tree or rock, glancing about, until the pup gets too close
      a.vx = a.vz = 0; a.sp = 0;
      a.yaw += Math.sin(a.t*0.9 + a.id)*0.35*dt;
      a.y = groundAt(S.M, a.x, a.z);
      const dk = Math.hypot(a.x - k.x, a.z - k.z);
      if(dd < Math.max(st.flee, 8 + d.speed*1.25)*(d.sprinting ? 1.15 : 1) || dk < st.flee*0.5 || (barked && dd < 32)){
        a.state = 'flee'; a.t = 0; a.lead = lerp(WILD.lead[0], WILD.lead[1], Math.random());
        a.sp = d.speed*0.8;                              // off like a shot
        if(!a.route) planRoute(S, a);
        wEmit(S, 'spook', { kind: a.kind, x: a.x, z: a.z });
      }
    }else if(a.state === 'flee'){
      if(!a.route) planRoute(S, a);
      const wp = a.route[a.leg];
      let ux, uz;
      if(wp){
        // through the middle of the next gate
        const tx = wp.x - a.x, tz = wp.z - a.z, td = Math.hypot(tx, tz) || 1;
        let ang = Math.atan2(tx, tz);
        if(a.kind === 'rabbit' && td > 9) ang += Math.sin(a.t*4.5 + a.id)*0.5;    // zig-zag, straightening for the gate
        ux = Math.sin(ang); uz = Math.cos(ang);
        if(td < 1.6){
          a.leg++;
          wEmit(S, 'thread', { kind: a.kind, x: a.x, z: a.z, gate: wp.gate });
          if(a.leg >= a.route.length){ dartOff(S, a); continue; }
        }
      }else{
        // nowhere to thread (the summit, the last of the gates): away from the pup, bent
        // toward where the pup is going, so the chase stays on screen
        const [gx, gz] = dogDir(d);
        let ang = Math.atan2(dx/(dd || 1) + gx*1.2, dz/(dd || 1) + gz*1.2);
        ang += a.kind === 'rabbit' ? Math.sin(a.t*4.5 + a.id)*0.75 : Math.sin(a.t*0.7 + a.id)*0.3;
        ux = Math.sin(ang); uz = Math.cos(ang);
        if(a.zone >= 0 && a.t > 4){ dartOff(S, a); continue; }
      }
      /* The chase has two halves. First it has the legs of you: it keeps leadGap metres in front
         whatever you do, even if you came past it at a gallop. Then it tires, and it's won by
         having held the line, and sprinting. Well ahead, it eases off and waits for you. */
      const dsp = Math.hypot(d.vx, d.vz);
      const hot = Math.min(st.top, Math.max(st.speed, dsp*0.93)), easy = Math.min(hot, dsp*0.75);
      const want = dd > WILD.teaseFar ? easy : (dd < WILD.teaseNear ? hot : lerp(hot, easy, (dd - WILD.teaseNear)/(WILD.teaseFar - WILD.teaseNear)));
      const [hx, hz] = dogDir(d), ahead = dx*hx + dz*hz;
      const fresh = a.t < (a.lead || 0), chased = zone >= 0 && dd < 45;
      const pace = !chased || dd > WILD.teaseFar + 4 ? want : fresh ? clamp(dsp + (WILD.leadGap - ahead)*1.6, st.speed, Math.max(st.top, dsp + 9)) : Math.min(st.top, Math.max(st.speed, dsp*WILD.tire));
      moveCritter(S, a, ux, uz, pace, fresh ? 45 : 14, dt);
      if(dd > 70 && a.t > 4){ a.state = 'idle'; a.sp = 0; }
    }else if(a.state === 'dart'){
      let ux = a.dx, uz = a.dz;
      if(a.tree){
        const tx = a.tree.x - a.x, tz = a.tree.z - a.z, td = Math.hypot(tx, tz);
        if(td < a.tree.r + 0.7){ a.state = 'treed'; a.t = 0; continue; }
        ux = tx/td; uz = tz/td;
      }
      moveCritter(S, a, ux, uz, st.top*1.15, 30, dt);
      if(a.t > 5 || (q => q.dist > q.half + 34)(runCoords(a.zone, a.x, a.z))){ a.state = 'gone'; a.t = 0; }
    }else if(a.state === 'gone'){
      continue;
    }else if(a.state === 'caught' || a.state === 'treed'){
      continue;
    }
    // tag!
    if((a.state === 'idle' || a.state === 'flee' || a.state === 'dart') && !d.locked && dd < st.catchR + (d.air ? 0.4 : 0)){
      a.state = 'caught'; a.t = 0;
      d.stamina = SKI.staminaMax;                        // that perks a pup up: a full sprint
      if(run){ run.critters = (run.critters || 0) + 1; run.streak += 2; run.best = Math.max(run.best, run.streak); }
      const pts = Math.round(st.pts*comboOf(run)*(S.mods.wax > 0 ? 2 : 1));
      if(run) run.score += pts;
      S.stats.critters = (S.stats.critters || 0) + 1;
      wEmit(S, 'catch', { kind: a.kind, x: a.x, z: a.z, pts: run ? pts : 0 });
      continue;
    }
    // the chase: a fleeing critter dead ahead lights the pup's afterburners
    if(a.state === 'flee' && d.running && dd < 26 && dd > 0.4){
      const off = Math.abs(angDiff(Math.atan2(dx, dz), d.yaw));
      if(off < 0.6 && st.turbo > bestTurbo){
        bestTurbo = st.turbo; S.chasing = a.id;
        if(!a.chased){ a.chased = true; wEmit(S, 'chase', { kind: a.kind, x: a.x, z: a.z }); }
      }
    }
  }
  S.chaseMul = bestTurbo;
  stepSnowballs(S, dt, barked);
  // tidy up
  for(let i = W.list.length - 1; i >= 0; i--){
    const a = W.list[i];
    const far = Math.hypot(a.x - d.x, a.z - d.z);
    const done = ((a.state === 'caught' || a.state === 'treed') && a.t > 1.3) ||
                 a.state === 'gone' ||
                 (a.kind === 'wolf' && (a.t > 14 || (a.state === 'leave' && far > 80))) ||
                 (a.kind === 'bigfoot' && a.state === 'leave' && (far > 90 || a.t > 12)) ||
                 far > 230;
    if(done) W.list.splice(i, 1);
  }
}

function stepWolf(S, a, dt, barked, dd, run){
  const d = S.dog, k = S.skier, L = S.leash;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  if(a.state === 'cross' && (!L.attached || k.state !== 'ski')){ a.state = 'leave'; a.t = 0; return; }     // no leash to go for
  if(a.state === 'cross'){
    // home on where the leash is going to be, until it's committed to the pass
    const dm = Math.hypot(mx - a.x, mz - a.z);
    if(a.homing){
      const lead = clamp(dm/a.sp, 0, 2);
      const ax = mx + (d.vx + k.vx)/2*lead, az = mz + (d.vz + k.vz)/2*lead;
      const want = Math.atan2(ax - a.x, az - a.z);
      a.yaw += clamp(angDiff(want, a.yaw), -3*dt, 3*dt);
      if(dm < 2.5) a.homing = false;                // committed: no swerving after a miss
    }
    // a wolf is always quicker than the team it's hunting, or it could never reach a leash
    const pair = Math.hypot(d.vx + k.vx, d.vz + k.vz)/2;
    moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), Math.max(WILD.wolf.speed, pair*1.35), 20, dt);
    if(barked && dd < 24){
      a.state = 'leave'; a.t = 0;
      if(run) run.score += WILD.scarePts/2;
      wEmit(S, 'wolfscared', { x: a.x, z: a.z, pts: run ? WILD.scarePts/2 : 0, grabbed: false });
      return;
    }
    if(L.attached && k.state === 'ski'){
      const [dist, u] = segDist(a.x, a.z, k.x, k.z, d.x, d.z);
      if(dist < WILD.wolfReach && u > 0.08 && u < 0.92){
        a.state = 'grab'; a.t = 0; a.u = u;
        a.gx = Math.sin(a.yaw); a.gz = Math.cos(a.yaw);
        wEmit(S, 'wolfgrab', { x: a.x, z: a.z });
      }
    }
  }else if(a.state === 'grab'){
    if(!L.attached || k.state !== 'ski'){ a.state = 'leave'; a.t = 0; return; }
    // jaws on the leash: ride along with it, dragging the skier off sideways
    a.x = k.x + (d.x - k.x)*a.u; a.z = k.z + (d.z - k.z)*a.u;
    a.y = groundAt(S.M, a.x, a.z);
    a.yaw = Math.atan2(a.gx, a.gz);
    k.vx += a.gx*13*dt; k.vz += a.gz*13*dt;
    k.yaw += Math.sin(a.t*22)*0.9*dt;
    k.wobble += dt*8;
    if(barked){
      a.state = 'leave'; a.t = 0;
      if(run) run.score += WILD.scarePts;
      wEmit(S, 'wolfscared', { x: a.x, z: a.z, pts: run ? WILD.scarePts : 0, grabbed: true });
      return;
    }
    if(a.t > WILD.wolfGrab){ a.state = 'leave'; a.t = 0; S.wolfCrash = true; }
  }else if(a.state === 'leave'){
    const dx = a.x - d.x, dz = a.z - d.z, n = Math.hypot(dx, dz) || 1;
    a.yaw += clamp(angDiff(Math.atan2(dx/n, dz/n), a.yaw), -4*dt, 4*dt);
    moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), WILD.wolf.speed*1.1, 20, dt);
  }
}

/* ================================================================== BIGFOOT
   The backcountry is his. He waits in the trees beside the trail (two or three of him per
   descent), then comes for the team. Catch the leash and he plants his feet, swings pup and
   skier round and round on it like a hammer thrower, and hurls the lot down the mountain --
   the pup lands on its feet, the skier rather less so. A bark makes him flinch (covers his
   ears) for a moment; sprint, hit a boost pad or dodge, since he turns like a fridge. */
function spawnBigfoot(S){
  const d = S.dog, k = S.skier, W = S.wild;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  const zone = zoneOf(S, mx, mz);
  if(zone < 0) return false;
  const me = runCoords(zone, mx, mz);
  if(me.dist > 90 || me.s > trailLen(zone) - 330) return false;
  // in the trees at the trail's edge, level with where the team will be in a few seconds
  const c = centrePoint(zone, me.s + 58), side = Math.random() < 0.5 ? -1 : 1, off = side*(me.half + 9);
  const x = c.x + c.px*off, z = c.z + c.pz*off;
  W.list.push({ id: W.nextId++, kind: 'bigfoot', x, z, y: groundAt(S.M, x, z), vx: 0, vz: 0,
    yaw: Math.atan2(mx - x, mz - z), state: 'lurk', t: 0, sp: 0, chaseT: 0, wind: 0, nextBall: 1.4 + Math.random() });
  wEmit(S, 'bigfootSeen', { x, z });
  return true;
}
function stepBigfoot(S, a, dt, barked, run){
  const d = S.dog, k = S.skier, L = S.leash;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  const dm = Math.hypot(mx - a.x, mz - a.z), apart = S.mode !== 'solo' && !(L.attached && k.state === 'ski');
  if(a.state === 'lurk'){
    a.yaw = Math.atan2(mx - a.x, mz - a.z);
    moveCritter(S, a, 0, 0, 0, 10, dt);
    if(dm < WILD.bigNotice || a.t > 5){ a.state = 'chase'; a.t = 0; wEmit(S, 'bigfoot', { x: a.x, z: a.z }); }
  }else if(a.state === 'taunt'){
    /* Your skier's in a heap (or off down the hill without you). No sport in that: he keeps his
       distance, beats his chest, and pelts the pup on its way back to them. A bark sees him off.
       Once you're clipped together again you get a moment's start, and then he's after you. */
    a.back = apart ? 0 : (a.back || 0) + dt;
    if(barked && dm < 34 || a.t > WILD.tauntFor){ a.state = 'leave'; a.t = 0; a.wind = 0; wEmit(S, 'bigquit', { x: a.x, z: a.z, barked }); return; }
    if(a.back > WILD.tauntBack){ a.state = 'chase'; a.t = 0; a.chaseT = Math.max(a.chaseT, WILD.bigChase - 6); a.nextBall = 1.5; wEmit(S, 'bigagain', { x: a.x, z: a.z }); return; }
    // too near either of them and he gives ground; too far and he comes along
    const nk = Math.hypot(k.x - a.x, k.z - a.z), nd = Math.hypot(d.x - a.x, d.z - a.z), n = nd < nk ? d : k, q = Math.min(nd, nk);
    const go = q < WILD.tauntOff ? -1 : nk > WILD.tauntOff + 9 ? 1 : 0, at = go > 0 ? k : n;
    if(go){ const l = Math.hypot(at.x - a.x, at.z - a.z) || 1; moveCritter(S, a, (at.x - a.x)/l*go, (at.z - a.z)/l*go, go < 0 ? 6 : 11, 30, dt); }
    else moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), 0, 30, dt);
    a.yaw = Math.atan2(d.x - a.x, d.z - a.z);
    windUp(S, a, dt, !d.locked && d.stunT <= 0 && a.back <= 0, d);
  }else if(a.state === 'chase' || a.state === 'stun'){
    if(apart && a.state === 'chase' && !S.toss){ a.state = 'taunt'; a.t = 0; a.back = 0; a.wind = 0; a.nextBall = 1.6; wEmit(S, 'bigtaunt', { x: a.x, z: a.z }); return; }
    a.chaseT += dt;
    if(a.state === 'stun'){
      moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), 0, 30, dt);
      if(a.t > WILD.bigStun){ a.state = 'chase'; a.t = 0; }
    }else{
      const lead = clamp(dm/14, 0, 1.2);
      const ax = mx + (d.vx + k.vx)/2*lead, az = mz + (d.vz + k.vz)/2*lead;
      a.yaw += clamp(angDiff(Math.atan2(ax - a.x, az - a.z), a.yaw), -WILD.bigTurn*dt, WILD.bigTurn*dt);
      const pair = Math.hypot(d.vx + k.vx, d.vz + k.vz)/2;
      // right on top of someone who's stopped: slow down and turn, or he orbits them for ever
      const slow = pair < 4 && dm < 14 ? Math.max(0.3, Math.cos(angDiff(Math.atan2(ax - a.x, az - a.z), a.yaw))) : 1;
      moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), slow*(a.wind > 0 ? 0.6 : 1)*clamp(pair*1.12, WILD.bigSpeed, WILD.bigTop + (S.zone === END ? Math.min(3, a.z/2500) : 0)), slow < 1 ? 30 : 12, dt);
      windUp(S, a, dt, k.state === 'ski' && !S.toss && pair > 2.5, Math.random() < 0.5 ? d : k);
      if(barked && dm < 30){ a.state = 'stun'; a.t = 0; a.wind = 0; wEmit(S, 'bigstun', { x: a.x, z: a.z }); return; }
      if((L.attached || S.mode === 'solo') && k.state === 'ski' && !S.toss){
        const [dist, u] = segDist(a.x, a.z, k.x, k.z, d.x, d.z);
        if(dist < WILD.bigReach && (S.mode === 'solo' || (u > 0.1 && u < 0.9)) && d.y - a.y < 1.6){ startSwing(S, a); return; }
      }
    }
    if(a.chaseT > WILD.bigChase){ a.state = 'leave'; a.t = 0; wEmit(S, 'bigquit', { x: a.x, z: a.z }); }
  }else if(a.state === 'leave'){
    const ang = Math.atan2(a.x - mx, a.z - mz);
    a.yaw += clamp(angDiff(ang, a.yaw), -3*dt, 3*dt);
    moveCritter(S, a, Math.sin(a.yaw), Math.cos(a.yaw), 9, 10, dt);
  }
  // swing/toss: positioned by stepToss
}

/* Arm back, wait a beat, and let fly at where `at` is going to be. */
function windUp(S, a, dt, ready, at){
  a.nextBall -= dt;
  if(a.wind > 0){
    a.wind += dt;
    if(a.wind < WILD.ballWind) return;
    a.wind = 0; a.nextBall = lerp(WILD.ballGap[0], WILD.ballGap[1], Math.random());
    if(!ready) return;
    const D = Math.hypot(at.x - a.x, at.z - a.z), dur = clamp(D/WILD.ballV, 0.75, 1.9);
    const x1 = at.x + at.vx*dur + (Math.random() - 0.5)*1.2, z1 = at.z + at.vz*dur + (Math.random() - 0.5)*1.2;
    S.wild.balls.push({ x0: a.x, y0: a.y + 2.7, z0: a.z, x1, y1: groundAt(S.M, x1, z1) + 0.4, z1, x: a.x, y: a.y + 2.7, z: a.z, k: 0, dur, near: 99 });
    wEmit(S, 'bigthrow', { x: a.x, z: a.z });
    return;
  }
  const D = Math.hypot(at.x - a.x, at.z - a.z);
  if(ready && a.nextBall <= 0 && D > WILD.ballNear && D < WILD.ballFar) a.wind = 1e-3;
}
/* Big, slow, high ones: they come down where the ring is, whether or not you're still there. sim.js
   decides what being hit does (S.ballHit). */
function stepSnowballs(S, dt, barked){
  const W = S.wild, d = S.dog, k = S.skier;
  S.ballHit = null;
  for(const b of W.balls){
    b.k += dt/b.dur;
    const u = Math.min(1, b.k);
    b.x = lerp(b.x0, b.x1, u); b.z = lerp(b.z0, b.z1, u); b.y = lerp(b.y0, b.y1, u) + Math.sin(u*Math.PI)*(1.5 + b.dur*2);
    const hit = (o, r) => u > 0.6 && Math.hypot(b.x - o.x, b.z - o.z) < r && b.y - o.y < 2 && b.y - o.y > -0.8;
    if(barked && Math.hypot(b.x - d.x, b.z - d.z) < 13){ b.k = 9; wEmit(S, 'ballPop', { x: b.x, y: b.y, z: b.z }); continue; }
    if(!S.toss){
      if(hit(d, WILD.ballHit)) S.ballHit = 'dog';
      else if(S.mode !== 'solo' && k.state === 'ski' && hit(k, WILD.ballHit + 0.15)) S.ballHit = 'load';
      if(S.ballHit){ b.k = 9; continue; }
    }
    if(u >= 1){
      const near = Math.min(Math.hypot(b.x - d.x, b.z - d.z), S.mode === 'solo' ? 99 : Math.hypot(b.x - k.x, b.z - k.z));
      wEmit(S, 'ballLand', { x: b.x, y: b.y, z: b.z, dodged: near < 5.5 && k.state === 'ski' });
      b.k = 9;
    }
  }
  W.balls = W.balls.filter(b => b.k < 5);
}

function startSwing(S, a){
  const d = S.dog, k = S.skier;
  const mx = (d.x + k.x)/2, mz = (d.z + k.z)/2;
  a.state = 'swing'; a.t = 0;
  a.x = mx; a.z = mz;
  S.toss = { phase: 'swing', t: 0, cx: mx, cz: mz, th: Math.atan2(d.x - mx, d.z - mz), w: 2, bf: a };
  d.locked = false;
  if(S.zone === END){
    // usually it's further down the valley. Now and then, any time, it's all the way home
    S.endGrabs++;
    if(Math.random() < WILD.homeChance) S.toss.lift = true;
  }
  wEmit(S, 'bigswing', { x: mx, z: mz });
}

/* somewhere to land: usually further down the backcountry trail, now and then clean over the
   trees onto one of the front trails, if there's one in range */
function tossTarget(S, x, z){
  const home = zoneOf(S, x, z), opts = [];
  if(home === END) opts.push({ i: END, s: runCoords(END, x, z).s + 90 + Math.random()*60 });
  else for(let i = 0; i < TRAILS.length; i++){
    const rc = runCoords(i, x, z);
    if(i === home) opts.push({ i, s: rc.s + 90 + Math.random()*80 });
    else if(rc.dist < 280 && Math.random() < 0.5) opts.push({ i, s: rc.s + 30 });
  }
  const pick = opts[opts.length - 1 - Math.floor(Math.random()*opts.length)];
  const end = trailLen(pick.i) - 120;
  for(let tries = 0; tries < 14; tries++){
    const c = linePoint(pick.i, clamp(pick.s + tries*7, 50, end), (Math.random() - 0.5)*6);
    const px = c.x, pz = c.z;
    if(!blocked(S, px, pz, 4)) return { x: px, z: pz, dx: c.dx, dz: c.dz, side: pick.i };
  }
  const c = linePoint(pick.i, clamp(pick.s, 50, end));
  return { x: c.x, z: c.z, dx: c.dx, dz: c.dz, side: pick.i };
}

function stepToss(S, dt){
  const T = S.toss, d = S.dog, k = S.skier, bf = T.bf;
  T.t += dt;
  S.tossCrash = false;
  if(T.phase === 'swing'){
    T.w = Math.min(WILD.bigSpin, 2 + T.t*6);
    T.th += T.w*dt;
    const R = SKI.leashLen*0.5;
    const lift = clamp((T.w - 4)/7, 0, 1)*1.6;
    const gy = groundAt(S.M, T.cx, T.cz);
    const place = (b, th, extra) => {
      b.x = T.cx + Math.sin(th)*R; b.z = T.cz + Math.cos(th)*R;
      b.y = Math.max(groundAt(S.M, b.x, b.z), gy + lift + extra);
      const tx = Math.cos(th), tz = -Math.sin(th);
      b.vx = tx*T.w*R; b.vz = tz*T.w*R; b.vy = 0;
      b.yaw = Math.atan2(tx, tz);
      b.px = b.x; b.pz = b.z; b.air = lift > 0.2; b.speed = T.w*R;
    };
    place(d, T.th, 0.3);
    place(k, T.th + Math.PI, 0);
    k.yawRate = T.w;
    if(bf){ bf.x = T.cx; bf.z = T.cz; bf.y = gy; bf.yaw = T.th; bf.vx = bf.vz = 0; }
    if(T.t > WILD.bigSwingT){
      let tg = tossTarget(S, T.cx, T.cz);
      if(T.lift){
        // all the way back up the valley and down in the village, facing the lift
        const H = WILD.home, y = Math.atan2(LIFT.bottom.x - H.x, LIFT.bottom.z - H.z);
        let hx = H.x; for(let q = 0; q < 8 && blocked(S, hx, H.z, 2.5); q++) hx -= 2;
        tg = { x: hx, z: H.z, dx: Math.sin(y), dz: Math.cos(y), side: END };
      }
      T.phase = 'fly'; T.t = 0; T.tg = tg;
      // a trail can be a long way off across the hill: a long throw is a longer,
      // higher flight, never a faster one, so the camera (and the player) can follow it
      const far = Math.hypot(tg.x - T.cx, tg.z - T.cz);
      T.dur = clamp(far/70, 1.6, 4.2);
      T.peak = WILD.bigTossPeak + far*0.08;
      if(T.lift){ T.dur = clamp(2.6 + far/260, 3.4, 8); T.peak = Math.min(150, 45 + far*0.07); }
      T.d0 = { x: d.x, y: d.y, z: d.z }; T.k0 = { x: k.x, y: k.y, z: k.z };
      T.dEnd = { x: tg.x + tg.dx*2.2, z: tg.z + tg.dz*2.2 };
      T.kEnd = { x: tg.x - tg.dx*1.2, z: tg.z - tg.dz*1.2 };
      k.state = 'loose'; k.stateT = 0; k.crashIn = 99;
      // over the shoulders of the valley, not through them
      if(T.lift){
        const y1 = groundAt(S.M, T.dEnd.x, T.dEnd.z);
        for(let u = 0.01; u < 0.99; u += 0.005){
          const g = groundAt(S.M, d.x + (tg.x - d.x)*u, d.z + (tg.z - d.z)*u) + 14*Math.min(1, u*20, (1 - u)*8);
          T.peak = Math.max(T.peak, (g - d.y - (y1 - d.y)*u)/(4*u*(1 - u)));
        }
      }
      if(bf){ bf.state = 'leave'; bf.t = 0; }
      wEmit(S, 'bigtoss', { x: T.cx, z: T.cz, tx: tg.x, tz: tg.z, side: tg.side, lift: !!T.lift });
    }
  }else{
    const u = Math.min(1, T.t/T.dur);
    const arc = (b, p0, p1, peak) => {
      const gx = p0.x + (p1.x - p0.x)*u, gz = p0.z + (p1.z - p0.z)*u;
      const yEnd = p1.y != null ? p1.y : groundAt(S.M, p1.x, p1.z);
      const ox = b.x, oz = b.z;
      b.x = gx; b.z = gz;
      b.y = p0.y + (yEnd - p0.y)*u + peak*4*u*(1 - u);
      b.vx = (b.x - ox)/Math.max(dt, 1e-4); b.vz = (b.z - oz)/Math.max(dt, 1e-4);
      b.px = b.x; b.pz = b.z; b.air = true; b.speed = Math.hypot(b.vx, b.vz);
      if(Math.hypot(b.vx, b.vz) > 0.5) b.yaw = Math.atan2(b.vx, b.vz);
    };
    const peak = T.peak;
    arc(d, T.d0, T.dEnd, peak);
    arc(k, T.k0, T.kEnd, peak*(T.lift ? 0.985 : 0.9));
    k.wobble += dt*10;
    if(u >= 1){
      const tg = T.tg;
      for(const b of [d, k]){
        b.y = groundAt(S.M, b.x, b.z); b.air = false; b.vy = 0;
        b.gPrev = b.tPrev = null;
        b.vx = tg.dx*(T.lift ? 1 : 4); b.vz = tg.dz*(T.lift ? 1 : 4);
      }
      d.yaw = Math.atan2(tg.dx, tg.dz);
      d.running = false;                  // lands, shakes off the snow, waits for you
      d.vx = d.vz = 0;
      k.yaw = d.yaw; k.state = 'ski';
      S.toss = null;
      S.tossCrash = true;                 // sim.js turns this into the tumble
      S.tossLift = !!T.lift;              // ...and this into the end of the run
      wEmit(S, 'bigland', { x: tg.x, z: tg.z, lift: !!T.lift });
    }
  }
}

export { wolfPlan, bigfootPlan, makeWild, resetWild, stepWild, startSwing, stepToss, segDist };
