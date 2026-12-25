/* Pup Slopes: every number that shapes the mountain and the physics, in one place.
   Units are METRES, SECONDS, KILOGRAMS and NEWTONS throughout -- the ski sim is metric so
   that grades, speeds and leash forces can be reasoned about with real-world intuition
   (a 30% grade, a 10 m/s dog, a 300 N tug). The shared dog rig is not metric, so it is
   scaled once at build time by SKI_DOG_SCALE (see pup-rig.js), never inside the physics.

   Pure data: no THREE, no DOM. tools/smoke-ski.mjs imports this directly under node. */

const SKI = {
  // ---------------------------------------------------------------- mountain shape
  plateauR: 72,          // flat summit practice area
  runEnd: 880,           // radius where the mountain has run out into the valley flats
  finishZ: 905,          // every trail finishes on this line, at the base village (x = SIDES[].finishX)
  worldR: 1010,          // fenced edge of the map
  cell: 6,               // terrain grid spacing (physics samples the SAME triangles the mesh draws)
  // ---------------------------------------------------------------- physics
  g: 9.81,
  substeps: 3,
  skierMass: 80,
  dogMass: 28,
  mu: 0.045,             // groomed snow
  muPlow: 0.32,          // extra friction while the skier snowplows (after a bark)
  muTumble: 0.55,
  drag: 0.0052,          // a = drag * v^2  -> ~13 m/s terminal on green, ~25 on black
  edgeGrip: 7.0,         // 1/s: how hard the skis kill sideways slip
  looseGrip: 1.6,
  maxSkierSpeed: 31,
  // ---------------------------------------------------------------- leash
  leashLen: 6.0,
  leashK: 950,           // N/m above full length
  leashC: 130,           // N*s/m damping while stretching
  bungeeLen: 8.0, bungeeK: 360, bungeeC: 60,
  steerRate: 3.4,        // rad/s the skier swings toward a taut leash at full tension
  steerTension: 220,     // N for full steering authority
  unhookHold: 0.42,      // s of hard pulling-the-dog before the clip lets go
  reclipDist: 1.8,       // m: how close the pup has to get to clip back on / lick
  // ---------------------------------------------------------------- crash timings
  looseCrashMin: 1.0, looseCrashMax: 2.6,
  tumbleTime: 1.7,
  lickTime: 1.9,
  getupTime: 1.0,
  crashSpeed: 5.5,       // hitting a tree or rock faster than this means a tumble
  hardLanding: 19,       // m/s INTO the landing slope (along its normal) that ends in a tumble
  // ---------------------------------------------------------------- dog
  dogTau: 0.13,          // s to close a speed gap when unconstrained
  dogCoast: 0.24,        // s to come to a stop after forward is let go
  dogFree: 1.5,          // quicker off the mark, and quicker to stop, with nothing tugging on the leash
  dogGrip: 14,           // 1/s: how hard the paws kill sideways slide -- the pup goes where it points
  dogPull: 1.2,          // paws dug in: how much of its strength reaches the snow
  // ---------------------------------------------------------------- ice
  iceTau: 1.7,           // s to change speed on ice, paws scrabbling
  iceGrip: 0.35,         // 1/s of sideways grip the pup has left
  iceForce: 0.3,         // fraction of its pull
  iceEdge: 0.1,          // fraction of the skis' edge grip
  iceMu: 0.2,            // fraction of the snow's friction
  // ---------------------------------------------------------------- air
  rampPop: 0.3,          // extra launch off a kicker, as a fraction of the ramp's own throw
  jumpPop: 0.45,         // ...and this much more if the pup jumps off the ramp too
  // ---------------------------------------------------------------- solo: just the pup
  soloRun: 1.18,         // nothing to pull
  soloSlope: 1.5,        // how much the slope helps or hinders (0.9 with a load on)
  soloBonk: 7.5,         // m/s into something solid that sends the pup rolling
  muPowder: 0.02,        // extra friction in the soft snow off the trails
  // ---------------------------------------------------------------- the skier's own caution
  checkGap: 4.2,         // m behind the pup at which a skier who is catching it up starts to brake
  checkMu: 0.42,         // how hard, at SIDES[].assist = 1
  // ---------------------------------------------------------------- boost pads
  boostTime: 1.7, boostRun: 1.45, boostPush: 7, boostTop: 18,
  // riding an empty sled
  boardReach: 6.6,       // m: jump within a leash-length of the empty sled and you leap onto it
  /* Holding forward: a shove to get going, then the pup's aboard with its head down and the hill
     does the rest, on waxed runners. Let go and it glides, but gets no faster. */
  rideMu: 0.3, rideDrag: 0.42, rideGlide: 1.5, rideGrip: 7.5, rideTurnCap: 19,
  rideSteer: 2.2,        // rad/s of lean-steering at a standstill (less at speed)
  push: 8, pushTop: 13,    // m/s2 the pup shoves the sled along with while you hold forward, fading out by this speed
  rideBrake: 0.55,       // extra friction while the pup drags its paws (down)
  hopSide: 4.5,          // m/s sideways when you steer during a hop off
  hopFwd: 4,             // m/s ahead when you hold forward instead (back: the sled goes on without you)
  dogJumpV: 5.6,         // m/s takeoff: ~1.6 m apex, clears rocks, snowmen and the skier
  sprintMul: 1.38,
  staminaMax: 4.5,       // s of sprint
  staminaRegen: 0.55,    // per s
  boneCharge: 0.7,       // s of sprint in every bone (a golden one, or a caught animal, fills it up)
  barkCooldown: 3.2,
  plowTime: 1.5,
  // ---------------------------------------------------------------- modifiers
  modTime: 10,
};

