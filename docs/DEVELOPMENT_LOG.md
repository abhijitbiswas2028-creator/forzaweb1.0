# FORZA HORIZON X — Development Log

## Milestone 0 — Forensic Audit & Build Config Repair (2026-12-28)
- Completed full inspection of all source files (`src/App.tsx`, `src/main.tsx`, `src/game/*`), `vite.config.ts`, `package.json`, and `src/assets/`.
- Installed `@dimforge/rapier3d-compat@0.21.0` for browser-native WASM rigid-body physics (verified `init()`, `World`, `ColliderDesc.heightfield`, `DynamicRayCastVehicleController` in Node 24).
- Authored `docs/FORENSIC_AUDIT.md` documenting P0–P3 defects and target modular architecture.
- Removed mandatory `vite-plugin-singlefile` bundling (kept behind `SINGLE_FILE=1`) and added `manualChunks` for `three`, `rapier`, and `react` to enable real asset streaming and browser caching.

## Milestone 1 — Core Architecture, Rapier 3D Physics, Open World & UI Refactor (2026-12-28)

### Implemented Modules
- **Build & Renderer (`vite.config.ts`, `src/game/renderer.ts`)**:
  - Removed mandatory `vite-plugin-singlefile` bundling (`dist/index.html` dropped from **27,417 kB** to **0.78 kB**!). Added cacheable separate GLB/texture/thumb assets and manual chunks (`react`, `three`, `rapier`, `index`).
  - Added `RenderPipeline` with real WebGPU capability probing (`navigator.gpu`), hardened WebGL2 rendering, optional ACES + `UnrealBloomPass` post-processing, 4 real quality profiles (`low`, `medium`, `high`, `ultra`), and dynamic resolution scaling.
- **Persistence & Types (`src/game/types.ts`, `src/game/storage.ts`)**:
  - Implemented versioned IndexedDB save manager (`fhx-db`) with automatic migration from legacy `localStorage['fhx-save-v1']`, backup slot recovery, schema validation/clamping, debounced saves, and JSON export/import.
- **Asset Manager & Vehicles (`src/game/assets.ts`, `src/game/registry.ts`, `src/game/vehicles.ts`, `src/game/vehicle.ts`)**:
  - Fixed `evictOldCars()` shared-resource corruption via ref-counting (`retainModel` / `releaseModel`) and removed permanent null failure caching so transient failures can retry.
  - Fixed `amggt` wheel metadata yaw skew & RL radius mismatch.
  - Added full data-driven automotive profiles for all 19 vehicles, 11-category upgrade catalog, 14-parameter tuning config, PBR paint finishes (gloss/metallic/matte/pearlescent/carbon), caliper colours, ride height, and real `computeEffectiveSpecs()` driving PI (`D`–`X`) and physics simulation.
  - Fixed `DecalGeometry` empty-geometry leak and chassis-local raycast lamp placement.
- **Akagi Bay & Kuroshio Region Open World (`src/game/roadGraph.ts`, `src/game/world.ts`)**:
  - Replaced single flat loop with a deterministic connected road network across 5 Japan-inspired districts: Horizon X Festival Plaza, Shin-Minato Metro (neon billboards & skyline), Kaigan Coast Highway (lighthouse/piers), Kuroshio Touge (real 0→58 m elevation hairpins & alpine peaks), and Sora Rural Valley (torii shrine gate & unpaved gravel rally stage), plus Akagi Cross-Bay Express Bridge (`y = 8.5 m`) and Festival Quarter-Mile Drag Strip.
  - Added O(1) spatial hash nearest-road lookup, real **A* GPS route pathfinding**, and 21 open-world activities (landmarks, speed traps, drift zones, danger signs, barn finds, player properties).
  - Implemented `240 m` spatial chunk streaming (`OpenWorld`), sloped road ribbons with true computed normals, wet asphalt roughness response, seasonal foliage/snowline tinting, gantry countdown lights, and collider export for Rapier 3D.
- **Rapier 3D WASM Physics (`src/game/physics.ts`, `src/game/physicsSurface.ts`)**:
  - Built real fixed-timestep (`60 Hz`) Rapier 3D dynamic rigid bodies with CCD on player vehicle, static world colliders, kinematic traffic colliders, 4-wheel raycast suspension + anti-roll bars, Pacejka-inspired combined friction circle across 9 surface types, RPM torque curve, forced-induction boost spool, FWD/RWD/AWD drivetrain, Auto/Manual gearbox, aero drag/downforce, ABS/TCS/ESC assists, and delta-V collision impact/damage events.
