/* The three things on the snow that move: the pup (the shared creator rig, harnessed),
   the skier (built here from primitives), and the leash between them.

   Everything here only POSES -- positions, speeds and states come from sim.js. The rigs
   are built facing +z so that `root.rotation.y = yaw` matches the sim's convention,
   forward = (sin yaw, cos yaw). The creator rig faces +x, so it sits inside the root
   turned by -pi/2 (see makePup). */
import { clamp, lerp } from '../core/math.js';
import { M, toon } from '../core/materials.js';
import { buildDog } from '../dog/build.js';
import { DEFAULTS } from '../dog/params.js';
import { gaitStep, legSwingValue, gallopAmount, footfalls, leapPose } from '../trails/gait.js';
import { SKI } from './tuning.js';
import { gradAt } from './terrain.js';

/* The creator rig is roughly 1.7 units to the hip at size 1; a real mid-size dog is
   about half a metre there. Applied to the built group, never to params.size, so a big
   pup stays proportionally big (the same rule as Pup Trails' TRAIL_DOG_SCALE). */
const SKI_DOG_SCALE = 0.37;
const _gr = [0, 0];
const _v = new THREE.Vector3();

/* ================================================================== the pup */
function makePup(params, harnessColor){
  const P = Object.assign({}, DEFAULTS, params);
  const b = buildDog(P);
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  root.add(tilt);
  b.group.rotation.y = -Math.PI/2;
  b.group.scale.multiplyScalar(SKI_DOG_SCALE);
  tilt.add(b.group);
  const R = b.refs;
  // harness: a band round the chest and a strap over the shoulders, with the leash ring
  const body = R.bodyG.children[0];
  const rx = body.scale.x, ry = body.scale.y, rz = body.scale.z;
  const hm = toon(harnessColor || '#ff7a1a');
  const band = M(new THREE.TorusGeometry(Math.max(ry, rz)*0.98, 0.075, 8, 22), hm);
  band.rotation.y = Math.PI/2;
  band.scale.set(rz/Math.max(ry, rz), ry/Math.max(ry, rz), 1);
  band.position.x = rx*0.28;
  R.bodyG.add(band);
  const strap = M(new THREE.BoxGeometry(rx*0.9, 0.08, rz*0.55), hm);
  strap.position.set(-rx*0.05, ry*0.97, 0);
  R.bodyG.add(strap);
  const ring = M(new THREE.TorusGeometry(0.12, 0.035, 6, 12), toon('#c9ccd2'));
  ring.position.set(-rx*0.32, ry*1.03, 0);
  ring.rotation.x = Math.PI/2;
  R.bodyG.add(ring);
  const anchor = new THREE.Object3D();
  anchor.position.copy(ring.position);
  R.bodyG.add(anchor);
  root.traverse(o => { if(o.isMesh) o.castShadow = true; });
  const legLen = R.hipHeight*SKI_DOG_SCALE;
  return { root, tilt, group: b.group, R, P, anchor, legLen, phase: 0, pitch: 0, roll: 0,
           brace: 0, barkT: 0, t: 0 };
}