/* The five trails. Each starts at a gate in the summit fence (`theta`: the bearing it leaves
   on, forward = (sin t, cos t) in (x, z), so the FRONT of the mountain is +z) and every one
   ENDS at the same place, side by side at the base village by the chairlift. `path` is
   where it goes, as [radius from the summit (m), bearing (degrees)] knots; terrain.js runs a
   smooth curve through them. Because every trail loses the same height, the length of its
   path IS its difficulty: the black goes straight down, the blues and the green wrap round
   the mountain and cross it, and each other, on the way.

   `features` is what you meet on the way down, in order, spread along the trail (terrain.js
   planFeatures finds clear stretches for them): N a narrow chute between walls of trees,
   I a wide bowl with an island of forest in the middle to go one side of or the other,
   U an uphill the pup has to haul you over. `assist` is how
   sensibly the skier brakes when about to overtake the pup. `half` is the half-width of the flat, groomed (or, in the backcountry, merely tree-free) corridor. */
const SIDES = [
  { key:'green', name:'Bunny Hollow',  short:'Green', color:'#2fae5a', sym:'●', theta:-75*Math.PI/180, finishX:0,
    path:[[72,-75],[180,-72],[300,-45],[420,-10],[520,15],[620,31],[715,26],[800,9],[845,0]],
    assist:1, gateGap:54, gateWidth:7.6, rate:0.45, par:135, obst:0.25, half:16,
    fauna:['rabbit','rabbit','squirrel'], wolves:0, ramps:{ n:5, h:1.25 }, ice:3, features:'UINUINU' },
  { key:'blueW', name:'Squirrel Bowl', short:'Blue', color:'#2f7fd8', sym:'■', theta:50*Math.PI/180, finishX:-34,
    path:[[72,50],[200,64],[340,60],[440,43],[520,22],[610,1],[700,-9],[800,-6],[845,-2.3]],
    assist:0.75, gateGap:48, gateWidth:7, rate:0.9, par:112, obst:0.5, half:15,
    fauna:['squirrel','squirrel','rabbit'], wolves:0, ramps:{ n:9, h:2.3, wid:5.6 }, boarders:3, ice:5, features:'NUINUI' },
  { key:'black', name:"Wolf's Drop",   short:'Black', color:'#1b1b1f', sym:'◆', theta:2*Math.PI/180, finishX:34,
    path:[[72,2],[180,5],[300,-1],[420,4],[540,0],[660,4],[780,1],[845,2.3]],
    assist:0.4, gateGap:44, gateWidth:5.2, rate:1.6, par:70, obst:1.0, half:16,
    fauna:['deer','rabbit'], wolves:3, ramps:{ n:6, h:1.9 }, ice:7, features:'NIUNI' },
  { key:'blueE', name:'Pinecone Ridge',short:'Blue', color:'#2f7fd8', sym:'■', theta:-38*Math.PI/180, finishX:-68,
    path:[[72,-38],[180,-50],[270,-68],[380,-80],[520,-66],[650,-43],[770,-18],[845,-4.6]],
    assist:0.75, gateGap:48, gateWidth:7, rate:0.9, par:128, obst:0.55, half:15,
    fauna:['deer','deer','squirrel'], wolves:0, ramps:{ n:6, h:1.7 }, ice:5, features:'NUINUINU' },
  { key:'back', name:'Bigfoot Backcountry', short:'Backcountry', color:'#c2571a', sym:'▲', theta:Math.PI, finishX:68, wild:true,
    path:[[72,180],[190,170],[320,153],[440,130],[560,103],[670,75],[770,46],[845,4.6]],
    assist:0.65, gateGap:0, gateWidth:0, rate:0.9, par:185, obst:1.0, half:10,
    fauna:['deer','rabbit','deer'], wolves:0, bigfoots:3, ramps:{ n:7, h:2.0, log:true }, ice:4, features:'NUINIUNINU' },
  /* Not a trail down the mountain: what lies below the village if you ski on past the finish.
     An endless wild valley, made up as you go (terrain.js END_*, endless.js), with a Bigfoot
     every `bigGap0` metres to begin with and closer and closer together after that. */
  { key:'end', name:'The Endless', short:'No way back', color:'#8a3fd0', sym:'∞', theta:0, finishX:0, wild:true, endless:true,
    path:[], features:'', assist:0.6, gateGap:0, gateWidth:0, rate:1, par:0, obst:1.0, half:17,
    fauna:['deer','rabbit','squirrel'], wolves:0, bigfoots:0, ramps:{ n:0, h:2.1, log:true }, ice:0 },
];
/* the real trails, without the endless valley (which is always last, so indices match SIDES) */
const TRAILS = SIDES.filter(sd => !sd.endless), END = SIDES.length - 1;
/* The village: past the finish line you either go out through the exit gate to the lift, or
   through the other one and keep going. */
