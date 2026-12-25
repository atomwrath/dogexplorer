/* Pup Slopes -- skijoring with your pup. Entry point: menu, game loop, camera, HUD.

   Data flow, one way: terrain.js plans the mountain -> sim.js moves pup, skier and leash
   -> this file reads the sim to pose figures.js and ski-scene.js, drains S.events into
   sounds, toasts and particles, and draws the HUD. Nothing here changes physics. */
import { clamp, lerp } from '../core/math.js';
import { renderer, scene, camera, resize, warmUp } from '../core/render.js';
import { QUALITY, watchFrame, onQualityChange } from '../core/quality.js';
import { cullFar } from './ski-perf.js';
import { stepSound, initAudio, setAudioMuted, isAudioMuted, barkSound, thudSound, bonkSound, cheerSound, goTone, yipHigh, jumpSound, catchSound, warnGrowl } from '../core/audio.js';
import { kennelPups, loadKennel, addPups, parsePupFile, onKennelChange } from '../data/kennel.js';
import { PRESETS } from '../creator/presets.js';
import { DEFAULTS, randomPupParams } from '../dog/params.js';
import { buildDog } from '../dog/build.js';
import { renderProfile, pixelsToDataURL } from '../core/profile-icon.js';
import { LIFT, SLED_MAX, SKI, SIDES, TRAILS, END, MODS, WILD, POINTS, TRAIN, MISSION, comboOf, pupHandling } from './tuning.js';
import { trackX, buildMountain, groundAt, terrainAt, trailLen } from './terrain.js';
import { takeLift, makeSim, stepSim, resetToSummit, setPupSize, setMode, unhitch, canUnhitch, endRun } from './sim.js';
import { makePup, posePup, pupAnchorWorld, makeSkier, poseSkier, makeSled, poseSled, skierAnchorWorld, makeLeash, updateLeash, disposeLeash, disposeFigure } from './figures.js';
import { buildScene, updateScene, emitSpray, emitSparks, floatSprite, flyBone } from './ski-scene.js';
import { updateEndless } from './ski-endless.js';
import { trainLoad, trainReady, dropOff, canBoardTrain } from './train.js';
import { missionAt, gunnerSpot, sightOf, eyeSpot } from './mission.js';
import { buildHome, updateMission, gunnerThrew, unloadGift, supplyOf, cheerKids } from './ski-mission.js';
import { stepFolk } from './summit.js';
import { seatPoint, liftPath, leaveLift } from './lift.js';
import { buildLift, updateLift } from './ski-lift.js';
import { buildSummit, updateSummit } from './ski-summit.js';
import { buildTrain, updateTrain, clearMood } from './ski-train.js';
import { buildMap, drawMap } from './ski-map.js';
import { updateFauna, setStompHandler } from './ski-fauna.js';
import { buildTracks, updateTracks } from './ski-tracks.js';
import { initSkiInput, readSkiInput, setAiming, skiTouch, resetSkiInput } from './ski-input.js';
import { chargeSound, chairSound, throwSound, splatSound, alarmSound, sadSound, whistleSound, chuffSound, heyoSound, twangSound, iceSound, boostSound, trickSound, goldenSound, stompSound, whoaSound, howlSound, roarSound, startSkiLoops, setSkiSound, gateChime, missBuzz, snapSound, clipSound, modSound, treatSound, lickSound, whooshSound } from './ski-sound.js';

const $ = id => document.getElementById(id);
const CAMS = [
  // high enough, and far enough to one side, to see the pup and the leash past the skier
  { name: 'Chase', back: 10.5, up: 6.9, ahead: 7, lag: 4.5, side: 3.2 },
  { name: 'High', back: 9, up: 13, ahead: 7, lag: 4 },
  { name: 'Overhead', back: 5, up: 21, ahead: 5, lag: 3 },
];
const STORE = 'pupSlopes.v3', STORE_OLD = 'pupSlopes.v2';      // v3: new trails again, so the old bests and bones mean nothing now
const HOW = { solo: '🐾', ski: '⛷️', sled: '🛷' };

const G = {
  M: null, S: null, pup: null, skier: null, leash: null,
  screen: 'loading', pick: null, jacket: '#e2453f', cam: 0,
  camPos: new THREE.Vector3(0, 40, -60), camLook: new THREE.Vector3(), camDir: new THREE.Vector3(0, 0, 1),
  shake: 0, toastT: 0, sprayAcc: 0, last: 0, menuT: 0, hint: 0, best: {}, runShown: false,
  firstRun: true, resultsAt: 0, depot: [], gunners: [], times: {}, given: 0, trains: 0, tipBy: 0, supplies: [], fresh: false, mate: null, turn: 0, snap: 0, chuff: 0, endBest: null, bestNote: '', golden: [], party: 0, iceTold: false,
};

/* ================================================================== persistence */
function loadPrefs(){
  try{
    const p = JSON.parse(localStorage.getItem(STORE) || 'null') || {};
    if(!p.pick){ const o = JSON.parse(localStorage.getItem(STORE_OLD) || '{}'); p.pick = o.pick; if(p.cam == null) p.cam = o.cam; if(p.muted == null) p.muted = o.muted; }
    if(p.endBest && p.endBest.dist) G.endBest = p.endBest;
    if(p.cam != null) G.cam = p.cam%CAMS.length;
    if(p.best) G.best = p.best;
    if(Array.isArray(p.depot)) G.depot = p.depot;
    if(Array.isArray(p.supplies)) G.supplies = p.supplies;
    if(p.trains) G.trains = p.trains;
    if(p.given) G.given = p.given;
    G.gunners = (Array.isArray(p.gunners) ? p.gunners : p.gunner ? [p.gunner] : []).filter(q => q && q.jacket).slice(0, MISSION.crew).map(q => ({ jacket: String(q.jacket) }));
    if(p.times && typeof p.times === 'object') G.times = p.times;
    if(Array.isArray(p.golden)) G.golden = p.golden;
    if(p.pick && p.pick.params) G.pick = p.pick;
    if(p.muted) setAudioMuted(true);
  }catch(e){}
}
function savePrefs(){
  try{
    localStorage.setItem(STORE, JSON.stringify({ cam: G.cam, best: G.best, endBest: G.endBest, pick: G.pick, muted: isAudioMuted(), golden: G.golden, depot: G.depot, supplies: G.supplies, gunners: G.gunners, times: G.times, given: G.given, trains: G.trains }));
  }catch(e){}
}

/* ================================================================== menu */
const ICONS = new Map();
function pupIcon(params){
  const key = JSON.stringify(params);
  if(ICONS.has(key)) return ICONS.get(key);
  let url = '';
  try{
    const b = buildDog(Object.assign({}, DEFAULTS, params));
    const img = renderProfile(renderer, b.group);
    url = img ? pixelsToDataURL(img) : '';
    b.group.traverse(o => { if(o.geometry) o.geometry.dispose(); });
  }catch(e){ url = ''; }
  ICONS.set(key, url);
  return url;
}
function pupList(){
  const out = [];
  if(kennelPups.length) out.push({ group: 'My pups' });
  kennelPups.forEach(k => out.push({ name: k.name || 'Pup', sub: 'from Pup Creator', params: Object.assign({}, DEFAULTS, k.params) }));
  out.push({ group: 'Starter pups' });
  PRESETS.forEach(p => out.push({ name: p.label, sub: p.sub, params: Object.assign({}, DEFAULTS, p.o, { name: p.label }) }));
  if(G.pick && G.pick.random) { out.push({ group: 'Random' }); out.push(G.pick); }
  return out;
}
function samePup(a, b){ return a && b && JSON.stringify(a.params) === JSON.stringify(b.params); }
function renderPupGrid(){
  const grid = $('pupGrid');
  grid.innerHTML = '';
  const list = pupList();
  if(!G.pick) G.pick = list.find(x => x.params);
  for(const it of list){
    if(it.group){
      const h = document.createElement('div'); h.className = 'grp'; h.textContent = it.group;
      grid.appendChild(h); continue;
    }
    const b = document.createElement('button');
    b.className = 'pup' + (samePup(it, G.pick) ? ' on' : '');
    b.setAttribute('role', 'option');
    const img = document.createElement('img'); img.alt = '';
    img.src = pupIcon(it.params);
    const n = document.createElement('b'); n.textContent = it.name;
    const s = document.createElement('small'); s.textContent = it.sub || '';
    b.append(img, n, s);
    b.addEventListener('click', () => { G.pick = it; savePrefs(); renderPupGrid(); });
    grid.appendChild(b);
  }
  showPupCard();
}
function showPupCard(){
  const p = G.pick;
  if(!p) return;
  $('pupPic').src = pupIcon(p.params);
  $('pupName').textContent = p.name;
  const h = pupHandling(p.params.size || 1);
  $('stSpeed').style.width = Math.round(clamp((h.run - 8)/3.2, 0.1, 1)*100) + '%';
  $('stPull').style.width = Math.round(clamp((h.force - 300)/520, 0.1, 1)*100) + '%';
  $('stAgile').style.width = Math.round(clamp((h.turn - 1.9)/1.3, 0.1, 1)*100) + '%';
}
function fmtTime(t){
  const m = Math.floor(t/60), s = t - m*60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
}
function starText(st){ return (st || []).map(v => v ? '★' : '☆').join('') || '☆☆☆'; }
/* golden bones found on trail i: ids are stable because the mountain is built from a fixed seed */
function goldenOn(i){
  const all = G.M ? G.M.golden.filter(b => b.side === i) : [];
  return [all.filter(b => G.golden.includes(b.id)).length, all.length];
}
function renderBest(){
  const ol = $('bestList');
  ol.innerHTML = '';
  const row = (left, right) => {
    const li = document.createElement('li'), l = document.createElement('span'), r = document.createElement('span');
    l.innerHTML = left; r.innerHTML = right;
    li.append(l, r); ol.appendChild(li);
  };
  TRAILS.forEach((sd, i) => {
    const b = G.best[sd.key], [got, of] = goldenOn(i);
    row(`<b style="color:${sd.color}">${sd.sym}</b> ${sd.name}`,
        `<i class="stars">${starText(b && b.stars)}</i> ${b ? `${HOW[b.how] || ''} ${b.score}` : '—'} · ⏱ ${G.times[sd.key] ? fmtTime(G.times[sd.key].t) : '—'} <small>🦴${got}/${of}</small>`);
  });
  row('∿ Freestyle, any way down', G.times.free ? `${HOW[G.times.free.how] || ''} ⏱ ${fmtTime(G.times.free.t)}` : '—');
  row('🎁 On the train', `${G.depot.length + G.supplies.length} / ${MISSION.need}${G.gunners.length ? ' ' + '⛷️'.repeat(G.gunners.length) : ''}`);
  row('🏠 Delivered to the orphanage', G.given ? `${G.given} <small>🚂 ×${G.trains}</small>` : '—');
  row(`<b style="color:${SIDES[END].color}">${SIDES[END].sym}</b> ${SIDES[END].name}`, G.endBest ? `${HOW[G.endBest.how] || ''} ${G.endBest.dist} m` : '—');
}
function wireMenu(){
  wireLook();
  $('startBtn').addEventListener('click', startGame);
  $('randomBtn').addEventListener('click', () => {
    const p = randomPupParams();
    G.pick = { name: p.name, sub: 'random', params: p, random: true };
    savePrefs(); renderPupGrid();
  });
  $('importBtn').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if(!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      const list = parsePupFile(rd.result);
      const n = addPups(list);
      $('importNote').textContent = n ? `Imported ${n} pup${n > 1 ? 's' : ''} — they're in My pups now (and in your other Pup games).`
                                      : 'That file had no pups in it. Export one from Pup Creator and try again.';
      if(n){
        const last = list[list.length - 1];
        G.pick = { name: last.name || 'Pup', sub: 'from Pup Creator', params: Object.assign({}, DEFAULTS, last) };
        savePrefs();
      }
      renderPupGrid();
    };
    rd.readAsText(f);
    e.target.value = '';
  });
  onKennelChange(() => { if(G.screen === 'menu') renderPupGrid(); });
  // pause / results
  $('btnPause').addEventListener('click', togglePause);
  $('btnCam').addEventListener('click', cycleCam);
  const letGo = $('unclipBtn');
  letGo.addEventListener('touchstart', e => { if(e.cancelable) e.preventDefault(); }, { passive: false });
  letGo.addEventListener('pointerdown', e => { e.preventDefault(); doUnclip(); });
  $('resumeBtn').addEventListener('click', togglePause);
  $('summitBtn').addEventListener('click', () => { rideLift(); setScreen('play'); });
  $('camBtn').addEventListener('click', cycleCam);
  $('muteBtn').addEventListener('click', toggleMute);
  $('quitBtn').addEventListener('click', toMenu);
  $('liftBtn').addEventListener('click', skipLift);
  $('resMenuBtn').addEventListener('click', toMenu);
}