function posePup(pup, S, dt){
  const d = S.dog, R = pup.R;
  pup.t += dt;
  pup.root.position.set(d.x, d.y, d.z);
  pup.root.rotation.y = d.yaw;
  // body follows the slope under it
  gradAt(S.M.G, d.x, d.z, _gr);
  const fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  if(S.ride || S.lift){ _gr[0] = 0; _gr[1] = S.ride && S.ride.tilt || 0; }     // the deck (or a chair), not the snow far below
  const up = _gr[0]*fx + _gr[1]*fz;                 // + = uphill ahead
  const side = _gr[0]*fz - _gr[1]*fx;
  pup.pitch = lerp(pup.pitch, Math.atan(up), Math.min(1, dt*10));
  pup.roll = lerp(pup.roll, Math.atan(side)*0.8, Math.min(1, dt*10));
  pup.tilt.rotation.x = -pup.pitch;
  pup.tilt.rotation.z = pup.roll + (d.ice > 0.3 && !d.air ? Math.sin(pup.t*13)*0.1 : 0);

  // on its own, the pup does the tricks (and takes the tumbles) itself: turn it about its middle
  const TR = S.mode === 'solo' ? S.trick : null, TAU = Math.PI*2, mid = 0.4*(S.size || 1);
  let rx = 0, ry = 0, rz = 0;
  if(TR){
    const u = clamp(TR.t/TR.dur, 0, 1), e = u*u*(3 - 2*u);
    if(TR.id === 'spin' || TR.id === 'spin7') ry = TR.dir*e*TAU*(TR.id === 'spin7' ? 2 : 1);
    else if(TR.id === 'daffy') rz = TR.dir*e*TAU;                  // a barrel roll: no skis to split
    else rx = (TR.id === 'back' ? -1 : 1)*e*TAU;
  }else if(d.tumbleT > 0){
    const u = 1 - d.tumbleT/1.1;
    rz = (d.spinS || 1)*TAU*2*(1 - (1 - u)*(1 - u));
  }
  if(rx || ry || rz){
    pup.tilt.rotation.x += rx; pup.tilt.rotation.y = ry; pup.tilt.rotation.z += rz;
    pup.tilt.position.set(Math.sin(rz)*mid, mid*(1 - Math.cos(rx)*Math.cos(rz)), -Math.sin(rx)*mid);
  }else{ pup.tilt.rotation.y = 0; pup.tilt.position.set(0, 0, 0); }

  const shove = S.riding ? S.push : 0, riding = !!S.riding && shove < 0.5 || !!S.lift;
  pup.shove = lerp(pup.shove || 0, shove, Math.min(1, dt*12));
  pup.ride = lerp(pup.ride || 0, riding ? 1 : 0, Math.min(1, dt*10));
  // on ice the paws go nineteen to the dozen and the pup doesn't
  const slip = d.air || riding ? 0 : (d.ice || 0);
  const sp = d.air || riding ? 0 : Math.max(d.speed, slip > 0.3 && d.running ? S.hand.run*1.5 : 0);
  const g = gaitStep(pup.legLen, sp, dt);
  const was = pup.phase, gal = gallopAmount(sp, 2.2, S.hand.run);
  pup.phase += g.dPhase;
  pup.steps = sp > 0.3 ? footfalls(was, pup.phase, gal, 4) : null;          // the paws that came down this frame
  // being towed by the skier: brace, all four paws forward, body leaning back
  const strain = clamp(S.leash.strain || 0, 0, 1.5);
  pup.brace = lerp(pup.brace, strain > 0.45 ? Math.min(1, strain) : 0, Math.min(1, dt*8));
  // hauling on a tight leash: head down, shoulders into the harness
  pup.dig = lerp(pup.dig || 0, S.leash.taut && strain < 0.3 && d.running ? clamp(S.leash.T/S.hand.force, 0, 1) : 0, Math.min(1, dt*6));
  const air = d.air ? leapPose(1, clamp(d.vy/6, -1, 1), 4) : null;
  for(let i = 0; i < R.legs.length; i++){
    let z = sp > 0.15 ? legSwingValue(i, pup.phase, gal)*g.swing : 0;
    if(air) z = lerp(z, air.legs[i], 0.9);
    z = lerp(z, i < 2 ? 0.75 : 0.45, pup.brace*0.8);
    // riding the sled: crouched low, front paws braced forward, back legs tucked
    z = lerp(z, i < 2 ? 0.95 : -0.85, pup.ride);
    // shoving the sled: up on its hind legs, front paws on the deck, back legs going like mad
    if(i < 2) z = lerp(z, 0.75, pup.shove);
    R.legs[i].rotation.z = z;
  }
  const bob = sp > 0.15 ? Math.abs(Math.sin(pup.phase))*0.05 + g.bound*0.18 : 0;
  R.bodyG.position.y = R.bodyBaseY + bob - pup.ride*R.hipHeight*0.32;
  R.bodyG.position.y += pup.shove*R.hipHeight*0.28;
  R.bodyG.rotation.z = (air ? air.pitch : 0) + pup.shove*0.42 + pup.brace*0.22 + (d.sprinting ? -0.06 : 0) - (pup.dig || 0)*0.1;
  if(R.tail) R.tail.rotation.y = Math.sin(pup.t*(sp > 0.2 ? 14 : 8))*(d.locked ? 0.9 : 0.45);
  // ears stream back with speed
  for(const e of R.ears){
    const ud = e.userData || {};
    e.rotation.z = (ud.baseZ != null ? ud.baseZ : (ud.baseZ = e.rotation.z)) - clamp(sp/14, 0, 0.6);
  }
  // licking the skier awake, or barking
  pup.barkT = Math.max(0, pup.barkT - dt);
  const licking = S.skier.state === 'lick';
  if(R.head) R.head.rotation.z = licking ? -0.35 + Math.sin(pup.t*16)*0.28 : 0;
  if(R.jaw) R.jaw.rotation.z = licking ? -0.25 - Math.abs(Math.sin(pup.t*16))*0.15 : (pup.barkT > 0 ? -0.35 : 0);
  if(R.tongue) R.tongue.visible = licking || riding || !!S.ride || pup.barkT > 0 || R.tongueDefault || d.speed > 9;
  if(R.bubble) R.bubble.visible = pup.barkT > 0.15;
}

function pupAnchorWorld(pup, out){
  pup.root.updateMatrixWorld(true);
  return pup.anchor.getWorldPosition(out);
}