const VILLAGE = { exit: { x: 92, z: 942, w: 24, d: 26 }, endless: { x: -22, z: 990, w: 40 } };
/* The chairlift (lift.js): its bottom station stands where you ski out of the village, its top
   one just inside the summit fence. Heights are of the cable; a chair hangs `hang` below it. */
const LIFT = { bottom: { x: 92, z: 966 }, top: { x: 22, z: 60 }, gauge: 1.8, stationH: 3.1, towerH: 9.4, hang: 2.2,
  ride: 32, ramp: 4,             // s for the trip, and to get up to speed and slow down again
  board: 3, off: 5, turn: 0.1 }; // m from each end where you get on and off; which way the pup sets off

/* The skiers pottering about the summit (summit.js). `hear`: how far off a bark stops one;
   `patience`: how long they then wait for the pup to come over. */
const FOLK = { jackets: ['#e2453f', '#2f7fd8', '#ffb020', '#2fae5a', '#a259ff'], r0: 17, r1: 60, hear: 17, patience: 11 };
/* The railway (train.js). The line comes out of the village between the finish arches and runs
   down the endless valley `off` metres to one side of its middle. Car lengths are along the
   train from the BACK: the open platform you ride on, the snowballs, the presents, the coal, the
   engine. */
const TRAIN = { x: 17, start: 920, rear: 931, off: 38,
  len: 37, perch: 3.4, snowAt: 10.3, wagonAt: 19.2, tenderAt: 26.3, engineAt: 32.4, deck: 1.25,
  walk: [0.7, 27.2],             // how far along it the pup can go: the back rail to the top of the coal
  tank: { x: 24.2, z: 964 },     // the water tower
  reach: 7,                      // m from the back at which a jump gets you aboard
  load: 6.5,                     // m from its wagon at which a present, or a skier, is taken aboard
  accel: 1.6, top: 14, brake: 1.5,
  home: 3220,                    // the orphanage: its front door is level with this z
  end: 3262 };                   // where the rails stop
