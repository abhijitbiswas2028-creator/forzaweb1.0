# FORZA HORIZON X — Visual QA Report

Date: 2026-12-28
Status: **BLOCKED** (no graphical browser, Playwright/Chromium, `xvfb-run`, `libgbm1`, `libEGL`, or `libGL` installed in this container).

## Honest Screenshot Status
**0 of 17 required browser screenshots could be captured in this container.** No fabricated screenshots or visual claims are included.

## Code-Level Visual Fixes Already Verified
- `src/game/vehicle.ts`: dynamic `measureWheelBounds()` pivot centering, `amggt` `-0.1953 rad` yaw correction + `wheel_RL` mirror, `KHR_materials_transmission` glass conversion, `SRGBColorSpace`/`NoColorSpace`, `anisotropy >= 8`, matte rubber tires.
- `src/game/world.ts`: bark/leaf seasonal separation (`bark`/`Trank`/`lambert5SG` excluded from leaf tint), backlit leaf lift (`#2b2b2b` + `emissiveMap`), `alphaTest = 0.45` cutouts, `waterNormal` explicit `RepeatWrapping`, night-lit `lamp.glb` bulbs.
- `src/game/engine.ts`: restored real equirectangular `textures/sky.jpg` PMREM reflections, ground-flush `avgGround` tire anchoring, fixed-timestep horizontal/rotation interpolation.

## Manual Browser Visual QA Checklist (Run on WebGL2/WebGPU Machine)
Run `npm run build && npm run preview` and inspect all 17 views:
1. Main menu — logo, live rotating car, credit/tier pill, renderer readout.
2. Garage — showroom ring, floor, lighting presets, `sky.jpg` reflections on paint/glass.
3. Front 3/4, side, and rear angles on ALL 19 vehicles (priority: `amggt`, `senna`, `svj`, `centenario`, `stratos`, `jeep`, `concept`).
4. Interior/cockpit cameras on the 10 cars with `eye` positions (`c4s`, `centenario`, `senna`, `veyron`, `m3`, `gtr`, `gt500`, `stratos`, `jeep`, `concept`).
5. Wheel swaps (`SAAB 5-spoke`, donor wheels) + rim colors + caliper colors + PBR paint finishes (gloss/metallic/matte/pearl/carbon).
6. Open world roads — Festival straight, Proving Ground hill/gravel hairpin, Shin-Minato Metro neon skyline, Akagi Cross-Bay bridge, Kaigan Coast lighthouse/water, Kuroshio Touge hairpins & alpine peaks, Sora Valley torii gate.
7. Foliage — confirm tree trunks remain brown/natural in spring & autumn.
8. Lighting & weather — Sunrise, Noon, Sunset, Night (headlights/lamps/stars), Rain (wet road sheen), Heavy Rain, Fog, Snow, Storm (lightning flash).
9. Effects & HUD — skid marks, smoke/dust/spray, damage dents/scratches, World Map, EventsUI, Race HUD (drag tree, radar, sectors), `F3` Diagnostics Overlay.
10. Quality tiers — switch `LOW`, `MEDIUM`, `HIGH`, `ULTRA` and verify shadow/bloom/draw-distance changes.

## Milestone 5 Update — Floating-Wheels Defect Resolved in Code (2026-12-28)
- Root cause of all four wheels appearing above the vehicle body: `CarModel.setRideHeight(0)` reset `body.position.y` from its GLB origin (`+0.572..+0.977 m`) to `0`, dropping the body into the floor beneath the wheel assemblies.
- Verified mathematically across all 19 decoded meshopt GLBs (76/76 wheels) via `npm test` (**15/15 PASSED**).
- **Screenshot capture status remains BLOCKED** (no Chromium/`libGL`/`libEGL`/`libgbm` installed in this container). Run `npm run dev` on a WebGL2 browser and inspect front, side, rear, 3/4, garage, flat road, uneven terrain, and compression views to complete visual sign-off.

## Milestone 6 Update — Orange Supercar (`svj`) Diagnostic (2026-12-28)
- Identified orange supercar as **`svj` (`src/assets/vehicles/svj.glb`)**. Shared Milestone 5 `setRideHeight(0)` bug dropped body from `[0.001..1.143]` to `[-0.571..0.571]`, leaving wheels (`maxY = 0.729`) floating above the roof.
- Confirmed fix applies cleanly across **all 19 vehicles and all 16 LODs** (35 GLBs verified mathematically).
- **Important:** Real-browser screenshots remain **BLOCKED** in this container; user must run/reload the rebuilt app (`npm run dev` or `npm run preview`) to confirm visually.

## Milestone 7 Update — Wheel Assembly Geometry (2026-12-28)
- Code-level regression checks now confirm SVJ front rubber is extracted from the body mesh, mounted into the front wheel assemblies, aligned to the arch, and within `1.4 mm` / `7.1 mm` of the source road plane. Rear tire bottoms are within `0.1 mm` / `3.7 mm`.
- The supplied workspace images `_t.jpg` and `_t2.jpg` do not show the stated exterior wheel defect. No real-browser screenshots could be captured because Chromium/Firefox/Playwright and WebGL libraries are unavailable.
- Visual inspection remains **BLOCKED** for the SVJ exterior and all other vehicles. No visual success is claimed from geometry-only checks.

## Milestone 8 Update — Road Winding, Atmosphere & Cabin Exposure (2026-12-28)
- **P0 road visibility defect resolved** (`src/game/world.ts`): Fixed inverted triangle winding in `pushQuad` to CCW upward `(a, c, b)` / `(c, d, b)` with matching UVs (previously back-face culled road ribbons, lane markings, kerbs, and the Akagi Cross-Bay Express Bridge deck from above), removed the `-0.06 m` terrain vertex drop, and added `polygonOffset` on markings/kerbs.
- **Scenery & night lighting polish** (`src/game/world.ts`, `src/game/environment.ts`, `src/game/renderer.ts`): Added solid yellow center lines and reflective delineators on Touge passes, per-chunk sloped bridge rails, steel poles on neon billboards, analytical launch ramps aligned to `RoadGraph.ramps`, throttled `house3` rural scatter to `14%`, removed unscaled midnight foliage emissive & midday `nightEmissives` (`0.0`), added Spring sakura petals and Autumn falling leaves particle layer, fog-haze masking on sky disc/stars, texel-snapped directional shadow target, dynamic `hemiLight.groundColor`, lazy MSAA `EffectComposer` (`samples: 4` on `HIGH`/`ULTRA`), and fixed dynamic-resolution one-way ratchet (`650 ms` debounce, driving-only gate).
- **Vehicle & cockpit visuals** (`src/game/vehicle.ts`, `src/game/registry.ts`, `src/game/cameras.ts`, `src/game/engine.ts`): Fixed `r8` `tyre_rin` rim/rubber classification, extracted `amggt` `Material.023` RL tire from `body`, added `sprungBody` ride-height group, added `c4s`/`stratos` interior `eye` sightline adjustments, cockpit `near = 0.06` / `far = 3400`, camera-local shake damping (`0.14x` close views), and balanced cabin exposure (`0.96 -> 1.22`) / `cabinLight` (`0.45 -> 1.15`).
- **Pre-existing root image inspection**: Inspected `_t.jpg` and `_t2.jpg` (confirming stark white overexposed `veyron` interior, tight `c4s` wheel framing, and low dark `stratos` dash angle).
- **Browser screenshot status**: Still **BLOCKED** (0 new live-browser screenshots captured; no Chromium/Firefox/Edge/Safari, Playwright, or `libGL`/`libEGL`/`libgbm` in container).
