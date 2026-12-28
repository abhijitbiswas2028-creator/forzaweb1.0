import * as THREE from 'three';

export interface SplitRule {
  matPattern: RegExp;
  target: (p: THREE.Vector3) => string | null;
}

export interface StrayRule {
  matPattern: RegExp;
  maxVerts?: number;
}

export interface WheelAssemblyConfig {
  /** Tire primitives that accidentally stayed inside `body` during GLB processing and belong on `wheel_*`. */
  bodyTireSplits?: SplitRule[];
  /** Non-wheel fragments (arch liners, suspension struts, stray body tris) accidentally grouped into `wheel_*`. */
  strayWheelFragments?: StrayRule[];
  /** Material name regex identifying the rubber tire mesh inside `wheel_*` for exact hub/radius measurement. */
  tireMatPattern?: RegExp;
  /** Minimum X-width threshold (m) or yaw angle (rad) to trigger straightening baked front-wheel steering yaw. */
  alignFrontYaw?: boolean;
}

const DEFAULT_TIRE_RE = /(tire|tyre|tiretread|tireside|pneu|rubber|ruber)(?!.*(rin|rim|bolt|nut|cap|disc|disk|rotor|calip))/i;
const RIM_EXCL_RE = /rin|rim|bolt|nut|cap|disc|disk|rotor|calip|metal|alloy|chrome/i;

export const VEHICLE_WHEEL_CONFIG: Record<string, WheelAssemblyConfig> = {
  svj: {
    bodyTireSplits: [
      {
        matPattern: /^WheelTireBump$/i,
        target: (p) => (p.x > 0 ? 'wheel_FL' : 'wheel_FR'),
      },
    ],
    strayWheelFragments: [{ matPattern: /^CARBONE$/i, maxVerts: 64 }],
    tireMatPattern: /^WheelTireBump$/i,
    alignFrontYaw: true,
  },
  centenario: {
    bodyTireSplits: [
      {
        matPattern: /^(pneu\.005|TIRE32)$/i,
        target: (p) => (p.x > 0 ? (p.z > 0 ? 'wheel_FL' : 'wheel_RL') : p.z > 0 ? 'wheel_FR' : 'wheel_RR'),
      },
    ],
    strayWheelFragments: [{ matPattern: /^Carbon_R$/i, maxVerts: 64 }],
    tireMatPattern: /^pneu\.005$/i,
    alignFrontYaw: true,
  },
  concept: {
    strayWheelFragments: [{ matPattern: /^Mechanical$/i, maxVerts: 120 }],
    tireMatPattern: /^(Tiretread|Tireside)$/i,
    alignFrontYaw: true,
  },
  jeep: {
    strayWheelFragments: [{ matPattern: /^body$/i, maxVerts: 32 }],
    tireMatPattern: /^(ruber|wheel\.001)$/i,
  },
  gtr: {
    strayWheelFragments: [{ matPattern: /^material_28$/i, maxVerts: 64 }],
  },
  stratos: {
    tireMatPattern: /^tyre$/i,
  },
  gt500: {
    tireMatPattern: /^(Tread|SideWall)$/i,
  },
  r8: {
    // R8 rubber tire is Material.002; tyre_rin / tyre_rin_bolts are alloy rim & lug bolts!
    tireMatPattern: /^Material\.002$/i,
  },
  amggt: {
    // AMG GT's RL tire primitive (Material.023, 415 verts) remained welded inside `body` in the source GLB.
    bodyTireSplits: [
      {
        matPattern: /^Material\.023$/i,
        target: (p) => (p.x > 0 && p.z < 0 && p.y < 0.78 ? 'wheel_RL' : null),
      },
    ],
    tireMatPattern: /^Material\.023$/i,
    alignFrontYaw: true,
  },
};

export interface WheelBounds {
  center: THREE.Vector3;
  radius: number;
  width: number;
  minY: number;
  maxY: number;
  size: THREE.Vector3;
  alignYawRad: number;
}