TRAIN.stopZ = TRAIN.home - TRAIN.wagonAt;
/* Defending the train (mission.js). It leaves once `need` presents and a skier are aboard.
   Gaps (s) between Bigfoots and how many at once run from the first number to the second over
   the journey, about two and three quarter minutes. */
const MISSION = { need: 8, crew: 2,
  // aiming: rad/s with the pad or the keys (a shade slower right on somebody), and how far up and down
  turn: 3.3, tip: 1.9, tipMin: -0.95, tipMax: 0.35, steady: 0.72,
  eye: { back: 3.5, up: 2.9, side: 0.95 },                       // m: where you look from, over the skiers' shoulders
  // throwing: s between one skier's snowballs, m/s; there's a wagon full of them, so no running out
  reload: 0.45, gap: 0.16, ballV: 35, g: 13, range: 66, fat: 1.15, // (fat: how wide a Bigfoot counts as, of his shoulders)
  spread: 0.005, heat: 0.003,    // rad: how true they throw, and how much worse for hurrying
  // the pup on guard: m/s strolling and running, how close it has to get (m), and s between barks that count
  stroll: 2.4, trot: 7.6, shake: 3.4, shakeCd: 7, yap: 0.45,
  wary: 3,                       // s after getting up that a skier's ready for the next one, and ducks it
  down: 3, dig: 2.6, digR: 2.4,  // s a skier's out for when hit, and how much quicker with the pup digging them out
  drag: 0.15, crawl: 0.4,        // of the train's speed, for each one hanging on; and it never quite stops
  hang: 8, shimmy: 2.2,          // s he hangs there before he starts along the side to the presents, and m/s
  rummage: 1.6, windup: 1.2, pitchGap: [3, 5],
  away: 42, loot: 4.4,           // m he has to get away with a present, and m/s with his arms full
  first: 5, gap0: 3.7, gap1: 1.55, max0: 4, max1: 11, calm: 150, sly: 0.6,
  rushes: [[0.25, 4], [0.5, 6], [0.78, 8]],      // [how far along, how many]: a gang all at once
  /* Having a hard time? `ease` (0..1) goes up with every present stolen, lost, and every skier
     knocked down, and eases off again while things go well: fewer of them, further apart, slower. */
  easeStolen: 0.12, easeLost: 0.24, easeDown: 0.05, easeSaved: -0.06, easeOff: 0.004, easeFewer: 6, easeGap: 1.5, easeSlow: 0.22,
  /* ...and going too well? `bold` (0..1) fills up over `boldIn` seconds with nothing stolen: more of
     them, closer together, quicker, and quicker at grabbing. One getting his hands on a present calms them down. */
  boldIn: 40, boldMore: 4, boldGap: 0.38, boldFast: 0.22, boldGrab: 0.45,
  par: 190, onTime: 500,
  perGift: 250, perHit: 40, perSave: 80, perfect: 1000, ally: 500 };

