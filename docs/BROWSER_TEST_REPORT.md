# FORZA HORIZON X — Browser Test Report

Date: 2026-12-28
Status: **BLOCKED**

## Environment Blocker Evidence
Executed system checks confirmed:
- No `chrome`, `chromium`, `chromium-browser`, `firefox`, `playwright`, or `xvfb-run` installed.
- `/usr/bin/www-browser` is a non-graphical text alias.
- `/usr/lib/x86_64-linux-gnu/` lacks `libgbm*`, `libEGL*`, and `libGL*`.
- No GPU/Vulkan diagnostic binaries (`glxinfo`, `vulkaninfo`) installed.

## Blocked Browser Test Cases
- Real browser startup, loading screen, WebGL2 context init, WebGPU adapter init & fallback.
- Browser console errors, network waterfall, failed assets, and AudioContext unlock after user gesture.
- Interactive gameplay journey (Main Menu -> Garage -> all 19 cars -> driving all 5 districts -> weather/time -> Map GPS -> all 9 event disciplines -> IndexedDB reload persistence).
- Live 17-screenshot visual QA capture.
- Real browser FPS, 1% low, GPU frame times, draw calls, and extended-session JS heap leak profiling.

## Unblock Instructions
Run on a machine/container with Chromium/Chrome/Edge/Firefox and WebGL2:
```bash
npm run build
npm run preview
# Optional local multiplayer server in a second terminal:
npm run mp-server
```
Follow the checklist in [VISUAL_QA_REPORT.md](./VISUAL_QA_REPORT.md) and press `F3` to toggle the Diagnostics Overlay.
