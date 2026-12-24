/* Draws the endless valley: one group per chunk endless.js has planned -- its square of
   terrain, its trees and rocks (instanced from the same kit the mountain uses), log jumps,
   ice, boost pads, treats and power-ups -- built as the chunk appears and disposed of when
   the plan drops it. Geometry and materials that every chunk shares belong to SCN.kit and
   are never disposed here. */
import { clamp, lerp } from '../core/math.js';
import { SKI, END, TRAIN } from './tuning.js';
import { terrainAt, groundAt, runCoords, endCentre, endLine, END_Z0 } from './terrain.js';
import { SCN, rampMesh, draped, modBox, SNOW_TILE } from './ski-scene.js';
import { trackMesh, cabinMesh } from './ski-train.js';

const EV_HALF = 228;                          // m of valley drawn either side of its centre
const ESC = { root: null, map: new Map(), version: -1 };
const _em = new THREE.Matrix4(), _eq = new THREE.Quaternion(), _ep = new THREE.Vector3(), _es = new THREE.Vector3(), _ee = new THREE.Euler(), _ec = new THREE.Color();

function chunkTerrain(M, C){
  const cell = SKI.cell, mid = endCentre((C.z0 + C.z1)/2 - END_Z0);
  const i0 = Math.floor((mid - EV_HALF)/cell), n = Math.round(2*EV_HALF/cell), j0 = Math.round(C.z0/cell), m = Math.round((C.z1 - C.z0)/cell);
  const W = n + 1, N = W*(m + 1), pos = new Float32Array(N*3), nor = new Float32Array(N*3), col = new Float32Array(N*3), uv = new Float32Array(N*2);
  for(let j = 0; j <= m; j++) for(let i = 0; i <= n; i++){
    const k = j*W + i, x = (i0 + i)*cell, z = (j0 + j)*cell, h = terrainAt(M.G, x, z);
    pos[k*3] = x; pos[k*3 + 1] = h; pos[k*3 + 2] = z;
    uv[k*2] = x/SNOW_TILE; uv[k*2 + 1] = z/SNOW_TILE;
    const gx = (terrainAt(M.G, x + cell, z) - terrainAt(M.G, x - cell, z))/(2*cell), gz = (terrainAt(M.G, x, z + cell) - terrainAt(M.G, x, z - cell))/(2*cell);
    const L = Math.sqrt(1 + gx*gx + gz*gz);
    nor[k*3] = -gx/L; nor[k*3 + 1] = 1/L; nor[k*3 + 2] = -gz/L;
    // brightest down the line, blue on the valley sides, a faint violet: it isn't your mountain any more
    const rc = runCoords(END, x, z), out = rc.dist - rc.half, line = 1 - clamp((Math.abs(rc.lat - endLine(rc.s)) - 4)/7, 0, 1);
    const g = clamp(1 - (out + 3)/9, 0, 1)*0.45 + line*0.55;
    col[k*3] = lerp(0.67, 0.99, g); col[k*3 + 1] = lerp(0.72, 0.99, g); col[k*3 + 2] = lerp(0.92, 1, g);
  }
  const idx = new Uint32Array(n*m*6);
  let q = 0;
  for(let j = 0; j < m; j++) for(let i = 0; i < n; i++){
    const a = j*W + i, b = a + 1, c = a + W, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = c; idx[q++] = d; idx[q++] = b;      // terrain.js's diagonal
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mesh = new THREE.Mesh(geo, SCN.terrain.material);
  mesh.receiveShadow = true;
  return mesh;
}

function buildEndChunk(M, C){
  const g = new THREE.Group(), own = [];
  const add = mesh => { g.add(mesh); own.push(mesh.geometry); return mesh; };
  add(chunkTerrain(M, C));
  if(C.z0 < TRAIN.end) add(trackMesh(M, C.z0, C.z1));
  if(C.cabin) g.add(cabinMesh(M, C.cabin));
  for(const part of SCN.kit){
    const list = C.obstacles.filter(o => o.kind === part.kind);
    if(!list.length) continue;
    const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
    im.frustumCulled = false; im.castShadow = !!part.cast;
    list.forEach((o, i) => { part.place(o, _em); im.setMatrixAt(i, _em); if(part.color){ part.color(o, _ec); im.setColorAt(i, _ec); } });
    g.add(im);
  }
  for(const r of C.ramps) add(rampMesh(M, r));
  for(const p of C.ice){ const m = add(new THREE.Mesh(draped(M, p, p.rl, p.rw, 12, 6, 0.05), SCN.iceMat)); m.renderOrder = 1; }
  for(const b of C.boosts){ const m = add(new THREE.Mesh(draped(M, b, b.len/2, b.wid/2, 6, 4, 0.07), SCN.boostMat)); m.renderOrder = 1; }
  const treats = new THREE.InstancedMesh(SCN.boneGeo, SCN.boneMat, Math.max(1, C.treats.length));
  treats.frustumCulled = false; treats.count = C.treats.length;
  g.add(treats);
  const ty = C.treats.map(t => groundAt(M, t.x, t.z) + 0.8);
  const mods = C.mods.map(m => { const o = modBox(m.kind); o.g.position.set(m.x, groundAt(M, m.x, m.z) + 1.1, m.z); g.add(o.g); return Object.assign(o, { id: m.id, y: o.g.position.y }); });
  ESC.root.add(g);
  return { C, g, own, treats, ty, mods };
}
function dropEndChunk(o){
  ESC.root.remove(o.g);
  for(const q of o.own) q.dispose();
}

/* once a frame: match the drawn chunks to the planned ones, and animate what's in them */
function updateEndless(S, t){
  const M = S.M;
  if(!ESC.root){ ESC.root = new THREE.Group(); SCN.root.add(ESC.root); }
  if(ESC.version !== M.end.version){
    ESC.version = M.end.version;
    for(const [n, o] of ESC.map) if(M.end.chunks.get(n) !== o.C){ dropEndChunk(o); ESC.map.delete(n); }
    for(const [n, C] of M.end.chunks) if(!ESC.map.has(n)) ESC.map.set(n, buildEndChunk(M, C));
  }
  for(const o of ESC.map.values()){
    o.C.treats.forEach((tr, i) => {
      const k = S.taken.has(tr.id) ? 0 : 1.6;
      _eq.setFromEuler(_ee.set(0, t*2 + i, 0.4));
      o.treats.setMatrixAt(i, _em.compose(_ep.set(tr.x, o.ty[i] + Math.sin(t*3 + i)*0.15, tr.z), _eq, _es.set(k, k, k)));
    });
    o.treats.instanceMatrix.needsUpdate = true;
    for(const m of o.mods){
      m.g.visible = !S.modTaken.has(m.id);
      m.spin.rotation.y = t*1.6; m.spin.rotation.x = Math.sin(t)*0.3;
      m.g.position.y = m.y + Math.sin(t*2.2)*0.2;
    }
  }
}

export { updateEndless };