/* For trying the train out: a little control box, hidden in a clump of trees beside the line. Nose
   up to it and every empty place in the wagon gets a box of something the orphanage could really
   do with, and there are two skiers in the snowballs. The presents stay up on the mountain. */
const SECRET = { x: 37, z: 951, r: 1.9, trees: 15, ring: [3.2, 9.5] };

const SUPPLIES = [
  { n: 'SOCKS', e: '🧦', k: 'sock', c: '#e2453f' }, { n: 'RAMEN', e: '🍜', k: 'cup', c: '#ff8f2d' }, { n: 'TOOTHPASTE', e: '🪥', k: 'tube', c: '#2f9be8' },
  { n: 'TOILET PAPER', e: '🧻', k: 'roll', c: '#ffffff' }, { n: 'UNDERWEAR', e: '🩲', k: 'fold', c: '#7fb4ff' }, { n: 'CANNED BEANS', e: '🥫', k: 'can', c: '#c8322f' },
  { n: 'ODD SOCKS', e: '🧦', k: 'sock', c: '#7a5af0' }, { n: 'SOAP', e: '🧼', k: 'bar', c: '#ff9be0' }, { n: 'DUCT TAPE', e: '🩹', k: 'tape', c: '#8d98a8' },
  { n: 'MORE RAMEN', e: '🍜', k: 'cup', c: '#e2453f' }, { n: 'DEODORANT', e: '🌸', k: 'can', c: '#35b36a' }, { n: 'BATTERIES', e: '🔋', k: 'can', c: '#e0a030' },
  { n: 'SPORKS', e: '🍴', k: 'stick', c: '#dfe6ee' }, { n: 'BROCCOLI', e: '🥦', k: 'broc', c: '#2f8a4a' }, { n: 'EAR PLUGS', e: '👂', k: 'plug', c: '#ffb020' },
];

/* The mountain itself. Every bearing loses `drop` metres from the summit to the valley; the
   front face does it in steps (grade breakpoints by distance from the plateau, scaled to fit),
   the flanks steadily, and the back steeply at first and then gently, standing `backHigh`
   metres above the front at the bottom so the backcountry trail still runs DOWNhill all the
   way round to the village. */
const HILL = {
  drop: 232, backHigh: 82, runLen: 790,
  front: [[0,0.16],[25,0.40],[130,0.24],[165,0.50],[325,0.16],[352,-0.06],[376,0.14],[410,0.46],[495,0.16],[560,0.50],[680,0.24],[725,0.18],[775,0.10]],
  flank: [[0,0.16],[60,0.24],[300,0.28],[480,0.34],[740,0.26]],
  back:  [[0,0.14],[30,0.40],[200,0.30],[330,0.20],[480,0.16]],
};

/* Pickups that change the rules for a while. `icon` is drawn onto the floating box. */
const MODS = {
  zoomies: { label:'Zoomies',      icon:'⚡', color:'#ffd23f', tip:'Pup runs faster and pulls harder' },
  wax:     { label:'Super Wax',    icon:'🧈', color:'#ff9f40', tip:'Slippery skis: faster, double points' },
  bungee:  { label:'Bungee Leash', icon:'🪢', color:'#c86bff', tip:'Stretchy leash that can\'t unclip' },
  magnet:  { label:'Treat Magnet', icon:'🧲', color:'#ff5a6e', tip:'Treats fly to your pup' },
  helmet:  { label:'Crash Helmet', icon:'⛑️', color:'#4fd1c5', tip:'Bounce off obstacles without falling' },
};
const MOD_KEYS = Object.keys(MODS);

