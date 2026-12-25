/* The mountain: one big heightfield, the trails that wind down it, and everything placed on
   them. PURE -- no THREE, no DOM -- so the physics can be exercised under node
   (tools/smoke-ski.mjs) and the scene module only ever DRAWS what this module decided.

   Shape. The bare hill is height as a function of radius and bearing from the summit: a
   stepped front face, steady flanks and a high back, cross-faded by bearing (tuning.js
   HILL). The TRAILS (SIDES[].path) are smooth curves over it. A trail that crosses the slope
   would be a miserable side-hill, so each one is graded into the hill the way a real
   cat-track is: across its corridor the snow is levelled to the height of its centreline
   (keeping a little of the cross-slope), and blended back into the hillside beyond the
   edges. A trail's height comes from the hill under its centreline, so where two trails
   cross they already agree and simply merge -- the mountain stays open everywhere.

   Trail coordinates. Everything downstream thinks in (trail, s, lat): distance along a
   trail's curve and signed metres either side of it. centrePoint() goes one way, runCoords()
   the other; runCoords finds the nearest point from a precomputed coarse grid, then refines.

   Physics and mesh agree EXACTLY. The grid below is sampled once; the mesh is built from
   those very vertices (scene.js) and groundAt() interpolates on the same two triangles
   per cell the mesh draws, so a ski can never sink into a facet or hover above it. */
import { clamp, lerp, mulberry32 } from '../core/math.js';
import { SECRET, SKI, SIDES, TRAILS, END, VILLAGE, LIFT, HILL, MOD_KEYS, FOLK, TRAIN, PRESENTS } from './tuning.js';

const TAU = Math.PI*2;

function smooth01(t){ t = clamp(t, 0, 1); return t*t*(3 - 2*t); }
function angDiff(a, b){
  let d = (a - b) % TAU;
  if(d > Math.PI) d -= TAU;
  if(d < -Math.PI) d += TAU;
  return d;
}
/* bearing of a point from the summit, in the same convention as SIDES[].theta:
   forward = (sin t, cos t) in (x, z) */
function bearing(x, z){ return Math.atan2(x, z); }

/* ------------------------------------------------------------------ noise */
function hash2(ix, iz, seed){
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0)/4294967296;
}
function vnoise(x, z, seed){
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx*fx*(3 - 2*fx), v = fz*fz*(3 - 2*fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v)*2 - 1;
}

/* ------------------------------------------------------------------ the bare hill */
const PROF_S0 = -60;                        // tables start inside the plateau
const PROF_LEN = 1100;

function boxBlur(arr, half){
  const out = new Float32Array(arr.length);
  let acc = 0, n = 0;
  for(let i = -half; i < arr.length + half; i++){
    const add = i + half, sub = i - half - 1;
    if(add < arr.length){ acc += arr[add]; n++; }
    if(sub >= 0){ acc -= arr[sub]; n--; }
    if(i >= 0 && i < arr.length) out[i] = acc/Math.max(1, n);
  }
  return out;
}
/* grade breakpoints -> depth below the summit by distance from the plateau edge, scaled so
   the whole thing loses exactly `drop` */
function buildProfile(segs, drop){
  const g = new Float32Array(PROF_LEN);
  for(let i = 0; i < PROF_LEN; i++){
    const s = PROF_S0 + i;
    let v = 0;
    if(s >= 0) for(const [at, val] of segs){ if(s >= at) v = val; else break; }
    if(s > HILL.runLen) v *= clamp(1 - (s - HILL.runLen)/40, 0, 1);      // runout to the flats
    g[i] = v;
  }
  const sm = boxBlur(boxBlur(g, 11), 11);    // two box passes ~ a 45 m wide gaussian
  const h = new Float32Array(PROF_LEN);
  for(let i = 1; i < PROF_LEN; i++) h[i] = h[i-1] + 0.5*(sm[i] + sm[i-1]);
  const k = drop/h[PROF_LEN - 1];
  for(let i = 0; i < PROF_LEN; i++) h[i] *= k;
  return h;
}
const P_FRONT = buildProfile(HILL.front, HILL.drop), P_FLANK = buildProfile(HILL.flank, HILL.drop),
      P_BACK = buildProfile(HILL.back, HILL.drop - HILL.backHigh);
function profAt(arr, s){
  const f = clamp(s - PROF_S0, 0, PROF_LEN - 1.001);
  const i = Math.floor(f);
  return lerp(arr[i], arr[i + 1], f - i);
}
function frontness(th){ return 1 - smooth01((Math.abs(angDiff(th, 0.03)) - 0.12)/0.95); }
function backness(th){ return smooth01((Math.abs(th) - 0.12)/(Math.PI*0.86)); }
function hillHeight(x, z){
  const r = Math.hypot(x, z), th = bearing(x, z), s = r - SKI.plateauR;
  const wf = frontness(th), wb = backness(th);
  let h = 0;
  if(wf > 0) h -= wf*profAt(P_FRONT, s);
  if(wf < 1) h -= (1 - wf)*lerp(profAt(P_FLANK, s), profAt(P_BACK, s), wb);
  const on = smooth01((s + 8)/70)*(1 - smooth01((r - SKI.runEnd + 70)/70));
  h += on*lerp(2.2, 4, wb)*(0.9*vnoise(x/95, z/95, 11) + 0.35*vnoise(x/37, z/37, 12));
  return h;
}

/* ------------------------------------------------------------------ trails */
const TSTEP = 3;                            // m between samples along a trail
function hermite(xs, ys, x){
  let i = 0;
  while(i < xs.length - 2 && x > xs[i + 1]) i++;
  const h = xs[i + 1] - xs[i], t = clamp((x - xs[i])/h, 0, 1);
  const tan = j => {
    if(j === 0) return (ys[1] - ys[0])/(xs[1] - xs[0]);
    if(j === xs.length - 1) return (ys[j] - ys[j - 1])/(xs[j] - xs[j - 1]);
    return (ys[j + 1] - ys[j - 1])/(xs[j + 1] - xs[j - 1]);
  };
  const m0 = tan(i)*h, m1 = tan(i + 1)*h, t2 = t*t, t3 = t2*t;
  return (2*t3 - 3*t2 + 1)*ys[i] + (t3 - 2*t2 + t)*m0 + (3*t2 - 2*t3)*ys[i + 1] + (t3 - t2)*m1;
}
function buildTrail(sd){
  const rs = sd.path.map(p => p[0]), as = sd.path.map(p => p[1]*Math.PI/180);
  const raw = [];
  for(let r = SKI.plateauR; r <= rs[rs.length - 1]; r += 2){
    const a = hermite(rs, as, r);
    raw.push([Math.sin(a)*r, Math.cos(a)*r]);
  }
  for(let z = raw[raw.length - 1][1] + 4; z < SKI.finishZ + 45; z += 4) raw.push([sd.finishX, z]);
  // round off the corners, keeping the ends where they are
  for(let k = 0; k < 60; k++) for(let i = 2; i < raw.length - 2; i++){
    raw[i][0] += (raw[i - 1][0] + raw[i + 1][0] - 2*raw[i][0])*0.45;
    raw[i][1] += (raw[i - 1][1] + raw[i + 1][1] - 2*raw[i][1])*0.45;
  }
  // even samples by arc length
  const xs = [], zs = [];
  let acc = 0, next = 0;
  for(let i = 1; i < raw.length; i++){
    const [ax, az] = raw[i - 1], [bx, bz] = raw[i], L = Math.hypot(bx - ax, bz - az);
    while(next <= acc + L){ const u = (next - acc)/L; xs.push(lerp(ax, bx, u)); zs.push(lerp(az, bz, u)); next += TSTEP; }
    acc += L;
  }
  const n = xs.length, dx = new Float32Array(n), dz = new Float32Array(n);
  for(let i = 0; i < n; i++){
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    const L = Math.hypot(xs[b] - xs[a], zs[b] - zs[a]);
    dx[i] = (xs[b] - xs[a])/L; dz[i] = (zs[b] - zs[a])/L;
  }
  let len = (n - 1)*TSTEP;
  for(let i = 0; i < n; i++) if(zs[i] >= SKI.finishZ && Math.abs(xs[i] - sd.finishX) < 6){ len = i*TSTEP; break; }
  return { n, x: Float32Array.from(xs), z: Float32Array.from(zs), dx, dz, len, h: null, cross: null };
}
const TRAILS_T = TRAILS.map(buildTrail);
function trailLen(i){ return i === END ? Infinity : TRAILS_T[i].len; }

