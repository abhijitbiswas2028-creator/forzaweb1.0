# FORZA HORIZON X — Vehicle QA Report (19 Vehicles)

Date: 2026-12-28
Binary/metadata/physics verification: **PASS** · Real-browser visual inspection: **BLOCKED** (no Chromium/WebGL2 in container).

## Vehicle Verification Matrix
| ID | Vehicle | Tris | File (kB) | Wheel Geometry | Tire Alignment Fix | Physics Profile | Cockpit Eye | Status |
|---|---|---:|---:|---|---|---|---|---|
| `c4s` | Porsche 911 C4S Aerokit | 61,307 | 678 | 4 stock wheels | `measureWheelBounds` flush Y=r | H6 TT AWD | Yes | **PARTIAL** (visual BLOCKED) |
| `svj` | Lamborghini Aventador SVJ | 59,424 | 413 | 4 stock wheels | Fixed FL `[-0.047, +0.022]` offset | V12 NA AWD | No | **PARTIAL** (visual BLOCKED) |
| `centenario` | Lamborghini Centenario | 98,165 | 1,175 | 4 stock + steer | Fixed RL/FL/FR cm pivot drift | V12 NA AWD | Yes | **PARTIAL** (visual BLOCKED) |
| `p1gtr` | McLaren P1 GTR | 57,451 | 739 | 4 stock (51 imgs) | Exact `Box3` center | V8 TT RWD | No | **PARTIAL** (visual BLOCKED) |
| `senna` | McLaren Senna | 75,869 | 484 | Donor (`p1gtr`) | Donor centered via `measureWheelBounds` | V8 TT RWD | Yes | **PARTIAL** (visual BLOCKED) |
| `veyron` | Bugatti Veyron | 56,081 | 381 | 4 stock wheels | Exact `Box3` center | W16 TT AWD | Yes | **PARTIAL** (visual BLOCKED) |
| `amggt` | Mercedes-AMG GT | 80,293 | 863 | 4 (`RL` mirrored) | Scene yaw `-0.1953 rad`; `RL` mirrored from `RR` | V8 TT RWD | No | **PARTIAL** (visual BLOCKED) |
| `m3` | BMW M3 (E36) | 56,106 | 556 | 4 stock + steer | Exact `Box3` center | I6 NA RWD | Yes | **PARTIAL** (visual BLOCKED) |
| `r8` | Audi R8 | 100,704 | 836 | 4 stock + glass fix | Exact `Box3` center | V10 NA AWD | No | **PARTIAL** (visual BLOCKED) |
| `gtr` | Nissan GT-R (widebody) | 82,382 | 640 | 4 stock + 4 hubs + steer | Exact `Box3` center | V6 TT AWD | Yes | **PARTIAL** (visual BLOCKED) |
| `c7` | Chevrolet Corvette C7 | 88,033 | 632 | 4 stock + 4 hubs | Exact `Box3` center | V8 NA RWD | No | **PARTIAL** (visual BLOCKED) |
| `gt500` | 1967 Ford Mustang | 57,762 | 462 | 4 stock + steer | Exact `Box3` center | V8 NA RWD | Yes | **PARTIAL** (visual BLOCKED) |
| `demon` | Dodge Challenger Demon | 56,242 | 423 | 4 stock wheels | Exact `Box3` center | V8 SC RWD | No | **PARTIAL** (visual BLOCKED) |
| `r34` | Nissan Skyline R34 GT-R | 55,980 | 441 | 4 stock + glass fix | Exact `Box3` center | I6 TT AWD | No | **PARTIAL** (visual BLOCKED) |
| `c110` | Nissan Skyline 2000 GT-R | 60,247 | 623 | 4 stock + glass fix | Exact `Box3` center | I6 NA RWD | No | **PARTIAL** (visual BLOCKED) |
| `stratos` | Lancia Stratos HF Rally | 55,988 | 504 | 4 stock wheels | Fixed `±5.9 cm` X pivot drift | V6 NA RWD | Yes | **PARTIAL** (visual BLOCKED) |
| `jeep` | Willys Jeep | 57,139 | 613 | 4 stock + steer | Fixed FL `-6.6 cm` X pivot drift | I4 NA AWD | Yes | **PARTIAL** (visual BLOCKED) |
| `urus` | Lamborghini Urus | 56,378 | 804 | 4 stock + glass fix | Exact `Box3` center | V8 TT AWD | No | **PARTIAL** (visual BLOCKED) |
| `concept` | Khronos Car Concept | 82,341 | 758 | 4 stock + glass fix | Fixed `±6.3 cm` X pivot drift | EV AWD | Yes | **PARTIAL** (visual BLOCKED) |

