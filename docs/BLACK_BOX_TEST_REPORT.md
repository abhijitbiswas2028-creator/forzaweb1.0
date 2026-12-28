# FORZA HORIZON X — Black-Box Test Report

**Date:** 2026-12-28  
**Environment:** Linux container (`node v24.22.2`, 4 vCPU, 15 GiB RAM). **No Chromium/Firefox/Edge/Safari binary and no `libGL`/`libEGL`/`libgbm` installed.**

## Honest Execution Status

> [!WARNING]
> True external player-level black-box testing (launching a browser, pressing keyboard/mouse/gamepad controls, visually observing rendered frames, listening to live Web Audio, reloading the browser tab, testing fullscreen) is **BLOCKED** in this container. No mocked browser actions are reported as PASS.

| Player Journey Scenario | Status | Notes |
|---|---|---|
| 1. Open app, loading bar & main menu | **BLOCKED** | Requires real browser; `dist/index.html` (`0.78 kB`) builds cleanly |
| 2–7. Garage entry, car switching, exterior/interior orbit | **BLOCKED** | Verified via code/GLB tests only; GPU visuals untested |
| 8–13. Drive accel, brake, reverse, steer, drift | **PARTIAL** | Rapier physics loop PASS in Node; human keyboard/gamepad feel BLOCKED |
| 14–19. Camera switch, city/touge/bridge/tunnel/off-road | **BLOCKED** | Road winding P0 fixed mathematically; live visual check BLOCKED |
| 20–24. Trigger activities, race start/finish, rewards, save | **PARTIAL** | Route continuity, EventLab, and save validation PASS in Node; UI flow BLOCKED |
| 25–26. Browser reload & save recovery | **BLOCKED** | IndexedDB atomic transaction logic updated; live reload untested |
| 27–28. Graphics settings & sound settings | **BLOCKED** | Preset wiring & audio limiter/cleanup fixed; live GPU/audio untested |
| 29. Multiplayer live rooms (2 clients) | **PASS** (headless WS) | Verified via 2 genuine RFC-6455 WebSocket clients in Node (`tests/run-tests.mjs`); browser UI render BLOCKED |
| Invalid actions (bad save import, missing WS, bad JSON) | **PARTIAL** | Node security tests PASS; browser refresh-during-load / tab-hide BLOCKED |
