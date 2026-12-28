# Forza Horizon 6 — Feature Research Matrix

**Accessed Date:** 2026-12-28  
**Reference Subject:** *Forza Horizon 6* (Playground Games / Xbox)

> [!IMPORTANT]
> This matrix strictly separates **confirmed released features**, **announced upcoming features**, **older/series-level material**, **unconfirmed details**, and **original features implemented/proposed for FORZA HORIZON X**. The *Racers Paradise* (Okinawa) expansion is scheduled for **January 21, 2027** and is therefore **announced upcoming content**, NOT a released feature as of December 28, 2026.

## Primary Sources Accessed (2026-12-28)

| Source | Publisher | Notes |
|---|---|---|
| `https://forza.net/forzahorizon6` | Forza / Playground Games | Official hub |
| `https://forza.net/news/forza-horizon-6-coming-may-2026` | Forza / Playground Games | Japan setting & launch reveal (search summary verified 2026-12-28) |
| `https://forza.net/news/forza-horizon-6-features` | Forza / Playground Games | Core features, accessibility, customization, audio, meets |
| `https://forza.net/en-GB/news/forza-horizon-6-full-map-reveal` | Forza / Playground Games | Tokyo City, C1-inspired expressways, Ginkgo Avenue, Mt. Haruna, Bandai-Azuma, Japanese Alps |
| `https://forza.net/en-CA/news/forza-horizon-6-series-9` | Forza / Playground Games | Series 9 ("Legendary Explorers", Dec 31, 2026 – Jan 28, 2027), "The Marathon", Wagashi mascots, 1964 Datsun Baby |
| `https://forza.net/news/forza-horizon-6-racers-paradise` | Forza / Playground Games | Upcoming Okinawa expansion (Jan 21, 2027) & simultaneous free base-game update |
| `https://support.forza.net/hc/en-us/articles/48409181275539-Forza-Horizon-6-FAQ` | Forza Support | FAQ reference (exact live body summarized via search index; direct fetch disabled in sandbox) |

*Note on source access:* Because the sandbox has no direct HTTP client access, article facts were verified from official-domain search results (`forza.net`) on 2026-12-28. Any detail not explicitly corroborated by official-domain snippets is marked **Unconfirmed** rather than assumed.

---

## Feature Classification Matrix