- **AI, Traffic, Environment, Audio, VFX & Cameras**:
  - `src/game/ai.ts`: modular pure-pursuit racing AI with curvature-based braking, overtaking bias, driver personalities, difficulty scaling, stuck recovery (no fake rubber-banding!), plus road-graph civilian traffic with intersection transitions & safe-distance following.
  - `src/game/environment.ts`: procedural atmospheric sky dome shader with sun disc/twilight/stars, continuous Day/Night cycle, 8 weather states, 4 seasons, pooled rain/snow precipitation, storm lightning/thunder.
  - `src/game/audio.ts`: multi-engine-layout Web Audio synth (`I4`/`I6`/`H6`/`V6`/`V8`/`V10`/`V12`/`W16`/`EV`), turbo/supercharger/EV whine, exhaust shift pops, surface noise, wind/rain/thunder, event SFX, toggleable original synth music sequencer, and clean `dispose()`.
  - `src/game/vfx.ts`: pooled smoke/dust/spray/exhaust/sparks + instanced tyre skid marks.
  - `src/game/cameras.ts`: 6 driving cameras (`Chase`, `Far chase`, `Bonnet`, `Cockpit`, `Bumper`, `Cinematic`) + garage orbit/interior + shake & FOV warp.
- **Events, Campaign, EventLab & Real Multiplayer**:
  - `src/game/events.ts`: 9 official event disciplines (Circuit, Street, Touge, Drag, Drift, Time Attack with local Ghost recording/playback, Rally, Rush, Showcase).
  - `src/game/progression.ts`: 9-tier Festival Campaign progression graph, 8 achievements, 3 purchasable player properties with customizable showrooms/props/undo-redo.
  - `src/game/eventlab.ts`: strict schema-validated custom event creator & JSON importer (never executes arbitrary code).
  - `src/game/multiplayer.ts` + `server/mp-server.mjs`: zero-dependency RFC-6455 Node WebSocket room server with 15 Hz authoritative snapshots, chat, ping, and anti-cheat speed/bounds/teleport validation, paired with honest disconnected/connecting/connected/error client UI.
- **Modular UI (`src/ui/*`, `src/App.tsx`)**:
  - Replaced monolithic `App.tsx` with `MainMenu`, `GarageUI` (Specs/Paint/Wheels/Upgrades/Tuning/Compare + filters/sort/favourites/buy), `DriveHud` (drag tree, radar, ABS/TCS/ESC, touch controls, results modal, pause menu), `WorldMap` (interactive pan/zoom GPS map & fast travel), `EventsUI`, `CampaignUI`, `PropertiesUI`, `EventLabUI`, `MultiplayerUI`, `SettingsUI` (graphics/environment/assists/audio/accessibility/save backup), `CreditsModal`, and `DiagnosticsOverlay` (`F3`).

### Bugs Caught & Fixed During Testing
1. **`RoadGraph.offroadSurfaceAt()` infinite recursion**: called `this.heightAt()` inside `nearestRoad()`, which itself was called by `heightAt()`. Fixed to call `this.terrainHeightRaw()`.
2. **`server/mp-server.mjs` RFC-6455 `WS_GUID` typo**: had `95AB` instead of `95CA`, causing strict WebSocket clients to fail handshake. Fixed + deferred initial `welcome` frame via `setImmediate()`.
3. **TypeScript API fixes**: replaced invalid `RigidBodyDesc.enableCcd()` with `rb.enableCcd(true)` after body creation; fixed narrowing in `RoadGraph.nearestRoad()`.

### Verification Results
- `npm test` (`tests/run-tests.mjs`): **10/10 tests PASSED** (RoadGraph, A* GPS, 19 vehicle specs & upgrade/tuning deltas, AMG GT metadata, 9 event disciplines, real Rapier 3D accelerate/steer/brake/bridge/wall-collision, AI & traffic, save v1->v2 migration & corruption recovery, EventLab validation, and live two-client WebSocket multiplayer server + anti-cheat teleport rejection).
- `npx tsc --noEmit`: **0 errors**.
- `npm run build`: succeeded cleanly with `dist/index.html` at `0.78 kB`.

