import * as THREE from 'three';
import { loadModel, loadTexture } from './assets';

export const ROAD_HALF = 8;
const CONTROL: [number, number][] = [
  [-300, -360], [-60, -380], [200, -378], [370, -310], [455, -150], [420, 40], [430, 210], [320, 370], [140, 390], [-40, 290],
  [-230, 390], [-420, 340], [-490, 190], [-390, 20], [-490, -170], [-440, -320],
];
const LAKE = { x: 110, z: 0, r: 190 };
const SIZE = 1600;
const SEG = 256;

export interface Collider { x: number; z: number; hx: number; hz: number; a: number; r: number } // r>0 → circle

export const curve = new THREE.CatmullRomCurve3(CONTROL.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
export const TRACK_LENGTH = curve.getLength();
const N = 1200;
export const samples = curve.getSpacedPoints(N).slice(0, N);
export const tangents = samples.map((_, i) => samples[(i + 1) % N].clone().sub(samples[(i - 1 + N) % N]).normalize());
export const SAMPLE_LEN = TRACK_LENGTH / N;

export function nearestSample(x: number, z: number) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < N; i += 6) {
    const d = (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  for (let j = best - 6, e = best + 6; j <= e; j++) {
    const i = (j + N) % N;
    const d = (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return { i: best, d: Math.sqrt(bd) };
}

/** Point at sample i offset sideways; positive offset = right of travel direction. */
export function offsetPoint(i: number, off: number, out = new THREE.Vector3()) {
  const k = ((Math.floor(i) % N) + N) % N;
  const t = tangents[k];
  const f = i - Math.floor(i);
  out.lerpVectors(samples[k], samples[(k + 1) % N], f);
  out.x += -t.z * off;
  out.z += t.x * off;
  return out;
}

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(xi, zi), hash(xi + 1, zi), u),
    THREE.MathUtils.lerp(hash(xi, zi + 1), hash(xi + 1, zi + 1), u), v);
}
const smooth = THREE.MathUtils.smoothstep;

const heights = new Float32Array((SEG + 1) * (SEG + 1));
function buildHeights() {
  const step = SIZE / SEG;
  for (let j = 0; j <= SEG; j++) {
    for (let i = 0; i <= SEG; i++) {
      const x = -SIZE / 2 + i * step, z = -SIZE / 2 + j * step;
      const d = nearestSample(x, z).d;
      const city = 1 - smooth(z, -260, -180);
      const north = smooth(z, 150, 420);
      const hills = noise(x / 90, z / 90) * 14 + noise(x / 31, z / 31) * 3 + north * noise(x / 160, z / 160) * 30;
      let h = hills * smooth(d, 30, 130) * (1 - city);
      const ld = Math.hypot(x - LAKE.x, z - LAKE.z) + (noise(x / 40, z / 40) - 0.5) * 30;
      const lake = (1 - smooth(ld, LAKE.r - 45, LAKE.r + 15)) * smooth(d, 14, 45);
      h = THREE.MathUtils.lerp(h, -5, lake);
      heights[j * (SEG + 1) + i] = h;
    }
  }
}

export function heightAt(x: number, z: number) {
  const gx = THREE.MathUtils.clamp((x + SIZE / 2) / (SIZE / SEG), 0, SEG - 0.001);
  const gz = THREE.MathUtils.clamp((z + SIZE / 2) / (SIZE / SEG), 0, SEG - 0.001);
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const a = heights[j * (SEG + 1) + i], b = heights[j * (SEG + 1) + i + 1];
  const c = heights[(j + 1) * (SEG + 1) + i], d = heights[(j + 1) * (SEG + 1) + i + 1];
  return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
}

export class World {
  group = new THREE.Group();
  private colliderGrid = new Map<string, Collider[]>();
  private culled: { mesh: THREE.InstancedMesh; x: number; z: number; dist: number }[] = [];
  private footprints: { x: number; z: number; r: number }[] = [];
  private placements = new Map<string, THREE.Matrix4[]>();
  private cullDist = new Map<string, number>();
  private water: THREE.Mesh | null = null;
  instanceCount = 0;

