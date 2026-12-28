import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { loadModel } from './assets';
import { carMeta, Custom, defaultCustom, DONOR_WHEELS, Vehicle, type CarMeta } from './registry';

const glowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

const scratchTex = (() => {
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
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const scratchMat = new THREE.MeshStandardMaterial({
  map: scratchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.8,
});

function sprite(color: number, size: number) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  s.scale.setScalar(size);
  s.visible = false;
  return s;
}

/** Re-parent a top-level GLB node (whose transform includes meshopt de-quantisation) under a clean pivot. */
function pivot(node: THREE.Object3D, at: number[]) {
  const p = new THREE.Group();
  p.position.fromArray(at);
  p.updateMatrixWorld(true);
  p.attach(node);
  return p;
}

const byPrefix = (root: THREE.Object3D, name: string) => root.children.find((c) => c.name === name || c.name.startsWith(name + '_'));

async function wheelTemplate(id: string): Promise<{ node: THREE.Object3D; meta: CarMeta } | null> {
  const src = await loadModel(`vehicles/${id}.glb`);
  return src ? { node: src, meta: carMeta(id) } : null;
}

export class CarModel {
  root = new THREE.Group(); // position + heading
  tilt = new THREE.Group(); // ground pitch / roll
  chassis = new THREE.Group(); // sprung mass
  meta: CarMeta;
  wheels: { steer: THREE.Group; spin: THREE.Group; base: THREE.Vector3; r: number; front: boolean }[] = [];
  steerWheel: THREE.Group | null = null;
  steerAxis = new THREE.Vector3(0, -0.3, 0.95);
  paintMats: { m: THREE.MeshStandardMaterial; color: THREE.Color }[] = [];
  body: THREE.Object3D | null = null;
  lamps = { head: [] as THREE.Sprite[], brake: [] as THREE.Sprite[], reverse: [] as THREE.Sprite[], left: [] as THREE.Sprite[], right: [] as THREE.Sprite[] };
  brokenHead = [false, false];
  damaged = false;
  private decals: THREE.Mesh[] = [];
  private ownGeometry = new Set<THREE.BufferGeometry>();
  private ownMaterials = new Set<THREE.Material>();

  private constructor(public spec: Vehicle) {
    this.meta = carMeta(spec.id);
    this.root.add(this.tilt);
    this.tilt.add(this.chassis);
  }

  static async load(spec: Vehicle, custom: Custom = defaultCustom(), lod = 0): Promise<CarModel | null> {
    const template = await loadModel(lod ? `vehicles/lod/${spec.id}_lod${lod}.glb` : `vehicles/${spec.id}.glb`);
    if (!template) return null;
    const car = new CarModel(spec);
    const scene = template.clone(true);
    scene.updateMatrixWorld(true);
    // Materials are cloned per instance so paint and damage never leak into the cache.
    const mats = new Map<THREE.Material, THREE.Material>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = lod < 2;
      const src = m.material as THREE.Material;
      let c = mats.get(src);
      if (!c) {
        c = src.clone();
        mats.set(src, c);
        car.ownMaterials.add(c);
        const std = c as THREE.MeshStandardMaterial;
        if (std.isMeshStandardMaterial) {
          std.envMapIntensity = 0.95;
          if (std.transparent) std.depthWrite = false;
          if (spec.paint?.test(src.name)) car.paintMats.push({ m: std, color: std.color.clone() });
        }
      }
      m.material = c;
    });

    const body = byPrefix(scene, 'body');
    const steer = byPrefix(scene, 'steer');
    if (body) {
      car.body = body;
      car.chassis.add(body);
    }
    if (steer && car.meta.steer) {
      car.steerWheel = pivot(steer, car.meta.steer);
      car.steerAxis.fromArray(car.meta.axis ?? [0, -0.3, 0.95]).normalize();
      car.chassis.add(car.steerWheel);
    }
    await car.mountWheels(scene, custom, lod);
    car.applyPaint(custom.paint);
    if (lod < 2) car.addLamps();
    return car;
  }

  private async mountWheels(own: THREE.Object3D, custom: Custom, lod: number) {
    const set = lod ? 'stock' : custom.wheels;
    const donorId = set === 'stock' ? DONOR_WHEELS[this.spec.id] : set;
    const rim = donorId === 'rim' ? await loadModel('environments/rim.glb') : null;
    const donor = donorId && donorId !== 'rim' && donorId !== this.spec.id ? await wheelTemplate(donorId) : null;

    for (const wheel of this.meta.wheels) {
      const left = wheel.c[0] > 0;
      const front = wheel.n.startsWith('F');
      const steer = new THREE.Group();
      const spin = new THREE.Group();
      steer.position.fromArray(wheel.c);
      steer.add(spin);
      let tyre: THREE.Object3D | null = null;

      if (rim) {
        const r = rim.clone(true);
        const box = new THREE.Box3().setFromObject(r);
        const size = box.getSize(new THREE.Vector3());
        const c = box.getCenter(new THREE.Vector3());
        const holder = new THREE.Group();
        r.position.sub(c);
        holder.add(r);
        holder.rotation.z = left ? -Math.PI / 2 : Math.PI / 2;
        holder.scale.setScalar((wheel.r * 2) / Math.max(size.x, size.z));
        tyre = holder;
      } else if (donor) {
        const name = `wheel_${wheel.n}`;
        const node = byPrefix(donor.node, name);
        const dw = donor.meta.wheels.find((w) => w.n === wheel.n);
        if (node && dw) {
          const p = pivot(node.clone(true), dw.c);
          p.position.set(0, 0, 0);
          p.scale.setScalar(wheel.r / dw.r);
          tyre = p;
        }
      }
      if (!tyre) {
        const node = byPrefix(own, `wheel_${wheel.n}`);
        if (node) {
          const p = pivot(node, wheel.c);
          p.position.set(0, 0, 0);
          tyre = p;
        }
      }
      if (tyre) {
        tyre.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const mat = (m.material as THREE.MeshStandardMaterial).clone();
          this.ownMaterials.add(mat);
          m.material = mat;
          m.castShadow = true;
          if (custom.rim && !/tire|tyre|rubber|pneu/i.test(mat.name)) {
            const l = mat.color.r + mat.color.g + mat.color.b;
            if (mat.map || l > 0.12) mat.color.set(custom.rim);
          }
        });
        spin.add(tyre);
      }
      // Calipers and hubs steer but do not spin.
      const hub = byPrefix(own, `hub_${wheel.n}`);
      if (hub && set === 'stock') {
        const h = pivot(hub, wheel.c);
        h.position.set(0, 0, 0);
        steer.add(h);
      }
      this.tilt.add(steer);
      this.wheels.push({ steer, spin, base: steer.position.clone(), r: wheel.r, front });
    }
  }

  applyPaint(color: string | null) {
    for (const p of this.paintMats) {
      if (color) p.m.color.set(color);
      else p.m.color.copy(p.color);
      p.m.needsUpdate = true;
    }
  }

  /** Find the body surface from outside so lamp glows sit flush on each model. */
  private addLamps() {
    if (!this.body) return;
    const [w, h, l] = this.meta.dims;
    this.chassis.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const surface = (x: number, y: number, dir: 1 | -1) => {
      ray.set(new THREE.Vector3(x, y, -dir * (l / 2 + 1)), new THREE.Vector3(0, 0, dir));
      const hit = ray.intersectObject(this.body!, true)[0];
      return hit && Math.abs(hit.point.z) > l * 0.3 ? hit.point.z - dir * 0.04 : (-dir * l) / 2;
    };
    const add = (list: THREE.Sprite[], x: number, y: number, rear: boolean, color: number, size: number) => {
      const s = sprite(color, size);
      s.position.set(x, y, surface(x, y, rear ? 1 : -1));
      this.chassis.add(s);
      list.push(s);
    };
    for (const sx of [1, -1]) {
      add(this.lamps.head, sx * w * 0.32, h * 0.46, false, 0xfff1d0, 0.55);
      add(this.lamps.brake, sx * w * 0.31, h * 0.55, true, 0xff1500, 0.55);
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

  setSteering(angle: number) {
    for (const w of this.wheels) if (w.front) w.steer.rotation.y = angle;
    this.steerWheel?.quaternion.setFromAxisAngle(this.steerAxis, angle * -3.2);
  }

  spinWheels(dist: number) {
    for (const w of this.wheels) w.spin.rotation.x += dist / w.r;
  }

  /** Real vertex deformation around the impact point, plus a scratch decal projected onto the hit panel. */
  dent(worldPoint: THREE.Vector3, worldDir: THREE.Vector3, severity: number) {
    if (!this.body) return;
    this.root.updateMatrixWorld(true);
    const radius = 0.55 + severity * 0.45;
    const depth = 0.05 + severity * 0.2;
    const v = new THREE.Vector3();
    const meshes: THREE.Mesh[] = [];
    this.body.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
    let best: { mesh: THREE.Mesh; d: number; p: THREE.Vector3 } | null = null;

    for (const mesh of meshes) {
      const sphere = (mesh.geometry.boundingSphere ?? (mesh.geometry.computeBoundingSphere(), mesh.geometry.boundingSphere!)).clone().applyMatrix4(mesh.matrixWorld);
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
      const inv = mesh.matrixWorld.clone().invert();
      let touched = false;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        const d = v.distanceTo(worldPoint);
        if (!best || d < best.d) best = { mesh, d, p: v.clone() };
        if (d > radius) continue;
        const k = (1 - d / radius) ** 1.5;
        const n = Math.sin(v.x * 23.1) * Math.sin(v.y * 31.7) * Math.sin(v.z * 17.3); // position-based crumple keeps seams closed
        v.addScaledVector(worldDir, depth * k * (1 + n * 0.6)).applyMatrix4(inv);
        pos.setXYZ(i, v.x, v.y, v.z);
        touched = true;
      }
      if (touched) {
        pos.needsUpdate = true;
        mesh.geometry.computeBoundingSphere();
        mesh.geometry.computeBoundingBox();
      }
    }

    if (best && this.decals.length < 14) {
      const target = best.mesh;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), worldDir.clone().negate());
      try {
        const geo = new DecalGeometry(target, best.p, new THREE.Euler().setFromQuaternion(q), new THREE.Vector3(radius, radius * 0.6, 0.5));
        if (geo.attributes.position?.count) {
          const decal = new THREE.Mesh(geo, scratchMat);
          this.chassis.attach(decal);
          this.decals.push(decal);
        }
      } catch (e) {
        console.warn('decal skipped', e);
      }
    }
    // break the nearest headlight
    this.lamps.head.forEach((s, i) => {
      if (s.getWorldPosition(v).distanceTo(worldPoint) < 1.1 && severity > 0.25) this.brokenHead[i] = true;
    });
    this.damaged = true;
  }

  dispose() {
    this.root.removeFromParent();
    this.ownGeometry.forEach((g) => g.dispose());
    this.ownMaterials.forEach((m) => m.dispose());
    this.decals.forEach((d) => d.geometry.dispose());
    for (const list of Object.values(this.lamps)) list.forEach((s) => s.material.dispose());
  }
}
