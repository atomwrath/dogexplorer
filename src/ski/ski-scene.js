/* Everything drawn on the mountain that is not a pup, a skier or a leash.

   Built once from the plan terrain.js made, then animated cheaply per frame: treats bob,
   mod boxes spin, chairs ride the lifts, gate flags change colour when cleared. Thousands
   of trees and rocks go through CHUNKED instancing -- one InstancedMesh per part per
   160 m square -- so the far side of the mountain costs nothing and a chunk behind the
   camera is simply switched off. (Instanced meshes are not frustum-culled per instance
   in r128, which is why chunk visibility is done here by hand.) */
import { clamp, lerp, mulberry32 } from '../core/math.js';
import { scene, camera, sun, sunTarget, hemi } from '../core/render.js';
import { toon, toonTex, M } from '../core/materials.js';
import { QUALITY } from '../core/quality.js';
import { SKI, SIDES, TRAILS, VILLAGE, HILL, MODS, TRAIN } from './tuning.js';
import { terrainAt, groundAt, runCoords, rampHeightOf, rawHeight, VALLEY_Y, pipeHeight, centrePoint, PIPE, inIsland, END_Z0 } from './terrain.js';
import { dropOff } from './train.js';

const SKY_TOP = new THREE.Color('#4f9be0'), FOG_COL = new THREE.Color('#d6e6f4');
const SKY_LOW = FOG_COL;
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _e = new THREE.Euler(), _c = new THREE.Color();
const SCN = {
  root: null, chunks: [], gates: [], treatMesh: null, mods: [], lifts: [], chairMesh: null,
  spray: null, sprites: [], blobs: [], flyers: [], flags: [], time: 0,
};

/* ------------------------------------------------------------------ small helpers */
function privateToon(color, extra){
  return new THREE.MeshToonMaterial(Object.assign({ color: new THREE.Color(color), gradientMap: toonTex }, extra || {}));
}
function mergeGeos(list){
  const pos = [], nor = [];
  for(const {geo, m} of list){
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if(m) g.applyMatrix4(m);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
function mt(x, y, z, rx, ry, rz, sx, sy, sz){
  _e.set(rx || 0, ry || 0, rz || 0);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.clone(), new THREE.Vector3(sx || 1, sy || sx || 1, sz || sx || 1));
}
const TEX_CACHE = new Map();
function textTexture(lines, opt){
  const o = Object.assign({ w: 512, h: 128, bg: '#ffffff', fg: '#1a2030', font: 'bold 64px system-ui, sans-serif', border: null }, opt || {});
  const key = JSON.stringify([lines, o]);
  if(TEX_CACHE.has(key)) return TEX_CACHE.get(key);
  const cv = document.createElement('canvas');
  cv.width = o.w; cv.height = o.h;
  const x = cv.getContext('2d');
  if(o.bg){ x.fillStyle = o.bg; x.fillRect(0, 0, o.w, o.h); }
  if(o.disc){
    x.fillStyle = 'rgba(255,255,255,0.92)';
    x.beginPath(); x.arc(o.w/2, o.h/2, o.w/2 - 9, 0, Math.PI*2); x.fill();
    x.strokeStyle = o.disc; x.lineWidth = 12; x.stroke();
  }
  if(o.border){ x.strokeStyle = o.border; x.lineWidth = 14; x.strokeRect(7, 7, o.w - 14, o.h - 14); }
  x.fillStyle = o.fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  const L = Array.isArray(lines) ? lines : [lines];
  L.forEach((ln, i) => {
    x.font = i === 0 ? o.font : o.font.replace(/\d+px/, m => Math.round(parseInt(m)*0.55) + 'px');
    x.fillText(ln, o.w/2, o.h*(L.length === 1 ? 0.53 : (i === 0 ? 0.38 : 0.76)), o.w*0.92);
  });
  const t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 4;
  TEX_CACHE.set(key, t);
  return t;
}

/* ------------------------------------------------------------------ sky, fog, lights */
function buildSky(){
  scene.background = FOG_COL.clone();
  scene.fog = new THREE.Fog(FOG_COL, QUALITY.tier === 'low' ? 110 : 160, QUALITY.tier === 'low' ? 520 : 760);
  const sky = new THREE.SphereGeometry(1100, 32, 16);
  const col = [];
  const p = sky.attributes.position;
  for(let i = 0; i < p.count; i++){
    const t = clamp(p.getY(i)/1100 - 0.02, 0, 1);
    _c.copy(SKY_LOW).lerp(SKY_TOP, Math.pow(t, 0.55));
    col.push(_c.r, _c.g, _c.b);
  }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const dome = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false }));
  dome.renderOrder = -2;
  SCN.root.add(dome);
  SCN.dome = dome;
  // a ring of far peaks, silhouettes in the haze
  const rnd = mulberry32(99);
  const peaks = [];
  for(let i = 0; i < 46; i++){
    const a = i/46*Math.PI*2 + rnd()*0.08, R = 1900 + rnd()*300;
    const h = 260 + rnd()*420, w = 260 + rnd()*260;
    peaks.push({ geo: new THREE.ConeGeometry(w, h, 5, 1), m: mt(Math.sin(a)*R, -HILL.drop - 40 + h/2, Math.cos(a)*R, 0, rnd()*3, 0) });
  }
  const far = new THREE.Mesh(mergeGeos(peaks), new THREE.MeshBasicMaterial({ color: '#b9cfe2', fog: false }));
  far.renderOrder = -1;
  SCN.root.add(far);
  SCN.far = far;
  const caps = [];
  hemi.color = new THREE.Color('#e8f4ff');
  hemi.groundColor = new THREE.Color('#9fb3c8');
  hemi.intensity = 0.5;
  sun.intensity = 0.85;
}

/* ------------------------------------------------------------------ terrain */
function snowColour(Mtn, x, z, h, out){
  const r = Math.hypot(x, z);
  let c = [0.95, 0.97, 1.0];
  if(r > SKI.plateauR + 2){
    // groomed wherever any trail is; its colour along the edges, except where another trail
    // comes through (so crossings read as open snow, not as a painted X)
    let groomed = z > 850 && Math.abs(x) < 150 ? 1 : 0, edge = null, ea = 0;
    for(let i = 0; i < TRAILS.length; i++){
      const rc = runCoords(i, x, z), out = rc.dist - rc.half;
      if(out > 9) continue;
      groomed = Math.max(groomed, (1 - clamp((out + 1)/6, 0, 1))*(SIDES[i].wild ? 0.4 : 1)*(inIsland(i, rc.s, rc.lat, 0) ? 0.25 : 1));
      if(out > 0.5 && out < 8 && !SIDES[i].wild){ edge = SIDES[i]; ea = (edge.key === 'black' ? 0.42 : 0.55)*(1 - Math.abs(out - 4)/5); }
    }
    c = [lerp(0.66, 1.0, groomed), lerp(0.755, 1.0, groomed), lerp(0.9, 1.0, groomed)];
    if(edge && groomed < 0.75 && r < SKI.runEnd){
      const tint = _c.set(edge.color);
      c = [lerp(c[0], tint.r*0.75 + 0.25, ea), lerp(c[1], tint.g*0.75 + 0.25, ea), lerp(c[2], tint.b*0.75 + 0.25, ea)];
    }
  }
  const e = 3;
  const gx = (terrainAt(Mtn.G, x + e, z) - terrainAt(Mtn.G, x - e, z))/(2*e);
  const gz = (terrainAt(Mtn.G, x, z + e) - terrainAt(Mtn.G, x, z - e))/(2*e);
  const steep = clamp((Math.hypot(gx, gz) - 0.25)/0.4, 0, 1);
  c[0] -= 0.14*steep; c[1] -= 0.08*steep;
  const grain = ((Math.sin(x*1.7 + z*0.3)*Math.sin(z*1.3 - x*0.2)) + 1)*0.012
    + (Math.sin(x*0.045 + Math.sin(z*0.03)*2)*Math.sin(z*0.05 - x*0.01) + 1)*0.025;
  out[0] = c[0] - grain; out[1] = c[1] - grain; out[2] = c[2] - grain*0.5;
  return out;
}

