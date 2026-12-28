# FORZA HORIZON X — Performance Report

Date: 2026-12-28
Host: Linux `6.8.0-1073-azure` x86_64 · 4 vCPUs · 15 GiB RAM · No GPU / browser runtime in container.

## 1. Real Measurements Collected (Non-Browser)
| Metric | Actual Value | Status |
|---|---|---|
| Initial HTML payload (`dist/index.html`) | **0.78 kB** (`gzip 0.42 kB`) — down from 27,417 kB | **PASS** |
| Code-split JS chunks | `react` 11.21 kB · `index` 579.42 kB · `three` 699.17 kB · lazy `three.webgpu` 585.29 kB · `rapier` 4,334.40 kB (`gzip 1,644.49 kB`) | **PASS** |
| Rapier 3D physics step (4 dynamic cars @ 60 Hz, 600 ticks) | **`mean = 0.18 ms`, `p95 = 0.27 ms`, `max = 0.41 ms`** | **PASS** |
| Traffic update (8 agents, 1,200 ticks) | `33.5 ms` total (`0.028 ms/tick`) | **PASS** |
| Rapier body count stability | Constant across 600 ticks (0 leaks) | **PASS** |
| Browser FPS / 1% low / GPU frame time / JS heap / Draw calls | Not measurable without Chromium/WebGL2 | **BLOCKED** |

## 2. Identified Potential Bottlenecks (For Real-Browser Profiling)
1. **`house3.glb` (47,374 tris, 48 materials)** — dramatically heavier than other buildings (`bld1`–`bld6`: 1,423–2,705 tris).
2. **`p1gtr.glb` (37 materials, 51 embedded images)** — largest vehicle texture footprint.
3. **`rapier` WASM bundle (`4.33 MB` raw / `1.64 MB` gzip)** — largest initial JS download (cached after first load).
4. **Post-processing (`UnrealBloomPass` on `high`/`ultra`)** — full-screen bloom cost must be profiled on integrated/mobile GPUs.
5. **Runtime `<canvas>` WebGPU switch** — currently requires reload to acquire a WebGPU context instead of WebGL2.