/* ------------------------------------------------------------------ the endless valley
   Below the village, past z = END_Z0, the ground is a formula instead of a table, so it goes
   on for ever: a winding valley whose centre, width and slope are sums of sines, with steep
   wooded sides. s is simply z - END_Z0. Physics and mesh still share the same 6 m lattice
   (terrainAt), and endless.js drops trees, jumps, ice and treats on it a chunk at a time. */
const END_Z0 = VILLAGE.endless.z, END_X0 = VILLAGE.endless.x, END_WALL = 34;
function endCentre(s){
  if(s <= 0) return END_X0;
  const f = smooth01((s - 30)/220);
  return END_X0 + f*(44*Math.sin(s/165) + 22*Math.sin(s/79 + 1));
}
function endSlope(s){ return (endCentre(s + 1) - endCentre(s - 1))/2; }
function endHalf(s){
  // from chutes to wide bowls
  const w = 16.5 + 7*Math.sin(s/88 + 2) + 4*Math.sin(s/37);
  return lerp(VILLAGE.endless.w/2 - 2, Math.max(8, w), smooth01(s/90));
}
/* How far down you are after s metres. It starts as gentle as a green run (13% on average, with
   the odd flat) and gets steadily steeper, until by EG_RUN it averages 34% and pitches up to
   50% -- Wolf's Drop, only it never ends. */
const EG0 = 0.13, EG1 = 0.21, EG_RUN = 1900;      // average grade at the top, how much is added, over how far
/* ...except for one level shelf, where the railway ends and the orphanage stands (TRAIN.home).
   shelfAt: 0..1, how much on it you are; shelfRun: that added up over s. */
const SH = [TRAIN.home - END_Z0 - 190, TRAIN.home - END_Z0 + 75], SH_W = 100;
function shelfAt(s){ return smooth01((s - SH[0])/SH_W)*(1 - smooth01((s - SH[1])/SH_W)); }
function shelfRun(s){
  const ramp = q => { const u = clamp(q/SH_W, 0, 1); return SH_W*(u*u*u - u*u*u*u/2) + Math.max(0, q - SH_W); };
  return ramp(s - SH[0]) - ramp(s - SH[1]);
}
function endMean(s){ return endFall(s) - (EG0 + EG1 - 0.02)*shelfRun(s); }
function endFall(s){
  if(s <= 0) return 0;
  const u = Math.min(1, s/EG_RUN);                 // the integral of EG0 + EG1*smooth01(s/EG_RUN)
  return EG0*s + EG1*(EG_RUN*(u*u*u - u*u*u*u/2) + Math.max(0, s - EG_RUN));
}
function endDepth(s){
  if(s <= 0) return 0;
  const w = -0.1*62*(Math.cos(s/62) - 1) - 0.06*29*(Math.cos(s/29 + 1) - Math.cos(1));
  const d = endMean(s) + lerp(w, 6, shelfAt(s));
  return d*smooth01(s/60);
}
/* where you'd ski: weaves from side to side of the valley, and nothing solid is ever put on it */
function endLine(s){ return (endHalf(s) - 6)*0.75*Math.sin(s/47)*smooth01(s/80); }
function endHeight(x, z){
  const s = z - END_Z0, c = endCentre(s), out = Math.abs(x - c)*0.93 - endHalf(s) - 3 - (x > c ? 95*shelfAt(s) : 0);      // (the shelf is cut into the hillside)
  let h = -HILL.drop - endDepth(s);
  const on = smooth01(s/70);
  if(out > 0) h += on*(END_WALL*smooth01(out/62) + 3*vnoise(x/40, z/40, 41)*smooth01(out/30));
  return h + on*1.1*vnoise(x/43, z/43, 42);
}

/* The railway line at `z`: where it is (x, y), and its slope across and down per metre of z.
   It takes the valley's overall fall but not its bumps: worked out every 12 m from the highest
   ground nearby, then averaged, so it's always clear of the snow and never lurches. Where the
   ground drops away it's on trestles. */
const TK = 12, TN = 4;
function trackX(z){ const s = z - END_Z0; return s <= 0 ? TRAIN.x : endCentre(s) + TRAIN.off + (TRAIN.x - END_X0 - TRAIN.off)*(1 - smooth01(s/90)); }
function trackNode(M, n){
  const N = M.track || (M.track = { top: new Map(), y: new Map() });
  let y = N.y.get(n);
  if(y != null) return y;
  const over = q => {                               // the ground at node q, above the valley's average fall
    let v = N.top.get(q);
    if(v == null){ const z = q*TK; v = Math.max(terrainAt(M.G, trackX(z), z), terrainAt(M.G, trackX(z + 6), z + 6)) + endMean(z - END_Z0); N.top.set(q, v); }
    return v;
  };
  const level = W => {
    let sum = 0;
    for(let a = -W; a <= W; a++){ let m = -Infinity; for(let b = -W; b <= W; b++) m = Math.max(m, over(n + a + b)); sum += m; }
    return sum/(2*W + 1);
  };
  const s = n*TK - END_Z0;                          // hugging the snow through the village, then rising onto trestles
  const hug = Math.max(1 - smooth01((s - 5)/80), smooth01((s - SH[0] - 20)/90));
  y = lerp(level(TN), level(1), hug) - endMean(s) + 0.3 + 3.2*Math.min(smooth01((s - 20)/90), 1 - hug);
  N.y.set(n, y);
  return y;
}
function trackY(M, z){
  const f = z/TK, n = Math.floor(f), u = f - n;
  const a = trackNode(M, n - 1), b = trackNode(M, n), c = trackNode(M, n + 1), d = trackNode(M, n + 2);
  return b + 0.5*u*(c - a + u*(2*a - 5*b + 4*c - d + u*(3*(b - c) + d - a)));     // Catmull-Rom
}
function trackAt(M, z){
  return { x: trackX(z), y: trackY(M, z), z, dx: (trackX(z + 1) - trackX(z - 1))/2, dy: (trackY(M, z + 1) - trackY(M, z - 1))/2 };
}

/* the trail's centre `s` metres along it, its direction (dx, dz) and its left (px, pz) */
function centrePoint(i, s){
  if(i === END){
    const m = endSlope(s), L = Math.sqrt(1 + m*m), dx = m/L, dz = 1/L;
    return { x: endCentre(s), z: END_Z0 + s, dx, dz, px: dz, pz: -dx };
  }
  const T = TRAILS_T[i];
  const f = clamp(s/TSTEP, 0, T.n - 1.001), k = Math.floor(f), u = f - k;
  let dx = lerp(T.dx[k], T.dx[k + 1], u), dz = lerp(T.dz[k], T.dz[k + 1], u);
  const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
  const over = s - f*TSTEP;                          // before the gate / past the end: straight on
  return { x: lerp(T.x[k], T.x[k + 1], u) + dx*over, z: lerp(T.z[k], T.z[k + 1], u) + dz*over, dx, dz, px: dz, pz: -dx };
}

/* half-width of the snow at s: a table, because trails pinch and open out (planFeatures) */
TRAILS_T.forEach((T, i) => { T.half = new Float32Array(T.n).fill(TRAILS[i].half); T.islands = []; T.rolls = []; T.narrows = []; });
function halfAt(i, s){
  if(i === END) return endHalf(s);
  const T = TRAILS_T[i], f = clamp(s/TSTEP, 0, T.n - 1.001), k = Math.floor(f);
  return lerp(T.half[k], T.half[k + 1], f - k);
}
/* The sensible line down: the middle, except round an island of trees, where it takes the
   side the gates do. Metres to the left of centre. */
function lineAt(i, s){
  if(i === END) return endLine(s);
  let o = 0;
  for(const q of TRAILS_T[i].islands){
    const d = Math.abs(s - q.s) - q.len/2;
    if(d < 38) o = q.side*q.line*(1 - smooth01(d/38));
  }
  return o;
}
function linePoint(i, s, extra){
  const c = centrePoint(i, s), o = lineAt(i, s) + (extra || 0);
  c.x += c.px*o; c.z += c.pz*o;
  return c;
}
/* is this spot (in trail coordinates) inside an island? pad grows it */
function inIsland(i, s, lat, pad){
  if(i === END) return false;
  for(const q of TRAILS_T[i].islands){
    const a = (s - q.s)/(q.len/2 + pad), b = lat/(q.hw + pad);
    if(a*a + b*b < 1) return true;
  }
  return false;
}

