# FORZA HORIZON X — Physics Validation Report

Date: 2026-12-28
Engine: Rapier 3D WASM (`@dimforge/rapier3d-compat@0.21.0`) · Fixed timestep: `60 Hz` (`1/60 s`) · CCD enabled on player vehicle.

## Verified Physics Behaviors (Executed in Node 24)
| Test | Result | Evidence |
|---|---|---|
| Straight acceleration (SVJ, 3 s WOT) | **PASS** | `> 85 km/h` (previously measured `114.3 km/h` in gear 2 @ 6795 rpm), wheels physically spin |
| Hard asphalt braking (1.5 s) | **PASS** | Drops below `45%` pre-brake speed cleanly |
| Handbrake drifting | **PASS** | `skidIntensity >= 0.5`, `|lateralSpeedMs| > 2.5 m/s` |
| Surface friction & detection | **PASS** | `asphalt`, `gravel` (Proving Ground), `grass` (off-road); friction table covers 9 surfaces |
| Mountain elevation (`touge_peak`) | **PASS** | Car rests stably at `y > 55 m` on Kuroshio Summit |
| Elevated bridge (`akagi_bridge`) | **PASS** | Car rides stably at `y > 5.0 m` over Akagi Bay |
| Static wall collision & damage | **PASS** | Player hits static Rapier cuboid barrier without tunneling; fires delta-V impact & reduces health |
| Vehicle recovery (`recoverVehicle()`) | **PASS** | Restores off-road vehicle cleanly to nearest road within `< 0.5 m` |
| 4-car AI+Physics endurance (600 ticks @ 60 Hz) | **PASS** | All 4 cars move `> 40 m`, 0 NaNs, 0 body leaks, **`mean=0.18 ms, p95=0.27 ms, max=0.41 ms`** |
| LSD torque bias & clutch slip | **PASS** | Implemented in `applyVehicleForces()`, compiles cleanly, zero instability in 600-tick endurance |
| Non-recursive `heightAt()` across quadrants | **PASS** | Finite values across all tested districts/coordinates |

## Remaining Physics Checks (Not Exhaustively Tested Yet)
- Individual verification of `ice`, `wet_asphalt`, `dirt`, `sand`, `kerb` dynamic lap-time deltas in automated scenarios (**PARTIAL** — formulas present and active).
- High-speed multi-car pileup recovery & prolonged upside-down flip recovery in real browser (**NOT TESTED** visually).
- Manual gearbox `Q`/`E` shifting feel and steering sensitivity on physical gamepad/keyboard (**BLOCKED** — no browser).

## Milestone 5 Update — Wheel/Body Transform Sync (2026-12-28)
- Removed duplicate `rideHeight` offset on `chassis.position.y` in `src/game/engine.ts` (`chassis.position.y` now carries pure spring suspension travel `clamp(avgRest - avgComp, -0.07, 0.09)`).
- Preserved `bodyBaseY` (`+0.572..+0.977 m`) and exact authored arch `mountY` so wheel steering, rolling, and suspension travel match Rapier physics telemetry without sinking the body or lifting wheels above arches.
- Re-verified `npm test` (**15/15 PASSED**).

## Milestone 6 Update — SVJ & 16-LOD Contact Verification (2026-12-28)
- Re-verified `svj.glb`, `svj_lod1.glb`, `svj_lod2.glb`, and all remaining 14 LOD GLBs after Milestone 5 `bodyBaseY` & `mountY` repair: zero body drop, zero wheel-above-roof errors, exact authored arch alignment.
- `npm test`: **15/15 PASSED**.

## Milestone 7 — Wheel Geometry and Ground Synchronization (2026-12-28)
- Physics wheel X/Z centers and tire radii are updated from each loaded complete wheel assembly, including rubber extracted from body meshes. The existing spring sampling point keeps a `+0.08 m` local-Y tuning offset and its vertical clearance formula uses `0.65 × radius`; this is a simplified spring model, not an exact tire raycast. The rendered tire assemblies use the measured centers and actual sampled ground heights.
- The vehicle uses `RoadGraph.heightAndSurfaceAt()` for ground samples; there are no Rapier wheel raycasts or raycast origins in this implementation. Player and rival wheels now apply only the residual vertical displacement after root pitch/roll, avoiding the previous double slope correction.
- Regression coverage passed for four wheels on all 19 main GLBs and all 16 LODs, including suspension, steering, rolling, tire-ground contact, and AMG GT rear symmetry. `npm test`: **15/15 PASS**; `npx tsc --noEmit`: **PASS**; production build: **PASS**.
- Real-browser suspension/road-contact observation remains **BLOCKED** pending a browser with WebGL.

## Milestone 8 — Physics Stability, Forces & Performance Update (2026-12-28)
- Combined all static environment colliders into **1 shared fixed Rapier `RigidBody`** (eliminated 2,500+ separate fixed bodies): 4-car 60 Hz physics step dropped from `mean=0.30 / p95=0.57 / max=1.91 ms` to **`mean=0.18 / p95=0.33 / max=0.64 ms`** (0 body leaks across 600 ticks).
- Fixed: manual transmission isolated to `v.isPlayer` (AI auto-shifts), reverse service braking, slope-tangent 3D tire forces (full force retained on steep Touge grades), Newton-safe anti-roll bar clamping, slammed `-0.06` ride-height safety floor clearance, axis-specific boundary reflection, deterministic `simTime` collision cooldown + vertical `dvy` landing impact detection, upside-down singularity recovery, driven-axle RPM radius, `NaN`/negative `dt` guard, idempotent double-dispose, `equilibriumY` interpolation, and continuous `RoadGraph` segment projection + analytical Danger Sign launch ramps.
- `npm test`: **19 / 19 PASS**; `npx tsc --noEmit`: **0 errors**; `npm run build`: **PASS**. Real-browser driving observation remains **BLOCKED**.