  private addCollider(c: Collider) {
    const R = c.r || Math.hypot(c.hx, c.hz);
    for (let gx = Math.floor((c.x - R) / 20); gx <= Math.floor((c.x + R) / 20); gx++)
      for (let gz = Math.floor((c.z - R) / 20); gz <= Math.floor((c.z + R) / 20); gz++) {
        const k = gx + ',' + gz;
        if (!this.colliderGrid.has(k)) this.colliderGrid.set(k, []);
        this.colliderGrid.get(k)!.push(c);
      }
  }
  collidersNear(x: number, z: number) {
    return this.colliderGrid.get(Math.floor(x / 20) + ',' + Math.floor(z / 20)) ?? [];
  }

  async build(onStep: (label: string) => void) {
    buildHeights();
    await this.buildGround(onStep);
    const ids = ['bld1', 'bld2', 'bld3', 'bld4', 'bld5', 'bld6', 'tower', 'house1', 'house2', 'house3', 'oldgarage', 'warehouse', 'billboard', 'lamp', 'sign', 'tlight', 'guard', 'cone', 'closed', 'crowd', 'pine', 'oak', 'palm', 'rowboat', 'pier', 'lighthouse', 'bridge', 'mountain', 'stand', 'tyres', 'flag', 'rock', 'cliff', 'shrub', 'fern', 'jersey', 'hydrant', 'barrel'];
    const templates = new Map<string, THREE.Group>();
    const sizes = new Map<string, THREE.Vector3>();
    await Promise.all(ids.map(async (id) => {
      const g = await loadModel(`environments/${id}.glb`);
      if (g) {
        g.updateMatrixWorld(true);
        templates.set(id, g);
        sizes.set(id, new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()));
      }
      onStep(id);
    }));
    this.populate(sizes);
    this.instantiate(templates);
  }

  private async buildGround(onStep: (label: string) => void) {
    const [asphalt, normal, grass] = await Promise.all(['asphalt', 'asphalt_n', 'grass'].map(async (n) => {
      const t = await loadTexture(`textures/${n}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      onStep(n);
      return t;
    }));
    asphalt.colorSpace = grass.colorSpace = THREE.SRGBColorSpace;

    // terrain
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z);
      pos.setY(i, h - 0.03);
      const city = z < -245 ? 1 : 0;
      if (h < -0.6) c.set('#a8976f');
      else if (city) c.set('#8b8d90');
      else if (h > 30) c.set('#9a948a');
      else c.setRGB(0.85 + noise(x / 50, z / 50) * 0.3, 1, 0.8);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    grass.repeat.set(SIZE / 9, SIZE / 9);
    const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 1 }));
    terrain.receiveShadow = true;
    this.group.add(terrain);

    // road ribbon, markings and kerbs
    const ribbon = (a: number, b: number, y: number, mat: THREE.Material, filter?: (i: number) => boolean, colorFn?: (i: number) => THREE.Color) => {
      const P: number[] = [], U: number[] = [], C: number[] = [], Nn: number[] = [];
      const p = new THREE.Vector3();
      for (let i = 0; i < N; i++) {
        if (filter && !filter(i)) continue;
        const q = [[i, a], [i, b], [i + 1, a], [i + 1, a], [i, b], [i + 1, b]];
        for (const [s, off] of q) {
          offsetPoint(s, off, p);
          P.push(p.x, y, p.z);
          U.push(off / 6, (s * SAMPLE_LEN) / 6);
          Nn.push(0, 1, 0);
          if (colorFn) { const cc = colorFn(i); C.push(cc.r, cc.g, cc.b); }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
      if (colorFn) g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      this.group.add(m);
    };
    ribbon(-ROAD_HALF, ROAD_HALF, 0.02, new THREE.MeshStandardMaterial({ map: asphalt, normalMap: normal, roughness: 0.82, color: '#b9bbc0', side: THREE.DoubleSide }));
    const paint = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide });
    ribbon(-ROAD_HALF + 0.4, -ROAD_HALF + 0.65, 0.035, paint('#e8e8e8'));
    ribbon(ROAD_HALF - 0.65, ROAD_HALF - 0.4, 0.035, paint('#e8e8e8'));
    ribbon(-0.12, 0.12, 0.035, paint('#f2b81b'), (i) => i % 4 < 2);
    const red = new THREE.Color('#c8201c'), white = new THREE.Color('#eeeeee');
    const sharp = (i: number) => tangents[i].angleTo(tangents[(i + 8) % N]) > 0.16;
    const kerb = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    ribbon(-ROAD_HALF - 1.1, -ROAD_HALF, 0.045, kerb, sharp, (i) => (i % 2 ? red : white));
    ribbon(ROAD_HALF, ROAD_HALF + 1.1, 0.045, kerb, sharp, (i) => (i % 2 ? red : white));
    // chequered start line
    const cv = document.createElement('canvas');
    cv.width = 128; cv.height = 16;
    const g = cv.getContext('2d')!;
    for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(i * 4, j * 8, 4, 8); }
    const lineTex = new THREE.CanvasTexture(cv);
    lineTex.colorSpace = THREE.SRGBColorSpace;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: lineTex }));
    line.position.copy(samples[0]).setY(0.045);
    line.rotation.y = Math.atan2(tangents[0].x, tangents[0].z);
    this.group.add(line);

    const water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r + 40, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#1d5f78', metalness: 0.6, roughness: 0.12, transparent: true, opacity: 0.9, normalMap: normal.clone() }));
    const wm = water.material as THREE.MeshStandardMaterial;
    wm.normalMap!.repeat.set(30, 30);
    wm.normalScale.set(0.35, 0.35);
    water.position.set(LAKE.x, -1.3, LAKE.z);
    this.water = water;
    this.group.add(water);
  }

  private free(x: number, z: number, r: number, roadClear = 3) {
    if (nearestSample(x, z).d < ROAD_HALF + roadClear + r * 0.85) return false;
    return !this.footprints.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < (f.r + r) ** 2);
  }

  private put(id: string, x: number, z: number, ry = 0, s = 1, y?: number) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y ?? heightAt(x, z), z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
      new THREE.Vector3(s, s, s));
    if (!this.placements.has(id)) this.placements.set(id, []);
    this.placements.get(id)!.push(m);
    this.instanceCount++;
  }

  private populate(sizes: Map<string, THREE.Vector3>) {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const circle = (x: number, z: number, r: number) => this.addCollider({ x, z, r, hx: 0, hz: 0, a: 0 });
    const box = (x: number, z: number, hx: number, hz: number, a: number) => this.addCollider({ x, z, hx, hz, a, r: 0 });
    const p = new THREE.Vector3();
    const heading = (i: number) => Math.atan2(tangents[i % N].x, tangents[i % N].z);
    const idx = (m: number) => Math.round(m / SAMPLE_LEN);

    /** place a prop beside the road, facing it */
    const beside = (id: string, i: number, off: number, extraRy = 0, s = 1) => {
      offsetPoint(i, off, p);
      const ry = heading(i) + (off > 0 ? Math.PI / 2 : -Math.PI / 2) + extraRy;
      this.put(id, p.x, p.z, ry, s);
      return { x: p.x, z: p.z, ry };
    };

    /** place a building so that its footprint stays clear of the road and of other buildings */
    const building = (id: string, x: number, z: number, ry: number, s = 1) => {
      const size = sizes.get(id);
      if (!size) return false;
      const r = (Math.max(size.x, size.z) / 2) * s;
      if (!this.free(x, z, r)) return false;
      this.footprints.push({ x, z, r });
      this.put(id, x, z, ry, s);
      box(x, z, (size.x / 2) * s * 0.92, (size.z / 2) * s * 0.92, ry);
      return true;
    };

    // --- start / finish complex ---
    for (const m of [-30, -6, 18]) {
      const i = (idx(m) + N) % N;
      for (const side of [-1, 1]) {
        const off = side * (ROAD_HALF + 10);
        offsetPoint(i, off, p);
        const s = sizes.get('stand');
        const ry = heading(i) + (side > 0 ? Math.PI : 0); // long side along the track
        this.put('stand', p.x, p.z, ry);
        if (s) { box(p.x, p.z, s.x / 2, s.z / 2, ry); this.footprints.push({ x: p.x, z: p.z, r: 11 }); }
      }
    }
    for (let m = -70; m <= 70; m += 2.3) {
      const i = (idx(m) + N) % N;
      for (const side of [-1, 1]) {
        const q = beside('crowd', i, side * (ROAD_HALF + 2.2));
        box(q.x, q.z, 1.15, 0.2, q.ry);
      }
    }
    for (const side of [-1, 1]) {
      beside('tlight', 2, side * (ROAD_HALF + 1), Math.PI, 1);
      for (const m of [-4, 4]) { const q = beside('lamp', (idx(m) + N) % N, side * (ROAD_HALF + 1.4)); circle(q.x, q.z, 0.2); }
      for (const m of [-80, -40, 40, 80]) beside('flag', (idx(m) + N) % N, side * (ROAD_HALF + 3.4), Math.PI / 2);
      for (const m of [88, 95, 102]) { const q = beside('tyres', idx(m), side * (ROAD_HALF + 2.5), Math.PI / 2, 0.45); box(q.x, q.z, 2.4, 0.6, q.ry); }
    }
    // gantry: guard-rail beam between the start posts with real signal heads
    offsetPoint(0, 0, p);
    this.gantry = { x: p.x, z: p.z, ry: heading(0) };
    for (const off of [-4, 0, 4]) { offsetPoint(0, off, p); this.put('tlight', p.x, p.z, heading(0) + Math.PI, 1.1, 5.1); }
    offsetPoint(0, -4.6, p); this.put('guard', p.x, p.z, heading(0), 1.7, 5.6);
    offsetPoint(0, 4.6, p); this.put('guard', p.x, p.z, heading(0), 1.7, 5.6);

    // --- checkpoints ---
    for (let k = 1; k < 6; k++) {
      const i = (k * N) / 6;
      for (const side of [-1, 1]) {
        beside('flag', i, side * (ROAD_HALF + 1.2), Math.PI / 2);
        for (let c = 0; c < 3; c++) beside('cone', i + c * 2, side * (ROAD_HALF + 0.6));
      }
    }

    // --- downtown ---
    const towers = ['bld1', 'bld2', 'bld3', 'bld4', 'bld5', 'bld6', 'tower'];
    for (let i = 0; i < N; i += 5) {
      offsetPoint(i, 0, p);
      if (p.z > -270) continue;
      for (const side of [-1, 1]) {
        const id = pick(towers);
        const size = sizes.get(id);
        if (!size) continue;
        const face = heading(i) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
        for (const extra of [6, 28, 70]) {
          offsetPoint(i, side * (ROAD_HALF + extra + size.z / 2), p);
          if (building(id, p.x, p.z, face)) break;
        }
      }
    }
    for (let i = 0; i < N; i += 2) {
      offsetPoint(i, 0, p);
      if (p.z > -260) continue;
      if (i % 14 === 0) for (const side of [-1, 1]) { const q = beside('lamp', i, side * (ROAD_HALF + 1.3)); circle(q.x, q.z, 0.2); }
      if (i % 46 === 8) beside('hydrant', i, ROAD_HALF + 2);
      if (i % 62 === 20) { const q = beside('sign', i, -(ROAD_HALF + 1.6)); circle(q.x, q.z, 0.2); }
      if (i % 90 === 40) beside('billboard', i, ROAD_HALF + 4, Math.PI / 2);
    }

    // --- landmarks ---
    for (const [id, m, off] of [['warehouse', 420, -26], ['oldgarage', 455, -24], ['warehouse', 500, 30], ['oldgarage', 2800, 22], ['house3', 1100, -22], ['house2', 2300, 30]] as [string, number, number][]) {
      offsetPoint(idx(m) % N, off, p);
      building(id, p.x, p.z, heading(idx(m)) + (off > 0 ? -Math.PI / 2 : Math.PI / 2));
    }
    for (const m of [380, 388, 396, 404]) { const q = beside('barrel', idx(m), -(ROAD_HALF + 2.4)); circle(q.x, q.z, 0.4); }

    // countryside homes
    for (let i = 0; i < N; i += 13) {
      offsetPoint(i, 0, p);
      if (p.x > -200 || p.z < -240) continue;
      const side = rnd() < 0.5 ? -1 : 1;
      offsetPoint(i, side * (ROAD_HALF + 16 + rnd() * 30), p);
      building(pick(['house1', 'house1', 'house1', 'oldgarage']), p.x, p.z, heading(i) + (side > 0 ? -Math.PI / 2 : Math.PI / 2));
    }

    // --- lake shore ---
    const shore = (a: number, inset = 0) => {
      for (let r = 40; r < LAKE.r + 80; r += 2) {
        const x = LAKE.x + Math.cos(a) * r, z = LAKE.z + Math.sin(a) * r;
        if (heightAt(x, z) > -1.25) return { x: x - Math.cos(a) * inset, z: z - Math.sin(a) * inset };
      }
      return { x: LAKE.x + Math.cos(a) * LAKE.r, z: LAKE.z + Math.sin(a) * LAKE.r };
    };
    for (const a of [0.2, 0.5, 3.6]) {
      const s = shore(a, 3);
      this.put('pier', s.x, s.z, -a - Math.PI / 2, 1.4, -1.9);
      for (let b = 0; b < 3; b++) this.put('rowboat', s.x - Math.cos(a) * (6 + b * 4) + (rnd() - 0.5) * 10, s.z - Math.sin(a) * (6 + b * 4) + (rnd() - 0.5) * 10, rnd() * 6, 1, -1.55);
    }
    const lh = shore(-0.6, -6);
    this.put('lighthouse', lh.x, lh.z, 2);
    circle(lh.x, lh.z, 3.5);
    for (let k = -1; k <= 1; k++) this.put('bridge', LAKE.x + k * 24.2, LAKE.z + 30, Math.PI / 2, 1, -4.6);
    for (let i = 0; i < 90; i++) {
      const s = shore((i / 90) * Math.PI * 2 + rnd() * 0.1, -4 - rnd() * 10);
      if (this.free(s.x, s.z, 1)) { this.put('palm', s.x, s.z, rnd() * 6, 0.7 + rnd() * 0.5); circle(s.x, s.z, 0.35); }
    }

    // --- vegetation and rocks ---
    for (let n = 0; n < 2600; n++) {
      const x = (rnd() - 0.5) * 1250, z = -240 + rnd() * 800;
      const h = heightAt(x, z);
      if (h < -0.4 || !this.free(x, z, 1.6, 4)) continue;
      const north = z > 190;
      const id = north ? pick(['pine', 'pine', 'pine', 'pine', 'rock']) : x < -150 ? pick(['oak', 'oak', 'pine', 'rock']) : pick(['oak', 'pine', 'palm', 'rock']);
      if (id === 'oak' && rnd() < 0.55) continue;
      const s = 0.65 + rnd() * 0.75;
      this.put(id, x, z, rnd() * 6, id === 'rock' ? s * 1.4 : s);
      circle(x, z, id === 'rock' ? 1.2 * s : 0.45 * s);
    }
    for (let n = 0; n < 1600; n++) {
      const i = Math.floor(rnd() * N);
      offsetPoint(i, (rnd() < 0.5 ? -1 : 1) * (ROAD_HALF + 2 + rnd() * 12), p);
      if (p.z < -250 || heightAt(p.x, p.z) < -0.4) continue;
      this.put(rnd() < 0.5 ? 'fern' : 'shrub', p.x, p.z, rnd() * 6, 0.8 + rnd());
    }
    for (let n = 0; n < 70; n++) {
      const x = (rnd() - 0.5) * 1200, z = 200 + rnd() * 450;
      if (this.free(x, z, 9, 6)) { this.put('cliff', x, z, rnd() * 6, 1 + rnd() * 1.6, heightAt(x, z) - 1); circle(x, z, 5); this.footprints.push({ x, z, r: 6 }); }
    }

    // --- barriers: jersey blocks on the outside of bends, guard rail by the lake ---
    for (let i = 0; i < N; i++) {
      offsetPoint(i, 0, p);
      if (p.z < -265) continue;
      const a = tangents[i], b = tangents[(i + 8) % N];
      const turn = a.z * b.x - a.x * b.z; // >0 = left turn → outside is the right side
      if (Math.abs(turn) > 0.17) { const q = beside('jersey', i, Math.sign(turn) * (ROAD_HALF + 2)); box(q.x, q.z, 0.85, 0.22, q.ry); }
    }
    for (let m = 0; m < TRACK_LENGTH; m += 5.2) {
      const i = idx(m) % N;
      offsetPoint(i, ROAD_HALF + 1.8, p);
      if (Math.hypot(p.x - LAKE.x, p.z - LAKE.z) < LAKE.r + 130) { const q = beside('guard', i, ROAD_HALF + 1.8); box(q.x, q.z, 2.65, 0.2, q.ry); }
    }
    for (const m of [1500, 1506, 1512]) { const q = beside('closed', idx(m), ROAD_HALF + 4.5); circle(q.x, q.z, 0.7); }

    // horizon mountains
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.3;
      this.put('mountain', Math.cos(a) * 1080, Math.sin(a) * 1080, rnd() * 6, 1.6 + rnd() * 1.1, -14);
    }
    this.cullDist.set('pine', 480).set('oak', 480).set('palm', 520).set('fern', 140).set('shrub', 140).set('cone', 300).set('hydrant', 220).set('barrel', 250).set('crowd', 320).set('rock', 450).set('sign', 300);
  }

  gantry = { x: 0, z: 0, ry: 0 };

  private instantiate(templates: Map<string, THREE.Group>) {
    const CHUNK = 220;
    const tmp = new THREE.Matrix4();
    for (const [id, list] of this.placements) {
      const tpl = templates.get(id);
      if (!tpl) continue;
      const chunks = new Map<string, THREE.Matrix4[]>();
      for (const m of list) {
        const k = id === 'mountain' ? 'all' : Math.floor(m.elements[12] / CHUNK) + ',' + Math.floor(m.elements[14] / CHUNK);
        if (!chunks.has(k)) chunks.set(k, []);
        chunks.get(k)!.push(m);
      }
      tpl.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (['pine', 'oak', 'palm', 'fern', 'shrub', 'flag'].includes(id)) {
          mat.side = THREE.DoubleSide;
          if (mat.transparent) { mat.transparent = false; mat.depthWrite = true; mat.alphaTest = 0.4; }
          if (mat.map && id !== 'flag') { mat.emissive.set('#3a3a3a'); mat.emissiveMap = mat.map; } // lift backlit foliage
        }
        if (id === 'mountain') { mat.fog = false; mat.color.set('#9fb0c4'); }
        for (const mats of chunks.values()) {
          const inst = new THREE.InstancedMesh(mesh.geometry, mat, mats.length);
          mats.forEach((m, i) => inst.setMatrixAt(i, tmp.multiplyMatrices(m, mesh.matrixWorld)));
          inst.computeBoundingSphere();
          inst.castShadow = !['fern', 'shrub', 'mountain', 'cliff'].includes(id);
          inst.receiveShadow = id !== 'mountain';
          this.group.add(inst);
          const c = inst.boundingSphere!.center;
          const d = this.cullDist.get(id) ?? (id === 'mountain' || /bld|tower|light/.test(id) ? 0 : 750);
          if (d) this.culled.push({ mesh: inst, x: c.x, z: c.z, dist: d + inst.boundingSphere!.radius });
        }
      });
    }
  }

  update(cam: THREE.Vector3, dt: number) {
    for (const c of this.culled) c.mesh.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < c.dist;
    const n = (this.water?.material as THREE.MeshStandardMaterial | undefined)?.normalMap;
    if (n) { n.offset.x += dt * 0.008; n.offset.y += dt * 0.005; }
  }
}