/* ================================================================== the skier */
const SKIER_LEG = 0.44;
function makeSkier(jacket, pants){
  const jk = toon(jacket || '#e2453f'), pt = toon(pants || '#2b3a55');
  const skin = toon('#f0c8a0'), boot = toon('#30343c'), skiM = toon('#ffd23f');
  const helm = toon('#f4f4f4'), gog = toon('#ff8c2a'), lens = toon('#3a2a6a');
  const glove = toon('#222631'), pole = toon('#c9ccd2');
  const root = new THREE.Group();
  const tilt = new THREE.Group();     // slope + lean into turns
  const spin = new THREE.Group();     // tumbles, lying down
  root.add(tilt); tilt.add(spin);
  const body = new THREE.Group();
  spin.add(body);

  const skis = [], legs = [];
  for(const sx of [1, -1]){
    const ski = new THREE.Group();
    ski.position.set(sx*0.13, 0, 0);
    const plank = M(new THREE.BoxGeometry(0.095, 0.03, 1.62), skiM);
    plank.position.set(0, 0.015, 0.1);
    const tip = M(new THREE.BoxGeometry(0.095, 0.03, 0.18), skiM);
    tip.position.set(0, 0.06, 0.96); tip.rotation.x = -0.6;
    const bt = M(new THREE.BoxGeometry(0.13, 0.16, 0.3), boot);
    bt.position.set(0, 0.11, 0.02);
    ski.add(plank, tip, bt);
    body.add(ski);
    skis.push(ski);
    // leg: hip -> thigh -> knee -> shin -> ankle above the boot
    const hip = new THREE.Group();
    hip.position.set(sx*0.11, 1, 0);
    const thigh = M(new THREE.CylinderGeometry(0.075, 0.065, SKIER_LEG, 8), pt);
    thigh.position.y = -SKIER_LEG/2;
    const knee = new THREE.Group();
    knee.position.y = -SKIER_LEG;
    const shin = M(new THREE.CylinderGeometry(0.065, 0.06, SKIER_LEG, 8), pt);
    shin.position.y = -SKIER_LEG/2;
    knee.add(shin);
    hip.add(thigh, knee);
    body.add(hip);
    legs.push({hip, knee, sx});
  }
  const pelvis = new THREE.Group();
  body.add(pelvis);
  const hipsM = M(new THREE.BoxGeometry(0.34, 0.18, 0.22), pt);
  pelvis.add(hipsM);
  const belt = M(new THREE.BoxGeometry(0.36, 0.06, 0.24), toon('#1d1f26'));
  belt.position.y = 0.08;
  pelvis.add(belt);
  const buckle = M(new THREE.TorusGeometry(0.045, 0.014, 6, 10), pole);
  buckle.position.set(0, 0.08, 0.13);
  pelvis.add(buckle);
  const anchor = new THREE.Object3D();
  anchor.position.set(0, 0.08, 0.16);
  pelvis.add(anchor);
  const torso = new THREE.Group();
  torso.position.y = 0.06;
  pelvis.add(torso);
  const chest = M(new THREE.CylinderGeometry(0.2, 0.17, 0.52, 10), jk);
  chest.position.y = 0.3;
  chest.scale.z = 0.75;
  torso.add(chest);
  const stripe = M(new THREE.CylinderGeometry(0.202, 0.202, 0.07, 10), toon('#ffffff'));
  stripe.position.y = 0.34; stripe.scale.z = 0.76;
  torso.add(stripe);
  const neck = M(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 10), jk);
  neck.position.y = 0.58;
  torso.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.72;
  torso.add(head);
  const face = M(new THREE.SphereGeometry(0.13, 14, 12), skin);
  const helmet = M(new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI*2, 0, Math.PI*0.55), helm);
  helmet.position.y = 0.01;
  const goggle = M(new THREE.BoxGeometry(0.22, 0.07, 0.06), gog);
  goggle.position.set(0, 0.03, 0.115);
  const lensM = M(new THREE.BoxGeometry(0.19, 0.05, 0.02), lens);
  lensM.position.set(0, 0.03, 0.15);
  const smile = M(new THREE.TorusGeometry(0.035, 0.009, 5, 10, Math.PI), toon('#7a3a2a'));
  smile.position.set(0, -0.055, 0.125); smile.rotation.z = Math.PI;
  head.add(face, helmet, goggle, lensM, smile);
  const arms = [];
  for(const sx of [1, -1]){
    const sh = new THREE.Group();
    sh.position.set(sx*0.23, 0.52, 0);
    const up = M(new THREE.CylinderGeometry(0.06, 0.055, 0.3, 8), jk);
    up.position.y = -0.15;
    const el = new THREE.Group();
    el.position.y = -0.3;
    const fore = M(new THREE.CylinderGeometry(0.052, 0.05, 0.27, 8), jk);
    fore.position.y = -0.135;
    const hand = M(new THREE.SphereGeometry(0.06, 8, 6), glove);
    hand.position.y = -0.29;
    const pl = new THREE.Group();
    pl.position.y = -0.29;
    const shaft = M(new THREE.CylinderGeometry(0.012, 0.012, 1.15, 5), pole);
    shaft.position.y = -0.5;
    const basket = M(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 8), toon('#222631'));
    basket.position.y = -0.98;
    pl.add(shaft, basket);
    el.add(fore, hand, pl);
    sh.add(up, el);
    torso.add(sh);
    arms.push({sh, el, pl, sx});
  }
  root.traverse(o => { if(o.isMesh) o.castShadow = true; });
  return { root, tilt, spin, body, skis, legs, pelvis, torso, head, arms, anchor,
           crouch: 0.3, lean: 0, pitch: 0, roll: 0, plow: 0, t: 0, lastState: 'ski', downFrom: null };
}

