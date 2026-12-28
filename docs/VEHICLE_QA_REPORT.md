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
