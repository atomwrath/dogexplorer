/* Pup Slopes -- skijoring with your pup. Entry point: menu, game loop, camera, HUD.

   Data flow, one way: terrain.js plans the mountain -> sim.js moves pup, skier and leash
   -> this file reads the sim to pose figures.js and ski-scene.js, drains S.events into
   sounds, toasts and particles, and draws the HUD. Nothing here changes physics. */
import { clamp, lerp } from '../core/math.js';
import { renderer, scene, camera, resize, warmUp } from '../core/render.js';
import { QUALITY, watchFrame } from '../core/quality.js';
import { initAudio, setAudioMuted, isAudioMuted, barkSound, thudSound, bonkSound, cheerSound, goTone, yipHigh, jumpSound, catchSound, warnGrowl } from '../core/audio.js';
import { kennelPups, loadKennel, addPups, parsePupFile, onKennelChange } from '../data/kennel.js';
import { PRESETS } from '../creator/presets.js';
import { DEFAULTS, randomPupParams } from '../dog/params.js';
import { buildDog } from '../dog/build.js';
import { renderProfile, pixelsToDataURL } from '../core/profile-icon.js';
import { SKI, SIDES, TRAILS, END, MODS, WILD, POINTS, TRAIN, MISSION, comboOf, pupHandling } from './tuning.js';
import { trackX, buildMountain, groundAt, terrainAt, trailLen } from './terrain.js';
import { makeSim, stepSim, resetToSummit, setPupSize, setMode, unhitch, canUnhitch, endRun } from './sim.js';
import { makePup, posePup, pupAnchorWorld, makeSkier, poseSkier, makeSled, poseSled, skierAnchorWorld, makeLeash, updateLeash, disposeLeash, disposeFigure } from './figures.js';
import { buildScene, updateScene, emitSpray, emitSparks, floatSprite, flyBone } from './ski-scene.js';
import { updateEndless } from './ski-endless.js';
import { trainReady, dropOff, canBoardTrain } from './train.js';
import { missionAt, gunnerSpot } from './mission.js';
import { buildHome, updateMission, gunnerThrew, unloadGift, cheerKids } from './ski-mission.js';
import { stepFolk } from './summit.js';
import { buildSummit, updateSummit } from './ski-summit.js';
import { buildTrain, updateTrain, clearMood } from './ski-train.js';
import { buildMap, drawMap } from './ski-map.js';
import { updateFauna, setStompHandler } from './ski-fauna.js';
import { buildTracks, updateTracks } from './ski-tracks.js';
import { initSkiInput, readSkiInput, resetSkiInput } from './ski-input.js';
import { throwSound, splatSound, alarmSound, sadSound, whistleSound, chuffSound, heyoSound, twangSound, iceSound, boostSound, trickSound, goldenSound, stompSound, whoaSound, howlSound, roarSound, startSkiLoops, setSkiSound, gateChime, missBuzz, snapSound, clipSound, modSound, treatSound, lickSound, whooshSound } from './ski-sound.js';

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
  firstRun: true, resultsAt: 0, depot: [], gunner: null, given: 0, trains: 0, tap: null, turn: 0, snap: 0, chuff: 0, endBest: null, bestNote: '', golden: [], party: 0, iceTold: false,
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
    if(p.trains) G.trains = p.trains;
    if(p.given) G.given = p.given;
    if(p.gunner && p.gunner.jacket) G.gunner = { jacket: String(p.gunner.jacket) };
    if(Array.isArray(p.golden)) G.golden = p.golden;
    if(p.pick && p.pick.params) G.pick = p.pick;
    if(p.muted) setAudioMuted(true);
  }catch(e){}
}
function savePrefs(){
  try{
    localStorage.setItem(STORE, JSON.stringify({ cam: G.cam, best: G.best, endBest: G.endBest, pick: G.pick, muted: isAudioMuted(), golden: G.golden, depot: G.depot, gunner: G.gunner, given: G.given, trains: G.trains }));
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
        `<i class="stars">${starText(b && b.stars)}</i> ${b ? `${HOW[b.how] || ''} ${b.score} · ${fmtTime(b.time)}` : '—'} <small>🦴${got}/${of}</small>`);
  });
  row('🎁 Presents on the train', `${G.depot.length} / ${MISSION.need}${G.gunner ? ' ⛷️' : ''}`);
  row('🏠 Delivered to the orphanage', G.given ? `${G.given} <small>🚂 ×${G.trains}</small>` : '—');
  row(`<b style="color:${SIDES[END].color}">${SIDES[END].sym}</b> ${SIDES[END].name}`, G.endBest ? `${HOW[G.endBest.how] || ''} ${G.endBest.dist} m` : '—');
}
function wireMenu(){
  wireThrow();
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
  $('liftBtn').addEventListener('click', () => { rideLift(); setScreen('play'); });
  $('resMenuBtn').addEventListener('click', toMenu);
}

