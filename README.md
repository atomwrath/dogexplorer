# Pup Games
https://atomwrath.github.io/dogexplorer/

Two cartoon 3D dog games that run in any browser — no install, no build step required to play.?

- **Pup Creator** — design a pup from the paws up, save favorites, export them as JSON.
- **Pup City** — downtown dash. Sneak the block, scare the strays, dodge traffic, chomp the golden bone, and don't startle the neighbors.

- **Neon Pups** — hoverboard racing on the Pup Trails maps. `src/neon/`: `routes.js` builds the
  courses automatically from the trail graph (circuits first, sprints to mop up, long roads in
  stages; deterministic, because best times key off a course's edge signature), `track.js` turns a
  course into a smoothed centreline, `racer.js` is the physics. Racers live in TRACK SPACE
  (`s` along, `d` across), which is what keeps them on the path: `|d|` cannot exceed the half-width,
  so there is no junction or switchback to leak through. The centreline is relaxed until its radius
  is never tighter than half-width + `minRadiusPad`, or the ribbon's inside edge would fold.
  Gravity, direction and map scale are chosen in the menu and fixed for the race, and each is
  part of a best time's key. MAP SCALE (1:1 to 1:6) divides distances ALONG the trail by the
  scale but only `s^0.45` ACROSS it -- ribbon, board, rider and contact box together -- because
  a full-width ribbon cannot be laid through a switchback that scaled down with the map. The
  course generator retargets with the scale, so a race stays a few minutes long; anything still
  too tight is marked unraceable and struck out in the menu by the background scan.
  Boost is ONE BURN PER PRESS from a rack of rockets that NEVER refills itself -- everything
  after the first two is picked up off the course. The exhaust is angled down at the deck on
  purpose: the chase camera looks along the board's own axis, so a plume fired dead astern
  renders as a dot, and what sells a burn is the scorch it throws on the track behind.
  Rival pace is set from the top speed THE GRADE ALLOWS (gradeTopSpeed), not the flat-ground
  one, or the field brakes all the way down every descent; speed class scales top speed, rivals with it. At Fierce, every
  stored ghost for that exact course setting lines up with the field -- a ghost is the recorded
  line that set the time, replayed, so it cannot be blocked or shoved. Scenery draped on the
  terrain is subdivided (RIBBON_STEP_M): a simplified trail segment that spans a rock fin
  instead of following it renders as a sheet of light hanging in the sky.
  Verify with `node tools/smoke-neon.js`

- **Pup Slopes** — arcade skijoring: your pup pulls a skier down one big open mountain on a leash.
  `src/ski/`: `terrain.js` plans the mountain and everything on it, `sim.js` is the physics,
  `figures.js` poses the pup, skier and leash, `ski-scene.js` draws the hill.
  TRAILS are curves (`tuning.js` SIDES[].path, `[radius, bearing]` knots). All five start at a gate
  in the summit fence and finish side by side at the village by the one chairlift: the black
  straight down the front, two blues and a green that wrap round and cross it and each other, and
  an ungroomed backcountry trail round the back. Everything loses the same height, so a trail's
  length sets its grade. Each trail is graded level across its corridor and blended into the hill;
  `centrePoint(i, s)` and `runCoords(i, x, z)` convert between world and (distance, lateral), and
  everything placed on the hill uses them. `zoneAt` keeps you on your trail through a crossing.
  THE LEASH IS A ROPE: below its length it does nothing, at its length it is a stiff damped
  spring, and the skier only turns toward the pup while it is taut. The leash itself is the gauge:
  drooping when slack; straight and vibrating like a plucked string when tight (`updateLeash`: a
  slow visible swing inside a see-through blur); shaking hard and red only when the skier is
  towing the pup and the clip is about to go. `SIDES[].assist` is how hard the skier brakes to
  avoid overtaking the pup (a lot on green, little on black).
  Physics and mesh agree exactly: `groundAt()` interpolates on the same two triangles per cell the
  terrain mesh draws. Launch speed off a jump comes from the ramp's own slope (`rampLiftAt`), never
  from differencing ground height, plus a pop (`rampPop`, more with `jumpPop` if the pup jumps off
  it). JUMP while the skier is airborne throws a trick (TRICKS); land mid-trick and it's a wipeout.
  `iceAt` takes away grip; boost pads, golden bones and the combo multiplier (`comboOf`) are in
  `sim.js`. `wildlife.js`: a spooked animal threads the next 2-3 gates, then darts off the trail
  (`planRoute`, `dartOff`); wolves (black only) and Bigfoots (backcountry only) are placed by
  distance down the trail. `stepToss` scripts Bigfoot's swing and throw; `windUp` and
  `stepSnowballs` are the snowballs he throws while chasing, and with your skier or sled off the
  leash he stands off (`taunt`) until you're clipped together again or bark. `ski-tracks.js` lays ski
  lines and paw prints as ring-buffered quads.
  WHO'S ON THE LEASH is chosen in the game, at the summit: `S.mode` is `solo` (just the pup, how
  you start), `ski` or `sled`. The skiers there (`summit.js`, `S.folk`) wander about on their own;
  a bark stops the nearest (`hailFolk`) and running up to it clips it on. Running up to a different
  one swaps (`checkLineup`), until a gate starts the run; coming back up over the edge cancels the
  run (`backUp`) and the choice is open again. Solo, the "skier" body is
  glued to the pup (`glueSolo`), so gates, treats, zones and scoring need no second version.
  Pulling something scores `LOAD_MULT`.
  PRESENTS: fifteen, three per trail, on `M.pallets` by the start gates. `S.depot` holds the ones
  already in the train's wagon (saved in localStorage). With
  `MISSION.need` (8) aboard plus a skier brought down to the snowball wagon (`S.gunner`), THE TRAIN (`train.js`) has
  steam up and waits. Jump on the back (`S.ride`) and `mission.js` runs: you throw
  snowballs from its second wagon: `eyeSpot` is where the camera stands, `takeSight` what's under the
  middle of the screen, `throwBall` throws there (unguided, so lead them). The pup guards the cars by
  itself (`guardThink`, `stepRide`). `m.ease` thins the Bigfoots out when presents are being lost, `m.bold` brings more when none are. `yeti.js` is their model. Bigfoots try to carry the presents off, hang on to
  slow the train (`hang`), and knock the skiers down (`m.down`), and it ends at the orphanage
  (`TRAIN.home`, on a level shelf cut by `shelfAt` in terrain.js). Only arriving restocks the
  presents. Foes live in train space (`u` along, `l` across). Tune it all in `MISSION`.
  For trying it out, a control box hidden in the trees beside the station (`SECRET`, `checkSecret`)
  puts a box of socks, ramen or the like (`SUPPLIES`, `S.supplies`) in every empty place, and two skiers
  aboard; the presents stay up on the mountain.
  The line is a formula (`trackAt`), clear of the snow by construction. `ski-train.js` draws the
  line, the train and the day-to-night mood; `ski-mission.js` the skier, foes, snowballs and
  orphanage; `ski-summit.js` the summit's people, pallets, birds and smoke.
  `SIDES[].features` lists what's met along a trail: N narrow chute, I island of forest, U uphill.
  So a trail's half-width varies: ask `halfAt(i, s)` (or `runCoords().half`), and steer by
  `linePoint`, which goes round the islands; `centrePoint` runs straight through them.
  Up to `SLED_MAX` presents ride on one sled: `S.cargo` is the pile (`packSled`), `S.cargo.items` the
  presents. A sled only coasts; the leash or a pushing pup (`S.push`) moves it. Ridden with forward held, the
  slope takes over on low friction (`SKI.ride*`). `S.gunners` is one or
  two skiers for the snowball wagon.
  THE LIFT (`lift.js`, drawn by `ski-lift.js`): `takeLift` resets the mountain and puts the pup in a
  chair (`S.lift`); the results show on the way (`data-screen="lift"`), and `topped` drops straight
  back into play. TIMES: `run.pure` stays true while you keep to the trail you set off down
  (`keepsTrail`); otherwise it's a freestyle time. SIGNS: `M.signs` rows, drawn by `ski-signs.js`.
  THE ENDLESS is `SIDES[END]`, not a real trail: loop over `TRAILS`, because `trailLen(END)` is
  Infinity. Crossing a finish line only banks the run (`S.banked`); then it's the exit gate, or the
  other one and on down. `endless.js` plans it in 96 m chunks (`M.end`), dropping them behind you, and
  `ski-endless.js` draws and disposes them. Its Bigfoots are spawned by distance (`WILD.end*`): the
  each time one catches you there's a chance (`WILD.homeChance`) it's all the way back to the village.
  The valley steepens from green to black over its first 1.9 km (`endMean`).
  SPRINT is forward tapped and then held (`noteForward` in `ski-input.js`); there's no button for it.
  Verify with `node tools/smoke-ski.mjs`

