# FORZA HORIZON X — Performance Report

**Date:** 2026-12-28 (Milestone 8 Update)  
**Host:** Linux x86_64 · 4 vCPUs · 15 GiB RAM · **No GPU / browser runtime in container.**

## 1. Real Measurements Collected (Non-Browser)

| Metric | Baseline (Start of Session) | Milestone 8 Measured | Status |
|---|---|---|---|
| Initial HTML (`dist/index.html`) | `0.78 kB` (`gzip 0.42 kB`) | **`0.78 kB`** (`gzip 0.42 kB`) | **PASS** |
| `three` JS chunk | `699.17 kB` (`gzip 179.82 kB`) | **`543.31 kB`** (`gzip 138.00 kB`) | **PASS** (-22%) |
| `three.webgpu` unused lazy chunk | `585.29 kB` (`gzip 164.42 kB`) | **Eliminated from bundle** | **PASS** |
| `index` JS chunk | `585.49 kB` (`gzip 170.41 kB`) | `615.70 kB` (`gzip 179.55 kB`) | **PASS** |
| `rapier` WASM chunk | `4,334.40 kB` (`gzip 1,644.49 kB`) | `4,334.40 kB` (`gzip 1,644.49 kB`) | **PASS** (cached) |
| Production build time | `5.73 s` | **`4.60 s`** | **PASS** |
| Rapier 3D physics step (4 dynamic cars @ 60 Hz, 600 ticks) | `mean=0.30 ms`, `p95=0.57 ms`, `max=1.91 ms` | **`mean=0.18 ms`, `p95=0.33 ms`, `max=0.64 ms`** | **PASS** (~1.7–3× faster) |
| Traffic update (8 agents, 1,200 ticks) | `62.9 ms` | **`19.7 ms`** (`0.016 ms/tick`) | **PASS** (~3.2× faster) |
| Rapier body count stability | Constant across 600 ticks | Constant across 600 ticks (**0 leaks**) | **PASS** |
| Static collider architecture | 2,500+ individual fixed RigidBodies | **1 shared fixed RigidBody** | **PASS** |
| Browser FPS / 1% low / GPU ms / JS heap / Draw calls | Not measurable | Not measurable without Chromium/WebGL2 | **BLOCKED** |

*Note:* Physics simulation time (`0.18 ms` mean at 60 Hz) is **never** reported as browser render FPS.

## 2. Rendering & Loading Optimizations Applied

- **Lazy `EffectComposer`:** allocated only when `bloom: true` (`HIGH`/`ULTRA`), saving 13 render targets on `LOW`/`MEDIUM`, with **4× WebGL2 MSAA** on `HIGH`/`ULTRA`.
- **Dynamic resolution fixed:** `lastAppliedScale` hysteresis now scales both **down and back up** smoothly with `650 ms` resize debounce.
- **Quality preset wiring:** `shadowSize` (`512/1024/2048/4096`), `drawDistScale`, `anisotropy`, and `maxParticles` all wired live.
- **Draw-call & allocation cuts:** `house3.glb` (47k tris / 48 mats) rural scatter throttled to 14%, `castShadow` removed from tiny props, `lodMeshes` skips inactive chunks, zero per-frame allocations in `environment.ts`/`vfx.ts`/`cameras.ts`/`physics.ts`, `inst.dispose()` & `skidMesh.dispose()` added, `world.applySeason()` cached.

## 3. Remaining Bottlenecks for Real-Browser Profiling

1. **`rapier` WASM bundle** (`4.33 MB` raw / `1.64 MB` gzip) — largest initial JS download (cached after first visit).
2. **`p1gtr.glb`** (37 materials, 51 embedded images) — heaviest vehicle texture footprint.
3. **`house3.glb`** (47,374 tris, 48 materials) — throttled in scatter; consider future LOD simplification.
4. **Full-screen `UnrealBloomPass` + 4× MSAA** on `HIGH`/`ULTRA` — measure real GPU cost on integrated/mobile devices.
