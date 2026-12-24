/* What stands in the endless valley: trees, rocks, log jumps, ice, boost pads, treats and
   power-ups, planned 96 m at a time just ahead of the team and forgotten once it's well
   behind them. PURE (no THREE, no DOM); ski-endless.js draws the same chunks.

   The ground itself is a formula (terrain.js endHeight), so a chunk is only its contents.
   Everything goes into the same spatial hashes the mountain uses, so the physics doesn't
   know or care that it's somewhere new. Nothing solid is put within a few metres of the
   valley's own weaving line (endLine), so however thick the trees get there's a way down. */
import { mulberry32 } from '../core/math.js';
import { END, MOD_KEYS, TRAIN } from './tuning.js';
import { centrePoint, linePoint, runCoords, endHalf, endLine, trailGrade, smooth01, vnoise, hashAdd, hashRemove, END_Z0, trackX } from './terrain.js';

const ECH = 96;                                // chunk length; a whole number of terrain cells
const ENDLESS = { ahead: 520, behind: 150, clear: 5.2 };

function makeEndless(M){
  M.end = { chunks: new Map(), treats: [], mods: [], boosts: [], seed: 1, version: 0 };
  return M.end;
}
function chunkIndex(M, z){ return Math.floor((z - M.G.E)/ECH); }

