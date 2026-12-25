/* Draws wildlife.js's animals. The rigs are the suite's shared ones (city/animal-models.js
   -- the same rabbits, squirrels and deer Pup Trails uses); the wolf is a quadruped built
   here from the same generator, since the suite has no wolf. Rigs face +x, so each sits
   in a holder turned -pi/2, the same trick figures.js uses for the pup.

   One model per live animal, keyed by id, made on first sight and thrown away when the
   sim drops the animal. Blob shadows only (no shadow casting): at the distances you see
   wildlife from, the sun's +/-24 m shadow box would drop most real ones anyway. */
import { clamp, lerp, mulberry32 } from '../core/math.js';
import { scene } from '../core/render.js';
import { makeAnimalModel, quadruped } from '../city/animal-models.js';
import { SPECIES } from '../data/species.js';
import { WILD } from './tuning.js';
import { M, toon } from '../core/materials.js';
import { textTexture, emitSparks, emitSpray } from './ski-scene.js';

const FAUNA = { models: new Map(), rnd: mulberry32(5), seen: new Set(), onStomp: null };
/* main.js hears each of Bigfoot's footfalls here (sound + a shake that grows as he nears) */
function setStompHandler(fn){ FAUNA.onStomp = fn; }

function buildWolf(){
  return quadruped({ body: '#7d8088', belly: '#dadce1', len: 0.95, r: 0.42, legL: 0.72, legR: 0.075, legs: '#5a5d64',
    headR: 0.3, snoutL: 0.85, snoutW: 0.7, neckLen: 0.16, neckUp: 0.5, nose: '#1d1d22',
    ears: 'point', tail: 'bushy', tailCol: '#6c6f77', tailTip: '#2f3136' });
}
/* Bigfoot, built facing +z (the sim's forward) so he needs no holder turn. ~2.7 m tall. */
function buildBigfoot(){
  const fur = toon('#6b4a33'), dark = toon('#4a3222'), face = toon('#b08a68');
  const g = new THREE.Group();
  const body = new THREE.Group(); body.position.y = 1.05; g.add(body);
  const torso = M(new THREE.SphereGeometry(1, 16, 12), fur);
  torso.scale.set(0.62, 0.78, 0.46); torso.position.y = 0.62; body.add(torso);
  const belly = M(new THREE.SphereGeometry(1, 14, 10), face);
  belly.scale.set(0.42, 0.5, 0.2); belly.position.set(0, 0.5, 0.3); body.add(belly);
  const head = new THREE.Group(); head.position.set(0, 1.42, 0.08); body.add(head);
  const skull = M(new THREE.SphereGeometry(0.33, 14, 12), fur); skull.scale.set(1, 1.1, 0.95); head.add(skull);
  const mask = M(new THREE.SphereGeometry(0.24, 12, 10), face); mask.scale.set(1, 0.85, 0.6); mask.position.set(0, -0.04, 0.2); head.add(mask);
  const brow = M(new THREE.BoxGeometry(0.42, 0.08, 0.12), dark); brow.position.set(0, 0.1, 0.3); head.add(brow);
  for(const sx of [-1, 1]){
    const eye = M(new THREE.SphereGeometry(0.05, 8, 6), toon('#ffffff')); eye.position.set(sx*0.1, 0.03, 0.33); head.add(eye);
    const pupil = M(new THREE.SphereGeometry(0.025, 6, 5), toon('#111111')); pupil.position.set(sx*0.1, 0.03, 0.375); head.add(pupil);
  }
  const mouth = M(new THREE.BoxGeometry(0.2, 0.05, 0.05), toon('#3a1a14')); mouth.position.set(0, -0.14, 0.32); head.add(mouth);
  const arms = [], legs = [];
  for(const sx of [-1, 1]){
    const sh = new THREE.Group(); sh.position.set(sx*0.62, 1.1, 0); body.add(sh);
    const arm = M(new THREE.CylinderGeometry(0.15, 0.12, 1.2, 8), fur); arm.position.y = -0.6; sh.add(arm);
    const hand = M(new THREE.SphereGeometry(0.17, 10, 8), dark); hand.position.y = -1.25; sh.add(hand);
    arms.push(sh);
    const hip = new THREE.Group(); hip.position.set(sx*0.28, 1.05, 0); g.add(hip);
    const leg = M(new THREE.CylinderGeometry(0.2, 0.17, 0.95, 8), fur); leg.position.y = -0.5; hip.add(leg);
    const foot = M(new THREE.BoxGeometry(0.32, 0.16, 0.62), dark); foot.position.set(0, -1.0, 0.12); hip.add(foot);
    legs.push(hip);
  }
  return { g, refs: { body, head, arms, legs }, biped: true };
}