/**
 * Splits indexed or non-indexed meshes matching `bodyTireSplits` inside `body` into per-wheel sub-meshes.
 * Triangles are moved into a target `wheel_*` map only when all three vertices classify to the same corner
 * (so we never tear meshes across the centerline). Original `body` meshes are untouched unless fully partitioned.
 */
export function extractBodyTires(
  scene: THREE.Object3D,
  body: THREE.Object3D | null,
  vehicleId: string,
  ownGeometries?: Set<THREE.BufferGeometry>
): Map<string, THREE.Object3D[]> {
  const extracted = new Map<string, THREE.Object3D[]>();
  const rules = VEHICLE_WHEEL_CONFIG[vehicleId]?.bodyTireSplits;
  if (!body || !rules?.length) return extracted;

  scene.updateMatrixWorld(true);
  const toProcess: { mesh: THREE.Mesh; rule: SplitRule }[] = [];
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const matName = mat?.name ?? '';
    const rule = rules.find((r) => r.matPattern.test(matName));
    if (rule) toProcess.push({ mesh: m, rule });
  });

  const v = new THREE.Vector3();
  const matWorld = new THREE.Matrix4();

  for (const { mesh, rule } of toProcess) {
    const srcGeo = mesh.geometry;
    const posAttr = srcGeo.attributes.position as THREE.BufferAttribute | undefined;
    if (!posAttr) continue;
    matWorld.copy(mesh.matrixWorld);

    const vertTargets: (string | null)[] = new Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(matWorld);
      vertTargets[i] = rule.target(v);
    }

    const idxAttr = srcGeo.index;
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
    const buckets = new Map<string, number[]>();
    const leftovers: number[] = [];

    for (let t = 0; t < triCount; t++) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      if (i0 >= posAttr.count || i1 >= posAttr.count || i2 >= posAttr.count) continue;
      const k0 = vertTargets[i0];
      const k1 = vertTargets[i1];
      const k2 = vertTargets[i2];
      if (k0 && k0 === k1 && k0 === k2) {
        let list = buckets.get(k0);
        if (!list) {
          list = [];
          buckets.set(k0, list);
        }
        list.push(i0, i1, i2);
      } else {
        leftovers.push(i0, i1, i2);
      }
    }

    if (!buckets.size) continue;

    // Build compact sub-geometry per wheel corner preserving all attributes (incl. interleaved/normalized).
    const buildSubGeo = (indices: number[]): THREE.BufferGeometry => {
      const remap = new Map<number, number>();
      const newOrder: number[] = [];
      const useU16 = indices.length <= 65535;
      const newIdx = useU16 ? new Uint16Array(indices.length) : new Uint32Array(indices.length);
      for (let i = 0; i < indices.length; i++) {
        const old = indices[i];
        let ni = remap.get(old);
        if (ni === undefined) {
          ni = newOrder.length;
          remap.set(old, ni);
          newOrder.push(old);
        }
        newIdx[i] = ni;
      }
      const geo = new THREE.BufferGeometry();
      for (const [attrName, attr] of Object.entries(srcGeo.attributes)) {
        const ba = attr as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
        const itemSize = ba.itemSize;
        const out = new Float32Array(newOrder.length * itemSize);
        for (let i = 0; i < newOrder.length; i++) {
          const srcIdx = newOrder[i];
          const base = i * itemSize;
          if (itemSize >= 1) out[base] = ba.getX(srcIdx);
          if (itemSize >= 2) out[base + 1] = ba.getY(srcIdx);
          if (itemSize >= 3) out[base + 2] = ba.getZ(srcIdx);
          if (itemSize >= 4) out[base + 3] = ba.getW(srcIdx);
        }
        // Normalize integer attributes strictly per glTF/WebGL spec (clamp signed min to -1).
        if ('normalized' in ba && ba.normalized) {
          const rawArr = (ba as THREE.BufferAttribute).array;
          const isSigned = rawArr instanceof Int16Array || rawArr instanceof Int8Array;
          const denom =
            rawArr instanceof Int16Array
              ? 32767
              : rawArr instanceof Uint16Array
                ? 65535
                : rawArr instanceof Int8Array
                  ? 127
                  : rawArr instanceof Uint8Array
                    ? 255
                    : 1;
          if (denom > 1) {
            for (let i = 0; i < out.length; i++) {
              const nv = out[i] / denom;
              out[i] = isSigned ? Math.max(-1, nv) : nv;
            }
          }
        }
        geo.setAttribute(attrName, new THREE.BufferAttribute(out, itemSize));
      }
      geo.setIndex(new THREE.BufferAttribute(newIdx, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      ownGeometries?.add(geo);
      return geo;
    };

    for (const [targetWheelName, indices] of buckets) {
      const subGeo = buildSubGeo(indices);
      const subMesh = new THREE.Mesh(subGeo, mesh.material);
      subMesh.name = `${mesh.name || 'extracted_tire'}_${targetWheelName}`;
      subMesh.castShadow = mesh.castShadow;
      subMesh.receiveShadow = mesh.receiveShadow;
      // Preserve exact world transform from `mesh` so attaching into a wheel pivot never shifts vertices.
      mesh.matrixWorld.decompose(subMesh.position, subMesh.quaternion, subMesh.scale);
      subMesh.updateMatrixWorld(true);
      let list = extracted.get(targetWheelName);
      if (!list) {
        list = [];
        extracted.set(targetWheelName, list);
      }
      list.push(subMesh);
    }

    if (leftovers.length > 0) {
      mesh.geometry = buildSubGeo(leftovers);
    } else {
      mesh.removeFromParent();
    }
  }

  return extracted;
}

