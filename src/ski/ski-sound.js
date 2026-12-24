/* Pup Slopes' own continuous sounds -- the hiss of skis on snow and the wind -- plus a
   few one-shots the shared library has no voice for (the clip snapping open, a gate
   chime). Everything routes through core/audio.js's master gain via out(), so the mute
   toggle covers it, and nothing starts until the shared unlock has a running context.

   Voices sit above SPEAKER_FLOOR_HZ for the same reason the barks do: a tablet speaker
   reproduces nothing under ~200 Hz, so a "whoosh" voiced low is a whoosh nobody hears. */
import { AC, out, initAudio, whenRunning } from '../core/audio.js';

let skiNoise = null;
let hissG = null, windG = null, windF = null, hissF = null;

function skiNoiseBuf(){
  if(skiNoise) return skiNoise;
  const len = AC.sampleRate*3;
  skiNoise = AC.createBuffer(1, len, AC.sampleRate);
  const d = skiNoise.getChannelData(0);
  let b = 0;
  for(let i = 0; i < len; i++){ b = 0.97*b + 0.03*(Math.random()*2 - 1); d[i] = (Math.random()*2 - 1)*0.6 + b*3; }
  return skiNoise;
}

function startSkiLoops(){
  initAudio();
  if(!AC || hissG) return;
  whenRunning(() => {
    if(hissG) return;
    const mk = (type, f, q) => { const n = AC.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    const s1 = AC.createBufferSource(); s1.buffer = skiNoiseBuf(); s1.loop = true;
    hissF = mk('bandpass', 2600, 0.7);
    hissG = AC.createGain(); hissG.gain.value = 0;
    s1.connect(hissF).connect(hissG).connect(out());
    s1.start();
    const s2 = AC.createBufferSource(); s2.buffer = skiNoiseBuf(); s2.loop = true;
    s2.playbackRate.value = 0.73;
    windF = mk('bandpass', 600, 0.5);
    windG = AC.createGain(); windG.gain.value = 0;
    s2.connect(windF).connect(windG).connect(out());
    s2.start();
  });
}

/* speed in m/s; carving 0..1 (how hard the edges are working); ground: on the snow */
function setSkiSound(speed, carving, ground, on){
  if(!hissG || !AC) return;
  const t = AC.currentTime;
  const s = Math.min(1, speed/22);
  const hiss = on && ground ? Math.min(0.32, 0.05 + s*0.18 + carving*0.16)*(speed > 0.8 ? 1 : 0) : 0;
  hissG.gain.setTargetAtTime(hiss, t, 0.06);
  hissF.frequency.setTargetAtTime(1800 + s*1600 + carving*900, t, 0.1);
  windG.gain.setTargetAtTime(on ? s*s*0.28 : 0, t, 0.25);
  windF.frequency.setTargetAtTime(420 + s*900, t, 0.3);
}

function tone(freq, dur, type, gain, when){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02 + (when || 0);
    const o = AC.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain || 0.2, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(out());
    o.start(t0); o.stop(t0 + dur + 0.02);
  });
}
function gateChime(streak){
  const base = 660*Math.pow(1.06, Math.min(12, streak || 0));
  tone(base, 0.22, 'triangle', 0.22);
  tone(base*1.5, 0.3, 'triangle', 0.16, 0.07);
}
function missBuzz(){ tone(240, 0.25, 'square', 0.08); tone(200, 0.3, 'square', 0.07, 0.1); }
function snapSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02;
    const src = AC.createBufferSource(); src.buffer = skiNoiseBuf();
    const f = AC.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
    const g = AC.createGain();
    g.gain.setValueAtTime(0.5, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
    src.connect(f).connect(g).connect(out());
    src.start(t0, Math.random()*2); src.stop(t0 + 0.08);
  });
  tone(1400, 0.08, 'square', 0.08, 0.01);
}
function clipSound(){ tone(1200, 0.05, 'square', 0.08); tone(1700, 0.07, 'square', 0.08, 0.06); }
function modSound(){ [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.15, i*0.06)); }
function treatSound(){ tone(1320, 0.09, 'sine', 0.13); tone(1760, 0.12, 'sine', 0.1, 0.05); }
function lickSound(){
  for(let i = 0; i < 4; i++){
    whenRunning(() => {
      const t0 = AC.currentTime + 0.02 + i*0.22;
      const src = AC.createBufferSource(); src.buffer = skiNoiseBuf();
      const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
      f.frequency.setValueAtTime(900, t0); f.frequency.exponentialRampToValueAtTime(2400, t0 + 0.12);
      const g = AC.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
      src.connect(f).connect(g).connect(out());
      src.start(t0, Math.random()*2); src.stop(t0 + 0.17);
    });
  }
}
function whooshSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02;
    const src = AC.createBufferSource(); src.buffer = skiNoiseBuf();
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1;
    f.frequency.setValueAtTime(500, t0); f.frequency.exponentialRampToValueAtTime(2200, t0 + 0.35);
    const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
    src.connect(f).connect(g).connect(out());
    src.start(t0, Math.random()*2); src.stop(t0 + 0.5);
  });
}