/* nearest-sample index for every trail on a coarse grid, so runCoords() starts next door */
const NG = { cell: 14, E: 1078, n: 0, idx: [] };
NG.n = Math.ceil(2*NG.E/NG.cell) + 1;
for(const T of TRAILS_T){
  const g = new Int16Array(NG.n*NG.n);
  for(let j = 0; j < NG.n; j++) for(let i = 0; i < NG.n; i++){
    const x = -NG.E + i*NG.cell, z = -NG.E + j*NG.cell;
    let best = 0, bd = Infinity;
    for(let k = 0; k < T.n; k += 3){
      const d = (T.x[k] - x)*(T.x[k] - x) + (T.z[k] - z)*(T.z[k] - z);
      if(d < bd){ bd = d; best = k; }
    }
    g[j*NG.n + i] = best;
  }
  NG.idx.push(g);
}
/* where (x, z) is relative to trail i: s along it, signed metres to its left, and the plain
   distance from its curve (which, past either end, is more than |lat|) */
function runCoords(i, x, z){
  if(i === END){
    let q = z - END_Z0, m = 0, off = 0;
    for(let k = 0; k < 3; k++){ m = endSlope(q); off = x - endCentre(q); q += (z - END_Z0 - q + off*m)/(1 + m*m); }
    const lat = (x - endCentre(q))*Math.sqrt(1 + m*m)/(1 + m*m) - (z - END_Z0 - q)*m/Math.sqrt(1 + m*m);
    return { s: q, lat, dist: Math.abs(lat), half: endHalf(q) };
  }
  const T = TRAILS_T[i];
  const gi = clamp(Math.round((x + NG.E)/NG.cell), 0, NG.n - 1), gj = clamp(Math.round((z + NG.E)/NG.cell), 0, NG.n - 1);
  let k = NG.idx[i][gj*NG.n + gi];
  const d2 = q => (T.x[q] - x)*(T.x[q] - x) + (T.z[q] - z)*(T.z[q] - z);
  let bd = d2(k);
  const lo = Math.max(0, k - 7), hi = Math.min(T.n - 1, k + 7);
  for(let q = lo; q <= hi; q++){ const d = d2(q); if(d < bd){ bd = d; k = q; } }
  // project onto the two segments that meet at the nearest sample
  let best = null;
  for(const a of [k - 1, k]){
    if(a < 0 || a + 1 >= T.n) continue;
    const ex = T.x[a + 1] - T.x[a], ez = T.z[a + 1] - T.z[a], L2 = ex*ex + ez*ez;
    let u = ((x - T.x[a])*ex + (z - T.z[a])*ez)/L2;
    const free = (a === 0 && u < 0) || (a + 2 >= T.n && u > 1);   // off an end: keep counting s
    const uc = clamp(u, 0, 1);
    const px = T.x[a] + ex*uc, pz = T.z[a] + ez*uc, d = Math.hypot(x - px, z - pz);
    if(!best || d < best.dist){
      const L = Math.sqrt(L2);
      const side = ((x - T.x[a])*ez - (z - T.z[a])*ex)/L;
      best = { s: (a + (free ? u : uc))*TSTEP, lat: free ? side : Math.sign(side || 1)*d, dist: d };
    }
  }
  best.half = halfAt(i, best.s);
  return best;
}
function nearestTrail(x, z){
  let best = null;
  for(let i = 0; i < TRAILS.length; i++){
    const c = runCoords(i, x, z);
    if(!best || c.dist < best.dist){ best = c; best.i = i; }
  }
  return best;
}
/* Which trail you're ON: the one you were already on while you're within its corridor (so
   crossing another trail doesn't flip you onto it), else the nearest. */
function zoneAt(x, z, prefer){
  if(inEndless(x, z)) return END;
  if(prefer != null && prefer >= 0 && prefer !== END){ const c = runCoords(prefer, x, z); if(c.dist < c.half + 9) return prefer; }
  return nearestTrail(x, z).i;
}
/* past the last gate and into the valley */
function inEndless(x, z){ return z > END_Z0 + 4 && Math.abs(x - endCentre(z - END_Z0)) < 130; }
function dominantSide(x, z){ return nearestTrail(x, z).i; }

/* where trails cross: { a, b, sa, sb, x, z } */
const CROSSINGS = [];
for(let a = 0; a < TRAILS.length; a++) for(let b = a + 1; b < TRAILS.length; b++){
  let last = null;
  for(let s = 40; s < TRAILS_T[a].len - 45; s += TSTEP){
    const p = centrePoint(a, s), c = runCoords(b, p.x, p.z);
    if(last && last.lat*c.lat < 0 && c.dist < 8 && c.s > 40 && c.s < TRAILS_T[b].len - 45) CROSSINGS.push({ a, b, sa: s, sb: c.s, x: p.x, z: p.z });
    last = c;
  }
}
function crossingNear(i, s, pad){
  return CROSSINGS.some(c => (c.a === i && Math.abs(c.sa - s) < pad) || (c.b === i && Math.abs(c.sb - s) < pad));
}

/* What's along each trail, in the order SIDES[].features gives, shuffled along until it's
   clear of crossings and the half pipe:
     N  the corridor pinches to 7 m or so either side, trees right up to both edges
     I  it opens out to 27 m either side round an island of forest
     U  a dip and an uphill haul */
const PIPE_S = { side: SIDES.findIndex(sd => sd.key === 'blueW'), s0: 130, s1: 340 };
TRAILS_T.forEach((T, i) => {
  const F = TRAILS[i].features, gap = (T.len - 190)/F.length;
  let last = 60, isl = 1;
  [...F].forEach((f, k) => {
    const len = f === 'N' ? 62 : f === 'I' ? 84 : 60;
    const lo = Math.max(last + len/2 + 24, 80 + k*gap), hi = Math.min(T.len - 105, 120 + (k + 1.3)*gap);
    for(let s = lo; s <= hi; s += 6){
      if(crossingNear(i, s, len/2 + (f === 'I' ? 62 : f === 'U' && TRAILS[i].key === 'black' ? 26 : 44))) continue;
      if(i === PIPE_S.side && s + len/2 > PIPE_S.s0 - 45 && s - len/2 < PIPE_S.s1 + 35) continue;
      if(f === 'N') T.narrows.push({ s, len, half: TRAILS[i].key === 'green' ? 8.5 : TRAILS[i].wild ? 5.5 : 7 });
      else if(f === 'I'){ isl = -isl; T.islands.push({ s, len, hw: 9, line: 18, side: isl }); }
      else T.rolls.push([s, { black: 12.5, green: 5 }[TRAILS[i].key] || 6]);
      last = s + len/2;
      break;
    }
  });
  for(let k = 0; k < T.n; k++){
    const s = k*TSTEP;
    for(const q of T.narrows) if(Math.abs(s - q.s) < q.len/2 + 8) T.half[k] = q.half;
    for(const q of T.islands) if(Math.abs(s - q.s) < q.len/2 + 14) T.half[k] = 27;
  }
  T.half = boxBlur(boxBlur(T.half, 3), 3);
});

/* Grade the trails: the height of each one's centreline is the hill under it, smoothed,
   plus its `rolls` -- a dip that builds speed and a rise the pup has to haul up. */
TRAILS_T.forEach((T, i) => {
  const sd = SIDES[i];
  const h = new Float32Array(T.n), cr = new Float32Array(T.n);
  for(let k = 0; k < T.n; k++){
    const x = T.x[k], z = T.z[k], px = T.dz[k], pz = -T.dx[k];
    h[k] = (hillHeight(x, z)*2 + hillHeight(x + px*8, z + pz*8) + hillHeight(x - px*8, z - pz*8))/4;
    cr[k] = (hillHeight(x + px*14, z + pz*14) - hillHeight(x - px*14, z - pz*14))/28;
  }
  const soft = { green: 24, black: 4, back: 11 }[sd.key] || 15;               // the easier trails are graded smoother
  T.h = boxBlur(boxBlur(h, soft), soft); T.cross = boxBlur(cr, 6);
  for(const [at, amp] of T.rolls){
    const pts = [[at - 75, 0], [at - 14, -amp*0.48], [at + 17, amp*0.52], [at + 105, 0]];
    for(let k = 0; k < T.n; k++){
      const s = k*TSTEP;
      for(let q = 0; q < 3; q++) if(s >= pts[q][0] && s < pts[q + 1][0])
        T.h[k] += lerp(pts[q][1], pts[q + 1][1], smooth01((s - pts[q][0])/(pts[q + 1][0] - pts[q][0])));
    }
  }
});
/* Smoothing pulls two trails apart by a few metres where they cross. Bring them back to one
   height there, easing the correction out along the gentler trail (the black keeps its own). */