### Honest Known Limitations
- **No headless browser (`chromium` / `playwright`) is installed in this environment**, so automated visual screenshots and WebGL runtime FPS profiling could not be executed in-container; live browser QA & visual polish should be run on a WebGL2/WebGPU-capable browser via `npm run dev` or `npm run preview`.
- **WebGPU backend**: real capability detection (`navigator.gpu.requestAdapter()`) is implemented and displayed honestly, while rendering stays on the hardened WebGL2 path to ensure compatibility with `GLTFLoader`, `PMREMGenerator`, `DecalGeometry`, and `UnrealBloomPass`.
- **Multiplayer**: local Node WebSocket server (`npm run mp-server`) is real and tested with 2 clients; no hosted production server is deployed. Remote player vehicles currently render as lightweight coloured proxy meshes until remote GLB avatar streaming is added.
- **Model damage / body kits**: vertex dent deformation & scratch decals are active on chassis impacts; per-vehicle swappable body-kit parts (bumpers/spoilers/widebody) are not exposed because the source GLBs do not ship separate modular kit meshes.
- **Texture/mesh compression**: existing GLBs are already meshopt-compressed and WebP-textured; no Blender installation is available in this container to author new 3D geometry.

## Milestone 2 — Phase 0/1 Hardening, WebGPU Init Path, Proving Ground, LSD/Clutch & 4-Tier Verification (2026-12-28)

### Deep Forensic Check (Browser & Graphics Runtime)
- Verified container runtime honestly: no Chrome, Chromium, Firefox, Playwright, `xvfb-run`, `libgbm1`, `libEGL`, or `libGL` are installed on the host (`/usr/bin/www-browser` is a non-graphical text alias). Therefore, **real headless browser visual rendering / WebGL2/WebGPU frame tests could not be executed in this container**.

### Changes Delivered
- **WebGPU Init + Automatic WebGL2 Fallback (`src/game/renderer.ts`, `src/game/types.ts`, `src/game/storage.ts`, `src/ui/SettingsUI.tsx`)**:
  - Added `probeWebGpu()` and `attemptWebGpuInit()` using dynamic `import('three/webgpu')` (`WebGPURenderer`) with explicit non-GPU/error fallback to `WebGL2` and exact `backendReason` reporting.
  - Added `preferWebGpu` persisted preference (note: switching `<canvas>` context type requires page reload).
- **Vehicle Physics Upgrades (`src/game/physics.ts`)**:
  - Added real **Limited-Slip Differential (LSD)** torque biasing between left/right wheels on each axle proportional to `diffLock` and axle load transfer.
  - Added smooth **clutch engagement slip** during launch and gear changes.
  - Eliminated `new THREE.Vector3(0, 1, 0)` per-frame allocation in the 60 Hz loop (reused `_worldUp`).
  - Added `recoverVehicle()` helper returning stuck/flipped/off-road cars onto the nearest road segment with heading alignment.
  - Added `getStepProfile()` (`meanMs`, `p95Ms`, `maxMs`).
- **Proving Ground & Road Graph Integrity (`src/game/roadGraph.ts`, `src/game/events.ts`)**:
  - Added `proving_ground_north` (asphalt straight, elevation hill crest, fast sweep, kerbs) and `proving_ground_gravel` (dirt/gravel hairpin), plus `evt_proving_ground` event.
  - Added `RoadGraph.verifyIntegrity()` confirming 100% node connectivity, `< 0.05 m` endpoint continuity, and zero NaN samples/normals.
- **Confirmed P1 Fixes (`src/game/engine.ts`, `src/ui/DriveHud.tsx`)**:
  - Fixed resource leaks: stored & disposed `envTex`, `garageFloorGeo`, `garageRingGeo`, `garageRingMat`.
  - Enabled **fixed-timestep render interpolation** (`lerpVectors(prevPos, pos, alpha)` / `slerpQuaternions(prevQuat, quat, alpha)`) for player and AI rivals.
  - Fixed drag racing `trapSpeed` to record true peak speed throughout the run instead of locking at 18 km/h.
  - Fixed rival checkpoint/lap/finish tracking from actual Rapier physics positions and removed fabricated `+1.8s` finish gaps (`Running` shown for unfinished rivals).
  - Fixed drift/rush win condition against `targetScore`.
  - Fixed `repair()` while driving to preserve velocity & gear.
  - Fixed Danger Sign jump distance persistence into `save.dangerSigns`.
  - Fixed rival AI `oppList` self-exclusion.
