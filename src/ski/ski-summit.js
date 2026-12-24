/* Draws what's alive at the top: the skiers pottering about (summit.js moves them), presents
   on their pallets, smoke from the hut and the campfire, and a few birds after crumbs. */
import { clamp, lerp } from '../core/math.js';
import { scene } from '../core/render.js';
import { M, toon } from '../core/materials.js';
import { SIDES, SIZE_NAME, SLED_MAX } from './tuning.js';
import { groundAt, terrainAt } from './terrain.js';
import { presentKey } from './train.js';
import { onPallet } from './sim.js';
import { SCN, textTexture, mergeGeos, mt } from './ski-scene.js';
import { giftMesh, makeSkier, makeSled, poseSkier, poseSled } from './figures.js';
import { chirpSound } from './ski-sound.js';
import { puff } from './ski-train.js';

const TOP = { folk: [], pallets: [], birds: [], smoke: 0, fire: null, bang: null, stacks: [] };

function buildSummit(S){
  const Mtn = S.M;
  TOP.y0 = terrainAt(Mtn.G, 0, 0);
  // pallets: one slatted kit, a present on each, and a name tag that comes up as you get near
  const slats = [];
  for(let k = 0; k < 5; k++) slats.push({ geo: new THREE.BoxGeometry(1.7, 0.07, 0.26), m: mt(0, 0.24, -0.68 + k*0.34) });
  for(const x of [-0.7, 0, 0.7]) slats.push({ geo: new THREE.BoxGeometry(0.16, 0.2, 1.65), m: mt(x, 0.1, 0) });
  const kit = mergeGeos(slats), wood = toon('#b98a55');
  TOP.pallets = Mtn.pallets.map(p => {
    const g = new THREE.Group(), pr = p.present, sd = SIDES[p.side];
    g.position.set(p.x, terrainAt(Mtn.G, p.x, p.z), p.z); g.rotation.y = p.theta;
    const base = M(kit, wood); base.receiveShadow = true;
    const gift = giftMesh(pr); gift.position.y = 0.28; gift.rotation.y = (pr.kg%5 - 2)*0.12;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, map: textTexture([`${pr.icon} ${pr.name}`, `${pr.kg} kg · ${SIZE_NAME(pr.size)}${pr.fragile ? ' · FRAGILE' : ''}`],
      { w: 512, h: 160, bg: '#ffffff', fg: '#1d2b45', border: sd.color, font: 'bold 52px system-ui, sans-serif' }) }));
    tag.scale.set(2.9, 0.9, 1); tag.position.y = 0.95 + pr.size*1.05;
    const done = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.42), new THREE.MeshBasicMaterial({ transparent: true, map: textTexture('✓ on the train', { w: 384, h: 128, bg: '#2fae5a', fg: '#ffffff', font: 'bold 50px system-ui, sans-serif' }) }));
    done.position.y = 0.285; done.rotation.set(-Math.PI/2, 0, Math.PI);
    g.add(base, gift, tag, done);
    SCN.root.add(g);
    return { p, gift, tag, done };
  });
  for(const s of Mtn.stacks){
    const sd = SIDES[s.side], col = sd.key === 'black' ? '#15151a' : sd.color, g = new THREE.Group();
    g.position.set(s.x, terrainAt(Mtn.G, s.x, s.z), s.z); g.rotation.y = s.theta;
    const face = new THREE.MeshBasicMaterial(), edge = toon(col);
    const board = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.4, 0.14), [edge, edge, edge, edge, face, face]);
    board.position.y = 3.3; g.add(board);
    for(const x of [-2.4, 2.4]){ const q = M(new THREE.CylinderGeometry(0.09, 0.11, 3.2, 7), toon('#7a4e2a')); q.position.set(x, 1.5, 0); g.add(q); }
    SCN.root.add(g);
    TOP.stacks.push({ s, sd, col, face, left: -1 });
  }
  // the campfire
  const F = Mtn.fire, fg = new THREE.Group();
  fg.position.set(F.x, terrainAt(Mtn.G, F.x, F.z), F.z);
  const log = new THREE.CylinderGeometry(0.11, 0.11, 1.2, 7), logs = [];
  for(let k = 0; k < 4; k++) logs.push({ geo: log, m: mt(Math.sin(k*1.57)*0.25, 0.3, Math.cos(k*1.57)*0.25, Math.cos(k*1.57)*0.6, k*1.57, 0.5) });
  for(const a of [0.6, 2.7, 4.8]) logs.push({ geo: log, m: mt(Math.sin(a)*2.3, 0.22, Math.cos(a)*2.3, 0, a, Math.PI/2, 2, 1.7, 2) });
  fg.add(M(mergeGeos(logs), toon('#6b4a32')));
  TOP.fire = ['#ff7a1a', '#ffd23f'].map((c, k) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.42 - k*0.17, 1.1 - k*0.35, 7), new THREE.MeshBasicMaterial({ color: c })); m.position.y = 0.75 - k*0.12; fg.add(m); return m; });
  SCN.root.add(fg);
  // skiers and the sled. A pose needs a sim to read, so each gets one that is the real one with
  // itself as the skier.
  TOP.folk = S.folk.map(f => {
    const fig = f.kind === 'sled' ? makeSled(null) : makeSkier(f.jacket);
    const k = Object.assign({}, S.skier, { state: 'ski', air: false, airT: 0, plowT: 0, check: 0, ice: 0, tipT: 0, wobble: 0, stateT: 0 });
    const view = Object.create(S, { skier: { value: k }, trick: { value: null }, cargo: { value: null }, leash: { value: { taut: false, T: 0, strain: 0, attached: false } } });
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
    tag.visible = false;
    scene.add(fig.root, tag);
    return { fig, k, view, tag, tagKind: '' };
  });
  // birds: a round body, a beak, two wings that flap
  const body = mergeGeos([{ geo: new THREE.SphereGeometry(0.13, 8, 6), m: mt(0, 0.16, 0, 0, 0, 0, 1, 0.9, 1.35) }, { geo: new THREE.SphereGeometry(0.085, 8, 6), m: mt(0, 0.3, 0.13) }, { geo: new THREE.BoxGeometry(0.08, 0.02, 0.2), m: mt(0, 0.18, -0.24, 0.3) }]);
  const beak = new THREE.ConeGeometry(0.03, 0.1, 5); beak.rotateX(Math.PI/2); beak.translate(0, 0.3, 0.25);
  const wing = new THREE.BoxGeometry(0.26, 0.02, 0.17); wing.translate(0.14, 0, 0);
  for(let i = 0; i < 8; i++){
    const g = new THREE.Group(), col = toon(i%3 ? '#c8402f' : '#4a6fa8'), dk = toon('#3a3f4c');
    const L = new THREE.Mesh(wing, dk), R = new THREE.Mesh(wing, dk);
    L.position.set(0.08, 0.2, 0); R.position.set(-0.08, 0.2, 0); R.rotation.y = Math.PI;
    g.add(new THREE.Mesh(body, col), new THREE.Mesh(beak, toon('#ffb020')), L, R);
    SCN.root.add(g);
    TOP.birds.push({ g, L, R, x: 0, z: 0, y: 0, yaw: i, t: Math.random()*3, fly: null, i });
  }
  TOP.birds.forEach(b => { const q = birdSpot(b); b.x = q.x; b.z = q.z; });
}
let flock = 0;
function birdSpot(b){
  const F = [[-1.5, 22], [0.7, 24], [2.6, 34], [4.0, 27], [-0.1, 44]][flock%5], a = F[0] + (b.i%4 - 1.5)*0.05, r = F[1] + Math.floor(b.i/4)*1.6 + (b.i*0.61)%0.8;
  return { x: Math.sin(a)*r, z: Math.cos(a)*r };
}
function updateBirds(S, dt, t){
  const d = S.dog;
  // one takes fright, they all go
  if(!TOP.birds.some(b => b.fly) && TOP.birds.some(b => Math.hypot(b.x - d.x, b.z - d.z) < 6.5 || S.folk.some(f => f.kind === 'ski' && f.speed > 1 && Math.hypot(b.x - f.x, b.z - f.z) < 1.6))){
    if(!S.finished && S.zone < 0) chirpSound();
    flock += 1 + Math.floor(Math.random()*3);
    for(const b of TOP.birds) b.fly = { t: -Math.random()*0.35, x0: b.x, z0: b.z, to: birdSpot(b) };
  }
  for(const b of TOP.birds){
    let flap = 0, y = 0;
    if(b.fly){
      const f = b.fly; f.t += dt;
      const u = clamp(f.t/3.2, 0, 1), e = u*u*(3 - 2*u);
      b.x = lerp(f.x0, f.to.x, e) + Math.sin(e*Math.PI)*Math.sin(b.i)*4; b.z = lerp(f.z0, f.to.z, e) + Math.sin(e*Math.PI)*Math.cos(b.i*2)*4;
      y = Math.sin(Math.pow(u, 0.7)*Math.PI)*(7 + b.i%3);
      b.yaw = Math.atan2(f.to.x - f.x0, f.to.z - f.z0);
      flap = u > 0 ? Math.sin(t*34 + b.i) : 0;
      if(u >= 1) b.fly = null;
    }else{
      b.t -= dt;
      if(b.t < 0){ b.t = 0.6 + Math.random()*2.2; b.yaw += (Math.random() - 0.5)*2; b.hop = 0.25; }
      if(b.hop > 0){ b.hop -= dt; b.x += Math.sin(b.yaw)*dt*0.9; b.z += Math.cos(b.yaw)*dt*0.9; y = Math.sin(clamp(b.hop/0.25, 0, 1)*Math.PI)*0.12; }
    }
    b.g.position.set(b.x, groundAt(S.M, b.x, b.z) + y, b.z);
    b.g.rotation.set(!b.fly && b.t > 0.4 && Math.sin(t*3 + b.i*2) > 0.5 ? 0.6 : 0, b.yaw, 0);        // pecking
    b.L.rotation.z = b.fly ? flap*0.9 : -1.2; b.R.rotation.z = b.fly ? flap*0.9 : -1.2;
  }
}
function setTag(o, kind){
  if(o.tagKind === kind) return;
  o.tagKind = kind;
  const T = { sled: ['🛷 SLED', 1.7], hail: ['👋 CLIP ME IN!', 3], bark: ['🐾 BARK!', 1.8] }[kind];
  o.tag.visible = !!T;
  if(!T) return;
  o.tag.material.map = textTexture(T[0], { w: kind === 'hail' ? 512 : 256, h: 96, bg: kind === 'hail' ? '#ffd23f' : '#ffffff', fg: '#1d2b45', border: kind === 'hail' ? '#ff8f2d' : '#7a8aa5', font: 'bold 46px system-ui, sans-serif' });
  o.tag.material.needsUpdate = true;
  o.tag.scale.set(T[1], kind === 'hail' ? 0.56 : 0.64, 1);
}
function updateSummit(S, dt, t, menu){
  const here = menu || S.zone < 0 || Math.hypot(S.dog.x, S.dog.z) < 150, d = S.dog;
  // the nearest skier wears a "bark!" tag until you do
  let near = null, nd = 15;
  if(S.mode === 'solo' && S.zone < 0 && !menu) for(const f of S.folk) if(f.kind === 'ski' && f.state !== 'hail'){ const q = Math.hypot(f.x - d.x, f.z - d.z); if(q < nd){ nd = q; near = f; } }
  if(S.folk.some(f => f.state === 'hail')) near = null;
  S.folk.forEach((f, i) => {
    const o = TOP.folk[i], on = here && S.hitched !== i;
    o.fig.root.visible = on;
    if(!on){ setTag(o, ''); return; }
    const k = o.k;
    k.x = f.x; k.z = f.z; k.y = f.y; k.yaw = f.yaw; k.speed = f.speed; k.yawRate = f.yawRate; k.state = f.state === 'hail' ? 'wait' : 'ski';
    (f.kind === 'sled' ? poseSled : poseSkier)(o.fig, o.view, dt || 0.016);
    if(f.kind === 'ski' && f.state === 'rest') o.fig.head.rotation.y = Math.sin(t*0.8 + i*2)*0.7;      // having a look round
    else if(f.kind === 'ski') o.fig.head.rotation.y = 0;
    setTag(o, f.kind === 'sled' ? (S.mode === 'solo' && !menu ? 'sled' : '') : f.state === 'hail' ? 'hail' : f === near ? 'bark' : '');
    o.tag.position.set(f.x, f.y + (f.kind === 'sled' ? 1.5 : 2.75) + Math.sin(t*2.5 + i)*0.08, f.z);
  });
  for(const b of TOP.birds) b.g.visible = here;
  if(!here) return;
  for(const o of TOP.pallets){
    const on = onPallet(S, o.p), gone = S.depot.has(presentKey(o.p.side, o.p.id));
    o.gift.visible = on; o.done.visible = gone;
    const q = Math.hypot(o.p.x - d.x, o.p.z - d.z);
    o.tag.visible = on && !(S.cargo && S.cargo.items.length >= SLED_MAX) && !menu && q < 26;
    o.tag.material.opacity = clamp((26 - q)/8, 0, 1);
  }
  for(const o of TOP.stacks){
    const left = S.M.pallets.filter(p => p.side === o.s.side && !S.depot.has(presentKey(p.side, p.id))).length;
    if(left === o.left) continue;
    o.left = left;
    o.face.map = textTexture([`${o.sd.sym} ${o.sd.name}`, left ? `${left} present${left > 1 ? 's' : ''} to deliver` : '✓ all on the train'], { w: 768, h: 192, bg: '#fdfdf8', fg: o.col, border: o.col, font: 'bold 78px system-ui, sans-serif' });
    o.face.needsUpdate = true;
  }
  TOP.fire.forEach((m, k) => m.scale.set(1 + Math.sin(t*13 + k)*0.12, 1 + Math.sin(t*17 + k*2)*0.22, 1 + Math.cos(t*11 + k)*0.12));
  TOP.smoke += dt;
  if(TOP.smoke > 0.55){
    TOP.smoke = 0;
    const F = S.M.fire, h = S.M.lodges[0], a = h.yaw;
    puff(h.x + Math.cos(a)*h.w*0.3, 10.4 + TOP.y0, h.z - Math.sin(a)*h.w*0.3, 0.9, 4, 0.7, 1.3, 0.2, '#eef2f8');
    if(Math.random() < 0.6) puff(F.x, 2.2 + TOP.y0, F.z, 0.5, 2.6, 0.4, 1.3, 0.1, '#c9d0da');
  }
  updateBirds(S, dt, t);
}

export { buildSummit, updateSummit };