/* ================================================================== screens */
function setScreen(s){
  G.screen = s;
  document.body.setAttribute('data-screen', s);
  if(s !== 'play') setSkiSound(0, 0, false, false);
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
function syncDepot(){ G.depot = [...G.S.depot]; G.gunner = G.S.gunner; savePrefs(); }
function rideLift(){
  if(!G.S) return;
  bankEndless('lift');
  whooshSound();
  const fresh = G.S.rode;
  setMode(G.S, 'solo');
  resetToSummit(G.S);
  syncDepot(); clearMood();
  G.S.events.length = 0;
  camAtSummit();
  G.party = 0; G.resultsAt = 0;
  G.runShown = false;
  swapLoad();
  if(fresh) toast('🎁 Fifteen new presents!', 'and the train is back at the station, empty', 3);
  else if(trainReady(G.S)) toast('🚂 The train is ready!', 'get to the village and jump on the back, or bring more presents', 3);
  else toast('🚡 Back at the summit', 'take a skier, a present, or nobody at all', 2);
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
  if(!G.S.rode){ G.S.depot = new Set(G.depot); G.S.gunner = G.gunner; }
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
        if(e.pts) floatSprite('+' + e.pts, e.x, y + 1.6, e.z, { fg: '#ffd23f', size: 0.9, life: 0.8 });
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
      case 'clip': clipSound(); toast('Clipped in!', 'mush!', 1.2); break;
      case 'bark':
        barkSound(sz); G.pup.barkT = 0.7;
        if(e.plow) floatSprite('snowplow!', G.S.skier.x, G.S.skier.y + 2.3, G.S.skier.z, { fg: '#ffffff', size: 0.8, life: 0.9 });
        break;
      case 'start': {
        const sd = SIDES[e.side];
        goTone();
        toast(`${sd.sym} ${sd.name}`, sd.wild ? 'into the backcountry… keep your ears open' : `${sd.short} · ${(trailLen(e.side)/1000).toFixed(1)} km to the village — ${S.mode === 'solo' ? 'solo!' : 'pulling: score ×1.5'}`, 2.2);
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
      case 'finish':
        cheerSound();
        recordRun(e.run);
        G.party = 2.6; flash('#ffffff');
        toast('🏁 FINISH!', S.cargo ? 'now take the present to the train 🚂' : `${e.run.total} points — EXIT to the lift, or keep skiing ∞`, 3);
        break;
      case 'exit': G.resultsAt = performance.now() + 500; break;
      case 'endless':
        howlSound(); flash('#8a3fd0');
        toast('∞ THE ENDLESS', 'it starts gentle. It doesn\'t stay gentle. The first Bigfoot only throws you further down. The second throws you out.', 3.4);
        break;
      case 'milestone': cheerSound(); toast(`${e.m} m!`, G.endBest && e.m > G.endBest.dist ? 'further than ever' : 'keep going', 1.4); break;
      case 'endOver':
        thudSound();
        if(e.run){ recordEndless(e.run); G.resultsAt = performance.now() + 60; }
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
        goldenSound();
        emitSparks(e.x, e.y, e.z, 0xffc400, 60, 6, 3);
        flash('#fff0b0');
        if(e.fresh){ G.golden.push(e.id); savePrefs(); }
        const [got, of] = goldenOn(e.side);
        toast(e.fresh ? '🦴 GOLDEN BONE!' : '🦴 Golden bone (again)', `${got} of ${of} found on ${SIDES[e.side].name}` + (e.pts ? ` · +${e.pts}` : ''), 2.2);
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
      case 'bigquit': toast('Bigfoot gave up 😤', 'nice running!', 1.5); break;
      case 'bigswing':
        roarSound(); whoaSound(true); G.shake = 0.4;
        toast('WHEEEEE! 🌀', 'Bigfoot has the leash!', 2.2);
        break;
      case 'bigtoss': {
        whooshSound();
        if(e.lift) toast('All the way back to the lift! 🚀', '', 2.6);
        else toast('Tossed! 🚀', e.side === END ? 'further down the valley' : 'onto ' + SIDES[e.side].name, 2);
        break;
      }
      case 'bigland':
        thudSound(); G.shake = 0.6;
        emitSpray(e.x, y, e.z, 0, 0, 50, 7);
        emitSparks(e.x, y + 0.5, e.z, 'rainbow', 30, 6, 3);
        if(S.zone === END) toast('🦶 That was your warning', 'next time he throws you back to the lift', 2.4);
        break;
      case 'teeter': if(S.mode !== 'sled') whoaSound(true); break;
      case 'hail':
        heyoSound();
        floatSprite('❗', e.x, y + 3.4, e.z, { fg: '#ff8f2d', size: 1.4, life: 1 });
        break;
      case 'loaded': {
        const sd = SIDES[e.dest];
        clipSound(); swapLoad();
        toast(`🎁 ${e.name} loaded!`, `take it down to the train · ×${POINTS.ownTrail} if you go by ${sd.sym} ${sd.name}`, 2.6);
        break;
      }
      case 'delivered': {
        const p = e.present;
        cheerSound(); goldenSound();
        swapLoad(); syncDepot(); recordRun(e.run);
        emitSparks(e.x, y + 3, e.z, 'rainbow', 70, 7, 4);
        floatSprite(`+${e.run.deliveryPts}`, e.x, y + 5, e.z, { fg: '#ff8f2d', size: 2, life: 1.6 });
        flash('#fff6c8');
        if(!e.ready || S.train.state !== 'station') toast(`${p.icon} On the train! ${e.n}` + (e.n < MISSION.need ? ` / ${MISSION.need}` : ' aboard'), e.n >= MISSION.need && !S.gunner ? 'enough! Now bring a skier down to guard them ⛷️' : p.own ? `down its own trail: ×${POINTS.ownTrail}` : 'EXIT to the lift for the next one', 3);
        break;
      }
      case 'gunner':
        cheerSound(); goldenSound();
        swapLoad(); syncDepot(); recordRun(e.run);
        floatSprite(`+${MISSION.ally}`, e.x, y + 5, e.z, { fg: '#ff8f2d', size: 2, life: 1.6 });
        if(!e.ready) toast('❄️ Snowball guard aboard!', `${MISSION.need - e.n} more present${MISSION.need - e.n === 1 ? '' : 's'} and the train can go`, 3);
        break;
      case 'allaboard': whistleSound(true); G.party = 3; toast('🚂 ALL ABOARD!', 'jump on the back to set off, or bring more presents first', 4); break;
      case 'depart': whistleSound(false); break;
      case 'ride':
        if(e.run) recordEndless(e.run);
        swapLoad(); clipSound(); cheerSound();
        G.yardT = 0; G.tap = null; G.turn = 0; G.snap = 0;
        toast('🏠 To the orphanage!', 'Bigfoots are after the presents: snowballs and barking, all the way down', 4);
        break;
      case 'throw': throwSound(); gunnerThrew(); break;
      case 'puff': emitSpray(e.x, e.y, e.z, 0, 0, 5, 1.6); break;
      case 'splat': splatSound(false); emitSpray(e.x, e.y, e.z, 0, 0, 16, 3); break;
      case 'foeHit':
        splatSound(true); emitSpray(e.x, e.y + 1.6, e.z, 0, 0, 24, 4);
        if(e.down){ yipHigh(); floatSprite(e.how === 'bark' ? 'WOOF!' : ['SPLAT!', 'BOP!', 'GOT HIM!', 'POW!'][Math.floor(Math.random()*4)], e.x, e.y + 4, e.z, { fg: '#ff8f2d', size: 1.5, life: 0.9 }); }
        break;
      case 'rush': howlSound(); toast('🦶 Here they come!', `${e.n} at once`, 1.8); break;
      case 'foe': if(e.kind === 'alpha'){ roarSound(); toast('🦶 BIG ONE!', 'three snowballs for him', 1.6); } break;
      case 'aboard': alarmSound(); G.shake = Math.max(G.shake, 0.25); break;
      case 'grabbed': alarmSound(); floatSprite('🎁 HEY!', e.x, e.y + 4, e.z, { fg: '#ff3b3b', size: 1.7, life: 1.2 }); break;
      case 'saved': goldenSound(); floatSprite('🎁 SAVED!', e.x, e.y + 5, e.z, { fg: '#2fae5a', size: 1.8, life: 1.3 }); break;
      case 'lost': sadSound(); toast('He got away with one! 🎁💨', `${e.left} left`, 1.8); break;
      case 'dazed': splatSound(true); emitSpray(e.x, e.y, e.z, 0, 0, 34, 4); splatScreen(); G.shake = 0.4; break;
      case 'arrived': whistleSound(true); cheerKids(99); toast('🏠 We made it!', e.n ? `${e.n} presents for Snowdrop Orphanage` : 'but the wagon\'s empty...', 3); break;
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
        if(!e.back){ whooshSound(); toast('🛷 All aboard!', touch() ? 'steer to lean · JUMP to hop off' : '←/→ lean · ↓ brake · Space hops off', 2); }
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
        toast(`Tagged a ${w.label.toLowerCase()}!`, 'good pup', 1.4);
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
  const n = m.left.length;
  G.given += n; G.trains++; G.depot = []; G.gunner = null;
  G.bestNote = `${G.given} present${G.given === 1 ? '' : 's'} delivered to Snowdrop Orphanage so far`;
  savePrefs();
}
function showMission(m){
  const n = m.left.length;
  $('resTitle').textContent = n === m.total ? '🏠 Every single one!' : n ? '🏠 Special delivery!' : '🏠 An empty wagon';
  $('resSub').textContent = n === m.total ? 'Not one present lost. The children are over the moon.' : n ? 'Happy faces at Snowdrop Orphanage' : 'The Bigfoots had the lot. The children gave you cocoa anyway.';
  $('resStars').innerHTML = `<div class="dist">${n}<small>of ${m.total} presents delivered</small></div><div class="stars">${starText(m.stars)}</div>`;
  fillTable([
    ['Presents delivered', `${n} × ${MISSION.perGift}`], ['Bigfoots seen off', `${m.hits} × ${MISSION.perHit}`], ['Snatched back', `${m.saves} × ${MISSION.perSave}`],
    ['Snowballs thrown', m.thrown], ...(n && n === m.total ? [['Nothing lost!', '+' + MISSION.perfect]] : []),
  ], m.score);
  $('resBest').textContent = G.bestNote;
  setScreen('results');
}
function showResults(){
  if(G.S.ride && G.S.ride.m.state === 'done'){ showMission(G.S.ride.m); return; }
  const S = G.S, run = S.lastRun;
  if(!run) return;
  const load = run.mult > 1 ? [[`${HOW[run.how]} Pulling a ${run.how === 'sled' ? 'sled' : 'skier'}`, '×' + run.mult]] : [];
  if(run.endless){
    const b = S.banked;
    $('resTitle').textContent = '🦶 Thrown back to the lift!';
    $('resSub').textContent = 'Bigfoot has had enough of you.';
    $('resStars').innerHTML = `<div class="dist">${Math.round(run.dist)}<small>metres down the Endless</small></div>`;
    fillTable([
      ['Time', fmtTime(run.t)], ['Bigfoots met', run.bigfoots], ['Treats', run.treats],
      ['Air · tricks', `${run.air.toFixed(1)} s · ${run.tricks}`], ['Wipeouts', run.crashes], ['Points', run.score], ...load,
      ...(b ? [[`${SIDES[b.side].sym} ${SIDES[b.side].name}, on the way`, '+' + b.total]] : []),
    ], run.total + (b ? b.total : 0));
  }else{
    const sd = SIDES[run.side], most = SIDES[run.mostly], p = run.delivered;
    $('resTitle').textContent = p ? `🎁 Delivered: ${p.name}` : `🏁 ${sd.sym} ${sd.name}`;
    $('resSub').textContent = p ? `${S.depot.size} on the train` + (S.depot.size < MISSION.need ? ` · ${MISSION.need} needed` : '')
      : run.mostly !== run.side ? `Started on ${sd.name}, mostly on ${most.name}` : `${sd.short} · beat ${fmtTime(sd.par)} for the time star`;
    showStars(run);
    const cond = p ? Math.round(p.cond) : 0;
    fillTable([
      ['Time', fmtTime(run.t)],
      ['Gates', `${run.gates}` + (run.missed ? ` (missed ${run.missed})` : '')],
      ['Treats', run.treats],
      ['Air · tricks', `${run.air.toFixed(1)} s · ${run.tricks}`],
      ['Best combo', `${run.best} (x${Math.min(POINTS.comboMax, 1 + Math.floor(run.best/POINTS.streakEvery))})`],
      ...(run.powder ? [['Powder', run.powder + ' m']] : []),
      [p ? 'Spills' : 'Wipeouts', run.crashes],
      ['Run points', run.score],
      ['Terrain bonus', '+' + run.terrainBonus],
      ['Time bonus', '+' + run.timeBonus],
      ...load,
      ...(run.ally ? [['❄️ Snowball guard aboard', '+' + run.ally]] : []),
      ...(p ? [[`Present, ${cond}%` + (cond >= 95 ? ' ✨' : cond < 40 ? ' 💔' : '') + (p.own ? ` · own trail ×${POINTS.ownTrail}` : ''), '+' + run.deliveryPts]] : []),
    ], run.total);
  }
  $('resBest').textContent = G.bestNote;
  setScreen('results');
}

/* ================================================================== HUD */
/* Defending the train: what to press, who's on the wagon, and which way to turn. */
function missionHud(S, touch){
  const m = S.ride.m, L = $('foeL'), R = $('foeR');
  if(m.state !== 'run'){ setStatus('', ''); L.style.display = R.style.display = 'none'; return; }
  const on = m.foes.filter(f => f.state === 'wagon').length, run = m.foes.some(f => f.gift && f.state === 'off');
  if(m.daze > 0) setStatus('❄️ Snow in the goggles!', 'danger');
  else if(run) setStatus('🎁 He\'s got one! Hit him before he reaches the trees', 'danger');
  else if(on) setStatus((on > 1 ? `🦶 ${on} on the wagon! ` : '🦶 He\'s on the wagon! ') + (S.barkCd <= 0 ? (touch ? 'BARK or throw' : 'Bark (B) or throw') : 'Throw!'), 'danger');
  else if(S.ride.t > 2 && S.ride.t < 15) setStatus(touch ? '❄️ Tap a Bigfoot to throw! BARK shakes them off' : '❄️ Click a Bigfoot, or ←/→ and Space, to throw · B barks them off', '');
  else setStatus('', '');
  // anyone out of sight, and how worried to be
  const g = gunnerSpot(S, {}), side = { L: [0, 0], R: [0, 0] };
  for(const f of m.foes){
    if(f.state === 'tumble') continue;
    const off = angDiff(Math.atan2(f.x - g.x, f.z - g.z), g.yaw + m.aim);
    if(Math.abs(off) < 0.62) continue;
    const s = off > 0 ? side.L : side.R;
    s[0]++; if(f.gift || f.state === 'wagon' || f.state === 'leap') s[1] = 1;
  }
  for(const [el, s, a] of [[L, side.L, '◀'], [R, side.R, '▶']]){
    el.style.display = s[0] ? 'block' : 'none';
    el.classList.toggle('hot', !!s[1]);
    const h = (a === '◀' ? a + ' ' : '') + '🦶' + (s[0] > 1 ? s[0] : '') + (a === '▶' ? ' ' + a : '');
    if(el.textContent !== h) el.textContent = h;
  }
}
/* a face full of snow */
function splatScreen(){ const e = $('splat'); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }
/* the foe most worth turning to: whoever has a present, then whoever's nearly got one */
function worstFoe(S, side){
  const m = S.ride.m, g = gunnerSpot(S, {});
  let best = null, bs = 1e9;
  for(const f of m.foes){
    if(f.state === 'tumble') continue;
    const off = angDiff(Math.atan2(f.x - g.x, f.z - g.z), g.yaw + m.aim);
    if(side && off*side < 0.3) continue;
    const q = (f.gift ? 0 : f.state === 'wagon' ? 100 : f.state === 'leap' ? 200 : 300) + Math.hypot(f.x - g.x, f.z - g.z);
    if(q < bs){ bs = q; best = off; }
  }
  return best;
}
/* Tap or click to throw where you point; drag to swing the view. */
function wireThrow(){
  const cv = $('c');
  let d = null;
  const riding = () => G.screen === 'play' && G.S && G.S.ride && G.S.ride.m.state === 'run';
  cv.addEventListener('pointerdown', e => { if(riding()){ d = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: false }; } });
  window.addEventListener('pointermove', e => {
    if(!d || e.pointerId !== d.id) return;
    if(Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 14) d.far = true;
    if(d.far && riding()) G.turn += (e.clientX - d.x)/innerWidth*2.6;
    d.x = e.clientX; d.y = e.clientY;
  });
  const up = e => { if(!d || e.pointerId !== d.id) return; if(!d.far && riding() && e.type === 'pointerup') G.tap = { x: e.clientX, y: e.clientY }; d = null; };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  for(const [id, s] of [['foeL', 1], ['foeR', -1]]) $(id).addEventListener('pointerdown', e => { e.preventDefault(); if(riding()){ G.snap = 0.5; G.snapSide = s; } });
}
/* what the skier should do this step, from keys, thumbs and taps */
function missionInput(S, inp, dt){
  const m = S.ride.m;
  inp.turn = G.turn; G.turn = 0;
  if(G.snap > 0){
    G.snap -= dt;
    const off = worstFoe(S, G.snapSide || 0);
    if(off == null || Math.abs(off) < 0.06){ G.snap = 0; G.snapSide = 0; }else inp.turn += clamp(off*9*dt, -7*dt, 7*dt);
    if(G.snap <= 0) G.snapSide = 0;
  }
  if(G.tap && m.cool <= 0){
    // who's under the finger? else straight at the spot
    let foe = 0, bd = Math.max(60, innerWidth*0.07);
    for(const f of m.foes){
      if(f.state === 'tumble') continue;
      _sv.set(f.x, f.y + 1.7*f.sc, f.z).project(camera);
      if(_sv.z > 1) continue;
      const q = Math.hypot((_sv.x*0.5 + 0.5)*innerWidth - G.tap.x, (-_sv.y*0.5 + 0.5)*innerHeight - G.tap.y);
      if(q < bd){ bd = q; foe = f.id; }
    }
    _sv.set(G.tap.x/innerWidth*2 - 1, 1 - G.tap.y/innerHeight*2, 0.5).unproject(camera).sub(camera.position).normalize();
    const g = gunnerSpot(S, {}), R = 24;
    inp.tap = { foe, yaw: Math.atan2(camera.position.x + _sv.x*R - g.x, camera.position.z + _sv.z*R - g.z) };
    G.tap = null;
  }
}
const _sv = new THREE.Vector3();
function updateHud(S){
  const k = S.skier, d = S.dog, L = S.leash, run = S.run;
  const zone = S.zone;
  const zEl = $('zone');
  const RM = S.ride && S.ride.m;
  $('depotVal').textContent = RM ? `${RM.left.length}/${RM.total}` : `${S.depot.size}/${MISSION.need}${S.gunner ? ' ⛷️' : ''}`;
  document.body.classList.toggle('riding', !!S.ride);
  document.body.classList.toggle('arrived', !!RM && RM.state !== 'run');
  if(!RM) $('foeL').style.display = $('foeR').style.display = 'none';
  if(S.ride){
    $('zoneSym').textContent = '🚂'; $('zoneSym').style.color = '';
    $('zoneName').textContent = 'Defend the train!';
    zEl.style.borderLeftColor = '#c8322f';
  }else if(zone < 0){
    $('zoneSym').textContent = '⛰'; $('zoneSym').style.color = '';
    $('zoneName').textContent = 'Summit · ' + (S.mode === 'solo' ? 'solo' : S.mode === 'ski' ? 'with a skier' : S.cargo ? 'with a present' : 'with a sled');
    zEl.style.borderLeftColor = '#ff8f2d';
  }else{
    const sd = SIDES[zone];
    $('zoneSym').textContent = sd.sym; $('zoneSym').style.color = sd.color;
    $('zoneName').textContent = zone === END ? sd.name : sd.name + ' · ' + sd.short;
    zEl.style.borderLeftColor = sd.color;
  }
  $('clock').textContent = run ? fmtTime(run.t) : '—';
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
  const bigfoot = S.wild.list.find(a => a.kind === 'bigfoot' && (a.state === 'chase' || a.state === 'stun' || a.state === 'swing'));
  const ub = $('unclipBtn'), ul = '✂ Let go of the leash';
  ub.classList.toggle('on', !S.ride && canUnhitch(S));
  if(ub.textContent !== ul) ub.textContent = ul;
  if(S.ride) missionHud(S, touch);
  else if(canBoardTrain(S)) setStatus(touch ? '🚂 JUMP on the back!' : '🚂 Press SPACE to jump on the back!', 'warn');
  else if(S.train.state === 'boarding' && S.mode === 'solo') setStatus('🚂 Ready! Jump on the back, or EXIT for more presents', 'warn');
  else if(S.banked && zone !== END && S.mode === 'ski' && !S.gunner) setStatus('⛷️ Bring your skier up beside the snowball wagon and they\'ll guard the train', '');
  else if(S.toss) setStatus(S.toss.phase === 'swing' ? '🌀 Round and round…' : '🚀 Wheee!', 'warn');
  else if(bigfoot) setStatus(bigfoot.state === 'stun' ? '🦶 He flinched — get away!' : (S.endGrabs ? '🦶 LAST CHANCE! ' : '🦶 Bigfoot! ') + (touch ? 'Outrun him — BARK makes him flinch' : 'Outrun him — B to bark, he hates it'), 'danger');
  else if(wolf && wolf.state === 'grab') setStatus(touch ? '🐺 The wolf has your leash — BARK!' : '🐺 The wolf has your leash — press B to BARK!', 'danger');
  else if(wolf && Math.hypot(wolf.x - d.x, wolf.z - d.z) < 45) setStatus(touch ? '🐺 Wolf incoming — BARK to scare it off' : '🐺 Wolf incoming — B to bark it off', 'warn');
  else if(k.state === 'down' || k.state === 'tumble') setStatus(S.mode === 'sled' ? 'Present overboard! Run back and nose it onto the sled 🐶' : 'Your skier fell! Run back and lick them up 🐶', 'danger');
  else if(k.state === 'lick' || k.state === 'getup') setStatus(S.mode === 'sled' ? 'Heave-ho! 🎁' : 'Good pup! 💕', '');
  else if(k.state === 'loose') setStatus(S.mode === 'sled' ? 'Runaway sled! Catch it!' : 'Unclipped! Get back to your skier!', 'danger');
  else if(k.state === 'wait') setStatus(S.mode === 'sled' ? 'Sled unclipped — run back to it to clip on' : 'Leash unclipped — run back to your skier to clip on', 'warn');
  else if(L.strain > 0.6) setStatus(touch ? '⚠ Skier is overtaking! SPRINT or cut across the slope' : '⚠ Skier is overtaking! Sprint (Shift) or cut across the slope', 'danger');
  else if(S.banked && zone !== END && S.cargo) setStatus('🚂 Pull the sled up beside the train\'s wagon to load the present', '');
  else if(S.banked && zone !== END && !S.finished) setStatus('🚡 EXIT on the left to ride the lift · ∞ on the right to keep skiing, for as long as you last', '');
  else if(!d.running && d.speed < 0.5 && !(zone < 0 && S.mode === 'solo' && Math.hypot(d.x, d.z) > 26)) setStatus(touch ? 'Hold MUSH or push the paw pad up to run · drag it sideways to steer' : 'Hold ↑ to run · ←/→ to steer · Shift to sprint', '');
  else if(S.zone >= 0 && k.air && k.airT > 0.12 && S.mode !== 'sled' && (S.mode !== 'solo' || k.offRamp) && !S.trick && k.vy > -2) setStatus(touch ? '🤘 JUMP for a trick!' : '🤘 Space for a trick!', '');
  else if(S.riding) setStatus(touch ? '🛷 Riding! Steer to lean · JUMP to hop off (steer as you hop to jump clear)' : '🛷 Riding! ←/→ lean · ↓ brake · Space hop off (steer as you hop to jump clear)', '');
  else if(S.mode === 'sled' && !S.cargo && k.state === 'ski' && S.leash.attached && Math.hypot(k.x - d.x, k.z - d.z) < SKI.boardReach && d.speed < 3 && zone >= 0)
    setStatus(touch ? '🛷 JUMP to hop on the sled and ride it' : '🛷 Space to hop on the sled and ride it', '');
  else if(S.mode === 'sled' && S.cargo && (k.tipT || 0) > 0.12) setStatus('⚠ Easy! The present is tipping — straighten out', 'danger');
  else if(S.mode === 'sled' && S.cargo && zone < 0) setStatus(`🎁 ${S.cargo.name} → the train in the village · worth ×${POINTS.ownTrail} down its own trail, ${SIDES[S.cargo.dest].sym} ${SIDES[S.cargo.dest].name}`, '');
  else if(zone < 0 && S.folk.some(f => f.state === 'hail') && S.mode === 'solo') setStatus('👋 They\'ve stopped for you: run up to them to clip in', '');
  else if(zone < 0 && !run && S.mode === 'solo' && Math.hypot(d.x, d.z) < 56) setStatus((touch ? 'BARK' : 'Bark (B)') + ' at a ⛷️ skier to stop them, then run up to clip in · 🎁 presents are on the pallets by each gate · or go solo', '');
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
    const txt = `${c.icon} ${c.name} · ${SIDES[c.dest].sym} → 🚂`;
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
/* On the train the camera stands behind the skier, looking down their aim. At the orphanage it
   steps down into the yard to watch the presents go in. */
function rideCamera(S, dt){
  const m = S.ride.m, g = gunnerSpot(S, {});
  let e = 1, fov = 62;
  if(m.state === 'run'){
    const yaw = g.yaw + m.aim, fx = Math.sin(yaw), fz = Math.cos(yaw);
    // high on a trestle, get up and look down, or they'd be hidden under the wagon
    const drop = clamp(g.y - terrainAt(G.M.G, g.x + fx*7, g.z + fz*7) - 1.5, 0, 6);
    G.drop = lerp(G.drop || 0, drop, Math.min(1, dt*3));
    _want.set(g.x - fx*4.4 - fz*0.9, g.y + 3.9 + G.drop*0.42, g.z - fz*4.4 + fx*0.9);
    _look.set(g.x + fx*11, g.y + 0.2 - G.drop*0.42, g.z + fz*11);
    e = S.ride.t < 1.6 ? 1 - Math.exp(-dt*5) : 1;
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
  if(_want.y < gy) _want.y = gy;
  G.camPos.lerp(_want, e); G.camLook.lerp(_look, e);
  G.shake = Math.max(0, G.shake - dt*1.6);
  const q = G.shake*0.25;
  camera.position.set(G.camPos.x + (Math.random() - 0.5)*q, G.camPos.y + (Math.random() - 0.5)*q, G.camPos.z + (Math.random() - 0.5)*q);
  camera.lookAt(G.camLook);
  G.camDir.set(G.camLook.x - G.camPos.x, 0, G.camLook.z - G.camPos.z).normalize();
  if(Math.abs(camera.fov - fov) > 0.2){ camera.fov = lerp(camera.fov, fov, Math.min(1, dt*3)); camera.updateProjectionMatrix(); }
}
function updateCamera(S, dt){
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
    G.camDir.lerp(_dir, 1 - Math.exp(-dt*(sp > 1.2 ? (T ? 4 : 2.2) : 3))).normalize();
  }
  const speedPull = clamp(Math.max(T ? 0 : sp, T ? 0 : k.speed)/20, 0, 1);
  const tossMul = T ? (T.phase === 'swing' ? 1.6 : 1.2) : 1;
  const back = C.back*(1 + speedPull*0.35)*tossMul, up = C.up*(1 + speedPull*0.15)*tossMul;
  _want.copy(_f).addScaledVector(G.camDir, -back);
  if(C.side && !T){ _want.x += G.camDir.z*C.side; _want.z -= G.camDir.x*C.side; }
  _want.y += up;
  const gy = terrainAt(G.M.G, _want.x, _want.z) + 2.2;
  if(_want.y < gy) _want.y = gy;
  // over the roof of the summit hut, not through it
  const hut = Math.hypot(_want.x, _want.z);
  if(hut < 9) _want.y = Math.max(_want.y, terrainAt(G.M.G, 0, 0) + 11);
  G.camPos.lerp(_want, 1 - Math.exp(-dt*(T && T.phase === 'fly' ? 6 : C.lag)));
  const gy2 = terrainAt(G.M.G, G.camPos.x, G.camPos.z) + 1.6;
  if(G.camPos.y < gy2) G.camPos.y = gy2;
  _look.copy(_f).addScaledVector(G.camDir, C.ahead);
  G.camLook.lerp(_look, 1 - Math.exp(-dt*8));
  camera.position.copy(G.camPos);
  if(G.shake > 0){
    G.shake = Math.max(0, G.shake - dt);
    camera.position.x += (Math.random() - 0.5)*G.shake*0.8;
    camera.position.y += (Math.random() - 0.5)*G.shake*0.8;
  }
  camera.lookAt(G.camLook);
  // turbo widens the view; a catch punches it
  G.fovKick = Math.max(0, (G.fovKick || 0) - dt*14);
  const fov = 56 + speedPull*12 + (S.chaseMul > 1 || S.boostT > 0 ? 7 : 0) + (k.air && k.offRamp ? 4 : 0) + G.fovKick;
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

/* ================================================================== the loop */
const _da = new THREE.Vector3(), _ka = new THREE.Vector3(), _dp = new THREE.Vector3();
function frame(now){
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - (G.last || now))/1000));
  G.last = now;
  if(!G.M) return;
  watchFrame(dt);
  const S = G.S;
  if(G.screen === 'play' && S){
    const inp = readSkiInput(dt);
    if(S.ride) missionInput(S, inp, dt);
    stepSim(S, inp, dt);
    handleEvents(S);
    if(G.resultsAt && now > G.resultsAt){ G.resultsAt = 0; showResults(); }
  }else if(G.screen === 'play' || G.screen === 'pause' || G.screen === 'results'){
    readSkiInput(dt);
  }
  if(S && G.pup && G.screen !== 'menu'){
    const pdt = G.screen === 'play' ? dt : 0;
    posePup(G.pup, S, pdt);
    if(G.skier) (G.skier.isSled ? poseSled : poseSkier)(G.skier, S, pdt);
    // leash: harness ring to the skier's belt, or trailing from the pup once unclipped
    pupAnchorWorld(G.pup, _da);
    // (solo, it's a short lead dragged about at the summit, and put away for the run)
    const solo = S.mode === 'solo';
    G.leash.mesh.visible = (!solo || S.zone < 0) && !S.ride;
    if(S.leash.attached && G.skier) skierAnchorWorld(G.skier, _ka);
    else{
      const back = solo ? 1.5 : 3.5;
      _ka.set(S.dog.x - Math.sin(S.dog.yaw)*back, 0, S.dog.z - Math.cos(S.dog.yaw)*back);
      _ka.y = groundAt(S.M, _ka.x, _ka.z) + 0.05;
    }
    if(updateLeash(G.leash, _da, _ka, S.leash.attached ? S.leash.len : solo ? 1.9 : 4.2, S.leash, (x, z) => groundAt(S.M, x, z), now/1000, pdt) && G.screen === 'play')
      twangSound(S.leash.T/500);
    if(G.screen === 'play'){
      updateCamera(S, dt);
      // snow spray off the skis: carving, plowing and landing throw snow
      const k = S.skier;
      if(S.ride){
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
    updateScene(S, G.screen === 'play' ? dt : 0, camera.position, G.camDir, _dp);
    updateFauna(S, G.screen === 'play' ? dt : 0);
    updateEndless(S, now/1000);
    updateSummit(S, G.screen === 'play' ? dt : 0, now/1000, false);
    updateTrain(S, G.screen === 'play' ? dt : 0, now/1000);
    updateMission(S, G.screen === 'play' ? dt : 0, now/1000);
    if(G.screen === 'play') trainNoise(S, dt);
    if(G.screen === 'play'){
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
    if(S){ updateScene(S, dt, camera.position, G.camDir, _dp); stepFolk(S, dt); updateSummit(S, dt, now/1000, true); updateTrain(S, dt, now/1000); updateMission(S, dt, now/1000); }
  }
  if(G.toastT > 0){ G.toastT -= dt; if(G.toastT <= 0) $('toast').classList.remove('on'); }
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
      else if(G.screen === 'results'){ rideLift(); setScreen('play'); }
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
boot();

export { G };