/**
 * Moves non-wheel stray meshes (carbon arch liners, suspension struts, stray body triangles)
 * off a `wheel_*` node and back onto `chassis` (preserving world transform), or discards them when `chassis` is null.
 */
export function detachStrayWheelFragments(
  wheelNode: THREE.Object3D,
  vehicleId: string,
  chassis: THREE.Object3D | null
): THREE.Mesh[] {
  const rules = VEHICLE_WHEEL_CONFIG[vehicleId]?.strayWheelFragments;
  if (!rules?.length) return [];
  wheelNode.updateMatrixWorld(true);
  if (chassis) chassis.updateMatrixWorld(true);

  const moved: THREE.Mesh[] = [];
  wheelNode.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const matName = mat?.name ?? '';
    const vCount = m.geometry?.attributes?.position?.count ?? 0;
    const hit = rules.some((r) => r.matPattern.test(matName) && (r.maxVerts == null || vCount <= r.maxVerts));
    if (hit) moved.push(m);
  });

  for (const m of moved) {
    if (chassis) chassis.attach(m);
    else m.removeFromParent();
  }
  return moved;
}

/**
 * Finds the Y rotation (radians) around `center` that aligns a pre-steered wheel face with the YZ plane (+Z forward).
 * Only samples up to ~1200 vertices from the reference meshes so load-time cost is < 1 ms.
 */
export function measureWheelAlignYaw(
  objects: THREE.Object3D[],
  center: THREE.Vector3
): number {
  const pts: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  const meshes: THREE.Mesh[] = [];
  for (const obj of objects) {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry?.attributes?.position?.count) meshes.push(m);
    });
  }
  const perMeshQuota = Math.max(24, Math.floor(1200 / Math.max(1, meshes.length)));
  for (const m of meshes) {
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const step = Math.max(1, Math.floor(pos.count / perMeshQuota));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      pts.push(new THREE.Vector3(v.x - center.x, 0, v.z - center.z));
    }
  }
  if (pts.length < 12) return 0;

  const evalWidth = (rad: number) => {
    const cs = Math.cos(rad);
    const sn = Math.sin(rad);
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      // Three.js rotation around +Y: x' = x*cos(a) + z*sin(a)
      const rx = p.x * cs + p.z * sn;
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
    }
    return maxX - minX;
  };

  let bestDeg = 0;
  let bestW = evalWidth(0);
  for (let deg = -45; deg <= 45; deg += 0.5) {
    const w = evalWidth((deg * Math.PI) / 180);
    if (w < bestW) {
      bestW = w;
      bestDeg = deg;
    }
  }
  // Ignore tiny noise (< 3.5 deg) so straight wheels remain untouched at exact 0 rad.
  return Math.abs(bestDeg) >= 3.5 ? (bestDeg * Math.PI) / 180 : 0;
}