/* Crouch c in 0..1: thighs and shins swing by the same angle so the ankle stays over the
   boot (ankle z = L*(sin a1 - sin a2) = 0 when a1 == a2) and the hip height follows. */
function setCrouch(sk, c, plow){
  const a = 0.22 + 0.7*c;
  const hipY = 0.2 + 2*SKIER_LEG*Math.cos(a);
  for(const L of sk.legs){
    L.hip.position.y = hipY;
    L.hip.rotation.x = -a;
    L.knee.rotation.x = 2*a;
    L.hip.rotation.z = L.sx*plow*0.12;
  }
  sk.pelvis.position.y = hipY + 0.05;
  sk.torso.rotation.x = 0.18 + 0.55*c;
  sk.head.rotation.x = -0.15 - 0.5*c;
  for(const s of sk.skis){
    s.rotation.y = -s.position.x/Math.abs(s.position.x)*plow*0.32;
    s.position.z = 0;
  }
}

function poseSkier(sk, S, dt){
  const k = S.skier;
  sk.t += dt;
  sk.root.position.set(k.x, k.y, k.z);
  sk.root.rotation.y = k.yaw;
  gradAt(S.M.G, k.x, k.z, _gr);
  const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
  const st = k.state;
  const flatten = (st === 'down' || st === 'lick' || st === 'getup' || st === 'tumble') ? 0.4 : 1;
  sk.pitch = lerp(sk.pitch, Math.atan(_gr[0]*fx + _gr[1]*fz)*flatten, Math.min(1, dt*10));
  const sideSlope = Math.atan(_gr[0]*fz - _gr[1]*fx);
  // leaning into a turn: tan(lean) = v*omega/g
  const leanWant = st === 'ski' && !k.air ? -clamp(Math.atan(k.speed*k.yawRate/SKI.g), -0.65, 0.65) : 0;
  sk.lean = lerp(sk.lean, leanWant, Math.min(1, dt*6));
  sk.roll = lerp(sk.roll, sideSlope*0.6, Math.min(1, dt*8));
  sk.tilt.rotation.x = -sk.pitch;
  sk.tilt.rotation.z = sk.roll + sk.lean;
  sk.plow = lerp(sk.plow, st === 'ski' ? (k.plowT > 0 ? 1 : (k.check || 0)*0.8) : 0, Math.min(1, dt*8));

  if(st !== sk.lastState){
    if(st === 'tumble'){ sk.spin.rotation.set(0, 0, 0); }
    if(st === 'down'){
      // settle from wherever the tumble left us to lying on the back, the short way round
      const TAU = Math.PI*2;
      const wrap = (a, to) => to + ((((a - to) % TAU) + TAU*1.5) % TAU - Math.PI);
      sk.downFrom = { x: wrap(sk.spin.rotation.x, -Math.PI/2), z: wrap(sk.spin.rotation.z, 0) };
    }
    sk.lastState = st;
  }

  let crouch = 0.25, armSwing = 0, armOut = 0.35, armFwd = 0.55;
  if(st === 'ski'){
    crouch = clamp(0.2 + k.speed/26, 0.2, 0.85);
    if(k.air) crouch = 0.75;
    if(sk.plow > 0.5) crouch = 0.35;
    sk.spin.rotation.set(0, 0, 0); sk.spin.position.y = 0;
    armSwing = Math.sin(sk.t*2.2)*0.1;
    // a tight leash: hands forward on the line, sitting back against the pull
    sk.haul = lerp(sk.haul || 0, S.leash.taut && !k.air ? clamp(0.35 + S.leash.T/350, 0, 1) : 0, Math.min(1, dt*9));
    armFwd += sk.haul*0.75; armOut -= sk.haul*0.28;
    if(k.ice > 0.3){ armOut += 0.8; armSwing = Math.sin(sk.t*14)*0.5; }     // windmilling on ice
    const T = S.trick;
    if(T){
      const u = clamp(T.t/T.dur, 0, 1), e = u*u*(3 - 2*u), TAU = Math.PI*2;
      if(T.id === 'daffy'){ sk.split = Math.sin(u*Math.PI); armOut = 1.3; }
      else if(T.id === 'spin' || T.id === 'spin7'){ sk.spin.rotation.y = T.dir*e*TAU*(T.id === 'spin7' ? 2 : 1); crouch = 0.95; armOut = 0.7; }
      else{ sk.spin.rotation.x = (T.id === 'back' ? -1 : 1)*e*TAU; sk.spin.position.y = 0.5*Math.sin(u*Math.PI); crouch = 1; armFwd = 1.2; }
    }else if(k.air && k.airT > 0.3) armOut = 1.15;                          // arms out, enjoying it
  }else sk.haul = 0;
  if(st === 'ski'){
  }else if(st === 'loose'){
    crouch = 0.45 + Math.sin(sk.t*9)*0.2;
    sk.spin.rotation.set(0, 0, Math.sin(k.wobble)*0.35);
    sk.spin.position.y = 0;
    armOut = 1.2 + Math.sin(sk.t*13)*0.6;
    armFwd = Math.sin(sk.t*11)*1.2;
  }else if(st === 'tumble'){
    crouch = 0.6;
    const slow = clamp(1 - k.stateT/SKI.tumbleTime, 0.15, 1);
    sk.spin.rotation.x += k.spinA*dt*slow;
    sk.spin.rotation.z += k.spinB*dt*slow;
    sk.spin.position.y = 0.55*Math.abs(Math.sin(sk.spin.rotation.x));
    armOut = 1.4; armFwd = Math.sin(sk.t*15)*1.5;
  }else if(st === 'down' || st === 'lick'){
    const f = sk.downFrom || {x: -Math.PI/2, z: 0};
    const a = Math.min(1, k.stateT/0.35);
    sk.spin.rotation.x = lerp(f.x, -Math.PI/2, a);
    sk.spin.rotation.z = lerp(f.z, 0, a);
    sk.spin.position.y = 0.2;
    crouch = 0.1; armOut = 1.35; armFwd = st === 'lick' ? 0.3 + Math.sin(sk.t*10)*0.2 : 0;
  }else if(st === 'getup'){
    const a = clamp(k.stateT/SKI.getupTime, 0, 1);
    const e = a*a*(3 - 2*a);
    sk.spin.rotation.x = lerp(-Math.PI/2, 0, e);
    sk.spin.rotation.z = 0;
    sk.spin.position.y = lerp(0.2, 0, e);
    crouch = lerp(0.9, 0.3, e);
  }else if(st === 'wait'){
    crouch = 0.15;
    sk.spin.rotation.set(0, 0, 0); sk.spin.position.y = 0;
  }
  sk.crouch = lerp(sk.crouch, crouch, Math.min(1, dt*8));
  setCrouch(sk, sk.crouch, sk.plow);
  // sitting back against a tight leash; and the splits, for a daffy
  sk.torso.rotation.x -= (sk.haul || 0)*0.3;
  const split = st === 'ski' && S.trick && S.trick.id === 'daffy' ? (sk.split || 0) : 0;
  sk.legs.forEach((L, i) => {
    const s = i ? 1 : -1;
    L.hip.rotation.x += s*split*0.95;
    sk.skis[i].rotation.x = -s*split*0.9;
    sk.skis[i].position.z = -s*split*0.55;
    sk.skis[i].position.y = split*0.3;
  });
  for(const A of sk.arms){
    A.sh.rotation.z = A.sx*(armOut + (st === 'ski' ? 0 : 0));
    A.sh.rotation.x = -(armFwd + armSwing*A.sx);
    A.el.rotation.x = -0.5;
    A.pl.rotation.x = st === 'ski' ? 0.9 + sk.crouch*0.4 : 0.4;
    if(st === 'wait' && A.sx > 0){                 // waving for the pup
      A.sh.rotation.z = 2.6; A.sh.rotation.x = 0;
      A.el.rotation.z = Math.sin(sk.t*9)*0.5;
    }else A.el.rotation.z = 0;
  }
}

