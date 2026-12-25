/* Draws the defence of the train and what it's all for: the skiers in the snowball wagon, the
   Bigfoots after the presents, snowballs both ways, and the orphanage at the end of the line
   with its children out in the snow to meet you. What happens is decided in mission.js. */
import { clamp, lerp } from '../core/math.js';
import { M, toon } from '../core/materials.js';
import { SUPPLIES, TRAIN } from './tuning.js';
import { trackAt, terrainAt, angDiff } from './terrain.js';
import { gunnerSpot } from './mission.js';
import { SCN, mt, textTexture } from './ski-scene.js';
import { makeSkier, poseSkier } from './figures.js';
import { buildBigfoot } from './ski-fauna.js';
import { TR, carOf, bx, cyl, puff } from './ski-train.js';

const MS = { foes: new Map(), spare: [], balls: [], ring: null, kids: [], home: null, unloads: [], cheer: 0 };

/* ------------------------------------------------------------------ the orphanage */
function buildHome(Mtn){
  const z = TRAIN.home, a = trackAt(Mtn, z), x0 = a.x + 25, y = terrainAt(Mtn.G, x0, z) - 0.15;
  const g = new THREE.Group(); g.position.set(x0, y, z); g.rotation.y = -Math.PI/2;       // facing the line
  const wall = '#d9694f', trim = '#fff6e6', roof = '#f4f8ff', wood = '#6b4528', glow = '!#ffd36a', P = [];
  // a big friendly house: a middle with a tall gable, and two wings
  P.push([wall, bx(9, 8.4, 9), mt(0, 3.6, 0)]);
  for(const s of [-1, 1]) P.push([wall, bx(9, 6, 7.4), mt(s*8.6, 2.4, -0.5)]);
  P.push([wall, cyl(3, 3, 9, 3), mt(0, 9.3, 0, Math.PI/2, Math.PI, 0, 1.73, 1, 1)]);
  for(const s of [-1, 1]){
    P.push([roof, bx(6.9, 0.45, 10), mt(s*2.7, 9.55, 0, 0, 0, -s*0.72)]);
    for(const f of [-1, 1]) P.push([roof, bx(9.6, 0.45, 5), mt(s*8.8, 6.55, -0.5 + f*2.05, f*0.52)]);
    P.push(['#8c4a3a', bx(1.1, 3.2, 1.1), mt(s*9.6, 8, -1.6)], [roof, bx(1.3, 0.25, 1.3), mt(s*9.6, 9.65, -1.6)]);
  }
  for(const q of [-3, 3]) for(const h of [2, 5.6]) P.push([trim, bx(1.7, 1.9, 0.12), mt(q, h, 4.52)], [glow, bx(1.4, 1.6, 0.14), mt(q, h, 4.55)], [trim, bx(0.1, 1.6, 0.18), mt(q, h, 4.57)], [trim, bx(1.4, 0.1, 0.18), mt(q, h, 4.57)]);
  P.push([trim, bx(1.7, 1.9, 0.12), mt(0, 5.6, 4.52)], [glow, bx(1.4, 1.6, 0.14), mt(0, 5.6, 4.55)], [trim, bx(0.1, 1.6, 0.18), mt(0, 5.6, 4.57)]);
  for(const s of [-1, 1]) for(const q of [6.4, 8.7, 11]) for(const h of [1.8, 4.2]) P.push([trim, bx(1.4, 1.5, 0.12), mt(s*q, h, 3.22)], [glow, bx(1.1, 1.2, 0.14), mt(s*q, h, 3.26)], [trim, bx(0.09, 1.2, 0.18), mt(s*q, h, 3.28)]);
  P.push([trim, bx(2.4, 3.1, 0.12), mt(0, 1.4, 4.52)], ['#2f7a4a', bx(2, 2.8, 0.16), mt(0, 1.3, 4.55)], ['#ffd23f', new THREE.SphereGeometry(0.09, 8, 6), mt(0.7, 1.3, 4.68)]);
  P.push(['#2fae5a', new THREE.TorusGeometry(0.42, 0.13, 8, 18), mt(0, 2, 4.7)], ['#ff3b4b', new THREE.SphereGeometry(0.12, 8, 6), mt(0, 1.6, 4.8)]);
  P.push([wood, bx(4.4, 0.3, 2), mt(0, 0, 5.4)], [roof, bx(4.8, 0.3, 2.4), mt(0, 3.4, 5.6, 0.18)]);
  for(const s of [-1, 1]) P.push([wood, bx(0.18, 3.4, 0.18), mt(s*2, 1.7, 6.4)]);
  // the tree out front, all lit up, and a pair of snowmen
  P.push([wood, cyl(0.3, 0.35, 1.4, 8), mt(-7.6, 0.6, 9.5)]);
  for(let k = 0; k < 4; k++) P.push(['#2c7a48', new THREE.ConeGeometry(2.5 - k*0.5, 2.3, 10), mt(-7.6, 2 + k*1.35, 9.5)]);
  P.push(['!#ffe36a', new THREE.OctahedronGeometry(0.45), mt(-7.6, 7.7, 9.5)]);
  for(let k = 0; k < 34; k++){ const u = k/34, r = lerp(2.4, 0.4, u), an = k*1.25; P.push([['!#ff5a5a', '!#ffd23f', '!#7fd4ff', '!#ff9be0'][k%4], new THREE.SphereGeometry(0.12, 6, 5), mt(-7.6 + Math.sin(an)*r, 1.4 + u*5.4, 9.5 + Math.cos(an)*r)]); }
  for(const [q, w] of [[7.6, 9.4], [9.6, 10.6]]){
    P.push(['#ffffff', new THREE.SphereGeometry(0.7, 12, 10), mt(q, 0.55, w)], ['#ffffff', new THREE.SphereGeometry(0.5, 12, 10), mt(q, 1.5, w)], ['#ffffff', new THREE.SphereGeometry(0.36, 12, 10), mt(q, 2.2, w)]);
    P.push(['#ff8a2a', new THREE.ConeGeometry(0.07, 0.4, 6), mt(q, 2.2, w + 0.45, Math.PI/2)], ['#c8322f', new THREE.TorusGeometry(0.36, 0.09, 6, 14), mt(q, 1.88, w, Math.PI/2)]);
    for(const e of [-1, 1]) P.push(['#15151a', new THREE.SphereGeometry(0.05, 6, 5), mt(q + e*0.13, 2.3, w + 0.32)]);
  }
  const mesh = carOf(P);
  g.add(mesh);
  const face = new THREE.MeshBasicMaterial({ map: textTexture('SNOWDROP ORPHANAGE', { w: 1024, h: 150, bg: '#fff6e6', fg: '#7a2f22', border: '#d8b04a', font: 'bold 82px system-ui, sans-serif' }) }), edge = toon('#fff6e6');
  const sign = new THREE.Mesh(bx(7.4, 1.08, 0.14), [edge, edge, edge, edge, face, edge]);
  sign.position.set(0, 7.75, 4.62); g.add(sign);
  // a glow on the snow under the windows
  SCN.root.add(g);
  MS.home = { g, x: x0, y, z, t: 0 };

  // the end of the line
  const e = trackAt(Mtn, TRAIN.end), buf = carOf([['#c8322f', bx(2.6, 0.5, 0.4), mt(0, 1, 0)], [wood, bx(0.3, 1.5, 0.3), mt(-0.8, 0.4, 0.3)], [wood, bx(0.3, 1.5, 0.3), mt(0.8, 0.4, 0.3)], ['!#ff3b3b', new THREE.SphereGeometry(0.16, 8, 6), mt(0, 1.45, 0)]]);
  buf.position.set(e.x, e.y, e.z); SCN.root.add(buf);
  const lp = [];
  for(const q of [-13, -4.5, 4.5, 13]){ const px = trackAt(Mtn, z + q).x + 3.4, py = terrainAt(Mtn.G, px, z + q); lp.push(['#2b2f3a', cyl(0.07, 0.1, 3.4, 7), mt(px, py + 1.7, z + q)], ['!#ffe08a', new THREE.SphereGeometry(0.24, 10, 8), mt(px, py + 3.5, z + q)], ['#ffffff', new THREE.SphereGeometry(0.2, 8, 6), mt(px, py + 3.7, z + q)]); }
  SCN.root.add(carOf(lp));

  // the children (and one very small Bigfoot, who lives there too)
  const coats = ['#ff5a7a', '#3f8ff0', '#ffb020', '#35b36a', '#a259ff', '#ff7a2a', '#28b8c8', '#e2453f', '#7a5af0', '#f06ab0'];
  const skins = ['#f0c8a0', '#c98f63', '#8a5a3a', '#ffd9b8'];
  MS.kids = coats.map((c, i) => {
    const an = -1.15 + i*0.255, r = 9.5 + (i%3)*1.7, x = x0 - Math.cos(an)*r, kz = z + Math.sin(an)*r*1.25 ;
    const kg = new THREE.Group();
    const body = carOf([[c, cyl(0.17, 0.3, 0.62, 10), mt(0, 0.55, 0)], ['#2b3a55', cyl(0.09, 0.09, 0.3, 6), mt(-0.1, 0.15, 0)], ['#2b3a55', cyl(0.09, 0.09, 0.3, 6), mt(0.1, 0.15, 0)],
      [skins[i%4], new THREE.SphereGeometry(0.2, 12, 10), mt(0, 1.05, 0)], [coats[(i + 4)%10], new THREE.SphereGeometry(0.215, 12, 8, 0, 6.3, 0, 1.5), mt(0, 1.09, -0.01)], ['#ffffff', new THREE.SphereGeometry(0.075, 8, 6), mt(0, 1.34, 0)],
      [coats[(i + 7)%10], new THREE.TorusGeometry(0.16, 0.055, 6, 12), mt(0, 0.86, 0, Math.PI/2)], ['#15151a', new THREE.SphereGeometry(0.026, 6, 5), mt(-0.07, 1.06, 0.185)], ['#15151a', new THREE.SphereGeometry(0.026, 6, 5), mt(0.07, 1.06, 0.185)]]);
    kg.add(body);
    const arms = [-1, 1].map(s => { const sh = new THREE.Group(); sh.position.set(s*0.19, 0.78, 0); const m = M(cyl(0.055, 0.05, 0.38, 7), toon(c)); m.position.y = -0.19; const h = M(new THREE.SphereGeometry(0.06, 7, 5), toon(coats[(i + 4)%10])); h.position.y = -0.4; sh.add(m, h); kg.add(sh); return sh; });
    kg.position.set(x, terrainAt(Mtn.G, x, kz), kz); kg.rotation.y = -Math.PI/2; kg.scale.setScalar(0.95 + (i%4)*0.12);
    SCN.root.add(kg);
    return { g: kg, arms, y: kg.position.y, ph: i*1.3 };
  });
  const b = buildBigfoot(), bz = z + 9.5, bxx = x0 - 12;
  b.g.scale.setScalar(0.36); b.g.position.set(bxx, terrainAt(Mtn.G, bxx, bz), bz); b.g.rotation.y = -Math.PI/2;
  SCN.root.add(b.g);
  MS.kids.push({ g: b.g, arms: b.refs.arms, y: b.g.position.y, ph: 4, foot: true });
}

