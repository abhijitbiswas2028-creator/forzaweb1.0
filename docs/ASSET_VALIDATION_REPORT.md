# FORZA HORIZON X — Asset Validation Report

Date: 2026-12-28
Scope: All files in `src/assets/` verified programmatically via binary header/JSON parsing in Node 24. No original GLB/texture/thumb files were modified.

## Summary
| Category | Count | Valid | Bad Headers | Missing Tex Refs | Missing Normals | Status |
|---|---:|---:|---:|---:|---:|---|
| Vehicle GLBs (`src/assets/vehicles/*.glb`) | 19 | 19 | 0 | 0 | 0 | **PASS** (binary) |
| Vehicle LOD GLBs (`src/assets/vehicles/lod/*.glb`) | 16 | 16 | 0 | 0 | 0 | **PASS** (binary, 2,559 kB total) |
| Environment GLBs (`src/assets/environments/*.glb`) | 39 (`38 env + rim.glb`) | 39 | 0 | 0 | 0 | **PASS** (binary) |
| World Textures (`src/assets/textures/*.jpg`) | 4 | 4 | 0 | — | — | **PASS** (valid JPEG SOI/EOI) |
| Thumbnails (`src/assets/thumbs/*.webp`) | 19 | 19 | 0 | — | — | **PASS** (valid RIFF/WEBP) |
| Manifest Byte Match (`asset-manifest.json`) | 78 | 78 | — | — | — | **PASS** |
| Attribution (`ASSET_CREDITS.md`) | 78 | 78 | — | — | — | **PASS** (0 missing) |

## Notable Asset Findings (Confirmed in Binary JSON)
- **`house3.glb`** (`439 kB`, **47,374 triangles, 48 materials**): **P2 performance hotspot** compared to other buildings (1,423–9,833 tris). Candidate for future LOD simplification or reduced scatter count.
- **`p1gtr.glb`** (`739 kB`, 57,451 tris, **37 materials, 51 embedded images**): highest embedded texture count among vehicles; ref-counted cache prevents reload churn.
- **`amggt.glb`** (`863 kB`, 80,293 tris, 27 mats, 0 images): source scene rotated `+11.19°` around Y and `wheel_RL` incomplete (`r=0.273 m` vs `0.340 m`). Handled non-destructively at runtime in `src/game/vehicle.ts`.
- **`senna.glb`** (`484 kB`, 75,869 tris, 1 mesh): ships without wheel nodes; borrows `p1gtr` wheels centered via `measureWheelBounds()` at measured arch positions.
- **`KHR_materials_transmission` glass** present in `c110`, `concept`, `r34`, `r8`, `urus`: converted safely at runtime to reflective tinted glass (`transmission = 0`, `transparent = true`, `depthWrite = false`).
- **Environment `BLEND` vs bark/leaf materials** verified:
  - `oak.glb`: `bark(tex)` vs `branches_projection[BLEND](tex)`
  - `pine.glb`: `Trank(tex)` vs `Leavs[BLEND](tex)`
  - `palm.glb`: `lambert5SG(tex)` vs frond `[BLEND]` materials
  - `fern.glb`, `shrub.glb`: `[MASK](tex)`
  - `lamp.glb`: `light[BLEND]` wired to night emissive glow
  - `house1.glb` (`glass_old_house_1`), `warehouse.glb` (`wire_027177148`): preserved transparent glass.

## World Textures
| File | Size | Purpose | Configured ColorSpace | Status |
|---|---:|---|---|---|
| `asphalt.jpg` | 64 kB | Road albedo | `SRGBColorSpace` | **PASS** |
| `asphalt_n.jpg` | 31 kB | Road & water normal map | `NoColorSpace` | **PASS** |
| `grass.jpg` | 42 kB | Terrain base color | `SRGBColorSpace` | **PASS** |
| `sky.jpg` | 95 kB | Equirectangular PMREM IBL | `SRGBColorSpace` | **PASS** |

*Note: Binary/JSON validity is **PASS**; visual appearance inside a real GPU WebGL2 browser remains **BLOCKED** (see [BROWSER_TEST_REPORT.md](./BROWSER_TEST_REPORT.md)).*

## Milestone 8 Runtime Handling Notes (2026-12-28)
- All original assets remain untouched (`19` vehicle GLBs, `16` LOD GLBs, `39` env/rim GLBs, `4` world textures, `19` thumbnails, `78/78` manifest bytes & attributions).
- Updated runtime asset protections without modifying source GLBs: `house3.glb` rural scatter throttled to `14%`, `amggt.glb` `Material.023` RL tire extracted at load time from `body`, `r8.glb` `Material.002` / `tyre_rin` classified correctly, `gt500.glb` `Tread|SideWall` matched, `hasVehicleLod()` falls back to LOD0 for the 11 vehicles lacking `_lod1`/`_lod2`, and `cacheGeneration` + `loadAndRetainModel()` prevent in-flight load leaks after teardown.
