# FORZA HORIZON X — White-Box Test Report

**Date:** 2026-12-28  
**Tooling:** `esbuild` + `node:assert/strict` (`tests/run-tests.mjs`), `tsc --noEmit` (strict mode, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).  
*Coverage note:* Code coverage instrumentation (`c8`/V8 coverage) was not configured in `package.json`; test results reflect explicit assertion suites rather than fabricated percentage figures.

## Modules Audited & White-Box Tested

- `src/game/wheelGeometry.ts`: tire extraction (SVJ `WheelTireBump`, Centenario `pneu.005`/`TIRE32`, AMG GT `Material.023`), stray fragment detachment, R8 `Material.002` rubber vs `tyre_rin` alloy rim classification, GT500 `Tread`/`SideWall`, interleaved/normalized attribute extraction, yaw straightening, residual slope drop math.
- `src/game/vehicle.ts`: `bodyBaseY` preservation, `sprungBody` ride height keeping steering wheel/lamps/decals attached, `applyPaint(null)` clearcoat/iridescence restore, `custom.rim` & `caliper` guards, `dent()` severity clamping & normal recomputation, LOD fallback for cars lacking `_lod1/_lod2.glb`.
- `src/game/physics.ts`: `dt` validation (`NaN`, negative, cap), zero-mass/empty-`gearRatios` guards, single shared fixed static body, manual transmission isolated to player (AI auto-shifts), reverse service braking, slope-tangent 3D tire forces, Newton-safe anti-roll bars, slammed ride height `-0.06` stability, axis-specific boundary reflection, deterministic `simTime` cooldown, idempotent double-dispose.
- `src/game/roadGraph.ts`: node connectivity BFS, endpoint continuity (`< 0.05 m`), 0 NaNs, CCW `+Y` road triangle winding across ALL 16 segments, unified `heightAt === heightAndSurfaceAt().y`, analytical launch ramps, smooth continuous Touge slope projection, admissible travel-time A*.
- `src/game/vehicles.ts`: 19 vehicle profiles, input clamping, EV turbo block, PI delta, tuning mutation, immutable `gearRatios`.
- `src/game/events.ts`: all 10 official events across 9 disciplines, auto-oriented segment continuity (`step < 20 m`), `isLoop` classification.
- `src/game/eventlab.ts`: midnight `timeOfDay: 0` preservation, `evt_*` ID hijack protection, `UNSAFE_KEYS`, strict numeric parsing (rejecting `null`/`''`), `'hydrant'` prop allowlist.
- `src/game/storage.ts`: v1→v2 migration, corruption recovery, Barn Find classics removed from `STARTER_CARS`, `activeProperty ∈ ownedProperties`, invalid 5-char hex rejection, `__proto__` guards across all dictionaries, allowlisted garage props, finite ghost coords, atomic single-transaction IDB flush, full `localStorage` fallback.
- `src/game/renderer.ts`: `probeWebGpu()` non-GPU fallback, `QUALITY_SPECS` MSAA (`4` on HIGH/ULTRA), `shadowSize` resizing, `lastAppliedScale` hysteresis dynamic resolution.
- `server/mp-server.mjs`: RFC-6455 handshake/GUID, CSWSH `Origin` 403 block, masked-frame requirement, Ping/Pong, oversized frame drop, `(0,0)` alternate-tick teleport block, `O(N)` room snapshot encode.

## Automated Results

- `npx tsc --noEmit`: **PASS** (0 errors)
- `npm test` (`tests/run-tests.mjs`): **19 / 19 PASSED** (UNIT: 8, INTEGRATION: 2, REGRESSION: 4, SECURITY: 2, SYSTEM: 3)