/* A little wind-ripple and sparkle on the snow. Mostly it's for SPEED: plain white sliding
   past looks like standing still. Tiles seamlessly; the mipmaps fade it out with distance. */
const SNOW_TILE = 9;
function snowTexture(){
  const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const x = cv.getContext('2d'), rnd = mulberry32(77);
  x.fillStyle = '#f3f6fb'; x.fillRect(0, 0, N, N);
  const wrap = (px, py, r, fn) => { for(const ox of [-N, 0, N]) for(const oy of [-N, 0, N]) if(px + ox > -r && px + ox < N + r && py + oy > -r && py + oy < N + r) fn(px + ox, py + oy); };
  for(let i = 0; i < 90; i++){
    const px = rnd()*N, py = rnd()*N, w = 14 + rnd()*40, h = 2 + rnd()*4, light = rnd() < 0.45;
    wrap(px, py, 60, (a, b) => { x.fillStyle = light ? 'rgba(255,255,255,0.5)' : 'rgba(190,208,232,0.2)'; x.beginPath(); x.ellipse(a, b, w, h, 0.35, 0, Math.PI*2); x.fill(); });
  }
  for(let i = 0; i < 260; i++){ x.fillStyle = rnd() < 0.5 ? '#ffffff' : 'rgba(160,184,216,0.45)'; const q = 1 + rnd()*1.6; x.fillRect(rnd()*N, rnd()*N, q, q); }
  const t = new THREE.CanvasTexture(cv);
  t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function buildTerrain(Mtn){
  const G = Mtn.G, N = G.N;
  const pos = new Float32Array(N*N*3), col = new Float32Array(N*N*3);
  const tmp = [0, 0, 0], uv = new Float32Array(N*N*2);
  for(let j = 0; j < N; j++) for(let i = 0; i < N; i++){
    const k = j*N + i, x = -G.E + i*G.cell, z = -G.E + j*G.cell;
    uv[k*2] = x/SNOW_TILE; uv[k*2 + 1] = z/SNOW_TILE;
    pos[k*3] = x; pos[k*3 + 1] = G.H[k]; pos[k*3 + 2] = z;
    snowColour(Mtn, x, z, G.H[k], tmp);
    col[k*3] = tmp[0]; col[k*3 + 1] = tmp[1]; col[k*3 + 2] = tmp[2];
  }
  // the SAME diagonal terrain.js interpolates on: (00,01,10) and (01,11,10)
  const idx = new Uint32Array((N - 1)*(N - 1)*6);
  let n = 0;
  for(let j = 0; j < N - 1; j++) for(let i = 0; i < N - 1; i++){
    const a = j*N + i, b = a + 1, c = a + N, d = c + 1;
    idx[n++] = a; idx[n++] = c; idx[n++] = b;
    idx[n++] = c; idx[n++] = d; idx[n++] = b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  /* Snow is the one surface where a 4-step toon ramp loses the plot: white-on-white with
     only four shades leaves every slope the same flat white and the player can't read the
     fall line. A private, longer ramp with a darker floor gives the hill its shape. */
  const shades = new Uint8Array([78, 104, 130, 156, 182, 206, 228, 245, 255]);
  const ramp = new THREE.DataTexture(shades, shades.length, 1, THREE.LuminanceFormat);
  ramp.minFilter = THREE.NearestFilter; ramp.magFilter = THREE.NearestFilter; ramp.needsUpdate = true;
  const mat = new THREE.MeshToonMaterial({ color: new THREE.Color('#b8c8de'), vertexColors: true, gradientMap: ramp, map: snowTexture() });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  SCN.root.add(mesh);
  SCN.terrain = mesh;
  // a skirt of valley snow out to the horizon; the slice of it over the endless valley is its
  // own mesh, switched off once you're near enough to see what's really down there, so the mountain never ends in a visible rim
  const NA = 160, sp = [], si = [], sf = [];
  for(let a = 0; a <= NA; a++){
    const t = a/NA*Math.PI*2, sx = Math.sin(t), cz = Math.cos(t);
    // start just inside the grid's square edge, on the same falling profile the grid uses
    const r0 = Mtn.G.E/Math.max(Math.abs(sx), Math.abs(cz)) - 4;
    sp.push(sx*r0, rawHeight(sx*r0, cz*r0) - 0.4, cz*r0);
    sp.push(sx*(r0 + 500), VALLEY_Y - 40, cz*(r0 + 500));
    sp.push(sx*3400, VALLEY_Y - 300, cz*3400);
  }
  for(let a = 0; a < NA; a++){
    const b = a*3, c = b + 3;
    (a < 6 || a >= NA - 6 ? sf : si).push(b, c, b + 1, c, c + 1, b + 1, b + 1, c + 1, b + 2, c + 1, c + 2, b + 2);
  }
  const skirtM = privateToon('#b9cadf', { side: THREE.DoubleSide }), spa = new THREE.Float32BufferAttribute(sp, 3);
  const skirts = [si, sf].map(ix => {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', spa);
    sg.setIndex(ix);
    sg.computeVertexNormals();
    const m = new THREE.Mesh(sg, skirtM);
    SCN.root.add(m);
    return m;
  });
  SCN.skirtFront = skirts[1];
}

/* ------------------------------------------------------------------ chunked instancing */
const CHUNK = 160;
function buildChunked(items, parts){
  const byChunk = new Map();
  for(const it of items){
    const key = Math.floor(it.x/CHUNK) + ',' + Math.floor(it.z/CHUNK);
    let c = byChunk.get(key);
    if(!c){ c = []; byChunk.set(key, c); }
    c.push(it);
  }
  for(const [key, list] of byChunk){
    const [cx, cz] = key.split(',').map(Number);
    const grp = new THREE.Group();
    grp.userData.cx = (cx + 0.5)*CHUNK; grp.userData.cz = (cz + 0.5)*CHUNK;
    for(const part of parts){
      const use = list.filter(part.filter || (() => true));
      if(!use.length) continue;
      const im = new THREE.InstancedMesh(part.geo, part.mat, use.length);
      im.frustumCulled = false;
      im.castShadow = !!part.cast; im.receiveShadow = false;
      use.forEach((it, i) => {
        part.place(it, _m4);
        im.setMatrixAt(i, _m4);
        if(part.color){ part.color(it, _c); im.setColorAt(i, _c); }
      });
      im.instanceMatrix.needsUpdate = true;
      if(im.instanceColor) im.instanceColor.needsUpdate = true;
      grp.add(im);
    }
    SCN.root.add(grp);
    SCN.chunks.push(grp);
  }
}

function buildScatter(Mtn){
  const G = Mtn.G;
  const gy = (x, z) => terrainAt(G, x, z);
  // trees
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 1.6, 6); trunk.translate(0, 0.8, 0);
  const fol = mergeGeos([
    { geo: new THREE.ConeGeometry(1.75, 3.4, 8, 1), m: mt(0, 2.6, 0) },
    { geo: new THREE.ConeGeometry(1.25, 2.6, 8, 1), m: mt(0, 4.1, 0) },
    { geo: new THREE.ConeGeometry(0.8, 1.9, 8, 1), m: mt(0, 5.3, 0) },
  ]);
  const caps = mergeGeos([
    { geo: new THREE.ConeGeometry(0.62, 0.9, 8, 1), m: mt(0, 5.9, 0) },
    { geo: new THREE.ConeGeometry(1.0, 0.5, 8, 1), m: mt(0, 4.75, 0) },
    { geo: new THREE.ConeGeometry(1.45, 0.45, 8, 1), m: mt(0, 3.6, 0) },
  ]);
  const trees = Mtn.obstacles.filter(o => o.kind === 'tree');
  const placeTree = (o, m) => {
    _q.setFromEuler(_e.set(0, o.tint*6.28, 0));
    m.compose(_p.set(o.x, gy(o.x, o.z) - 0.2, o.z), _q, _s.set(o.sz*1.05, o.sz*(0.95 + o.tint*0.35), o.sz*1.05));
  };
  const greens = ['#2d6a40', '#3b7d4a', '#25583a', '#41804c', '#2f6646'].map(c => new THREE.Color(c));
  const treeKit = [
    { geo: trunk, mat: toon('#6b4a32'), place: placeTree },
    { geo: fol, mat: privateToon('#ffffff'), place: placeTree, color: (o, c) => c.copy(greens[Math.floor(o.tint*greens.length)]), cast: QUALITY.tier === 'high' },
    { geo: caps, mat: toon('#f6f9ff'), place: placeTree },
  ];
  buildChunked(trees, treeKit);
  // rocks, snowmen
  const rockG = new THREE.DodecahedronGeometry(1, 0);
  const rockCap = new THREE.SphereGeometry(1, 8, 5, 0, Math.PI*2, 0, Math.PI*0.35); rockCap.translate(0, 0.02, 0);
  const rocks = Mtn.obstacles.filter(o => o.kind === 'rock');
  const placeRock = (o, m) => {
    _q.setFromEuler(_e.set(0.2, o.spin, 0.1));
    m.compose(_p.set(o.x, gy(o.x, o.z) - 0.25*o.sz, o.z), _q, _s.set(o.sz*1.15, o.sz*0.78, o.sz*0.95));
  };
  const snowman = mergeGeos([
    { geo: new THREE.SphereGeometry(0.55, 12, 9), m: mt(0, 0.45, 0) },
    { geo: new THREE.SphereGeometry(0.4, 12, 9), m: mt(0, 1.12, 0) },
    { geo: new THREE.SphereGeometry(0.28, 12, 9), m: mt(0, 1.6, 0) },
  ]);
  const carrot = new THREE.ConeGeometry(0.06, 0.32, 6); carrot.rotateX(Math.PI/2); carrot.translate(0, 1.6, 0.4);
  const hat = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.2, 0.2, 0.28, 10), m: mt(0, 1.95, 0) },
    { geo: new THREE.CylinderGeometry(0.32, 0.32, 0.04, 12), m: mt(0, 1.82, 0) },
  ]);
  const men = Mtn.obstacles.filter(o => o.kind === 'snowman');
  const placeMan = (o, m) => {
    _q.setFromEuler(_e.set(0, o.spin, 0));
    m.compose(_p.set(o.x, gy(o.x, o.z) - 0.1, o.z), _q, _s.set(1, 1, 1));
  };
  const rockKit = [
    { geo: rockG, mat: toon('#7d8794'), place: placeRock, filter: o => o.kind === 'rock', cast: QUALITY.tier !== 'low' },
    { geo: rockCap, mat: toon('#f6f9ff'), place: (o, m) => {
        _q.setFromEuler(_e.set(0.2, o.spin, 0.1));
        m.compose(_p.set(o.x, gy(o.x, o.z) - 0.25*o.sz + 0.5*o.sz, o.z), _q, _s.set(o.sz*1.0, o.sz*0.5, o.sz*0.85));
      }, filter: o => o.kind === 'rock' },
  ];
  // the endless valley plants its forest from the same kit
  SCN.kit = treeKit.map(p => Object.assign({ kind: 'tree' }, p)).concat(rockKit.map(p => Object.assign({ kind: 'rock' }, p)));
  buildChunked(rocks.concat(men), rockKit.concat([
    { geo: snowman, mat: toon('#fbfdff'), place: placeMan, filter: o => o.kind === 'snowman', cast: true },
    { geo: carrot, mat: toon('#ff8a2a'), place: placeMan, filter: o => o.kind === 'snowman' },
    { geo: hat, mat: toon('#24262e'), place: placeMan, filter: o => o.kind === 'snowman' },
  ]));
  // bushes: a clump of dark green balls under a snow cap
  const bush = mergeGeos([
    { geo: new THREE.IcosahedronGeometry(0.55, 0), m: mt(0, 0.35, 0) },
    { geo: new THREE.IcosahedronGeometry(0.42, 0), m: mt(0.42, 0.3, 0.12) },
    { geo: new THREE.IcosahedronGeometry(0.4, 0), m: mt(-0.38, 0.28, -0.1) },
  ]);
  const bushCap = mergeGeos([
    { geo: new THREE.SphereGeometry(0.5, 8, 5, 0, Math.PI*2, 0, Math.PI*0.4), m: mt(0, 0.5, 0, 0, 0, 0, 1, 0.6, 1) },
    { geo: new THREE.SphereGeometry(0.36, 8, 5, 0, Math.PI*2, 0, Math.PI*0.4), m: mt(0.42, 0.42, 0.12, 0, 0, 0, 1, 0.6, 1) },
  ]);
  const placeBush = (o, m) => {
    _q.setFromEuler(_e.set(0, o.spin, 0));
    m.compose(_p.set(o.x, gy(o.x, o.z) - 0.1, o.z), _q, _s.set(o.sz, o.sz, o.sz));
  };
  buildChunked(Mtn.obstacles.filter(o => o.kind === 'bush'), [
    { geo: bush, mat: toon('#2f6a44'), place: placeBush },
    { geo: bushCap, mat: toon('#f6f9ff'), place: placeBush },
  ]);
  // trail marker poles: the face's symbol on top -- circle, square, diamond
  const shaft = new THREE.CylinderGeometry(0.045, 0.045, 2.2, 5); shaft.translate(0, 1.1, 0);
  const tops = [new THREE.SphereGeometry(0.2, 10, 8), new THREE.BoxGeometry(0.34, 0.34, 0.08), new THREE.OctahedronGeometry(0.26, 0), new THREE.ConeGeometry(0.24, 0.42, 4)];
  const placePole = (o, m) => m.compose(_p.set(o.x, gy(o.x, o.z), o.z), _q.identity(), _s.set(1, 1, 1));
  const placeTop = (o, m) => {
    _q.setFromEuler(_e.set(0, o.yaw, 0));
    m.compose(_p.set(o.x, gy(o.x, o.z) + 2.35, o.z), _q, _s.set(1, 1, SIDES[o.side].key === 'black' ? 0.35 : 1));
  };
  buildChunked(Mtn.poles, [
    { geo: shaft, mat: toon('#f2a33a'), place: placePole },
    { geo: tops[0], mat: toon(SIDES[0].color), place: placeTop, filter: o => SIDES[o.side].key === 'green' },
    { geo: tops[1], mat: toon(SIDES[1].color), place: placeTop, filter: o => SIDES[o.side].key.startsWith('blue') },
    { geo: tops[2], mat: toon('#15151a'), place: placeTop, filter: o => SIDES[o.side].key === 'black' },
    { geo: tops[3], mat: toon(SIDES[4].color), place: placeTop, filter: o => !!SIDES[o.side].wild },
  ]);
  // ...and a run of it along the bottom of the village, either side of the way on
  const lower = [];
  for(const sx of [-1, 1]) for(let q = 0; q < 26; q++){
    const x = VILLAGE.endless.x + sx*(VILLAGE.endless.w/2 + 1.6 + q*2.25);
    if(Math.abs(x - TRAIN.x) > 3.6) lower.push({ x, z: END_Z0 + 1, a: 0 });              // (and let the train through)
  }
  // summit snow fence, with gaps at the start gates
  const post = new THREE.CylinderGeometry(0.06, 0.06, 1.4, 5); post.translate(0, 0.7, 0);
  const slat = new THREE.BoxGeometry(2.3, 0.9, 0.04); slat.translate(0, 0.75, 0);
  const fence = Mtn.fence.filter(f => !f.open).map(f => ({ x: Math.sin(f.a)*SKI.plateauR, z: Math.cos(f.a)*SKI.plateauR, a: f.a }));
  buildChunked(fence.concat(lower), [
    { geo: post, mat: toon('#6b4a32'), place: (o, m) => m.compose(_p.set(o.x, gy(o.x, o.z), o.z), _q.identity(), _s.set(1, 1, 1)) },
    { geo: slat, mat: toon('#ff7a2a'), place: (o, m) => {
        _q.setFromEuler(_e.set(0, o.a, 0));
        m.compose(_p.set(o.x, gy(o.x, o.z), o.z), _q, _s.set(1, 1, 1));
      } },
  ]);
}