/* ------------------------------------------------------------------ the skier in the snowball wagon */
const CREW = [];
function makeGunner(S, jacket){
  const f = makeSkier(jacket);
  // skis off: it's boots and mittens in here
  for(const s of f.skis) s.children[0].visible = s.children[1].visible = false;
  for(const A of f.arms) A.pl.visible = false;
  const held = M(new THREE.SphereGeometry(0.13, 9, 7), toon('#ffffff')); held.position.y = -0.33;
  f.arms[1].el.add(held);
  SCN.root.add(f.root);
  const k = Object.assign({}, S.skier, { state: 'ski', air: false, airT: 0, plowT: 0, check: 0, ice: 0, tipT: 0, wobble: 0, stateT: 0, speed: 0, yawRate: 0 });
  const view = Object.create(S, { skier: { value: k }, mode: { value: 'ski' }, trick: { value: null }, cargo: { value: null }, leash: { value: { taut: false, T: 0, strain: 0, attached: false } } });
  return { f, held, k, view, jacket, swing: 1, yaw: null, idle: 9 };
}
function updateGunner(S, dt, t){
  for(let i = 0; i < Math.max(CREW.length, S.gunners.length); i++){
    const who = S.gunners[i];
    if(CREW[i] && (!who || CREW[i].jacket !== who.jacket)){ SCN.root.remove(CREW[i].f.root); if(CREW[i].heap) SCN.root.remove(CREW[i].heap); CREW[i] = null; }
    if(!who) continue;
    const o = CREW[i] || (CREW[i] = makeGunner(S, who.jacket)), f = o.f, k = o.k;
    const m = S.ride && S.ride.m, g = gunnerSpot(S, {}, i);
    k.x = g.x; k.z = g.z; k.y = g.y;
    // face what you last threw at, then drift back to watching the way the view points
    o.idle += dt;
    const want = g.yaw + (m && m.state === 'run' ? (o.idle < 0.5 ? m.face[i] : m.aim) : m ? 1.4 : -1.2 + Math.sin(t*0.5 + i*2)*0.5);
    if(o.yaw == null) o.yaw = want;
    o.yaw += angDiff(want, o.yaw)*Math.min(1, dt*14);
    k.yaw = o.yaw;
    poseSkier(f, o.view, dt || 0.016);
    f.tilt.rotation.set(0, 0, 0);
    f.root.visible = true;
    // the throw: arm back, over, and through
    o.swing = Math.min(1, o.swing + dt/0.34);
    const u = o.swing, th = f.arms[1], off = f.arms[0], dazed = m && m.down[i] > 0;
    // knocked flat: down on their back in the snowballs, waving, with a heap of snow on top
    o.flat = lerp(o.flat || 0, dazed ? 1 : 0, Math.min(1, dt*10));
    if(!o.heap){ o.heap = carOf([['#ffffff', new THREE.SphereGeometry(0.42, 10, 7), mt(0, 0, 0, 0, 0, 0, 1.2, 0.55, 1)], ['#eaf1fb', new THREE.SphereGeometry(0.26, 8, 6), mt(0.32, 0.02, 0.2)], ['#ffffff', new THREE.SphereGeometry(0.22, 8, 6), mt(-0.3, 0.04, -0.16)]]); SCN.root.add(o.heap); }
    o.heap.visible = o.flat > 0.3; o.heap.position.set(g.x, g.y + 0.42, g.z); o.heap.scale.setScalar(o.flat);
    if(o.flat > 0.02){ f.tilt.rotation.x = -1.35*o.flat; f.root.position.y += 0.22*o.flat; }
    if(dazed){
      th.sh.rotation.set(-2.6 + Math.sin(t*9)*0.5, 0, -0.5); th.el.rotation.x = -0.5; off.sh.rotation.set(-2.6 - Math.sin(t*9)*0.5, 0, 0.5); off.el.rotation.x = -0.5;
    }else if(m && m.state === 'run'){
      const back = u < 1 ? (u < 0.35 ? lerp(-2.9, -0.7, u/0.35) : lerp(-0.7, -2.6, (u - 0.35)/0.65)) : -2.6;
      th.sh.rotation.set(back, 0, -0.25); th.el.rotation.x = u < 0.35 ? -0.3 : -0.9;
      off.sh.rotation.set(-1.25, 0, 0.35); off.el.rotation.x = -0.2;
      f.torso.rotation.y = u < 0.35 ? -0.35 : lerp(-0.35, 0.4, clamp((u - 0.35)/0.5, 0, 1));
    }else{
      const w = m || S.train.state === 'boarding';
      th.sh.rotation.set(0, 0, w ? -2.6 + Math.sin(t*8 + i)*0.35 : -0.3); th.el.rotation.x = -0.2;
      if(m){ off.sh.rotation.set(0, 0, 2.6 - Math.sin(t*8)*0.35); f.root.position.y += Math.abs(Math.sin(t*5 + i))*0.25; }
    }
    o.held.visible = !!m && m.state === 'run' && u > 0.6 && !dazed;
  }
}
function gunnerThrew(i){ const o = CREW[i || 0]; if(o){ o.swing = 0; o.idle = 0; } }