function skierAnchorWorld(sk, out){
  sk.root.updateMatrixWorld(true);
  return sk.anchor.getWorldPosition(out);
}

/* a present, wrapped: the same one on its pallet, on the sled and in the train's wagon */
function giftMesh(p){
  const gift = new THREE.Group();
  {
    const h = p.size*(p.id === 'piano' ? 0.55 : p.id === 'bike' || p.id === 'horse' ? 1.0 : 0.82);
    const w = p.size*(p.id === 'piano' ? 1.05 : 0.9), d = p.size*(p.id === 'bike' ? 1.2 : 0.95);
    const box = M(new THREE.BoxGeometry(w, h, d), toon(p.wrap));
    box.position.y = h/2;
    const rb = toon(p.ribbon);
    const b1 = M(new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.09), rb); b1.position.y = h/2;
    const b2 = M(new THREE.BoxGeometry(0.09, h + 0.02, d + 0.02), rb); b2.position.y = h/2;
    gift.add(box, b1, b2);
    for(const sx of [-1, 1]){
      const bow = M(new THREE.TorusGeometry(0.11 + p.size*0.05, 0.035, 6, 12), rb);
      bow.position.set(sx*0.1, h + 0.08, 0); bow.rotation.y = Math.PI/2; bow.rotation.x = sx*0.5;
      gift.add(bow);
    }
    if(p.fragile){
      const tag = M(new THREE.BoxGeometry(0.02, 0.18, 0.3), toon('#ff2b3b'));
      tag.position.set(w/2 + 0.02, h*0.55, 0);
      gift.add(tag);
    }
  }
  gift.userData = { w: p.size*(p.id === 'piano' ? 1.05 : 0.9), h: p.size*(p.id === 'piano' ? 0.55 : p.id === 'bike' || p.id === 'horse' ? 1 : 0.82), d: p.size*(p.id === 'bike' ? 1.2 : 0.95) };
  return gift;
}
/* Several presents on one sled: the two biggest on the deck, back and front, the next on top of
   each, and a strap over each pile. */
