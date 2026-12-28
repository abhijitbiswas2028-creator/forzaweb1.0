import * as THREE from 'three';
import { loadModel, loadTexture, evictOldCars, failedAssets } from './assets';
import { Audio } from './audio';
import { CarModel } from './vehicle';
import { Custom, defaultCustom, Vehicle, vehicleById } from './registry';
import { curve, heightAt, nearestSample, offsetPoint, ROAD_HALF, SAMPLE_LEN, samples, tangents, World } from './world';

const N = samples.length;
const clamp = THREE.MathUtils.clamp;
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
export const CAMERAS = ['Chase', 'Far chase', 'Bonnet', 'Driver'] as const;

export interface Save {
  car: string;
  custom: Record<string, Custom>;
  bestLap: number | null;
  bestDrift: number;
  muted: boolean;
  traffic: boolean;
  quality: 'high' | 'low';
}
const SAVE_KEY = 'fhx-save-v1';
const loadSave = (): Save => {
  const base: Save = { car: 'svj', custom: {}, bestLap: null, bestDrift: 0, muted: false, traffic: true, quality: 'high' };
  try { return { ...base, ...JSON.parse(localStorage.getItem(SAVE_KEY) ?? '{}') }; } catch { return base; }
};

export interface Hud {
  speed: number; rpm: number; gear: string; damage: number; camera: string;
  drift: number; driftTotal: number; lights: boolean; indicator: number; paused: boolean;
  race: { state: 'free' | 'countdown' | 'racing' | 'finished'; count: number; time: number; checkpoint: number; position: number; best: number | null };
  message: string;
}

export interface Status {
  mode: 'garage' | 'drive';
  carLoading: boolean;
  worldReady: boolean;
  progress: number;
  loadingLabel: string;
  interior: boolean;
  failed: number;
  error: string | null;
}

interface Npc {
  kind: 'traffic' | 'rival';
  root: THREE.Object3D;
  lods: (CarModel | null)[];
  s: number; // distance along track in samples
  lane: number;
  speed: number;
  base: number;
  radius: number;
  progress: number;
}

export class Game {
  renderer: THREE.WebGLRenderer;
  camera = new THREE.PerspectiveCamera(60, 1, 0.1, 5000);
  drive = new THREE.Scene();
  garage = new THREE.Scene();
  world = new World();
  audio = new Audio();
  save = loadSave();
  car: CarModel | null = null;
  status: Status = { mode: 'garage', carLoading: true, worldReady: false, progress: 0, loadingLabel: 'Loading vehicle', interior: false, failed: 0, error: null };
  onStatus: (s: Status) => void = () => {};
  onHud: (h: Hud) => void = () => {};
  minimap: HTMLCanvasElement | null = null;
  bigMap = false;

  private keys = new Set<string>();
  touch = { up: false, down: false, left: false, right: false, hand: false };
  private sun = new THREE.DirectionalLight('#fff3df', 2.6);
  private spot = new THREE.SpotLight('#fff1d6', 0, 70, 0.55, 0.6, 1.4);
  private cabin = new THREE.PointLight('#ffeede', 0, 2.4, 1.2); // interior fill light
  private clock = new THREE.Clock();
  private raf = 0;
  private dead = false;
  private hudT = 0;
  private loadToken = 0;
  private npcs: Npc[] = [];

  // vehicle state
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private heading = 0;
  private yawRate = 0;
  private steer = 0;
  private bodyY = 0;
  private bodyVy = 0;
  private pitch = 0;
  private roll = 0;
  private rpm = 900;
  private gear = 1;
  private health = 100;
  private lightsOn = false;
  private indicator = 0;
  private lastHit = 0;
  private paused = false;

  private camMode = 0;
  private orbit = { yaw: 0.8, pitch: 0.22, dist: 7.2, spin: true };
  private look = 0;
  private camPos = new THREE.Vector3();

  private drift = 0;
  private driftTotal = 0;
  private driftHold = 0;
  private race: Hud['race'] = { state: 'free', count: 0, time: 0, checkpoint: 0, position: 1, best: null };
  private progress = 0;
  private lastSample = 0;
  private message = '';
  private messageT = 0;