## Confirmed Runtime Protections
- **Driving tire contact**: `car.root.position.y = avgGround` (+ `airLift` only when airborne), wheel `steer.position.y` tracks per-wheel `groundY`, suspension bounce moves `chassis.position.y` only.
- **Materials**: `KHR_materials_transmission` glass converted to reflective tinted glass; opaque `BLEND`-flagged panels keep `depthWrite = true`; rubber tires enforced matte (`roughness >= 0.8`).
- **Customization**: `computeEffectiveSpecs()` verified across all 19 profiles; upgrades & tuning mutate physics mass, power, torque, grip, PI, spring rate, and `diffLock`.
- **Unverified**: Visual inspection of wheel-arch clearance, paint sheen, glass tint, calipers, steering wheel alignment, and interior framing in a real GPU browser (**BLOCKED**).

## Milestone 5 Repair Update — Floating-Wheels / Dropped-Body Fix (2026-12-28)
- **P0 Defect Resolved**: `setRideHeight(0)` previously overwrote `body.position.y` (`+0.572 m` to `+0.977 m` across all 19 GLBs) with `0.000`, sinking every body beneath its four wheels.
- **Fix**: Preserved `car.bodyBaseY = body.position.y` in `src/game/vehicle.ts`, applied `this.bodyBaseY + this.rideHeightOffset` relative to base, mounted wheel/hub pivots at exact authored `mountY = centerVec.y` (or `rrMeasured.center.y` for mirrored `amggt.RL`), preserved `own.rotation.y` on mirrored `amggt.RL`, and removed duplicate `rideHeight` addition on `chassis.position.y` in `src/game/engine.ts`.
- **Automated 19-Car Meshopt Geometry Verification**: **19/19 vehicles (76/76 wheels) PASSED** in `npm test` (`REGRESSION`: `All 19 vehicles: bodyBaseY preservation, exact wheel-arch centers, tire contact, steer/spin stability & AMG GT symmetry`).
- **Real Browser Visual Inspection**: Still **BLOCKED** (no Chromium/`libGL` in container).

