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
/* A wolf's howl. One long voice: it slides up into the note, leans on it for a couple of seconds
   with the slow waver a throat has, cracks a little, and sinks away. What makes it an animal and
   not a siren is the throat: a buzzy source through an "oooo" (two resonances that open a touch
   as the pitch rises), a little breath in it, and the hillside sending it back. Another wolf,
   further off, answers. */
function howlSound(){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.03, bus = AC.createGain(), wet = AC.createDelay(1), back = AC.createGain(), dull = AC.createBiquadFilter(), send = AC.createGain();
    bus.gain.value = 1; wet.delayTime.value = 0.31; back.gain.value = 0.36; send.gain.value = 0.42; dull.type = 'lowpass'; dull.frequency.value = 1100;
    bus.connect(out()); bus.connect(send).connect(wet); wet.connect(dull).connect(back).connect(wet); dull.connect(out());
    const voice = (at, f, dur, vol) => {
      const o = AC.createOscillator(), o2 = AC.createOscillator(), br = AC.createBufferSource(), env = AC.createGain(), lfo = AC.createOscillator(), lg = AC.createGain(), mix = AC.createGain(), bg = AC.createGain();
      o.type = 'sawtooth'; o2.type = 'sine'; br.buffer = skiNoiseBuf(); br.loop = true; bg.gain.value = 0.05; mix.gain.value = 0.55;
      const glide = p => { p.setValueAtTime(f*0.56, at); p.exponentialRampToValueAtTime(f*0.74, at + dur*0.07); p.exponentialRampToValueAtTime(f*1.03, at + dur*0.2); p.linearRampToValueAtTime(f, at + dur*0.3);
        p.linearRampToValueAtTime(f*0.985, at + dur*0.56); p.exponentialRampToValueAtTime(f*1.07, at + dur*0.6); p.exponentialRampToValueAtTime(f*0.9, at + dur*0.68); p.exponentialRampToValueAtTime(f*0.58, at + dur); };
      glide(o.frequency); glide(o2.frequency);
      lfo.frequency.setValueAtTime(3.6, at); lfo.frequency.linearRampToValueAtTime(5.4, at + dur);
      lg.gain.setValueAtTime(0, at); lg.gain.linearRampToValueAtTime(f*0.016, at + dur*0.55); lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
      env.gain.setValueAtTime(0.0001, at); env.gain.exponentialRampToValueAtTime(vol*0.4, at + dur*0.08); env.gain.exponentialRampToValueAtTime(vol, at + dur*0.24); env.gain.setValueAtTime(vol, at + dur*0.55); env.gain.exponentialRampToValueAtTime(vol*0.35, at + dur*0.8); env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      const oo = (a, b, q, gain) => { const r = AC.createBiquadFilter(), g = AC.createGain(); r.type = 'bandpass'; r.Q.value = q; r.frequency.setValueAtTime(a, at); r.frequency.linearRampToValueAtTime(b, at + dur*0.25); r.frequency.linearRampToValueAtTime(a, at + dur); g.gain.value = gain; mix.connect(r).connect(g).connect(env); };
      oo(400, 560, 3.2, 1); oo(820, 1080, 5, 0.42); oo(2350, 2500, 6, 0.05);
      o.connect(mix); br.connect(bg).connect(mix);
      const sg = AC.createGain(); sg.gain.value = 0.3; o2.connect(sg).connect(env);
      env.connect(bus);
      for(const n of [o, o2, br, lfo]){ n.start(at); n.stop(at + dur + 0.05); }
    };
    voice(t0, 545, 2.9, 0.34);
    voice(t0 + 1.55, 455, 2.5, 0.1);
    // (let the echo die away, then take the whole thing apart)
    setTimeout(() => { bus.disconnect(); dull.disconnect(); }, 7000);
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

/* The leash snapping tight. A real plucked string (Karplus-Strong: a burst of noise going round
   and round a delay line, losing its edge each time), except that this one is being pulled
   tighter as it rings, so the delay gets shorter and the note bends UP about a third. Soft, warm,
   and over in half a second: you hear it hundreds of times. */
let twangs = null, twangAt = -9;
function makeTwang(rate, f0){
  const n = Math.floor(rate*0.75), y = new Float32Array(n), burstN = Math.round(rate/f0);
  let seed = 7, lp = 0, last = 0;
  const pluck = new Float32Array(burstN);
  for(let i = 0; i < burstN; i++){ seed = (seed*16807)%2147483647; lp += (seed/1073741823 - 1 - lp)*0.32; pluck[i] = lp; }
  for(let i = 0; i < n; i++){
    const t = i/rate, f = f0*(1 + 0.27*(1 - Math.exp(-t/0.11))), D = rate/f - 0.5, p = i - D, k = Math.floor(p), u = p - k;
    const a = k >= 0 ? y[k] : 0, b = k + 1 >= 0 && k + 1 < i ? y[k + 1] : 0, v = a + (b - a)*u;
    const s = (v + last)*0.5*0.9925; last = v;
    y[i] = s + (i < burstN ? pluck[i]*Math.sin(i/burstN*Math.PI) : 0);
  }
  let top = 1e-6, mean = 0;
  for(let i = 0; i < n; i++) mean += y[i]/n;
  for(let i = 0; i < n; i++) top = Math.max(top, Math.abs(y[i] - mean));
  for(let i = 0; i < n; i++) y[i] = (y[i] - mean)/top*Math.min(1, i/(rate*0.004))*Math.min(1, (n - i)/(rate*0.12));
  return y;
}
function twangSound(hard){
  whenRunning(() => {
    const t0 = AC.currentTime + 0.01, h = Math.min(1, hard || 0);
    if(t0 - twangAt < 0.35) return;                       // never a stutter of them
    twangAt = t0;
    if(!twangs) twangs = [208, 233].map(f => { const y = makeTwang(AC.sampleRate, f), b = AC.createBuffer(1, y.length, AC.sampleRate); b.getChannelData(0).set(y); return b; });
    const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = twangs[Math.random() < 0.5 ? 0 : 1]; s.playbackRate.value = 0.96 + h*0.14 + Math.random()*0.05;
    f.type = 'lowpass'; f.frequency.value = 1500 + h*1500; g.gain.value = 0.075 + h*0.075;
    s.connect(f).connect(g).connect(out()); s.start(t0);
  });
}
/* sprint topped up: a quick bright run up the scale; `full` for the whole tank */
function chargeSound(full){ (full ? [523, 659, 784, 1047, 1319] : [880, 1175]).forEach((f, i) => tone(f, 0.12, 'triangle', full ? 0.1 : 0.07, i*0.045)); }
/* the lift: the clunk of the chair scooping you up */
function chairSound(){ tone(210, 0.12, 'triangle', 0.2); tone(330, 0.09, 'square', 0.05, 0.05); burst(900, 300, 0.18, 0.25, 'bandpass'); }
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

export { makeTwang, chargeSound, chairSound, throwSound, splatSound, alarmSound, sadSound, whistleSound, chuffSound, chirpSound, heyoSound, twangSound, iceSound, boostSound, trickSound, goldenSound, stompSound, roarSound, whoaSound, howlSound, startSkiLoops, setSkiSound, gateChime, missBuzz, snapSound, clipSound, modSound, treatSound, lickSound, whooshSound };