/* ------------------------------------------------------------------ gates */
function buildGates(Mtn){
  const pole = new THREE.CylinderGeometry(0.045, 0.045, 2.3, 6); pole.translate(0, 1.15, 0);
  const flag = new THREE.PlaneGeometry(0.95, 0.72); flag.translate(0.47, 1.85, 0);
  const mats = {
    red: privateToon('#e2343b', { side: THREE.DoubleSide }), blue: privateToon('#2569d8', { side: THREE.DoubleSide }),
    pra: privateToon('#ffb627', { side: THREE.DoubleSide }), pra2: privateToon('#a259ff', { side: THREE.DoubleSide }),
    done: privateToon('#3ad16b', { side: THREE.DoubleSide, emissive: new THREE.Color('#1a6a30') }),
    miss: privateToon('#9aa3ad', { side: THREE.DoubleSide }),
  };
  SCN.gateMats = mats;
  const poleM = toon('#f4f4f4');
  for(const gt of Mtn.gates){
    const g = new THREE.Group();
    const base = gt.practice ? (gt.red ? mats.pra : mats.pra2) : (gt.red ? mats.red : mats.blue);
    const flags = [];
    [[gt.ax, gt.az, -1], [gt.bx, gt.bz, 1]].forEach(([x, z, s]) => {
      const p = M(pole, poleM, false);
      p.position.set(x, terrainAt(Mtn.G, x, z) - 0.05, z);
      const f = M(flag, base, false);
      f.position.copy(p.position);
      // flags fly outward from the opening
      f.rotation.y = Math.atan2(gt.bx - gt.ax, gt.bz - gt.az) - Math.PI/2 + (s < 0 ? Math.PI : 0);
      g.add(p, f);
      flags.push(f);
    });
    SCN.root.add(g);
    SCN.gates[gt.id] = { g, flags, base, gt, state: 0 };
  }
}
function setGateState(id, state){
  const G = SCN.gates[id];
  if(!G || G.state === state) return;
  G.state = state;
  const m = state === 1 ? SCN.gateMats.done : state === 2 ? SCN.gateMats.miss : G.base;
  for(const f of G.flags) f.material = m;
}