- **World Streaming & Geometry Reuse (`src/game/world.ts`)**:
  - Reused shared `BufferGeometry` instances across bridge rails, bridge pillars, and neon urban billboards.
  - Added fine-grained distance LOD culling (`lodMeshes`) for dense small props (`fern`, `shrub`, `crowd`, `cone`, `hydrant`, trees, rocks).

### Actual Verification Results
- **Asset Forensic Audit**: **78/78** manifest assets present on disk matching exact byte sizes; all `.glb` files verified as valid `glTF v2` binary headers; **19/19** WebP thumbnails and **19/19** `carMeta.json` entries verified.
- **`npm test` (`tests/run-tests.mjs`)**: **13/13 PASSED** (`UNIT: 7, INTEGRATION: 2, REGRESSION: 1, SYSTEM: 3`):
  - Physics endurance profile (4 dynamic Rapier vehicles @ 60 Hz, 600 ticks): **`mean=0.20 ms, p95=0.35 ms, max=0.59 ms`**, zero Rapier body leaks.
  - Live 2-client RFC-6455 WebSocket multiplayer test verified `pong`, `snapshot`, `chat`, anti-cheat teleport rejection, and clean shutdown (`players: 0`).
- **`npx tsc --noEmit` & `npm run build`**: check latest task output log.

### Remaining Honest Defects / Next Implementation Priorities
1. **Live Browser GPU Testing**: Run `npm run preview` in a WebGL2/WebGPU desktop/mobile browser to capture screenshots across Menu, Garage, Urban, Mountain Touge, Cockpit, Night, Rain, and Results, and profile real GPU draw calls/FPS.
2. **True WebGPU Boot Context Switch**: Because a single `<canvas>` cannot switch from `webgl2` to `webgpu` at runtime, wire `preferWebGpu` to create the chosen renderer on startup *before* acquiring a WebGL2 context (with fresh-canvas fallback if `WebGPURenderer.init()` fails).
3. **Remote GLB Multiplayer Avatars**: Replace lightweight coloured proxy boxes in `engine.ts` with ref-counted LOD1/LOD2 `CarModel` instances matching each remote player's `carId` and `paint`.
4. **Custom GLB Environment Assets (Blender)**: Author original Japanese storefront blocks, mountain tunnel portals, waterfalls, and multi-storey parking decks using Blender (not installed in this container).

## Milestone 3 — Wheel/Tire Alignment & Texture/Material Forensic Fixes (2026-12-28)
- **GLB Wheel & Texture Audit**: Parsed all 19 vehicle GLB headers/bounding boxes and all 38 environment GLBs in Node.
  - Caught & removed erroneous `amggt` arch override in `src/game/registry.ts` (the source `amggt.glb` body + wheels were rotated `+11.19°` / `0.1953 rad` around Y; rotating the scene by `-0.1953 rad` in `src/game/vehicle.ts` aligns body & wheels dead-straight along `+Z`, and mirroring intact `wheel_RR` replaces incomplete `wheel_RL`).
  - Added `measureWheelBounds()` in `src/game/vehicle.ts` so every stock and donor wheel pivot uses its true decoded `Box3` center & radius (fixing `1–7 cm` wobble/offset on `svj`, `centenario`, `stratos`, `jeep`, `concept`, `p1gtr`, `amggt`, and `senna` donor wheels) with rest `Y = targetRadius` (bottom flush at `y = 0.000`).
  - Fixed floating/sunken driving tyres in `src/game/engine.ts` + `src/game/physics.ts` by tracking `wheel.groundY` and `wheel.restCompression`, anchoring `car.root.position.y = avgGround` (and `rAvgG` for rivals), offsetting each `steer.position.y` to match individual terrain height, and moving suspension compression purely onto `chassis.position.y`.