/* "Whoa!" -- the skier's voice, a moment before a fall. A sawtooth "voice" through two
   gliding vowel formants, oo -> oh -> ah, with the pitch lifting on the "oa" the way
   people actually say it. Fundamental ~200 Hz and formants above it, so a tablet speaker
   carries all of it. A wobble (`shaky`) turns it into "wo-o-oah" for a loose skier. */
function whoaSound(shaky){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02, dur = shaky ? 0.8 : 0.55;
    const f0 = 205*(0.9 + Math.random()*0.25);
    const o = AC.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0*0.92, t0);
    o.frequency.linearRampToValueAtTime(f0*1.38, t0 + 0.2);
    o.frequency.linearRampToValueAtTime(f0*0.88, t0 + dur);
    const lfo = AC.createOscillator(); lfo.frequency.value = shaky ? 9 : 5.5;
    const lg = AC.createGain(); lg.gain.value = f0*(shaky ? 0.09 : 0.03);
    lfo.connect(lg).connect(o.frequency);
    const env = AC.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(0.5, t0 + 0.06);
    env.gain.setValueAtTime(0.5, t0 + dur*0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const form = (pts, q, gain) => {
      const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
      f.frequency.setValueAtTime(pts[0], t0);
      f.frequency.linearRampToValueAtTime(pts[1], t0 + 0.2);
      f.frequency.linearRampToValueAtTime(pts[2], t0 + dur);
      const g = AC.createGain(); g.gain.value = gain;
      o.connect(f).connect(g).connect(env);
    };
    form([320, 600, 730], 7, 1.0);       // F1: oo -> oh -> ah
    form([760, 980, 1180], 9, 0.55);     // F2
    form([2400, 2500, 2550], 10, 0.12);  // a little presence
    env.connect(out());
    o.start(t0); lfo.start(t0);
    o.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
  });
}
/* a wolf's howl across the slope: the warning that one is coming */
function howlSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02, dur = 1.5;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    const env = AC.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(0.16, t0 + 0.25);
    env.gain.setValueAtTime(0.16, t0 + 1.0);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    lp.connect(env).connect(out());
    for(const det of [1, 1.006]){
      const o = AC.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(380*det, t0);
      o.frequency.exponentialRampToValueAtTime(640*det, t0 + 0.45);
      o.frequency.setValueAtTime(640*det, t0 + 0.95);
      o.frequency.exponentialRampToValueAtTime(430*det, t0 + dur);
      const lfo = AC.createOscillator(); lfo.frequency.value = 5;
      const lg = AC.createGain(); lg.gain.value = 9;
      lfo.connect(lg).connect(o.frequency);
      o.connect(lp);
      o.start(t0); lfo.start(t0); o.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
    }
  });
}

/* Bigfoot's roar: a big rough voice in a register a tablet can actually play -- a
   detuned sawtooth chord around 170-240 Hz, shaken by fast vibrato and a rasp of noise,
   swelling and falling over a second. */
function roarSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.02, dur = 1.1;
    const env = AC.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(0.35, t0 + 0.12);
    env.gain.setValueAtTime(0.35, t0 + 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 0.8;
    f.connect(env).connect(out());
    for(const base of [170, 228, 241]){
      const o = AC.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(base*0.9, t0);
      o.frequency.linearRampToValueAtTime(base*1.1, t0 + 0.3);
      o.frequency.linearRampToValueAtTime(base*0.8, t0 + dur);
      const lfo = AC.createOscillator(); lfo.frequency.value = 23;
      const lg = AC.createGain(); lg.gain.value = base*0.06;
      lfo.connect(lg).connect(o.frequency);
      o.connect(f);
      o.start(t0); lfo.start(t0); o.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
    }
    const n = AC.createBufferSource(); n.buffer = skiNoiseBuf();
    const ng = AC.createGain(); ng.gain.value = 0.25;
    n.connect(ng).connect(f);
    n.start(t0, Math.random()*2); n.stop(t0 + dur);
  });
}

/* One of Bigfoot's footfalls; `vol` 0..1 by how close he is. A thump needs low end a
   tablet can't play, so it's built as a knock around 220 Hz falling to 120, plus a dull
   crunch of snow, both of which a small speaker DOES carry -- it reads as heavy anyway. */