/**
 * Measures true world-space wheel center, radius, width, and optional baked pre-steer yaw correction.
 * Prefers rubber tire meshes when present so brake calipers, struts, or stray trim never pull the hub pivot off-center.
 */
export function measureWheelAssemblyBounds(
  node: THREE.Object3D,
  vehicleId?: string,
  wheelName?: string
): WheelBounds | null {
  node.updateMatrixWorld(true);
  const cfg = vehicleId ? VEHICLE_WHEEL_CONFIG[vehicleId] : undefined;
  const tireRe = cfg?.tireMatPattern ?? DEFAULT_TIRE_RE;

  const tireMeshes: THREE.Mesh[] = [];
  const explicitPattern = cfg?.tireMatPattern;
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const mn = mat?.name ?? '';
    if (!mn) return;
    if (explicitPattern ? explicitPattern.test(mn) : (tireRe.test(mn) && !RIM_EXCL_RE.test(mn))) {
      tireMeshes.push(m);
    }
  });

  // Use tire meshes only if they collectively describe a full tire (height >= 0.45 m).
  const tireBox = new THREE.Box3();
  for (const tm of tireMeshes) tireBox.expandByObject(tm);
  const useTireBox = !tireBox.isEmpty() && tireBox.getSize(new THREE.Vector3()).y >= 0.45;

  const box = useTireBox ? tireBox : new THREE.Box3().setFromObject(node);
  if (box.isEmpty()) return null;

  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  let alignYawRad = 0;
  const isFront = !!wheelName && wheelName.startsWith('F');
  if (isFront && cfg?.alignFrontYaw) {
    alignYawRad = measureWheelAlignYaw(useTireBox ? tireMeshes : [node], center);
  }

  let radius = Math.max(0.18, Math.max(size.y, size.z) / 2);
  let width = size.x;
  if (Math.abs(alignYawRad) > 0.001) {
    // Recompute true wheel diameter/width along its un-steered local frame so Z-extent isn't foreshortened/inflated!
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), alignYawRad);
    const v = new THREE.Vector3();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const refs = useTireBox ? tireMeshes : [node];
    for (const ref of refs) {
      ref.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const pos = m.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
        if (!pos) return;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(center).applyQuaternion(q);
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
        }
      });
    }
    if (Number.isFinite(minX)) {
      width = maxX - minX;
      radius = Math.max(0.18, Math.max(size.y, maxZ - minZ) / 2);
    }
  }

  return {
    center,
    radius,
    width,
    minY: box.min.y,
    maxY: box.max.y,
    size,
    alignYawRad,
  };
}

/**
 * Computes the residual vertical adjustment (in `tilt`-local space) needed to place wheel `i`'s
 * tire bottom flush on `physGroundY` WITHOUT double-counting slope pitch/roll already encoded in `rootQuat`.
 */
export function computeResidualWheelDropY(
  wheelBase: THREE.Vector3,
  rootY: number,
  rootQuat: THREE.Quaternion,
  physGroundY: number,
  scratchOffset: THREE.Vector3,
  scratchUp: THREE.Vector3,
  wheelRadius?: number
): number {
  const localBottomY = wheelRadius != null ? wheelBase.y - wheelRadius : 0;
  scratchOffset.set(wheelBase.x, localBottomY, wheelBase.z).applyQuaternion(rootQuat);
  scratchUp.set(0, 1, 0).applyQuaternion(rootQuat);
  const predictedBottomWorldY = rootY + scratchOffset.y;
  return THREE.MathUtils.clamp((physGroundY - predictedBottomWorldY) / Math.max(0.5, scratchUp.y), -0.14, 0.14);
}