/* ================================================================== screens */
function setScreen(s){
  G.screen = s;
  document.body.setAttribute('data-screen', s);
  if(s !== 'play') setSkiSound(0, 0, false, false);
  G.turn = G.tipBy = 0;
}
function toMenu(){
  setScreen('menu');
  bankEndless('menu');
  renderPupGrid(); renderBest();
}
function togglePause(){
  if(G.screen === 'play') setScreen('pause');
  else if(G.screen === 'pause'){ setScreen('play'); resetSkiInput(); }
}
function cycleCam(){
  if(G.S && G.S.ride && G.screen === 'play'){ G.snap = 0.5; return; }                    // on the train: swing round to the worst of the trouble
  G.cam = (G.cam + 1)%CAMS.length;
  $('camName').textContent = CAMS[G.cam].name;
  toast('🎥 ' + CAMS[G.cam].name + ' camera', '', 1);
  savePrefs();
}
function toggleMute(){
  setAudioMuted(!isAudioMuted());
  $('muteName').textContent = isAudioMuted() ? 'Off' : 'On';
  savePrefs();
}
function camAtSummit(){
  const d = G.S.dog, fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  G.camPos.set(d.x - fx*16, 11, d.z - fz*16); G.camLook.set(d.x + fx*8, 1, d.z + fz*8); G.camDir.set(fx, 0, fz);
}
/* Leaving the endless valley by the lift (or for the menu) rather than by Bigfoot still counts. */
function bankEndless(how){
  const run = G.S && endRun(G.S, how);
  if(run) recordEndless(run);
}
function syncDepot(){ G.depot = [...G.S.depot]; G.supplies = [...G.S.supplies]; G.gunners = G.S.gunners; savePrefs(); }
/* Everything back to how it was at the top, with the pup in a chair at the bottom of the lift. */
function toLift(mate){
  bankEndless('lift');
  G.fresh = G.S.rode;
  G.mate = mate || null;
  takeLift(G.S, G.mate);
  syncDepot(); clearMood();
  G.S.events.length = 0;
  G.party = 0; G.resultsAt = 0;
  swapLoad();
}
/* The way back up is the chairlift, and the results come with you for the ride. */
function startLift(){
  if(!G.S || G.S.lift) return;
  const S = G.S, mate = S.mode === 'ski' ? G.jacket : null;
  fillResults();
  toLift(mate);
  chairSound();
  setScreen('lift');
  $('toast').classList.remove('on'); G.toastT = 0;
  G.camPos.set(0, -1e4, 0);                              // (the camera takes this as "start afresh")
}
function skipLift(){ if(G.S && G.S.lift){ leaveLift(G.S); handleEvents(G.S); camAtTeam(); } }
/* from the pause menu: straight to the top, no ride */
function rideLift(){
  if(!G.S) return;
  if(!G.S.lift) toLift(null);
  skipLift();
}
/* off the chair and straight back into it */
function atTop(){
  resetSkiInput();
  setScreen('play');
  G.S.dog.running = false;
  if(G.fresh) toast('🎁 Fifteen new presents!', 'and the train is back at the station, empty', 3);
  else if(trainReady(G.S)) toast('🚂 The train is ready!', 'get to the village and jump on the back, or bring more presents', 3);
  G.fresh = false;
}

/* ================================================================== who's on the leash */
/* Put the right thing on the end of the leash: nothing, a skier, or the sled with whatever
   present is (or isn't) on it. Rebuilt whenever the load changes. */
function swapLoad(){
  if(G.skier){ scene.remove(G.skier.root); disposeFigure(G.skier.root); G.skier = null; }
  const S = G.S;
  if(!S || S.mode === 'solo') return;
  if(S.mode === 'ski' && S.hitched >= 0) G.jacket = S.folk[S.hitched].jacket || G.jacket;
  G.skier = S.mode === 'sled' ? makeSled(S.cargo) : makeSkier(G.jacket);
  scene.add(G.skier.root);
}
function doUnclip(){
  if(G.screen !== 'play' || !G.S) return;
  unhitch(G.S);
}
function startGame(){
  initAudio();
  startSkiLoops();
  const p = G.pick || { name: 'Biscuit', params: Object.assign({}, DEFAULTS) };
  // a fresh pup every time: the choice may have changed
  if(G.pup){ scene.remove(G.pup.root); disposeFigure(G.pup.root); }
  if(G.leash){ scene.remove(G.leash.mesh); disposeLeash(G.leash); }
  G.pup = makePup(p.params, p.params.collarColor && p.params.collar ? p.params.collarColor : '#ff7a1a');
  G.leash = makeLeash();
  scene.add(G.pup.root, G.leash.mesh);
  if(!G.S) G.S = makeSim(G.M, p.params.size || 1);
  G.S.golden = new Set(G.golden);
  if(!G.S.rode){ G.S.depot = new Set(G.depot); G.S.supplies = new Set(G.supplies); G.S.gunners = G.gunners; }
  setPupSize(G.S, p.params.size || 1);
  setMode(G.S, 'solo');
  resetToSummit(G.S);
  syncDepot(); clearMood();
  swapLoad();
  G.S.events.length = 0;
  camAtSummit();
  G.party = 0; G.resultsAt = 0;
  G.runShown = false;
  $('camName').textContent = CAMS[G.cam].name;
  $('muteName').textContent = isAudioMuted() ? 'Off' : 'On';
  resetSkiInput();
  setScreen('play');
  toast(`${p.name} is ready!`, trainReady(G.S) ? 'the train is ready and waiting in the village 🚂' : 'who are you taking down the mountain?', 2.5);
}