/* ------------------------------------------------------------------ arches, signs, lodges */
function buildArches(Mtn){
  for(const a of Mtn.arches){
    const sd = SIDES[a.side];
    const g = new THREE.Group();
    const y = terrainAt(Mtn.G, a.x, a.z);
    g.position.set(a.x, y, a.z);
    g.rotation.y = a.yaw;
    const H = a.finish ? 8 : 5.6;
    const postM = a.finish ? toon('#24262e') : toon(sd.key === 'black' ? '#2c2c34' : sd.color);
    for(const sx of [-1, 1]){
      const px = sx*a.w/2;
      const gl = terrainAt(Mtn.G, a.x + Math.cos(a.yaw)*px, a.z - Math.sin(a.yaw)*px) - y;
      const p = M(new THREE.CylinderGeometry(0.28, 0.32, H - gl + 0.6, 8), postM);
      p.position.set(px, gl + (H - gl + 0.6)/2 - 0.3, 0);
      g.add(p);
      const cap = M(new THREE.SphereGeometry(0.42, 10, 8), toon('#ffd23f'));
      cap.position.set(px, H + 0.3, 0);
      g.add(cap);
    }
    const label = a.finish
      ? [`🏁 ${sd.name.toUpperCase()} 🏁`]
      : [`${sd.sym} ${sd.name.toUpperCase()}`, sd.key === 'green' ? 'GREEN · EASIER · THE LONG WAY ROUND' : sd.wild ? 'UNGROOMED · BIGFOOT TERRITORY' : sd.key === 'black' ? 'BLACK DIAMOND · STRAIGHT DOWN' : 'BLUE · MORE DIFFICULT'];
    const th = a.finish ? 112 : 200;
    const tex = textTexture(label, { w: 1024, h: th, bg: a.finish ? '#ffffff' : '#fdfdf8',
      fg: sd.key === 'black' ? '#111' : sd.color, border: sd.key === 'black' ? '#111' : sd.color, font: (a.finish ? 'bold 62px' : 'bold 84px') + ' system-ui, sans-serif' });
    const face = new THREE.MeshBasicMaterial({ map: tex });
    const edge = toon('#ffffff');
    const banner = new THREE.Mesh(new THREE.BoxGeometry(a.w, a.w*th/1024, 0.18), [edge, edge, edge, edge, face, face]);
    banner.position.set(0, H - 0.4, 0);
    g.add(banner);
    SCN.root.add(g);
  }
  // the two ways out of the village
  for(const [v, lines, col, bg] of [[VILLAGE.exit, ['🚡 EXIT', 'to the lift'], '#ffffff', '#2f7fd8'], [VILLAGE.endless, ['∞ THE ENDLESS ∞', 'keep skiing... if you dare 🦶'], '#ffffff', '#6a2fb0']]){
    const g = new THREE.Group(), H = 7.5;
    g.position.set(v.x, terrainAt(Mtn.G, v.x, v.z), v.z);
    for(const sx of [-1, 1]){
      const p = M(new THREE.CylinderGeometry(0.4, 0.5, H + 1, 8), toon(bg)); p.position.set(sx*v.w/2, H/2, 0);
      const cap = M(new THREE.SphereGeometry(0.6, 10, 8), toon('#ffd23f')); cap.position.set(sx*v.w/2, H + 0.7, 0);
      g.add(p, cap);
    }
    const face = new THREE.MeshBasicMaterial({ map: textTexture(lines, { w: 1024, h: 180, bg, fg: col, border: '#ffd23f', font: 'bold 84px system-ui, sans-serif' }) }), edge = toon(bg);
    const b = new THREE.Mesh(new THREE.BoxGeometry(v.w, v.w*0.17, 0.2), [edge, edge, edge, edge, face, face]);
    b.position.y = H + 0.4;
    g.add(b);
    SCN.root.add(g);
  }
  for(const s of Mtn.signs){
    const g = new THREE.Group();
    g.position.set(s.x, terrainAt(Mtn.G, s.x, s.z), s.z);
    g.rotation.y = s.yaw + Math.PI;
    const p = M(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 5), toon('#6b4a32'));
    p.position.y = 0.9;
    const tex = textTexture([s.arrow + ' ' + s.text, s.sub], { w: 512, h: 256, bg: s.color, fg: s.fg || '#1b1b1f', border: s.fg || '#1b1b1f', font: 'bold 76px system-ui, sans-serif' });
    const face = new THREE.MeshBasicMaterial({ map: tex });
    const edge = toon('#1b1b1f');
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 0.06), [edge, edge, edge, edge, face, face]);
    board.position.y = 2.05;
    g.add(p, board);
    SCN.root.add(g);
  }
}