/* Arcade readability: every critter carries a floating icon (drawn through trees) and a
   ring on the snow. Chase targets glow red; wolves and Bigfoot get a warning badge. */
const RING_GEO = new THREE.RingGeometry(0.85, 1.15, 28);
RING_GEO.rotateX(-Math.PI/2);
function badgeTex(icon, ring){
  return textTexture(icon, { w: 128, h: 128, bg: null, font: '70px system-ui, sans-serif', fg: '#ffffff', disc: ring });
}
function addMarker(m, kind){
  const danger = kind === 'wolf' || kind === 'bigfoot';
  const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTex(danger ? '⚠️' : WILD[kind].icon, danger ? '#ff2b3b' : '#ffd23f'),
    depthTest: false, transparent: true }));
  icon.renderOrder = 6;
  icon.scale.set(1.3, 1.3, 1);
  const ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: danger ? '#ff2b3b' : '#ffd23f', transparent: true,
    opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  m.holder.parent.add(icon, ring);
  m.icon = icon; m.ring = ring; m.danger = danger; m.iconH = kind === 'bigfoot' ? 3.6 : kind === 'deer' ? 2.4 : kind === 'wolf' ? 2.4 : 1.5;
}

function makeFaunaModel(kind){
  if(kind === 'bigfoot'){
    const b = buildBigfoot();
    const holder = new THREE.Group();
    holder.add(b.g);
    holder.traverse(o => { if(o.isMesh) o.castShadow = true; });
    scene.add(holder);
    const m = { holder, inner: b.g, refs: b.refs, biped: true, hopper: false, ph: 0, s: 1 };
    addMarker(m, kind);
    return m;
  }
  const b = kind === 'wolf' ? buildWolf() : makeAnimalModel(kind, FAUNA.rnd);
  const holder = new THREE.Group();
  const s = WILD[kind].scale*((SPECIES[kind] && SPECIES[kind].scale) || 1);
  b.g.rotation.y = -Math.PI/2;
  b.g.scale.setScalar(s);
  holder.add(b.g);
  holder.traverse(o => { if(o.isMesh) o.castShadow = false; });
  scene.add(holder);
  const m = { holder, inner: b.g, refs: b.refs || {}, hopper: !!b.hopper, ph: Math.random()*6, s };
  addMarker(m, kind);
  return m;
}
function dropModel(m){
  scene.remove(m.holder);
  if(m.icon){ scene.remove(m.icon, m.ring); m.icon.material.dispose(); m.ring.material.dispose(); }
  m.holder.traverse(o => { if(o.geometry) o.geometry.dispose(); });
}

