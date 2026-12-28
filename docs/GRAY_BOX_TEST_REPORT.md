# FORZA HORIZON X — Gray-Box Integration Test Report

**Date:** 2026-12-28

## Subsystem Boundaries Verified

| Boundary | Interactions Verified | Status | Evidence |
|---|---|---|---|
| **Vehicle GLB ↔ Physics Wheel Geometry** | Decoded rubber-tire centers & radii (`SVJ`, `Centenario`, `AMG GT`, `R8`, `GT500`, `Senna+P1GTR`, all 19 main + 16 LODs) fed identically to `steer.position` and `PhysicsWorld.createVehicle()` | **PASS** (math/binary) · **BLOCKED** (visual GPU) | `tests/run-tests.mjs` `[REGRESSION] All 19 vehicles + 16 LODs` |
| **Physics ↔ RoadGraph & Ramps** | Sloped ribbons, elevated Akagi Cross-Bay Express Bridge (`y > 5 m`), Kuroshio Touge (`y > 55 m`), gravel vs grass surfaces, analytical Danger Sign launch ramps (`lip > base + 1.2 m`), slammed `p1gtr` `-0.06 m` clearance | **PASS** | `tests/run-tests.mjs` `[INTEGRATION]` + `[REGRESSION]` |
| **Asset Loader ↔ Rendering / Vehicles** | 78 manifest files + 19 thumbs verified with GLB v2 headers; ref-counted `loadAndRetainModel()` & generation-guarded `disposeAllCachedAssets()`; missing LOD1 gracefully falls back to LOD0 | **PASS** (disk/source) · **BLOCKED** (GPU upload) | `tests/run-tests.mjs` `[INTEGRATION] Assets` |
| **World ↔ AI & Traffic** | 4 AI rivals + player physics endurance run (600 ticks, manual player mode doesn't lock AI in 1st gear), 8 civilian traffic agents across 1,200 ticks & intersections, hidden traffic Rapier colliders cleanly disabled | **PASS** | `tests/run-tests.mjs` `[SYSTEM]` + `[REGRESSION]` |
| **Campaign ↔ Storage ↔ EventLab** | Unowned Barn Find classics (`gt500`, `c110`), validated `customEvents`, midnight `0`, official ID namespace isolation, atomic IDB flush & full `localStorage` fallback | **PASS** (Node unit/logic) · **BLOCKED** (live browser IDB) | `tests/run-tests.mjs` `[UNIT]` + `[SECURITY]` |
| **WebSocket Server ↔ Dual Clients** | 2 live RFC-6455 clients, room isolation, snapshot sync, chat, ping/pong, CSWSH `403`, `(0,0)` teleport block, oversized frame close | **PASS** | `tests/run-tests.mjs` `[SYSTEM]` + `[SECURITY]` |
| **Environment ↔ Rendering / Audio** | Wetness passed to `audio.update()` (`wet_asphalt` noise), spring sakura/autumn leaves particle layers, texel-snapped sun shadow target, dynamic `shadowSize` & `anisotropy` preset wiring | **PARTIAL** (code verified; live GPU/audio BLOCKED) | Source audit + `tsc --noEmit` |
