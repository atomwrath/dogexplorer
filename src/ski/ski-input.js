/* Keyboard + touch -> {steer, run, sprint, whoa, bark, jump}. The pup only runs while it's being
   asked to: a key held, a thumb on the stick, or SPRINT.

   Touch is Pup Trails' own scheme (src/trails/main.js explains each choice at length): a fixed oval
   stick on the left that any touch on the left half of the screen takes hold of, read as a DIRECTION
   relative to the camera (up is the way you're looking), and SPRINT held on the right. The further
   the thumb, the quicker the turn; hold it straight up and the pup straightens out by itself.

   Same touch lessons as Neon Pups' input: buttons show a `pressed` class set on the same pointer
   event (iOS applies :active late), raw touch events are prevented as well as pointer events, and
   double-tap / pinch zoom are blocked on the play surface only. On the keyboard, forward tapped and
   then held is a sprint (or Shift).

   Steering sign: + is LEFT, as everywhere else in the suite. */
const skiKeys = new Set();
const skiTouch = { sprint: false, fire: false };
/* the stick: px of thumb travel to the rim, sideways and up/down, as in Pup Trails. dx, dy: a vector in the unit disc, + is right and down */
const STICK_RX = 84, STICK_RY = 58, STICK_DEAD = 0.14;
const stick = { id: null, dx: 0, dy: 0, ox: 0, oy: 0, whoa: null };
const TAP_HOLD_MS = 340;          // from one press of forward to the next
const fwdTap = { at: -1e9, on: false, sprint: false };
let skiIsTouch = false;
let steerSmooth = 0;
let tiltSmooth = 0, aiming = false;            // on the train the arrows move a sight (setAiming)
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
    skiKeys.add(k); watchForward(e);
  });
  window.addEventListener('keyup', e => { skiKeys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); watchForward(e); });
  window.addEventListener('blur', clearAll);
  document.addEventListener('visibilitychange', () => { if(document.hidden) clearAll(); });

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
  hold('tMush', 'sprint', () => { if(aiming) jumpQueued = true; });              // (on the train it's THROW)
  hold('tBark', null, () => { barkQueued = true; });
  hold('tJump', null, () => { jumpQueued = true; });
  bindStick([document.getElementById('stickBase'), document.getElementById('c')]);
  blockZoomGestures();
  // a tablet, whatever it says about itself: with a keyboard case on, an iPad claims to be a Mac with a mouse
  const mac = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  if(mac || window.matchMedia && window.matchMedia('(pointer: coarse)').matches) markTouch();
  window.addEventListener('touchstart', markTouch, { passive: true, capture: true });
}

function clearAll(){
  fwdTap.on = fwdTap.sprint = false; fwdTap.at = -1e9;
  skiKeys.clear(); dropStick();
  for(const k in skiTouch) skiTouch[k] = false;
  for(const el of holdEls) el.classList.remove('pressed');
}

/* The stick, and anywhere else on the left half of the canvas, takes hold of it. */
function paintStick(){
  const base = document.getElementById('stickBase'), knob = document.getElementById('stickKnob');
  if(!base || !knob) return;
  base.classList.toggle('on', stick.id !== null);
  knob.style.transform = `translate(${(stick.dx*STICK_RX).toFixed(1)}px, ${(stick.dy*STICK_RY).toFixed(1)}px)`;
}
function dropStick(){ stick.id = stick.whoa = null; stick.dx = stick.dy = 0; paintStick(); }
function moveStick(e){
  let x = (e.clientX - stick.ox)/STICK_RX, y = (e.clientY - stick.oy)/STICK_RY;
  const L = Math.hypot(x, y);
  if(L > 1){ x /= L; y /= L; }
  stick.dx = x; stick.dy = y; paintStick();
}
function bindStick(els){
  for(const el of els) el.addEventListener('touchstart', e => { if(e.cancelable && document.body.getAttribute('data-screen') === 'play') e.preventDefault(); }, {passive:false});
  for(const el of els) el.addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse' && el.id === 'c' || aiming || document.body.getAttribute('data-screen') !== 'play') return;
    if(e.pointerType !== 'mouse') markTouch();
    if(el.id === 'c' && e.clientX > window.innerWidth*0.5) return;
    // the newest thumb takes over, in case the last one's lifting never reached us
    const r = document.getElementById('stickBase').getBoundingClientRect();
    stick.id = e.pointerId; stick.ox = r.left + r.width/2; stick.oy = r.top + r.height/2;
    moveStick(e);
  });
  window.addEventListener('pointermove', e => { if(e.pointerId === stick.id) moveStick(e); });
  const up = e => { if(e.pointerId === stick.id) dropStick(); };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
