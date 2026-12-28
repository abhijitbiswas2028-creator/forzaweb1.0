# Environment, Weather, Atmosphere & Natural Motion Research

**Accessed Date:** 2026-12-28

## 1. Biome Palette & Separation

Rather than applying a global post-process color filter, Japanese environments derive visual identity from biome-specific vegetation, architecture, terrain, road surfaces, and atmospheric scattering:

- **Festival Plaza:** Clean paved plaza, warm accent lighting, paddock structures, grandstand (`stand.glb`), checkered flags (`flag.glb`), tire barriers (`tyres.glb`), start gantry.
- **Shin-Minato Metro:** High-rise skyline (`tower.glb`), mid/low-rise office facades (`bld1`–`bld6`), emissive neon billboards (`billboard.glb`), streetlamps (`lamp.glb`), traffic lights (`tlight.glb`), concrete barriers (`jersey.glb`).
- **Kaigan Coast:** Animated sea plane with Fresnel sky reflection + multi-octave normal scrolling, palms (`palm.glb`), piers (`pier.glb`), rowboats (`rowboat.glb`), coastal lighthouse (`lighthouse.glb`), cliff walls (`cliff.glb`), cross-bay bridge.
- **Kuroshio Touge:** Dense pine (`pine.glb`) & broadleaf oak (`oak.glb`), rocky outcrops (`rock.glb`, `cliff.glb`), steel guardrails (`guard.glb`), elevation fog/cloud layer, snowline transition above summit elevation in winter.
- **Sora Rural Valley:** Traditional Japanese restaurant/teahouse/old house (`house1`, `house2`, `house3`), garages/warehouses, fern/shrub ground cover, gravel rally road with dust plumes.

## 2. Time-of-Day & Atmospheric Lighting

- **Golden Hour / Sunrise / Sunset:** Low sun elevation, warm directional key light, cool zenith fill, stronger Rayleigh/horizon glow, lengthened soft shadows.
- **Midday:** Crisp cool-white zenith, shorter shadows, balanced ACES tone mapping exposure (avoid blown-out white vehicle interiors/hoods like the Veyron `_t.jpg` shot!).
- **Twilight / Night:** Deep indigo sky dome, moon directional key, active headlights, illuminated brake lights, streetlamp emissive glow pools, animated neon signage, starfield fade-in.

## 3. Weather States & Surface Coupling

| State | Visual Cues | Physics / Audio Coupling |
|---|---|---|
| Clear / Cloudy | Dynamic cloud coverage / sky turbidity | Dry peak grip (`mu = 1.0`), full visibility |
| Fog / Mist | Exponential / atmospheric horizon fog density | Reduced far draw haze, muted coastal horn/wind ambience |
| Rain / Heavy Rain | Falling angled streaks, wet asphalt sheen (lower roughness), tire spray plumes | Reduced surface grip + gentle puddles/hydroplane damping, rain hiss + wiper-less ambience |
| Storm | Dense clouds, heavy rain, lightning flashes & delayed thunder rumble | Lowest wet asphalt grip, stronger crosswind/gust audio |
| Snow | Flakes, frosted ground/summit snowline blend | Lower grip, snow crunch/muted roll noise, snow-country delineators |

## 4. Efficient Browser Natural Animation

- **Instanced / shader-driven motion** instead of per-object JS loops: wind sway on foliage via lightweight vertex shader or batched matrix phase updates; animated ocean via scrolling dual-layer normal UVs + vertex wave displacement; pooled rain/snow/petal/leaf/spray/smoke particle buffers; animated traffic signal phases via shared emissive material state.
- **Respect material separation:** Only tint leaf/canopy materials (`Leavs`, `branches_projection`, palm fronds) for Autumn/Sakura/Winter — keep trunk/bark (`Trank`, `bark`, `lambert5SG`) natural!