function buildLodges(Mtn){
  const wood = toon('#8a5a3a'), roofM = toon('#9c3b2f'), snowM = toon('#f6f9ff'), win = new THREE.MeshBasicMaterial({ color: '#ffd77a' });
  for(const L of Mtn.lodges){
    const g = new THREE.Group();
    g.position.set(L.x, terrainAt(Mtn.G, L.x, L.z) - 0.4, L.z);
    g.rotation.y = L.yaw;
    const walls = M(new THREE.BoxGeometry(L.w, L.h, L.d), wood);
    walls.position.y = L.h/2;
    const roof = M(new THREE.CylinderGeometry(L.d*0.72, L.d*0.72, L.w + 1.2, 3, 1), roofM);
    roof.rotation.z = Math.PI/2; roof.rotation.x = Math.PI/2;
    roof.position.y = L.h + L.d*0.36 - 0.2;
    roof.scale.set(1, 1, 0.62);
    const snow = M(new THREE.CylinderGeometry(L.d*0.74, L.d*0.74, L.w + 1.3, 3, 1), snowM);
    snow.rotation.copy(roof.rotation);
    snow.position.y = roof.position.y + 0.25;
    snow.scale.set(1, 1, 0.5);
    g.add(walls, roof, snow);
    const nWin = Math.max(2, Math.floor(L.w/3));
    for(let i = 0; i < nWin; i++){
      const w = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), win);
      w.position.set(-L.w/2 + (i + 0.5)*L.w/nWin, L.h*0.55, L.d/2 + 0.02);
      const w2 = w.clone(); w2.position.z = -L.d/2 - 0.02; w2.rotation.y = Math.PI;
      g.add(w, w2);
    }
    const ch = M(new THREE.BoxGeometry(0.9, 2.4, 0.9), toon('#7b7f88'));
    ch.position.set(L.w*0.3, L.h + L.d*0.5, 0);
    g.add(ch);
    if(L.summit){
      const fp = M(new THREE.CylinderGeometry(0.07, 0.07, 9, 6), toon('#d8dde4'));
      fp.position.set(L.w/2 + 2, 4.5, 0);
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5, 8, 1), privateToon('#ff5a3c', { side: THREE.DoubleSide }));
      fl.position.set(L.w/2 + 3.2, 8.1, 0);
      g.add(fp, fl);
      SCN.flags.push(fl);
      const tex = textTexture(['PUP SLOPES', 'summit · practice area'], { w: 1024, h: 256, bg: '#2b3a55', fg: '#ffffff', font: 'bold 110px system-ui, sans-serif' });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: tex }));
      sign.position.set(0, L.h + 0.1, L.d/2 + 0.6);
      const sign2 = sign.clone(); sign2.rotation.y = Math.PI; sign2.position.z = -L.d/2 - 0.6;
      g.add(sign, sign2);
    }
    SCN.root.add(g);
  }
}

/* ------------------------------------------------------------------ chairlifts */
function buildLifts(Mtn){
  const towerG = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.28, 0.4, 9, 6), m: mt(0, 4.5, 0) },
    { geo: new THREE.BoxGeometry(4.2, 0.35, 0.4), m: mt(0, 9, 0) },
  ]);
  const chairG = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.04, 0.04, 2.2, 4), m: mt(0, -1.1, 0) },
    { geo: new THREE.BoxGeometry(1.3, 0.1, 0.55), m: mt(0, -2.2, 0.1) },
    { geo: new THREE.BoxGeometry(1.3, 0.6, 0.08), m: mt(0, -1.92, -0.17) },
  ]);
  const towers = [];
  const lineMat = new THREE.LineBasicMaterial({ color: '#30343c' });
  let chairCount = 0;
  for(const L of Mtn.lifts){
    const px = L.dz, pz = -L.dx;
    const tops = L.towers.map(t => ({ x: t.x, z: t.z, y: terrainAt(Mtn.G, t.x, t.z) + 8.8 }));
    tops.forEach(t => towers.push({ x: t.x, z: t.z, a: Math.atan2(L.dx, L.dz) }));
    const cables = [];
    for(const side of [-1, 1]){
      const pts = tops.map(t => new THREE.Vector3(t.x + px*side*1.8, t.y, t.z + pz*side*1.8));
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      SCN.root.add(new THREE.Line(geo, lineMat));
      cables.push(pts);
    }
    // the loop: up one cable, down the other
    const loop = cables[0].concat(cables[1].slice().reverse());
    const seg = [];
    let total = 0;
    for(let i = 0; i < loop.length; i++){
      const a = loop[i], b = loop[(i + 1)%loop.length];
      const len = a.distanceTo(b);
      seg.push({ a, b, len, at: total });
      total += len;
    }
    const n = Math.floor(total/26);
    SCN.lifts.push({ seg, total, n, first: chairCount, yaw: Math.atan2(L.dx, L.dz) });
    chairCount += n;
  }
  buildChunked(towers, [{ geo: towerG, mat: toon('#7b8594'), place: (o, m) => {
    _q.setFromEuler(_e.set(0, o.a, 0));
    m.compose(_p.set(o.x, terrainAt(Mtn.G, o.x, o.z) - 0.2, o.z), _q, _s.set(1, 1, 1));
  } }]);
  const cm = new THREE.InstancedMesh(chairG, toon('#3a4150'), chairCount);
  cm.frustumCulled = false;
  SCN.root.add(cm);
  SCN.chairMesh = cm;
}
function updateLifts(t){
  const cm = SCN.chairMesh;
  if(!cm) return;
  for(const L of SCN.lifts){
    for(let i = 0; i < L.n; i++){
      let u = (t*2.4 + i*L.total/L.n)%L.total;
      let s = L.seg[0];
      for(const sg of L.seg){ if(u >= sg.at && u < sg.at + sg.len){ s = sg; break; } }
      const f = (u - s.at)/s.len;
      _p.lerpVectors(s.a, s.b, f);
      _p.y -= Math.sin(f*Math.PI)*1.2;
      const up = s.b.y > s.a.y;
      _q.setFromEuler(_e.set(0, L.yaw + (up ? 0 : Math.PI), 0));
      _m4.compose(_p, _q, _s.set(1, 1, 1));
      cm.setMatrixAt(L.first + i, _m4);
    }
  }
  cm.instanceMatrix.needsUpdate = true;
}

