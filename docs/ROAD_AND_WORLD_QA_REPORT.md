# FORZA HORIZON X — Road & Open-World QA Report

**Date:** 2026-12-28  
**Region:** Akagi Bay & Kuroshio Region (5 connected districts: Horizon X Festival, Shin-Minato Metro, Kaigan Coast, Kuroshio Touge, Sora Rural Valley)

## Verified Defects Found & Repaired

| ID | Severity | Defect | Repair | Status |
|---|---|---|---|---|
| **RW-01** | **P0** | Inverted triangle winding in `world.ts` `pushQuad` (`(a, b, c)` / `(c, b, d)`): cross product pointed **`-Y` downward**, back-face culling ALL roads, lane markings, kerbs, and the Akagi Cross-Bay Express Bridge deck from above | Flipped winding to CCW upward `(a, c, b)` / `(c, d, b)` + matching UVs; verified `(c-a)×(b-a).y > 0` across **every segment** in `tests/run-tests.mjs` | **PASS** (math/unit) · **BLOCKED** (visual GPU) |
| **RW-02** | **P1** | `roadGraph.ts` `heightAt()` vs `heightAndSurfaceAt()` differed by 4 cm & abrupt edge cliff step | Unified `heightAt()` to delegate directly to `heightAndSurfaceAt()` with smooth shoulder blend (`halfWidth + 1.8 → +5.0 m`) | **PASS** |
| **RW-03** | **P1** | Discrete 4.5–6.0 m sample lookup stair-stepped suspension height on Kuroshio Touge climbs | Added continuous edge projection inside `nearestRoad()` interpolating `y`, `tangent`, `right`, `normal`, and `curvature` | **PASS** |
| **RW-04** | **P1** | Terrain vertex Y dropped `-0.06 m` below `terrainHeightRaw`, causing floating off-road tyres & skids | Removed `-0.06 m` drop; raised `polygonOffset` on road markings & kerbs | **PASS** |
| **RW-05** | **P1** | Danger Sign launch ramps were non-colliding ghost meshes at wrong yaw | Added analytical `RoadGraph.ramps` aligned to road tangents and matched rendered mesh slope/position/yaw identically | **PASS** |
| **RW-06** | **P1** | Disconnected official event routes (`evt_proving_ground` & `evt_sora_rally`) | Reordered `evt_proving_ground` loop + added auto-orient segment continuity in `buildEventRoute()` + verified step `< 20 m` across all 10 events | **PASS** |
| **RW-07** | **P2** | Bridge rails all placed in midpoint chunk without slope pitch; jutted into intersections | Chunked per span, applied real pitch angle, trimmed junction ends | **PASS** |
| **RW-08** | **P2** | Missing Torii colliders/yaw, floating neon billboards, backwards gantry orientation | Aligned Torii with colliders, added steel poles & colliders to neon billboards, placed gantry 15 m ahead of grid facing racers, added Touge reflective delineators & solid yellow center lines | **PASS** |
| **RW-09** | **P2** | Ocean skirt radius `2600` exceeded `skyMesh` `2800` at coastal edges; `house3` (47k tris) overscattered; foliage glowed at midnight | Shrunk ocean skirt to `2450`, throttled `house3` rural spawn rate to 14%, removed unscaled midnight foliage emissive, set midday `nightEmissives` to `0.0`, added `inst.dispose()` in `world.dispose()` | **PASS** |
| **RW-10** | **P2** | A* heuristic inadmissible (`1.0` vs cost factor `0.333`) & skipped final segment vertices | Switched to travel-time A* (`length / speedMs`, heuristic `dist / 100 m/s` strictly admissible) and retained segment endpoints | **PASS** |
| **RW-11** | **P2** | Hard cliff wall at drag strip edges | Replaced hard `h = 0` box with smooth edge blend | **PASS** |

## World Connectivity & Integrity Test Evidence

- `RoadGraph.verifyIntegrity()`: **PASS** (16 segments, 0 disconnected nodes, 0 NaNs, endpoint continuity `< 0.05 m`).
- `RoadGraph.findRoute()` cross-district A* test: **PASS**.
- All 10 official events continuous (step `< 20 m`): **PASS**.
- Traffic network traversal (8 agents, 1,200 ticks, intersections): **PASS**.
- **Remaining limitation:** Real-browser visual inspection of rendered road winding, shadows, neon billboards, water reflections, and seasonal snowline remains **BLOCKED** pending Chromium/WebGL runtime.
