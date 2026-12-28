import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { loadAndRetainModel, releaseModel } from './assets';
import { carMeta, Custom, defaultCustom, DONOR_WHEELS, hasVehicleLod, Vehicle, type CarMeta } from './registry';
import type { PaintFinish } from './types';
import { PAINT_FINISHES } from './vehicles';
import {
  detachStrayWheelFragments,
  extractBodyTires,
  measureWheelAssemblyBounds,
} from './wheelGeometry';

let _glowTex: THREE.CanvasTexture | null = null;
let _scratchTex: THREE.CanvasTexture | null = null;
let _scratchMat: THREE.MeshStandardMaterial | null = null;

function getGlowTex(): THREE.CanvasTexture {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

function getScratchMat(): THREE.MeshStandardMaterial {
  if (_scratchMat) return _scratchMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 55; i++) {
    const x = 20 + Math.random() * 88;
    const y = 30 + Math.random() * 68;
    g.strokeStyle = Math.random() < 0.5 ? 'rgba(210,210,210,.8)' : 'rgba(15,15,15,.85)';
    g.lineWidth = Math.random() * 1.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 50, y + (Math.random() - 0.5) * 12);
    g.stroke();
  }
  _scratchTex = new THREE.CanvasTexture(c);
  _scratchTex.colorSpace = THREE.SRGBColorSpace;
  _scratchMat = new THREE.MeshStandardMaterial({
    map: _scratchTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    roughness: 0.8,
  });
  return _scratchMat;
}

function sprite(color: number, size: number) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: getGlowTex(),
      color,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    })
  );
  s.scale.setScalar(size);
  s.visible = false;
  return s;
}

const RIM_EXCLUDE_RE = /rin|rim|bolt|nut|cap|alloy|metal|chrome|brake|calip|disc|disk|rotor/i;
const RUBBER_MAT_RE = /tire|tyre|rubber|ruber|pneu|tread|sidewall/i;

function isTireRubberMat(name: string, vehicleId?: string): boolean {
  if (!name) return false;
  if (vehicleId === 'r8' && /^Material\.002$/i.test(name)) return true;
  if (vehicleId === 'amggt' && /^Material\.023$/i.test(name)) return true;
  if (RIM_EXCLUDE_RE.test(name)) return false;
  return RUBBER_MAT_RE.test(name);
}

/** Ensure every material texture has correct colorSpace, anisotropy, and clean glass/opacity flags. */
function fixMaterialTextures(mat: THREE.Material, anisotropy = 8, vehicleId?: string) {
  const std = mat as THREE.MeshStandardMaterial & { transmission?: number; thickness?: number; ior?: number };
  if (!std.isMeshStandardMaterial) return;

  const setTex = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
    if (!tex) return;
    let changed = false;
    const wantCs = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (tex.colorSpace !== wantCs) {
      tex.colorSpace = wantCs;
      changed = true;
    }
    if (tex.anisotropy !== anisotropy && anisotropy > 0) {
      tex.anisotropy = anisotropy;
      changed = true;
    }
    if (changed) tex.needsUpdate = true;
  };
  setTex(std.map, true);
  setTex(std.emissiveMap, true);
  setTex(std.normalMap, false);
  setTex(std.roughnessMap, false);
  setTex(std.metalnessMap, false);
  setTex(std.aoMap, false);

  // Convert KHR_materials_transmission glass into clean reflective tinted automotive glass
  // (avoids expensive extra transmission passes & dark/flickering windshields).
  const hasTransmission = typeof std.transmission === 'number' && std.transmission > 0.05;
  const looksLikeGlass = hasTransmission || /glass|window|windshield|luscent|gls_|lampcover|hlgl|tlgl/i.test(std.name);
  if (looksLikeGlass) {
    if (hasTransmission) {
      std.transmission = 0;
      std.thickness = 0;
    }
    std.transparent = true;
    std.opacity = Math.min(std.opacity < 0.99 ? std.opacity : 0.34, 0.55);
    std.roughness = Math.min(std.roughness, 0.12);
    std.metalness = Math.max(std.metalness, 0.1);
    std.depthWrite = false;
    std.envMapIntensity = 1.4;
    std.side = THREE.DoubleSide;
  } else if (std.transparent && std.opacity >= 0.98 && !/light|headlight|taillight|backlight|emissive/i.test(std.name)) {
    std.transparent = false;
    std.depthWrite = true;
  } else if (std.transparent) {
    std.depthWrite = false;
  }

  // Keep true rubber tyres rich dark matte instead of glossy plastic (never hit alloy rims like r8 tyre_rin!).
  if (isTireRubberMat(std.name, vehicleId)) {
    std.roughness = Math.max(std.roughness, 0.8);
    std.metalness = Math.min(std.metalness, 0.08);
  }
}