for(const c of CROSSINGS){
  const A = TRAILS_T[c.a], B = TRAILS_T[c.b];
  const ha = A.h[Math.round(c.sa/TSTEP)], hb = B.h[Math.round(c.sb/TSTEP)];
  const want = SIDES[c.a].key === 'black' ? ha : SIDES[c.b].key === 'black' ? hb : (ha + hb)/2;
  for(const [T, s0, d] of [[A, c.sa, want - ha], [B, c.sb, want - hb]])
    for(let k = 0; k < T.n; k++) T.h[k] += d*(1 - smooth01((Math.abs(k*TSTEP - s0) - 12)/110));
}
function trailHeight(i, s){
  const T = TRAILS_T[i], f = clamp(s/TSTEP, 0, T.n - 1.001), k = Math.floor(f);
  return lerp(T.h[k], T.h[k + 1], f - k);
}
/* downhill grade along the trail at s (+ = down) */
function trailGrade(i, s){ return i === END ? (endDepth(s + 4) - endDepth(s - 4))/8 : (trailHeight(i, s - 4) - trailHeight(i, s + 4))/8; }

/* Beyond the fence the snow falls away to a valley floor far below, so neither the grid's
   square corners nor the horizon skirt (scene.js) ever stand up as a wall. */
const EDGE_R = SKI.worldR + 28, VALLEY_R = 1500, VALLEY_Y = -HILL.drop - 170;
function rawHeight(x, z){
  if(z > 945){
    // the bottom of the village opens into the endless valley, whatever the map edge is doing
    const w = smooth01((z - 955)/40)*(1 - smooth01((Math.abs(x - endCentre(z - END_Z0)) - 150)/80));
    if(w >= 1) return endHeight(x, z);
    if(w > 0) return lerp(rawHeightMap(x, z), endHeight(x, z), w);
  }
  return rawHeightMap(x, z);
}
function rawHeightMap(x, z){
  const rr = Math.hypot(x, z);
  if(rr > EDGE_R){
    const k = EDGE_R/rr;
    return lerp(rawHeightIn(x*k, z*k), VALLEY_Y, clamp((rr - EDGE_R)/(VALLEY_R - EDGE_R), 0, 1));
  }
  return rawHeightIn(x, z);
}
const BANK = 30;                             // m over which a graded trail blends into the hill
function rawHeightIn(x, z){
  const r = Math.hypot(x, z);
  const hill = hillHeight(x, z);
  let sum = 0, acc = 0, free = 1;
  if(r > SKI.plateauR) for(let i = 0; i < TRAILS.length; i++){
    const c = runCoords(i, x, z), half = c.half - 1;
    if(c.dist > half + BANK || c.s < 0) continue;
    const w = (1 - smooth01((c.dist - half)/BANK))*smooth01(c.s/30);
    if(w <= 0) continue;
    const T = TRAILS_T[i], k = clamp(Math.round(c.s/TSTEP), 0, T.n - 1);
    const ht = trailHeight(i, c.s) + clamp(c.lat, -half, half)*T.cross[k]*0.22;
    acc += w*w*ht; sum += w*w; free *= 1 - w;
  }
  let h = sum > 0 ? (acc + free*hill)/(sum + free) : hill;
  h += 0.28*vnoise(x/21, z/21, 13);                         // surface texture, plateau too
  const over = Math.min(r, EDGE_R) - (SKI.worldR - 6);
  if(over > 0) h += over*over*0.012;                         // snow berm at the fence
  return h;
}

/* ------------------------------------------------------------------ the grid */
function makeGrid(){
  const cell = SKI.cell;
  const E = cell*Math.ceil((SKI.worldR + 40)/cell);
  const N = Math.round(2*E/cell) + 1;
  const H = new Float32Array(N*N);
  for(let j = 0; j < N; j++){
    const z = -E + j*cell;
    for(let i = 0; i < N; i++) H[j*N + i] = rawHeight(-E + i*cell, z);
  }
  return { cell, E, N, H };
}

/* Exactly the two triangles per cell scene.js draws: (00,01,10) and (01,11,10). */
const EV = new Map();                        // endless lattice heights, computed once each
function endVertex(i, j){
  const k = (i + 4096)*1048576 + j;
  let h = EV.get(k);
  if(h === undefined){ if(EV.size > 80000) EV.clear(); h = rawHeight(i*SKI.cell, j*SKI.cell); EV.set(k, h); }
  return h;
}
function terrainAt(G, x, z){
  if(z >= G.E){
    // past the bottom of the grid: the same lattice and the same two triangles, on demand
    const gx = x/G.cell, gz = z/G.cell, i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j;
    const h10 = endVertex(i + 1, j), h01 = endVertex(i, j + 1);
    if(u + v <= 1){ const h00 = endVertex(i, j); return h00 + (h10 - h00)*u + (h01 - h00)*v; }
    const h11 = endVertex(i + 1, j + 1);
    return h11 + (h01 - h11)*(1 - u) + (h10 - h11)*(1 - v);
  }
  const fx = clamp((x + G.E)/G.cell, 0, G.N - 1.0001);
  const fz = clamp((z + G.E)/G.cell, 0, G.N - 1.0001);
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const N = G.N, H = G.H, k = j*N + i;
  const h00 = H[k], h10 = H[k + 1], h01 = H[k + N], h11 = H[k + N + 1];
  if(u + v <= 1) return h00 + (h10 - h00)*u + (h01 - h00)*v;
  return h11 + (h01 - h11)*(1 - u) + (h10 - h11)*(1 - v);
}
/* Smooth gradient for gravity and for posing bodies: central differences over 2.5 m,
   which spans a few facets instead of jumping at every triangle edge. */
function gradAt(G, x, z, out){
  const e = 2.5;
  out[0] = (terrainAt(G, x + e, z) - terrainAt(G, x - e, z))/(2*e);
  out[1] = (terrainAt(G, x, z + e) - terrainAt(G, x, z - e))/(2*e);
  return out;
}

/* ------------------------------------------------------------------ spatial hash */
function makeHash(cellSize){ return { size: cellSize, cells: new Map() }; }
function hashKey(ix, iz){ return (ix + 2048)*1048576 + (iz + 2048); }      // z can run to the hundreds of km
function hashRemove(Hh, item, x, z, r){
  const s = Hh.size;
  for(let ix = Math.floor((x - r)/s); ix <= Math.floor((x + r)/s); ix++)
    for(let iz = Math.floor((z - r)/s); iz <= Math.floor((z + r)/s); iz++){
      const k = hashKey(ix, iz), c = Hh.cells.get(k);
      if(!c) continue;
      const q = c.indexOf(item);
      if(q >= 0) c.splice(q, 1);
      if(!c.length) Hh.cells.delete(k);
    }
}
function hashAdd(Hh, item, x, z, r){
  const s = Hh.size;
  for(let ix = Math.floor((x - r)/s); ix <= Math.floor((x + r)/s); ix++)
    for(let iz = Math.floor((z - r)/s); iz <= Math.floor((z + r)/s); iz++){
      const k = hashKey(ix, iz);
      let c = Hh.cells.get(k);
      if(!c){ c = []; Hh.cells.set(k, c); }
      c.push(item);
    }
}
function hashQuery(Hh, x, z, r, out){
  out.length = 0;
  const s = Hh.size;
  for(let ix = Math.floor((x - r)/s); ix <= Math.floor((x + r)/s); ix++)
    for(let iz = Math.floor((z - r)/s); iz <= Math.floor((z + r)/s); iz++){
      const c = Hh.cells.get(hashKey(ix, iz));
      if(c) for(const it of c) if(out.indexOf(it) < 0) out.push(it);
    }
  return out;
}

/* ------------------------------------------------------------------ ramps */
/* Kickers curve upward: nearly flat at the foot, steepest at the lip, so the launch is a
   proper throw without the ramp being any longer or taller than it looks. */
const RAMP_CURVE = 1.7;
function rampHeightOf(rp, x, z){
  const dx = x - rp.x, dz = z - rp.z;
  const a = dx*rp.dx + dz*rp.dz;                 // along the fall line, + is downhill
  const b = dx*rp.dz - dz*rp.dx;                 // across
  const hl = rp.len/2, hw = rp.wid/2;
  if(a < -hl || a > hl || b < -hw || b > hw) return 0;
  const side = smooth01((hw - Math.abs(b))/1.0);
  return rp.h*Math.pow((a + hl)/rp.len, RAMP_CURVE)*side;
}
/* The ramp's height under a point AND how fast the ramp surface rises under a body moving
   at (vx, vz) -- counting ONLY the ramp's real slope along its own fall line. Launch speed
   must come from this, never from a finite difference of groundAt(): a body crossing the
   ramp side-on climbs its 1 m side edge in a couple of frames, and differencing that edge
   read as a 20 m/s upward launch -- the pup and skier were being thrown 11-17 m into the
   air by a 1.5 m kicker. */