Both games share the same dog builder, so a pup you design in the creator is the pup you run with in the city.

## Playing

Visit the GitHub Pages URL. On a phone or tablet, use **Share → Add to Home Screen** for fullscreen play with no browser chrome; the game is cached, so it works offline afterwards.

Controls: WASD/arrows to move, Shift to run, C to sneak, Space to jump, B to bark, E to chomp, Esc to quit.
In Pup Trails B is also "use": with an animal in its catch ring it picks it up, with the hoverboard in reach it slings it on your back, and with either on your back it puts it down (one slot, so one at a time). On the hoverboard, jump onto it to ride; hold Shift and the pup hops down behind it and pushes (as fast as it can sprint on a trail), let go and it hops back on; C crouches (less drag, tighter turns; Shift stands you up to push), S brakes.
In Pup Trails, E is auto-walk instead: get moving along a trail (or face a branch at a junction), press E, and the pup follows it until it ends or forks; steer, or press E again, to take over.
On touch devices a floating analog stick appears wherever your left thumb lands — push a little to pad along, push far to sprint.

## Repo layout

```
index.html              landing page
city/  creator/         thin HTML shells (markup + <script type="module">)
src/
  core/       math, materials, render, audio, fx, input, shake, quality
  dog/        params, build (SHARED by both games), stats, runtime
  city/       world, props, buildings, level, animals, traffic, peeps,
              pickups, player, ring, visibility, modes, ui, score, main
  creator/    scene, presets, main
  data/       species.js, tuning.js   <- gameplay balance, no logic
vendor/three.min.js     pinned r128
build.py                bundles modules -> dist/*.html single files
tools/check.py          syntax + name-collision verification
```