function giftStack(items){
  const g = new THREE.Group(), L = items.slice().sort((a, b) => b.size - a.size).map(giftMesh), u = L.map(q => q.userData), web = toon('#ff7a1a');
  const len = u[0].d + (u[1] ? u[1].d + 0.08 : 0);
  L.forEach((q, i) => {
    const col = i%2, below = i > 1 ? u[i - 2].h : 0;
    q.position.set(i > 1 ? (col ? 0.03 : -0.03) : 0, below, L.length < 2 ? 0 : col ? len/2 - u[1].d/2 : -len/2 + u[0].d/2);
    if(i > 1) q.rotation.y = col ? 0.25 : -0.2;
    g.add(q);
  });
  if(L.length > 1) for(const col of [0, 1]){
    const a = u[col], top = u[col + 2], h = a.h + (top ? top.h : 0), z = L[col].position.z, w = a.w + 0.05;
    const s = M(new THREE.BoxGeometry(w, 0.03, 0.08), web); s.position.set(0, h + 0.015, z + a.d*0.24);
    g.add(s);
    for(const sx of [-1, 1]){ const q = M(new THREE.BoxGeometry(0.03, h + 0.1, 0.08), web); q.position.set(sx*w/2, h/2 - 0.03, z + a.d*0.24); g.add(q); }
  }
  g.userData = { len, w: Math.max(...u.slice(0, 2).map(q => q.w)) };
  return g;
}

/* ================================================================== the sled
   Present delivery's load: a wooden toboggan sized to its present, the present lashed on
   top in its wrapping and ribbon. Same shape of object as the skier (root / tilt / spin /
   anchor), so the leash, camera and tracks don't care which one is on the line. The
   present is its own group so a crash can throw it off the sled and the pup's "reload"
   can put it back. */
function makeSled(cargo){
  const p = cargo || null, load = p ? giftStack(p.items) : null;
  const size = p ? p.size : 0.6;
  const W = load ? Math.max(0.72, load.userData.w*1.05) : 0.72, Lg = load ? Math.max(1.5, load.userData.len + 0.4) : 1.5;
  const wood = toon('#b07a45'), dark = toon('#7a4e2a'), steel = toon('#c9ccd2');
  const root = new THREE.Group(), tilt = new THREE.Group(), spin = new THREE.Group();
  root.add(tilt); tilt.add(spin);
  const sled = new THREE.Group();
  spin.add(sled);
  for(let i = 0; i < 4; i++){                       // deck slats
    const sl = M(new THREE.BoxGeometry(W/4 - 0.02, 0.05, Lg), wood);
    sl.position.set(-W/2 + W/8 + i*W/4, 0.2, 0);
    sled.add(sl);
  }
  for(const sx of [-1, 1]){
    const rail = M(new THREE.BoxGeometry(0.05, 0.12, Lg*0.9), dark);
    rail.position.set(sx*(W/2 - 0.03), 0.12, -0.02);
    const runner = M(new THREE.BoxGeometry(0.05, 0.03, Lg*1.02), steel);
    runner.position.set(sx*(W/2 - 0.06), 0.02, 0.02);
    const curl = M(new THREE.TorusGeometry(0.16, 0.025, 6, 10, Math.PI), steel);
    curl.rotation.y = Math.PI/2;
    curl.position.set(sx*(W/2 - 0.06), 0.18, Lg/2 + 0.02);
    sled.add(rail, runner, curl);
  }
  const bar = M(new THREE.CylinderGeometry(0.03, 0.03, W, 6), dark);
  bar.rotation.z = Math.PI/2; bar.position.set(0, 0.34, Lg/2 + 0.12);
  sled.add(bar);
  const anchor = new THREE.Object3D();
  anchor.position.set(0, 0.34, Lg/2 + 0.14);
  sled.add(anchor);
  // the present
  const gift = load || new THREE.Group();
  gift.position.y = 0.23;
  spin.add(gift);
  root.traverse(o => { if(o.isMesh) o.castShadow = true; });
  return { root, tilt, spin, body: sled, gift, anchor, present: p, size, Lg,
           crouch: 0, lean: 0, pitch: 0, roll: 0, plow: 0, t: 0, lastState: 'ski', downFrom: null,
           giftOff: 0, giftSide: 1, isSled: true };
}

