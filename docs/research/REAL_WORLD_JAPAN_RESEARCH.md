# Real-World Japan Geography & Environment Research

**Accessed Date:** 2026-12-28

## Sources Accessed

- Japan National Tourism Organization — National Parks of Japan (`https://www.japan.travel/national-parks/`)
- Hakone Skyline — Fuji-Hakone-Izu National Park (`https://www.japan.travel/national-parks/parks/fuji-hakone-izu/see-and-do/hakone-skyline/`)
- Bandai-Azuma Skyline — Bandai-Asahi National Park (`https://www.japan.travel/national-parks/parks/bandai-asahi/see-and-do/bandai-azuma-skyline-drive/`)
- MLIT Road Bureau (`https://www.mlit.go.jp/road/index.html`)
- Shuto Expressway C1 Loop & Tokyo Bay Aqua-Line engineering references (Wikipedia / Umishotaru / JEXWAY summaries, accessed 2026-12-28)
- Mt. Haruna / Gunma Prefectural Route 33 driving profiles (bestdrivingroads.com, driverods.com, Wikipedia, accessed 2026-12-28)
- Daikoku PA & Route 134 Shonan / Rainbow Bridge automotive culture guides (accessed 2026-12-28)

---

## 1. Tokyo Urban & Expressway Environments (*Shin-Minato Metro* Reference)

| Location / Archetype | Verified Real-World Characteristics | Design Translation for FHX |
|---|---|---|
| **Shuto Expressway C1 Loop** | ~14.8 km inner circular expressway encircling central Tokyo (Chiyoda, Chūō, Minato). Elevated viaducts and subterranean sections; typically 2 lanes/direction at 3.25–3.5 m/lane with narrow/no shoulders, tight curves, frequent merges; 50 km/h posted limit. | Use elevated viaduct segments, concrete barriers, compact sightlines, overhead sodium/LED lighting, directional gantries, and crisp white/yellow lane cues. |
| **Ginkgo Avenue (Meiji Jingu Gaien)** | ~300 m avenue lined with 146 ginkgo trees in 4 symmetrical rows (~9 m spacing). Trees intentionally progress in height (17–28 m) to produce forced perspective toward the Meiji Memorial Picture Gallery. | Line the grand Metro boulevard with rhythmic tree spacing and golden-yellow autumn canopy tints in Autumn season. |
| **Shibuya-style Urban Streets** | Multi-tier commercial facades, shopfronts, vertical illuminated signage, pedestrian zebra crossings, overhead gantry signals, utility infrastructure, tight skyline silhouette variation. | Vary building heights (`bld1`–`bld6` + `tower`), add emissive night signage/billboards, crosswalks, diamond warning markings, and animated traffic lights. |
| **Daikoku PA & Waterfront Docks** | Elevated spiral expressway interchange enclosing an asphalt parking plaza on a man-made harbor island; industrial warehouses, piers, container port silhouette, evening meet culture. | Anchor Horizon X Festival / Metro bayfront junction with paddock lighting, warehouses, guardrails, and harbor approach roads. |
| **Rainbow Bridge / Tokyo Bay Aqua-Line** | Rainbow Bridge: double-deck suspension bridge over Tokyo Bay (illuminated cables/deck). Aqua-Line: 23.7 km total (4.4 km bridge + 9.6 km undersea shield tunnel, 22.9 m wide, 4 lanes, 13.9 m OD tunnel). | Translate into *Akagi Cross-Bay Express Bridge* with pylons/cables/lighting, clear bridge-deck friction, and seamless terrain-to-deck transitions. |

---

## 2. Mountain Passes & Touge (*Kuroshio Touge* Reference)

| Location | Verified Real-World Characteristics | Design Translation for FHX |
|---|---|---|
| **Mt. Haruna (Gunma Route 33)** | Connects Ikaho Onsen (~700–750 m) to Lake Haruna (~1,050–1,175 m; surrounding peaks to 1,449 m). ~40 bends including **12 major hairpins** (>150°), including a famous sequence of 5 consecutive switchbacks. ~1,031 m climb; **6–8% average gradient, ~10% max**. Narrow rural asphalt barely 2 cars wide, tight shoulders, dense tree cover, blind corners, drainage gutters. | Keep Touge lanes tighter than highway avenues; add rhythmic hairpin spacing, steel beam guardrails, roadside delineators, rock faces (`cliff.glb`/`rock.glb`), dense conifer forest, and realistic elevation gradients without abrupt steps. |
| **Bandai-Azuma Skyline** | 28.7 km toll-free alpine route in Bandai-Asahi National Park reaching **1,622 m** elevation; volcanic basin (Jododaira/Mt. Azuma-kofuji), Fudozawa Bridge, vivid autumn foliage, and towering spring **snow corridor** walls (closed mid-Nov to mid-Apr). | Emphasize dramatic panoramic alpine summit views, valley mist, autumn red/gold shifts, snowline transition, and tall snow-country marker poles. |
| **Hakone Skyline & Ashinoko Skyline** | ~5 km western caldera ridge toll route (plus Ashinoko continuation) with sweeping views over Lake Ashi, Suruga Bay, and Mt. Fuji; flowing rhythmic curves and crisp asphalt. | Mix technical hairpins with faster ridge sweepers and scenic coastal/bay overlook viewpoints. |

---

## 3. Coastal Environment (*Kaigan Coast* Reference)

- **National Route 134 (Shonan / Enoshima):** Ocean-hugging coastal highway along Sagami Bay with palm-lined sections, surf beaches, offshore island causeway/bridge, and clear-day mountain vistas across water.
- **Design Translation:** Combine animated ocean waves, reflective water shaders, rock cliffs, sea walls/barriers, palm trees, piers (`pier.glb`), rowboats (`rowboat.glb`), and the coastal lighthouse (`lighthouse.glb`). Ensure road elevation stays cleanly above water (`y > seaLevel`) with smooth bridge approach ramps.

---

## 4. Rural Valley & Countryside (*Sora Rural Valley* Reference)

- **Real-world character:** Terraced agricultural fields, small traditional villages (`house1`, `house2`, `house3`), narrow bridges, tree-lined forest tracks, utility poles, gentle rolling hills, and compacted gravel farm roads.
- **Design Translation:** Keep distinct visual separation between paved rural lanes and unpaved gravel rally stages (different surface textures, friction, dust particles, and tire audio). Avoid overcrowding `house3.glb` (47k tris, 48 mats) to protect browser draw calls.

---

## 5. Seasonal Zones & Visual Authenticity

- **Spring:** Sakura cherry blossom pink accents around select broadleaf trees + drifting falling petals (avoid global pink color filters).
- **Summer:** Lush deep greens, crisp bright sky, high sun elevation, subtle coastal haze.
- **Autumn:** Golden ginkgo yellows on Metro avenues, burnt orange/crimson broadleaf canopies in mountains/valley, drifting falling leaves.
- **Winter:** Higher-elevation snowline transition (Kuroshio Touge summit & alpine peaks), crisp cool low-angle sun, snowfall particles, reduced wet/icy grip where appropriate, tall snow-edge delineators.