- **Textures, Glass, Reflections & Foliage Fixes**:
  - `src/game/vehicle.ts`: added `fixMaterialTextures()` enforcing `SRGBColorSpace` on color/emissive maps, `NoColorSpace` on data maps, `anisotropy >= 8`, converting `KHR_materials_transmission` glass (`c110`, `concept`, `r34`, `r8`, `urus`) to clean reflective automotive glass (`transmission = 0`, `transparent = true`, `depthWrite = false`), restoring `depthWrite = true` on opaque `BLEND`-tagged panels, and keeping tyres matte (`roughness >= 0.8`).
  - `src/game/world.ts`: enforced explicit `colorSpace`, `anisotropy`, and `RepeatWrapping` + `needsUpdate` on `asphalt`, `asphalt_n`, `grass`, `waterNormal`, and all environment GLB textures; separated tree bark (`bark`/`Trank`/`lambert5SG`) from leaf/frond cutouts (`branches_projection`/`Leavs`/`fern`/`shrub`) so seasonal tinting never colors trunks pink/orange and leaf textures keep subtle backlit lift + `alphaTest = 0.45`; lit `lamp.glb` bulbs at night.
  - `src/game/engine.ts`: restored real equirectangular `textures/sky.jpg` PMREM reflections on both drive and garage scenes (disposed cleanly on shutdown); removed duplicate `envTex` field caught by `tsc --noEmit`.
- **Verification**: `npm test` **13/13 PASSED** (`UNIT: 7, INTEGRATION: 2, REGRESSION: 1, SYSTEM: 3`), `npx tsc --noEmit` **0 errors**, `npm run build` **0 errors** (`dist/index.html = 0.78 kB`).

## Milestone 4 — Full-System Validation, Security Hardening & Evidence Reports (2026-12-28)
- Completed baseline, source, security, and binary asset validation across all **19 vehicles**, **16 LODs**, **39 environment/rim GLBs**, **4 JPEG textures**, **19 WebP thumbnails**, and `ASSET_CREDITS.md` (78/78 manifest match, 0 bad headers/refs/missing normals/missing credits).
- Confirmed & repaired:
  - `server/mp-server.mjs`: added `MAX_PAYLOAD_BYTES = 4096`, `MAX_BUF_BYTES = 16384`, `MAX_CLIENTS = 64`, `MAX_MSG_PER_SEC = 40`, hex `paint` & `carId` regex validation, finite `ping.t`.
  - `src/game/storage.ts`: added `MAX_IMPORT_BYTES = 2 MB`, `safeWsUrl()`, `safeHex()`, `UNSAFE_KEYS` prototype-pollution guard, and `validateCustomEvent()` enforcement on imported `customEvents`.
  - `src/game/engine.ts`: replaced placeholder `Math.random()` drag `reactionTime` with real elapsed time to first throttle press after green light.
  - `src/game/audio.ts`: tracked & cleared `sfxTimers` inside `dispose()`.
- Created full validation documentation set: `VALIDATION_REPORT.md`, `ASSET_VALIDATION_REPORT.md`, `VEHICLE_QA_REPORT.md`, `PHYSICS_VALIDATION_REPORT.md`, `VISUAL_QA_REPORT.md`, `PERFORMANCE_REPORT.md`, `BROWSER_TEST_REPORT.md`, `SECURITY_VALIDATION_REPORT.md`, and `FINAL_VERIFICATION_REPORT.md`.
- Final verification: `npm test` **14/14 PASSED** (`UNIT: 7, INTEGRATION: 2, REGRESSION: 1, SECURITY: 1, SYSTEM: 3`), Rapier 4-car @ 60 Hz **`mean=0.18ms p95=0.27ms max=0.41ms`**, `npx tsc --noEmit` **0 errors**, `npm run build` **0 errors** (`dist/index.html = 0.78 kB`).

## Milestone 5 — P0 Critical Floating-Wheels / Dropped-Body Repair (2026-12-28)
- **Root Cause Found (100% Confirmed Across All 19 Vehicle GLBs)**:
  1. **Primary P0 Defect (`src/game/vehicle.ts:391`)**: Meshopt/quantized vehicle GLBs store `body` vertices centered around `0` and rely on `body.position.y = +0.572 m .. +0.977 m` (e.g., `svj: +0.572`, `c4s: +0.740`, `amggt: +0.648`, `urus: +0.930`, `jeep: +0.977`) to lift the body onto the wheels. `CarModel.setRideHeight(0)` unconditionally overwrote `this.body.position.y = this.rideHeightOffset` (`= 0.000`), **dropping every single vehicle body 57–98 cm downward below the road so all 4 wheels visually floated directly above the car!**
  2. **Secondary Defect (`src/game/vehicle.ts:273`)**: `steer.position.y` used `targetRadius` instead of the authored wheel-arch center `centerVec.y`, shifting `svj` front wheels `-4.8 cm`, `c4s` `+1.9 cm`, and `amggt` `FL` `+2.7 cm` off-arch.
  3. **Secondary Defect (`src/game/engine.ts:1073`)**: `chassis.position.y` added `rideHeight` a second time even though `setRideHeight()` already applies it to `body`.
  4. **Secondary Defect (`src/game/vehicle.ts:307`)**: Mirrored `amggt` `wheel_RL` clone lost parent `own.rotation.y` (`-0.1953 rad`); fixed with `p.rotation.y = Math.PI + own.rotation.y`.