## Milestone 6 Update — Orange Supercar (`svj`) & All 16 LODs Verified (2026-12-28)
- Identified orange supercar as **`svj`** (`src/assets/vehicles/svj.glb`, Lamborghini Aventador SVJ — confirmed against all supercar/sports WebP thumbnails).
- Confirmed identical root cause to Milestone 5 (`setRideHeight(0)` wiping `body.position.y = +0.5724` to `0.000`, sinking roof to `+0.571 m` below rear wheels' `+0.729 m`).
- Note on `svj.glb` source asset: front wheels (`FL`/`FR`) are pre-turned slightly in source mesh (`sz.x = 0.543–0.556 m`, `minY = 0.058 m`) relative to rear (`sz.x = 0.353 m`, `minY = 0.000–0.004 m`), matching `src/assets/thumbs/svj.webp`.
- Extended `tests/run-tests.mjs` to decode & validate **all 19 main GLBs + all 16 LOD GLBs = 35 vehicle GLBs**. Result: **PASS** (15/15). Real-browser screenshots: **BLOCKED**.

## Milestone 7 — Embedded Tire Assembly Regression (2026-12-28)
- Identified orange vehicle: **Lamborghini Aventador SVJ**, `svj`, `src/assets/vehicles/svj.glb`.
- Root cause differs from the previous dropped-body defect: SVJ and Centenario front tire primitives were inside the body mesh, while `wheel_*` pivots were detached separately. The tire geometry therefore followed body suspension instead of its wheel. Shared wheel assembly code now extracts tire primitives, excludes identified stray fragments, aligns baked front yaw, and supplies measured centers/radii to renderer and physics.
- SVJ FL/FR/RL/RR mounted center (m), radius (m), and corrected tire minY (m):

| Wheel | Center | Radius | Tire minY |
|---|---|---:|---:|
| FL | `(0.8447, 0.3291, 1.2320)` | 0.3277 | 0.0014 |
| FR | `(-0.8533, 0.3338, 1.2520)` | 0.3267 | 0.0071 |
| RL | `(0.8512, 0.3646, -1.4769)` | 0.3645 | 0.0001 |
| RR | `(-0.8512, 0.3664, -1.4788)` | 0.3627 | 0.0037 |

- Front tread widths are `0.3188 m` and `0.3190 m`; baked yaw corrections are `16°` and `17°`. All 19 main GLBs and 16 LOD GLBs passed geometry, contact, steering/spin, and suspension regression checks. Real browser visual verification remains **BLOCKED**.

## Milestone 8 — Master Audit & Multi-System Repairs (2026-12-28)
- **Additional tire/rim extraction & classification fixes** (`src/game/wheelGeometry.ts`, `src/game/vehicle.ts`):
  - Fixed `DEFAULT_TIRE_RE` typo (`rubber`) and excluded rim/bolt/caliper/disc materials so metallic rims are never flattened to matte rubber; updated `isTireRubberMat()` so `r8`'s `tyre_rin` / `tyre_rin_bolts` are not misclassified as rubber while `Material.002` (`r > 0.305 m`) is measured as the tire.
  - Added `gt500` (`Tread|SideWall`) and `amggt` (`Material.023` RL tire extracted from `body` via `bodyTireSplits`, fixing `InterleavedBufferAttribute`, signed-int normalization, index bounds, and compact U16/U32 index output). Verified `amggt` rear track symmetry around `bodyCenterX = -0.045 m` (within `0.09 m` / `< 0.040 m` half-diff) with `bodyCenterX`-relative RL mirror fallback when needed, and rotated `body` `dims`.
  - Balanced per-mesh sampling in `measureWheelAlignYaw()` and added optional `wheelRadius` offset in `computeResidualWheelDropY()`.
- **Sprung body & ride height architecture** (`src/game/vehicle.ts`): Introduced a `sprungBody` group moving `body`, `steerWheel`, lamps, and decals together in `setRideHeight()`, preserving GLB authored transforms while supporting suspension bounce/roll/pitch cleanly.
- **540° steering wheel & LOD safety** (`src/game/vehicle.ts`, `src/game/registry.ts`): Updated steering wheel animation to 540° **only** on the 5 vehicles that author a `steer` node (`centenario`, `gt500`, `gtr`, `jeep`, `m3`); added `VEHICLES_WITH_LOD` / `hasVehicleLod()` with safe LOD0 fallback when a vehicle has no `_lod1`/`_lod2` asset (only 8 vehicles ship LODs: `c110`, `c4s`, `c7`, `gt500`, `m3`, `r34`, `svj`, `urus`).
- **Customization, damage & cockpit framing** (`src/game/vehicle.ts`, `src/game/vehicles.ts`, `src/game/registry.ts`, `src/game/engine.ts`): Restored `clearcoat`/`iridescence` on `applyPaint(null)`, excluded `gtr` `FrontColor` / calipers from `custom.rim`, clamped `dent()` severity with singular guard + `computeVertexNormals()`, linked `aeroDrag` to `downforce`, zeroed EV turbo/intake/exhaust, aligned optimal tire pressure to `32 psi`, cloned `gearRatios`, tuned `c4s`/`stratos` interior `eye` sightlines, and balanced cockpit exposure (`0.96 -> 1.22`) / `cabinLight` (`0.45 -> 1.15`).
- **Latest verification**: `npx tsc --noEmit` (**0 errors**), `npm test` (**19/19 PASS** covering all 19 main GLBs, 16 LOD GLBs, `svj`, `r8`, `amggt` symmetry & extraction), `npm run build` (**4.60 s**). Real-browser visual inspection remains **BLOCKED**.