function rampLiftAt(M, x, z, vx, vz, out){
  out.h = 0; out.vy = 0;
  hashQuery(M.rampHash, x, z, 1, _rq);
  for(const rp of _rq){
    const dx = x - rp.x, dz = z - rp.z;
    const a = dx*rp.dx + dz*rp.dz, b = dx*rp.dz - dz*rp.dx;
    const hl = rp.len/2, hw = rp.wid/2;
    if(a < -hl || a > hl || b < -hw || b > hw) continue;
    const side = smooth01((hw - Math.abs(b))/1.0);
    const t = Math.max(0, (a + hl)/rp.len);
    out.h += rp.h*Math.pow(t, RAMP_CURVE)*side;
    out.vy += rp.h/rp.len*RAMP_CURVE*Math.pow(t, RAMP_CURVE - 1)*side*(vx*rp.dx + vz*rp.dz);
  }
  return out;
}

/* ------------------------------------------------------------------ ice */
/* how icy it is under (x, z): 0 on snow, 1 in the middle of a patch, ramping over its rim */
const _iq = [];
function iceAt(M, x, z){
  hashQuery(M.iceHash, x, z, 0.5, _iq);
  let v = 0;
  for(const p of _iq){
    const dx = x - p.x, dz = z - p.z;
    const a = (dx*p.dx + dz*p.dz)/p.rl, b = (dx*p.dz - dz*p.dx)/p.rw;
    const d = Math.sqrt(a*a + b*b);
    if(d < 1) v = Math.max(v, Math.min(1, (1 - d)*5));
  }
  return v;
}

