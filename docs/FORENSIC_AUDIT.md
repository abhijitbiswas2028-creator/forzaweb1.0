# FORZA HORIZON X — Phase 0 Forensic Audit Report

Date: 2026-12-28
Repository: `/workspaces/forzaweb1.0`
Stack inspected: TypeScript 5.9.3, React 19.2.6, Vite 7.3.7, Three.js 0.180.0, Tailwind CSS 4.1.17.

## 1. Existing Architecture Map

- Entry: `index.html` → `src/main.tsx` (no StrictMode) → `src/App.tsx`.
- Core engine: monolithic `src/game/engine.ts` (932 lines) owns WebGLRenderer, two scenes (`drive`, `garage`), manual fixed-substep kinematic vehicle loop, simple circle/AABB collision, NPC loop, particles, minimap canvas drawing, localStorage persistence, and input listeners.
- Supporting modules:
  - `src/game/registry.ts` (91 lines): static vehicle table (19 GLBs), `import.meta.glob(..., { eager: true })` URL map, wheel options, `carMeta.json` lookup (with Senna wheel donor patch).
  - `src/game/assets.ts` (61 lines): GLTFLoader + MeshoptDecoder cached loader, `evictOldCars`, `disposeObject`, `loadTexture`.
  - `src/game/vehicle.ts` (330 lines): `CarModel` assembly (body, steer pivot, 4 wheel pivots, donor rims, raycast lamps, vertex dent deformation + scratch decals).
  - `src/game/world.ts` (459 lines): single closed 16-point CatmullRom loop (`y = 0`), single `1600×1600` terrain mesh, lake circle, 38 environment GLBs instanced in 220 m chunks with Euclidean visibility culling.
  - `src/game/audio.ts` (79 lines): 3-oscillator Web Audio engine synth + bandpass noise skid + lowpass thud.
- UI: monolithic `src/App.tsx` (270 lines) containing `Logo`, `Stat`, `Garage`, `DriveHud`, `MiniMap`, `Credits`.
- Build: `vite.config.ts` uses `vite-plugin-singlefile`, bundling the entire app and all 20 MB of binary assets into a single **27.4 MB `dist/index.html`**.

## 2. Source Directory Map

```
src/
  App.tsx
  index.css
  main.tsx
  vite-env.d.ts
  utils/cn.ts
  game/
    assets.ts
    audio.ts
    carMeta.json
    engine.ts
    registry.ts
    vehicle.ts
    world.ts
  assets/
    asset-manifest.json
    environments/ (38 .glb files)
    textures/ (asphalt.jpg, asphalt_n.jpg, grass.jpg, sky.jpg)
    thumbs/ (19 .webp files)
    vehicles/ (19 .glb files + lod/ 16 _lod1/_lod2.glb files)
tools/ (offline asset acquisition/processing scripts)
```

## 3. Technology Inventory

| Area | Before | Target |
|---|---|---|
| Bundler | Vite 7 + `vite-plugin-singlefile` (27.4 MB HTML) | Vite 7 code-split + separate cacheable assets |
| Renderer | `THREE.WebGLRenderer` only | WebGPU capability probe + hardened WebGL2 fallback + quality profiles |
| Physics | Custom 2D kinematic velocity/yaw integration + circle/box pushout | Rapier 3D WASM (`@dimforge/rapier3d-compat` 0.21.0) rigid bodies + 4-wheel Pacejka raycast suspension |
| World | Single flat loop (`y = 0`), static 1600×1600 plane | Connected Japan-inspired multi-district road graph with real elevation, chunk streaming, A* GPS routing |
| Persistence | Bare `localStorage` (`fhx-save-v1`) | Versioned IndexedDB with migration, validation, backup/recovery |
| Audio | 3-oscillator fixed engine synth | Multi-engine-type layered Web Audio + surface noise + weather/ambience + original music + clean `dispose()` |
| Multiplayer | None | Real Node WebSocket authoritative room server (`server/mp-server.mjs`) + honest client + offline ghost laps |

## 4. Working Feature Inventory (Preserved)

- 19 GLB vehicles with CC BY / CC0 manifest attribution (`ASSET_CREDITS.md` + in-game Credits modal).
- 38 GLB environment assets + 4 Poly Haven textures + 19 vehicle thumbnails.
- 16 LOD1/LOD2 vehicle meshes for 8 cars.
- Meshopt-compressed GLB decoding via `MeshoptDecoder`.
- Basic garage exterior/interior preview, paint swapping, donor wheel swapping, rim colour.
- Basic driving controls (keyboard + touch), vertex dent damage + scratch decals, headlights/brake/reverse/indicators.
- Basic traffic + 4 rivals on the loop.

## 5. Defect Classification

### P0 (Critical / Blocking)
- None preventing initial compile (`tsc --noEmit` and `vite build` pass cleanly).
- **Single-file 27.4 MB bundle** blocks initial load and prevents real asset streaming/caching in browsers.