/* ------------------------------------------------------------------ Bigfoots and snowballs */
/* which box of useful things is this? */
function supplyOf(key){ return SUPPLIES[TR.gifts.findIndex(o => o.key === key)%SUPPLIES.length] || SUPPLIES[0]; }
function giftFor(key){ return TR.gifts.find(o => o.key === key); }
/* a present goes back to its own place in the wagon */
function stowGift(o){
  if(o.g.parent !== TR.wagon) TR.wagon.add(o.g);
  o.g.position.copy(o.pos); o.g.rotation.set(0, o.yaw, 0); o.g.scale.setScalar(o.sc);
}
function updateFoes(S, dt, t){
  const m = S.ride && S.ride.m, live = new Set();
  if(m) for(const f of m.foes){
    live.add(f.id);
    let o = MS.foes.get(f.id);
    if(!o){
      o = MS.spare.pop() || (() => { const b = buildBigfoot(); const spin = new THREE.Group(); while(b.g.children.length) spin.add(b.g.children[0]); b.g.add(spin); b.spin = spin; SCN.root.add(b.g); return b; })();
      o.ph = f.ph; o.yaw = 0; MS.foes.set(f.id, o);
    }
    const R = o.refs, run = f.state === 'run' || f.state === 'off' || f.state === 'pace' || f.state === 'wait' && f.threw;
    o.g.visible = true;
    o.g.position.set(f.x, f.y, f.z); o.g.scale.setScalar(f.sc);
    const dir = f.state === 'off' ? Math.atan2(f.side, 0.6) : f.state === 'tumble' ? o.yaw : f.state === 'wagon' ? t*0.6 + f.ph : f.state === 'hang' ? (f.spot && !f.spot.s ? 0 : Math.atan2(-f.side, 0.35)) : f.state === 'pace' && f.wind > 0 ? Math.atan2(-f.side, 0.25) : f.state === 'wait' ? Math.atan2(-f.side, -0.4) : Math.atan2(-f.side*Math.min(1, Math.abs(f.l)/9), 1);
    o.yaw = dir; o.g.rotation.y = dir;
    o.spin.rotation.set(0, 0, 0); o.spin.position.set(0, 0, 0);
    if(f.state === 'tumble'){ o.spin.rotation.x = -Math.min(f.t*7, 14); o.spin.position.y = 1.2 + Math.max(0, 1 - f.t)*0.8; o.spin.position.z = 0; o.g.scale.multiplyScalar(clamp((2.2 - f.t)*2, 0.01, 1)); }
    o.ph += dt*(run ? 13 : 0);
    let ax = 0, az = 0.2, lean = run ? 0.32 : 0, amp = run ? 0.95 : 0;
    if(f.state === 'leap'){ ax = -2.6; lean = 0.2; }
    else if(f.state === 'wagon'){ lean = 0.75; ax = -1.1 + Math.sin(t*14 + f.ph)*0.5; }
    else if(f.state === 'hang'){ lean = -0.5; ax = -1.75; o.spin.rotation.x = 0; }          // leaning right back, heels in the snow
    else if(f.state === 'wait'){ lean = f.wind && !f.threw ? -0.25 : 0; }
    R.body.rotation.x = lean; R.body.rotation.z = f.state === 'wagon' ? Math.sin(t*9)*0.12 : 0;
    R.legs.forEach((L, i) => { L.rotation.x = Math.sin(o.ph + i*Math.PI)*amp; });
    R.arms.forEach((A, i) => { const s = i ? 1 : -1; A.rotation.set(amp ? Math.sin(o.ph + i*Math.PI + Math.PI)*0.9 : ax, 0, s*az); });
    if(f.gift){ R.arms[0].rotation.set(-2.9, 0, 0.35); R.arms[1].rotation.set(-2.9, 0, -0.35); }       // over his head
    if(f.state === 'hang'){ R.legs.forEach((L, i) => { L.rotation.x = -0.75 + Math.sin(t*16 + i*2)*0.12; }); R.arms.forEach((A, i) => A.rotation.set(-1.5, 0, i ? 0.12 : -0.12)); }
    if(f.state === 'pace' && f.wind > 0) R.arms[1].rotation.set(-2.9 + Math.sin(t*20)*0.1, 0, 0.3);
    if(f.state === 'wait' && !f.threw) R.arms[1].rotation.set(f.wind ? -2.9 + Math.sin(t*20)*0.1 : -0.3, 0, 0.3);
    R.head.rotation.set(0, f.flinch > 0 ? Math.sin(t*26)*0.4 : 0, 0);
    if(f.state === 'hang' && dt > 0 && Math.random() < dt*14) puff(f.x, f.y - 0.1, f.z - 0.4, 0.35, 0.7, 0, 0.9, S.train.v*0.4, '#ffffff');
    if(f.flinch > 0 && f.state !== 'tumble'){ R.arms[0].rotation.set(-0.2, 0, -2.6); R.arms[1].rotation.set(-0.2, 0, 2.6); }
    if(f.gift){
      const q = giftFor(f.gift);
      if(q && q.g.parent !== o.g){ o.g.add(q.g); q.g.position.set(0, 3.6, 0.45); q.g.rotation.set(0, 0, 0); q.g.scale.setScalar(q.sc*1.15); }
    }
  }
  for(const [id, o] of MS.foes) if(!live.has(id)){ o.g.visible = false; MS.foes.delete(id); MS.spare.push(o); }
  // whose hands is each present in?
  if(m && m.state === 'run') for(const q of TR.gifts){
    if(m.left.includes(q.key)){ if(q.g.parent !== TR.wagon) stowGift(q); q.g.visible = true; }
    else q.g.visible = m.foes.some(f => f.gift === q.key);
  }
  // snowballs
  const balls = m ? m.balls : [];
  while(MS.balls.length < balls.length){ const b = M(new THREE.SphereGeometry(0.24, 9, 7), toon('#ffffff')); b.castShadow = true; SCN.root.add(b); MS.balls.push(b); }
  MS.balls.forEach((b, i) => { const q = balls[i]; b.visible = !!q; if(q){ b.position.set(q.x, q.y, q.z); b.scale.setScalar(q.foe ? 2 : 1); } });
  // where the next one would land: a soft ring on the snow, to judge a distance by
  if(!MS.ring){
    MS.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 28), new THREE.MeshBasicMaterial({ color: '#1b3a66', transparent: true, opacity: 0.55, depthWrite: false }));
    MS.ring.geometry.rotateX(-Math.PI/2); SCN.root.add(MS.ring);
  }
  const s = m && m.state === 'run' && m.sight, gy = s ? terrainAt(S.M.G, s.x, s.z) : 0;
  MS.ring.visible = !!s && !s.on && s.y - gy < 0.8;
  if(MS.ring.visible){ MS.ring.position.set(s.x, gy + 0.12, s.z); MS.ring.scale.setScalar(1 + s.d*0.025); }
}

