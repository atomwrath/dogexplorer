/* Keyboard + touch -> {steer, run, sprint, whoa, bark, jump}. The pup only runs while
   forward is HELD (up / W / MUSH / the paw pad pushed up). Tap it once and then hold it, and the
   pup SPRINTS for as long as you hold: there's no other button for that. Same touch lessons as Neon Pups'
   input (whose comments explain each one at length): the steer pad is ONE analog drag
   surface with a captured pointer, buttons show a `pressed` class set on the same pointer
   event (iOS applies :active late), raw touch events are prevented as well as pointer
   events, and double-tap / pinch zoom are blocked on the play surface only.

   Steering sign: + is LEFT, as everywhere else in the suite. */
const skiKeys = new Set();
const skiTouch = { run: false, fire: false };
const STICK_R = 52;               // px of thumb travel to full speed, when the pad's aiming
const TAP_HOLD_MS = 340;          // from one press of forward to the next
const fwdTap = { at: -1e9, on: false, sprint: false };
let skiIsTouch = false;
let steerSmooth = 0, touchSteer = 0, touchFwd = 0, steerPointer = null;
let tiltSmooth = 0, aiming = false;            // on the train the pad and the arrows move a sight (setAiming)
let barkQueued = false, goQueued = false, jumpQueued = false;
const skiHandlers = {};
const holdEls = [];
let mushBtn = null;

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
    skiKeys.add(k); watchForward(e);
  });
  window.addEventListener('keyup', e => { skiKeys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); watchForward(e); });
  window.addEventListener('blur', clearAll);

  const hold = (id, key, onDown) => {
    const el = document.getElementById(id);
    if(!el) return;
    const on = e => { e.preventDefault(); markTouch(); if(key){ skiTouch[key] = true; watchForward(e); } el.classList.add('pressed'); if(onDown) onDown(); };
    const off = e => { e.preventDefault(); if(key){ skiTouch[key] = false; watchForward(e); } el.classList.remove('pressed'); };
    holdEls.push(el);
    el.addEventListener('touchstart', ev => { if(ev.cancelable) ev.preventDefault(); }, {passive:false});
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('contextmenu', e => e.preventDefault());
  };
  mushBtn = document.getElementById('tMush');
  hold('tMush', 'run', () => { if(aiming) jumpQueued = true; });              // (on the train it's THROW)
  hold('tBark', null, () => { barkQueued = true; });
  hold('tJump', null, () => { jumpQueued = true; });
  bindSteerPad(document.getElementById('tSteer'));
  blockZoomGestures();
  if(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) markTouch();
}

function clearAll(){
  fwdTap.on = fwdTap.sprint = false; fwdTap.at = -1e9;
  skiKeys.clear(); touchSteer = 0; touchFwd = 0; steerPointer = null;
  for(const k in skiTouch) skiTouch[k] = false;
  for(const el of holdEls) el.classList.remove('pressed');
  const pad = document.getElementById('tSteer');
  if(pad) pad.classList.remove('pressed');
}

function bindSteerPad(pad){
  if(!pad) return;
  const knob = pad.querySelector('.knob');
  /* A 2-D pad now: left/right steers, pushing UP runs (flick it up twice to sprint).
     Steering has a small dead zone and a curve, so small thumb movements make small turns
     and only a full push gives the full turn rate.
     Aiming (on the train) it's a thumbstick instead: centred wherever the thumb comes down, a
     short way to full speed, and a straighter curve, so it answers at once. */
  let ox = 0, oy = 0;
  const read = e => {
    const r = pad.getBoundingClientRect();
    const hx = r.width/2, hy = r.height/2;
    if(!hx) return;
    const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + hx))/hx));
    const y = Math.max(-1, Math.min(1, ((r.top + hy) - e.clientY)/hy));
    if(aiming){
      const q = v => { const a = Math.max(0, Math.min(1, Math.abs(v)/STICK_R) - 0.06)/0.94; return Math.sign(v)*Math.pow(a, 1.25); };
      touchSteer = -q(e.clientX - ox); touchFwd = q(oy - e.clientY); watchForward(e);
      return;
    }
    const ax = Math.max(0, Math.abs(x) - 0.08)/0.92;
    touchSteer = -Math.sign(x)*Math.pow(ax, 1.6);
    touchFwd = y; watchForward(e);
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
    // (coming down on one of its arrows counts as a half push that way)
    { const r = pad.getBoundingClientRect(), lean = (v, half) => Math.abs(v) < half*0.45 ? 0 : Math.sign(v)*STICK_R*0.6;
      ox = e.clientX - lean(e.clientX - r.left - r.width/2, r.width/2); oy = e.clientY - lean(e.clientY - r.top - r.height/2, r.height/2); }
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
    steerPointer = null; touchSteer = 0; touchFwd = 0; showKnob(); watchForward(e);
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