/** Re-parent a top-level GLB node (whose transform includes meshopt de-quantisation) under a clean pivot. */
function pivot(node: THREE.Object3D, at: THREE.Vector3 | number[]) {
  const p = new THREE.Group();
  if (Array.isArray(at)) p.position.fromArray(at);
  else p.position.copy(at);
  p.updateMatrixWorld(true);
  p.attach(node);
  return p;
}

const byPrefix = (root: THREE.Object3D, name: string) =>
  root.children.find((c) => c.name === name || c.name.startsWith(name + '_'));

async function wheelTemplate(id: string): Promise<{ node: THREE.Object3D; meta: CarMeta; path: string } | null> {
  const path = `vehicles/${id}.glb`;
  const src = await loadAndRetainModel(path);
  return src ? { node: src, meta: carMeta(id), path } : null;
}

interface PaintMatRecord {
  m: THREE.MeshStandardMaterial;
  color: THREE.Color;
  roughness: number;
  metalness: number;
  clearcoat: number;
  iridescence: number;
}

export class CarModel {
  root = new THREE.Group(); // position + heading
  tilt = new THREE.Group(); // ground pitch / roll
  chassis = new THREE.Group(); // sprung mass suspension travel
  sprungBody = new THREE.Group(); // moves body + steerWheel + lamps + decals together with ride height!
  meta: CarMeta;
  wheels: { steer: THREE.Group; spin: THREE.Group; base: THREE.Vector3; r: number; front: boolean }[] = [];
  steerWheel: THREE.Group | null = null;
  steerAxis = new THREE.Vector3(0, -0.3, 0.95);
  paintMats: PaintMatRecord[] = [];
  caliperMats: THREE.MeshStandardMaterial[] = [];
  body: THREE.Object3D | null = null;
  lamps = {
    head: [] as THREE.Sprite[],
    brake: [] as THREE.Sprite[],
    reverse: [] as THREE.Sprite[],
    left: [] as THREE.Sprite[],
    right: [] as THREE.Sprite[],
  };
  brokenHead = [false, false];
  damaged = false;
  private decals: THREE.Mesh[] = [];
  private ownGeometry = new Set<THREE.BufferGeometry>();
  private ownMaterials = new Set<THREE.Material>();
  private retainedPaths: string[] = [];
  private bodyBaseY = 0;
  private rideHeightOffset = 0;

  private constructor(public spec: Vehicle) {
    this.meta = carMeta(spec.id);
    this.root.add(this.tilt);
    this.tilt.add(this.chassis);
    this.chassis.add(this.sprungBody);
  }

