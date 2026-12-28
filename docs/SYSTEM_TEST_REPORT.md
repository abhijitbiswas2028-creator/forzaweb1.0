# FORZA HORIZON X — System Test Report

**Date:** 2026-12-28

| System Test | Scope | Status | Evidence / Blocker |
|---|---|---|---|
| **A — Garage to Driving** | Select car, load, enter world, drive, return, switch car, locked-car preview guard | **BLOCKED** (browser UI) | Logic & vehicle swaps verified in Node; live browser rendering BLOCKED |
| **B — Full Race Lifecycle** | Event catalog routes (10 events / 9 disciplines), AI lap crossing fix, live standing rank, checkpoint Y-check, results, tier creditBonus, save | **PARTIAL** | All 10 routes + 600-tick Proving Ground race PASS in Node; interactive UI finish BLOCKED |
| **C — World Exploration** | Festival Plaza → Metro → Coast → Touge → Rural Valley connectivity, A* GPS, chunk streaming | **PASS** (graph/logic) · **BLOCKED** (visual streaming) | `RoadGraph.verifyIntegrity()` + cross-district A* + 1,200-tick traffic traversal PASS |
| **D — Weather / Lighting / Seasons** | Day/night, rain/storm wetness, snow, Spring sakura petals, Autumn falling leaves, cockpit exposure balance | **BLOCKED** | Code paths verified; live rendering BLOCKED |
| **E — Vehicle Customization** | 14 tuning sliders (incl. newly wired `toeFront` & `antiRollRear`), paint/finish/clearcoat restore, caliper stock reset, wheel swap preserves damage | **PARTIAL** | Math/physics spec delta PASS in Node; live visual material swap BLOCKED |
| **F — Extended Gameplay / Soak** | 600-tick multi-car Rapier endurance + body leak check (`bodyCount` constant) + 1,200-tick traffic + GPU `InstancedMesh`/`skidMesh`/`audio` loop source cleanup | **PARTIAL** | Node physics soak PASS (0 body leaks); extended browser heap/GC soak BLOCKED |
| **G — Live Multiplayer** | 2 genuine RFC-6455 clients connected to `server/mp-server.mjs`, room sync, ping/pong, chat, anti-cheat, CSWSH block | **PASS** | Automated live WS system & security tests PASSED |