function buildChunk(M, n){
  const E = M.end, rnd = mulberry32(E.seed*7919 + n*104729 + 17);
  const z0 = M.G.E + n*ECH;
  const C = { n, z0, z1: z0 + ECH, obstacles: [], ramps: [], ice: [], boosts: [], treats: [], mods: [], cabin: null };
  const s0 = z0 - END_Z0, hard = Math.min(1, s0/3500);        // thicker and icier the further you get
  const kept = [];
  const keep = (x, z, r) => kept.push([x, z, r]);
  const free = (x, z, pad) => kept.every(k => Math.hypot(k[0] - x, k[1] - z) > k[2] + pad);
  const id = (t, k) => 'e' + E.seed + t + n + '_' + k;

  // a log jump on the line, most of the time
  if(rnd() < 0.72){
    const s = s0 + 20 + rnd()*(ECH - 60), a = linePoint(END, s), b = linePoint(END, s + 6);
    const L = Math.hypot(b.x - a.x, b.z - a.z), h = 1.7 + rnd()*0.9;
    const rp = { x: a.x, z: a.z, dx: (b.x - a.x)/L, dz: (b.z - a.z)/L, len: 7 + h*1.6, wid: 5, h, side: END, s, log: true };
    C.ramps.push(rp);
    for(const d of [-13, -6, 0, 8, 16, 24, 33, 42]) keep(rp.x + rp.dx*d, rp.z + rp.dz*d, 5.5);
  }
  // boost pads: at the foot of anything uphill, and now and then for the fun of it
  let up = false;
  for(let s = s0; s < s0 + ECH; s += 6){
    const g = trailGrade(END, s + 14);
    if((g < 0.03 && !up) || (rnd() < 0.012)){
      const p = linePoint(END, s);
      if(free(p.x, p.z, 3)){ C.boosts.push({ id: id('b', C.boosts.length), x: p.x, z: p.z, dx: p.dx, dz: p.dz, len: 6, wid: 4.4, side: END }); keep(p.x, p.z, 4); }
      up = true;
    }
    if(g > 0.1) up = false;
  }
  for(let k = 0; k < 1 + (rnd() < 0.3 + hard*0.5 ? 1 : 0); k++){
    const s = s0 + rnd()*ECH, c = centrePoint(END, s), o = (rnd() - 0.5)*endHalf(s)*1.4;
    const x = c.x + c.px*o, z = c.z + c.pz*o, rl = 8 + rnd()*7, rw = 3.4 + rnd()*2.4;
    if(!free(x, z, rw)) continue;
    C.ice.push({ x, z, dx: c.dx, dz: c.dz, rl, rw, side: END });
    keep(x, z, 3);
  }
  // treats down the line, so the line is something you can see
  for(let s = s0 + 6; s < s0 + ECH; s += rnd() < 0.3 ? 26 : 7){
    const p = linePoint(END, s);
    C.treats.push({ id: id('t', C.treats.length), x: p.x, z: p.z, side: END });
  }
  if(rnd() < 0.42){
    const s = s0 + rnd()*ECH, p = linePoint(END, s, (rnd() - 0.5)*6);
    C.mods.push({ id: id('m', 0), kind: MOD_KEYS[Math.floor(rnd()*MOD_KEYS.length)], x: p.x, z: p.z, side: END });
  }
  /* The train line: clear of trees for as far as a Bigfoot needs to be seen coming, with a log
     cabin beside it now and then, and open ground round the orphanage where it ends. */
  const rt = mulberry32(E.seed*31 + n*7717 + 5);
  for(let z = z0; z <= z0 + ECH; z += 5) if(z < TRAIN.end + 8) for(const o of [-7, 0, 7]) keep(trackX(z) + o, z, 4);
  if(n > 0 && rt() < 0.3 && z0 + ECH < TRAIN.home - 120){
    const z = z0 + 20 + rt()*(ECH - 40);
    C.cabin = { x: trackX(z) + 18, z, yaw: -Math.PI/2 + (rt() - 0.5)*0.5 };
    keep(C.cabin.x, z, 7); keep(C.cabin.x - 7, z, 5);
  }
  if(Math.abs(z0 + ECH/2 - TRAIN.home) < 160) for(const [a, b, r] of [[22, 0, 26], [14, -30, 16], [14, 30, 16], [-4, 0, 12]]) keep(trackX(TRAIN.home) + a, TRAIN.home + b, r);
  // the forest: thick on the valley's sides, and in patches out in the middle of it
  const half = endHalf(s0 + ECH/2);
  for(let z = z0; z < z0 + ECH; z += 6.5) for(let o = -half - 74; o <= half + 74; o += 6.5){
    const s1 = z + rnd()*5.5 - END_Z0, c = centrePoint(END, s1), lat0 = o + (rnd() - 0.5)*5.5;
    const x = c.x + c.px*lat0, zz = c.z + c.pz*lat0;
    const roll = rnd(), size = rnd(), tint = rnd();
    if(zz < z0 || zz >= z0 + ECH) continue;
    const rc = runCoords(END, x, zz), out = rc.dist - rc.half;
    let p = 0, rock = 0;
    if(out > 0) p = 0.3 + 0.35*smooth01(out/12);
    else if(Math.abs(rc.lat - endLine(rc.s)) > ENDLESS.clear + 1.5){
      const patch = smooth01((vnoise(x/27, zz/27, 51) - 0.05 + hard*0.15)/0.35);
      p = patch*(0.4 + 0.2*hard); rock = 0.02 + 0.02*hard;
    }
    if(roll > p + rock || !free(x, zz, 1.5)) continue;
    C.obstacles.push(roll < p ? { x, z: zz, r: 0.55 + 0.35*(0.75 + size*0.7), kind: 'tree', h: 6.5*(0.75 + size*0.7), sz: 0.75 + size*0.7, tint }
                              : { x, z: zz, r: 0.75*(0.6 + size) + 0.25, kind: 'rock', h: 0.8*(0.6 + size), sz: 0.6 + size, spin: tint*6.28 });
  }
  for(const o of C.obstacles) hashAdd(M.obHash, o, o.x, o.z, o.r);
  for(const r of C.ramps) hashAdd(M.rampHash, r, r.x, r.z, r.len);
  for(const p of C.ice) hashAdd(M.iceHash, p, p.x, p.z, p.rl);
  return C;
}
function dropChunk(M, C){
  for(const o of C.obstacles) hashRemove(M.obHash, o, o.x, o.z, o.r);
  for(const r of C.ramps) hashRemove(M.rampHash, r, r.x, r.z, r.len);
  for(const p of C.ice) hashRemove(M.iceHash, p, p.x, p.z, p.rl);
  M.end.chunks.delete(C.n);
}
function gather(E){
  E.treats = []; E.mods = []; E.boosts = [];
  for(const C of E.chunks.values()){ E.treats.push(...C.treats); E.mods.push(...C.mods); E.boosts.push(...C.boosts); }
  E.version++;
}

/* Keep the valley built from a little behind the team to well ahead. Called every step; does
   nothing unless a chunk boundary has been crossed (and then builds at most a couple). */
function growEndless(M, z, behind){
  const E = M.end;
  if(!E || z < M.G.E - ENDLESS.ahead) return;
  const lo = Math.max(0, chunkIndex(M, z - (behind || ENDLESS.behind))), hi = chunkIndex(M, z + ENDLESS.ahead);
  let changed = false;
  for(const C of [...E.chunks.values()]) if(C.n < lo){ dropChunk(M, C); changed = true; }
  for(let n = lo, made = 0; n <= hi && made < 2; n++) if(!E.chunks.has(n)){ E.chunks.set(n, buildChunk(M, n)); made++; changed = true; }
  if(changed) gather(E);
}
/* back up the lift: clear it all, and next time it's a different valley */
function resetEndless(M){
  const E = M.end;
  if(!E) return;
  for(const C of [...E.chunks.values()]) dropChunk(M, C);
  E.seed++;
  gather(E);
}

export { makeEndless, growEndless, resetEndless, ENDLESS, ECH };