| Area | Feature | Status (as of 2026-12-28) | FHX Implementation / Plan |
|---|---|---|---|
| **Open World** | Japan setting (dense, vertical map) | **Confirmed** | Original Japan-inspired *Akagi Bay & Kuroshio Region* (5 connected districts) |
| **Open World** | Tokyo City (downtown, suburbs, Shibuya-inspired crossing, Ginkgo Avenue, docks, industrial areas) | **Confirmed** | Original *Shin-Minato Metro* + bayshore docks & elevated viaducts (no exact Tokyo map copy) |
| **Open World** | C1 Loop-inspired expressways | **Confirmed** | Original elevated loop/express corridor segments linking Metro & Kaigan Coast |
| **Open World** | Mountain driving (Mt. Haruna & Bandai-Azuma-inspired passes) | **Confirmed** | *Kuroshio Touge* switchbacks, guardrails, elevation & summit pass |
| **Open World** | Coastal driving & bridges | **Confirmed** | *Kaigan Coast* highway, *Akagi Cross-Bay Express Bridge*, piers & lighthouse |
| **Open World** | Rural countryside & valleys | **Confirmed** | *Sora Rural Valley* farm roads, forest run, unpaved gravel rally stage |
| **Open World** | Seasons + dedicated year-round Alpine snow zone | **Confirmed** | 4 seasons (Spring/Summer/Autumn/Winter) with foliage/petal/leaf/snowline response |
| **Vehicles** | 550+ vehicle launch roster | **Confirmed (reported ~550+)** | Out of scope for browser asset redistribution; preserve **19 verified CC BY 4.0 GLBs** with data-driven specs |
| **Vehicles** | Cockpit steering rotation up to 540° | **Confirmed / documented feature** | Animate GLB `steer` nodes **only** where node exists (`centenario`, `gt500`, `gtr`, `jeep`, `m3`); clamp/scale realistically |
| **Vehicles** | Updated Forza Aero, 100+ rim styles, window liveries, front/rear wheel customization, cosmetic tire wear | **Confirmed (features coverage)** | Support existing paint finishes (metallic/matte/pearlescent/carbon), rim donor swaps, calipers, ride height, upgrades & tuning — do **not** claim swappable body kits where GLBs lack modular meshes |
| **Vehicles** | Hidden open-world Aftermarket Cars (test-drive/purchase) | **Confirmed** | Original roadside discovery / barn-find style vehicle unlocks inside open world |
| **Events** | Circuit, Street, Rally, Drag, Time Attack Circuits, Showcase | **Confirmed** | 9 disciplines / 10 events already built; tighten playability, checkpoints, AI & rewards |
| **Events** | Touge Battles (1v1 uphill/downhill mountain pass duels) | **Confirmed** | Supported via Touge discipline; enrich mountain pass geometry & AI pacing |
| **Events** | Horizon Rush (obstacle course runs, e.g., Tokyo City Docks) | **Confirmed** | Supported via Rush discipline; improve obstacle visibility & timing |
| **Events** | Car Meets & Drag Meets integrated in open world | **Confirmed** | Original Festival Plaza paddock / drag strip meetups + multiplayer rooms |
| **Progression** | Festival qualification & Wristband tier progression (Yellow→Green→Blue→Pink→Orange→Purple→Gold) | **Confirmed** | Original 9-tier Festival Campaign with XP/credits/unlocks |
| **Progression** | Legend Island endgame & "The Marathon" street race | **Confirmed (Series 9 adds permanent "The Marathon" Dec 31, 2026)** | Original endurance route concept (*Grand Akagi Loop* / future endgame challenge) |
| **Progression** | Collection Journal (Horizon Festival + Discover Japan *goshuin*-style stamps) | **Confirmed** | Original road/landmark/activity discovery tracking & achievements |
| **Progression** | Player houses & customizable garages | **Confirmed** | 3 customizable FHX properties with undo/redo layout persistence |
| **Community** | EventLab & Horizon CoLab (co-op building up to 12 players) | **Confirmed (wiki/video + official coverage)** | Schema-validated EventLab with JSON import/export (no real-time 12-player CoLab editing in local WS MVP) |
| **Audio** | Engine/surface/weather audio + 9 radio stations incl. J-pop | **Confirmed** | Procedural Web Audio engine synth, tire/surface noise, weather ambience, original synth music (zero copyrighted radio tracks) |
| **Accessibility** | Car Proximity Radar (+ optional audio cues), High Contrast, screen reader, GPS voice nav, AutoDrive | **Confirmed** | High Contrast, colour-safe mode, configurable text size, key remapping, AutoDrive, **plus original Car Proximity Radar UI/audio cue upgrade** |
| **Series 9 (Dec 31, 2026 – Jan 28, 2027)** | "Legendary Explorers": *The Marathon*, 20 Wagashi mascots, *1964 Datsun Baby* treasure car, 5 playlist cars (Forester STi, Outback Wilderness, GX 550, Range Rover, Hilux AT38) | **Announced Upcoming** (starts Dec 31, 2026) | Reference only — do not present as already released or copy branded car models |
| **Expansion: Racers Paradise** | Okinawa map (Reef Coast, Tropical Forest, Farmlands, Naha City), 4 Racing Scenes, Knockout Races, boss Tae-jun Kinjo, 10 new cars, 83 garage objects, display 5 cars, Melody Roads, driveable ocean | **Announced Upcoming** (scheduled Jan 21, 2027) | Reference only for future FHX expansion ideas (e.g., Knockout mode concept, multi-car garage display); **not** released as of Dec 28, 2026 |
| **Free Update (Jan 21, 2027)** | Customizable underglow, 14 color-shift paints/foils, avatar options, world music/ambience | **Announced Upcoming** | Reference only — FHX supports custom PBR paint/pearlescent finishes locally |
| **Older / Legacy FH Material** | Single-continent horizon festival hubs, Horizon Story chapters, seasonal Festival Playlists | **Older / Returning Pattern** | Adapted into FHX's 9-tier campaign & activities |
| **Unconfirmed** | Exact internal engine physics rates, proprietary audio middleware specifics, complete full-list post-Jan-2027 DLC roadmap | **Unconfirmed** | Not relied on; FHX uses verified Rapier 3D 60 Hz fixed-timestep & Web Audio API |

## Original FORZA HORIZON X Features

- Browser-native zero-install runtime (TypeScript, React, Three.js WebGL2 + WebGPU probing, Rapier 3D WASM).
- *Akagi Bay & Kuroshio Region* — an original 5-district Japanese-inspired map (not a replica of FH6's map).
- Zero-dependency local Node.js RFC-6455 WebSocket multiplayer room server with anti-cheat validation.
- Client-side IndexedDB persistence with v1→v2 migration, schema clamping, and safe JSON import/export.
- Toggleable `F3` developer diagnostics overlay for real-time frame/physics/draw-call/streaming inspection.
- Procedural Web Audio synthesizer (no copyrighted recordings).