/* Forward, however it's being asked for: the second press inside TAP_HOLD_MS is a sprint. */
function noteForward(on, now){
  if(on && !fwdTap.on){ fwdTap.sprint = now - fwdTap.at < TAP_HOLD_MS; fwdTap.at = now; }
  if(!on) fwdTap.sprint = false;
  fwdTap.on = on;
  if(typeof document !== 'undefined' && mushBtn) mushBtn.classList.toggle('sprint', fwdTap.sprint);
  return fwdTap;
}
/* looked at on every press and release, not once a frame, and by when it happened, or a slow frame would swallow the tap */
function watchForward(e){
  noteForward(!aiming && (skiKeys.has('w') || skiTouch.run || skiKeys.has('ArrowUp') || steerPointer !== null && touchFwd > (fwdTap.on ? 0.18 : 0.3)), e && e.timeStamp || performance.now());
}
function readSkiInput(dt){
  const K = k => skiKeys.has(k);
  const left = K('a') || K('ArrowLeft'), right = K('d') || K('ArrowRight');
  const want = (left ? 1 : 0) - (right ? 1 : 0);
  if(steerPointer !== null){
    steerSmooth += (touchSteer - steerSmooth)*Math.min(1, dt*(aiming ? 40 : 17));
  }else{
    // keys ease in: a tap is a nudge, holding builds to a full turn over ~1/5 s
    const rate = want === 0 || want*steerSmooth < 0 ? (aiming ? 18 : 11) : aiming ? 7 : 5;
    steerSmooth += Math.max(-rate*dt, Math.min(rate*dt, want - steerSmooth));
  }
  if(steerPointer !== null) tiltSmooth += (touchFwd - tiltSmooth)*Math.min(1, dt*40);
  else{ const up = (K('ArrowUp') || K('w') ? 1 : 0) - (K('ArrowDown') || K('s') ? 1 : 0); tiltSmooth += Math.max(-9*dt, Math.min(9*dt, up - tiltSmooth)); }
  watchForward();
  const out = {
    steer: steerSmooth,
    // forward only while held: up / W / MUSH / the pad pushed up
    run: fwdTap.on,
    // sprint: forward tapped, then held (Shift does it too, for anyone who's used to it)
    sprint: fwdTap.sprint || K('Shift') && (K('w') || K('ArrowUp')),
    whoa: !aiming && (K('s') || K('ArrowDown') || steerPointer !== null && touchFwd < -0.6),
    // only the train looks at these two: the sight up and down, and throw (for as long as it's held)
    tilt: aiming ? tiltSmooth : 0,
    fire: barkQueued || jumpQueued || K('b') || K(' ') || skiTouch.fire || skiTouch.run,
    bark: barkQueued,
    jump: jumpQueued,
    go: goQueued,
  };
  barkQueued = false; goQueued = false; jumpQueued = false;
  return out;
}
function setAiming(on){ if(on !== aiming){ aiming = on; tiltSmooth = 0; fwdTap.on = fwdTap.sprint = false; fwdTap.at = -1e9; if(mushBtn) mushBtn.classList.remove('sprint'); } }
function resetSkiInput(){ steerSmooth = tiltSmooth = 0; touchFwd = 0; clearAll(); barkQueued = false; goQueued = false; jumpQueued = false; }

export { initSkiInput, readSkiInput, resetSkiInput, setAiming, noteForward, skiKeys, skiTouch };