- **Repairs**:
  - Stored `car.bodyBaseY = body.position.y` right after `car.chassis.attach(body)` and updated `setRideHeight()` to `this.body.position.y = this.bodyBaseY + this.rideHeightOffset`.
  - Mounted every wheel/hub at `mountY = isAmgRl ? rrMeasured.center.y : centerVec.y` (exact authored arch center).
  - Removed duplicate `+ this.custom().tuning.rideHeight` from `engine.ts` `chassis.position.y`.
  - Preserved `own.rotation.y` on mirrored `amggt` `wheel_RL`.
- **Regression Test Added (`tests/run-tests.mjs`)**: Decodes actual meshopt `EXT_meshopt_compression` buffers from **all 19 vehicle GLBs** (plus `p1gtr` donor for `senna`), executes the exact `root -> tilt -> chassis -> body` & `tilt -> steer -> spin -> pivot -> wheel` hierarchy, and verifies body `minY`, `bodyBaseY` preservation, `setRideHeight(0 / +0.05)`, wheel-arch centers (`< 1 cm`, `< 2.5 cm` mirrored `amggt.RL`), wheel bottom ground contact (`[-0.02..+0.08 m]`), steer/spin wobble stability, and `amggt` track symmetry.
- **Verification**: `npm test` **15/15 PASSED** (`UNIT: 7, INTEGRATION: 2, REGRESSION: 2, SECURITY: 1, SYSTEM: 3`), `npx tsc --noEmit` **0 errors**, `npm run build` **0 errors**.
- **Unverified**: Real-browser GPU screenshots remain **BLOCKED** (container lacks Chromium/`libGL`/`libEGL`/`libgbm`).

## Milestone 6 — Orange Supercar (`svj`) & 16-LOD Transform Verification (2026-12-28)
- **Exact Vehicle Identified (via thumbnail inspection of `svj`, `p1gtr`, `senna`, `centenario`, `amggt`, `c7`, `r8`, `urus`, `demon`)**: **`svj` — Lamborghini Aventador SVJ (`src/assets/vehicles/svj.glb` + `svj_lod1.glb` + `svj_lod2.glb`)**, the default starter vehicle.
- **Root Cause Comparison**: Confirmed the **exact same shared `CarModel.setRideHeight(0)` root cause** fixed in Milestone 5 (not a separate vehicle-only defect). Before Milestone 5: `svj` `body` dropped from `[+0.0014 .. +1.1434]` to `[-0.5710 .. +0.5710]`, while `wheel_RL/RR` reached `maxY = +0.7291` (`+0.158 m` above the dropped roof!) and `wheel_FL/FR` reached `maxY = +0.6478`.
- **SVJ Wheel Diagnostic Measurements (`src/assets/vehicles/svj.glb`)**:
  - `wheel_FL`: center `[0.7967, 0.3528, 1.2328]`, `minY=0.0579`, `maxY=0.6478`, `sz=[0.5433, 0.5900, 0.6106]` (pre-turned ~15° in source GLB; center matches authored arch `0.000 m` delta after Milestone 5 fix).
  - `wheel_FR`: center `[-0.8026, 0.3528, 1.2509]`, `minY=0.0579`, `maxY=0.6478`, `sz=[0.5560, 0.5899, 0.6121]`.
  - `wheel_RL`: center `[0.8512, 0.3646, -1.4769]`, `minY=0.0001`, `maxY=0.7291`, `sz=[0.3526, 0.7290, 0.7270]`.
  - `wheel_RR`: center `[-0.8512, 0.3664, -1.4894]`, `minY=0.0037`, `maxY=0.7290`, `sz=[0.3527, 0.7253, 0.7440]`.