function poseSled(sk, S, dt){
  const k = S.skier;
  sk.t += dt;
  sk.root.position.set(k.x, k.y, k.z);
  sk.root.rotation.y = k.yaw;
  gradAt(S.M.G, k.x, k.z, _gr);
  const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
  const st = k.state;
  sk.pitch = lerp(sk.pitch, Math.atan(_gr[0]*fx + _gr[1]*fz), Math.min(1, dt*10));
  const sideSlope = Math.atan(_gr[0]*fz - _gr[1]*fx);
  // a sled leans OUT of a turn (that's what tips it), and shudders as it nears the limit
  const tipping = clamp((k.tipT || 0)/0.4, 0, 1);
  const leanWant = st === 'ski' && !k.air ? clamp(Math.atan(k.speed*k.yawRate/SKI.g)*0.35, -0.3, 0.3) + Math.sign(k.yawRate || 1)*tipping*0.35 : 0;
  sk.lean = lerp(sk.lean, leanWant, Math.min(1, dt*8));
  sk.roll = lerp(sk.roll, sideSlope*0.8, Math.min(1, dt*8));
  sk.tilt.rotation.x = -sk.pitch;
  sk.tilt.rotation.z = sk.roll + sk.lean + (tipping > 0.3 ? Math.sin(sk.t*40)*0.03 : 0);
  if(st !== sk.lastState){
    if(st === 'tumble'){ sk.spin.rotation.set(0, 0, 0); sk.giftSide = Math.random() < 0.5 ? -1 : 1; }
    if(st === 'down'){
      const TAU = Math.PI*2;
      const wrap = (a, to) => to + ((((a - to) % TAU) + TAU*1.5) % TAU - Math.PI);
      sk.downFrom = { x: wrap(sk.spin.rotation.x, 0), z: wrap(sk.spin.rotation.z, sk.giftSide*Math.PI/2) };
    }
    sk.lastState = st;
  }
  let giftOff = 0;
  if(st === 'ski' || st === 'wait'){
    sk.spin.rotation.set(0, 0, 0); sk.spin.position.y = 0;
  }else if(st === 'loose'){
    sk.spin.rotation.set(Math.sin(k.wobble*0.7)*0.15, 0, Math.sin(k.wobble)*0.3);
  }else if(st === 'tumble'){
    const slow = clamp(1 - k.stateT/SKI.tumbleTime, 0.15, 1);
    sk.spin.rotation.x += k.spinA*dt*slow*0.5;
    sk.spin.rotation.z += k.spinB*dt*slow;
    sk.spin.position.y = 0.4*Math.abs(Math.sin(sk.spin.rotation.z));
    giftOff = clamp(k.stateT/0.4, 0, 1);
  }else if(st === 'down' || st === 'lick'){
    const f = sk.downFrom || { x: 0, z: sk.giftSide*Math.PI/2 };
    const a = Math.min(1, k.stateT/0.35);
    sk.spin.rotation.x = lerp(f.x, 0, a);
    sk.spin.rotation.z = lerp(f.z, sk.giftSide*Math.PI/2, a);    // on its side
    sk.spin.position.y = 0.3;
    giftOff = 1;
  }else if(st === 'getup'){
    const a = clamp(k.stateT/SKI.getupTime, 0, 1), e = a*a*(3 - 2*a);
    sk.spin.rotation.x = 0;
    sk.spin.rotation.z = lerp(sk.giftSide*Math.PI/2, 0, e);
    sk.spin.position.y = lerp(0.3, 0, e);
    giftOff = 1 - e;                                               // the pup shoves it back on
  }
  // the present: off the side and into the snow in a crash, back on with the pup's help
  sk.giftOff = lerp(sk.giftOff, giftOff, Math.min(1, dt*10));
  const g = sk.gift;
  if(g){
    const out = sk.giftOff;
    // undo the sled's own roll so the present sits upright in the snow beside it
    g.position.set(sk.giftSide*-1.1*out*Math.cos(sk.spin.rotation.z), 0.23 + out*0.2, 0);
    g.rotation.z = -sk.spin.rotation.z*out + (S.cargo ? (1 - S.cargo.cond/100)*0.12 : 0);
    g.rotation.x = -sk.spin.rotation.x*out;
  }
}

/* ================================================================== the leash
   A tube rebuilt in place every frame from a polyline, and the only tension gauge there is.
   Tight is when you're steering, so tight has to be obvious out of the corner of your eye:

     slack   droops, still, and drags on the snow
     tight   snaps straight and VIBRATES like a plucked string: the rope itself whips from
             side to side, inside the soft blur a fast string makes. It rings hard as it
             snaps tight, then keeps humming for as long as the pull lasts, wider the harder
             the pull
     towing  (the skier is dragging the PUP) the shaking gets violent and the rope goes red
             just before the clip lets go. That's the only time it changes colour */