/* Wildlife. Every trail has its locals; wolves ONLY on Wolf's Drop (`wolves`: the most you
   can meet on one straight run down it -- each descent rolls 1..that many, placed along the
   trail by distance, not time, so a fast run doesn't dodge them and a slow one doesn't get
   swarmed) and Bigfoot only in the backcountry (`bigfoots`, the same way).

   A spooked critter runs DOWN THE TRAIL, threading the next two or three slalom gates, then
   darts off into the trees -- so chasing one is also the best line. Chasing gives the pup a
   TURBO (`turbo` x run speed). `flee` is how close the pup gets before it bolts; it keeps
   just ahead of the team's own pace up to `top`, and a sprinting pup is faster than that. */
const WILD = {
  rabbit:   { label:'Rabbit',   icon:'🐇', speed:8.5, top:13, flee:15, pts:150, turbo:1.25, catchR:1.5, scale:0.8 },
  squirrel: { label:'Squirrel', icon:'🐿️', speed:8, top:12.5, flee:13, pts:120, turbo:1.2,  catchR:1.4, scale:0.95, treeRun:true },
  deer:     { label:'Deer',     icon:'🦌', speed:10.5, top:16.5, flee:24, pts:300, turbo:1.45, catchR:2.0, scale:0.5 },
  wolf:     { label:'Wolf',     icon:'🐺', speed:13.5, scale:0.806 },
  bigfoot:  { label:'Bigfoot',  icon:'🦶', scale:1 },
  summit:   ['rabbit'],
  maxNear: 1,                  // critters (not wolves) about at once: one chase at a time
  /* The head start: for this long (s) a spooked critter is simply faster than you, whatever you
     do, and holds `leadGap` metres. Then it tires, and drops back at `tire` of your speed. */
  lead: [3.6, 5], leadGap: 13, tire: 0.72,
  spawnEvery: 7,               // s between attempts to add one
  wolfGrab: 1.1,               // s a wolf hangs on the leash before the skier goes down
  wolfReach: 1.5,              // m from the leash line that counts as grabbing it
  scarePts: 200,
  teaseNear: 9, teaseFar: 18,  // m: fleeing critters go flat out inside near, wait for you past far
  // Bigfoot: the backcountry only, SIDES[].bigfoots at most per descent, placed by distance
  bigGap: 330,                 // m of trail between one Bigfoot and the next
  bigNotice: 48,               // m: he stops lurking and charges
  bigSpeed: 12, bigTop: 17, bigTurn: 2.2,  // m/s: he gains on a cruising team, not on a sprinting or boosted one; turns like a fridge
  // ...and in the endless valley: the nth one waits this much further on, down to a floor
  endFirst: 170, endGap0: 270, endShrink: 0.86, endGapMin: 50, endMaxAtOnce: 5,
  bigReach: 1.7, bigChase: 10, bigStun: 1.4,
  homeChance: 0.35, home: { x: 84, z: 927 },      // how likely each toss in the endless valley is to be the one all the way back, and where that lands: in front of the lift
  bigSwingT: 2.4, bigSpin: 11, bigTossPeak: 16,
  /* ...and he throws snowballs. He slows down to do it and raises an arm first, and a ring on the
     snow shows where it's coming down, so it can be dodged; or a bark spoils his aim. */
  ballGap: [2.8, 4.8], ballWind: 0.7, ballNear: 9, ballFar: 42, ballV: 17, ballHit: 1.25,
  // with your skier or sled off the leash he stands off and gloats instead of trampling them
  tauntFor: 11, tauntOff: 11, tauntBack: 2.6,
};

const POINTS = { gate:100, mod:40, air:60, crash:-150, streakEvery:5, golden:250, ownTrail:1.5, comboMax:5, powder:25, powderEvery:25, endEvery:10 };
/* Anyone can get down a mountain on their own. Bringing something with you is worth more. */
const LOAD_MULT = { solo: 1, ski: 1.5, sled: 1.5 };
/* The combo. Gates, tricks, tags and close calls all build `streak`; every five of them is
   another multiple on everything you score. A wipeout or a missed gate starts it over. */
function comboOf(run){ return run ? Math.min(POINTS.comboMax, 1 + Math.floor(run.streak/POINTS.streakEvery)) : 1; }