  private smoke: { s: THREE.Sprite; life: number; v: THREE.Vector3 }[] = [];
  private sparks!: THREE.Points;
  private sparkVel: THREE.Vector3[] = [];
  private sparkLife = 0;
  private cleanup: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.race.best = this.save.bestLap;
    this.audio.muted = this.save.muted;
    this.applyQuality();

    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(t, f, o);
      this.cleanup.push(() => window.removeEventListener(t, f, o));
    };
    on('resize', () => this.resize());
    on('keydown', (e) => this.keyDown(e));
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => this.keys.clear());
    let drag: { x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; this.orbit.spin = false; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', () => (drag = null));
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || this.status.mode !== 'garage') return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      if (this.status.interior) this.look = clamp(this.look + dx * 0.004, -2.2, 2.2);
      else {
        this.orbit.yaw -= dx * 0.006;
        this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.004, -0.02, 1.2);
      }
    });
    canvas.addEventListener('wheel', (e) => { this.orbit.dist = clamp(this.orbit.dist * (1 + e.deltaY * 0.001), 3.2, 14); e.preventDefault(); }, { passive: false });
    this.resize();
  }

  async init() {
    try {
      const sky = await loadTexture('textures/sky.jpg');
      sky.mapping = THREE.EquirectangularReflectionMapping;
      sky.colorSpace = THREE.SRGBColorSpace;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const env = pmrem.fromEquirectangular(sky).texture;
      pmrem.dispose();
      this.drive.background = sky;
      this.drive.environment = env;
      this.drive.environmentIntensity = 0.85;
      this.drive.fog = new THREE.Fog('#b4c6da', 350, 1500);
      this.garage.environment = env;
      this.buildGarage();
      this.garage.add(this.cabin);
      this.buildDriveExtras();
      this.loop();
      await this.selectCar(this.save.car); // selected car first
      await this.buildWorld(); // then the world streams in
      await this.decorateGarage();
    } catch (e) {
      console.error(e);
      this.setStatus({ error: e instanceof Error ? e.message : String(e), carLoading: false });
    }
  }

  private async buildWorld() {
    let done = 0;
    const total = 3 + 38 + 16;
    const step = (label: string) => this.setStatus({ progress: ++done / total, loadingLabel: `World: ${label}` });
    this.setStatus({ loadingLabel: 'World: terrain' });
    await this.world.build(step);
    this.drive.add(this.world.group);
    await this.spawnNpcs(step);
    this.setStatus({ worldReady: true, progress: 1, loadingLabel: '', failed: failedAssets.length });
  }

  private buildGarage() {
    const g = this.garage;
    g.background = new THREE.Color('#0b0d12');
    g.fog = new THREE.Fog('#0b0d12', 16, 34);
    g.environmentIntensity = 0.9;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1b1e25', roughness: 0.35, metalness: 0.4 }));
    floor.receiveShadow = true;
    g.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.3, 3.38, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff2e88', toneMapped: false }));
    ring.position.y = 0.004;
    g.add(ring);
    const key = new THREE.DirectionalLight('#ffffff', 1.8);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
    const rim = new THREE.DirectionalLight('#7aa8ff', 1.2);
    rim.position.set(-6, 4, -6);
    g.add(key, rim);
  }

  private async decorateGarage() {
    for (const [id, x, z, ry, s] of [['tyres', -7, -6, 0.6, 0.5], ['barrel', 6.5, -5, 0, 1], ['barrel', 7.4, -4.2, 1, 1], ['cone', 5.2, -5.8, 0, 1], ['flag', -4.5, -8, 0.2, 0.8], ['flag', 4.5, -8, -0.2, 0.8]] as [string, number, number, number, number][]) {
      const m = await loadModel(`environments/${id}.glb`);
      if (!m) continue;
      const c = m.clone(true);
      c.position.set(x, 0, z);
      c.rotation.y = ry;
      c.scale.multiplyScalar(s);
      this.garage.add(c);
    }
  }

  private buildDriveExtras() {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.04;
    this.drive.add(new THREE.HemisphereLight('#dcebff', '#8a7a58', 1.1), this.sun, this.sun.target, this.spot, this.spot.target);
    const sm = new THREE.SpriteMaterial({ color: '#777777', transparent: true, opacity: 0.35, depthWrite: false });
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, '#fff'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    sm.map = new THREE.CanvasTexture(c);
    for (let i = 0; i < 40; i++) {
      const s = new THREE.Sprite(sm.clone());
      s.visible = false;
      this.drive.add(s);
      this.smoke.push({ s, life: 0, v: new THREE.Vector3() });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(60 * 3), 3));
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffb347', size: 0.09, toneMapped: false }));
    this.sparks.visible = false;
    this.sparks.frustumCulled = false;
    this.drive.add(this.sparks);
    this.sparkVel = Array.from({ length: 60 }, () => new THREE.Vector3());
  }

  private async spawnNpcs(step: (l: string) => void) {
    const make = async (id: string, kind: Npc['kind'], s: number, lane: number, base: number, paint: string | null = null) => {
      const spec = vehicleById(id);
      const lods = await Promise.all([1, 2].map(async (l) => {
        const m = await CarModel.load(spec, { ...defaultCustom(), paint }, l);
        step(`${spec.name} LOD${l}`);
        return m;
      }));
      if (!lods[0] && !lods[1]) return;
      const lod = new THREE.LOD();
      lods.forEach((m, i) => m && lod.addLevel(m.root, i === 0 ? 0 : 45));
      lod.addLevel(new THREE.Group(), 420);
      this.drive.add(lod);
      const npc: Npc = { kind, root: lod, lods, s, lane, speed: base, base, radius: 1.15, progress: 0 };
      this.npcs.push(npc);
      this.placeNpc(npc);
    };
    const rivals = ['svj', 'c7', 'r34', 'c4s'];
    await Promise.all(rivals.slice(0, 4).map((id, k) => make(id, 'rival', (N - 10 - k * 7) % N, k % 2 ? 3.4 : -3.4, 0)));
    const traffic: [string, string | null][] = [['m3', '#1d4ed8'], ['urus', null], ['c110', null], ['gt500', null]];
    await Promise.all(traffic.map(([id, paint], k) => make(id, 'traffic', 200 + k * 260, 4, 14 + k * 1.5, paint)));
    // second instances share the cached geometry
    await Promise.all(traffic.map(([id], k) => make(id, 'traffic', 330 + k * 260, -4, 15 + k, ['#b91c1c', '#e5e7eb', '#166534', '#111827'][k])));
  }

  /* ---------------- public controls ---------------- */

  private setStatus(p: Partial<Status>) {
    this.status = { ...this.status, ...p };
    if (!this.dead) this.onStatus(this.status);
  }
  persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch { /* private mode */ }
  }
  custom(id = this.save.car): Custom {
    return this.save.custom[id] ?? defaultCustom();
  }

  async selectCar(id: string) {
    const token = ++this.loadToken;
    const spec = vehicleById(id);
    this.setStatus({ carLoading: true });
    const car = await CarModel.load(spec, this.custom(spec.id));
    if (token !== this.loadToken || this.dead) { car?.dispose(); return; }
    if (!car) {
      this.setStatus({ carLoading: false, failed: failedAssets.length });
      this.flash(`Could not load ${spec.name}`);
      return;
    }
    this.car?.dispose();
    this.car = car;
    this.health = 100;
    this.save.car = spec.id;
    this.persist();
    (this.status.mode === 'garage' ? this.garage : this.drive).add(car.root);
    car.root.position.set(0, 0, 0);
    if (!spec.eye && this.status.interior) this.setInterior(false);
    this.setStatus({ carLoading: false, failed: failedAssets.length });
    void evictOldCars(`vehicles/${spec.id}.glb`);
  }

  async setCustom(patch: Partial<Custom>) {
    const id = this.save.car;
    this.save.custom[id] = { ...this.custom(id), ...patch };
    this.persist();
    if ('paint' in patch && Object.keys(patch).length === 1) this.car?.applyPaint(patch.paint ?? null);
    else await this.selectCar(id);
  }

  setInterior(on: boolean) {
    this.look = 0;
    this.setStatus({ interior: on && !!this.car?.spec.eye });
  }

  setSetting(patch: Partial<Pick<Save, 'muted' | 'traffic' | 'quality'>>) {
    Object.assign(this.save, patch);
    this.audio.setMuted(this.save.muted);
    this.applyQuality();
    this.resize();
    this.persist();
  }

  private applyQuality() {
    const high = this.save.quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 1.75 : 1));
    this.sun.castShadow = high;
  }

  startDrive(race: boolean) {
    if (!this.car || !this.status.worldReady) return;
    this.audio.start();
    this.drive.add(this.car.root);
    this.setStatus({ mode: 'drive', interior: false });
    this.paused = false;
    this.keys.clear();
    if (race) this.startRace();
    else {
      this.race = { ...this.race, state: 'free' };
      this.resetTo(N - 8, 3.5);
      this.npcs.filter((n) => n.kind === 'rival').forEach((n) => { n.base = 30; n.s = (n.s + 220) % N; });
      this.flash('Free roam — press Enter to start a race');
    }
  }

  toGarage() {
    if (!this.car) return;
    this.setStatus({ mode: 'garage', interior: false });
    this.paused = false;
    this.car.root.position.set(0, 0, 0);
    this.car.root.rotation.set(0, 0, 0);
    this.car.tilt.rotation.set(0, 0, 0);
    this.car.tilt.position.set(0, 0, 0);
    this.car.chassis.position.set(0, 0, 0);
    this.car.chassis.rotation.set(0, 0, 0);
    this.car.setSteering(0);
    this.car.setLights({ head: false, brake: false, reverse: false, left: false, right: false });
    for (const w of this.car.wheels) w.steer.position.copy(w.base);
    this.garage.add(this.car.root);
    this.orbit.spin = true;
    this.audio.update(900, 0, 0, false);
  }

  repair() {
    this.health = 100;
    if (this.car?.damaged) void this.selectCar(this.save.car); // reload a pristine copy from cache
    this.flash('Vehicle repaired');
  }

  togglePause() {
    this.paused = !this.paused;
    this.keys.clear();
    this.emitHud();
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % CAMERAS.length;
    this.flash(this.camMode === 3 && !this.car?.spec.eye ? 'Bumper camera (this model has no interior)' : `${CAMERAS[this.camMode]} camera`);
  }

  private startRace() {
    this.resetTo(N - 6, 0);
    let k = 0;
    for (const n of this.npcs) {
      if (n.kind !== 'rival') continue;
      n.s = N - 1 - Math.floor(k / 2) * 5;
      n.lane = k % 2 ? 4.2 : -4.2;
      n.speed = 0;
      n.base = 42 + k * 2.2;
      n.progress = n.s - N;
      this.placeNpc(n);
      k++;
    }
    this.progress = -6;
    this.lastSample = N - 6;
    this.race = { ...this.race, state: 'countdown', count: 2.99, time: 0, checkpoint: 0, position: 5 };
    this.health = 100;
  }

  private resetTo(sample: number, lane: number) {
    const i = ((Math.round(sample) % N) + N) % N;
    offsetPoint(i, lane, this.pos);
    this.heading = Math.atan2(tangents[i].x, tangents[i].z);
    this.vel.set(0, 0, 0);
    this.yawRate = this.steer = this.pitch = this.roll = this.bodyVy = 0;
    this.bodyY = 0;
    this.lastSample = i;
    this.camPos.set(0, 0, 0);
  }

  private keyDown(e: KeyboardEvent) {
    if (this.status.mode !== 'drive') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    this.audio.start();
    if (e.repeat) return;
    if (e.code === 'KeyC') this.cycleCamera();
    if (e.code === 'KeyL') this.lightsOn = !this.lightsOn;
    if (e.code === 'KeyZ') this.indicator = this.indicator === -1 ? 0 : -1;
    if (e.code === 'KeyX') this.indicator = this.indicator === 1 ? 0 : 1;
    if (e.code === 'KeyR') this.repair();
    if (e.code === 'KeyT') { const n = nearestSample(this.pos.x, this.pos.z); this.resetTo(n.i, 3.5); }
    if (e.code === 'Enter') this.startRace();
    if (e.code === 'KeyM') this.bigMap = !this.bigMap;
    if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
  }

  private flash(m: string) {
    this.message = m;
    this.messageT = 2.6;
  }

  /* ---------------- simulation ---------------- */

  private update(dt: number) {
    const car = this.car!;
    const spec: Vehicle = car.spec;
    const K = (...c: string[]) => c.some((x) => this.keys.has(x));
    const locked = this.race.state === 'countdown';
    const throttle = !locked && (K('KeyW', 'ArrowUp') || this.touch.up) ? 1 : 0;
    const brake = K('KeyS', 'ArrowDown') || this.touch.down ? 1 : 0;
    const steerIn = (K('KeyA', 'ArrowLeft') || this.touch.left ? 1 : 0) - (K('KeyD', 'ArrowRight') || this.touch.right ? 1 : 0);
    const hand = K('Space') || this.touch.hand;

    const fwd = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
    const left = new THREE.Vector3(fwd.z, 0, -fwd.x);
    let vf = this.vel.dot(fwd);
    const near = nearestSample(this.pos.x, this.pos.z);
    const off = near.d > ROAD_HALF + 1.5;
    const traction = off ? 0.45 + spec.offroad * 0.5 : 1;
    const vmax = (spec.top / 3.6) * (off ? 0.3 + spec.offroad * 0.45 : 1) * (0.55 + 0.45 * (this.health / 100));

    let acc = 0;
    if (throttle) acc = vf < -0.5 ? 14 : spec.accel * traction * clamp(1 - (vf / vmax) ** 2, -1.5, 1);
    if (brake) acc = vf > 0.8 ? -18 * traction : vf > -12 && !locked ? -4.5 : 0;
    if (!throttle && !brake) acc = -Math.sign(vf) * Math.min(Math.abs(vf) / dt, 1.1 + vf * vf * 0.0012);
    if (off && Math.abs(vf) > vmax) acc -= Math.sign(vf) * 9;
    if (hand && Math.abs(vf) > 1) acc -= Math.sign(vf) * 3;
    vf += acc * dt;
    const latBefore = this.vel.dot(left);
    this.vel.copy(fwd).multiplyScalar(vf).addScaledVector(left, latBefore);

    const maxSteer = 0.58 / (1 + Math.abs(vf) / 24);
    this.steer = damp(this.steer, steerIn * maxSteer, steerIn ? 7 : 11, dt);
    const [w, , l] = car.meta.dims;
    const wheelbase = l * 0.6;
    let yawT = (vf / wheelbase) * Math.tan(this.steer);
    const yawMax = (spec.grip * 9.81 * traction * (hand ? 1.9 : 1.08)) / Math.max(Math.abs(vf), 7);
    yawT = clamp(yawT, -yawMax, yawMax) * (hand ? 1.35 : 1);
    this.yawRate = damp(this.yawRate, yawT, hand ? 3.5 : 9, dt);
    this.heading += this.yawRate * dt;

    fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    left.set(fwd.z, 0, -fwd.x);
    const nf = this.vel.dot(fwd);
    let nl = this.vel.dot(left);
    const slip = Math.abs(nl);
    const grip = hand ? 1.3 : off ? 3 + spec.offroad * 3 : slip > 6 ? 2.6 : spec.grip * 5.5;
    nl *= Math.exp(-grip * dt);
    this.vel.copy(fwd).multiplyScalar(nf).addScaledVector(left, nl);
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = clamp(this.pos.x, -760, 760);
    this.pos.z = clamp(this.pos.z, -760, 760);

    this.collide(car, fwd, w, l);

    if (heightAt(this.pos.x, this.pos.z) < -1.9) {
      this.flash('Splash! Returned to the road');
      this.resetTo(near.i, 3.5);
    }

    // suspension: each wheel samples the ground
    const gh = car.wheels.map((wh) => {
      const x = this.pos.x + wh.base.x * Math.cos(this.heading) + wh.base.z * Math.sin(this.heading);
      const z = this.pos.z - wh.base.x * Math.sin(this.heading) + wh.base.z * Math.cos(this.heading);
      return Math.max(0.02, heightAt(x, z) + (off ? Math.sin(x * 2.3) * Math.sin(z * 2.7) * 0.02 : 0));
    });
    const avg = gh.reduce((a, b) => a + b, 0) / gh.length;
    const front = (gh[0] + gh[1]) / 2, rear = (gh[2] + gh[3]) / 2;
    const wb = car.wheels[0].base.z - car.wheels[2].base.z || 2.6;
    const tr = car.wheels[0].base.x - car.wheels[1].base.x || 1.6;
    const gPitch = Math.atan2(rear - front, wb);
    const gRoll = Math.atan2((gh[0] + gh[2]) / 2 - (gh[1] + gh[3]) / 2, tr);
    this.bodyVy += ((avg - this.bodyY) * 120 - this.bodyVy * 16) * dt;
    this.bodyY += this.bodyVy * dt;
    this.pitch = damp(this.pitch, clamp(-acc * 0.0022, -0.035, 0.045), 6, dt);
    this.roll = damp(this.roll, clamp(this.yawRate * vf * 0.0022, -0.05, 0.05), 6, dt);

    car.root.position.set(this.pos.x, 0, this.pos.z);
    car.root.rotation.y = this.heading;
    car.tilt.position.y = avg;
    car.tilt.rotation.set(damp(car.tilt.rotation.x, gPitch, 14, dt), 0, damp(car.tilt.rotation.z, gRoll, 14, dt));
    car.chassis.position.y = clamp(this.bodyY - avg, -0.07, 0.07);
    car.chassis.rotation.set(this.pitch, 0, this.roll);
    car.wheels.forEach((wh, i) => {
      const planeY = avg + (wh.base.z / wb) * (front - rear) + (wh.base.x / tr) * ((gh[0] + gh[2] - gh[1] - gh[3]) / 2);
      wh.steer.position.y = wh.base.y + clamp(gh[i] - planeY, -0.09, 0.09);
    });
    car.setSteering(this.steer);
    car.spinWheels((hand ? nf * 0.2 : nf) * dt);

    // gearbox
    const sp = Math.abs(nf);
    const frac = sp / (spec.top / 3.6);
    const ratios = [0, 0.16, 0.28, 0.42, 0.58, 0.76, 1.02];
    let g = 1;
    while (g < 6 && frac > ratios[g] * 0.96) g++;
    this.gear = nf < -0.5 ? -1 : g;
    const lo = ratios[g - 1], hi = ratios[g];
    const target = locked ? (K('KeyW', 'ArrowUp') || this.touch.up ? 6200 : 900) : 1200 + clamp((frac - lo * 0.6) / (hi - lo * 0.6), 0, 1) * 6400;
    this.rpm = damp(this.rpm, sp < 1 && !throttle && !locked ? 900 : target, 10, dt);
    const skid = slip > 3 || (hand && sp > 8) || (brake && nf > 18) ? 0.05 + slip * 0.02 : 0;
    this.audio.update(this.rpm, throttle, skid, !this.paused);

    car.setLights({
      head: this.lightsOn, brake: brake > 0 && nf > 0.5, reverse: nf < -0.5,
      left: this.indicator === -1 && performance.now() % 700 < 350,
      right: this.indicator === 1 && performance.now() % 700 < 350,
    });
    this.spot.intensity = this.lightsOn && !car.brokenHead.every(Boolean) ? 120 : 0;
    this.spot.position.set(this.pos.x + fwd.x * l * 0.5, avg + 0.75, this.pos.z + fwd.z * l * 0.5);
    this.spot.target.position.set(this.pos.x + fwd.x * 22, avg, this.pos.z + fwd.z * 22);

    // drift score
    if (slip > 3.5 && sp > 11 && !off) {
      this.drift += slip * sp * dt * 0.8;
      this.driftHold = 1;
    } else if (this.drift > 0 && (this.driftHold -= dt) <= 0) {
      this.driftTotal += Math.round(this.drift);
      if (this.drift > this.save.bestDrift) { this.save.bestDrift = Math.round(this.drift); this.persist(); }
      this.flash(`Drift banked +${Math.round(this.drift)}`);
      this.drift = 0;
    }

    // smoke from damage and tyres
    if (this.health < 45 && Math.random() < dt * (60 - this.health) * 0.5) this.puff(car.root.localToWorld(new THREE.Vector3(0, 0.9, l * 0.3)), '#333333', 0.5);
    if (skid && !off && Math.random() < dt * 30) this.puff(car.root.localToWorld(new THREE.Vector3((Math.random() < 0.5 ? 1 : -1) * w * 0.4, 0.2, -l * 0.3)), '#d8d8d8', 0.6);
    if (off && sp > 8 && Math.random() < dt * 20) this.puff(car.root.localToWorld(new THREE.Vector3(0, 0.2, -l * 0.45)), '#9b7f58', 0.7);

    this.updateNpcs(dt);
    this.updateRace(dt, near.i);
  }

  private collide(car: CarModel, fwd: THREE.Vector3, w: number, l: number) {
    const radius = w * 0.45;
    const hit = (nx: number, nz: number, depth: number, contact: THREE.Vector3, otherSpeed = 0) => {
      this.pos.x += nx * depth;
      this.pos.z += nz * depth;
      const vn = this.vel.x * nx + this.vel.z * nz - otherSpeed;
      if (vn >= 0) return;
      this.vel.x -= nx * vn * 1.25;
      this.vel.z -= nz * vn * 1.25;
      this.vel.multiplyScalar(0.94);
      const impact = -vn;
      this.yawRate += (fwd.x * nz - fwd.z * nx) * Math.min(impact, 20) * 0.012;
      const now = performance.now();
      if (impact > 4 && now - this.lastHit > 250) {
        this.lastHit = now;
        const severity = clamp((impact - 4) / 30, 0.05, 1);
        this.health = Math.max(0, this.health - severity * 35);
        car.dent(contact, new THREE.Vector3(nx, 0, nz), severity);
        this.audio.thud(0.3 + severity);
        this.spark(contact);
      }
    };
    for (const k of [-1, 0, 1]) {
      const cx = () => this.pos.x + fwd.x * k * (l / 2 - radius);
      const cz = () => this.pos.z + fwd.z * k * (l / 2 - radius);
      const contactAt = (nx: number, nz: number) => new THREE.Vector3(cx() - nx * radius, this.bodyY + 0.6, cz() - nz * radius);
      for (const c of this.world.collidersNear(cx(), cz())) {
        const dx = cx() - c.x, dz = cz() - c.z;
        if (c.r) {
          const d = Math.hypot(dx, dz), min = c.r + radius;
          if (d < min && d > 1e-3) hit(dx / d, dz / d, min - d, contactAt(dx / d, dz / d));
          continue;
        }
        const cs = Math.cos(c.a), sn = Math.sin(c.a);
        const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const px = clamp(lx, -c.hx, c.hx), pz = clamp(lz, -c.hz, c.hz);
        let ex = lx - px, ez = lz - pz, d = Math.hypot(ex, ez), depth = radius - d;
        if (d > radius) continue;
        if (d < 1e-4) {
          // centre inside the box: exit through the closest face
          const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
          if (ox < oz) { ex = Math.sign(lx) || 1; ez = 0; depth = ox + radius; }
          else { ex = 0; ez = Math.sign(lz) || 1; depth = oz + radius; }
          d = 1;
        }
        const nx = (ex * cs + ez * sn) / d, nz = (-ex * sn + ez * cs) / d;
        hit(nx, nz, depth, contactAt(nx, nz));
      }
      for (const n of this.npcs) {
        if (!n.root.visible) continue;
        const dx = cx() - n.root.position.x, dz = cz() - n.root.position.z;
        const d = Math.hypot(dx, dz), min = radius + n.radius;
        if (d < min && d > 1e-3) {
          const t = tangents[Math.floor(n.s) % N];
          hit(dx / d, dz / d, min - d, contactAt(dx / d, dz / d), ((t.x * dx + t.z * dz) / d) * n.speed * (n.kind === 'traffic' && n.lane < 0 ? -1 : 1));
          n.speed *= 0.93;
        }
      }
    }
  }

  private placeNpc(n: Npc) {
    offsetPoint(n.s, n.lane, n.root.position);
    n.root.position.y = 0.02;
    const t = tangents[((Math.floor(n.s) % N) + N) % N];
    const dir = n.kind === 'traffic' && n.lane < 0 ? -1 : 1;
    n.root.rotation.y = Math.atan2(t.x * dir, t.z * dir);
  }

  private updateNpcs(dt: number) {
    for (const n of this.npcs) {
      const dir = n.kind === 'traffic' && n.lane < 0 ? -1 : 1; // oncoming lane runs backwards
      n.root.visible = n.kind === 'rival' || this.save.traffic;
      if (!n.root.visible) continue;
      let target = n.base;
      if (n.kind === 'rival') {
        const i = Math.floor(n.s) % N;
        const bend = tangents[i].angleTo(tangents[(i + 18) % N]);
        target = this.race.state === 'countdown' ? 0 : Math.min(n.base, 15 / Math.max(bend, 0.2) + 8);
        if (this.race.state === 'racing') target *= clamp(1 + (this.progress - n.progress) * 0.0006, 0.88, 1.1);
      }
      // queue behind whatever is ahead in the same lane, including the player
      const ahead = (x: number, z: number) => {
        const t = tangents[Math.floor(n.s) % N];
        const dx = x - n.root.position.x, dz = z - n.root.position.z;
        const f = (dx * t.x + dz * t.z) * dir;
        return f > 1 && f < 14 && Math.abs(dx * t.z - dz * t.x) < 2.4;
      };
      if (ahead(this.pos.x, this.pos.z)) target = Math.min(target, Math.max(0, this.vel.length() * (n.kind === 'rival' ? 1 : 0.6)));
      for (const o of this.npcs) if (o !== n && o.root.visible && ahead(o.root.position.x, o.root.position.z)) target = Math.min(target, o.speed * 0.95 + 1);
      n.speed = damp(n.speed, target, target < n.speed ? 3 : 0.55, dt);
      const ds = (n.speed * dt) / SAMPLE_LEN;
      n.s = (n.s + ds * dir + N) % N;
      n.progress += ds;
      const before = n.root.rotation.y;
      this.placeNpc(n);
      const turn = Math.atan2(Math.sin(n.root.rotation.y - before), Math.cos(n.root.rotation.y - before));
      for (const m of n.lods) {
        m?.spinWheels(n.speed * dt);
        m?.setSteering(clamp((turn / Math.max(dt, 1e-3)) * 0.1, -0.3, 0.3));
      }
    }
  }

  private updateRace(dt: number, sample: number) {
    const r = this.race;
    let d = sample - this.lastSample;
    if (d > N / 2) d -= N;
    if (d < -N / 2) d += N;
    this.lastSample = sample;
    if (r.state === 'countdown') {
      r.count -= dt;
      if (r.count <= 0) { r.state = 'racing'; this.flash('GO!'); }
      return;
    }
    if (r.state !== 'racing') return;
    r.time += dt;
    this.progress += d;
    const gate = ((r.checkpoint + 1) * N) / 6;
    if (this.progress >= gate && nearestSample(this.pos.x, this.pos.z).d < 25) {
      r.checkpoint++;
      if (r.checkpoint >= 6) {
        r.state = 'finished';
        const best = this.save.bestLap;
        if (!best || r.time < best) { this.save.bestLap = r.best = r.time; this.persist(); }
        this.flash(`Finished P${r.position} — press Enter to race again`);
      } else this.flash(`Checkpoint ${r.checkpoint}/5`);
    }
    r.position = 1 + this.npcs.filter((n) => n.kind === 'rival' && n.progress > this.progress).length;
  }

  private puff(at: THREE.Vector3, color: string, size: number) {
    const p = this.smoke.find((x) => x.life <= 0);
    if (!p) return;
    p.life = 1;
    p.s.position.copy(at);
    p.s.scale.setScalar(size);
    p.s.material.color.set(color);
    p.s.visible = true;
    p.v.set((Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6);
  }

  private spark(at: THREE.Vector3) {
    const a = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    this.sparkVel.forEach((v, i) => {
      a.setXYZ(i, at.x, at.y, at.z);
      v.set((Math.random() - 0.5) * 8, Math.random() * 5, (Math.random() - 0.5) * 8);
    });
    this.sparkLife = 0.6;
    this.sparks.visible = true;
  }

  private updateParticles(dt: number) {
    for (const p of this.smoke) {
      if (p.life <= 0) continue;
      p.life -= dt * 0.9;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.multiplyScalar(1 + dt * 1.4);
      p.s.material.opacity = Math.max(0, p.life) * 0.4;
      if (p.life <= 0) p.s.visible = false;
    }
    if (this.sparkLife > 0) {
      this.sparkLife -= dt;
      const a = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
      this.sparkVel.forEach((v, i) => {
        v.y -= 14 * dt;
        a.setXYZ(i, a.getX(i) + v.x * dt, Math.max(0.03, a.getY(i) + v.y * dt), a.getZ(i) + v.z * dt);
      });
      a.needsUpdate = true;
      if (this.sparkLife <= 0) this.sparks.visible = false;
    }
  }

  /* ---------------- cameras & render ---------------- */

  private interiorCamera(car: CarModel, yaw: number) {
    const eye = car.spec.eye!;
    car.root.updateMatrixWorld(true);
    this.camera.position.set(eye[0], eye[1], eye[2]);
    car.chassis.localToWorld(this.camera.position);
    const target = new THREE.Vector3(eye[0] + Math.sin(yaw), eye[1] - 0.17, eye[2] + Math.cos(yaw));
    car.chassis.localToWorld(target);
    this.camera.lookAt(target);
  }

  private updateCamera(dt: number) {
    const car = this.car;
    let fov = 55, near = 0.1;
    if (!car) return;
    const [, h, l] = car.meta.dims;
    if (this.status.mode === 'garage') {
      if (this.status.interior && car.spec.eye) {
        fov = 75; near = 0.03;
        this.interiorCamera(car, this.look);
      } else {
        if (this.orbit.spin) this.orbit.yaw += dt * 0.18;
        const fit = Math.max(1, 1.35 / this.camera.aspect);
        const d = this.orbit.dist * fit, p = this.orbit.pitch;
        this.camera.position.set(Math.sin(this.orbit.yaw) * Math.cos(p) * d, 0.6 + Math.sin(p) * d, Math.cos(this.orbit.yaw) * Math.cos(p) * d);
        this.camera.lookAt(0, 0.35, 0);
        fov = 42;
      }
    } else {
      const fwd = new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading));
      const back = this.keys.has('KeyB') ? Math.PI : 0;
      const sp = this.vel.length();
      const side = (this.keys.has('KeyQ') ? 1 : 0) - (this.keys.has('KeyE') ? 1 : 0);
      this.look = damp(this.look, side * 1.3, 10, dt);
      if (this.camMode === 3 && car.spec.eye) {
        fov = 76; near = 0.03;
        this.interiorCamera(car, this.look + back);
      } else if (this.camMode >= 2) {
        fov = 68 + sp * 0.12;
        car.root.updateMatrixWorld(true);
        const bonnet = this.camMode === 2;
        this.camera.position.set(0, bonnet ? h * 0.92 : h * 0.45, bonnet ? l * 0.08 : l * 0.51);
        car.tilt.localToWorld(this.camera.position);
        const a = this.heading + this.look + back;
        this.camera.lookAt(this.camera.position.x + Math.sin(a) * 10, this.camera.position.y - (bonnet ? 0.9 : 0.2), this.camera.position.z + Math.cos(a) * 10);
      } else {
        const dist = (this.camMode ? 10.5 : 6.4) + l * 0.12;
        const a = this.heading + this.look + back;
        const want = new THREE.Vector3(this.pos.x - Math.sin(a) * dist, this.bodyY + (this.camMode ? 3.8 : 2.2), this.pos.z - Math.cos(a) * dist);
        want.y = Math.max(want.y, heightAt(want.x, want.z) + 0.8);
        if (this.camPos.lengthSq() === 0 || back || this.camPos.distanceTo(want) > 30) this.camPos.copy(want);
        this.camPos.lerp(want, 1 - Math.exp(-dt * 9));
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.pos.x + fwd.x * (back ? 0 : 2), this.bodyY + 0.9, this.pos.z + fwd.z * (back ? 0 : 2));
        fov = 58 + Math.min(sp * 0.22, 20);
      }
    }
    if (Math.abs(this.camera.fov - fov) > 0.01 || this.camera.near !== near) {
      this.camera.fov = fov;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  private drawMap() {
    const cv = this.minimap;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    const S = cv.width;
    const scale = S / (this.bigMap ? 1100 : 380);
    g.clearRect(0, 0, S, S);
    g.save();
    g.fillStyle = 'rgba(8,10,16,.75)';
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    if (this.bigMap) g.scale(-scale, -scale); // +z up
    else {
      g.rotate(this.heading - Math.PI); // driver-up
      g.scale(scale, scale);
      g.translate(-this.pos.x, -this.pos.z);
    }
    g.fillStyle = '#1d5f78';
    g.beginPath(); g.arc(110, 0, 180, 0, 7); g.fill();
    g.strokeStyle = '#8d93a3';
    g.lineWidth = 16;
    g.beginPath();
    samples.forEach((p, i) => (i % 4 ? 0 : i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
    g.closePath(); g.stroke();
    const dot = (x: number, z: number, c: string, r: number) => { g.fillStyle = c; g.beginPath(); g.arc(x, z, r / scale, 0, 7); g.fill(); };
    dot(samples[0].x, samples[0].z, '#ffffff', 4);
    if (this.race.state === 'racing' || this.race.state === 'countdown') {
      const c = curve.getPointAt(((this.race.checkpoint + 1) % 6) / 6);
      dot(c.x, c.z, '#22d3ee', 6);
    }
    for (const n of this.npcs) if (n.root.visible) dot(n.root.position.x, n.root.position.z, n.kind === 'rival' ? '#ff2e88' : '#facc15', 3.5);
    dot(this.pos.x, this.pos.z, '#4ade80', 5.5);
    g.restore();
  }

  private emitHud() {
    this.onHud({
      speed: Math.round(this.vel.length() * 3.6), rpm: Math.round(this.rpm),
      gear: this.gear < 0 ? 'R' : this.vel.length() < 0.5 ? 'N' : String(this.gear),
      damage: Math.round(100 - this.health), camera: CAMERAS[this.camMode],
      drift: Math.round(this.drift), driftTotal: this.driftTotal, lights: this.lightsOn, indicator: this.indicator,
      paused: this.paused, race: { ...this.race }, message: this.messageT > 0 ? this.message : '',
    });
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    this.step(Math.min(this.clock.getDelta(), 0.05));
  };

  private step(dt: number) {
    const driving = this.status.mode === 'drive';
    if (driving && this.car && !this.paused) {
      const steps = Math.ceil(dt / 0.017);
      for (let i = 0; i < steps; i++) this.update(dt / steps);
      this.updateParticles(dt);
      this.messageT -= dt;
      this.sun.position.set(this.pos.x + 60, 90, this.pos.z + 35);
      this.sun.target.position.set(this.pos.x, 0, this.pos.z);
    }
    this.updateCamera(dt);
    const inCabin = this.car?.spec.eye && (driving ? this.camMode === 3 : this.status.interior);
    this.renderer.toneMappingExposure = inCabin ? 1.35 : 0.95;
    const scene = driving ? this.drive : this.garage;
    if (this.cabin.parent !== scene) scene.add(this.cabin);
    this.cabin.intensity = inCabin ? 1.3 : 0;
    if (inCabin) {
      const eye = this.car!.spec.eye!;
      this.car!.chassis.localToWorld(this.cabin.position.set(eye[0] * 0.2, eye[1] + 0.02, eye[2] + 0.15));
    }
    if (driving) {
      this.world.update(this.camera.position, dt);
      this.drive.updateMatrixWorld();
      if ((this.hudT += dt) > 0.07) { this.hudT = 0; this.emitHud(); this.drawMap(); }
    }
    // in the garage, shift the framing so the car is not hidden behind the side panel
    const w = window.innerWidth, h = window.innerHeight;
    if (!driving && !this.status.interior) this.camera.setViewOffset(w, h, w > 900 ? 150 : 0, h * 0.11, w, h);
    else this.camera.clearViewOffset();
    this.renderer.render(driving ? this.drive : this.garage, this.camera);
  }

  /** Small inspection hook used by automated browser tests. */
  debug() {
    return {
      pos: this.pos.toArray(), heading: this.heading, speed: this.vel.length() * 3.6, health: this.health, steer: this.steer,
      wheelSpin: this.car?.wheels[0]?.spin.rotation.x ?? 0, wheels: this.car?.wheels.length ?? 0, npcs: this.npcs.length,
      instances: this.world.instanceCount, failed: [...failedAssets], calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
    };
  }
  teleport(sample: number, lane = 3.5, speed = 0) {
    this.resetTo(sample, lane);
    this.vel.set(Math.sin(this.heading) * speed, 0, Math.cos(this.heading) * speed);
  }
  simulate(seconds: number) {
    for (let t = 0; t < seconds; t += 1 / 60) { this.update(1 / 60); this.updateParticles(1 / 60); }
    this.sun.position.set(this.pos.x + 60, 90, this.pos.z + 35);
    this.sun.target.position.set(this.pos.x, 0, this.pos.z);
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.renderer.dispose();
  }
}