/* ------------------------------------------------------------------ handing them out */
function unloadGift(S, key, n){
  const o = giftFor(key);
  if(!o) return;
  const p = new THREE.Vector3(); o.g.getWorldPosition(p);
  SCN.root.add(o.g); o.g.position.copy(p);
  // a heap in front of the door
  const i = n - 1, row = Math.floor(i/5), x = MS.home.x - 7.6 - row*1.3, z = MS.home.z + (i%5 - 2)*1.35 + (row%2)*0.5;
  const u = { o, t: 0, x0: p.x, y0: p.y, z0: p.z, x1: x, z1: z, y1: terrainAt(S.M.G, x, z) + 0.02 };
  MS.unloads.push(u);
  return u;
}
function updateHome(S, dt, t){
  const H = MS.home;
  H.t += dt;
  const near = S.train.z > TRAIN.stopZ - 260 || S.dog.z > TRAIN.home - 400;
  if(near && H.t > 0.5){ H.t = 0; puff(H.x + 1.6, H.y + 10.2, H.z - 9.6, 1, 4, 0.5, 1.4, 0.2, TR.mood[2] > 0.5 ? '#8fa0c8' : '#eef2f8'); }
  MS.cheer = Math.max(0, MS.cheer - dt);
  const glad = S.ride && S.train.z > TRAIN.stopZ - 90, wild = MS.cheer > 0;
  if(near) for(const k of MS.kids){
    k.g.position.y = k.y + (glad ? Math.abs(Math.sin(t*(wild ? 7 : 4.5) + k.ph))*(wild ? 0.5 : 0.25) : 0);
    const w = glad ? 2.6 + Math.sin(t*10 + k.ph)*0.35 : 0.25 + Math.sin(t*1.5 + k.ph)*0.08;
    k.arms[0].rotation.z = -w; k.arms[1].rotation.z = w;
  }
  for(const u of MS.unloads){
    if(u.t >= 1) continue;
    u.t = Math.min(1, u.t + dt/0.8);
    u.o.g.position.set(lerp(u.x0, u.x1, u.t), lerp(u.y0, u.y1, u.t) + Math.sin(u.t*Math.PI)*5, lerp(u.z0, u.z1, u.t));
    u.o.g.rotation.set(0, u.t*Math.PI*2, 0); u.o.g.scale.setScalar(lerp(u.o.sc, 1, u.t));
  }
}
function updateMission(S, dt, t){
  if(!S.ride && MS.unloads.length){ MS.unloads.length = 0; }
  if(!S.ride) for(const o of TR.gifts) if(o.g.parent !== TR.wagon || o.g.scale.x !== o.sc) stowGift(o);
  updateGunner(S, dt, t);
  updateFoes(S, dt, t);
  updateHome(S, dt, t);
}
function cheerKids(secs){ MS.cheer = secs; }

export { buildHome, updateMission, gunnerThrew, unloadGift, supplyOf, cheerKids };