function updateFauna(S, dt){
  const list = S.wild.list;
  FAUNA.seen.clear();
  for(const a of list){
    FAUNA.seen.add(a.id);
    let m = FAUNA.models.get(a.id);
    if(!m){ m = makeFaunaModel(a.kind); FAUNA.models.set(a.id, m); }
    const sp = Math.hypot(a.vx, a.vz);
    m.holder.position.set(a.x, a.y, a.z);
    m.holder.rotation.y = a.yaw;
    let lift = 0, scale = 1;
    if(a.state === 'caught'){
      // a happy hop and gone: tagged, not hurt
      lift = Math.sin(Math.min(1, a.t*2.5)*Math.PI)*0.9;
      scale = clamp(1.3 - a.t, 0, 1);
    }else if(a.state === 'treed'){
      lift = a.t*3.2;                                 // up the trunk...
      scale = clamp(1.4 - a.t*1.1, 0, 1);              // ...and into the branches
    }else if(a.state === 'dart') lift = Math.abs(Math.sin(a.t*9))*0.5;     // long, springing bounds into the trees
    if(m.biped){
      poseBigfoot(m, a, sp, dt, S);
    }else if(m.hopper){
      m.ph += dt*(sp > 0.3 ? 4 + sp*1.4 : 0);
      if(sp > 0.3) lift += Math.abs(Math.sin(m.ph))*0.35*m.s;
    }else{
      m.ph += dt*(sp > 0.2 ? 3 + sp*1.5 : 0);
      const amp = clamp(sp/7, 0, 0.75);
      const legs = m.refs.legs || [];
      legs.forEach((leg, i) => { leg.rotation.z = Math.sin(m.ph + ((i === 0 || i === 3) ? 0 : Math.PI))*amp; });
      if(a.kind === 'deer' && sp > 4) lift += Math.abs(Math.sin(m.ph))*0.45;   // bounding
      if(m.refs.headG){
        const want = a.kind === 'wolf' && a.state === 'grab' ? -0.55 : (sp < 0.2 && a.kind === 'deer' ? -0.7 : 0);
        m.refs.headG.rotation.z = lerp(m.refs.headG.rotation.z, want, Math.min(1, dt*6));
      }
      if(m.refs.tailG) m.refs.tailG.rotation.x = Math.sin(m.ph*1.3)*0.4;
    }
    if(!m.biped) m.inner.position.y = lift;
    m.holder.scale.setScalar(scale);
    m.holder.visible = scale > 0.01;
    // marker: bobbing badge and a pulsing ring; the one you're chasing goes red and big
    const chased = S.chasing === a.id;
    const t = performance.now()/1000;
    const live = scale > 0.6 && a.state !== 'leave' && !(a.kind === 'bigfoot' && a.state === 'swing');
    m.icon.visible = m.ring.visible = live;
    if(live){
      m.icon.position.set(a.x, a.y + lift + m.iconH + Math.sin(t*4 + a.id)*0.15, a.z);
      const pulse = 1 + Math.sin(t*(chased || m.danger ? 10 : 4))*0.12;
      const big = chased ? 1.6 : (a.state === 'flee' || a.state === 'dart' || a.state === 'chase' || a.state === 'cross' ? 1.25 : 1);
      m.icon.scale.setScalar(1.3*big*pulse);
      m.ring.position.set(a.x, a.y + 0.06, a.z);
      m.ring.scale.setScalar((a.kind === 'bigfoot' ? 1.8 : a.kind === 'deer' ? 1.3 : 1)*big*pulse);
      if(!m.danger) m.ring.material.color.set(chased ? '#ff3b1f' : '#ffd23f');
    }
    // a fleeing critter throws up a glittering trail; a charging menace kicks up snow
    if(dt > 0 && sp > 3){
      m.fx = (m.fx || 0) + dt*sp*(m.danger ? 1.2 : 2.2);
      while(m.fx >= 1){
        m.fx -= 1;
        if(m.danger) emitSpray(a.x, a.y, a.z, -a.vx*0.15, -a.vz*0.15, 2, 1.5);
        else emitSparks(a.x - a.vx*0.05, a.y + 0.3, a.z - a.vz*0.05, chased ? 0xff6a1f : 0xffe066, 1, 1.2);
      }
    }
  }
  for(const [id, m] of FAUNA.models){
    if(!FAUNA.seen.has(id)){ dropModel(m); FAUNA.models.delete(id); }
  }
  updateBalls(S);
  updateBoarders(S, dt);
}
/* his snowballs, and a ring on the snow closing in on where each will land */
const BALLS = [], LAND_GEO = new THREE.RingGeometry(0.9, 1.02, 36), DOT_GEO = new THREE.CircleGeometry(0.16, 16);
LAND_GEO.rotateX(-Math.PI/2); DOT_GEO.rotateX(-Math.PI/2);
function updateBalls(S){
  const list = S.wild.balls;
  while(BALLS.length < list.length){
    const b = M(new THREE.IcosahedronGeometry(0.42, 1), toon('#ffffff')); b.castShadow = true;
    const r = new THREE.Mesh(LAND_GEO, new THREE.MeshBasicMaterial({ color: '#ff2b3b', transparent: true, opacity: 0.9, depthTest: false, depthWrite: false })); r.renderOrder = 5;
    r.add(new THREE.Mesh(DOT_GEO, r.material));
    scene.add(b, r); BALLS.push([b, r]);
  }
  BALLS.forEach(([b, r], i) => {
    const q = list[i]; b.visible = r.visible = !!q;
    if(!q) return;
    b.position.set(q.x, q.y, q.z); b.rotation.set(q.k*9, q.k*5, 0);
    r.position.set(q.x1, q.y1 - 0.25, q.z1); r.scale.setScalar(1.35 + (1 - Math.min(1, q.k))*1.9);
  });
}
function poseBigfoot(m, a, sp, dt, S){
  const R = m.refs, t = performance.now()/1000;
  m.ph += dt*(sp > 0.5 ? 2 + sp*0.55 : 0);
  // a footfall every half stride, driven by the same phase the legs swing on
  const step = Math.floor(m.ph/Math.PI);
  if(step !== m.step){
    m.step = step;
    if(FAUNA.onStomp && (a.state === 'chase' || a.state === 'leave') && dt > 0) FAUNA.onStomp(a);
  }
  let lean = 0, armX = 0, armZ = 0.15, legAmp = 0, bob = 0, headZ = 0;
  if(a.state === 'lurk'){
    lean = 0.08; armZ = 0.25 + Math.sin(t*2)*0.05;
    m.holder.rotation.z = Math.sin(t*1.4)*0.08;        // swaying, peeking from the trees
    headZ = Math.sin(t*1.1)*0.4;
  }else if(a.state === 'chase' || a.state === 'leave'){
    lean = 0.3; legAmp = 0.85; armX = 1.0; bob = Math.abs(Math.sin(m.ph))*0.12;
    m.holder.rotation.z = 0;
  }else if(a.state === 'stun'){
    // hands over his ears, head shaking: that bark hurt
    for(const sh of R.arms) { sh.rotation.x = -0.2; }
    R.arms[0].rotation.z = -2.6; R.arms[1].rotation.z = 2.6;
    R.head.rotation.y = Math.sin(t*18)*0.35;
    R.body.rotation.x = -0.1;
    for(const L of R.legs) L.rotation.x = 0;
    m.inner.position.y = 0;
    return;
  }else if(a.state === 'swing'){
    lean = -0.3; armX = -1.45; armZ = 0.1;              // leaning back, arms out on the leash
  }
  else if(a.state === 'taunt'){
    // hopping about, thumping his chest
    const h = Math.abs(Math.sin(t*7)); bob = sp > 1 ? Math.abs(Math.sin(m.ph))*0.1 : h*0.32; legAmp = sp > 1 ? 0.6 : 0; lean = -0.12; headZ = Math.sin(t*7)*0.25;
    m.holder.rotation.z = Math.sin(t*3.5)*0.08;
  }
  R.body.rotation.x = lean;
  R.head.rotation.y = headZ;
  R.legs.forEach((L, i) => { L.rotation.x = Math.sin(m.ph + i*Math.PI)*legAmp; });
  R.arms.forEach((sh, i) => {
    const sx = i === 0 ? -1 : 1;
    sh.rotation.x = a.state === 'swing' ? armX : -Math.sin(m.ph + i*Math.PI)*armX;
    sh.rotation.z = sx*armZ;
    if(a.state === 'taunt'){ sh.rotation.x = -1.25 + Math.sin(t*14 + i*Math.PI)*0.35; sh.rotation.z = -sx*0.55; }
  });
  // a snowball on its way: arm right back, then over
  m.thr = a.wind > 0 ? 1 : Math.max(0, (m.thr || 0) - dt*3.5);
  if(a.wind > 0){ R.arms[1].rotation.set(-3.1 - Math.min(0.5, a.wind), 0, 0.35); R.body.rotation.x = -0.18; }
  else if(m.thr > 0) R.arms[1].rotation.set(-3.4 + (1 - m.thr)*3, 0, 0.2);
  if(!m.held){ m.held = M(new THREE.SphereGeometry(0.34, 10, 8), toon('#ffffff')); m.held.position.y = -1.5; R.arms[1].add(m.held); }
  m.held.visible = a.wind > 0;
  m.inner.position.y = bob;
}