/* ------------------------------------------------------------------ build everything */
function buildMountain(seed = 7){
  const G = makeGrid();
  const rnd = mulberry32(seed);
  const M = {
    G, seed,
    obstacles: [], obHash: makeHash(12),
    ramps: [], rampHash: makeHash(12),
    ice: [], iceHash: makeHash(16),
    gates: [], treats: [], mods: [], signs: [], poles: [], arches: [], boosts: [], golden: [],
    lifts: [], lodges: [], fence: [], crossings: CROSSINGS,
    openings: TRAILS.map(sd => ({ theta: sd.theta, half: 10/SKI.plateauR })),
  };
  const keep = makeHash(16);                     // keep-clear circles for obstacle placement
  const keepOut = (x, z, r) => hashAdd(keep, {x, z, r}, x, z, r);
  const q = [];
  const isKept = (x, z, pad) => {
    hashQuery(keep, x, z, pad + 16, q);
    for(const k of q) if(Math.hypot(k.x - x, k.z - z) < k.r + pad) return true;
    return false;
  };
  const at = (i, s, off) => { const c = centrePoint(i, s); c.x += c.px*off; c.z += c.pz*off; return c; };
  // is this spot on some OTHER trail's corridor?
  const onOther = (i, x, z, pad) => TRAILS.some((sd, j) => { if(j === i) return false; const c = runCoords(j, x, z); return c.dist < c.half + (pad || 0); });

  /* ---- summit: hut, practice loop, a few toys ---- */
  M.lodges.push({x: 0, z: 0, w: 7, d: 6, h: 4.2, yaw: 0.3, summit: true});
  M.obstacles.push({x: 0, z: 0, r: 4.6, kind: 'hut', h: 4});
  keepOut(0, 0, 12);
  for(let k = 0; k < 6; k++){
    const a = k/6*TAU + 0.26, R = 44;
    const cx = Math.sin(a)*R, cz = Math.cos(a)*R;
    const tx = Math.cos(a), tz = -Math.sin(a);                // tangent
    const rx = Math.sin(a), rz = Math.cos(a);                 // radial: gate spans it
    const w = 6.5;
    M.gates.push({ id: M.gates.length, side: -1, practice: true, s: 0, red: k%2 === 0,
      ax: cx - rx*w/2, az: cz - rz*w/2, bx: cx + rx*w/2, bz: cz + rz*w/2, cx, cz, tx, tz });
    keepOut(cx, cz, 6);
  }
  for(let k = 0; k < 14; k++){
    const a = k/14*TAU, R = 27 + 3*Math.sin(k*1.3);
    M.treats.push({id: M.treats.length, x: Math.sin(a)*R, z: Math.cos(a)*R, side: -1});
  }
  /* Who and what you can take down. Skiers wander about (summit.js; these are only where they
     start), the empty sled is parked in front of the pup, and beside each trail's start gate are
     its three presents, each on its own pallet, with a sign to say whose they are. */
  M.hitch = FOLK.jackets.map((jacket, k) => {
    const a = -0.62 + [-0.24, 0.3, 1.5, 2.7, 4.6][k], R = [38, 44, 48, 33, 40][k];
    return { kind: 'ski', jacket, x: Math.sin(a)*R, z: Math.cos(a)*R, yaw: a + 1.6 };
  });
  M.hitch.push({ kind: 'sled', jacket: null, x: Math.sin(-0.62)*33, z: Math.cos(-0.62)*33, yaw: -0.62 + Math.PI/2 });
  keepOut(M.hitch[M.hitch.length - 1].x, M.hitch[M.hitch.length - 1].z, 4);
  M.fire = { x: Math.sin(2.35)*20, z: Math.cos(2.35)*20 };
  M.obstacles.push({ x: M.fire.x, z: M.fire.z, r: 1.1, kind: 'fire', h: 0.9 });
  keepOut(M.fire.x, M.fire.z, 5);
  M.pallets = []; M.stacks = [];
  TRAILS.forEach((sd, i) => {
    const a0 = sd.theta - 0.24, R = 60;
    M.stacks.push({ side: i, x: Math.sin(a0)*(R + 2.6), z: Math.cos(a0)*(R + 2.6), theta: a0 });
    PRESENTS[sd.key].forEach((p, q) => {
      const a = a0 + (q - 1)*0.062, x = Math.sin(a)*R, z = Math.cos(a)*R;
      M.pallets.push({ side: i, id: p.id, present: p, x, z, theta: a });
      keepOut(x, z, 4.5);
      M.obstacles.push({ x, z, r: 0.8, kind: 'pallet', h: 0.9 });
    });
    M.obstacles.push({ x: Math.sin(a0)*(R + 2.6), z: Math.cos(a0)*(R + 2.6), r: 0.5, kind: 'sign', h: 3 });
  });
  // the railway, clear of trees from the station to where the valley's own planting takes over
  for(let z = TRAIN.start - 6; z < G.E + 40; z += 5) keepOut(trackX(z), z, 5);
  [['zoomies', 1.5], ['bungee', 2.5], ['wax', 4.2], ['helmet', 5.2]].forEach(([kind, a]) => {
    M.mods.push({id: M.mods.length, kind, x: Math.sin(a)*58, z: Math.cos(a)*58, side: -1});
    keepOut(Math.sin(a)*58, Math.cos(a)*58, 4);
  });
  // the big signpost by the top of the lift: every trail, and which way its gate is from here
  {
    const x = 9, z = 50.5, yaw = Math.atan2(LIFT.top.x - LIFT.bottom.x, LIFT.top.z - LIFT.bottom.z);
    M.signs.push({ x, z, yaw, w: 5, rows: TRAILS.map((sd, i) => ({ side: i, ang: angDiff(Math.atan2(Math.sin(sd.theta)*SKI.plateauR - x, Math.cos(sd.theta)*SKI.plateauR - z), yaw) })) });
    M.obstacles.push({ x, z, r: 1.9, kind: 'sign', h: 3 }); keepOut(x, z, 5);
  }
  // a practice kicker on the plateau, pointing along the loop
  {
    const rp = { x: Math.sin(2.05)*58, z: Math.cos(2.05)*58, dx: Math.cos(2.05), dz: -Math.sin(2.05), len: 9, wid: 5, h: 1.25, side: -1, s: 0 };
    M.ramps.push(rp); hashAdd(M.rampHash, rp, rp.x, rp.z, rp.len); keepOut(rp.x, rp.z, 8);
  }
  // plateau fence: posts drawn by scene.js, collision is the radial constraint in sim.js
  for(let a = 0; a < TAU; a += 2.2/SKI.plateauR){
    let open = false;
    for(const o of M.openings) if(Math.abs(angDiff(a, o.theta)) < o.half) open = true;
    M.fence.push({a, open});
  }

  /* ---- signs. `rows`: a plank per trail, with an arrow (ang: 0 straight on, + left) at the angle
     it really goes off at, seen by someone coming down to the sign. ---- */
  const sign = (i, s, off, more) => { const p = at(i, s, off); M.signs.push(Object.assign({ x: p.x, z: p.z, yaw: Math.atan2(p.dx, p.dz) }, more)); keepOut(p.x, p.z, 3.5); return p; };
  const aim = (p, i, s) => { const q = at(i, Math.min(s, trailLen(i) - 2), 0); return clamp(angDiff(Math.atan2(q.x - p.x, q.z - p.z), Math.atan2(p.dx, p.dz)), -1.6, 1.6); };
  /* trails cross: nothing to trip over there, and a sign up the hill on each one */
  for(const c of CROSSINGS){
    keepOut(c.x, c.z, 16);
    for(const [i, o, s] of [[c.a, c.b, c.sa], [c.b, c.a, c.sb]]){
      const p = at(i, s - 34, halfAt(i, s - 34) + 0.5), so = o === c.a ? c.sa : c.sb;
      sign(i, s - 34, halfAt(i, s - 34) + 0.5, { rows: [{ side: i, ang: aim(p, i, s + 42) }, { side: o, ang: aim(p, o, so + 42) }], w: 6.4, junction: true });
    }
  }

  /* ---- per trail: arches, gates, ramps, ice, boost pads, signs, markers, treats, mods ---- */
  TRAILS.forEach((sd, i) => {
    const L = trailLen(i), T = TRAILS_T[i];
    // the islands of forest first: everything else has to fit round them
    for(const q of T.islands){
      for(let a = -q.len/2; a <= q.len/2; a += 4.4) for(let b = -q.hw; b <= q.hw; b += 4.4){
        const s = q.s + a + (rnd() - 0.5)*2.6, lat = b + (rnd() - 0.5)*2.6;
        if(!inIsland(i, s, lat, 0) || rnd() < 0.12) continue;
        const p = at(i, s, lat), sz = 0.8 + rnd()*0.7;
        M.obstacles.push({x: p.x, z: p.z, r: 0.55 + 0.35*sz, kind: 'tree', h: 6.5*sz, sz, tint: rnd()});
      }
      for(let a = -q.len/2; a <= q.len/2; a += 8) for(const b of [-4, 4]){ const p = at(i, q.s + a, b*Math.sqrt(Math.max(0, 1 - a*a/(q.len*q.len/4)))); keepOut(p.x, p.z, 6); }
      sign(i, q.s - q.len/2 - 14, 0, { rows: [{ side: i, ang: 0.8, ang2: -0.8, sub: 'EITHER SIDE' }], w: 5.6 });
    }
    for(const q of T.narrows){
      sign(i, q.s - q.len/2 - 26, halfAt(i, q.s - q.len/2 - 26) - 1.5, { warn: 'narrow' });
    }
    const c0 = centrePoint(i, -1);
    M.arches.push({side: i, x: Math.sin(sd.theta)*(SKI.plateauR - 1), z: Math.cos(sd.theta)*(SKI.plateauR - 1), yaw: sd.theta, w: 20, finish: false});
    keepOut(c0.x, c0.z, 16);
    M.arches.push({side: i, x: sd.finishX, z: SKI.finishZ, yaw: 0, w: 27, finish: true});
    keepOut(sd.finishX, SKI.finishZ, 20);

    // the half pipe: keep everything out of it, and fill its floor with a treat slalom
    const hasPipe = i === PIPE.side;
    const inPipe = (s, pad) => hasPipe && s > PIPE.s0 - (pad || 25) && s < PIPE.s1 + (pad || 25);
    if(hasPipe){
      for(let s = PIPE.s0 - 15; s <= PIPE.s1 + 15; s += 6)
        for(const o of [-PIPE.half, -PIPE.half/2, 0, PIPE.half/2, PIPE.half]){ const p = at(i, s, o); keepOut(p.x, p.z, 9); }
      for(let s = PIPE.s0 + 20; s < PIPE.s1 - 20; s += 7){
        const p = at(i, s, Math.sin((s - PIPE.s0)/16)*(PIPE.floor + PIPE.R*0.75));   // up one wall, down, up the other
        M.treats.push({id: M.treats.length, x: p.x, z: p.z, side: i});
      }
    }

    // "pull!" signs ahead of every uphill, and a boost pad in the dip to help you up it
    const boost = (s, off, force) => {
      const p = at(i, s, off);
      if(!force && isKept(p.x, p.z, 1)) return;
      M.boosts.push({ id: M.boosts.length, x: p.x, z: p.z, dx: p.dx, dz: p.dz, len: 6, wid: 4.4, side: i });
      keepOut(p.x, p.z, 5); keepOut(p.x + p.dx*9, p.z + p.dz*9, 3);
    };
    for(const [rs] of T.rolls){
      sign(i, rs - 40, halfAt(i, rs - 40) - 1.5, { warn: 'uphill' });
      boost(rs - 22, 0, true);
    }
    // slalom gates down the centreline, alternating either side of it (none in the backcountry)
    let k = 0;
    const gateS = [];
    if(sd.gateGap) for(let s = 52; s < L - 50; s += sd.gateGap){
      if(inPipe(s) || crossingNear(i, s, 24)) continue;
      const c = centrePoint(i, s);
      // in a chute they stand in the middle; round an island they take one side of it
      const line = lineAt(i, s), tight = halfAt(i, s) < 11;
      const flip = line + (tight ? 0 : (k%2 ? 1 : -1)*(Math.abs(line) > 6 ? 1.5 : sd.key === 'black' ? 3.6 : 2.8));
      if(Math.abs(line) > 0.5 && Math.abs(line) < 15) continue;      // (not on the way in or out of a split)
      const gx = c.x + c.px*flip, gz = c.z + c.pz*flip, hw = sd.gateWidth/2;
      if(onOther(i, gx, gz, hw)) continue;
      M.gates.push({ id: M.gates.length, side: i, practice: false, s, n: k, red: k%2 === 0,
        ax: gx - c.px*hw, az: gz - c.pz*hw, bx: gx + c.px*hw, bz: gz + c.pz*hw,
        cx: gx, cz: gz, tx: c.dx, tz: c.dz });
      gateS.push(s);
      keepOut(gx, gz, hw + 5);
      keepOut(gx - c.dx*12, gz - c.dz*12, hw + 3);             // clear line into the gate
      k++;
    }

    // jumps: a step off the gate line, so they are a choice, not a toll
    const R = sd.ramps;
    const myRamps = [];
    for(let j = 0; j < R.n; j++){
      let s = 95 + (j + 0.5)*(L - 210)/R.n + (rnd() - 0.5)*24;
      if(inPipe(s, 40)) s = s < (PIPE.s0 + PIPE.s1)/2 ? Math.max(70, PIPE.s0 - 50) : PIPE.s1 + 45 + rnd()*20;
      // shift until it's clear of crossings, other trails' snow, gates and the last ramp
      let ok = false, p = null;
      const s0 = s;
      for(let t = 0; t < 60 && !ok; t++){
        s = s0 + ((t + 1) >> 1)*6*(t%2 ? 1 : -1);               // nearest free spot, either way
        if(s < 75) continue;
        p = at(i, s, (j%2 ? 1 : -1)*(halfAt(i, s) - 6.5));
        ok = halfAt(i, s) > 9.4 && halfAt(i, s + 26) > 9.4 && !T.islands.some(q => Math.abs(q.s - s - 12) < q.len/2 + 42) && !crossingNear(i, s + 12, 34) && !onOther(i, p.x, p.z, 4) && !inPipe(s, 30) && s < L - 90 &&
          !isKept(p.x, p.z, 3) && myRamps.every(r => Math.abs(r.s - s) > 40) && !T.rolls.some(r => s > r[0] - 40 && s < r[0] + 40);
        if(ok) break;
      }
      if(!ok) continue;
      const h = R.h*(0.9 + rnd()*0.2);
      const rp = {x: p.x, z: p.z, dx: p.dx, dz: p.dz, len: 7 + h*1.6, wid: R.wid || 4.8, h, side: i, s, log: !!R.log};
      M.ramps.push(rp); myRamps.push(rp);
      hashAdd(M.rampHash, rp, p.x, p.z, rp.len);
      keepOut(p.x, p.z, 7);
      keepOut(p.x - p.dx*12, p.z - p.dz*12, 5);
      for(const d of [13, 22, 31]) keepOut(p.x + p.dx*d, p.z + p.dz*d, 6);           // landing
    }

    // ...and wherever the trail goes flat enough to be a slog
    for(let s = 80; s < L - 70; s += 12){
      if(inPipe(s) || crossingNear(i, s, 26) || trailGrade(i, s + 15) > 0.085) continue;
      if(gateS.some(g => Math.abs(g - s) < 9) || inIsland(i, s, 0, 20)) continue;
      boost(s, (rnd() - 0.5)*5);
      s += 110;
    }

    // ice: slick blue sheets across part of the line, always with a way round
    for(let j = 0; j < sd.ice; j++){
      for(let t = 0; t < 12; t++){
        const s = 90 + (j + rnd())*(L - 190)/sd.ice;
        if(halfAt(i, s) < 10 || inIsland(i, s, 0, 24)) continue;
        const off = (rnd() - 0.5)*(halfAt(i, s)*1.1);
        const p = at(i, s, off), rl = 8 + rnd()*6, rw = 3.6 + rnd()*2.2;
        if(inPipe(s) || crossingNear(i, s, 30) || isKept(p.x, p.z, 2.5) || onOther(i, p.x, p.z, 4)) continue;
        const pt = {x: p.x, z: p.z, dx: p.dx, dz: p.dz, rl, rw, side: i};
        M.ice.push(pt);
        hashAdd(M.iceHash, pt, p.x, p.z, rl);
        for(const d of [-0.6, 0, 0.6, 1.4]) keepOut(p.x + p.dx*rl*d, p.z + p.dz*rl*d, rw + 1);
        break;
      }
    }

    // golden bones: three to a trail. One hangs over a jump (you have to fly to it), two are
    // off in the trees either side for anyone who goes looking.
    const gr = myRamps[Math.floor(myRamps.length*0.6)];
    if(gr) M.golden.push({ id: M.golden.length, side: i, x: gr.x + gr.dx*(gr.len/2 + 6), z: gr.z + gr.dz*(gr.len/2 + 6), up: gr.h + 1.2, air: true });
    for(const f of [0.3, 0.72]){
      for(let t = 0; t < 40; t++){
        const s = L*f + (rnd() - 0.5)*160, off = (rnd() < 0.5 ? -1 : 1)*(halfAt(i, s) + 13 + rnd()*12);
        const p = at(i, s, off);
        if(onOther(i, p.x, p.z, 8) || isKept(p.x, p.z, 4)) continue;
        M.golden.push({ id: M.golden.length, side: i, x: p.x, z: p.z, up: 0.9, air: false });
        for(let d = 0; d <= 1; d += 0.25){ const e = at(i, s, off*(0.5 + d*0.5)); keepOut(e.x, e.z, 4); }   // a gap in the trees gives it away
        break;
      }
    }

    // low snowy bushes just off the groomed corridor: cover for the locals to wait beside
    // (and something to hop over). Jumpable: under a metre.
    let side = rnd() < 0.5 ? -1 : 1;
    for(let s = 40; s < L - 60; s += 26 + rnd()*18){
      const p = at(i, s, side*(Math.max(8, halfAt(i, s) - 3) + rnd()*8));
      side = -side;
      if(isKept(p.x, p.z, 2) || onOther(i, p.x, p.z, 2)) continue;
      const sz = 0.8 + rnd()*0.5;
      M.obstacles.push({x: p.x, z: p.z, r: 0.55*sz, kind: 'bush', h: 0.85*sz, sz, spin: rnd()*TAU});
      keepOut(p.x, p.z, 2.5);
    }
    // the trail's marker poles, both edges of the corridor (sparser in the backcountry)
    for(let s = 26; s < L - 20; s += sd.wild ? 52 : 34){
      for(const e of [-1, 1]){
        const p = at(i, s, e*(halfAt(i, s) + 1.5));
        if(isKept(p.x, p.z, 1) || onOther(i, p.x, p.z, 1)) continue;
        M.poles.push({x: p.x, z: p.z, side: i, yaw: Math.atan2(p.dx, p.dz)});
      }
    }

    // the trail's own name again every so often, with an arrow round the coming bend
    for(let s = 150, e = 1; s < L - 140; s += 210, e = -e){
      const off = e*(halfAt(i, s) + 0.8), p = at(i, s, off);
      if(M.signs.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 34) || onOther(i, p.x, p.z, 2) || inPipe(s, 10)) continue;
      sign(i, s, off, { rows: [{ side: i, ang: aim(p, i, s + 60) }], w: 4.8, low: true });
    }

    // treat lines: a short arc of bones every ~70 m, off the gate line
    for(let s = 70; s < L - 60; s += 62 + rnd()*20){
      if(inPipe(s, 12)) continue;
      // (round an island: down the side the gates don't take)
      const ln = lineAt(i, s + 6);
      const off = Math.abs(ln) > 9 ? -ln : (rnd() < 0.5 ? -1 : 1)*(halfAt(i, s)*(0.2 + rnd()*0.35));
      for(let b = 0; b < 5; b++){
        const p = at(i, s + b*3.2, off + Math.sin(b/4*Math.PI)*2.5);
        M.treats.push({id: M.treats.length, x: p.x, z: p.z, side: i});
        keepOut(p.x, p.z, 2.2);
      }
    }
    // modifier boxes
    const nM = Math.round(L/210);
    for(let m = 0; m < nM; m++){
      const s = 90 + (m + rnd()*0.6)*(L - 170)/nM;
      const p = at(i, s, Math.abs(lineAt(i, s)) > 2 ? -lineAt(i, s) : (rnd() - 0.5)*halfAt(i, s)*1.4);
      const kind = MOD_KEYS[Math.floor(rnd()*MOD_KEYS.length)];
      M.mods.push({id: M.mods.length, kind, x: p.x, z: p.z, side: i});
      keepOut(p.x, p.z, 4);
    }
  });

  /* ---- the chairlift: one, from the village to the summit, straight up the front between
     the trails; a tower that would stand on a trail slides along the line until it doesn't ---- */
  {
    const a = LIFT.bottom, b = LIFT.top;
    const D = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x)/D, dz = (b.z - a.z)/D;
    const towers = [{ x: a.x, z: a.z }];
    const free = d => { const x = a.x + dx*d, z = a.z + dz*d; return Math.hypot(x, z) > SKI.plateauR + 4 && TRAILS.every((sd, j) => { const c = runCoords(j, x, z); return c.dist > c.half + 2; }) && !isKept(x, z, 1); };
    for(let d = 66; d < D - 30; d += 66){
      let e = d;
      for(let t = 0; t < 24 && !free(e); t++) e = d + (t%2 ? 1 : -1)*Math.ceil((t + 1)/2)*4;
      if(free(e)) towers.push({ x: a.x + dx*e, z: a.z + dz*e });
    }
    // one right at the lip of the summit, or the chairs would scrape over the edge
    const lip = D - (SKI.plateauR + 7 - Math.hypot(b.x, b.z));
    while(towers.length > 1 && Math.hypot(towers[towers.length - 1].x - a.x, towers[towers.length - 1].z - a.z) > lip - 24) towers.pop();
    towers.push({ x: a.x + dx*lip, z: a.z + dz*lip }, { x: b.x, z: b.z });
    towers.forEach((t, i) => { const st = i === 0 || i === towers.length - 1; M.obstacles.push({x: t.x, z: t.z, r: st ? 2.3 : 0.7, kind: 'tower', h: 9}); keepOut(t.x, t.z, st ? 9 : 4); });
    M.lifts.push({ towers, dx, dz, a, b });
    for(let d = 20; d < D - 20; d += 9) keepOut(a.x + dx*d, a.z + dz*d, 4);       // the lift's cut through the trees
  }
  /* ---- the base village behind the finish line, either side of the way on: an exit gate to
     the lift, and the gate to the endless valley ---- */
  [[-168, 12, 13, 0.9], [-134, 44, 11, 0.5], [-96, 66, 15, 0.2], [124, 72, 12, -0.4], [148, 44, 14, -0.5], [172, 8, 12, -0.9]].forEach(([x, dz, w, yaw], n) => {
    const z = SKI.finishZ + dz;
    M.lodges.push({x, z, w, d: 9, h: 5 + (n%3), yaw: Math.PI + yaw, summit: false, n});
    M.obstacles.push({x, z, r: 8, kind: 'lodge', h: 6});
    keepOut(x, z, 14);
  });

  /* ---- scatter: forest between the trails, thinned into glades by slow noise so there are
     always ways through; loose rocks, snowmen (and, on the black and out the back, trees)
     on the trails themselves; and a wall of firs at the fence. Placement is a jittered
     grid so density reads evenly at every scale. */
  const STEP = 10;
  for(let gx = -SKI.worldR; gx <= SKI.worldR; gx += STEP){
    for(let gz = -SKI.worldR; gz <= SKI.worldR; gz += STEP){
      const x = gx + (rnd() - 0.5)*STEP*0.9, z = gz + (rnd() - 0.5)*STEP*0.9;
      const r = Math.hypot(x, z);
      const roll = rnd(), roll2 = rnd();
      if(r < SKI.plateauR + 10 || r > SKI.worldR + 30) continue;
      if(z > 895 && Math.abs(x - endCentre(z - END_Z0)) < 62 + (z < 975 ? 70 : 0)) continue;       // the village, and the way on
      const t = nearestTrail(x, z), sd = SIDES[t.i];
      const out = t.dist - t.half, pinch = t.half < sd.half - 3;                             // m beyond the edge of the snow
      let pTree = 0, pRun = 0;
      if(out < 0){
        // trees thicken toward the edges, never on the racing line
        pRun = t.dist < (sd.obst >= 1 ? 4 : 6.5) || t.s < 90 ? 0 : t.dist < 7 ? 0.01*sd.obst : 0.035*sd.obst;
        if(sd.obst >= 1 && out > -5 && t.dist > 9 && Math.abs(t.lat - lineAt(t.i, t.s)) > 9) pTree = 0.03;
        if(pinch || Math.abs(t.lat - lineAt(t.i, t.s)) < 7) pRun = 0;
      }else{
        const glade = smooth01((vnoise(x/70, z/70, 31) + 0.55)/0.7);
        pTree = smooth01((out + 2)/14)*(sd.wild ? 0.62 : 0.5)*(0.12 + 0.88*glade);
        // a chute is a chute because of the forest standing right up against it
        if(pinch && out < 26) pTree = 0.8*smooth01((out + 3)/4);
        pRun = 0.02;
        if(TRAILS.some((o, j) => { if(j === t.i) return false; const c = runCoords(j, x, z); return c.dist < c.half; })) continue;
      }
      if(r > SKI.runEnd - 10){ pTree *= 0.12; pRun = 0; }
      if(t.dist > 150) pTree *= 0.6;                                               // country nobody skis: just enough to look wooded                          // valley flats stay open
      if(z > 790 && Math.abs(x) < 150){ pTree = 0; pRun = 0; }                     // and so does the finish
      if(r > SKI.worldR - 28) pTree = 0.85;
      let kind = null;
      if(roll < pTree) kind = 'tree';
      else if(roll < pTree + pRun) kind = roll2 < 0.62 || sd.obst >= 1 ? 'rock' : (roll2 < 0.8 ? 'tree' : 'snowman');
      if(!kind || (kind === 'tree' && out < 0 && sd.obst < 1)) continue;
      if(isKept(x, z, kind === 'tree' ? 2 : 1.5)) continue;
      let ob;
      if(kind === 'tree'){
        const sz = 0.75 + rnd()*0.7;
        ob = {x, z, r: 0.55 + 0.35*sz, kind, h: 6.5*sz, sz, tint: rnd()};
      }else if(kind === 'rock'){
        const sz = 0.6 + rnd()*(0.5 + 0.6*sd.obst);
        ob = {x, z, r: 0.75*sz + 0.25, kind, h: 0.8*sz, sz, spin: rnd()*TAU};
      }else{
        ob = {x, z, r: 0.6, kind, h: 1.6, sz: 1, spin: rnd()*TAU};
      }
      M.obstacles.push(ob);
    }
  }
  /* the clump of trees with the control box in it: open at the back, away from the line */
  {
    const [r0, r1] = SECRET.ring;
    M.obstacles.push({ x: SECRET.x, z: SECRET.z, r: 0.5, kind: 'box', h: 1.4 });
    M.obstacles.push({ x: TRAIN.tank.x, z: TRAIN.tank.z, r: 1.9, kind: 'tank', h: 8 });
    for(let i = 0; i < SECRET.trees; i++){
      const u = (i + 0.5)/SECRET.trees, a = Math.PI/2 + 0.55 + u*(TAU - 1.1), r = lerp(r0, r1, (i*0.618)%1), sz = 0.8 + ((i*0.382)%1)*0.5;
      M.obstacles.push({ x: SECRET.x + Math.sin(a)*r, z: SECRET.z + Math.cos(a)*r, r: 0.55 + 0.35*sz, kind: 'tree', h: 6.5*sz, sz, tint: (i*0.27)%1 });
    }
  }
  for(const ob of M.obstacles) hashAdd(M.obHash, ob, ob.x, ob.z, ob.r);
  return M;
}