/* ================================================================== toasts & status */
function touch(){ return document.body.classList.contains('touch'); }
function flash(color){
  const el = $('flash');
  el.style.background = color || '#ffffff';
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
function toast(big, small, secs){
  const el = $('toast');
  el.innerHTML = '';
  el.append(document.createTextNode(big));
  if(small){ const s = document.createElement('small'); s.textContent = small; el.appendChild(s); }
  el.classList.add('on');
  G.toastT = secs || 1.6;
}
function setStatus(text, cls){
  const el = $('status');
  if(!text){ el.classList.remove('on'); return; }
  if(el.textContent !== text) el.textContent = text;
  el.className = 'on' + (cls ? ' ' + cls : '');
}

function camAtTeam(){
  const d = G.S.dog, fx = Math.sin(d.yaw), fz = Math.cos(d.yaw);
  G.camPos.set(d.x - fx*18, d.y + 8, d.z - fz*18); G.camLook.set(d.x, d.y, d.z); G.camDir.set(fx, 0, fz);
}

/* ================================================================== events */
const CRASH_LINES = {
  obstacle: ['Yard sale! 🌲', 'skier hit something'],
  loose: ['Wipeout! 🌀', 'an unclipped skier can\'t steer'],
  landing: ['Ouch — hard landing!', 'too much air'],
  bail: ['Bailed! 🙃', 'still mid-trick when the snow arrived'],
  pup: ['Ran over the pup! 🐾', 'keep the skier behind you'],
  fence: ['Bonk!', ''],
  wolf: ['The wolf won that tug! 🐺', 'bark sooner next time'],
  tip: ['Tipped over! 🎁', 'go easy on the turns with a big present'],
  boarder: ['Squirrel collision! 🐿️🏂', 'they usually jump you…'],
  bigfoot: ['Bigfoot toss! 🦶', 'run back and pick them up'],
};
function handleEvents(S){
  const sz = S.size;
  for(const e of S.events){
    const y = groundAt(S.M, e.x || 0, e.z || 0);
    switch(e.type){
      case 'gate':
        gateChime(e.streak);
        if(e.practice) floatSprite('✓', e.x, y + 2.4, e.z, { fg: '#ffb627' });
        else{
          floatSprite(e.pts ? '+' + e.pts : '✓', e.x, y + 2.6, e.z, { fg: '#3ad16b' });
          if(e.chase) floatSprite('CHASE x2', e.x, y + 4, e.z, { fg: '#ff8f2d', size: 1.3 });
        }
        break;
      case 'miss': missBuzz(); floatSprite('MISSED', e.x, y + 2.6, e.z, { fg: '#ff4b55', size: 1.2 }); break;
      case 'loop': toast('Practice loop done! 🎉', 'now pick a start gate', 2); cheerSound(); break;
      case 'treat':
        treatSound();
        if(e.magnet) flyBone(e.x, y + 0.8, e.z);
        floatSprite('⚡', e.x, y + 1.6, e.z, { fg: '#ffd23f', size: 0.9, life: 0.7 }); charge(false);
        break;
      case 'mod': {
        const d = MODS[e.kind];
        modSound();
        toast(`${d.icon} ${d.label}!`, d.tip, 2);
        break;
      }
      case 'modEnd': break;
      case 'unhook':
        snapSound(); yipHigh(); if(S.mode !== 'sled') whoaSound(false);
        toast('Unclipped! 😱', 'the skier is towing your pup — catch them!', 2.2);
        G.shake = 0.25;
        break;
      case 'crash': {
        thudSound(); bonkSound(1.3);
        const L = CRASH_LINES[e.why] || ['Wipeout!', ''];
        toast(S.mode === 'sled' && e.why === 'obstacle' ? 'Present overboard! 🎁' : L[0], (S.mode === 'sled' && e.why !== 'tip' ? 'the pup will shove it back on' : L[1]) + (G.S.run && G.S.run.active ? ' · −150' : ''), 2.2);
        G.shake = 0.6;
        emitSpray(e.x, y, e.z, 0, 0, 40, 6);
        break;
      }
      case 'lick':
        lickSound();
        for(let i = 0; i < 5; i++) setTimeout(() => {
          const k = G.S.skier;
          floatSprite('❤', k.x + (Math.random() - 0.5), k.y + 0.8, k.z + (Math.random() - 0.5), { fg: '#ff4f7a', size: 0.8, life: 1.2, vy: 1.2 });
        }, i*300);
        if(S.mode === 'sled') toast('Heave-ho! 🐶🎁', 'nosing it back onto the sled', 1.8);
        else toast('Slurp! 🐶💕', 'licked back to life', 1.8);
        break;
      case 'getup': clipSound(); break;
      case 'clip': clipSound(); toast('Clipped in!', 'off you go!', 1.2); break;
      case 'bark':
        barkSound(sz); G.pup.barkT = 0.7;
        if(e.plow) floatSprite('snowplow!', G.S.skier.x, G.S.skier.y + 2.3, G.S.skier.z, { fg: '#ffffff', size: 0.8, life: 0.9 });
        break;
      case 'start': {
        const sd = SIDES[e.side];
        goTone();
        toast(`${sd.sym} ${sd.name}`, G.times[sd.key] ? `best time ${fmtTime(G.times[sd.key].t)} · stay on the trail to beat it` : `${(trailLen(e.side)/1000).toFixed(1)} km · stay on the trail to set a time`, 2.2);
        break;
      }
      case 'hitch':
        clipSound(); swapLoad();
        toast(e.kind === 'sled' ? '🛷 Sled clipped on' : '⛷️ Skier clipped on', e.kind === 'sled' ? 'jump on and ride it, or load a present from a pallet' : 'keep the leash tight to steer them', 2.2);
        floatSprite('CLICK', e.x, y + 2.6, e.z, { fg: '#ff8f2d', size: 1.1, life: 0.9 });
        break;
      case 'unhitch':
        snapSound(); swapLoad();
        toast('🐾 Off the leash', 'just the pup now', 1.6);
        break;
      case 'soloCrash':
        thudSound(); yipHigh();
        toast(e.why === 'bail' ? 'Bailed! 🙃' : 'Tumble! 🐾', (e.why === 'bail' ? 'still mid-trick when the snow arrived' : 'shake it off') + (S.run && S.run.active ? ' · −150' : ''), 1.8);
        G.shake = 0.35;
        emitSpray(e.x, y, e.z, 0, 0, 34, 5);
        break;
      case 'powder':
        floatSprite(`❄ POWDER +${e.pts}`, e.x, y + 2.4, e.z, { fg: '#2f9be8', size: 1.1 });
        break;
      case 'freestyle': toast('∿ Freestyle!', `off ${SIDES[e.side].name}: this goes down as a freestyle time`, 2); break;
      case 'topped': atTop(); break;
      case 'backUp': clipSound(); toast('⛰ Back at the top', 'that run\'s cancelled: take a skier, a sled or nobody', 2.4); break;
      case 'secret':
        modSound(); thudSound();
        if(e.was) toast('🎛 CLUNK', 'the train\'s full already', 1.8);
        else{
          syncDepot(); goldenSound(); flash('#fff6c8');
          emitSparks(e.x, y + 1.4, e.z, 'rainbow', 60, 6, 4);
          toast('🎛 You found the control box!', `${e.n} boxes of socks, ramen, toothpaste and other useful things, and two skiers`, 3.6);
        }
        break;
      case 'finish':
        cheerSound();
        recordRun(e.run); recordTime(e.run);
        G.party = 2.6; flash('#ffffff');
        toast('🏁 FINISH!', S.cargo ? 'now take the present to the train 🚂' : `${fmtTime(e.run.t)}${e.run.record ? ' ⭐ fastest yet!' : ''} · the 🚡 lift is on the left, ∞ on the right`, 3);
        break;
      case 'exit': G.resultsAt = performance.now() + 1; break;
      case 'endless':
        howlSound(); flash('#8a3fd0');
        toast('∞ THE ENDLESS', 'it starts gentle. It doesn\'t stay gentle. Get caught and a Bigfoot might throw you further down... or all the way back to the lift.', 3.4);
        break;
      case 'milestone': cheerSound(); toast(`${e.m} m!`, G.endBest && e.m > G.endBest.dist ? 'further than ever' : 'keep going', 1.4); break;
      case 'endOver':
        if(e.run){ recordEndless(e.run); toast(`🚡 Back at the lift! ${Math.round(e.run.dist)} m`, 'ski in to ride up and see how you did, or go round again', 3.4); }
        break;
      case 'air': if(e.pts) floatSprite(`AIR +${e.pts}`, e.x, y + 3.6, e.z, { fg: '#2f9be8', size: 0.95 }); break;
      case 'pop': whooshSound(); floatSprite('POP!', e.x, y + 2.4, e.z, { fg: '#ff8f2d', size: 1.5 }); G.fovKick = 4; break;
      case 'trickStart': whooshSound(); break;
      case 'trick':
        trickSound(e.n);
        floatSprite(e.label, e.x, e.y + 2.2, e.z, { fg: '#ff4fa3', size: 1.9, life: 1.2, vy: 1 });
        break;
      case 'trickLand':
        emitSparks(e.x, y + 0.4, e.z, 'rainbow', 24 + e.n*14, 5, 3);
        toast(e.n > 1 ? `${e.n}-TRICK COMBO! 🤘` : 'Stomped it! 🤘', e.pts ? '+' + e.pts : '', 1.3);
        if(e.n > 1){ cheerSound(); G.fovKick = 6; }
        break;
      case 'golden': {
        goldenSound(); charge(true);
        emitSparks(e.x, e.y, e.z, 0xffc400, 60, 6, 3);
        flash('#fff0b0');
        if(e.fresh){ G.golden.push(e.id); savePrefs(); }
        const [got, of] = goldenOn(e.side);
        toast(e.fresh ? '🦴 GOLDEN BONE!' : '🦴 Golden bone (again)', `${got} of ${of} found on ${SIDES[e.side].name} · full sprint!`, 2.2);
        break;
      }
      case 'boost': boostSound(); G.fovKick = 9; emitSparks(e.x, y + 0.4, e.z, 0xff8a1f, 26, 4, 2); break;
      case 'ice':
        iceSound();
        if(e.who === 'dog'){
          floatSprite('🧊 ICE', e.x, y + 2, e.z, { fg: '#2f9be8', size: 1.2 });
          if(!G.iceTold){ G.iceTold = true; toast('🧊 Ice!', 'no grip — line up before it, not on it', 2); }
        }
        break;
      case 'trail': if(S.run && S.run.active){ const sd = SIDES[e.side]; toast(`${sd.sym} ${sd.name}`, 'joining this trail', 1.2); } break;
      case 'patrol': whooshSound(); toast('🚁 Ski patrol!', `towed back up to ${SIDES[e.side].name}`, 2.4); camAtTeam(); break;
      case 'dart': floatSprite('off it goes!', e.x, y + 2.4, e.z, { fg: '#ffffff', size: 1, life: 0.9 }); break;
      case 'thread': emitSparks(e.x, y + 0.4, e.z, 0xffe066, 8, 3, 1.5); break;
      case 'land':
        if(e.impact > 3) emitSpray(e.x, y, e.z, G.S.skier.vx*0.4, G.S.skier.vz*0.4, Math.min(30, e.impact*4), 3);
        break;
      case 'dogbonk': bonkSound(sz); break;
      case 'jump': jumpSound('sand', sz); emitSpray(e.x, y, e.z, 0, 0, 8, 2); break;
      case 'bigfootSeen': break;
      case 'bigfoot':
        roarSound(); G.shake = 0.5;
        toast('🦶 BIGFOOT!', document.body.classList.contains('touch') ? 'run for it! (BARK makes him flinch)' : 'run for it! (B to bark — he hates it)', 2.2);
        break;
      case 'bigstun':
        yipHigh();
        floatSprite('?!', e.x, y + 4, e.z, { fg: '#ffd23f', size: 1.6 });
        break;
      case 'bigquit': toast(e.barked ? 'That told him! 🐶' : 'Bigfoot gave up 😤', e.barked ? 'Bigfoot\'s off' : 'nice running!', 1.5); break;
      case 'bigtaunt': roarSound(); floatSprite('HA HA!', e.x, y + 4.4, e.z, { fg: '#ff8f2d', size: 1.6, life: 1.2 }); break;
      case 'bigagain': roarSound(); toast('🦶 He\'s after you again!', 'off you go!', 1.6); break;
      case 'bigthrow': throwSound(); floatSprite('❄', e.x, y + 4, e.z, { fg: '#ffffff', size: 1.2, life: 0.7 }); break;
      case 'ballPop': splatSound(false); emitSpray(e.x, e.y, e.z, 0, 0, 24, 4); floatSprite('POP!', e.x, e.y + 1, e.z, { fg: '#7fd4ff', size: 1.3, life: 0.8 }); break;
      case 'ballLand':
        splatSound(false); emitSpray(e.x, e.y, e.z, 0, 0, 26, 3.5);
        if(e.dodged) floatSprite('dodged!', e.x, e.y + 2, e.z, { fg: '#3ad16b', size: 1.1, life: 0.9 });
        break;
      case 'snowballed':
        splatSound(true); thudSound(); emitSpray(e.x, e.y + 0.6, e.z, 0, 0, 44, 4); G.shake = Math.max(G.shake, 0.4);
        if(e.who === 'dog'){ yipHigh(); splatScreen(); }
        floatSprite('SPLAT!', e.x, e.y + 2.6, e.z, { fg: '#2f9be8', size: 1.6, life: 0.9 });
        break;
      case 'bigswing':
        roarSound(); whoaSound(true); G.shake = 0.4;
        toast('WHEEEEE! 🌀', 'Bigfoot has the leash!', 2.2);
        break;
      case 'bigtoss': {
        whooshSound();
        G.tossDir = null;
        if(e.lift) toast('All the way back to the lift! 🚀', '', 2.6);
        else toast('Tossed! 🚀', e.side === END ? 'further down the valley' : 'onto ' + SIDES[e.side].name, 2);
        break;
      }
      case 'bigland':
        thudSound(); G.shake = 0.6;
        emitSpray(e.x, y, e.z, 0, 0, 50, 7);
        emitSparks(e.x, y + 0.5, e.z, 'rainbow', 30, 6, 3);
        break;
      case 'teeter': if(S.mode !== 'sled') whoaSound(true); break;
      case 'hail':
        heyoSound();
        floatSprite('❗', e.x, y + 3.4, e.z, { fg: '#ff8f2d', size: 1.4, life: 1 });
        break;
      case 'loaded': {
        const sd = SIDES[e.dest];
        clipSound(); swapLoad();
        if(e.n > 1) toast(`🎁 ${e.name} strapped on!`, `${e.n} aboard, ${e.kg} kg` + (e.n >= SLED_MAX ? ' · that\'s a full sled' : ' · heavier is faster, and harder to turn'), 2.6);
        else toast(`🎁 ${e.name} loaded!`, `×${POINTS.ownTrail} down its own trail, ${sd.sym} ${sd.name} · there's room for ${SLED_MAX - 1} more`, 2.8);
        break;
      }
      case 'delivered': {
        const ps = e.presents, p = ps[0], own = ps.filter(q => q.own).length;
        cheerSound(); goldenSound();
        swapLoad(); syncDepot(); recordRun(e.run);
        emitSparks(e.x, y + 3, e.z, 'rainbow', 70, 7, 4);
        floatSprite(`+${e.run.deliveryPts}`, e.x, y + 5, e.z, { fg: '#ff8f2d', size: 2, life: 1.6 });
        flash('#fff6c8');
        if(!e.ready || S.train.state !== 'station') toast(`${ps.map(q => q.icon).join('')} On the train! ${e.n}` + (e.n < MISSION.need ? ` / ${MISSION.need}` : ' aboard'), e.n >= MISSION.need && !S.gunners.length ? 'enough! Now bring a skier down to guard them ⛷️' : own ? `${own > 1 ? own + ' down their' : 'down its'} own trail: ×${POINTS.ownTrail}` : 'take the 🚡 lift up for more', 3);
        break;
      }
      case 'gunner':
        cheerSound(); goldenSound();
        swapLoad(); syncDepot(); recordRun(e.run);
        floatSprite(`+${MISSION.ally}`, e.x, y + 5, e.z, { fg: '#ff8f2d', size: 2, life: 1.6 });
        if(e.crew > 1) toast('❄️❄️ Two throwers!', 'snowballs twice as fast', 3);
        else if(!e.ready) toast('❄️ Snowball guard aboard!', `${MISSION.need - e.n} more present${MISSION.need - e.n === 1 ? '' : 's'} and the train can go`, 3);
        break;
      case 'allaboard': whistleSound(true); G.party = 3; toast('🚂 ALL ABOARD!', 'jump on the back to set off, or bring more presents (and a second skier) first', 4); break;
      case 'depart': whistleSound(false); break;
      case 'ride':
        if(e.run) recordEndless(e.run);
        swapLoad(); clipSound(); cheerSound();
        G.yardT = 0; G.turn = G.tipBy = 0; G.snap = 0;
        toast('🏠 To the orphanage!', 'you\'re throwing the snowballs. The pup\'s on guard', 4);
        break;
      case 'throw': throwSound(); gunnerThrew(e.who); break;
      case 'puff': splatSound(false); emitSpray(e.x, e.y + 0.1, e.z, 0, 0, 16, 2.6); break;
      case 'hung': alarmSound(); G.shake = Math.max(G.shake, 0.2); break;
      case 'upAgain': clipSound(); if(e.dig) cheerSound(); break;
      case 'splat': splatSound(false); emitSpray(e.x, e.y, e.z, 0, 0, 16, 3); break;
      case 'foeHit':
        splatSound(true); emitSpray(e.x, e.y + 1.6, e.z, 0, 0, 24, 4); if(e.how === 'ball') hitMark();
        if(e.down) yipHigh();
        break;
      case 'rush': roarSound(); toast('🦶 Here they come!', 'a whole gang at once', 1.8); break;
      case 'foe': if(e.kind === 'alpha'){ roarSound(); toast('🦶 BIG ONE!', 'three snowballs for him', 1.6); } break;
      case 'aboard': alarmSound(); G.shake = Math.max(G.shake, 0.25); break;
      case 'grabbed': alarmSound(); break;
      case 'saved': goldenSound(); break;
      case 'lost': sadSound(); toast(isSupply(e.key) ? `He got away with the ${supplyOf(e.key).n.toLowerCase()}! ${supplyOf(e.key).e}💨` : 'He got away with one! 🎁💨', `${e.left} left`, 1.8); break;
      case 'dazed': splatSound(true); thudSound(); emitSpray(e.x, e.y, e.z, 0, 0, 34, 4); G.shake = 0.4; if(e.all) splatScreen(); break;
      case 'arrived': whistleSound(true); cheerKids(99); toast('🏠 We made it!', e.n ? `${e.n} ${loadWord(G.S.ride.m, e.n)} for Snowdrop Orphanage` : 'but the wagon\'s empty...', 3); break;
      case 'unload': treatSound(); unloadGift(S, e.key, e.n); break;
      case 'orphanage':
        recordMission(e.m);
        G.party = 6; cheerSound(); goldenSound();
        G.resultsAt = performance.now() + 4200;
        break;
      case 'damage':
        if(e.amount >= 2){
          floatSprite(`🎁 −${Math.round(e.amount)}%`, e.x, y + 2, e.z, { fg: '#ff8a3d', size: 1, life: 1 });
          if(e.cond <= 0) toast('Present smashed! 💔', 'deliver it anyway?', 1.6);
        }
        break;
      case 'nearmiss':
        whooshSound();
        floatSprite(e.pts ? `🏂 close call +${e.pts}` : '🏂 close call!', e.x, y + 2.2, e.z, { fg: '#7fd4ff', size: 1.1 });
        break;
      case 'boardhit': bonkSound(1); break;
      case 'boarded':
        if(!e.back){ whooshSound(); toast('🛷 All aboard!', touch() ? 'push the stick up to go · sideways to lean · back to brake' : 'hold ↑ to go · ←/→ lean · ↓ brake', 2.4); }
        else clipSound();
        break;
      case 'thrown': yipHigh(); break;
      case 'chase': {
        const w = WILD[e.kind];
        whooshSound();
        toast(`${w.icon} TURBO!`, SIDES[S.zone] && SIDES[S.zone].gateGap ? 'follow it through the gates — double points!' : `chase that ${w.label.toLowerCase()}!`, 1.5);
        G.fovKick = 6;
        emitSparks(G.S.dog.x, G.S.dog.y + 0.4, G.S.dog.z, 0xff8a1f, 20, 4, 2);
        break;
      }
      case 'catch': {
        const w = WILD[e.kind];
        catchSound(); cheerSound();
        emitSparks(e.x, y + 0.6, e.z, 'rainbow', 70, 7, 4);
        floatSprite('GOTCHA!', e.x, y + 3.2, e.z, { fg: '#ff4fa3', size: 2.2, life: 1.3, vy: 2 });
        floatSprite(`${w.icon} ${e.pts ? '+' + e.pts : 'tag!'}`, e.x, y + 1.8, e.z, { fg: '#ffd23f', size: 1.2 });
        charge(true);
        toast(`Tagged a ${w.label.toLowerCase()}!`, '⚡ sprint fully charged', 1.6);
        flash('#fff6c8'); G.fovKick = 9;
        break;
      }
      case 'treed': floatSprite('🌲 got away', e.x, y + 2.2, e.z, { fg: '#ffffff', size: 1, life: 1.2 }); break;
      case 'wolf':
        howlSound();
        toast('🐺 Wolf!', document.body.classList.contains('touch') ? 'tap BARK to scare it off' : 'press B to bark it off', 2);
        break;
      case 'wolfgrab':
        warnGrowl(1.6); whoaSound(true);
        toast('🐺 It\'s got the leash!', 'BARK!', 1.2);
        G.shake = 0.35;
        break;
      case 'wolfscared':
        yipHigh();
        if(e.pts) floatSprite('+' + e.pts, e.x, y + 2, e.z, { fg: '#7fd4ff', size: 1.1 });
        toast(e.grabbed ? 'Phew! Wolf let go 🐶' : 'Wolf scared off! 🐶', '', 1.4);
        break;
      case 'thump': thudSound(); break;
    }
  }
  S.events.length = 0;
}

/* ================================================================== results */
/* stars are kept once earned, whichever run earned them */
function mergeStars(prev, run){ return run.stars.map((v, i) => v || !!(prev && prev.stars && prev.stars[i])); }
function showStars(run){
  const what = ['made it down', 'no wipeouts', `under ${fmtTime(run.par)}`];
  $('resStars').innerHTML = run.stars.map((v, i) => `<span class="${v ? 'on' : ''}" style="animation-delay:${i*0.18}s"><b>★</b><small>${what[i]}</small></span>`).join('');
}
/* A run is in the book the moment it crosses the line, whatever happens after that. */
function recordRun(run){
  const sd = SIDES[run.side], prev = G.best[sd.key];
  if(!prev || run.total > prev.score){
    G.best[sd.key] = { score: run.total, time: run.t, pup: (G.pick && G.pick.name) || '', how: run.how, stars: mergeStars(prev, run) };
    G.bestNote = prev ? `⭐ New best on ${sd.name}!` : `⭐ First run on ${sd.name}!`;
  }else{ prev.stars = mergeStars(prev, run); G.bestNote = `Best here: ${prev.score} pts`; }
  savePrefs();
}
function recordEndless(run){
  const dist = Math.round(run.dist), prev = G.endBest;
  if(!prev || dist > prev.dist){
    G.endBest = { dist, score: run.total, how: run.how, pup: (G.pick && G.pick.name) || '' };
    G.bestNote = prev ? `⭐ Further than ever! (was ${prev.dist} m)` : '⭐ Your first distance in the Endless!';
  }else G.bestNote = `Furthest: ${prev.dist} m`;
  savePrefs();
}
function fillTable(rows, total){
  const tb = $('resTable');
  tb.innerHTML = '';
  for(const [a, b, cls] of rows.concat([['Total', total, 'total']])){
    const tr = document.createElement('tr');
    if(cls) tr.className = cls;
    tr.innerHTML = `<td>${a}</td><td>${b}</td>`;
    tb.appendChild(tr);
  }
}
function recordMission(m){
  const odds = m.left.filter(isSupply).length;
  G.given += m.left.length - odds; G.trains++; G.depot = []; G.supplies = []; G.gunners = [];
  G.bestNote = `${G.given} present${G.given === 1 ? '' : 's'} delivered to Snowdrop Orphanage so far` + (odds ? `, and today ${odds} box${odds === 1 ? '' : 'es'} of things they really needed` : '');
  savePrefs();
}
function showMission(m){
  const n = m.left.length, odds = m.left.filter(isSupply), what = odds.length > n/2;
  $('resTitle').textContent = n === m.total ? '🏠 Every single one!' : n ? '🏠 Special delivery!' : '🏠 An empty wagon';
  $('resSub').textContent = n && what ? `${odds.slice(0, 3).map(k => supplyOf(k).n.toLowerCase()).join(', ').replace(/^./, c => c.toUpperCase())}! Not very exciting, but very, very useful.` : n === m.total ? 'Not one present lost. The children are over the moon.' : n ? 'Happy faces at Snowdrop Orphanage' : 'The Bigfoots had the lot. The children gave you cocoa anyway.';
  $('resStars').innerHTML = `<div class="dist">${n}<small>of ${m.total} ${what ? 'boxes' : odds.length ? 'parcels' : 'presents'} delivered</small></div><div class="stars">${starText(m.stars)}</div>`;
  fillTable([
    [what ? 'Boxes delivered' : 'Presents delivered', `${n} × ${MISSION.perGift}`], ['Bigfoots seen off', `${m.hits} × ${MISSION.perHit}`], ['Snatched back', `${m.saves} × ${MISSION.perSave}`],
    ['Snowballs on target', `${m.landed} of ${m.thrown}`], ['Time', fmtTime(m.time) + (n && m.time < MISSION.par ? ` · on time +${MISSION.onTime}` : ` · on time is ${fmtTime(MISSION.par)}`)], ...(n && n === m.total ? [['Nothing lost!', '+' + MISSION.perfect]] : []),
  ], m.score);
  $('resBest').textContent = G.bestNote;
}
/* the sprint bar jumps when something tops it up */
function charge(full){
  const e = $('mStam');
  e.classList.remove('charge'); void e.offsetWidth; e.classList.add('charge');
  if(full) chargeSound(true);
}
/* Clocks: one per trail, for runs that stayed on it from gate to village, and one for any way down. */
function recordTime(run){
  const key = run.pure ? SIDES[run.side].key : 'free', prev = G.times[key];
  run.record = !prev || run.t < prev.t;
  run.timeNote = run.record ? (prev ? `fastest yet! (was ${fmtTime(prev.t)})` : 'first time on the board') : `best ${fmtTime(prev.t)}`;
  if(run.record) G.times[key] = { t: run.t, how: (run.how || 'solo'), pup: (G.pick && G.pick.name) || '' };
  savePrefs();
}
function fillResults(){
  if(G.S.ride && G.S.ride.m.state === 'done'){ showMission(G.S.ride.m); return; }
  const S = G.S, run = S.lastRun;
  if(!run) return;
  const load = run.mult > 1 ? [[`${HOW[run.how]} Pulling a ${run.how === 'sled' ? 'sled' : 'skier'}`, '×' + run.mult]] : [];
  if(run.endless){
    const b = S.banked !== run && S.banked;
    $('resTitle').textContent = '🦶 Thrown back to the lift!';
    $('resSub').textContent = 'Bigfoot has had enough of you.';
    $('resStars').innerHTML = `<div class="dist">${Math.round(run.dist)}<small>metres down the Endless</small></div>`;
    fillTable([
      ['Time', fmtTime(run.t)], ['Bigfoots met', run.bigfoots], ['Bones', run.treats],
      ['Air · tricks', `${run.air.toFixed(1)} s · ${run.tricks}`], ['Wipeouts', run.crashes], ['Points', run.score], ...load,
      ...(b ? [[`${SIDES[b.side].sym} ${SIDES[b.side].name}, on the way`, '+' + b.total]] : []),
    ], run.total + (b ? b.total : 0));
  }else{
    const sd = SIDES[run.side], ps = run.delivered;
    $('resTitle').textContent = run.pure ? `${sd.sym} ${sd.name}` : '∿ Freestyle run';
    $('resSub').textContent = (run.pure ? 'on the trail all the way' : `set off down ${sd.name}, then went your own way`) + (ps ? ` · 🎁 ${trainLoad(S)} on the train` + (trainLoad(S) < MISSION.need ? `, ${MISSION.need} needed` : '') : '');
    showStars(run);
    fillTable([
      [`⏱ ${run.timeNote || 'Time'}`, (run.record ? '⭐ ' : '') + fmtTime(run.t)],
      ['Gates', `${run.gates}` + (run.missed ? ` (missed ${run.missed})` : '')],
      ['Bones', run.treats],
      ['Air · tricks', `${run.air.toFixed(1)} s · ${run.tricks}`],
      ['Best combo', `${run.best} (x${Math.min(POINTS.comboMax, 1 + Math.floor(run.best/POINTS.streakEvery))})`],
      ...(run.powder ? [['Powder', run.powder + ' m']] : []),
      [ps ? 'Spills' : 'Wipeouts', run.crashes],
      ['Run points', run.score],
      ['Terrain bonus', '+' + run.terrainBonus],
      ['Time bonus', '+' + run.timeBonus],
      ...load,
      ...(run.ally ? [['❄️ Snowball guard aboard', '+' + run.ally]] : []),
      ...(ps || []).map(p => { const c = Math.round(p.cond); return [`${p.icon} ${p.name}, ${c}%` + (c >= 95 ? ' ✨' : c < 40 ? ' 💔' : '') + (p.own ? ` · own trail ×${POINTS.ownTrail}` : ''), '+' + p.pts]; }),
    ], run.total);
  }
  $('resBest').textContent = G.bestNote;
}

/* ================================================================== HUD */
/* what's on the train: presents, or (thanks to the control box) other things */
const isSupply = key => key.startsWith('x:');
function loadWord(m, n){
  const all = m.left.concat(m.foes.filter(f => f.gift).map(f => f.gift)), some = all.some(isSupply);
  return (some ? all.every(isSupply) ? 'box' : 'parcel' : 'present') + (n === 1 ? '' : some && all.every(isSupply) ? 'es' : 's');
}
/* Defending the train: the sight, what's going wrong, and which way to turn. */
function missionHud(S, touch){
  const m = S.ride.m, L = $('foeL'), R = $('foeR'), A = $('aim');
  A.style.display = m.state === 'run' && S.ride.t > 1 ? 'block' : 'none';
  if(m.state !== 'run'){ setStatus('', ''); L.style.display = R.style.display = 'none'; return; }
  const live = m.foes.filter(f => f.state !== 'tumble'), on = live.filter(f => f.state === 'wagon').length, run = live.some(f => f.gift);
  const n = S.gunners.length, out = S.gunners.filter((g, i) => m.down[i] > 0).length, box = loadWord(m, 1);
  // the sight goes red on a Bigfoot, and grey with nobody on their feet to throw
  A.className = out === n ? 'off' : m.sight.on ? 'on' : '';
  $('tMush').classList.toggle('fire', m.cools[0] > 0.2);
  if(out && out === n) setStatus(n > 1 ? '💫 Both down! The pup\'s on its way to dig them out' : '💫 Knocked down! The pup\'s on its way to dig you out', 'danger');
  else if(run) setStatus(`🎁 One's got a ${box}! Hit him before he reaches the trees`, 'danger');
  else if(on) setStatus(on > 1 ? `🦶 ${on} on the wagon!` : '🦶 There\'s one on the wagon!', 'danger');
  else if(m.hang){ const b = live.filter(f => f.state === 'hang' && !f.spot.s).length; setStatus(`${m.hang} hanging on${b === m.hang ? ' at the back' : b ? ', sides and back' : ' to the side'}: the train's slowing down!`, 'warn'); }
  else if(S.ride.t > 1.5 && S.ride.t < 9) setStatus(touch ? '🎯 Drag the screen to aim · hold THROW to throw' : '🎯 Aim with the mouse or the arrow keys · click or Space to throw', '');
  else if(S.ride.t > 9 && S.ride.t < 16) setStatus('🐶 The pup\'s on guard: it barks off anyone who climbs on. Aim a little ahead of the ones running', '');
  else setStatus('', '');
  // anyone out of sight, and how worried to be
  const side = { L: [0, 0], R: [0, 0] };
  for(const f of live){
    const off = angDiff(sightOf(S, f), m.aim);
    if(Math.abs(off) < 0.6) continue;
    const s = off > 0 ? side.L : side.R;
    s[0]++; if(f.gift || f.state === 'wagon' || f.state === 'leap' || f.state === 'hang') s[1] = 1;
  }
  for(const [el, s, a] of [[L, side.L, '◀'], [R, side.R, '▶']]){
    el.style.display = s[0] ? 'block' : 'none';
    el.classList.toggle('hot', !!s[1]);
    const h = (a === '◀' ? a + ' ' : '') + '🦶' + (s[0] > 1 ? s[0] : '') + (a === '▶' ? ' ' + a : '');
    if(el.textContent !== h) el.textContent = h;
  }
}
function hitMark(){ const e = $('aim').firstElementChild; e.classList.remove('hit'); void e.offsetWidth; e.classList.add('hit'); }
/* a face full of snow */
function splatScreen(){ const e = $('splat'); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
/* the foe most worth turning to: whoever has a present, then whoever's nearly got one */
function worstFoe(S, side){
  const m = S.ride.m, d = gunnerSpot(S, {});
  let best = null, bs = 1e9;
  for(const f of m.foes){
    if(f.state === 'tumble') continue;
    const off = angDiff(sightOf(S, f), m.aim);
    if(side && off*side < 0.3) continue;
    const q = (f.gift ? 0 : f.state === 'wagon' ? 100 : f.state === 'leap' ? 200 : 300) + Math.hypot(f.x - d.x, f.z - d.z);
    if(q < bs){ bs = q; best = off; }
  }
  return best;
}
/* Aiming on the train. Any finger dragged across the view moves the sight with it, and so does one
   slid about on the THROW button while it's held down; both at once is fine. A slow drag is for
   fine aim, a quick one goes further. A mouse just points: move it to aim, button to throw (the
   first click takes hold of the pointer, Esc lets go). A press on a 🦶 arrow turns to face that one. */
function wireLook(){
  const riding = () => G.screen === 'play' && G.S && G.S.ride && G.S.ride.m.state === 'run', cv = $('c'), at = new Map();
  const start = e => { if(riding()) at.set(e.pointerId, [e.clientX, e.clientY, e.timeStamp]); };
  cv.addEventListener('pointerdown', e => {
    if(e.pointerType !== 'mouse'){ start(e); return; }
    if(!riding()) return;
    skiTouch.fire = true;
    if(cv.requestPointerLock && document.pointerLockElement !== cv) try{ const p = cv.requestPointerLock(); if(p && p.catch) p.catch(() => {}); }catch(err){}
  });
  $('tMush').addEventListener('pointerdown', e => { if(riding()){ start(e); try{ $('tMush').setPointerCapture(e.pointerId); }catch(err){} } });
  window.addEventListener('pointermove', e => {
    if(e.pointerType === 'mouse' && riding() && (e.target === cv || document.pointerLockElement === cv)){ G.turn -= e.movementX*0.0028; G.tipBy -= e.movementY*0.0024; return; }
    const p = at.get(e.pointerId);
    if(!p || !riding()) return;
    const dx = p[0] - e.clientX, dy = p[1] - e.clientY, v = Math.hypot(dx, dy)/Math.max(4, e.timeStamp - p[2]);      // px/ms
    const k = 4.4/Math.max(700, innerWidth)*(1 + clamp((v - 0.35)*0.8, 0, 1.4));
    G.turn += dx*k; G.tipBy += dy*k*0.85;
    p[0] = e.clientX; p[1] = e.clientY; p[2] = e.timeStamp;
  });
  const up = e => { if(e.pointerType === 'mouse') skiTouch.fire = false; at.delete(e.pointerId); };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  for(const [id, s] of [['foeL', 1], ['foeR', -1]]) $(id).addEventListener('pointerdown', e => { e.preventDefault(); if(riding()){ G.snap = 0.7; G.snapSide = s; } });
}
function missionInput(S, inp, dt){
  inp.turn = G.turn; inp.tip = G.tipBy; G.turn = G.tipBy = 0;
  if(Math.abs(inp.steer || 0) > 0.1 || Math.abs(inp.turn) > 0.01) G.snap = 0;
  if(G.snap > 0){
    G.snap -= dt;
    const off = worstFoe(S, G.snapSide || 0);
    if(off == null || Math.abs(off) < 0.06) G.snap = 0; else inp.turn += clamp(off*9*dt, -5*dt, 5*dt);
    if(G.snap <= 0) G.snapSide = 0;
  }
}
const _sv = new THREE.Vector3();
function updateHud(S){
  const k = S.skier, d = S.dog, L = S.leash, run = S.run;
  const zone = S.zone;
  const zEl = $('zone');
  const RM = S.ride && S.ride.m;
  $('depotVal').textContent = RM ? `${RM.left.length}/${RM.total}` : `${trainLoad(S)}/${MISSION.need}${'⛷️'.repeat(S.gunners.length)}`;
  document.body.classList.toggle('riding', !!S.ride);
  document.body.classList.toggle('arrived', !!RM && RM.state !== 'run');
  setAiming(!!RM && RM.state === 'run');
  if(!RM || RM.state !== 'run'){ $('aim').style.display = 'none'; if(document.pointerLockElement) document.exitPointerLock(); }
  if(!RM) $('foeL').style.display = $('foeR').style.display = 'none';
  if(S.ride){
    $('zoneSym').textContent = '🚂'; $('zoneSym').style.color = '';
    $('zoneName').textContent = 'Defend the train!';
    zEl.style.borderLeftColor = '#c8322f';
  }else if(zone < 0){
    $('zoneSym').textContent = '⛰'; $('zoneSym').style.color = '';
    $('zoneName').textContent = 'Summit · ' + (S.mode === 'solo' ? 'solo' : S.mode === 'ski' ? 'with a skier' : S.cargo ? (S.cargo.items.length > 1 ? `with ${S.cargo.items.length} presents` : 'with a present') : 'with a sled');
    zEl.style.borderLeftColor = '#ff8f2d';
  }else{
    const sd = SIDES[zone];
    $('zoneSym').textContent = sd.sym; $('zoneSym').style.color = sd.color;
    $('zoneName').textContent = zone === END ? sd.name : sd.name + ' · ' + sd.short;
    zEl.style.borderLeftColor = sd.color;
  }
  $('clock').textContent = run ? fmtTime(run.t) : '—';
  // whose clock this is: the trail you set off down, for as long as you keep to it
  const rt = $('runTag'), tag = !run || run.endless || S.ride ? '' : run.pure ? `${SIDES[run.side].sym} ${G.times[SIDES[run.side].key] ? 'best ' + fmtTime(G.times[SIDES[run.side].key].t) : 'timed'}` : '∿ freestyle';
  if(rt.textContent !== tag){ rt.textContent = tag; rt.className = run && run.pure ? '' : 'free'; }
  $('scoreVal').textContent = RM ? RM.left.length*MISSION.perGift + RM.hits*MISSION.perHit + RM.saves*MISSION.perSave : run ? run.score : 0;
  $('gatesVal').textContent = run ? run.gates : 0;
  $('treatsVal').textContent = run ? run.treats : S.stats.treats;
  $('kmh').textContent = Math.round((S.ride ? S.train.v : k.speed)*3.6);
  // how far to the village, along the trail you're on
  const pg = $('prog');
  if(S.ride){
    const u = missionAt(S);
    pg.style.display = 'block'; pg.firstElementChild.style.width = u*100 + '%'; pg.firstElementChild.style.background = '#c8322f';
    $('progTxt').textContent = u >= 1 ? '🏠 Snowdrop Orphanage' : `🏠 ${Math.round((TRAIN.stopZ - S.train.z)/10)*10} m to the orphanage`;
  }else if(zone === END){
    pg.style.display = 'none';
    $('progTxt').textContent = `${Math.round(run ? run.dist : 0)} m` + (G.endBest ? ` · best ${G.endBest.dist} m` : '');
  }else if(zone >= 0 && !S.offTrail && !S.banked){
    const len = trailLen(zone), left = Math.max(0, len - S.trailS);
    pg.style.display = 'block';
    pg.firstElementChild.style.width = clamp(S.trailS/len, 0, 1)*100 + '%';
    pg.firstElementChild.style.background = SIDES[zone].color;
    $('progTxt').textContent = Math.round(left/10)*10 + ' m to go';
  }else{ pg.style.display = 'none'; $('progTxt').textContent = S.banked ? 'finished · the village' : zone >= 0 ? '🌲 deep powder' : ''; }
  // combo: the multiplier, and how full the next step is
  const cb = $('combo');
  if(run && run.active && run.streak > 0){
    const mult = comboOf(run), full = mult >= POINTS.comboMax;
    cb.style.display = 'block';
    if(cb.dataset.m !== String(mult)){ cb.dataset.m = mult; cb.classList.remove('pop'); void cb.offsetWidth; if(mult > 1) cb.classList.add('pop'); }
    cb.querySelector('b').textContent = 'x' + mult;
    cb.querySelector('i').style.width = (full ? 100 : run.streak%POINTS.streakEvery/POINTS.streakEvery*100) + '%';
  }else{ cb.style.display = 'none'; cb.dataset.m = '1'; }
  $('mStam').querySelector('b').style.width = (d.stamina/SKI.staminaMax*100).toFixed(0) + '%';
  // power-up chips
  const chips = $('modChips');
  const keys = Object.keys(S.mods);
  const chaseKind = S.chasing ? (S.wild.list.find(a => a.id === S.chasing) || {}).kind : null;
  const sig = keys.map(q => q + Math.ceil(S.mods[q])).join() + (chaseKind || '');
  if(chips.dataset.sig !== sig){
    chips.dataset.sig = sig;
    chips.innerHTML = '';
    for(const q of keys){
      const c = document.createElement('div'); c.className = 'chip';
      c.style.setProperty('--c', MODS[q].color);
      c.textContent = `${MODS[q].icon} ${MODS[q].label} ${Math.ceil(S.mods[q])}`;
      chips.appendChild(c);
    }
    if(chaseKind){
      const c = document.createElement('div'); c.className = 'chip';
      c.style.setProperty('--c', '#ff5a1f');
      c.textContent = `${WILD[chaseKind].icon} CHASE TURBO`;
      chips.appendChild(c);
    }
  }
  // status line: whatever the player most needs to know right now
  const touch = document.body.classList.contains('touch');
  const wolf = S.wild.list.find(a => a.kind === 'wolf' && (a.state === 'cross' || a.state === 'grab'));
  const bigfoot = S.wild.list.find(a => a.kind === 'bigfoot' && (a.state === 'chase' || a.state === 'stun' || a.state === 'swing' || a.state === 'taunt'));
  const ub = $('unclipBtn'), ul = '🐾 Go solo';
  ub.classList.toggle('on', !S.ride && canUnhitch(S));
  if(ub.textContent !== ul) ub.textContent = ul;
  if(S.ride) missionHud(S, touch);
  else if(canBoardTrain(S)) setStatus(touch ? '🚂 JUMP on the back!' : '🚂 Press SPACE to jump on the back!', 'warn');
  else if(S.train.state === 'boarding' && S.mode === 'solo') setStatus('🚂 Ready! Jump on the back, or take the 🚡 lift for more presents', 'warn');
  else if(S.banked && zone !== END && S.mode === 'ski' && S.gunners.length < MISSION.crew) setStatus(S.gunners.length ? '⛷️ A second skier in the snowball wagon throws twice as fast: bring them alongside' : '⛷️ Bring your skier up beside the snowball wagon and they\'ll guard the train', '');
  else if(S.toss) setStatus(S.toss.phase === 'swing' ? '🌀 Round and round…' : '🚀 Wheee!', 'warn');
  else if(bigfoot && bigfoot.state === 'taunt') setStatus((S.mode === 'sled' ? 'Get back to your sled!' : 'Get back to your skier!') + (touch ? ' BARK and he\'ll clear off' : ' B to bark, and he\'ll clear off'), 'danger');
  else if(bigfoot && S.wild.balls.length && bigfoot.state === 'chase') setStatus('❄️ Incoming! Steer clear of the ring' + (touch ? ', or BARK' : ', or bark'), 'danger');
  else if(bigfoot) setStatus(bigfoot.state === 'stun' ? '🦶 He flinched — get away!' : '🦶 Bigfoot! ' + (touch ? 'Outrun him — BARK makes him flinch' : 'Outrun him — B to bark, he hates it'), 'danger');
  else if(wolf && wolf.state === 'grab') setStatus(touch ? '🐺 The wolf has your leash — BARK!' : '🐺 The wolf has your leash — press B to BARK!', 'danger');
  else if(wolf && Math.hypot(wolf.x - d.x, wolf.z - d.z) < 45) setStatus(touch ? '🐺 Wolf incoming — BARK to scare it off' : '🐺 Wolf incoming — B to bark it off', 'warn');
  else if(k.state === 'down' || k.state === 'tumble') setStatus(S.mode === 'sled' ? 'Present overboard! Run back and nose it onto the sled 🐶' : 'Your skier fell! Run back and lick them up 🐶', 'danger');
  else if(k.state === 'lick' || k.state === 'getup') setStatus(S.mode === 'sled' ? 'Heave-ho! 🎁' : 'Good pup! 💕', '');
  else if(k.state === 'loose') setStatus(S.mode === 'sled' ? 'Runaway sled! Catch it!' : 'Unclipped! Get back to your skier!', 'danger');
  else if(k.state === 'wait') setStatus(S.mode === 'sled' ? 'Sled unclipped — run back to it to clip on' : 'Leash unclipped — run back to your skier to clip on', 'warn');
  else if(L.strain > 0.6) setStatus(touch ? '⚠ Skier is overtaking! Hold SPRINT or cut across the slope' : '⚠ Skier is overtaking! Sprint (tap ↑, then hold it) or cut across the slope', 'danger');
  else if(S.banked && zone !== END && S.cargo) setStatus('🚂 Pull the sled up beside the train\'s wagon to load the present', '');
  else if(S.banked && zone !== END && !S.finished) setStatus('🚡 Ski to the lift on the left to ride back up · ∞ on the right to keep going, for as long as you last', '');
  else if(!d.running && d.speed < 0.5 && !(zone < 0 && S.mode === 'solo' && Math.hypot(d.x, d.z) > 26)) setStatus(touch ? 'Push the stick the way you want to go · hold SPRINT to go faster' : 'Hold ↑ to run · ←/→ to steer · tap ↑ then hold it to sprint', '');
  else if(S.zone >= 0 && k.air && k.airT > 0.12 && S.mode !== 'sled' && (S.mode !== 'solo' || k.offRamp) && !S.trick && k.vy > -2) setStatus(touch ? '🤘 JUMP for a trick!' : '🤘 Space for a trick!', '');
  else if(S.riding && S.skier.speed < 9) setStatus(touch ? '🛷 Push the stick up to go: the pup pushes off, then jumps on · JUMP while holding a direction to get off, or nothing to land back on it' : '🛷 Hold ↑ to go: the pup pushes off, then jumps on · ↓ brake · Space + any arrow to jump off, Space alone to land back on it', '');
  else if(S.mode === 'sled' && !S.cargo && k.state === 'ski' && S.leash.attached && Math.hypot(k.x - d.x, k.z - d.z) < SKI.boardReach && d.speed < 3 && zone >= 0)
    setStatus(touch ? '🛷 JUMP to hop on the sled and ride it' : '🛷 Space to hop on the sled and ride it', '');
  else if(S.mode === 'sled' && S.cargo && (k.tipT || 0) > 0.12) setStatus('⚠ Easy! The present is tipping — straighten out', 'danger');
  else if(S.mode === 'sled' && S.cargo && zone < 0) setStatus(S.cargo.items.length > 1 ? `🎁 ${S.cargo.items.length} presents, ${S.cargo.kg} kg` + (S.cargo.items.length < SLED_MAX ? ` · room for ${SLED_MAX - S.cargo.items.length} more, or head for a gate` : ' · a full sled: head for a gate') : `🎁 ${S.cargo.name} · ×${POINTS.ownTrail} down its own trail, ${SIDES[S.cargo.dest].sym} ${SIDES[S.cargo.dest].name} · run to another pallet to strap on more`, '');
  else if(zone < 0 && S.folk.some(f => f.state === 'hail') && S.mode === 'solo') setStatus('👋 They\'ve stopped for you: run up to them to clip in', '');
  else if(zone < 0 && !run && S.mode === 'solo' && Math.hypot(d.x, d.z) < 56) setStatus((touch ? 'BARK' : 'Bark (B)') + ' at a ⛷️ skier to stop them, then run up to clip in · 🎁 presents are on the pallets by each gate · or go solo', '');
  else if(zone < 0 && !run && S.mode === 'sled') setStatus('Take it through a gate · or strap on a 🎁 from a pallet · or swap: bark at a ⛷️ skier and run up to them, or go solo', '');
  else if(zone < 0 && !run && S.mode === 'ski') setStatus('Pick a start gate: ● ■ ◆ out front, ▲ round the back · or swap: run up to the 🛷 sled or a 🎁 pallet, or go solo', '');
  else if(zone < 0 && !run) setStatus('Pick a start gate: ● Green · ■ Blue · ◆ Black out front, ▲ Backcountry round the back', '');
  else setStatus('');
  drawMap(S, S.mode === 'sled' ? '#b07a45' : G.jacket);
  // off-screen skier pointer
  const ar = $('skierArrow');
  const far = Math.hypot(k.x - d.x, k.z - d.z);
  _sv.set(k.x, k.y + 1, k.z).project(camera);
  const off = _sv.z > 1 || Math.abs(_sv.x) > 0.92 || Math.abs(_sv.y) > 0.9;
  if(off && far > 6 && S.mode !== 'solo'){
    let x = _sv.x, y = _sv.y;
    if(_sv.z > 1){ x = -x; y = -y; }
    const m = Math.max(Math.abs(x)/0.85, Math.abs(y)/0.8, 1e-3);
    x /= m; y /= m;
    ar.style.display = 'block';
    ar.style.left = ((x*0.5 + 0.5)*innerWidth) + 'px';
    ar.style.top = ((-y*0.5 + 0.5)*innerHeight) + 'px';
    ar.innerHTML = `<span style="display:inline-block;transform:rotate(${Math.atan2(x, y)}rad)">⬆</span><small>${S.mode === 'sled' ? 'sled' : 'skier'} ${far.toFixed(0)} m</small>`;
  }else ar.style.display = 'none';
  // the present on the sled, and which way its drop-off is
  const cg = $('cargo');
  if(S.cargo){
    const c = S.cargo;
    cg.style.display = 'block';
    const cond = Math.round(c.cond);
    const txt = c.items.length > 1 ? `${c.items.map(q => q.icon).join(' ')} · ${c.kg} kg → 🚂` : `${c.icon} ${c.name} · ${SIDES[c.dest].sym} → 🚂`;
    if(cg.dataset.t !== txt + cond){
      cg.dataset.t = txt + cond;
      cg.innerHTML = `<span>${txt}</span><i><b style="width:${cond}%;background:${cond > 60 ? '#5fd08a' : cond > 30 ? '#ffb020' : '#ff3b3b'}"></b></i>`;
    }
  }else cg.style.display = 'none';
  const da = $('destArrow');
  const arch = dropOff(S);
  if(arch){
    _sv.set(arch.x, arch.y + 6, arch.z).project(camera);
    const offd = _sv.z > 1 || Math.abs(_sv.x) > 0.92 || Math.abs(_sv.y) > 0.9;
    const dist = Math.hypot(arch.x - d.x, arch.z - d.z);
    let x = _sv.x, y = _sv.y;
    if(_sv.z > 1){ x = -x; y = -y; }
    if(offd){ const m = Math.max(Math.abs(x)/0.8, Math.abs(y)/0.72, 1e-3); x /= m; y /= m; }
    da.style.display = 'block';
    da.style.left = ((x*0.5 + 0.5)*innerWidth) + 'px';
    da.style.top = ((-y*0.5 + 0.5)*innerHeight) + 'px';
    da.innerHTML = (offd ? `<span style="display:inline-block;transform:rotate(${Math.atan2(x, y)}rad)">⬆</span>` : '🎁') + `<small>train ${dist > 999 ? (dist/1000).toFixed(1) + ' km' : dist.toFixed(0) + ' m'}</small>`;
  }else da.style.display = 'none';
}

/* ================================================================== camera */
const _f = new THREE.Vector3(), _want = new THREE.Vector3(), _look = new THREE.Vector3(), _dir = new THREE.Vector3();
/* On the train the camera follows the pup up and down the cars, from behind and above, looking
   where it's looking. At the orphanage it steps down into the yard to watch the presents go in. */
const _rc = {};
function rideCamera(S, dt){
  const m = S.ride.m, d = S.dog, g = gunnerSpot(S, {});
  let e = 1, fov = 62;
  if(m.state === 'run'){
    // exactly where mission.js looks from: the middle of the screen is where the snowball goes
    eyeSpot(S, _rc);
    _want.set(_rc.x, _rc.y, _rc.z);
    _look.set(_rc.x + _rc.dx*10, _rc.y + _rc.dy*10, _rc.z + _rc.dz*10);
    // it rides along with the train, with no lag at all once you're aboard
    if(S.ride.t < 1.6) e = 1 - Math.exp(-dt*5);
    // rolling into the station by itself
    if(S.train.z > TRAIN.stopZ - 60 && !m.foes.length) m.aim = lerp(m.aim, 0.55, Math.min(1, dt*1.5));
  }else{
    const h = TRAIN.home;
    // the whole scene first, then in among the children
    if((G.yardT = (G.yardT || 0) + dt) < 3.2){ _want.set(g.x - 11, g.y + 6.5, h - 19); _look.set(g.x + 17, g.y + 1.5, h + 1); }
    else{ const x = trackX(h); _want.set(x + 5.5, g.y + 2.6, h - 7); _look.set(x + 18, g.y + 1.1, h + 1); }
    e = 1 - Math.exp(-dt*1.6); fov = 56;
  }
  const gy = terrainAt(G.M.G, _want.x, _want.z) + 1.6;
  if(_want.y < gy && m.state !== 'run') _want.y = gy;
  G.camPos.lerp(_want, e); G.camLook.lerp(_look, e);
  G.shake = Math.max(0, G.shake - dt*1.6);
  const q = G.shake*0.25;
  camera.position.set(G.camPos.x + (Math.random() - 0.5)*q, G.camPos.y + (Math.random() - 0.5)*q, G.camPos.z + (Math.random() - 0.5)*q);
  camera.lookAt(G.camLook);
  G.camDir.set(G.camLook.x - G.camPos.x, 0, G.camLook.z - G.camPos.z).normalize();
  if(Math.abs(camera.fov - fov) > 0.2){ camera.fov = lerp(camera.fov, fov, Math.min(1, dt*3)); camera.updateProjectionMatrix(); }
}
/* Going up: off the outside of the chair and a little behind, swinging slowly round so there's the
   mountain ahead, then the valley behind. The results take the left of the screen, so the chair
   rides on the right. */
const _seat = {};
function liftCamera(S, dt){
  seatPoint(G.M, S.lift.u, _seat);
  const u = S.lift.u/liftPath(G.M).len, wide = innerWidth > innerHeight*1.05, yaw = _seat.yaw;
  const a = yaw - 1.4 - Math.cos(u*Math.PI*2)*0.8, r = wide ? 7 : 8.5;            // where it stands, seen from the chair
  _want.set(_seat.x + Math.sin(a)*r, _seat.y + 1.9 + Math.sin(u*Math.PI)*0.8, _seat.z + Math.cos(a)*r);
  const gy = terrainAt(G.M.G, _want.x, _want.z) + 1.3;
  // fixed to the chair (any lag would leave it behind); only climbing over a bump is eased
  G.liftUp = lerp(G.camPos.y < -5e3 ? 0 : G.liftUp, Math.max(0, gy - _want.y), G.camPos.y < -5e3 ? 1 : Math.min(1, dt*5));
  _want.y += G.liftUp;
  const fx = _seat.x - _want.x, fz = _seat.z - _want.z, l = Math.hypot(fx, fz), side = wide ? 1.7 : 0;
  _look.set(_seat.x + fz/l*side, _seat.y + (wide ? 0.5 : -1.6), _seat.z - fx/l*side);
  G.camPos.copy(_want); G.camLook.copy(_look);
  camera.position.copy(G.camPos); camera.lookAt(G.camLook);
  G.camDir.set(G.camLook.x - G.camPos.x, 0, G.camLook.z - G.camPos.z).normalize();
  if(Math.abs(camera.fov - 58) > 0.2){ camera.fov = lerp(camera.fov, 58, Math.min(1, dt*3)); camera.updateProjectionMatrix(); }
  const left = Math.max(0, LIFT.ride - S.lift.t);
  $('liftBar').firstElementChild.style.width = (1 - left/LIFT.ride)*100 + '%';
}
function updateCamera(S, dt){
  if(S.lift){ liftCamera(S, dt); return; }
  if(S.ride){ rideCamera(S, dt); return; }
  const d = S.dog, k = S.skier;
  const C = CAMS[G.cam];
  // look at the pair, weighted to the pup -- it's the one you steer
  const attached = S.leash.attached;
  const wk = attached ? 0.4 : 0.15;
  const T = S.toss;
  _f.set(lerp(d.x, k.x, wk), lerp(d.y, k.y, wk) + 0.8, lerp(d.z, k.z, wk));
  // direction: where the pup is going, or facing when it's standing still
  const sp = Math.hypot(d.vx, d.vz);
  if(T && T.phase === 'swing'){
    // hold the view still and watch the spin from outside it, or it's a washing machine
    _f.set(T.cx, groundAt(S.M, T.cx, T.cz) + 1.4, T.cz);
  }else{
    if(sp > 1.2) _dir.set(d.vx/sp, 0, d.vz/sp);
    else _dir.set(Math.sin(d.yaw), 0, Math.cos(d.yaw));
    // (coming back towards you, the camera stays put, or the two would chase each other round)
    G.camDir.lerp(_dir, 1 - Math.exp(-dt*(sp > 1.2 ? (T ? 4 : 2.2) : 3)*(G.back ? 0.12 : 1))).normalize();
  }
  const speedPull = clamp(Math.max(T ? 0 : sp, T ? 0 : k.speed)/20, 0, 1);
  const tossMul = T ? (T.phase === 'swing' ? 1.6 : 1.2) : 1;
  const back = C.back*(1 + speedPull*0.35)*tossMul, up = C.up*(1 + speedPull*0.15)*tossMul;
  // aboard the sled: in close and low, where fast feels fast
  G.low = lerp(G.low || 0, S.riding && !T ? 1 : 0, Math.min(1, dt*2));
  _want.copy(_f).addScaledVector(G.camDir, -back*(1 - 0.36*G.low));
  if(C.side && !T){ _want.x += G.camDir.z*C.side; _want.z -= G.camDir.x*C.side; }
  _want.y += up*(1 - 0.36*G.low);
  const gy = terrainAt(G.M.G, _want.x, _want.z) + 2.2 - 0.6*G.low;
  if(_want.y < gy) _want.y = gy;
  // over the roof of the summit hut, not through it
  const hut = Math.hypot(_want.x, _want.z);
  if(hut < 9) _want.y = Math.max(_want.y, terrainAt(G.M.G, 0, 0) + 11);
  if(T && T.phase === 'fly' && T.lift){
    // too fast to chase: go with them, looking the way they're flying
    if(!G.tossDir) G.tossDir = G.camPos.clone().sub(_f);
    const u = clamp(T.t/0.9, 0, 1), away = clamp((T.dur - T.t)/1.2, 0, 1);
    _want.copy(_f).addScaledVector(_dir, -15 + 3*(1 - away)); _want.y = Math.max(_f.y + 5.5, terrainAt(G.M.G, _want.x, _want.z) + 2.2);
    G.camPos.copy(_f).add(G.tossDir).lerp(_want, u*u*(3 - 2*u));
  }else G.camPos.lerp(_want, 1 - Math.exp(-dt*(T && T.phase === 'fly' ? 6 : C.lag*(1 + 1.3*G.low))));
  const gy2 = terrainAt(G.M.G, G.camPos.x, G.camPos.z) + 1.6;
  if(G.camPos.y < gy2) G.camPos.y = gy2;
  _look.copy(_f).addScaledVector(G.camDir, C.ahead);
  if(T && T.phase === 'fly' && T.lift) G.camLook.lerp(_f, 1 - Math.exp(-dt*30)); else G.camLook.lerp(_look, 1 - Math.exp(-dt*8));
  camera.position.copy(G.camPos);
  if(G.shake > 0){
    G.shake = Math.max(0, G.shake - dt);
    camera.position.x += (Math.random() - 0.5)*G.shake*0.8;
    camera.position.y += (Math.random() - 0.5)*G.shake*0.8;
  }
  camera.lookAt(G.camLook);
  // turbo widens the view; a catch punches it
  G.fovKick = Math.max(0, (G.fovKick || 0) - dt*14);
  const fov = 56 + speedPull*(S.riding ? 17 : 12) + (S.chaseMul > 1 || S.boostT > 0 ? 7 : 0) + (k.air && k.offRamp ? 4 : 0) + G.fovKick;
  if(Math.abs(camera.fov - fov) > 0.2){ camera.fov = lerp(camera.fov, fov, Math.min(1, dt*2)); camera.updateProjectionMatrix(); }
}

/* The menu backdrop: a slow orbit around the summit, looking down the faces. */
function menuCamera(dt){
  G.menuT += dt*0.05;
  const a = G.menuT;
  camera.position.set(Math.sin(a)*150, 70, Math.cos(a)*150);
  camera.lookAt(Math.sin(a + 0.6)*40, -20, Math.cos(a + 0.6)*40);
  G.camPos.copy(camera.position);
  G.camDir.set(-Math.sin(a), 0, -Math.cos(a));
}

/* chuffing: four beats to a turn of the wheels, as loud as it is near */
function trainNoise(S, dt){
  const T = S.train;
  if(T.state === 'station' || T.state === 'home') return;
  const near = S.ride ? 0.4 : clamp(1 - Math.hypot(T.z + 20 - S.dog.z, TRAIN.x - S.dog.x)/130, 0, 1)*0.6;
  G.chuff += dt*(T.state === 'boarding' ? 1.4 : Math.min(7.5, 1.4 + T.v*0.5));
  if(G.chuff >= 1){ G.chuff -= 1; if(near > 0.02) chuffSound(near); }
  if(S.ride){ G.whis = (G.whis || 0) + dt; if(G.whis > 45){ G.whis = 0; whistleSound(false); } }
}

/* Four paws in the snow, each heard as it lands: the same voice Pup Trails uses, on snow (or ice,
   or the boards of the train). Shoving the sled it's only the back two. */
function pawSteps(S){
  const n = G.pup.steps; if(!n || !n.length) return;
  const d = S.dog, on = S.ride ? S.ride.surface : d.ice > 0.4 ? 'rock' : 'snow', top = S.ride ? MISSION.trot : S.hand.run*1.3;
  for(const q of n) if(!(S.riding && q.front)) stepSound({ surface: on, size: S.size, speed: clamp(d.speed/top, 0, 1), weight: (q.front ? 0.78 : 1.12)*(S.offTrail && !S.ride ? 1.3 : 1) });
}

/* what the stick needs to know: up is the way the camera's looking */
const _stickV = { cam: 0, dog: 0, brake: false };
function stickView(S){
  _stickV.cam = Math.atan2(G.camDir.x, G.camDir.z); _stickV.dog = S.riding ? S.skier.yaw : S.dog.yaw;
  _stickV.brake = (S.riding ? S.skier.speed : S.dog.speed) > 2.5 && (S.riding || S.mode !== 'solo' && S.leash.attached && S.zone >= 0 && !S.banked);
  return _stickV;
}

/* ================================================================== the loop */
const LIFT_INP = { steer: 0 };
const _da = new THREE.Vector3(), _ka = new THREE.Vector3(), _dp = new THREE.Vector3();
function frame(now){
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - (G.last || now))/1000));
  G.last = now;
  if(!G.M) return;
  watchFrame(dt);
  const S = G.S;
  if(G.screen === 'play' && S){
    const inp = readSkiInput(dt, stickView(S));
    G.back = inp.back;
    if(S.ride) missionInput(S, inp, dt);
    stepSim(S, inp, dt);
    handleEvents(S);
    if(G.resultsAt && now > G.resultsAt){ G.resultsAt = 0; startLift(); }
  }else if(G.screen === 'lift' && S){
    readSkiInput(dt);
    stepSim(S, LIFT_INP, dt);
    handleEvents(S);
  }else if(G.screen === 'play' || G.screen === 'pause' || G.screen === 'results'){
    readSkiInput(dt);
  }
  if(S && G.pup && G.screen !== 'menu'){
    const live = G.screen === 'play' || G.screen === 'lift', pdt = live ? dt : 0;
    posePup(G.pup, S, pdt);
    if(live) pawSteps(S);
    if(G.skier) (G.skier.isSled ? poseSled : poseSkier)(G.skier, S, pdt);
    // leash: harness ring to the skier's belt, or trailing from the pup once unclipped
    pupAnchorWorld(G.pup, _da);
    // (solo, it's a short lead dragged about at the summit, and put away for the run)
    const solo = S.mode === 'solo';
    G.leash.mesh.visible = (!solo || S.zone < 0) && !S.ride && !S.lift;
    if(S.leash.attached && G.skier) skierAnchorWorld(G.skier, _ka);
    else{
      const back = solo ? 1.5 : 3.5;
      _ka.set(S.dog.x - Math.sin(S.dog.yaw)*back, 0, S.dog.z - Math.cos(S.dog.yaw)*back);
      _ka.y = groundAt(S.M, _ka.x, _ka.z) + 0.05;
    }
    if(updateLeash(G.leash, _da, _ka, S.leash.attached ? S.leash.len : solo ? 1.9 : 4.2, S.leash, (x, z) => groundAt(S.M, x, z), now/1000, pdt) && live)
      twangSound(S.leash.T/500);
    if(live){
      updateCamera(S, dt);
      // snow spray off the skis: carving, plowing and landing throw snow
      const k = S.skier;
      if(S.lift) setSkiSound(5, 0, false, true);
      else if(S.ride){
        setSkiSound(S.train.v*0.55, 0, false, true);
      }else if(solo){
        // paws, not skis: a puff at every bound
        if(!k.air && k.speed > 7 && Math.random() < dt*(S.offTrail ? 30 : 9)) emitSpray(k.x, k.y, k.z, k.vx*0.2, k.vz*0.2, S.offTrail ? 3 : 2, 1.4);
        setSkiSound(0, 0, false, false);
      }else if(!k.air && (k.state === 'ski' || k.state === 'loose' || k.state === 'tumble') && k.speed > 4){
        const carve = Math.min(1, Math.abs(k.yawRate)*k.speed/9);
        G.sprayAcc += dt*k.speed*(carve*3 + (k.plowT > 0 ? 2 : 0) + (k.state === 'tumble' ? 4 : 0) + (S.offTrail ? 1.1 : 0.25));
        const n = Math.floor(G.sprayAcc);
        if(n){ G.sprayAcc -= n; emitSpray(k.x, k.y, k.z, k.vx*0.3, k.vz*0.3, n, 2.2); }
        setSkiSound(k.speed, carve, true, true);
      }else setSkiSound(k.speed, 0, !k.air, true);
      if(k.check > 0.3 && !k.air && Math.random() < dt*40) emitSpray(k.x, k.y, k.z, k.vx*0.4, k.vz*0.4, 2, 2);
      if(S.dog.sprinting && Math.random() < dt*8) emitSpray(S.dog.x, S.dog.y, S.dog.z, 0, 0, 2, 1);
    }
    _dp.set(S.dog.x, S.dog.y, S.dog.z);
    updateScene(S, live ? dt : 0, camera.position, G.camDir, _dp);
    updateFauna(S, live ? dt : 0);
    updateEndless(S, now/1000);
    updateSummit(S, live ? dt : 0, now/1000, false);
    updateLift(S, live ? dt : 0, G.mate);
    updateTrain(S, live ? dt : 0, now/1000);
    updateMission(S, live ? dt : 0, now/1000);
    if(live) trainNoise(S, dt);
    if(live){
      updateTracks(S);
      const turbo = S.chaseMul > 1 || (S.mods.zoomies > 0) || S.boostT > 0;
      // fireworks over the finish line
      if(G.party > 0){
        G.party -= dt;
        if(Math.random() < dt*7){
          const fx = S.skier.x + (Math.random() - 0.5)*34, fz = SKI.finishZ + 6 + Math.random()*16;
          emitSparks(fx, S.skier.y + 7 + Math.random()*7, fz, Math.random() < 0.3 ? 'rainbow' : [0xff4fa3, 0xffc400, 0x2f9be8, 0x3ad16b][Math.floor(Math.random()*4)], 46, 9, 1);
          trickSound(Math.floor(Math.random()*4));
        }
      }
      const fx = $('speedFx');
      const want = turbo ? 1 : (S.toss && S.toss.phase === 'fly' ? 0.8 : 0);
      G.speedFx = lerp(G.speedFx || 0, want, Math.min(1, dt*6));
      fx.style.opacity = G.speedFx.toFixed(2);
      if((S.chaseMul > 1 || S.boostT > 0) && !S.dog.air){
        G.turboAcc = (G.turboAcc || 0) + dt*30;
        while(G.turboAcc >= 1){ G.turboAcc -= 1; emitSparks(S.dog.x, S.dog.y + 0.25, S.dog.z, Math.random() < 0.5 ? 0xff7a1a : 0xffd23f, 1, 1.2, 0.6); }
      }
    }
    updateHud(S);
  }else{
    menuCamera(dt);
    _dp.set(0, 0, 0);
    if(S){ updateScene(S, dt, camera.position, G.camDir, _dp); stepFolk(S, dt); updateSummit(S, dt, now/1000, true); updateLift(S, dt); updateTrain(S, dt, now/1000); updateMission(S, dt, now/1000); }
  }
  if(G.toastT > 0){ G.toastT -= dt; if(G.toastT <= 0) $('toast').classList.remove('on'); }
  cullFar();
  renderer.render(scene, camera);
}