- **Additional Regression Coverage Added (`tests/run-tests.mjs`)**: Extended meshopt GLB transform regression test to verify **all 16 LOD GLBs** (`svj_lod1/2`, `c4s_lod1/2`, `c7_lod1/2`, `c110_lod1/2`, `gt500_lod1/2`, `m3_lod1/2`, `r34_lod1/2`, `urus_lod1/2`) in addition to all 19 main vehicle GLBs.
- **Note on real browser**: `GLTFLoader.parse()` requires browser `self.URL`; real browser visual screenshots remain **BLOCKED** (container lacks Chromium/`libGL`/`libEGL`/`libgbm`).
- **Verification**: `npm test` **15/15 PASSED** (35 GLBs verified mathematically), `npx tsc --noEmit` **0 errors**, `npm run build` **0 errors**.

## Milestone 7 — Embedded Tire Assembly and Suspension Alignment (2026-12-28)
- The SVJ defect is distinct from Milestone 5's body-origin overwrite. SVJ and Centenario front tire primitives are embedded under `body`; detaching only `wheel_*` left tire geometry on the sprung body. Identified GLB fragment groups also skewed wheel measurements on several cars, and some front tires have baked yaw.
- Added `src/game/wheelGeometry.ts` to extract body tires, move identified non-wheel fragments, measure tire-only center/radius/width, straighten baked wheel yaw, and calculate per-wheel ground correction without double-counting pitch/roll. `CarModel` assembles extracted tires with wheel nodes before pivoting, and supplies those same measured centers/radii to physics. AMG GT's malformed left rear mount mirrors its intact measured right hub across chassis X.
- SVJ measurements after correction: FL `(0.8447, 0.3291, 1.2320)`, FR `(-0.8533, 0.3338, 1.2520)`, RL `(0.8512, 0.3646, -1.4769)`, RR `(-0.8512, 0.3664, -1.4788)` m. Radii `0.3277/0.3267/0.3645/0.3627` m; front widths `0.3188/0.3190` m; yaw corrections `16°/17°`; tire bottom clearances `1.4/7.1/0.1/3.7` mm.
- `npm test`: **15/15 PASS**, including all 19 main vehicles and 16 LODs. `npx tsc --noEmit`: **PASS**. `npm run build`: **PASS** (existing large-chunk advisory).
- Exterior real-browser inspection and screenshots remain **BLOCKED**; no browser/WebGL runtime is installed, and the supplied `_t.jpg`/`_t2.jpg` images do not show the described wheel defect.

