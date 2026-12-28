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