/* ------------------------------------------------------------------ jumps */
function rampMesh(Mtn, rp){
  const NA = 10, NB = 5;
  {
    const pos = [], col = [], idx = [];
    const px = rp.dz, pz = -rp.dx;
    const vtx = (a, b, lift) => {
      const x = rp.x + rp.dx*a + px*b, z = rp.z + rp.dz*a + pz*b;
      const y = terrainAt(Mtn.G, x, z) + (lift == null ? rampHeightOf(rp, x, z) : lift) + 0.02;
      pos.push(x, y, z);
      const lip = a > rp.len/2 - 0.5;
      if(rp.log){ if(lip) col.push(1.0, 0.55, 0.2); else { const q = Math.round((a + rp.len/2)*2)%2 ? 0.8 : 1; col.push(0.62*q, 0.42*q, 0.27*q); } }
      else if(lip) col.push(1.0, 0.45, 0.12); else col.push(0.62, 0.8, 1.0);
      return pos.length/3 - 1;
    };
    const grid = [];
    for(let i = 0; i <= NA; i++){
      grid.push([]);
      for(let j = 0; j <= NB; j++) grid[i].push(vtx(-rp.len/2 + rp.len*i/NA, -rp.wid/2 + rp.wid*j/NB));
    }
    for(let i = 0; i < NA; i++) for(let j = 0; j < NB; j++){
      const a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j], d = grid[i + 1][j + 1];
      idx.push(a, b, c, b, d, c);
    }
    // the lip face, straight down to the snow
    const top = [], bot = [];
    for(let j = 0; j <= NB; j++){
      top.push(grid[NA][j]);
      bot.push(vtx(rp.len/2 - 0.001, -rp.wid/2 + rp.wid*j/NB, -0.1));
    }
    for(let j = 0; j < NB; j++) idx.push(top[j], bot[j], top[j + 1], top[j + 1], bot[j], bot[j + 1]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    if(!SCN.rampMat) SCN.rampMat = privateToon('#ffffff', { vertexColors: true, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, SCN.rampMat);
    m.receiveShadow = true;
    return m;
  }
}
function buildRamps(Mtn){ for(const rp of Mtn.ramps) SCN.root.add(rampMesh(Mtn, rp)); }

/* ------------------------------------------------------------------ ice, boost pads, golden bones */
function draped(Mtn, o, hl, hw, nA, nB, lift){
  // a small sheet laid over the snow: (a, b) metres along and across o's direction
  const pos = [], uv = [], idx = [];
  for(let i = 0; i <= nA; i++) for(let j = 0; j <= nB; j++){
    const a = -hl + 2*hl*i/nA, b = -hw + 2*hw*j/nB;
    const x = o.x + o.dx*a + o.dz*b, z = o.z + o.dz*a - o.dx*b;
    pos.push(x, groundAt(Mtn, x, z) + lift, z);
    uv.push(j/nB, i/nA);
  }
  for(let i = 0; i < nA; i++) for(let j = 0; j < nB; j++){
    const a = i*(nB + 1) + j, b = a + 1, c = a + nB + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}
function iceTexture(){
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
  const x = cv.getContext('2d'), rnd = mulberry32(21);
  // a ragged-edged sheet, glassy blue, streaked with reflections and hairline cracks
  x.beginPath();
  for(let i = 0; i <= 40; i++){
    const a = i/40*Math.PI*2, k = 0.9 + rnd()*0.1;
    x.lineTo(64 + Math.sin(a)*62*k, 128 + Math.cos(a)*126*k);
  }
  x.closePath(); x.clip();
  const g = x.createLinearGradient(0, 0, 128, 256);
  g.addColorStop(0, '#5cc3ee'); g.addColorStop(0.5, '#a5e4fb'); g.addColorStop(1, '#4db2e4');
  x.fillStyle = g; x.fillRect(0, 0, 128, 256);
  x.strokeStyle = 'rgba(255,255,255,0.85)';
  for(let i = 0; i < 9; i++){ x.lineWidth = 2 + rnd()*7; const y = rnd()*256; x.beginPath(); x.moveTo(-10, y); x.lineTo(138, y - 60); x.stroke(); }
  x.strokeStyle = 'rgba(30,110,170,0.6)'; x.lineWidth = 1.5;
  for(let i = 0; i < 7; i++){ let px = rnd()*128, py = rnd()*256; x.beginPath(); x.moveTo(px, py); for(let k = 0; k < 4; k++){ px += (rnd() - 0.5)*50; py += (rnd() - 0.5)*70; x.lineTo(px, py); } x.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
function boostTexture(){
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128;
  const x = cv.getContext('2d');
  x.fillStyle = '#ff7a10'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#ffe14a';
  for(const y of [0, 64]){
    x.beginPath(); x.moveTo(10, y + 52); x.lineTo(64, y + 8); x.lineTo(118, y + 52); x.lineTo(118, y + 34); x.lineTo(64, y - 10 + 2); x.lineTo(10, y + 34); x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.encoding = THREE.sRGBEncoding;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1.6);
  return t;
}
function buildHazards(Mtn){
  const iceM = new THREE.MeshBasicMaterial({ map: iceTexture(), transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
  SCN.iceMat = iceM;
  for(const p of Mtn.ice){
    const m = new THREE.Mesh(draped(Mtn, p, p.rl, p.rw, 12, 6, 0.05), iceM);
    m.renderOrder = 1; SCN.root.add(m);
  }
  SCN.boostTex = boostTexture();
  const bm = new THREE.MeshBasicMaterial({ map: SCN.boostTex, transparent: true, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
  SCN.boostMat = bm;
  for(const b of Mtn.boosts){
    const m = new THREE.Mesh(draped(Mtn, b, b.len/2, b.wid/2, 6, 4, 0.07), bm);
    m.renderOrder = 1; SCN.root.add(m);
  }
}
function buildGolden(Mtn){
  const gm = privateToon('#ffc400', { emissive: new THREE.Color('#a86a00') });
  SCN.golden = Mtn.golden.map(b => {
    const g = new THREE.Group();
    g.position.set(b.x, terrainAt(Mtn.G, b.x, b.z) + b.up + 0.3, b.z);
    const m = new THREE.Mesh(SCN.boneGeo, gm); m.scale.setScalar(3.2); m.rotation.z = 0.5;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: SCN.haloTex || (SCN.haloTex = haloTexture()), color: '#ffb300', transparent: true, depthWrite: false }));
    halo.scale.set(3.4, 3.4, 1);
    g.add(halo, m);
    SCN.root.add(g);
    return { g, m, halo, y: g.position.y };
  });
  // the marker that bounces over the next gate on your trail
  const mk = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.2, 4), new THREE.MeshBasicMaterial({ color: '#ff8f2d' }));
  cone.rotation.x = Math.PI;
  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.5, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide }));
  lid.rotation.x = Math.PI;
  mk.add(lid, cone); mk.visible = false;
  SCN.root.add(mk);
  SCN.gateMark = mk;
}
function haloTexture(){
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(0.4, 'rgba(255,255,255,0.4)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

/* ------------------------------------------------------------------ present delivery
   A tall glowing column over the train's wagon while there's a present on the sled.
   (The pallets the presents come from are in ski-summit.js, the train in ski-train.js.) */
function buildBeacon(){
  // drop-off beacon
  const bg = new THREE.Group();
  const col = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 60, 20, 1, true),
    new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
  col.position.y = 30;
  const gift = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('🎁', { w: 128, h: 128, bg: null, font: '96px system-ui, sans-serif', disc: '#ffd23f' }), depthTest: false, transparent: true }));
  gift.scale.set(5, 5, 1); gift.renderOrder = 6;
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTexture('DROP-OFF', { w: 512, h: 128, bg: null, fg: '#ffd23f', font: 'bold 80px system-ui, sans-serif' }), depthTest: false, transparent: true }));
  label.scale.set(10, 2.5, 1); label.renderOrder = 6;
  bg.add(col, gift, label);
  bg.visible = false;
  SCN.root.add(bg);
  SCN.beacon = { g: bg, col, gift, label };
}

/* ------------------------------------------------------------------ the half pipe
   A 1 m mesh laid over the snow from the same pipeHeight() the physics rides, following
   the run's wandering centreline. Packed-snow blue inside, a bright coping stripe along
   each lip so you can read where the wall ends, and a banner across the entry. */
function buildPipe(Mtn){
  const P = PIPE, step = 1.2, latStep = 0.4;
  const nS = Math.ceil((P.s1 - P.s0)/step), nL = Math.ceil(2*P.half/latStep);
  const pos = [], col = [], idx = [], uv = [];
  // shaded with the hillside's own longer toon ramp, or the walls vanish white-on-white
  const coping = new THREE.Color('#ff9a40'), wall = new THREE.Color('#b7cdea'), floor = new THREE.Color('#e9f0fa'), deck = new THREE.Color('#f6f9fd');
  for(let i = 0; i <= nS; i++){
    const sAt = P.s0 + i*(P.s1 - P.s0)/nS;
    const c = centrePoint(P.side, sAt);
    for(let j = 0; j <= nL; j++){
      const lat = -P.half + j*2*P.half/nL;
      const x = c.x + c.px*lat, z = c.z + c.pz*lat;
      const ph = pipeHeight(x, z);
      pos.push(x, terrainAt(Mtn.G, x, z) + ph + 0.03, z);
      uv.push(x/SNOW_TILE, z/SNOW_TILE);
      const a = Math.abs(lat);
      const lip = Math.abs(a - (P.floor + P.R)) < 0.21;
      const cc = lip && ph > 0.5 ? coping : (a < P.floor ? floor : (a < P.floor + P.R ? wall : deck));
      col.push(cc.r, cc.g, cc.b);
    }
  }
  const W = nL + 1;
  for(let i = 0; i < nS; i++) for(let j = 0; j < nL; j++){
    const a = i*W + j, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, SCN.terrain.material);
  m.receiveShadow = true;
  SCN.root.add(m);
  // entry banner
  const c0 = centrePoint(P.side, P.s0 - 4);
  const g = new THREE.Group();
  g.position.set(c0.x, terrainAt(Mtn.G, c0.x, c0.z), c0.z);
  g.rotation.y = Math.atan2(c0.dx, c0.dz);
  const postM = toon('#2f7fd8');
  for(const sx of [-1, 1]){
    const p = M(new THREE.CylinderGeometry(0.22, 0.26, 6.5, 8), postM);
    p.position.set(sx*(P.half - 1), 3.25, 0);
    g.add(p);
  }
  const tex = textTexture(['🐿️ HALF PIPE', 'squirrel approved'], { w: 1024, h: 200, bg: '#fdfdf8', fg: '#2f7fd8', border: '#2f7fd8', font: 'bold 96px system-ui, sans-serif' });
  const face = new THREE.MeshBasicMaterial({ map: tex }), edge = toon('#ffffff');
  const banner = new THREE.Mesh(new THREE.BoxGeometry(2*P.half - 2, (2*P.half - 2)*200/1024, 0.18), [edge, edge, edge, edge, face, face]);
  banner.position.y = 5.8;
  g.add(banner);
  SCN.root.add(g);
}