function stompSound(vol){
  whenRunning(() => {
    const v = Math.max(0, Math.min(1, vol));
    const t0 = AC.currentTime + 0.01;
    const o = AC.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(230, t0); o.frequency.exponentialRampToValueAtTime(110, t0 + 0.16);
    const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.55*v + 0.001, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    o.connect(g).connect(out());
    o.start(t0); o.stop(t0 + 0.25);
    const n = AC.createBufferSource(); n.buffer = skiNoiseBuf();
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.9;
    const ng = AC.createGain();
    ng.gain.setValueAtTime(0.4*v + 0.001, t0); ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
    n.connect(f).connect(ng).connect(out());
    n.start(t0, Math.random()*2); n.stop(t0 + 0.16);
  });
}

/* The leash snapping tight: a plucked string, pitch dropping a hair as it settles. This is
   the cue that you have your skier's attention, so it's short and never fatiguing. */
function twangSound(hard){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.01, v = 0.05 + 0.1*Math.min(1, hard || 0);
    for(const [m, g0] of [[1, 1], [2.01, 0.5], [3.02, 0.25]]){
      const o = AC.createOscillator(); o.type = m === 1 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(330*m, t0); o.frequency.exponentialRampToValueAtTime(292*m, t0 + 0.12);
      const g = AC.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(v*g0, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3/m + 0.06);
      o.connect(g).connect(out()); o.start(t0); o.stop(t0 + 0.42);
    }
  });
}
/* claws and ski edges skating over ice: a thin, glassy scrape */
function iceSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.01;
    const src = AC.createBufferSource(); src.buffer = skiNoiseBuf();
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 9;
    f.frequency.setValueAtTime(3200, t0); f.frequency.linearRampToValueAtTime(4600, t0 + 0.2); f.frequency.linearRampToValueAtTime(2800, t0 + 0.6);
    const g = AC.createGain();
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5, t0 + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
    src.connect(f).connect(g).connect(out()); src.start(t0, Math.random()*2); src.stop(t0 + 0.7);
  });
}
function boostSound(){ [392, 523, 784].forEach((f, i) => tone(f, 0.12, 'sawtooth', 0.07, i*0.045)); whooshSound(); }
function trickSound(n){ const b = 587*Math.pow(1.12, Math.min(6, n || 0)); [1, 1.25, 1.5].forEach((m, i) => tone(b*m, 0.16, 'triangle', 0.15, i*0.05)); }
function goldenSound(){ [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, 0.28, 'sine', 0.13, i*0.07)); }

/* ---- the train: a two-note steam whistle, and a chuff you can speed up */
function whistleSound(long){
  for(const [f, g] of [[622, 0.1], [740, 0.09], [932, 0.06]]) for(const [w, d] of long ? [[0, 0.35], [0.5, 1.5]] : [[0, 0.5]]){ tone(f, d, 'triangle', g, w); tone(f*1.006, d, 'square', g*0.18, w); }
}
function chuffSound(vol){
  whenRunning(() => {
    const t = AC.currentTime, n = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    n.buffer = skiNoiseBuf(); f.type = 'bandpass'; f.frequency.value = 420 + Math.random()*120; f.Q.value = 0.9;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5*vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    n.connect(f).connect(g).connect(out());
    n.start(t, Math.random()*2); n.stop(t + 0.15);
  });
}
function chirpSound(){ for(let i = 0; i < 4; i++) tone(2400 + Math.random()*1200, 0.06, 'sine', 0.05, i*0.07 + Math.random()*0.03); }
function heyoSound(){ tone(392, 0.16, 'triangle', 0.09); tone(587, 0.24, 'triangle', 0.09, 0.15); }

/* a snowball: the whup of the throw, and the pat of it landing */
function burst(f0, f1, dur, gain, type){
  whenRunning(() => {
    const t = AC.currentTime, n = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    n.buffer = skiNoiseBuf(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); f.Q.value = 1.1;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(f).connect(g).connect(out());
    n.start(t, Math.random()*2); n.stop(t + dur + 0.02);
  });
}
function throwSound(){ burst(500, 1500, 0.14, 0.16, 'bandpass'); }
function splatSound(big){ burst(1500, 260, 0.2, big ? 0.6 : 0.4, 'lowpass'); }
function alarmSound(){ tone(740, 0.12, 'square', 0.07); tone(554, 0.16, 'square', 0.07, 0.13); }
function sadSound(){ [392, 349, 294].forEach((f, i) => tone(f, 0.24, 'triangle', 0.1, i*0.17)); }

export { throwSound, splatSound, alarmSound, sadSound, whistleSound, chuffSound, chirpSound, heyoSound, twangSound, iceSound, boostSound, trickSound, goldenSound, stompSound, roarSound, whoaSound, howlSound, startSkiLoops, setSkiSound, gateChime, missBuzz, snapSound, clipSound, modSound, treatSound, lickSound, whooshSound };