/* ================================================================== boot */
function boot(){
  loadPrefs();
  loadKennel();
  resize();
  camera.far = 3000; camera.near = 0.15; camera.fov = 56;
  camera.updateProjectionMatrix();
  initSkiInput({ camera: () => { if(G.screen === 'play' || G.screen === 'pause') cycleCam(); },
    pause: () => { if(G.screen === 'play' || G.screen === 'pause') togglePause(); },
    mute: toggleMute, unclip: doUnclip,
    confirm: () => {
      if(G.screen === 'menu') startGame();
      else if(G.screen === 'lift') skipLift();
    } });
  wireMenu();
  requestAnimationFrame(frame);
  // let the loading card paint before the heavy build
  setTimeout(() => {
    G.M = buildMountain(7);
    buildScene(G.M);
    G.S = makeSim(G.M, 1);
    G.S.events.length = 0;
    buildMap(G.M, $('mapCv'));
    buildTracks(scene);
    buildTrain(G.M);
    buildLift(scene, G.M);
    buildHome(G.M);
    buildSummit(G.S);
    // Bigfoot's footsteps: louder, and the ground shakes harder, the closer he gets
    setStompHandler(a => {
      const S = G.S;
      const dist = Math.hypot(a.x - S.dog.x, a.z - S.dog.z);
      const v = clamp(1 - dist/90, 0, 1);
      if(v < 0.03) return;
      stompSound(v);
      G.shake = Math.max(G.shake, v*v*0.4);
    });
    menuCamera(0);
    warmUp();
    toMenu();
  }, 30);
}
window.addEventListener('pageshow', () => resize());
/* Too slow for a second or two (quality.js watches): fewer pixels and shorter views.
   The shadows stay as they are: switching them off rebuilds every material, which is its own hiccup. */
onQualityChange(() => { QUALITY.shadows = renderer.shadowMap.enabled; QUALITY.dpr = Math.max(1, Math.min(QUALITY.dpr, 1.25)); resize(); });
boot();

export { G };
