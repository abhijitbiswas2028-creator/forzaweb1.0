# Real-World Road Geometry & Engineering Research

**Accessed Date:** 2026-12-28  
**Primary Statutory Reference:** Japan MLIT Road Bureau (`https://www.mlit.go.jp/road/index.html`) — *Road Act* & *Road Structure Ordinance (Cabinet Ordinance No. 320)*.

## 1. Standard Dimensions & Cross-Sections

| Road Classification | Lane Width (MLIT Typical) | Lanes | Shoulders / Edges | FHX Mapping (`roadGraph.ts`) |
|---|---|---|---|---|
| **Urban Expressway (e.g., Shuto C1)** | 3.25 – 3.50 m | 2 per direction (total 4) | Narrow / minimal, concrete barriers | Wide arterial/expressway (`halfWidth` ~8–11 m), concrete/jersey edges |
| **National Highway / Arterial** | 3.00 – 3.50 m | 2 – 4 total | Marked shoulders + white edge lines | Metro & Coast main loop (`halfWidth` ~7–9 m) |
| **Rural / Mountain Pass (Type 3, e.g., Route 33)** | 2.75 – 3.25 m (often barely 2 cars wide) | 2 total | Tight shoulders, steel guardrails, drainage gutters | Touge (`halfWidth` ~5.0–6.0 m) & Valley roads |
| **Gravel / Farm / Rally Track** | 2.50 – 3.50 m | 1 – 2 | Unpaved soft verges | Rally stage (`halfWidth` ~4.5–5.5 m, gravel surface physics) |

## 2. Markings & Japanese Traffic Cues

- **White Markings:** Broken white lane dividers, solid outer edge lines, stop bars, directional arrows, and zebra crosswalks (pedestrian right-of-way).
- **Yellow Markings:** Solid yellow center line = **strictly no overtaking / no crossing** (iconic on winding Japanese mountain passes & tunnels!).
- **White Diamond (`◆`):** Advance warning painted on the pavement ahead of pedestrian/bicycle crossings.
- **Guardrails & Delineators:**
  - Steel beam guardrails on mountain outer edges & cliff drops.
  - Concrete New Jersey barriers on urban expressways & bridge approaches.
  - Delineator posts (*yūdō-hyō*) with red/white reflectors outlining outer curve radii at night.
  - Tall arrow-topped yellow/black snow poles (*yukijirushi*) marking safe road edges in winter/alpine passes.

## 3. Alignment, Superelevation & Vertical Curves

- **Horizontal Curvature:** Smooth Catmull-Rom / clothoid-like transitions prevent sudden steering jerks and discontinuous tangents. Avoid sharp piecewise kinks in road ribbons.
- **Vertical Gradient:** Real Japanese mountain passes sustain **6–8% average, ~10% max** gradient. Excessive spikes break suspension sightlines and cause vehicles to launch or clip road ribbons.
- **Superelevation (Banking) & Crossfall:** Real roads bank slightly inward on high-speed sweepers and shed water via 1.5–2% crown crossfall. Rendered ribbon orientation, vertex normals, and physics surface sampling (`RoadGraph.heightAndSurfaceAt()` / `physicsSurface.ts`) **must** agree identically to prevent visual floating or sinking.
- **Drainage & Surface Wear:** Dry asphalt, aged asphalt, wet asphalt (lower roughness / higher specular Fresnel sheen), bridge deck expansion joints, gravel, dirt, and grass transitions each affect grip (`mu`), tire noise, and spray/dust VFX.

## 4. Coordinate-System Consistency Rules for FHX

1. Single source of truth: `roadGraph.ts` generates spline points `(x, y, z)`, road width, surface type, and tangent/banking/grade.
2. Both rendered road ribbon geometry (`world.ts`) and ground contact / surface queries (`physicsSurface.ts` + `physics.ts`) derive from `RoadGraph.heightAndSurfaceAt()` / spatial hash.
3. AI racing lines, traffic lanes, A* GPS navigation, and Event checkpoints all query the exact same `RoadGraph` segments so vehicles never follow invisible or offset paths.
4. Terrain height beneath roads is recessed/flattened smoothly along road corridors so terrain triangles never z-fight or poke through asphalt.
5. Bridge decks span smoothly over water (`y > seaLevel`) with zero abrupt vertical discontinuity at abutment transitions.
