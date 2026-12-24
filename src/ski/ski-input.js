/* Keyboard + touch -> {steer, run, sprint, whoa, bark, jump}. The pup only runs while
   forward is HELD (up / W / MUSH / the paw pad pushed up). Same touch lessons as Neon Pups'
   input (whose comments explain each one at length): the steer pad is ONE analog drag
   surface with a captured pointer, buttons show a `pressed` class set on the same pointer
   event (iOS applies :active late), raw touch events are prevented as well as pointer
   events, and double-tap / pinch zoom are blocked on the play surface only.

   Steering sign: + is LEFT, as everywhere else in the suite. */
const skiKeys = new Set();
const skiTouch = { run: false, sprint: false };
let skiIsTouch = false;
let steerSmooth = 0, touchSteer = 0, touchFwd = 0, steerPointer = null;
let barkQueued = false, goQueued = false, jumpQueued = false;
const skiHandlers = {};
const holdEls = [];

function initSkiInput(handlers){
  Object.assign(skiHandlers, handlers || {});
  window.addEventListener('keydown', e => {
    if(e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(k)) e.preventDefault();
    if(!skiKeys.has(k)){
      if(k === ' ') jumpQueued = true;
      if(k === 'b') barkQueued = true;
      if(k === 'c' && skiHandlers.camera) skiHandlers.camera();
      if((k === 'p' || k === 'Escape') && skiHandlers.pause) skiHandlers.pause();
      if(k === 'u' && skiHandlers.unclip) skiHandlers.unclip();
      if(k === 'm' && skiHandlers.mute) skiHandlers.mute();
      if(k === 'Enter' && skiHandlers.confirm) skiHandlers.confirm();
    }
    skiKeys.add(k);
  });
  window.addEventListener('keyup', e => { skiKeys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });
  window.addEventListener('blur', clearAll);

  const hold = (id, key, onDown) => {
    const el = document.getElementById(id);
    if(!el) return;
    const on = e => { e.preventDefault(); markTouch(); if(key) skiTouch[key] = true; el.classList.add('pressed'); if(onDown) onDown(); };
    const off = e => { e.preventDefault(); if(key) skiTouch[key] = false; el.classList.remove('pressed'); };
    holdEls.push(el);
    el.addEventListener('touchstart', ev => { if(ev.cancelable) ev.preventDefault(); }, {passive:false});
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('contextmenu', e => e.preventDefault());
  };
  hold('tMush', 'run');
  hold('tSprint', 'sprint');
  hold('tBark', null, () => { barkQueued = true; });
  hold('tJump', null, () => { jumpQueued = true; });
  bindSteerPad(document.getElementById('tSteer'));
  blockZoomGestures();
  if(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) markTouch();
}

function clearAll(){
  skiKeys.clear(); touchSteer = 0; touchFwd = 0; steerPointer = null;
  for(const k in skiTouch) skiTouch[k] = false;
  for(const el of holdEls) el.classList.remove('pressed');
  const pad = document.getElementById('tSteer');
  if(pad) pad.classList.remove('pressed');
}