/* ------------------------------------------------------------------ treats & mod boxes */
function boneGeo(){
  return mergeGeos([
    { geo: new THREE.CylinderGeometry(0.07, 0.07, 0.42, 8), m: mt(0, 0, 0, 0, 0, Math.PI/2) },
    { geo: new THREE.SphereGeometry(0.09, 8, 6), m: mt(0.22, 0.06, 0) },
    { geo: new THREE.SphereGeometry(0.09, 8, 6), m: mt(0.22, -0.06, 0) },
    { geo: new THREE.SphereGeometry(0.09, 8, 6), m: mt(-0.22, 0.06, 0) },
    { geo: new THREE.SphereGeometry(0.09, 8, 6), m: mt(-0.22, -0.06, 0) },
  ]);
}
function buildPickups(Mtn){
  SCN.boneGeo = boneGeo();
  SCN.boneMat = privateToon('#d9913c', { emissive: new THREE.Color('#4a2a06') });
  const tm = new THREE.InstancedMesh(SCN.boneGeo, SCN.boneMat, Mtn.treats.length);
  tm.frustumCulled = false;
  SCN.root.add(tm);
  SCN.treatMesh = tm;
  SCN.treatY = Mtn.treats.map(t => groundAt(Mtn, t.x, t.z) + 0.8);
  for(const m of Mtn.mods){
    const o = modBox(m.kind);
    o.g.position.set(m.x, groundAt(Mtn, m.x, m.z) + 1.1, m.z);
    SCN.root.add(o.g);
    SCN.mods[m.id] = { g: o.g, spin: o.spin, baseY: o.g.position.y };
  }
}
/* a floating power-up box; geometry and materials are shared between all of a kind */
const MODKIT = {};
function modBox(kind){
  const def = MODS[kind];
  if(!MODKIT.box){
    MODKIT.box = new THREE.BoxGeometry(0.75, 0.75, 0.75);
    MODKIT.rib = mergeGeos([
      { geo: new THREE.BoxGeometry(0.78, 0.78, 0.16), m: null },
      { geo: new THREE.BoxGeometry(0.16, 0.78, 0.78), m: null },
    ]);
  }
  if(!MODKIT[kind]) MODKIT[kind] = {
    mat: privateToon(def.color, { emissive: new THREE.Color(def.color).multiplyScalar(0.25) }),
    icon: new THREE.SpriteMaterial({ map: textTexture(def.icon, { w: 128, h: 128, bg: null, font: '96px system-ui, sans-serif' }), depthTest: true }),
  };
  const g = new THREE.Group(), spin = new THREE.Group();
  spin.add(M(MODKIT.box, MODKIT[kind].mat), M(MODKIT.rib, toon('#ffffff')));
  const icon = new THREE.Sprite(MODKIT[kind].icon);
  icon.scale.set(1.1, 1.1, 1); icon.position.y = 1.0;
  g.add(spin, icon);
  return { g, spin };
}