/* ------------------------------------------------------------------ the half pipe
   Squirrel Bowl's half pipe follows the run's (wandering) centreline. It is built UP from
   the snow -- a flat floor at snow level between two curved walls, each topped by a deck
   and a sloping back -- never dug in, so the terrain mesh can't poke through it. Like the
   ramps it is an analytic height added to the terrain (pipeHeight), so physics and the
   1 m mesh scene.js builds from the same function agree exactly, and walls that steep
   are something the 6 m terrain grid could never hold. Gravity sees it too (groundGrad),
   which is what makes a half pipe a half pipe: ride up a wall and it rolls you back. */
const PIPE = { side: PIPE_S.side, s0: PIPE_S.s0, s1: PIPE_S.s1,
               floor: 4, R: 3.4, H: 3.0, deck: 1.6, back: 4.5, fade: 22 };
PIPE.half = PIPE.floor + PIPE.R + PIPE.deck + PIPE.back;
function pipeProfile(a){
  const P = PIPE;
  if(a < P.floor) return 0;
  a -= P.floor;
  if(a < P.R){ const t = a/P.R; return P.H*t*t*t*t; }    // curved wall, near-vertical (74 deg) at the lip
  a -= P.R;
  if(a < P.deck) return P.H;                              // the deck at the top
  a -= P.deck;
  if(a < P.back) return P.H*(1 - smooth01(a/P.back));     // back down to the snow
  return 0;
}
// a box round the pipe, so everywhere else on the mountain costs two comparisons
const PBOX = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
for(let s = PIPE.s0; s <= PIPE.s1; s += 6){
  const c = centrePoint(PIPE.side, s);
  PBOX.x0 = Math.min(PBOX.x0, c.x - PIPE.half - 2); PBOX.x1 = Math.max(PBOX.x1, c.x + PIPE.half + 2);
  PBOX.z0 = Math.min(PBOX.z0, c.z - PIPE.half - 2); PBOX.z1 = Math.max(PBOX.z1, c.z + PIPE.half + 2);
}
function pipeHeight(x, z){
  if(x < PBOX.x0 || x > PBOX.x1 || z < PBOX.z0 || z > PBOX.z1) return 0;
  const { s, lat } = runCoords(PIPE.side, x, z);
  if(s < PIPE.s0 - 2 || s > PIPE.s1 + 2 || Math.abs(lat) >= PIPE.half) return 0;
  const fade = smooth01((s - PIPE.s0)/PIPE.fade)*smooth01((PIPE.s1 - s)/PIPE.fade);
  return pipeProfile(Math.abs(lat))*fade;
}
/* terrain + half pipe (no ramps): what bodies ride and feel the slope of */
function surfaceAt(M, x, z){ return terrainAt(M.G, x, z) + pipeHeight(x, z); }
function groundGrad(M, x, z, out){
  gradAt(M.G, x, z, out);
  const e = 0.35;
  const p0 = pipeHeight(x, z);
  if(p0 || pipeHeight(x + 1, z) || pipeHeight(x, z + 1) || pipeHeight(x - 1, z) || pipeHeight(x, z - 1)){
    out[0] += (pipeHeight(x + e, z) - pipeHeight(x - e, z))/(2*e);
    out[1] += (pipeHeight(x, z + e) - pipeHeight(x, z - e))/(2*e);
  }
  return out;
}

/* terrain plus the half pipe plus any jump ramp under the point */
const _rq = [];
function groundAt(M, x, z){
  let h = terrainAt(M.G, x, z) + pipeHeight(x, z);
  hashQuery(M.rampHash, x, z, 1, _rq);
  for(const rp of _rq) h += rampHeightOf(rp, x, z);
  return h;
}
function obstaclesNear(M, x, z, r, out){ return hashQuery(M.obHash, x, z, r + 2, out); }

export { trackAt, trackX, endMean, buildMountain, terrainAt, groundAt, gradAt, rawHeight, dominantSide, nearestTrail, zoneAt, trailLen, trailGrade, trailHeight,
         centrePoint, linePoint, lineAt, halfAt, inIsland, runCoords, bearing, angDiff, smooth01, vnoise, obstaclesNear, CROSSINGS, iceAt,
         TRAILS_T, END_Z0, endCentre, endHalf, endLine, inEndless, hashAdd, hashRemove, hashQuery,
         rampHeightOf, rampLiftAt, pipeHeight, surfaceAt, groundGrad, PIPE, VALLEY_R, VALLEY_Y };