function bindSteerPad(pad){
  if(!pad) return;
  const knob = pad.querySelector('.knob');
  /* A 2-D pad now: left/right steers, pushing UP runs (and right up at the top, sprints).
     Steering has a small dead zone and a curve, so small thumb movements make small turns
     and only a full push gives the full turn rate. */
  const read = e => {
    const r = pad.getBoundingClientRect();
    const hx = r.width/2, hy = r.height/2;
    if(!hx) return;
    const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + hx))/hx));
    const y = Math.max(-1, Math.min(1, ((r.top + hy) - e.clientY)/hy));
    const ax = Math.max(0, Math.abs(x) - 0.08)/0.92;
    touchSteer = -Math.sign(x)*Math.pow(ax, 1.6);
    touchFwd = y;
  };
  const showKnob = () => {
    if(!knob) return;
    const kx = steerPointer === null ? 0 : -touchSteer, ky = steerPointer === null ? 0 : Math.max(-1, Math.min(1, touchFwd));
    knob.style.transform = `translate(${(kx*42).toFixed(1)}%, ${(-ky*30).toFixed(1)}%)`;
    pad.classList.toggle('fwd', steerPointer !== null && touchFwd > 0.3);
  };
  pad.addEventListener('touchstart', e => { if(e.cancelable) e.preventDefault(); }, {passive:false});
  pad.addEventListener('touchmove', e => { if(e.cancelable) e.preventDefault(); }, {passive:false});
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); markTouch();
    steerPointer = e.pointerId;
    pad.classList.add('pressed');
    if(pad.setPointerCapture) try{ pad.setPointerCapture(e.pointerId); }catch(err){}
    read(e); showKnob();
  });
  pad.addEventListener('pointermove', e => {
    if(steerPointer !== e.pointerId) return;
    e.preventDefault();
    read(e); showKnob();
  });
  const up = e => {
    if(steerPointer !== e.pointerId) return;
    e.preventDefault();
    steerPointer = null; touchSteer = 0; touchFwd = 0; showKnob();
    pad.classList.remove('pressed');
  };
  pad.addEventListener('pointerup', up);
  pad.addEventListener('pointercancel', up);
  pad.addEventListener('lostpointercapture', up);
  pad.addEventListener('contextmenu', e => e.preventDefault());
}

const DOUBLE_TAP_MS = 350;
let lastTouchEndT = -1e9;
function inPlaySurface(node){
  for(let n = node; n; n = n.parentNode){
    if(n.id === 'c' || n.id === 'hud' || n.id === 'touchCtl') return true;
  }
  return false;
}
function blockZoomGestures(){
  window.addEventListener('touchend', e => {
    if(document.body.getAttribute('data-screen') !== 'play') return;
    if(!inPlaySurface(e.target)) return;
    const now = Date.now();
    if(now - lastTouchEndT <= DOUBLE_TAP_MS) e.preventDefault();
    lastTouchEndT = now;
  }, {passive: false});
  for(const type of ['gesturestart','gesturechange','gestureend']){
    window.addEventListener(type, e => {
      if(document.body.getAttribute('data-screen') === 'play') e.preventDefault();
    }, {passive: false});
  }
}

function markTouch(){
  if(skiIsTouch) return;
  skiIsTouch = true;
  document.body.classList.add('touch');
}

function readSkiInput(dt){
  const K = k => skiKeys.has(k);
  const left = K('a') || K('ArrowLeft'), right = K('d') || K('ArrowRight');
  const want = (left ? 1 : 0) - (right ? 1 : 0);
  if(steerPointer !== null){
    steerSmooth += (touchSteer - steerSmooth)*Math.min(1, dt*10);
  }else{
    // keys ease in: a tap is a nudge, holding builds to a full turn over ~1/3 s
    const rate = want === 0 ? 6 : 3;
    steerSmooth += Math.max(-rate*dt, Math.min(rate*dt, want - steerSmooth));
  }
  const out = {
    steer: steerSmooth,
    // forward only while held: up / W / MUSH / the pad pushed up
    run: K('w') || K('ArrowUp') || skiTouch.run || skiTouch.sprint || (steerPointer !== null && touchFwd > 0.3),
    // sprint: Shift while running, the SPRINT button, or the pad pushed right to the top
    sprint: ((K('Shift')) && (K('w') || K('ArrowUp'))) || skiTouch.sprint || (steerPointer !== null && touchFwd > 0.85),
    whoa: K('s') || K('ArrowDown'),
    bark: barkQueued,
    jump: jumpQueued,
    fire: jumpQueued || K(' ') || K('w') || K('ArrowUp') || skiTouch.run,          // (on the train: throw, for as long as it's held)
    go: goQueued,
  };
  barkQueued = false; goQueued = false; jumpQueued = false;
  return out;
}
function resetSkiInput(){ steerSmooth = 0; touchFwd = 0; clearAll(); barkQueued = false; goQueued = false; jumpQueued = false; }

export { initSkiInput, readSkiInput, resetSkiInput, skiKeys, skiTouch };