/* Tricks: JUMP while the skier is in the air throws one. `dur` has to fit in the air that's
   left -- still upside-down when the snow arrives and it's a wipeout. */
const TRICKS = [
  { id:'daffy', label:'DAFFY',     dur:0.42, pts:80 },
  { id:'spin',  label:'360',       dur:0.55, pts:120 },
  { id:'back',  label:'BACKFLIP',  dur:0.72, pts:180 },
  { id:'front', label:'FRONTFLIP', dur:0.72, pts:180 },
  { id:'spin7', label:'720!',      dur:0.95, pts:280 },
];

/* Dog handling from the creator's `size` param -- the same 0..1 normalisation the rest of
   the suite uses (dog/stats.js), so a pup feels like itself here: a big dog is a strong,
   fast puller with a wider turn; a little one is nimble and needs help on the steeps. */
function pupHandling(size){
  const n = Math.min(1, Math.max(0, (size - 0.55)/1.05));
  return {
    n,
    run:   8.6 + 2.2*n,            // m/s cruising
    turn:  2.75 - 0.6*n,           // rad/s at full lock
    force: 380 + 420*n,            // N of pull the pup can make
    unhook: 0.8*(380 + 420*n),     // N of being-pulled the clip can stand
  };
}

/* ------------------------------------------------------------------ present delivery
   Three presents for each trail, each on its own pallet by that trail's start gate, and
   there are only ever those fifteen: once one is in the train's wagon its pallet stays empty
   until the train has gone. Weight and size are the handling: a heavy present is momentum -- it
   outruns the pup on the steeps and won't turn -- and a big one is tall, so it tips over in
   a hard, fast turn. Fragile ones take double damage. `value` is what a perfect delivery
   is worth before the condition and time bonuses. Size: S 0.5 m, M 0.8, L 1.15, XL 1.5. */
const PRESENTS = {
  green: [
    { id:'teddy',   name:'Teddy Bear',    icon:'🧸', kg:4,  size:0.5,  wrap:'#e2453f', ribbon:'#ffd23f', value:300 },
    { id:'mittens', name:'Cosy Mittens',  icon:'🧤', kg:2,  size:0.5,  wrap:'#2fae5a', ribbon:'#ffffff', value:250 },
    { id:'game',    name:'Board Game',    icon:'🎲', kg:6,  size:0.8,  wrap:'#2f7fd8', ribbon:'#ff8f2d', value:400 },
  ],
  blueW: [
    { id:'acorns',  name:'Acorn Hamper',  icon:'🌰', kg:12, size:0.8,  wrap:'#a0522d', ribbon:'#2fae5a', value:600 },
    { id:'globe',   name:'Snow Globe',    icon:'🔮', kg:5,  size:0.5,  wrap:'#7fd4ff', ribbon:'#ffffff', value:700, fragile:true },
    { id:'bike',    name:'Bicycle',       icon:'🚲', kg:18, size:1.15, wrap:'#ff6fa5', ribbon:'#ffd23f', value:800 },
  ],
  blueE: [
    { id:'train',   name:'Train Set',     icon:'🚂', kg:15, size:0.8,  wrap:'#1d2b45', ribbon:'#e2453f', value:650 },
    { id:'scope',   name:'Telescope',     icon:'🔭', kg:9,  size:0.8,  wrap:'#a259ff', ribbon:'#ffd23f', value:750, fragile:true },
    { id:'horse',   name:'Rocking Horse', icon:'🐴', kg:25, size:1.15, wrap:'#ff8f2d', ribbon:'#2f7fd8', value:850 },
  ],
  back: [
    { id:'socks',   name:'Giant Socks',   icon:'🧦', kg:8,  size:0.8,  wrap:'#c2571a', ribbon:'#ffffff', value:900 },
    { id:'cake',    name:'Bigfoot\'s Cake', icon:'🎂', kg:10, size:0.8, wrap:'#ff6fa5', ribbon:'#ffd23f', value:1200, fragile:true },
    { id:'tub',     name:'Bath Tub',      icon:'🛁', kg:50, size:1.15, wrap:'#7fd4ff', ribbon:'#2f7fd8', value:1500 },
  ],
  black: [
    { id:'vase',    name:'Crystal Vase',  icon:'🏺', kg:6,  size:0.5,  wrap:'#ffffff', ribbon:'#2f7fd8', value:1200, fragile:true },
    { id:'kennel',  name:'Dog House',     icon:'🏠', kg:45, size:1.15, wrap:'#e2453f', ribbon:'#ffffff', value:1300 },
    { id:'piano',   name:'Grand Piano',   icon:'🎹', kg:90, size:1.5,  wrap:'#1b1b1f', ribbon:'#ffd23f', value:2000, fragile:true },
  ],
};
const SIZE_NAME = s => s < 0.6 ? 'Small' : s < 0.9 ? 'Medium' : s < 1.3 ? 'Large' : 'Huge';