  static async load(spec: Vehicle, custom: Custom = defaultCustom(), lod = 0, anisotropy = 8): Promise<CarModel | null> {
    // Gracefully fall back to LOD 0 when a vehicle lacks _lod1/_lod2 GLBs (e.g., gtr, p1gtr, stratos)
    // so AI rivals are never silently dropped and failedAssets stays clean!
    const effectiveLod = lod > 0 && hasVehicleLod(spec.id) ? lod : 0;
    const modelPath = effectiveLod ? `vehicles/lod/${spec.id}_lod${effectiveLod}.glb` : `vehicles/${spec.id}.glb`;
    const template = await loadAndRetainModel(modelPath);
    if (!template) return null;

    const car = new CarModel(spec);
    car.retainedPaths.push(modelPath);
    try {
      const scene = template.clone(true);
      // Fix audited AMG GT GLB source yaw skew (+11.19 deg around Y so body & wheels face dead-straight +Z!).
      if (spec.id === 'amggt') {
        scene.rotation.y = -0.1953;
      }
      scene.updateMatrixWorld(true);

      // Clone materials per instance so paint, finish, and damage never leak into the shared cache.
      const mats = new Map<THREE.Material, THREE.Material>();
      const cloneMat = (src: THREE.Material) => {
        let c = mats.get(src);
        if (!c) {
          c = src.clone();
          mats.set(src, c);
          car.ownMaterials.add(c);
          const std = c as THREE.MeshStandardMaterial;
          if (std.isMeshStandardMaterial) {
            fixMaterialTextures(std, anisotropy, spec.id);
            std.envMapIntensity = Math.max(std.envMapIntensity, 1.05);
            if (spec.paint?.test(src.name)) {
              const phys = std as THREE.MeshPhysicalMaterial;
              car.paintMats.push({
                m: std,
                color: std.color.clone(),
                roughness: std.roughness,
                metalness: std.metalness,
                clearcoat: 'clearcoat' in phys ? phys.clearcoat : 0,
                iridescence: 'iridescence' in phys ? phys.iridescence : 0,
              });
            }
          }
        }
        return c;
      };

      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = effectiveLod < 2;
        m.receiveShadow = effectiveLod < 2;
        if (Array.isArray(m.material)) {
          m.material = m.material.map(cloneMat);
        } else if (m.material) {
          m.material = cloneMat(m.material);
        }
      });

