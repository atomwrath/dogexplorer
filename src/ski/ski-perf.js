/* Not drawing what can't be seen. The mountain is one big scene (the village and the railway are in it
   while you're still at the summit), and three.js only skips what's off to the side: not what's lost
   in the fog, or a lantern a kilometre away that would come out as half a pixel. Those are taken off
   the camera's layer here, which leaves `visible` for the game to use as it likes. The same small
   slice of the scene is looked at every frame, so that no one frame costs more than the next, and all
   of it only when the camera has jumped. */
import { scene, camera } from '../core/render.js';

const CULL = { todo: [], x: 1e9, z: 1e9 };
const A_FRAME = 320;             // things looked at per frame: all of them, every fifth of a second or so
const TINY = 0.0022, _cv = new THREE.Vector3();
function cullOne(o){
  const g = o.geometry;
  if(!g.boundingSphere) g.computeBoundingSphere();
  const b = g.boundingSphere, r = b.radius*o.matrixWorld.getMaxScaleOnAxis();
  if(!(r < 60)) return;                                  // the big shapes stay: that's the view
  const d = _cv.copy(b.center).applyMatrix4(o.matrixWorld).distanceTo(camera.position);
  // (a bit more to go than to come back, so nothing sits on the line and flickers)
  const m = (o.layers.mask & 1) ? 1.08 : 1;
  if(d - r > scene.fog.far*m || r*m < d*TINY) o.layers.disable(0); else o.layers.enable(0);
}
/* walks the scene a bit at a time, picking up where it left off */
function cullFar(){
  const c = camera.position, T = CULL.todo, jumped = Math.hypot(c.x - CULL.x, c.z - CULL.z) > 25;
  CULL.x = c.x; CULL.z = c.z;
  if(jumped){ scene.updateMatrixWorld(); T.length = 0; }
  if(!T.length) T.push(scene);
  for(let n = jumped ? 1e6 : A_FRAME; n > 0 && T.length; n--){
    const o = T.pop(), kids = o.children;
    for(let i = 0; i < kids.length; i++) T.push(kids[i]);
    if(o.isMesh && o.frustumCulled && !o.isInstancedMesh) cullOne(o);
  }
}

export { cullFar };
