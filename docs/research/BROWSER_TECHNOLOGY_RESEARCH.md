# Browser Technology, WebGL2 & WebGPU Research (2026)

**Accessed Date:** 2026-12-28

## Sources Accessed

- Three.js `0.180+` `WebGPURenderer` & TSL `RenderPipeline` documentation (`threejs.org`, `threejsresources.com`, `threejsroadmap.com`, accessed 2026-12-28)
- WebGPU browser compatibility (`web.dev`, `caniuse.com`, `redlinesoft.net`, accessed 2026-12-28)

---

## 1. WebGPU Browser & OS Support Matrix (as of Late 2026)

| OS / Platform | Chrome / Edge (Chromium) | Firefox | Safari |
|---|---|---|---|
| **Windows** | Default enabled (D3D12, since v113) | Default enabled (v141+, `wgpu`) | N/A |
| **macOS** | Default enabled (Metal, since v113) | Apple Silicon default (v145+, macOS 26+) | Default enabled (macOS Tahoe 26+) |
| **Linux** | Partial (hardware/driver & Wayland dependent) | Experimental / Nightly | N/A |
| **Android** | Default on Android 12+ select GPUs (v121+) | Flag required (`about:config`) | N/A |
| **iOS / iPadOS** | Uses WebKit engine (limited) | Uses WebKit engine (limited) | Default enabled (iOS/iPadOS 26+) |

### Engineering Rule
**Never detect WebGPU by browser name or `navigator.gpu` presence alone.** Always perform runtime checks:
1. Secure context (`https://` or `localhost` / `127.0.0.1`).
2. `navigator.gpu` exists.
3. `await navigator.gpu.requestAdapter()` returns a non-null adapter.
4. Inspect `adapter.limits` / `adapter.features` (and try `requestDevice()` safely when probing full capability).
5. Handle `device.lost` and WebGL2 `webglcontextlost` gracefully with recoverable state.

---

## 2. Three.js `0.180.0` `WebGPURenderer` Compatibility Findings

- **Unified fallback:** `three/webgpu`'s `WebGPURenderer` internally falls back to a WebGL2 backend if WebGPU is unavailable, **but** requires asynchronous initialization (`await renderer.init()`).
- **Critical incompatibility with legacy post-processing:** `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, and `OutputPass` from `three/examples/jsm/postprocessing/` are **WebGLRenderer-only** and fail under `WebGPURenderer`. WebGPU requires **TSL (Three.js Shading Language)** node graphs (`pass(scene, camera)` + `bloom(...)` via `renderer.postProcessing`).
- **Custom GLSL incompatibility:** Raw `THREE.ShaderMaterial` and `onBeforeCompile` hooks do not compile to WGSL under `WebGPURenderer` — shaders must either use standard PBR materials or TSL nodes to share code across backends.
- **Decision for FORZA HORIZON X:**
  - Keep hardened **WebGL2 (`THREE.WebGLRenderer`)** as the **verified compatibility baseline** (guaranteed support for `EffectComposer`/bloom, custom GLSL sky/water/foliage shaders, `DecalGeometry`, PMREM, shadows, and GLTF PBR).
  - Keep `probeWebGpu()` honest and lazy-load `three/webgpu` only when explicitly requested and verified — **never** report WebGPU as active while WebGL2 is rendering the frame.

---

## 3. Progressive Loading & Browser Performance Targets

- **Asset budget (measured from `dist/`):**
  - `index.html`: `0.78 kB` (streams assets on demand, avoids the old 27.4 MB single-file HTML blocker).
  - Main app + Three.js + React split into separate chunks; Rapier WASM (`~4.33 MB` raw / `~1.64 MB` gzip) and `three.webgpu` (`~585 kB` raw / `~164 kB` gzip) isolated.
  - All 19 vehicles (`~11.8 MB` total) and 39 environment/rim GLBs (`~4.3 MB` total) load lazily on demand with meshopt compression.
- **Target frame budgets:**
  - 60 FPS target = **16.67 ms/frame**
  - 30 FPS low-end fallback = **33.33 ms/frame**
  - Physics remains locked at **60 Hz fixed timestep** independently of render FPS.