      const body = byPrefix(scene, 'body');
      const steer = byPrefix(scene, 'steer');
      // Extract tire geometry that accidentally stayed inside `body` (SVJ front, Centenario, AMG GT RL)
      // BEFORE attaching `body` to `sprungBody`, so all 4 tires steer, spin, suspend, and swap cleanly.
      const extractedTires = extractBodyTires(scene, body ?? null, spec.id, car.ownGeometry);
      let bodyCenterX = 0;
      if (body) {
        car.body = body;
        car.sprungBody.updateMatrixWorld(true);
        car.sprungBody.attach(body);
        car.bodyBaseY = body.position.y;
        // Derive true rotated body bounds for AMG GT so physics width & headlight placement match actual fenders!
        const bBox = new THREE.Box3().setFromObject(body);
        if (!bBox.isEmpty()) {
          const bSize = bBox.getSize(new THREE.Vector3());
          const bCenter = bBox.getCenter(new THREE.Vector3());
          bodyCenterX = bCenter.x;
          if (spec.id === 'amggt' && bSize.x > 1.5 && bSize.x < 2.3) {
            car.meta.dims = [Number(bSize.x.toFixed(3)), car.meta.dims[1], Number(bSize.z.toFixed(3))];
          }
        }
      }
      if (steer && car.meta.steer) {
        car.steerWheel = pivot(steer, car.meta.steer);
        car.steerAxis.fromArray(car.meta.axis ?? [0, -0.3, 0.95]).normalize();
        // Attach steering wheel under sprungBody so ride height keeps cockpit intact!
        car.sprungBody.add(car.steerWheel);
      }
      await car.mountWheels(scene, custom, effectiveLod, extractedTires, bodyCenterX, anisotropy);
      car.applyPaint(custom.paint, custom.finish ?? 'metallic');
      if (custom.caliper) car.applyCaliperColor(custom.caliper);
      car.setRideHeight(custom.rideHeight ?? 0);
      if (effectiveLod < 2) car.addLamps();
      return car;
    } catch (e) {
      car.dispose();
      throw e;
    }
  }

  private async mountWheels(
    own: THREE.Object3D,
    custom: Custom,
    lod: number,
    extractedTires: Map<string, THREE.Object3D[]>,
    bodyCenterX: number,
    anisotropy: number
  ) {
    const set = lod ? 'stock' : custom.wheels;
    const donorId = set === 'stock' ? DONOR_WHEELS[this.spec.id] : set;
    const rimPath = 'environments/rim.glb';
    const rim = donorId === 'rim' ? await loadAndRetainModel(rimPath) : null;
    if (rim) {
      this.retainedPaths.push(rimPath);
    }
    const donor = donorId && donorId !== 'rim' && donorId !== this.spec.id ? await wheelTemplate(donorId) : null;
    let donorExtracted = new Map<string, THREE.Object3D[]>();
    let donorSceneClone: THREE.Object3D | null = null;
    if (donor) {
      this.retainedPaths.push(donor.path);
      donorSceneClone = donor.node.clone(true);
      donorSceneClone.updateMatrixWorld(true);
      const donorBody = byPrefix(donorSceneClone, 'body');
      // Only extract body tires from donor when donor actually needs them for mounting!
      if (donorId === 'svj' || donorId === 'amggt') {
        donorExtracted = extractBodyTires(donorSceneClone, donorBody ?? null, donorId, this.ownGeometry);
      }
    }

    const rrOwnNode = this.spec.id === 'amggt' ? byPrefix(own, 'wheel_RR') : null;
    const rrMeasured = rrOwnNode
      ? measureWheelAssemblyBounds(rrOwnNode, this.spec.id, 'RR')
      : null;

    for (const wheel of this.meta.wheels) {
      const left = wheel.c[0] > 0;
      const front = wheel.n.startsWith('F');
      const wheelKey = `wheel_${wheel.n}`;
      const ownNode = byPrefix(own, wheelKey);
      if (ownNode) {
        detachStrayWheelFragments(ownNode, this.spec.id, this.sprungBody);
      }

      const extraTires = extractedTires.get(wheelKey) ?? [];
      let ownAssembly: THREE.Object3D | null = null;
      if (ownNode && extraTires.length) {
        const g = new THREE.Group();
        g.name = `${wheelKey}_assembly`;
        g.updateMatrixWorld(true);
        g.attach(ownNode);
        for (const et of extraTires) g.attach(et);
        ownAssembly = g;
      } else if (ownNode) {
        ownAssembly = ownNode;
      } else if (extraTires.length) {
        const g = new THREE.Group();
        g.name = `${wheelKey}_extracted`;
        g.updateMatrixWorld(true);
        for (const et of extraTires) g.attach(et);
        ownAssembly = g;
      }

      const measured = ownAssembly ? measureWheelAssemblyBounds(ownAssembly, this.spec.id, wheel.n) : null;
      // For AMG GT RL: if we successfully extracted Material.023 RL tire, prefer its measured center;
      // still mirror X across true body center if the node looks incomplete (radius < 0.31).
      const amgRlIncomplete = this.spec.id === 'amggt' && wheel.n === 'RL' && rrMeasured && (!measured || measured.radius < 0.31);
      const centerVec = measured ? measured.center : new THREE.Vector3().fromArray(wheel.c);
      const targetRadius = amgRlIncomplete ? rrMeasured.radius : measured ? measured.radius : wheel.r;
      const mountCenter = amgRlIncomplete
        ? new THREE.Vector3(2 * bodyCenterX - rrMeasured.center.x, rrMeasured.center.y, rrMeasured.center.z)
        : centerVec.clone();

      wheel.c = [mountCenter.x, mountCenter.y, mountCenter.z];
      wheel.r = targetRadius;

      const steer = new THREE.Group();
      const spin = new THREE.Group();
      steer.position.copy(mountCenter);
      steer.add(spin);
      let tyre: THREE.Object3D | null = null;
      const matOwnerId = rim ? undefined : donor ? donorId : this.spec.id;

      if (rim) {
        const r = rim.clone(true);
        r.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(r);
        const size = box.getSize(new THREE.Vector3());
        const c = box.getCenter(new THREE.Vector3());
        const holder = new THREE.Group();
        r.position.sub(c);
        holder.add(r);
        holder.rotation.z = left ? -Math.PI / 2 : Math.PI / 2;
        holder.scale.setScalar((targetRadius * 2) / Math.max(0.01, Math.max(size.x, size.z)));
        tyre = holder;
      } else if (donor && donorSceneClone) {
        const node = byPrefix(donorSceneClone, wheelKey);
        const dExtra = donorExtracted.get(wheelKey) ?? [];
        if (node) {
          detachStrayWheelFragments(node, donorId!, null);
          let dAssembly: THREE.Object3D = node;
          if (dExtra.length) {
            const dg = new THREE.Group();
            dg.updateMatrixWorld(true);
            dg.attach(node);
            for (const de of dExtra) dg.attach(de);
            dAssembly = dg;
          }
          const db = measureWheelAssemblyBounds(dAssembly, donorId!, wheel.n);
          if (db) {
            const p = pivot(dAssembly, db.center);
            p.position.set(0, 0, 0);
            if (Math.abs(db.alignYawRad) > 0.001) p.rotation.y = db.alignYawRad;
            p.scale.setScalar(targetRadius / db.radius);
            tyre = p;
          }
        }
      }
      if (!tyre && amgRlIncomplete) {
        const rr = byPrefix(own, 'wheel_RR');
        if (rr) {
          const clone = rr.clone(true);
          // Apply parent's yaw so mirror bounds match chassis coordinates.
          const tmpGroup = new THREE.Group();
          tmpGroup.rotation.y = own.rotation.y;
          tmpGroup.add(clone);
          tmpGroup.updateMatrixWorld(true);
          const db = measureWheelAssemblyBounds(clone, this.spec.id, 'RR');
          if (db) {
            const p = pivot(clone, db.center);
            p.position.set(0, 0, 0);
            p.rotation.y = Math.PI + own.rotation.y;
            tyre = p;
          }
        }
      }
      if (!tyre && ownAssembly) {
        const p = pivot(ownAssembly, mountCenter);
        p.position.set(0, 0, 0);
        if (measured && Math.abs(measured.alignYawRad) > 0.001) {
          p.rotation.y = measured.alignYawRad;
        }
        tyre = p;
      }
      if (tyre) {
        tyre.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const applyRimMat = (rawMat: THREE.Material) => {
            const std = rawMat as THREE.MeshStandardMaterial;
            if (!std?.isMeshStandardMaterial) return rawMat;
            const mat = this.ownMaterials.has(std) ? std : std.clone();
            if (mat !== std) {
              this.ownMaterials.add(mat);
              fixMaterialTextures(mat, anisotropy, matOwnerId);
            }
            if (
              custom.rim &&
              !isTireRubberMat(mat.name, matOwnerId) &&
              !/brake|calip|disc|disk|rotor/i.test(mat.name)
            ) {
              const l = mat.color.r + mat.color.g + mat.color.b;
              if (mat.map || l > 0.12) mat.color.set(custom.rim);
            }
            return mat;
          };
          m.material = Array.isArray(m.material) ? m.material.map(applyRimMat) : applyRimMat(m.material);
          m.castShadow = lod < 2;
        });
        spin.add(tyre);
      }
      const hub = byPrefix(own, `hub_${wheel.n}`);
      if (hub && set === 'stock') {
        const h = pivot(hub, mountCenter);
        h.position.set(0, 0, 0);
        h.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const regCal = (rawMat: THREE.Material) => {
            const std = rawMat as THREE.MeshStandardMaterial;
            if (!std?.isMeshStandardMaterial) return rawMat;
            const mat = this.ownMaterials.has(std) ? std : std.clone();
            if (mat !== std) {
              this.ownMaterials.add(mat);
              fixMaterialTextures(mat, anisotropy, this.spec.id);
            }
            if (/caliper|caliber|brake|pinza|etrier/i.test(mat.name)) {
              this.caliperMats.push(mat);
            }
            return mat;
          };
          m.material = Array.isArray(m.material) ? m.material.map(regCal) : regCal(m.material);
        });
        steer.add(h);
      }
      this.tilt.add(steer);
      this.wheels.push({ steer, spin, base: steer.position.clone(), r: targetRadius, front });
    }
  }

  applyPaint(color: string | null, finish: PaintFinish = 'metallic') {
    const f = PAINT_FINISHES.find((x) => x.id === finish) ?? PAINT_FINISHES[1];
    for (const p of this.paintMats) {
      const phys = p.m as THREE.MeshPhysicalMaterial;
      if (color) {
        p.m.color.set(color);
        p.m.metalness = f.metalness;
        p.m.roughness = f.roughness;
        if ('clearcoat' in phys) {
          phys.clearcoat = f.clearcoat;
          phys.iridescence = f.iridescence;
        }
      } else {
        p.m.color.copy(p.color);
        p.m.metalness = p.metalness;
        p.m.roughness = p.roughness;
        if ('clearcoat' in phys) {
          phys.clearcoat = p.clearcoat;
          phys.iridescence = p.iridescence;
        }
      }
      p.m.needsUpdate = true;
    }
  }

  applyCaliperColor(color: string | null) {
    if (!color) return;
    for (const m of this.caliperMats) {
      m.color.set(color);
      m.needsUpdate = true;
    }
  }

  setRideHeight(offsetM: number) {
    this.rideHeightOffset = THREE.MathUtils.clamp(Number.isFinite(offsetM) ? offsetM : 0, -0.06, 0.08);
    // Keep bodyBaseY intact AND move sprungBody (containing body + steerWheel + lamps + decals) together!
    if (this.body) this.body.position.y = this.bodyBaseY;
    this.sprungBody.position.y = this.rideHeightOffset;
  }

  /** Find the body surface in sprungBody-local coordinates so lamps stay flush at any world/ride transform. */
  private addLamps() {
    if (!this.body) return;
    const [w, h, l] = this.meta.dims;
    this.sprungBody.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const localHit = new THREE.Vector3();
    const surface = (x: number, y: number, dir: 1 | -1) => {
      const origin = new THREE.Vector3(x, y, -dir * (l / 2 + 1)).applyMatrix4(this.sprungBody.matrixWorld);
      const direction = new THREE.Vector3(0, 0, dir).transformDirection(this.sprungBody.matrixWorld).normalize();
      ray.set(origin, direction);
      const hit = ray.intersectObject(this.body!, true)[0];
      if (!hit) return (-dir * l) / 2;
      localHit.copy(hit.point);
      this.sprungBody.worldToLocal(localHit);
      return Math.abs(localHit.z) > l * 0.3 ? localHit.z - dir * 0.04 : (-dir * l) / 2;
    };
    const add = (list: THREE.Sprite[], x: number, y: number, rear: boolean, color: number, size: number) => {
      const s = sprite(color, size);
      s.position.set(x, y, surface(x, y, rear ? 1 : -1));
      this.sprungBody.add(s);
      list.push(s);
    };
    for (const sx of [1, -1]) {
      add(this.lamps.head, sx * w * 0.32, h * 0.46, false, 0xfff1d0, 0.58);
      add(this.lamps.brake, sx * w * 0.31, h * 0.55, true, 0xff1500, 0.58);
      add(this.lamps.reverse, sx * w * 0.17, h * 0.45, true, 0xffffff, 0.28);
      const side = sx > 0 ? this.lamps.left : this.lamps.right;
      add(side, sx * w * 0.39, h * 0.52, true, 0xff9000, 0.4);
      add(side, sx * w * 0.39, h * 0.46, false, 0xff9000, 0.4);
    }
  }

  setLights(o: { head: boolean; brake: boolean; reverse: boolean; left: boolean; right: boolean }) {
    const L = this.lamps;
    L.head.forEach((s, i) => (s.visible = o.head && !this.brokenHead[i]));
    L.brake.forEach((s) => (s.visible = o.brake));
    L.reverse.forEach((s) => (s.visible = o.reverse));
    L.left.forEach((s) => (s.visible = o.left));
    L.right.forEach((s) => (s.visible = o.right));
  }

  /** Animates front wheel steer angles and up to 540° lock-to-lock steering wheel (ONLY where GLB has `steer`!). */
  setSteering(angle: number) {
    for (const w of this.wheels) if (w.front) w.steer.rotation.y = angle;
    if (this.steerWheel) {
      const steerNorm = THREE.MathUtils.clamp(angle / 0.54, -1, 1);
      // Scale smoothly up to ±270° (540° total lock-to-lock rotation).
      this.steerWheel.quaternion.setFromAxisAngle(this.steerAxis, -steerNorm * Math.PI * 1.15);
    }
  }

  spinWheels(dist: number) {
    for (const w of this.wheels) w.spin.rotation.x += dist / Math.max(0.18, w.r);
  }

  /** Controlled vertex deformation + scratch decal projection (clamped severity, singular guard, normal update). */
  dent(worldPoint: THREE.Vector3, worldDir: THREE.Vector3, rawSeverity: number) {
    if (!this.body) return;
    const severity = THREE.MathUtils.clamp(Number.isFinite(rawSeverity) ? rawSeverity : 0, 0, 1);
    if (severity <= 0.01) return;
    this.root.updateMatrixWorld(true);
    const radius = 0.55 + severity * 0.45;
    const depth = 0.05 + severity * 0.2;
    const v = new THREE.Vector3();
    const inv = new THREE.Matrix4();
    const meshes: THREE.Mesh[] = [];
    this.body.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    let best: { mesh: THREE.Mesh; d: number; p: THREE.Vector3 } | null = null;

    for (const mesh of meshes) {
      if (Math.abs(mesh.matrixWorld.determinant()) < 1e-8) continue;
      const sphere = (mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!))
        .clone()
        .applyMatrix4(mesh.matrixWorld);
      if (sphere.distanceToPoint(worldPoint) > radius) continue;
      if (!this.ownGeometry.has(mesh.geometry)) {
        const g = mesh.geometry.clone();
        const a = g.attributes.position;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
        g.setAttribute('position', new THREE.BufferAttribute(f, 3));
        mesh.geometry = g;
        this.ownGeometry.add(g);
      }
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      inv.copy(mesh.matrixWorld).invert();
      let touched = false;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const d = v.distanceTo(worldPoint);
        if (!best || d < best.d) best = { mesh, d, p: v.clone() };
        if (d > radius) continue;
        const k = (1 - d / radius) ** 1.5;
        const n = Math.sin(v.x * 23.1) * Math.sin(v.y * 31.7) * Math.sin(v.z * 17.3);
        v.addScaledVector(worldDir, depth * k * (1 + n * 0.6)).applyMatrix4(inv);
        pos.setXYZ(i, v.x, v.y, v.z);
        touched = true;
      }
      if (touched) {
        pos.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
        mesh.geometry.computeBoundingSphere();
        mesh.geometry.computeBoundingBox();
      }
    }

    if (best && this.decals.length < 14 && typeof document !== 'undefined') {
      const target = best.mesh;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldDir.clone().negate());
      try {
        const geo = new DecalGeometry(target, best.p, new THREE.Euler().setFromQuaternion(q), new THREE.Vector3(radius, radius * 0.6, 0.5));
        if (geo.attributes.position?.count) {
          const decal = new THREE.Mesh(geo, getScratchMat());
          this.sprungBody.attach(decal);
          this.decals.push(decal);
        } else {
          geo.dispose();
        }
      } catch (e) {
        console.warn('decal skipped', e);
      }
    }
    this.lamps.head.forEach((s, i) => {
      if (s.getWorldPosition(v).distanceTo(worldPoint) < 1.1 && severity > 0.25) this.brokenHead[i] = true;
    });
    this.damaged = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.ownGeometry.forEach((g) => g.dispose());
    this.ownGeometry.clear();
    this.ownMaterials.forEach((m) => m.dispose());
    this.ownMaterials.clear();
    this.decals.forEach((d) => d.geometry.dispose());
    this.decals.length = 0;
    for (const list of Object.values(this.lamps)) {
      list.forEach((s) => s.material.dispose());
      list.length = 0;
    }
    for (const path of this.retainedPaths) releaseModel(path);
    this.retainedPaths = [];
  }
}