### P1 (Core Systems Unreliable / Defective)
1. **`evictOldCars()` corrupts shared resources** (`src/game/assets.ts:42-50`): disposes geometry/textures of cached GLBs even when active `CarModel` instances or wheel donors still share them.
2. **Memory & listener leaks in `Game.dispose()`** (`src/game/engine.ts:139-149, 927-932`): canvas `pointerdown`/`pointerup`/`pointermove`/`wheel` listeners are never removed; `car`, `npcs`, `world`, `smoke`, `sparks`, `sky`, `env`, and `AudioContext` are never disposed.
3. **Permanent failure caching** (`src/game/assets.ts:17-22`): failed asset loads cache `Promise<null>` forever, blocking retries.
4. **`repair()` teleports car visually to origin** (`src/game/engine.ts:387-391`): calls `selectCar()`, which sets `car.root.position.set(0, 0, 0)` even while driving/paused.
5. **Hardcoded flat road/NPC elevation** (`src/game/world.ts`, `src/game/engine.ts:644`): road ribbons hardcode `(0, 1, 0)` normals and `y = 0.02`; `placeNpc()` hardcodes `y = 0.02`.
6. **Hardcoded wheel-index access without guard** (`src/game/engine.ts:514-517`): assumes `wheels.length >= 4` and non-zero wheelbase/track.
7. **Corrupted `amggt` wheel metadata** (`src/game/carMeta.json`): FL/FR/RL/RR exhibit ~16° yaw skew and mismatched RL radius `0.273` vs `0.34`.
8. **No Rapier 3D / true tyre / drivetrain / weight-transfer physics**: missing slip ratio/angle, torque curve, manual gears, differential, ABS/TCS/ESC, aero downforce, surface types beyond binary on/off road.
9. **DecalGeometry leak** (`src/game/vehicle.ts:288-291`): empty generated decal geometries are not disposed.
10. **Fake minimap "bigMap" toggle** (`src/App.tsx:249`, `src/game/engine.ts:822`): zooms out inside the same tiny circular canvas instead of opening an interactive world map with GPS routing.
11. **Missing `Audio.dispose()`**: AudioContext and oscillators are never closed/stopped.
12. **Fragile `localStorage` persistence**: no schema version, migration, validation, or backup recovery.
13. **Monolithic single loop**: no world streaming, road graph, weather/seasons/time-of-day, campaign progression, event disciplines, upgrades/tuning, EventLab, or multiplayer.

### P2 (Important Incomplete Functionality)
- No WebGPU detection or graphics quality tiers (`low`/`medium`/`high`/`ultra`) beyond DPR + shadow toggle.
- No true vehicle collection ownership/purchase/comparison/favourites/sorting.
- No performance upgrades or tuning affecting simulation.
- No race disciplines (Circuit, Street, Touge, Drag, Drift, Time Attack + ghosts, Rally, Rush, Showcase).
- No open-world activities (speed traps, drift zones, danger signs, landmarks, barn finds, road discovery).
- No player properties / customizable garages / EventLab.
- No accessibility settings (text size, high contrast, colour-safe, remappable keys, radar, AutoDrive).

### P3 (Visual / UX / Optimization)
- Sky is a single static equirectangular JPG with no sun/moon/day-night/clouds/weather.
- No tyre skid-mark ribbons, rain/snow/water spray, or bloom post-processing.
- No hidden development diagnostics overlay.
- Temporary unreferenced screenshots (`_t.jpg`, `_t2.jpg`) exist in repository root.

## 6. Architectural Risks & Repair Order

1. **Build & Core Infrastructure**: decouple `vite-plugin-singlefile`, add `types.ts`, `storage.ts` (IndexedDB v2), `renderer.ts` (WebGPU probe + WebGL2 + quality profiles), fix `assets.ts` (ref-counting + retry + dispose).
2. **Data & Vehicle Model**: rich `vehicles.ts` specs + `computeEffectiveSpecs()`, fix `amggt` wheel metadata, upgrade `CarModel` PBR finishes + leak-free disposal + local-space lamp raycast.
3. **World & Road Graph**: `roadGraph.ts` (Akagi Bay & Kuroshio Region with 5 districts, real elevation, A* routing) + `world.ts` (chunk streaming, sloped ribbons, activities, seasonal foliage).
4. **Simulation**: `physics.ts` (Rapier 3D WASM rigid bodies + 4-wheel Pacejka raycast suspension), `ai.ts` (modular racing AI + traffic), `environment.ts` (day/night + weather + seasons), `vfx.ts` (pooled particles + skid marks), `cameras.ts` (6 cameras).
5. **Gameplay & Social**: `events.ts` (9 disciplines + ghosts), `progression.ts` (campaign, XP, credits, properties), `eventlab.ts` (validated custom events), `audio.ts` (layered synth + ambience + music), `multiplayer.ts` + `server/mp-server.mjs`.
6. **Modular UI**: split `src/App.tsx` into `src/ui/*` with full real wiring, accessibility, interactive map, and toggleable diagnostics (`F3`).
7. **Verification**: `npm test` (real Node physics/graph/storage/EventLab/MP tests), `tsc --noEmit`, `vite build`, and documented limits (no headless Chromium installed in this environment).

## 7. Post-Audit Validation Status (2026-12-28)
- All original P0/P1 architectural defects identified above have been repaired and covered by automated verification (`npm test`: 14/14 passed, `npx tsc --noEmit`: 0 errors, `npm run build`: `dist/index.html` = `0.78 kB`).
- Additional defects found and fixed in Milestone 4: WS frame/buffer/rate limits & validation (`server/mp-server.mjs`), save import sanitization & `customEvents` validation (`src/game/storage.ts`), fabricated drag reaction time (`src/game/engine.ts`), and `AudioEngine` timeout tracking (`src/game/audio.ts`).
- Note: `src/assets/environments/` contains **39 `.glb` files** (`38` environment props + `rim.glb` wheel donor), all binary-valid.
- See [FINAL_VERIFICATION_REPORT.md](./FINAL_VERIFICATION_REPORT.md) for the consolidated G1–G17 gate matrix and remaining real-browser blocker.
