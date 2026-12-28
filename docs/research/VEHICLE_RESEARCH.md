# Automotive Engineering & 19-Vehicle Technical Research

**Accessed Date:** 2026-12-28

## 1. Real-World Vehicle Dynamics Principles

### Pacejka Magic Formula (Tire Forces)
- Empirical curve modeling lateral force $F_y$, longitudinal force $F_x$, and self-aligning torque $M_z$ against slip angle $\alpha$ or slip ratio $\kappa$:
  $$y(x) = D \sin\big(C \arctan\big(Bx - E(Bx - \arctan Bx)\big)\big)$$
- Peak grip $D$ is **load-sensitive** ($F_z$): doubling vertical load yields **less than double** lateral grip, which is why weight transfer and anti-roll bar balance directly govern understeer vs. oversteer.
- Combined slip friction ellipse prevents simultaneous 100% braking and 100% cornering.

### Suspension Natural Frequency & Damping Ratio
- Natural frequency $f_n = \frac{1}{2\pi}\sqrt{k_w / m_s}$:
  - Road / comfort cars: ~1.0–1.5 Hz
  - Sports / GT cars: ~1.8–2.5 Hz
  - Track-focused / hypercars: ~2.5–3.5+ Hz
- Damping ratio $\zeta = \frac{c}{2\sqrt{k_w m_s}}$: target ~0.65–0.85 for responsive bump compliance without excessive bouncing or instability over crests.
- **Anti-Roll Bars (ARBs):** Transfer lateral roll load across an axle without stiffening heave ride; stiffer front ARB shifts load transfer forward → **understeer**; stiffer rear ARB → **oversteer**.

### Wheel Geometry, Fitment & Brakes
- Performance JDM & supercar wheelbases typically span ~2.45–2.80 m (e.g., NSX ~2.53 m, R35 GT-R ~2.78 m).
- Common staggered fitments (wider rear rims/tires) balance traction and turn-in; typical static camber ranges from $-0.5^\circ$ to $-1.5^\circ$ (road) up to $-3.5^\circ$ (track).
- Modern supercars carry 380–390 mm vented/slotted brake rotors with multi-piston calipers; forged/flow-formed wheels reduce unsprung rotational mass.
- Authentic cockpit steering rotation reaches up to **540°** (lock-to-lock) on modern sims — animated **only** where the GLB provides a distinct `steer` node.

---

## 2. Verified 19-Vehicle GLB Binary Audit (2026-12-28)

Direct binary parsing of `src/assets/vehicles/*.glb` (all `EXT_meshopt_compression` + `KHR_mesh_quantization`, GLB v2, 0 bad indices, 0 missing normals):

| ID | Size (KB) | Tris | Mats | Imgs | Wheel Nodes | Steer Node | Notable Asset Traits |
|---|---:|---:|---:|---:|---|---|---|
| `amggt` | 863 | 80,293 | 27 | 0 | FL/FR/RL/RR | No | Malformed `wheel_RL` & baked yaw; runtime mirrored hub fix + yaw straighten |
| `c110` | 623 | 60,247 | 18 | 25 | FL/FR/RL/RR | No | `KHR_materials_clearcoat` + `KHR_materials_transmission` |
| `c4s` | 678 | 61,307 | 2 | 1 | FL/FR/RL/RR | No | 2 LODs (`lod1`, `lod2`) |
| `c7` | 632 | 88,033 | 13 | 2 | FL/FR/RL/RR | No | 2 LODs, `clearcoat` |
| `centenario` | 1,175 | 98,165 | 38 | 7 | FL/FR/RL/RR | **Yes** | Embedded tires under `body` (`pneu.005`/`TIRE32`) extracted at runtime |
| `concept` | 758 | 82,341 | 29 | 14 | FL/FR/RL/RR | No | `iridescence`, `emissive_strength`, `transmission`, `variants`, `texture_transform` |
| `demon` | 423 | 56,242 | 10 | 0 | FL/FR/RL/RR | No | Solid colors / vertex-less PBR |
| `gt500` | 462 | 57,762 | 27 | 8 | FL/FR/RL/RR | **Yes** | 2 LODs, `clearcoat` |
| `gtr` | 640 | 82,382 | 25 | 0 | FL/FR/RL/RR | **Yes** | Stray `material_28` fragment rule |
| `jeep` | 613 | 57,139 | 14 | 12 | FL/FR/RL/RR | **Yes** | Stray `body` fragment rule |
| `m3` | 556 | 56,106 | 14 | 9 | FL/FR/RL/RR | **Yes** | 2 LODs, `clearcoat` |
| `p1gtr` | 739 | 57,451 | 37 | 51 | FL/FR/RL/RR | No | Highest texture count (51 images); serves as wheel donor for `senna` |
| `r34` | 441 | 55,980 | 15 | 6 | FL/FR/RL/RR | No | 2 LODs, `clearcoat` + `transmission` |
| `r8` | 836 | 100,704 | 25 | 3 | FL/FR/RL/RR | No | Highest triangle count (100,704 tris), `clearcoat` + `transmission` |
| `senna` | 484 | 75,869 | 21 | 1 | **None** | No | Borrows `p1gtr` wheel nodes centered at measured arch positions |
| `stratos` | 504 | 55,988 | 4 | 6 | FL/FR/RL/RR | No | Fixed rally livery (`tyre` mat pattern) |
| `svj` | 413 | 59,424 | 29 | 1 | FL/FR/RL/RR | No | 2 LODs; front tire mesh embedded in `body` (`WheelTireBump`) + ~16°/17° baked yaw |
| `urus` | 804 | 56,378 | 3 | 9 | FL/FR/RL/RR | No | 2 LODs, `clearcoat` + `transmission` |
| `veyron` | 381 | 56,081 | 7 | 6 | FL/FR/RL/RR | No | Legacy `_t.jpg`/`_t2.jpg` showed stark bright-white interior under strong ambient/lighting |

**Note on interior camera findings (`_t.jpg` & `_t2.jpg`):** Inspection of existing root screenshots revealed washed-out bright white interior shading on `veyron`, slightly blocked sightline / steering wheel clipping near top frame on `c4s`, and low dark dash angle on `stratos`. These are actionable visual realism candidates for Milestone 4.