/* The stick, as steering. `view`: which way the camera and the pup are heading (rad), and whether
   pulling back means WHOA (under way on a run, with someone in tow) or turn round and come back. */
function readStick(view){
  const mag = Math.hypot(stick.dx, stick.dy);
  if(stick.id === null || aiming || mag < STICK_DEAD) return null;
  const ang = Math.atan2(-stick.dx, -stick.dy), back = Math.abs(ang) > 2.3;
  // (decided as it's pulled back, and kept to: stopped with it still held back, you stay stopped)
  if(!back) stick.whoa = null; else if(stick.whoa == null) stick.whoa = view.brake;
  if(back && stick.whoa) return { steer: 0, run: false, whoa: true, back: false };
  let err = view.cam + ang - view.dog; err -= Math.round(err/(Math.PI*2))*Math.PI*2;
  const t = Math.max(0, Math.min(1, (mag - STICK_DEAD)/0.72)), cap = 0.3 + 0.7*t*t*(3 - 2*t);
  return { steer: Math.max(-cap, Math.min(cap, err*2.2)), run: true, whoa: false, back };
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
  return fwdTap;
}
/* looked at on every press and release, not once a frame, and by when it happened, or a slow frame would swallow the tap */
function watchForward(e){
  noteForward(!aiming && (skiKeys.has('w') || skiKeys.has('ArrowUp')), e && e.timeStamp || performance.now());
}
const LEVEL = { cam: 0, dog: 0, brake: false };
function readSkiInput(dt, view){
  const K = k => skiKeys.has(k);
  const left = K('a') || K('ArrowLeft'), right = K('d') || K('ArrowRight');
  const want = (left ? 1 : 0) - (right ? 1 : 0);
  const st = readStick(view || LEVEL);
  if(st){
    steerSmooth += (st.steer - steerSmooth)*Math.min(1, dt*20);
  }else{
    // keys ease in: a tap is a nudge, holding builds to a full turn over ~1/5 s
    const rate = want === 0 || want*steerSmooth < 0 ? (aiming ? 18 : 11) : aiming ? 7 : 5;
    steerSmooth += Math.max(-rate*dt, Math.min(rate*dt, want - steerSmooth));
  }
  { const up = (K('ArrowUp') || K('w') ? 1 : 0) - (K('ArrowDown') || K('s') ? 1 : 0); tiltSmooth += Math.max(-9*dt, Math.min(9*dt, up - tiltSmooth)); }
  watchForward();
  const out = {
    steer: steerSmooth,
    // forward only while held: up / W / the stick / SPRINT
    run: fwdTap.on || !!st && st.run || !aiming && !st && skiTouch.sprint,
    lean: st ? -stick.dx : steerSmooth,          // which way you're leaning, whatever the pup's doing about it
    back: !!st && st.back,
    // sprint: the button held; or forward tapped, then held; or Shift
    sprint: !aiming && skiTouch.sprint || fwdTap.sprint || K('Shift') && (K('w') || K('ArrowUp')),
    whoa: !aiming && (K('s') || K('ArrowDown') || !!st && st.whoa),
    // only the train looks at these two: the sight up and down, and throw (for as long as it's held)
    tilt: aiming ? tiltSmooth : 0,
    fire: barkQueued || jumpQueued || K('b') || K(' ') || skiTouch.fire || skiTouch.sprint,
    bark: barkQueued,
    jump: jumpQueued,
    go: goQueued,
  };
  barkQueued = false; goQueued = false; jumpQueued = false;
  return out;
}
function setAiming(on){ if(on !== aiming){ aiming = on; dropStick(); tiltSmooth = 0; fwdTap.on = fwdTap.sprint = false; fwdTap.at = -1e9; } }       // (a thumb still on the stick when it's put away lets go)
function resetSkiInput(){ steerSmooth = tiltSmooth = 0; clearAll(); barkQueued = false; goQueued = false; jumpQueued = false; }

export { initSkiInput, readSkiInput, resetSkiInput, setAiming, noteForward, readStick, stick, skiKeys, skiTouch };
