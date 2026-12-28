# Forza Horizon X — Akagi Bay

[![Play Forza Horizon X — Akagi Bay](docs/images/play-banner.jpg)](#quick-start)

*Promotional key art banner for **Forza Horizon X — Akagi Bay** (not an in-game screenshot). Click the banner to jump to [Quick Start](#quick-start).*

Browser-native 3D open-world racing game built with **TypeScript**, **React**, **Three.js** (WebGL2 rendering with WebGPU capability probing/init path), **Rapier 3D WASM** physics, **Web Audio API**, **IndexedDB**, **Vite**, and a local zero-dependency Node.js **WebSocket** multiplayer server.

---

## Features

- **Japan-Inspired Open World (`Akagi Bay & Kuroshio Region`)**: 5 connected districts streamed in 240 m spatial chunks with a road graph, O(1) spatial hashing, A* GPS routing, and 21 open-world activities:
  - **Horizon X Festival** (plaza, paddock, quarter-mile drag strip, proving ground)
  - **Shin-Minato Metro** (downtown avenues, neon boulevard, urban skyline)
  - **Kaigan Coast** (coastal highway, Akagi Cross-Bay Express Bridge, piers, lighthouse)
  - **Kuroshio Touge** (elevated mountain switchbacks and summit pass)
  - **Sora Rural Valley** (countryside roads, forest run, unpaved gravel rally stage)
- **19 Driveable Vehicles** (`src/assets/vehicles/` + 16 LOD GLBs): sports, supercars, hypercars, JDM, muscle, classic, rally, off-road, luxury SUV, GT race, and concept cars — plus PBR paint finishes, caliper colours, wheel swaps, 11 upgrade categories, and 14 tuning parameters.
- **Rapier 3D Fixed-Timestep Physics (`60 Hz`)**: dynamic rigid bodies, CCD on the player car, 4-wheel raycast suspension, anti-roll bars, limited-slip differential torque biasing, clutch slip, FWD/RWD/AWD drivetrains, automatic/manual shifting, aero drag/downforce, ABS/TCS/ESC assists, 9 surface categories, and delta-V collision/damage events.
- **9 Official Event Disciplines (10 Events)**: Circuit, Street, Touge, Drag (with Christmas Tree lights and reaction timing), Drift, Time Attack (with local ghost recording/playback), Rally, Rush, and Showcase.
- **AI, Traffic & Environment**: pure-pursuit racing opponents with driver personalities, road-graph civilian traffic, continuous day/night cycle, 8 weather states, 4 seasons with seasonal foliage/snowline tinting, storm lightning/thunder, and pooled particles/skid marks.
- **Progression, Properties, EventLab & Multiplayer**:
  - 9-tier Festival Campaign and 8 achievements (`src/game/progression.ts`)
  - 3 customizable player garages/properties with layout undo/redo
  - Schema-validated **EventLab** custom race creator and JSON import/export
  - Real local RFC-6455 WebSocket room server (`server/mp-server.mjs`) with snapshots, chat, ping, and server-side bounds/teleport/rate validation
- **Modular UI & Accessibility**: Main Menu, Garage & Tuning, Interactive World Map, Events, Campaign, Properties, EventLab, Multiplayer, Settings (Low/Medium/High/Ultra graphics, assists, high contrast, colour-safe mode, touch controls), Credits, and `F3` Diagnostics Overlay.
- **Persistence**: versioned IndexedDB saves (`fhx-db`) with migration from legacy `localStorage`, backup recovery, validation, and sanitized JSON export/import.

---

## Quick Start

### Prerequisites
- **Node.js** (with `npm`)
- A modern **WebGL2** (or WebGPU-capable) browser

### Install & Run
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (typically `http://localhost:5173`).

### Production Preview
```bash
npm run build
npm run preview
```

### Local Multiplayer Server (Optional)
Run in a second terminal to host local WebSocket rooms for the **Multiplayer** menu:
```bash
npm run mp-server
```

---

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server |
| `npm run build` | Build production bundle (`dist/index.html` + cacheable assets/chunks) |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run automated unit, integration, regression, security, and system tests (`tests/run-tests.mjs`) |
| `npm run mp-server` | Start the local Node.js RFC-6455 WebSocket server (`server/mp-server.mjs`) |

> Set `SINGLE_FILE=1` when building if you explicitly want `vite-plugin-singlefile` bundling; by default, GLBs and textures are emitted as separate cacheable assets for streaming.

---

## Default Controls

All bindings are configurable in **Settings** and stored in your save profile (`src/game/storage.ts`).

| Key | Action |
|---|---|
| `W` `A` `S` `D` / Arrow Keys | Accelerate, Steer, Brake / Reverse |
| `Space` | Handbrake / Drift |
| `Q` / `E` | Shift Down / Up (Manual gearbox) |
| `C` | Cycle 6 cameras (Chase, Far Chase, Bonnet, Cockpit, Bumper, Cinematic) |
| `B` | Look Back |
| `L` | Toggle Headlights |
| `Z` / `X` | Left / Right Indicator |
| `R` | Repair Vehicle |
| `T` | Return to Road |
| `M` | Interactive World Map & GPS |
| `Enter` | Trigger nearby prompt / Quick start event |
| `Esc` / `P` | Pause Menu |
| `F3` | Toggle Developer Diagnostics Overlay |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language & UI | TypeScript `5.9.3`, React `19.2.6`, Tailwind CSS `4.1.17` |
| Rendering | Three.js `^0.180.0` (WebGL2 active renderer, WebGPU probing/init path) |
| Physics | `@dimforge/rapier3d-compat` `0.21.0` (WASM) |
| Audio | Web Audio API procedural engine, surface, weather, SFX & synth music |
| Storage | IndexedDB (`fhx-db`) with `localStorage` migration |
| Build Tooling | Vite `7.3.7` |
| Multiplayer | Node.js RFC-6455 WebSocket server (`server/mp-server.mjs`) |

---

## Vehicle Roster (19 Models)

| Category | Vehicles |
|---|---|
| **Hypercar** | Bugatti Veyron, Lamborghini Centenario |
| **Supercar** | Lamborghini Aventador SVJ, McLaren Senna |
| **Racing / GT** | McLaren P1 GTR |
| **Sports** | Porsche 911 C4S Aerokit, Mercedes-AMG GT, BMW M3 (E36), Audi R8, Chevrolet Corvette C7 |
| **JDM** | Nissan GT-R (widebody), Nissan Skyline R34 GT-R |
| **Muscle** | 1967 Ford Mustang, Dodge Challenger Demon |
| **Classic** | Nissan Skyline 2000 GT-R (C110) |
| **Rally** | Lancia Stratos HF Rally |
| **Off-road** | Willys Jeep |
| **Luxury SUV** | Lamborghini Urus |
| **Concept** | Khronos Car Concept |

---

## Project Structure

```text
├── src/
│   ├── App.tsx                  # Top-level app shell & screen routing
│   ├── assets/                  # 19 vehicle GLBs, 16 LODs, 39 env/rim GLBs, textures, thumbnails, manifest
│   ├── game/                    # Engine, renderer, Rapier physics, road graph, world streaming, AI, audio, VFX, events, storage, multiplayer
│   └── ui/                      # Modular React menus, HUD, Garage, Map, EventLab, Campaign, Properties, Settings, Diagnostics
├── server/mp-server.mjs         # Zero-dependency RFC-6455 WebSocket multiplayer server
├── tests/run-tests.mjs          # Automated unit, integration, regression, security & system test suite
└── docs/                        # Forensic audit, QA, physics, asset, security, performance & verification reports
```

---

## Verification & Documentation

Detailed engineering and QA reports are available in `docs/`:
- [Final Verification Report](docs/FINAL_VERIFICATION_REPORT.md)
- [Forensic Audit](docs/FORENSIC_AUDIT.md)
- [Development Log](docs/DEVELOPMENT_LOG.md)
- [Asset Validation Report](docs/ASSET_VALIDATION_REPORT.md)
- [Vehicle QA Report](docs/VEHICLE_QA_REPORT.md)
- [Physics Validation Report](docs/PHYSICS_VALIDATION_REPORT.md)
- [Visual QA Report](docs/VISUAL_QA_REPORT.md)
- [Performance Report](docs/PERFORMANCE_REPORT.md)
- [Browser Test Report](docs/BROWSER_TEST_REPORT.md)
- [Security Validation Report](docs/SECURITY_VALIDATION_REPORT.md)

**Current status note:** Automated tests, TypeScript checks, production builds, GLB/asset validation, and Node Rapier 3D physics checks pass in this repository. Live GPU browser screenshot inspection and real-browser FPS profiling are marked `BLOCKED` in the container reports because no Chromium/GPU runtime was available; run `npm run build && npm run preview` in a WebGL2/WebGPU browser to verify visuals and frame pacing firsthand.

---

## License & Asset Credits

- **Source code:** [MIT License](LICENSE) © 2026 `abhijitbiswas2028-creator`.
- **3D models & textures:** Third-party **CC BY 4.0** (Sketchfab / Khronos glTF Sample Assets) and **CC0 1.0** (Poly Haven) assets — full required attributions are maintained in [ASSET_CREDITS.md](ASSET_CREDITS.md) and in-game under **Credits**.
- **Trademarks:** Vehicle names and badges belong to their respective manufacturers. Creative Commons licenses cover the 3D artwork only, not manufacturer trademarks or car designs.