/* ------------------------------------------------------------------ particles & sprites */
const SPRAY_N = 360;
function buildFx(){
  const pos = new Float32Array(SPRAY_N*3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const cv = document.createElement('canvas'); cv.width = cv.height = 32;
  const x = cv.getContext('2d');
  const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(cv);
  const mat = new THREE.PointsMaterial({ size: 0.32, map: tex, transparent: true, depthWrite: false, color: '#ffffff' });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  SCN.root.add(pts);
  SCN.spray = { pts, pos, geo, vel: new Float32Array(SPRAY_N*3), life: new Float32Array(SPRAY_N), next: 0 };
  for(let i = 0; i < SPRAY_N; i++) pos[i*3 + 1] = -9999;
  // blob shadows
  const sc = document.createElement('canvas'); sc.width = sc.height = 64;
  const sx = sc.getContext('2d');
  const sg = sx.createRadialGradient(32, 32, 0, 32, 32, 32);
  sg.addColorStop(0, 'rgba(40,60,90,0.45)'); sg.addColorStop(1, 'rgba(40,60,90,0)');
  sx.fillStyle = sg; sx.fillRect(0, 0, 64, 64);
  const st = new THREE.CanvasTexture(sc);
  for(let i = 0; i < 2; i++){
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    b.rotation.x = -Math.PI/2;
    SCN.root.add(b);
    SCN.blobs.push(b);
  }
  // pooled sprites for floating score text, hearts and stars
  for(let i = 0; i < 28; i++){
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    sp.visible = false; sp.renderOrder = 5;
    SCN.root.add(sp);
    SCN.sprites.push({ sp, life: 0, max: 1, vy: 0 });
  }
  for(let i = 0; i < 12; i++){
    const m = new THREE.Mesh(SCN.boneGeo, SCN.boneMat);
    m.visible = false;
    SCN.root.add(m);
    SCN.flyers.push({ m, t: 0, from: new THREE.Vector3(), on: false });
  }
}
/* Coloured sparks: chase trails, turbo, catches, fireworks. Plain blending: additive light
   over white snow only ever comes out white. */
const SPARK_N = 420;
function buildSparks(){
  const pos = new Float32Array(SPARK_N*3), col = new Float32Array(SPARK_N*3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size: 0.42, map: SCN.spray.pts.material.map, vertexColors: true, transparent: true,
    depthWrite: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  SCN.root.add(pts);
  for(let i = 0; i < SPARK_N; i++) pos[i*3 + 1] = -9999;
  SCN.sparks = { pts, pos, col, geo, vel: new Float32Array(SPARK_N*3), life: new Float32Array(SPARK_N), next: 0 };
}
function emitSparks(x, y, z, color, n, spread, up){
  const S = SCN.sparks;
  if(!S) return;
  const c = color === 'rainbow' ? _c : _c.set(color);
  for(let i = 0; i < n; i++){
    const k = S.next; S.next = (S.next + 1)%SPARK_N;
    S.pos[k*3] = x; S.pos[k*3 + 1] = y; S.pos[k*3 + 2] = z;
    S.vel[k*3] = (Math.random() - 0.5)*spread; S.vel[k*3 + 1] = (up == null ? 1 : up) + Math.random()*spread*0.6;
    S.vel[k*3 + 2] = (Math.random() - 0.5)*spread;
    if(color === 'rainbow') c.setHSL(Math.random(), 1, 0.6);
    S.col[k*3] = c.r; S.col[k*3 + 1] = c.g; S.col[k*3 + 2] = c.b;
    S.life[k] = 0.5 + Math.random()*0.5;
  }
}
function emitSpray(x, y, z, vx, vz, n, spread){
  const S = SCN.spray;
  for(let i = 0; i < n; i++){
    const k = S.next; S.next = (S.next + 1)%SPRAY_N;
    S.pos[k*3] = x + (Math.random() - 0.5)*0.5; S.pos[k*3 + 1] = y + 0.1; S.pos[k*3 + 2] = z + (Math.random() - 0.5)*0.5;
    S.vel[k*3] = vx + (Math.random() - 0.5)*spread; S.vel[k*3 + 1] = 1.5 + Math.random()*spread*0.8;
    S.vel[k*3 + 2] = vz + (Math.random() - 0.5)*spread;
    S.life[k] = 0.5 + Math.random()*0.5;
  }
}
function floatSprite(text, x, y, z, opt){
  const o = Object.assign({ fg: '#ffffff', size: 1.4, life: 1.1, vy: 1.6 }, opt || {});
  const slot = SCN.sprites.find(s => s.life <= 0) || SCN.sprites[0];
  // longer words get a wider canvas (power-of-two widths, so WebGL1 never resizes them)
  const w = [...text].length > 5 ? 512 : 256;
  slot.sp.material.map = textTexture(text, { w, h: 128, bg: null, fg: o.fg, font: 'bold 72px system-ui, sans-serif' });
  slot.sp.material.needsUpdate = true;
  slot.sp.position.set(x, y, z);
  slot.sp.scale.set(o.size*2*w/256, o.size, 1);
  slot.sp.visible = true;
  slot.life = o.life; slot.max = o.life; slot.vy = o.vy;
}
function flyBone(x, y, z){
  const f = SCN.flyers.find(q => !q.on);
  if(!f) return;
  f.on = true; f.t = 0; f.from.set(x, y, z);
  f.m.visible = true;
}

/* ------------------------------------------------------------------ per-frame */
function updateScene(S, dt, camPos, camDir, dogPos){
  SCN.time += dt;
  const t = SCN.time;
  // chunk visibility: near enough and not behind the camera
  const far = (QUALITY.tier === 'low' ? 330 : 470) + CHUNK*0.72;
  for(const c of SCN.chunks){
    const dx = c.userData.cx - camPos.x, dz = c.userData.cz - camPos.z;
    const d = Math.hypot(dx, dz);
    c.visible = d < far && (dx*camDir.x + dz*camDir.z > -CHUNK*0.9 || d < CHUNK*1.2);
  }
  // treats
  const tm = SCN.treatMesh, Mtn = S.M;
  for(const tr of Mtn.treats){
    const gone = S.taken.has(tr.id);
    if(gone) _s.set(0, 0, 0);
    else _s.set(1.6, 1.6, 1.6);
    _q.setFromEuler(_e.set(0, t*2 + tr.id, 0.4));
    _m4.compose(_p.set(tr.x, SCN.treatY[tr.id] + Math.sin(t*3 + tr.id)*0.15, tr.z), _q, _s);
    tm.setMatrixAt(tr.id, _m4);
  }
  tm.instanceMatrix.needsUpdate = true;
  for(const m of Mtn.mods){
    const o = SCN.mods[m.id];
    o.g.visible = !S.modTaken.has(m.id);
    if(!o.g.visible) continue;
    o.spin.rotation.y = t*1.6 + m.id;
    o.spin.rotation.x = Math.sin(t + m.id)*0.3;
    o.g.position.y = o.baseY + Math.sin(t*2.2 + m.id)*0.2;
  }
  // gates
  for(const gt of Mtn.gates){
    setGateState(gt.id, S.gateMissed.has(gt.id) ? 2 : (S.gateDone.has(gt.id) ? 1 : 0));
  }
  if(SCN.boostTex) SCN.boostTex.offset.y = -(t*1.6)%1;
  Mtn.golden.forEach((b, i) => {
    const o = SCN.golden[i];
    o.g.visible = !S.taken.has('g' + b.id);
    if(!o.g.visible) return;
    o.g.position.y = o.y + Math.sin(t*2.4 + i)*0.15;
    o.m.rotation.y = t*2.2;
    o.halo.scale.setScalar(3.2 + Math.sin(t*5 + i)*0.5);
    o.halo.material.opacity = S.golden.has(b.id) ? 0.35 : 1;          // found it before: dimmer
  });
  const ng = S.nextGate, mk = SCN.gateMark;
  mk.visible = !!ng && !S.finished;
  if(ng){
    mk.position.set(ng.cx, terrainAt(Mtn.G, ng.cx, ng.cz) + 4.1 + Math.abs(Math.sin(t*4))*0.7, ng.cz);
    mk.rotation.y = t*2;
  }
  updateLifts(t);
  for(const fl of SCN.flags){
    const p = fl.geometry.attributes.position;
    for(let i = 0; i < p.count; i++){
      const x0 = (i%9)/8;
      p.setZ(i, Math.sin(t*5 - x0*4)*0.25*x0);
    }
    p.needsUpdate = true;
  }
  // spray
  const sp = SCN.spray;
  for(let i = 0; i < SPRAY_N; i++){
    if(sp.life[i] <= 0) continue;
    sp.life[i] -= dt;
    if(sp.life[i] <= 0){ sp.pos[i*3 + 1] = -9999; continue; }
    sp.vel[i*3 + 1] -= 6*dt;
    sp.pos[i*3] += sp.vel[i*3]*dt; sp.pos[i*3 + 1] += sp.vel[i*3 + 1]*dt; sp.pos[i*3 + 2] += sp.vel[i*3 + 2]*dt;
  }
  sp.geo.attributes.position.needsUpdate = true;
  const kz = SCN.sparks;
  for(let i = 0; i < SPARK_N; i++){
    if(kz.life[i] <= 0) continue;
    kz.life[i] -= dt;
    if(kz.life[i] <= 0){ kz.pos[i*3 + 1] = -9999; continue; }
    kz.vel[i*3 + 1] -= 4*dt;
    kz.pos[i*3] += kz.vel[i*3]*dt; kz.pos[i*3 + 1] += kz.vel[i*3 + 1]*dt; kz.pos[i*3 + 2] += kz.vel[i*3 + 2]*dt;
  }
  kz.geo.attributes.position.needsUpdate = true;
  kz.geo.attributes.color.needsUpdate = true;
  for(const s of SCN.sprites){
    if(s.life <= 0) continue;
    s.life -= dt;
    s.sp.position.y += s.vy*dt;
    s.sp.material.opacity = clamp(s.life/s.max*1.6, 0, 1);
    if(s.life <= 0) s.sp.visible = false;
  }
  for(const f of SCN.flyers){
    if(!f.on) continue;
    f.t += dt*3;
    if(f.t >= 1){ f.on = false; f.m.visible = false; continue; }
    f.m.position.lerpVectors(f.from, dogPos, f.t);
    f.m.position.y += Math.sin(f.t*Math.PI)*2;
    f.m.rotation.y += dt*12;
  }
  // blob shadows under pup and skier
  const bodies = [S.dog, S.skier];
  bodies.forEach((b, i) => {
    const bl = SCN.blobs[i];
    const gy = groundAt(Mtn, b.x, b.z);
    const hgt = Math.max(0, b.y - gy);
    const sc = (i === 0 ? 1.1*S.size : 1.5)*(1 + hgt*0.15);
    bl.visible = i === 0 || S.mode !== 'solo';
    bl.position.set(b.x, gy + 0.04, b.z);
    bl.scale.set(sc, sc*(i === 1 ? 1.4 : 1), 1);
    bl.rotation.z = -b.yaw;
    bl.material.opacity = clamp(1 - hgt*0.25, 0.25, 1);
  });
  // the drop-off beacon over the wagon
  const B = SCN.beacon;
  if(B){
    const at = dropOff(S);
    B.g.visible = !!at;
    if(at){
      B.g.position.set(at.x, at.y, at.z);
      B.col.material.opacity = (0.16 + Math.sin(t*3)*0.07)*clamp((Math.hypot(at.x - dogPos.x, at.z - dogPos.z) - 14)/50, 0.12, 1);     // a beacon from afar, not a wall up close
      B.gift.position.y = 12 + Math.sin(t*2)*0.6;
      B.label.position.y = 16.5;
    }
  }
  // the sun (and its shadow camera) follow the action
  sunTarget.position.set(dogPos.x, dogPos.y, dogPos.z);
  sun.position.set(dogPos.x - 50, dogPos.y + 30, dogPos.z + 34);
  SCN.dome.position.copy(camPos);
  // the far peaks sink with you as the endless valley goes down past where they stood
  SCN.far.position.set(camPos.x, Math.min(0, camPos.y + HILL.drop - 20 - 190*clamp((-camPos.y - HILL.drop)/150, 0, 1)), camPos.z);
  SCN.skirtFront.visible = camPos.z < 440;
}

function buildScene(Mtn){
  SCN.root = new THREE.Group();
  scene.add(SCN.root);
  buildSky();
  buildTerrain(Mtn);
  buildScatter(Mtn);
  buildGates(Mtn);
  buildArches(Mtn);
  buildLodges(Mtn);
  buildLifts(Mtn);
  buildRamps(Mtn);
  buildPipe(Mtn);
  buildBeacon();
  buildPickups(Mtn);
  buildHazards(Mtn);
  buildGolden(Mtn);
  buildFx();
  buildSparks();
  return SCN;
}

export { mergeGeos, mt, privateToon, rampMesh, draped, modBox, SNOW_TILE, buildScene, updateScene, emitSpray, emitSparks, floatSprite, flyBone, textTexture, SCN };