/* Several presents strapped on one sled. The weights add up; the more there are the taller the
   pile, and every one of them keeps its own condition. `id`, `dest`, `name` are the first's. */
const SLED_MAX = 4;
function packSled(items){
  if(!items.length) return null;
  const by = items.slice().sort((a, b) => b.size - a.size), first = items[0];
  // a taller pile tips sooner, but only a really heavy one (or a piano) can actually go over
  const kg = items.reduce((t, p) => t + p.kg, 0), pile = by.reduce((t, p, i) => t + p.size*(i ? 0.12 : 1), 0);
  const size = Math.max(by[0].size, Math.min(kg > 75 ? 2 : 1.28, pile));
  return { items, id: first.id, dest: first.dest, icon: first.icon, name: items.length > 1 ? `${items.length} presents` : first.name,
    kg, size, fragile: items.some(p => p.fragile),
    cond: items.reduce((t, p) => t + p.cond, 0)/items.length };
}

/* What's on the end of the leash, in physics terms. The skier is the reference load. */
function loadFor(mode, cargo){
  if(mode !== 'sled'){                       // the skier (or, solo, nothing: these are never used)
    return { mass: 80, grip: 7.0, steer: 1, drag: 1, mu: 1, rad: 0.45, crashSpeed: 5.5, hardLanding: 19, tip: Infinity, turnCap: Infinity };
  }
  const kg = cargo ? cargo.kg : 0, size = cargo ? cargo.size : 0.3;
  const mass = 14 + kg;
  return {
    mass,
    grip: 4.4 - Math.min(1.6, kg/45),                    // runners skid more than skis
    steer: Math.min(1.3, Math.max(0.4, 45/mass)),        // a piano won't be told
    drag: Math.min(1.4, Math.max(0.5, Math.sqrt(60/mass))),  // heavy carries speed
    mu: 1.1,
    rad: 0.5 + size*0.35,
    crashSpeed: 6.5,
    hardLanding: 18 - size*3,
    tip: 20 - size*6,                                     // m/s^2 of turn before it rolls over: only the Huge ones, and only when whipped
    turnCap: 12,                                          // m/s^2: past this the runners just skid
  };
}
const DAMAGE = { tip: 15, obstacle: 25, landing: 30, loose: 20, wolf: 15, bigfoot: 30, solo: 0, boarder: 15, bail: 15, pup: 10, fence: 5 };

export { SUPPLIES, SECRET, LIFT, SLED_MAX, packSled, FOLK, TRAIN, MISSION, LOAD_MULT, comboOf, TRICKS, SKI, SIDES, TRAILS, END, VILLAGE, HILL, MODS, MOD_KEYS, POINTS, WILD, PRESENTS, SIZE_NAME, DAMAGE, pupHandling, loadFor };