const LEASH_SEG = 24, LEASH_RAD = 6;
function tubeGeo(){
  const nV = (LEASH_SEG + 1)*LEASH_RAD, pos = new Float32Array(nV*3), idx = [];
  for(let i = 0; i < LEASH_SEG; i++)
    for(let j = 0; j < LEASH_RAD; j++){
      const a = i*LEASH_RAD + j, b = i*LEASH_RAD + (j + 1)%LEASH_RAD;
      const c = a + LEASH_RAD, d = b + LEASH_RAD;
      idx.push(a, c, b, b, c, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return { geo, pos };
}
function makeLeash(){
  const core = tubeGeo();
  const mat = new THREE.MeshBasicMaterial({ color: '#6b4a30' });
  // the blur: a flat lens as wide as the string is swinging, see-through
  const bp = new Float32Array((LEASH_SEG + 1)*2*3), bi = [];
  for(let i = 0; i < LEASH_SEG; i++){ const a = i*2; bi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bg.setIndex(bi);
  const blurM = new THREE.MeshBasicMaterial({ color: '#6b4a30', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Group(), tube = new THREE.Mesh(core.geo, mat), blurs = [new THREE.Mesh(bg, blurM)];
  tube.frustumCulled = blurs[0].frustumCulled = false;
  blurs[0].renderOrder = 2;
  mesh.add(tube, blurs[0]);
  return { mesh, core, mat, blurG: bg, blurP: bp, blurM, pts: Array.from({ length: LEASH_SEG + 1 }, () => new THREE.Vector3()),
           tight: 0, twang: 0, was: false, amp: 0, ph: 0,
           rope: new THREE.Color('#6b4a30'), hot: new THREE.Color('#ff1f1f') };
}
function disposeLeash(lz){
  lz.core.geo.dispose(); lz.blurG.dispose(); lz.mat.dispose(); lz.blurM.dispose();
}

const _t = new THREE.Vector3(), _n1 = new THREE.Vector3(), _n2 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function fillTube(tube, pts, r){
  for(let i = 0; i <= LEASH_SEG; i++){
    const p = pts[i];
    _t.subVectors(pts[Math.min(LEASH_SEG, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    _n1.crossVectors(_t, _up);
    if(_n1.lengthSq() < 1e-6) _n1.set(1, 0, 0);
    _n1.normalize();
    _n2.crossVectors(_t, _n1).normalize();
    for(let j = 0; j < LEASH_RAD; j++){
      const a = j/LEASH_RAD*Math.PI*2, c = Math.cos(a)*r, s = Math.sin(a)*r, o = (i*LEASH_RAD + j)*3;
      tube.pos[o] = p.x + _n1.x*c + _n2.x*s;
      tube.pos[o + 1] = p.y + _n1.y*c + _n2.y*s;
      tube.pos[o + 2] = p.z + _n1.z*c + _n2.z*s;
    }
  }
  tube.geo.attributes.position.needsUpdate = true;
}
/* L: the sim's leash. Returns true on the frame it snaps tight (main.js plays the twang). */
function updateLeash(lz, from, to, slackLen, L, groundFn, time, dt){
  const taut = L.attached && L.taut && L.T > 15, strain = L.attached ? L.strain || 0 : 0;
  const snapped = taut && !lz.was && lz.tight < 0.35;
  lz.was = taut;
  if(snapped) lz.twang = 1;
  lz.tight = lerp(lz.tight, taut ? 1 : 0, 1 - Math.exp(-dt*(taut ? 22 : 7)));
  lz.twang = Math.max(0, lz.twang - dt*2.2);
  const k = lz.tight;
  const dist = from.distanceTo(to);
  const slack = Math.max(0, slackLen - dist);
  const sag = Math.min(1.5, Math.sqrt(slack*slackLen)*0.45 + 0.12)*(1 - k);
  // how far the string swings: a big ring as it snaps tight, then a hum that follows the pull
  const want = k*(0.055 + 0.085*clamp(L.T/450, 0, 1) + 0.3*lz.twang*lz.twang + 0.16*clamp(strain - 0.4, 0, 1));
  lz.amp = lerp(lz.amp, want, Math.min(1, dt*14));
  /* A real string is far too fast to see, and one drawn at its real pitch would alias to
     nonsense at 60 frames a second. So: a swing slow enough to read, plus the blur. */
  lz.ph += dt*(58 + 26*clamp(L.T/450, 0, 1.5));
  const side = Math.hypot(to.x - from.x, to.z - from.z) || 1;
  const sx = (to.z - from.z)/side, sz = -(to.x - from.x)/side;
  const s1 = Math.sin(lz.ph), s2 = Math.sin(lz.ph*1.93 + 1), bp = lz.blurP;
  for(let i = 0; i <= LEASH_SEG; i++){
    const t = i/LEASH_SEG, p = lz.pts[i].lerpVectors(from, to, t);
    p.y -= sag*4*t*(1 - t);
    // fundamental plus the octave, like a plucked string; fixed at both ends
    const bow = Math.sin(t*Math.PI), oct = Math.sin(t*2*Math.PI);
    const w = lz.amp*(bow*s1 + 0.4*oct*s2), env = lz.amp*(bow + 0.3*Math.abs(oct));
    const gy = groundFn(p.x, p.z) + 0.035;
    const y = Math.max(gy, p.y), o = i*6;
    bp[o] = p.x + sx*env; bp[o + 1] = y + env*0.35; bp[o + 2] = p.z + sz*env;
    bp[o + 3] = p.x - sx*env; bp[o + 4] = y - env*0.35; bp[o + 5] = p.z - sz*env;
    p.x += sx*w; p.z += sz*w; p.y = Math.max(gy, p.y + w*0.35);
  }
  fillTube(lz.core, lz.pts, lerp(0.022, 0.036, k));
  lz.blurG.attributes.position.needsUpdate = true;
  lz.mat.color.copy(lz.rope).lerp(lz.hot, clamp((strain - 0.55)/0.35, 0, 1));
  lz.blurM.color.copy(lz.mat.color);
  lz.blurM.opacity = 0.34*clamp(lz.amp/0.06, 0, 1);
  return snapped;
}

function disposeFigure(obj){
  obj.traverse(o => {
    if(o.geometry) o.geometry.dispose();
  });
}

export { giftMesh, SKI_DOG_SCALE, makePup, posePup, pupAnchorWorld, makeSkier, poseSkier, makeSled, poseSled, skierAnchorWorld,
         makeLeash, updateLeash, disposeLeash, disposeFigure };