**Dependency flow is one-way:** `data → core → dog → world → systems → main`. Nothing reaches back up.

**Shared mutable state** lives in the module that owns it and is read elsewhere as a live binding. Only the owner assigns; everyone else goes through a setter (`setEnvG`, `setCarried`, `setDogYaw`, `addLevelTime`, `resetScared`, `resetGrumbles`, `setShake`).

> One gotcha worth knowing: the arrays in `city/world.js` (`COLLIDERS`, `PLATFORMS`, …) must never be reassigned — other modules hold the same reference. `resetWorld()` empties them in place.

## Developing

ES modules need to be served (browsers block them over `file://`):

```bash
python3 build.py --serve     # builds, then serves at http://localhost:8000
```

Edit anything under `src/` and reload. No bundler, no node_modules, no watch process.

### Load-bearing rules

- **Shared mutable arrays are cleared in place**, never reassigned — other modules hold
  the same reference, and reassigning silently orphans them (`resetWorld()`,
  `kennel.pups`).
- **A driver never reads the player.** `dog/runtime.js` owns `dogPos`; `wild-driver.js`
  owns its own `pos`. Whoever owns the player state has to push x/z across to the live
  driver every frame (`trails/main.js`'s `syncAvatar`). Miss it and the rig renders at
  the world origin while the camera follows the player — on a kilometres-wide map, the
  avatar is simply never on screen, with no error anywhere.
- **Never alias an import or export** (`import { a as b }`). `build.py` flattens every
  module into one scope and deletes the import/export lines, so the alias is undefined
  in the built bundle — works in dev, throws in `dist/`. `tools/check.py` enforces this.
- **`fetch_dem.py` writes `layers` as an object** keyed by filename; `World` normalises
  it to an array. Consumers can rely on `World.layers` being an array.
- **Horizontal map scale belongs to `World`,** not the game layer. `World.setMapScale()`
  re-derives the projection *and* the DEM cell grid from the bundle constants together;
  scaling one without the other decouples vectors from terrain.
- **`standingY()`, not `terrainY`, for anything standing ON a trail.** Trail ribbons are
  clamped to the ground and split at every terrace crossing (`terrain.js`'s
  `treadProfile`), so the tread has its own honest height that differs from the raw cell
  height only inside the short ramp at each step. `world.js`'s `standingY()` is the ONE
  answer to "what am I standing on": raw terrain off-trail, the tread's interpolated
  height inside a corridor. The avatar, the critters, trailhead gates and junction
  signs/pads all read it, and they must all read the SAME one — the previous split
  (ribbons on a corridor maximum, avatar on a smaller-radius maximum) is what let the pup
  sink into the tread. `cameraGroundY()` is a separate height source — distance-weighted
  average, not max — used ONLY for the camera rig's own altitude.
- **One tread profile per edge, shared by every consumer.** `e.prof` is measured once per
  rebuild and used by all six ribbon layers, the spatial hash and `standingY`. When the
  layers each sampled terrain at their own slightly-offset vertices they disagreed by a
  whole terrace at any step and z-fought down the length of the trail.
- **Lengths in `src/trails/` scale with `MAP_SCALE`,** including ones that look like pure
  geometry constants. The tread ramp was a fixed 0.35 world units; at 1:32 that is longer
  than a whole DEM cell, so the two vertices straddling a crossing clamp past each other
  and one gets labelled with the band it just left — a silent one-terrace error that only
  appears on a compacted map. `tools/smoke.js` asserts every ribbon vertex sits on its own
  terrace, which is how that was caught.
- **Ground texture UV is absolute world x/z, tiled at a fixed metre size**
  (`GROUND_TILE_M` in `terrain.js`), not normalised to the map's own bounding box. The
  bounding-box version stretches one non-repeating image over the entire terrain — every
  terrace fold shows through it like a rug draped over furniture — and gets worse the
  bigger the map. Anything that builds ground geometry (the DEM terrain mesh, the flat
  fallback plane) must derive UVs from world-space x/z at that same tile size, or the two
  ground types will look inconsistent next to each other.
- **The shared dog rig is NOT metric.** `dog/build.js` sizes itself in world units tuned
  for Pup City's stylised block-based world (`BLOCK=22`), not for trails' real DEM/GeoJSON
  metres — a default pup measures ~3.9 m nose-to-tail unscaled, bigger than this world's
  own moose. `trails/dog-driver.js`'s `TRAIL_DOG_SCALE` corrects this on the *built
  group*, never on `params.size` — `dog/stats.js` derives walk/run speed from that same
  field over a narrow expected range, so scaling it down there would flatten every pup's
  stats to the same low-size floor instead of just shrinking the model. Anything else
  that reads a raw world-unit constant against `dog.position` (not `dog`'s local/child
  space, which scales automatically) — the sneak crouch depth is the one example so far —
  has to apply the same constant, or it becomes proportionally wrong on the resized rig.

## Building single-file versions

```bash
python3 build.py             # -> dist/pup-city.html, dist/pup-creator.html
```

Each is fully self-contained (three.js, CSS and all modules inlined) and opens from a double-click. Handy for sharing, archiving, or playing with no server at all.

## Verifying

```bash
python3 tools/check.py       # needs node on PATH
```

Checks that every module parses as ESM, that each built bundle parses as a **classic script**, and that no two modules in the same bundle declare the same top-level name (they're flattened into one scope).

> The classic-script check matters: `node --check` on a plain `.js` auto-detects ESM and will happily accept leftover `import`/`export` that a browser would reject, so bundles are checked as `.cjs`.

### Smoke test (optional)

`tools/check.py` proves the code parses. `tools/smoke.js` proves it runs: it boots the
built bundle under jsdom with a stubbed THREE, then clicks through the pickers and
asserts the avatar ends up where the player is.

```bash
npm install jsdom            # dev only, nothing ships
python3 build.py && node tools/smoke.js
```

## Tuning the game

Most balance changes need no logic edits:

- `src/data/tuning.js` — scoring weights, medal thresholds, penalties, pace multipliers
- `src/data/species.js` — animal speed, bravery, skittishness
- `src/core/quality.js` — device tiers (pixel ratio, shadows, fog, cull distance)

## Performance

Quality tier is auto-detected from device memory, core count and screen size, then a frame-budget watchdog drops one tier if the game runs slow for ~1.5s (it only ever steps down, so it can't oscillate). Distant city blocks are culled by bucketing world-space bounding boxes along the street; full-length geometry like the ground plane and roads is exempt so the world never blinks out.

## Deploying

Push to `main`. The Pages workflow builds, verifies and deploys.

In repo **Settings → Pages**, set the source to **GitHub Actions**.

All paths are relative, so the site works from `username.github.io/repo-name/` without changes. When you ship a change that must invalidate caches, bump `CACHE` in `sw.js`.
