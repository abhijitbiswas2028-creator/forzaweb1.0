# FORZA HORIZON X — Browser Compatibility & Graphics API Report

**Date:** 2026-12-28

## Graphics API Architecture Decision

- **Compatibility Baseline:** Hardened **WebGL2 (`THREE.WebGLRenderer`)** with ACES Filmic tone mapping, MSAA `WebGLRenderTarget` (`samples: 4` on `HIGH`/`ULTRA`) inside `EffectComposer`, `UnrealBloomPass`, custom GLSL sky dome, `DecalGeometry` damage scratches, and PMREM IBL.
- **WebGPU Evaluation (Three.js `0.180.0`):**
  - Audited against official Three.js `0.180+` & WebGPU support docs (accessed `2026-12-28`, see [BROWSER_TECHNOLOGY_RESEARCH.md](./research/BROWSER_TECHNOLOGY_RESEARCH.md)).
  - **Defect caught & fixed:** Previously, `RenderPipeline` constructed `THREE.WebGLRenderer({ canvas })` first and then attempted `new WebGPURenderer({ canvas })` on the same WebGL2-locked canvas (which returns `null` per Canvas spec). Now `probeWebGpu()` checks `isSecureContext`, `navigator.gpu`, and `requestAdapter()` cleanly **without** fighting the WebGL2 canvas context and honestly reports `"webgl2"` while WebGL2 renders frames.
  - Full WebGPU rendering requires migrating the GLSL sky shader, `EffectComposer`/`UnrealBloomPass`, and PMREM generation to TSL (`three/tsl`) node graphs on a fresh pre-context canvas; therefore **WebGL2 remains the verified default baseline**.

## Browser Support Matrix

| Browser / Platform | WebGL2 Path | WebGPU (2026 Doc Status) | Tested Live Here? | Status |
|---|---|---|---|---|
| **Google Chrome** (Windows/macOS/Linux) | Baseline supported | Default Win/macOS/ChromeOS; partial Linux | No (no binary/GL in container) | **BLOCKED** |
| **Microsoft Edge** (Windows/macOS) | Baseline supported | Default Win/macOS | No (no binary/GL in container) | **BLOCKED** |
| **Mozilla Firefox** (Windows/macOS/Linux) | Baseline supported | Default Win (v141+) & Apple Silicon macOS (v145+) | No (no binary/GL in container) | **BLOCKED** |
| **Apple Safari** (macOS/iOS 26+) | Baseline supported | Default macOS/iOS 26+ | No (Linux container) | **BLOCKED** |
| **Node.js v24.22.2** (headless probe check) | N/A | `probeWebGpu()` returns `{ available: false }` cleanly | **Yes** (`npm test`) | **PASS** |

## Responsive & Input Enhancements Verified in Code

- Viewport resize handling (`window.resize`), `MainMenu` & `MultiplayerUI` scrollability (`overflow-y-auto`), `WorldMap` exact `object-contain` letterbox click projection + drag-pan + wheel-zoom, `DriveHud` touch `setPointerCapture`.
- Gamepad API polling (`navigator.getGamepads()`, deadzone `0.12`, analog triggers/steer, buttons for handbrake/shifts/camera/lights/pause, dual-rumble impact feedback) added in `src/game/engine.ts`.
- `visibilitychange` & `pagehide` handlers flush IndexedDB saves, suspend/resume Web Audio (incl. iOS `interrupted` state), and clear stuck keyboard/touch inputs.
- **Not yet tested in live devices/resolutions (1280×720 → ultrawide, DPI scaling, fullscreen, controller hardware):** **BLOCKED** pending physical browser environment.