## Milestone 8 — Multi-Agent Deep Audit, P0 Road Winding, Vehicle/Physics/Security Fixes & FH6 Research (2026-12-28)
- **Research Database (`docs/research/`)**: Created `README.md`, `FH6_FEATURE_RESEARCH.md` (separating confirmed, Series 9 upcoming Dec 31, 2026, *Racers Paradise* Okinawa upcoming Jan 21, 2027, older, unconfirmed, and original FHX features), `REAL_WORLD_JAPAN_RESEARCH.md`, `ROAD_GEOMETRY_RESEARCH.md`, `VEHICLE_RESEARCH.md`, `ENVIRONMENT_RESEARCH.md`, `BROWSER_TECHNOLOGY_RESEARCH.md`, and strictly `reference-only` `references/catalog.json`.
- **Parallel Multi-Agent White-Box Audits (`docs/MULTI_AGENT_REPORT.md`)**: 3 read-only specialist auditors uncovered **multiple critical P0/P1 defects** previously hidden from the 15-test suite:
  - **P0 — Inverted Road Winding (`src/game/world.ts`)**: `pushQuad` emitted `(a, b, c)` / `(c, b, d)` winding strictly `-Y` downward, causing WebGL `FrontSide` back-face culling of **every road, lane marking, kerb, and the Akagi Cross-Bay Express Bridge deck** from above! Flipped to CCW upward `(a, c, b)` / `(c, d, b)` and added an algebraic cross-product regression test across all 16 segments.
  - **P0 — Vehicle & Asset Bugs (`wheelGeometry.ts`, `vehicle.ts`, `registry.ts`)**: Added `r8` `Material.002` rubber tire rule (stopping `tyre_rin` rim misclassification & -14% shrunk radius), `gt500` `Tread|SideWall`, `amggt` `Material.023` RL tire extraction + body-center track symmetry + rotated dims, `sprungBody` group moving `body` + `steerWheel` + lamps + decals together on `setRideHeight()`, LOD0 fallback so `gtr`/`p1gtr`/`stratos` rivals never drop silently, `loadAndRetainModel()` + `cacheGeneration` leak guard, clearcoat/iridescence restore, `caliper`/`rim` exclusions, `dent()` severity clamp + normals, 540° steering wheel animation on the 5 GLBs with `steer` nodes, and balanced cockpit exposure (fixing blown-out white interiors seen in `_t.jpg`/`_t2.jpg`).
  - **P0 — Physics & AI Bugs (`physics.ts`, `ai.ts`, `engine.ts`)**: Combined static colliders into 1 shared fixed Rapier body (`mean=0.30→0.18 ms`, `p95=0.57→0.33 ms`, `max=1.91→0.64 ms`), disabled hidden traffic NPC Rapier bodies, isolated `manual` transmission to `v.isPlayer`, fixed multi-lap AI instant-finish bug (`lastFrac`), fixed slope-tangent 3D tire forces, Newton-safe anti-roll bars, reverse service braking, slammed `-0.06` ride-height safety clamp, axis-specific boundary reflection, deterministic `simTime` collision cooldown + vertical `dvy` landing detection, `equilibriumY` interpolation, and idempotent double-dispose.
  - **P1 — World, Road Graph & Events (`roadGraph.ts`, `world.ts`, `events.ts`)**: Continuous segment projection eliminating 5 m Touge stair-stepping, unified `heightAt === heightAndSurfaceAt().y` with smooth shoulder blend, analytical Danger Sign launch ramps matching rendered meshes, admissible travel-time A*, fixed `evt_proving_ground` & `evt_sora_rally` route continuity + `isLoop` auto-orientation, solid yellow Touge center lines & reflective delineators, Torii colliders, neon billboard poles, gantry placement, and per-chunk pitched bridge rails.
  - **P1 — Graphics, Environment, VFX, Camera & Audio (`renderer.ts`, `environment.ts`, `vfx.ts`, `cameras.ts`, `audio.ts`)**: Fixed dynamic-res one-way ratchet (`lastAppliedScale` + 650 ms debounce), lazy MSAA `EffectComposer` (`samples: 4` on `HIGH`/`ULTRA`), live `shadowSize`/`drawDistScale`/`anisotropy`/`maxParticles` wiring, Spring sakura petals & Autumn falling leaves, texel-snapped shadows, `lookBack` release snap & camera-local shake, master audio `DynamicsCompressorNode` limiter + 3 s thunder buffer + wetness spray + BOV chirp + proximity cues + full loop-source/`InstancedMesh`/`skidMesh` disposal, and zero-GC hot loops.
  - **P0/P1 — Security, Persistence & UI (`server/mp-server.mjs`, `multiplayer.ts`, `storage.ts`, `eventlab.ts`, `engine.ts`, `src/ui/*`)**: Hardened WS server (`127.0.0.1` default, CSWSH `Origin` 403, RFC-6455 masking + Ping/Pong + Close, per-IP/backpressure/reaper, one-time `hasSpawned` anti-cheat, `O(N)` room encode), atomic single-TX IDB flush + full `localStorage` fallback + `isSafeKey()` across all maps + Barn Finds removed from `STARTER_CARS`, EventLab midnight `0` + `evt_*` hijack block + `'hydrant'`, Gamepad API polling/rumble, AutoDrive persistence, `WorldMap` `object-contain` click fix + drag-pan/wheel-zoom, `GarageUI` all 14 tuning sliders, `DriveHud` `SECTOR 0` fix + color-safe redline + `setPointerCapture` + `aria`/dialog semantics.
- **Verification**: `npx tsc --noEmit`: **0 errors**; `npm test`: **19 / 19 PASSED** (`UNIT: 8, INTEGRATION: 2, REGRESSION: 4, SECURITY: 2, SYSTEM: 3`); `npm run build`: **PASS** (`4.60 s`, `dist/index.html` = `0.78 kB`, `three` = `543.31 kB`, unused `three.webgpu` chunk eliminated).
- **Remaining blocker**: Live browser WebGL2 rendering, screenshots, and real-browser FPS/GPU profiling remain **BLOCKED** (container lacks Chromium/`libGL`/`libEGL`/`libgbm`).