/* ------------------------------------------------------------------ snowboarding squirrels
   A squirrel (the shared rig, which faces +x) standing side-on on a board that points
   down the hill (+z) -- which is just how a snowboarder stands. Leans into its carves,
   spins its 360s, wobbles after a bump. */
const BOARD_COLS = ['#ff4f7a', '#2f7fd8', '#ffd23f', '#2fae5a', '#a259ff'];
const BMODELS = new Map(), BSEEN = new Set();
function makeBoarderModel(b){
  const holder = new THREE.Group();
  const lean = new THREE.Group();
  holder.add(lean);
  const board = M(new THREE.BoxGeometry(0.42, 0.06, 1.45), toon(BOARD_COLS[b.color%BOARD_COLS.length]));
  board.position.y = 0.05;
  const nose = M(new THREE.BoxGeometry(0.42, 0.06, 0.2), toon(BOARD_COLS[b.color%BOARD_COLS.length]));
  nose.position.set(0, 0.11, 0.78); nose.rotation.x = -0.5;
  const tail = nose.clone(); tail.position.z = -0.78; tail.rotation.x = 0.5;
  lean.add(board, nose, tail);
  const sq = makeAnimalModel('squirrel', FAUNA.rnd);
  const s = 1.9*((SPECIES.squirrel && SPECIES.squirrel.scale) || 1);
  sq.g.scale.setScalar(s);
  sq.g.position.y = 0.08;
  lean.add(sq.g);
  // little goggles, for style
  const gog = M(new THREE.TorusGeometry(0.07, 0.02, 5, 10), toon('#ff8c2a'));
  gog.position.set(0.34*s, 0.62*s, 0); gog.rotation.y = Math.PI/2;
  lean.add(gog);
  scene.add(holder);
  return { holder, lean, sq, ph: 0 };
}
function updateBoarders(S, dt){
  BSEEN.clear();
  const list = S.boarders ? S.boarders.list : [];
  for(const b of list){
    BSEEN.add(b.id);
    let m = BMODELS.get(b.id);
    if(!m){ m = makeBoarderModel(b); BMODELS.set(b.id, m); }
    m.holder.position.set(b.x, b.y, b.z);
    m.holder.rotation.y = b.yaw + b.spin;
    const leanWant = clamp(-(b.carve || 0)*0.06, -0.55, 0.55) + (b.wobble > 0 ? Math.sin(b.wobble*30)*0.3 : 0);
    m.lean.rotation.z = lerp(m.lean.rotation.z, leanWant, Math.min(1, dt*8));
    m.lean.rotation.x = b.air ? -0.25 : 0;
    m.sq.g.position.y = b.air ? 0.0 : 0.08;
    if(dt > 0 && !b.air){
      m.ph += dt*(4 + Math.abs(b.carve || 0)*0.8);
      if(m.ph > 1){ m.ph = 0; emitSpray(b.x, b.y, b.z, -(b.vx || 0)*0.2, -(b.vz || 0)*0.2, 2, 1.6); }
    }
  }
  for(const [id, m] of BMODELS){
    if(!BSEEN.has(id)){ dropModel(m); BMODELS.delete(id); }
  }
}

function clearFauna(){
  for(const m of FAUNA.models.values()) dropModel(m);
  FAUNA.models.clear();
}

export { buildBigfoot, updateFauna, clearFauna, setStompHandler };
