import * as THREE from 'three';
import { computeAiRaceInput, createInitialTraffic, type AiRacerState, type TrafficAgent, updateTrafficAgents } from './ai';
import { cachedModelCount, disposeAllCachedAssets, evictOldCars, failedAssets, loadModel, loadTexture } from './assets';
import { AudioEngine } from './audio';
import { CAMERA_MODES, CameraSystem } from './cameras';
import { EnvironmentSystem } from './environment';
import { buildEventRoute, EVENT_CATALOG, type RaceEventDef } from './events';
import { MultiplayerClient, type MpSnapshot } from './multiplayer';
import { type ControlInput, ensureRapier, PhysicsWorld } from './physics';
import { ACHIEVEMENTS, evaluateNewAchievements, getTierForXp, PROPERTIES } from './progression';
import { defaultCustom, vehicleById, VEHICLES } from './registry';
import { QUALITY_SPECS, RenderPipeline } from './renderer';
import { LAKE, RoadGraph, type RouteResult, WORLD_ACTIVITIES } from './roadGraph';
import { createDefaultSave, DEFAULT_CUSTOM, DEFAULT_PROPERTY_LAYOUT, sanitizeCustom, SaveManager } from './storage';
import type {
  CustomConfig,
  CustomEventDef,
  DiagnosticsSnapshot,
  DriverPersonality,
  EngineStatus,
  GhostSample,
  HudSnapshot,
  PropertyLayout,
  RadarBlip,
  RaceResultSummary,
  SaveDataV2,
  ScreenMode,
} from './types';
import { CarModel } from './vehicle';
import { computeEffectiveSpecs, UPGRADE_CATALOG, VEHICLE_PROFILES } from './vehicles';
import { VfxSystem } from './vfx';
import { computeResidualWheelDropY } from './wheelGeometry';
import { OpenWorld } from './world';

const clamp = THREE.MathUtils.clamp;
const FIXED_DT = 1 / 60;
const PLAYER_BODY_ID = 'player';
const PERSONALITIES: DriverPersonality[] = ['aggressive', 'technical', 'smooth', 'opportunistic', 'defensive'];

interface RivalVisual {
  ai: AiRacerState;
  car: CarModel;
}

interface TrafficVisual {
  agent: TrafficAgent;
  lod: THREE.LOD;
  lods: (CarModel | null)[];
}

interface ActiveEventRuntime {
  def: RaceEventDef;
  route: ReturnType<typeof buildEventRoute>;
  lap: number;
  cpIdx: number;
  sector: number;
  sectorStartTime: number;
  lastSectorTime: number | null;
  time: number;
  countdown: number;
  dragLight: number;
  reactionTime: number | null;
  trapSpeed: number | null;
  foulStart: boolean;
  startScoredDrift: number;
  ghostSamples: GhostSample[];
  ghostRecordTimer: number;
  ghostPlayback: GhostSample[] | null;
  ghostMesh: THREE.Mesh | null;
}

export class Game {
  readonly pipeline: RenderPipeline;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.12, 3400);
  readonly driveScene = new THREE.Scene();
  readonly garageScene = new THREE.Scene();
  readonly graph = new RoadGraph();
  readonly world: OpenWorld;
  readonly env: EnvironmentSystem;
  readonly vfx: VfxSystem;
  readonly camSys = new CameraSystem();
  readonly audio = new AudioEngine();
  readonly saves = new SaveManager();
  readonly mp = new MultiplayerClient();
  physics: PhysicsWorld | null = null;

  save: SaveDataV2 = createDefaultSave();
  car: CarModel | null = null;
  status: EngineStatus;
  minimap: HTMLCanvasElement | null = null;
  activeGps: RouteResult | null = null;
  gpsTarget: { x: number; z: number; name: string } | null = null;
  lastResult: RaceResultSummary | null = null;

  onStatus: (s: EngineStatus) => void = () => {};
  onHud: (h: HudSnapshot) => void = () => {};
  onResult: (r: RaceResultSummary | null) => void = () => {};
  onDiagnostics: (d: DiagnosticsSnapshot) => void = () => {};
  onSaveChange: (s: SaveDataV2) => void = () => {};
  onMpChange: (m: MpSnapshot) => void = () => {};

  touch = { up: false, down: false, left: false, right: false, hand: false };
  private keys = new Set<string>();
  private dead = false;
  private raf = 0;
  private lastFrameMs = 16.7;
  private prevNow = 0;
  private accumulator = 0;
  private hudTimer = 0;
  private diagTimer = 0;
  private loadToken = 0;
  private layoutToken = 0;
  private eventToken = 0;
  private aiStepMs = 0;
  private paused = false;
  private lightsOn = false;
  private indicator = 0;
  private drift = 0;
  private driftMult = 1;
  private driftTotal = 0;
  private driftHold = 0;
  private lastJumpSeen = 0;
  private message = '';
  private messageT = 0;
  private subtitle = '';
  private nearPrompt: string | null = null;
  private nearAction: (() => void) | null = null;
  private lastOdoX = 0;
  private lastOdoZ = 0;
  private prevGear = 1;
  private skidTick = 0;
  private playerLapStartTime = 0;
  private playerPrevLap = 1;
  private lastCustomEvent: CustomEventDef | null = null;
  private autoDriveState: AiRacerState | null = null;
  private customEventProps: THREE.Object3D[] = [];
  private prevGpBtns: boolean[] = [];
  private readonly _wheelOffsetScratch = new THREE.Vector3();
  private readonly _wheelUpScratch = new THREE.Vector3();
  private readonly _scratchVec = new THREE.Vector3();
  private readonly _scratchFwd = new THREE.Vector3();
  private readonly _scratchPuff = new THREE.Vector3();
  private readonly _interpPos = new THREE.Vector3();
  private readonly _zeroVec = new THREE.Vector3(0, 0, 0);

  private spot = new THREE.SpotLight('#fff4dd', 0, 95, 0.55, 0.65, 1.3);
  private cabinLight = new THREE.PointLight('#ffeede', 0, 2.8, 1.2);
  private garageFloorMat = new THREE.MeshStandardMaterial({ color: '#1b1e25', roughness: 0.35, metalness: 0.45 });
  private garageFloorGeo: THREE.BufferGeometry | null = null;
  private garageRingGeo: THREE.BufferGeometry | null = null;
  private garageRingMat: THREE.Material | null = null;
  private skyTex: THREE.Texture | null = null;
  private envTex: THREE.Texture | null = null;
  private garageKeyLight = new THREE.DirectionalLight('#ffffff', 1.9);
  private garageRimLight = new THREE.DirectionalLight('#7aa8ff', 1.25);
  private garagePropsGroup = new THREE.Group();
  private cpMarker: THREE.Mesh;

  private rivals: RivalVisual[] = [];
  private traffic: TrafficVisual[] = [];
  private trafficAgents: TrafficAgent[] = [];
  private mpAvatars = new Map<string, { mesh: THREE.Mesh; target: THREE.Vector3; targetRy: number }>();
  private activeEvent: ActiveEventRuntime | null = null;
  private raceState: 'free' | 'countdown' | 'racing' | 'finished' = 'free';
  private shiftUpPulse = false;
  private shiftDownPulse = false;
  private cleanup: (() => void)[] = [];
  private layoutHistory: PropertyLayout[] = [];
  private layoutRedo: PropertyLayout[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.pipeline = new RenderPipeline(canvas, this.save.quality);
    this.world = new OpenWorld(this.graph);
    this.env = new EnvironmentSystem(this.driveScene);
    this.env.onThunder = () => {
      this.audio.playThunder();
      this.subtitle = '[Thunder rumbles across Akagi Bay]';
    };
    this.vfx = new VfxSystem(QUALITY_SPECS[this.save.quality].maxParticles);
    this.driveScene.add(this.vfx.group);
    this.driveScene.add(this.spot, this.spot.target);

    // Floating cyan checkpoint ring for active events.
    this.cpMarker = new THREE.Mesh(
      new THREE.TorusGeometry(6.5, 0.38, 12, 42),
      new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.85, toneMapped: false })
    );
    this.cpMarker.visible = false;
    this.driveScene.add(this.cpMarker);

    this.status = {
      screen: 'menu',
      carLoading: true,
      worldReady: false,
      physicsReady: false,
      progress: 0,
      loadingLabel: 'Initializing engine...',
      interior: false,
      failed: 0,
      error: null,
      backend: this.pipeline.backend,
      webgpuAvailable: this.pipeline.webgpuAvailable,
    };

    this.mp.setPoseProvider(() => ({
      carId: this.save.car,
      paint: this.custom().paint,
      x: this.playerTelemetry()?.pos.x ?? 0,
      y: this.playerTelemetry()?.pos.y ?? 0,
      z: this.playerTelemetry()?.pos.z ?? 0,
      ry: this.playerTelemetry()?.heading ?? 0,
      speed: (this.playerTelemetry()?.speedMs ?? 0) * 3.6,
    }));
    this.mp.onChange = (snap) => this.onMpChange(snap);

    this.bindEvents(canvas);
    this.resize();
  }

  private bindEvents(canvas: HTMLCanvasElement) {
    const onWin = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      window.addEventListener(t, f, o);
      this.cleanup.push(() => window.removeEventListener(t, f, o));
    };
    const onCanvas = <K extends keyof HTMLElementEventMap>(t: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      canvas.addEventListener(t, f, o);
      this.cleanup.push(() => canvas.removeEventListener(t, f, o));
    };

    onWin('resize', () => this.resize());
    onWin('keydown', (e) => this.handleKeyDown(e));
    onWin('keyup', (e) => this.keys.delete(e.code));
    onWin('blur', () => {
      this.keys.clear();
      this.clearTouch();
    });
    const onVis = () => {
      if (document.hidden) {
        this.keys.clear();
        this.clearTouch();
        this.audio.suspend();
        void this.saves.flush(this.save);
      } else {
        this.audio.resume();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    this.cleanup.push(() => document.removeEventListener('visibilitychange', onVis));
    onWin('pagehide', () => { void this.saves.flush(this.save); });

    let drag: { x: number; y: number } | null = null;
    onCanvas('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY };
      this.camSys.orbit.spin = false;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    onCanvas('pointerup', () => { drag = null; });
    onCanvas('pointercancel', () => { drag = null; });
    onCanvas('pointermove', (e) => {
      if (!drag) return;
      if (this.status.screen !== 'garage' && this.status.screen !== 'menu' && this.status.screen !== 'properties') return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag = { x: e.clientX, y: e.clientY };
      if (this.status.interior) this.camSys.lookYaw = clamp(this.camSys.lookYaw + dx * 0.004, -2.2, 2.2);
      else {
        this.camSys.orbit.yaw -= dx * 0.006;
        this.camSys.orbit.pitch = clamp(this.camSys.orbit.pitch + dy * 0.004, -0.02, 1.25);
      }
    });
    onCanvas('wheel', (e) => {
      if (this.status.screen !== 'garage' && this.status.screen !== 'properties') return;
      this.camSys.orbit.dist = clamp(this.camSys.orbit.dist * (1 + e.deltaY * 0.001), 3.2, 15);
      e.preventDefault();
    }, { passive: false });
  }

  async init() {
    try {
      this.save = await this.saves.load();
      if (this.dead) return;
      this.onSaveChange(this.save);
      this.audio.applySettings(this.save.audio);
      this.env.applySettings(this.save.env);
      this.pipeline.setQuality(this.save.quality, this.save.dynamicRes, this.env.sunLight);
      this.vfx.setMaxPuffs(QUALITY_SPECS[this.save.quality].maxParticles);

      // Build garage showroom first so the player sees a sharp 3D car right away.
      this.buildGarage();
      this.garageScene.add(this.cabinLight);
      this.pipeline.ensureComposer(this.driveScene, this.camera);

      // Generate real equirectangular sky PMREM environment reflections so car paint, chrome & glass gleam!
      const sky = await loadTexture('textures/sky.jpg');
      if (this.dead) return;
      sky.mapping = THREE.EquirectangularReflectionMapping;
      sky.colorSpace = THREE.SRGBColorSpace;
      sky.needsUpdate = true;
      this.skyTex = sky;
      const pmrem = new THREE.PMREMGenerator(this.pipeline.renderer);
      const envTex = pmrem.fromEquirectangular(sky).texture;
      this.envTex = envTex;
      pmrem.dispose();
      this.driveScene.environment = envTex;
      this.garageScene.environment = envTex;

      // Probe WebGPU safely without clobbering the active WebGL2 canvas context.
      const gpuStatus = await this.pipeline.initializeBackendProbe(this.save.preferWebGpu);
      if (this.dead) return;
      this.setStatus({
        backend: gpuStatus.backend,
        webgpuAvailable: gpuStatus.available,
        backendReason: gpuStatus.reason,
      });

      this.prevNow = performance.now();
      this.loop();

      // Initialize Rapier 3D WASM physics!
      this.setStatus({ loadingLabel: 'Initializing Rapier 3D physics...' });
      await ensureRapier();
      if (this.dead) return;
      this.physics = new PhysicsWorld(this.graph);
      this.setStatus({
        physicsReady: true,
        webgpuAvailable: this.pipeline.webgpuAvailable,
      });

      // Load active car immediately.
      await this.selectCar(this.save.car, false);
      if (this.dead) return;
      await this.applyPropertyLayout(this.getPropertyLayout());
      if (this.dead) return;

      // Stream Akagi Bay open world & static colliders.
      let done = 0;
      const total = 3 + 38 + 16;
      const step = (label: string) => {
        done++;
        this.setStatus({ progress: Math.min(0.99, done / total), loadingLabel: `Loading world: ${label}` });
      };
      const qSpec = QUALITY_SPECS[this.save.quality];
      await this.world.build(step, qSpec.vegetationScale, qSpec.anisotropy);
      if (this.dead) return;
      this.world.applySeason(this.save.env.season);
      this.driveScene.add(this.world.group);
      this.physics.addStaticColliders(this.world.colliders);

      // Spawn road-graph civilian traffic.
      this.trafficAgents = createInitialTraffic(this.graph);
      await this.spawnTrafficVisuals(step);
      if (this.dead) return;

      this.setStatus({
        worldReady: true,
        progress: 1,
        loadingLabel: '',
        failed: failedAssets.length,
        webgpuAvailable: this.pipeline.webgpuAvailable,
      });
    } catch (e) {
      console.error(e);
      if (!this.dead) this.setStatus({ error: e instanceof Error ? e.message : String(e), carLoading: false });
    }
  }

  private buildGarage() {
    const g = this.garageScene;
    g.background = new THREE.Color('#0c1018');
    g.fog = new THREE.Fog('#0c1018', 16, 38);
    g.environmentIntensity = 0.95;
    this.garageFloorGeo = new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2);
    const floor = new THREE.Mesh(this.garageFloorGeo, this.garageFloorMat);
    floor.receiveShadow = true;
    g.add(floor);
    this.garageRingGeo = new THREE.RingGeometry(3.35, 3.45, 96).rotateX(-Math.PI / 2);
    this.garageRingMat = new THREE.MeshBasicMaterial({ color: '#ec4899', toneMapped: false });
    const ring = new THREE.Mesh(this.garageRingGeo, this.garageRingMat);
    ring.position.y = 0.005;
    g.add(ring);

    this.garageKeyLight.position.set(4.5, 9, 5.5);
    this.garageKeyLight.castShadow = true;
    this.garageKeyLight.shadow.mapSize.set(1024, 1024);
    Object.assign(this.garageKeyLight.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
    this.garageRimLight.position.set(-6, 4.5, -6);
    g.add(this.garageKeyLight, this.garageRimLight, this.garagePropsGroup);
  }

  getPropertyLayout(id = this.save.activeProperty): PropertyLayout {
    return this.save.propertyLayouts[id] ?? DEFAULT_PROPERTY_LAYOUT();
  }

  async applyPropertyLayout(layout: PropertyLayout) {
    const token = ++this.layoutToken;
    const g = this.garageScene;
    if (layout.lighting === 'sunset') {
      g.background = new THREE.Color('#1f1218');
      g.fog = new THREE.Fog('#1f1218', 16, 38);
      this.garageKeyLight.color.set('#ff9966');
      this.garageRimLight.color.set('#a855f7');
    } else if (layout.lighting === 'neon') {
      g.background = new THREE.Color('#060916');
      g.fog = new THREE.Fog('#060916', 16, 38);
      this.garageKeyLight.color.set('#38bdf8');
      this.garageRimLight.color.set('#ec4899');
    } else if (layout.lighting === 'daylight') {
      g.background = new THREE.Color('#d6e4f0');
      g.fog = new THREE.Fog('#d6e4f0', 18, 42);
      this.garageKeyLight.color.set('#ffffff');
      this.garageRimLight.color.set('#dbeafe');
    } else {
      g.background = new THREE.Color('#0c1018');
      g.fog = new THREE.Fog('#0c1018', 16, 38);
      this.garageKeyLight.color.set('#ffffff');
      this.garageRimLight.color.set('#7aa8ff');
    }

    const floorCols: Record<PropertyLayout['floor'], { c: string; r: number; m: number }> = {
      slate: { c: '#1b1e25', r: 0.35, m: 0.45 },
      concrete: { c: '#52525b', r: 0.8, m: 0.08 },
      wood: { c: '#5c3d2e', r: 0.65, m: 0.05 },
      checkered: { c: '#3f3f46', r: 0.42, m: 0.25 },
    };
    const fc = floorCols[layout.floor];
    this.garageFloorMat.color.set(fc.c);
    this.garageFloorMat.roughness = fc.r;
    this.garageFloorMat.metalness = fc.m;

    this.garagePropsGroup.clear();
    const built: THREE.Object3D[] = [];
    for (const prop of layout.props) {
      const m = await loadModel(`environments/${prop.assetId}.glb`);
      if (token !== this.layoutToken || this.dead) return;
      if (!m) continue;
      const clone = m.clone(true);
      clone.position.set(prop.x, 0, prop.z);
      clone.rotation.y = prop.ry;
      clone.scale.setScalar(prop.scale);
      built.push(clone);
    }
    if (token !== this.layoutToken || this.dead) return;
    for (const b of built) this.garagePropsGroup.add(b);
  }

  updatePropertyLayout(next: PropertyLayout, recordUndo = true) {
    if (recordUndo) {
      this.layoutHistory.push(JSON.parse(JSON.stringify(this.getPropertyLayout())) as PropertyLayout);
      if (this.layoutHistory.length > 20) this.layoutHistory.shift();
      this.layoutRedo.length = 0;
    }
    this.save.propertyLayouts[this.save.activeProperty] = next;
    this.persist();
    void this.applyPropertyLayout(next);
  }

  undoPropertyLayout() {
    const prev = this.layoutHistory.pop();
    if (!prev) return;
    this.layoutRedo.push(JSON.parse(JSON.stringify(this.getPropertyLayout())) as PropertyLayout);
    this.updatePropertyLayout(prev, false);
  }

  redoPropertyLayout() {
    const next = this.layoutRedo.pop();
    if (!next) return;
    this.layoutHistory.push(JSON.parse(JSON.stringify(this.getPropertyLayout())) as PropertyLayout);
    this.updatePropertyLayout(next, false);
  }

  buyProperty(propId: string): boolean {
    const def = PROPERTIES.find((p) => p.id === propId);
    if (!def) return false;
    if (this.save.ownedProperties.includes(propId)) {
      this.save.activeProperty = propId;
      this.persist();
      void this.applyPropertyLayout(this.getPropertyLayout(propId));
      return true;
    }
    if (this.save.credits < def.price) return false;
    this.save.credits -= def.price;
    this.save.ownedProperties.push(propId);
    this.save.activeProperty = propId;
    if (!this.save.propertyLayouts[propId]) this.save.propertyLayouts[propId] = DEFAULT_PROPERTY_LAYOUT();
    this.persist();
    void this.applyPropertyLayout(this.getPropertyLayout(propId));
    this.flash(`Purchased ${def.name}!`);
    return true;
  }

  private async spawnTrafficVisuals(step: (l: string) => void) {
    for (const agent of this.trafficAgents) {
      const spec = vehicleById(agent.vehicleId);
      const lods = await Promise.all(
        [1, 2].map(async (lvl) => {
          const m = await CarModel.load(spec, { ...defaultCustom(), paint: agent.color }, lvl);
          step(`${spec.name} traffic`);
          return m;
        })
      );
      if (!lods[0] && !lods[1]) continue;
      const lod = new THREE.LOD();
      lods.forEach((m, i) => m && lod.addLevel(m.root, i === 0 ? 0 : 65));
      lod.addLevel(new THREE.Group(), 480);
      lod.position.set(agent.x, agent.y, agent.z);
      lod.rotation.y = agent.ry;
      this.driveScene.add(lod);
      this.physics?.createNpcBody(agent.id);
      this.traffic.push({ agent, lod, lods });
    }
  }

  /* ---------------- public API ---------------- */

  private setStatus(patch: Partial<EngineStatus>) {
    this.status = { ...this.status, ...patch };
    if (!this.dead) this.onStatus(this.status);
  }

  persist() {
    this.saves.scheduleSave(this.save);
    this.onSaveChange({ ...this.save });
  }

  custom(id = this.save.car): CustomConfig {
    return this.save.custom[id] ?? DEFAULT_CUSTOM();
  }

  effectiveSpecs(id = this.save.car) {
    const spec = vehicleById(id);
    return computeEffectiveSpecs(id, spec.top, spec.offroad, this.custom(id));
  }

  private clearTouch() {
    this.touch.up = this.touch.down = this.touch.left = this.touch.right = this.touch.hand = false;
    this.shiftUpPulse = false;
    this.shiftDownPulse = false;
  }

  setScreen(screen: ScreenMode) {
    if (screen !== 'drive') {
      this.clearTouch();
      this.keys.clear();
      this.audio.update(900, 0, 0, 0, 0, 'asphalt', this.env.weather, false, 0);
    }
    if (screen === 'garage' || screen === 'menu' || screen === 'properties') {
      if (screen === 'menu') {
        this.clearRivals();
        this.activeEvent = null;
        this.raceState = 'free';
        this.cpMarker.visible = false;
        this.world.setGantryLights(0);
      }
      if (this.car) {
        this.resetCarPoseForGarage();
        this.garageScene.add(this.car.root);
      }
      this.paused = false;
      this.camSys.orbit.spin = true;
    }
    this.setStatus({ screen, interior: screen === 'garage' ? this.status.interior : false });
  }

  buyCar(id: string): boolean {
    if (this.save.ownedCars.includes(id)) return true;
    const prof = VEHICLE_PROFILES[id];
    if (!prof || this.save.credits < prof.price) return false;
    this.save.credits -= prof.price;
    this.save.ownedCars.push(id);
    evaluateNewAchievements(this.save);
    this.persist();
    void this.selectCar(id);
    return true;
  }

  toggleFavourite(id: string) {
    const idx = this.save.favouriteCars.indexOf(id);
    if (idx >= 0) this.save.favouriteCars.splice(idx, 1);
    else this.save.favouriteCars.push(id);
    this.persist();
  }

  buyUpgrade(carId: string, key: keyof CustomConfig['upgrades'], _cost: number, level: number): boolean {
    if (!this.save.ownedCars.includes(carId)) return false;
    const item = UPGRADE_CATALOG.find((u) => u.key === key);
    if (!item || level < 1 || level > 3) return false;
    const c = sanitizeCustom(this.custom(carId));
    if (level !== c.upgrades[key] + 1) return false;
    // Always enforce authoritative catalog cost instead of trusting caller-supplied cost!
    const realCost = item.costs[level - 1];
    if (this.save.credits < realCost) return false;
    this.save.credits -= realCost;
    c.upgrades[key] = level;
    this.save.custom[carId] = c;
    evaluateNewAchievements(this.save);
    this.persist();
    if (carId === this.save.car) {
      this.physics?.updateVehicleSpecs(PLAYER_BODY_ID, this.effectiveSpecs(carId));
    }
    this.audio.playCheckpoint();
    return true;
  }

  async selectCar(id: string, preserveDrivePos = false) {
    const token = ++this.loadToken;
    const spec = vehicleById(id);
    const prevSim = this.physics?.vehicles.get(PLAYER_BODY_ID);
    const prevTel = prevSim?.telemetry;
    const prevHealth = prevSim?.health ?? 100;
    const keepX = prevTel?.pos.x ?? 0;
    const keepY = prevTel?.pos.y ?? 0;
    const keepZ = prevTel?.pos.z ?? 0;
    const keepHeading = prevTel?.heading ?? 0;

    const prevVel = prevTel?.vel.clone() ?? new THREE.Vector3();
    const prevGear = prevTel?.gear ?? 1;
    this.setStatus({ carLoading: true });
    const cfg = this.custom(spec.id);
    const car = await CarModel.load(
      spec,
      {
        paint: cfg.paint,
        wheels: cfg.wheels,
        rim: cfg.rim,
        finish: cfg.finish,
        caliper: cfg.caliper,
        rideHeight: cfg.tuning.rideHeight,
      },
      0,
      QUALITY_SPECS[this.save.quality].anisotropy
    );
    if (token !== this.loadToken || this.dead) {
      car?.dispose();
      return;
    }
    if (!car) {
      this.setStatus({ carLoading: false, failed: failedAssets.length });
      this.flash(`Could not load ${spec.name}`);
      return;
    }
    this.car?.dispose();
    this.car = car;
    // Only persist save.car when the vehicle is owned so garage preview cannot bypass ownership!
    if (this.save.ownedCars.includes(spec.id)) {
      this.save.car = spec.id;
    }
    const prof = VEHICLE_PROFILES[spec.id] ?? VEHICLE_PROFILES.c4s;
    this.audio.setEngineProfile(prof.engine, prof.induction);
    this.persist();

    const driving = this.status.screen === 'drive' || preserveDrivePos;
    if (driving) {
      this.driveScene.add(car.root);
      car.root.position.set(keepX, keepY, keepZ);
      car.root.rotation.y = keepHeading;
    } else {
      this.resetCarPoseForGarage();
      this.garageScene.add(car.root);
    }

    if (this.physics) {
      const specs = this.effectiveSpecs(spec.id);
      const nextSim = this.physics.createVehicle(
        PLAYER_BODY_ID,
        spec.id,
        car.meta.dims,
        car.meta.wheels,
        spec.top,
        spec.offroad,
        specs,
        true
      );
      if (driving) {
        this.physics.resetVehicle(PLAYER_BODY_ID, keepX, keepY, keepZ, keepHeading, 0);
        if (preserveDrivePos) {
          // Prevent wheel/rim swaps from granting a free repair!
          nextSim.health = prevHealth;
          nextSim.rigidBody.setLinvel({ x: prevVel.x, y: prevVel.y, z: prevVel.z }, true);
          nextSim.telemetry.vel.copy(prevVel);
          nextSim.telemetry.gear = prevGear;
        }
      }
    }

    if (!spec.eye && this.status.interior) this.setInterior(false);
    this.setStatus({ carLoading: false, failed: failedAssets.length });
    evictOldCars(`vehicles/${spec.id}.glb`);
  }

  async setCustom(patch: Partial<CustomConfig>) {
    const id = this.save.car;
    const next: CustomConfig = {
      ...this.custom(id),
      ...patch,
      tuning: patch.tuning ? { ...this.custom(id).tuning, ...patch.tuning } : this.custom(id).tuning,
      upgrades: patch.upgrades ? { ...this.custom(id).upgrades, ...patch.upgrades } : this.custom(id).upgrades,
    };
    this.save.custom[id] = next;
    this.persist();

    if (this.car) {
      this.physics?.updateVehicleSpecs(PLAYER_BODY_ID, this.effectiveSpecs(id));
      if ('paint' in patch || 'finish' in patch) {
        this.car.applyPaint(next.paint, next.finish);
      }
      if ('caliper' in patch) {
        this.car.applyCaliperColor(next.caliper);
      }
      if ('tuning' in patch) {
        this.car.setRideHeight(next.tuning.rideHeight);
      }
      if ('wheels' in patch || 'rim' in patch) {
        await this.selectCar(id, this.status.screen === 'drive');
      }
    }
  }

  setInterior(on: boolean) {
    this.camSys.lookYaw = 0;
    this.setStatus({ interior: on && !!this.car?.spec.eye });
  }

  updateSave(fn: (s: SaveDataV2) => void) {
    const prevSeason = this.save.env.season;
    fn(this.save);
    this.audio.applySettings(this.save.audio);
    this.pipeline.setQuality(this.save.quality, this.save.dynamicRes, this.env.sunLight);
    this.vfx.setMaxPuffs(QUALITY_SPECS[this.save.quality].maxParticles);
    if (this.save.env.season !== prevSeason) {
      this.world.applySeason(this.save.env.season);
    }
    this.persist();
  }

  setGpsDestination(x: number, z: number, name: string) {
    const p = this.playerTelemetry()?.pos ?? new THREE.Vector3(-240, 0, -510);
    const route = this.graph.findRoute(p.x, p.z, x, z);
    this.activeGps = route;
    this.gpsTarget = { x, z, name };
    this.world.setGpsRibbon(route?.waypoints ?? null);
    this.flash(route ? `GPS set: ${name} (${(route.distanceM / 1000).toFixed(1)} km)` : `No route found to ${name}`);
  }

  clearGps() {
    this.activeGps = null;
    this.gpsTarget = null;
    this.world.setGpsRibbon(null);
  }

  fastTravel(x: number, z: number, label: string) {
    const hit = this.graph.nearestRoad(x, z, 3);
    const tx = hit ? hit.point.x : x;
    const tz = hit ? hit.point.z : z;
    const ty = this.graph.heightAt(tx, tz);
    const ry = hit ? Math.atan2(hit.tangent.x, hit.tangent.z) : 0;
    this.startFreeRoamAt(tx, ty, tz, ry, label);
  }

  startFreeRoam() {
    const fest = this.graph.segments.get('festival_straight')!;
    const p = fest.samples[2];
    const ry = Math.atan2(fest.tangents[2].x, fest.tangents[2].z);
    this.startFreeRoamAt(p.x, p.y, p.z, ry, 'Akagi Bay Free Roam — Press M for GPS Map');
  }

  private startFreeRoamAt(x: number, y: number, z: number, ry: number, welcome: string) {
    if (!this.car || !this.status.worldReady || !this.physics) return;
    if (this.car.spec.id !== this.save.car) {
      void this.selectCar(this.save.car, false);
    }
    this.clearRivals();
    this.activeEvent = null;
    this.lastCustomEvent = null;
    this.raceState = 'free';
    this.cpMarker.visible = false;
    this.world.setGantryLights(0);
    this.vfx.clearSkids();
    this.drift = 0;
    this.driftMult = 1;
    this.driftHold = 0;
    this.lastJumpSeen = 0;
    this.autoDriveState = null;
    this.audio.start();
    this.driveScene.add(this.car.root);
    this.physics.resetVehicle(PLAYER_BODY_ID, x, y, z, ry, 0);
    this.lastOdoX = x;
    this.lastOdoZ = z;
    this.camSys.reset();
    this.paused = false;
    this.keys.clear();
    this.clearTouch();
    this.setScreen('drive');
    this.flash(welcome);
  }

  async startEvent(eventId: string) {
    if (this.lastCustomEvent && this.lastCustomEvent.id === eventId) {
      await this.startCustomEvent(this.lastCustomEvent);
      return;
    }
    const savedCustom = this.save.customEvents.find((e) => e.id === eventId);
    if (savedCustom) {
      await this.startCustomEvent(savedCustom);
      return;
    }
    const def = EVENT_CATALOG.find((e) => e.id === eventId);
    if (!def) return;
    this.lastCustomEvent = null;
    await this.launchEventDef(def);
  }

  async startCustomEvent(ev: CustomEventDef) {
    this.lastCustomEvent = ev;
    const def: RaceEventDef = {
      id: ev.id,
      name: ev.name,
      discipline: ev.discipline,
      district: 'festival',
      description: ev.description,
      laps: ev.laps,
      aiCount: ev.aiCount,
      weather: ev.weather,
      season: ev.season,
      timeOfDay: ev.timeOfDay,
      baseCredits: 12000,
      baseXp: 700,
      segmentIds: [],
      trafficOn: false,
      recommendedClass: ev.vehicleClass,
    };
    const pts = ev.checkpoints.map((c) => new THREE.Vector3(c.x, c.y, c.z));
    const startPos = pts[0].clone();
    const next = pts[1] ?? startPos;
    const startHeading = Math.atan2(next.x - startPos.x, next.z - startPos.z);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += pts[i].distanceTo(pts[i - 1]);
    await this.launchEventDef(
      def,
      {
        points: pts,
        checkpoints: ev.checkpoints.map((c) => ({ pos: new THREE.Vector3(c.x, c.y, c.z), radius: c.r })),
        startPos,
        startHeading,
        lengthM: len,
        isLoop: ev.laps > 1 || pts[0].distanceTo(pts[pts.length - 1]) < 15,
      },
      ev.props
    );
  }

  private async launchEventDef(
    def: RaceEventDef,
    customRoute?: ReturnType<typeof buildEventRoute>,
    customProps?: CustomEventDef['props']
  ) {
    if (!this.car || !this.status.worldReady || !this.physics) return;
    const token = ++this.eventToken;
    this.clearRivals();
    this.drift = 0;
    this.driftMult = 1;
    this.driftHold = 0;
    this.lastJumpSeen = 0;
    this.playerLapStartTime = 0;
    this.playerPrevLap = 1;
    this.autoDriveState = null;

    if (this.car.spec.id !== this.save.car) {
      await this.selectCar(this.save.car, false);
      if (token !== this.eventToken || this.dead || !this.car) return;
    }

    this.audio.start();
    this.save.env.weather = def.weather;
    this.save.env.season = def.season;
    this.save.env.timeOfDay = def.timeOfDay;
    this.env.applySettings(this.save.env);
    this.world.applySeason(def.season);
    this.lightsOn = def.timeOfDay < 6.5 || def.timeOfDay > 18.2;

    const route = customRoute ?? buildEventRoute(def, this.graph);
    this.world.setGpsRibbon(route.points);

    // Spawn EventLab custom props if provided!
    if (customProps?.length) {
      for (const p of customProps) {
        const m = await loadModel(`environments/${p.assetId}.glb`);
        if (token !== this.eventToken || this.dead) return;
        if (!m) continue;
        const clone = m.clone(true);
        clone.position.set(p.x, this.graph.heightAt(p.x, p.z), p.z);
        clone.rotation.y = p.ry;
        clone.scale.setScalar(p.scale);
        this.driveScene.add(clone);
        this.customEventProps.push(clone);
      }
    }

    this.driveScene.add(this.car.root);
    const rx = -Math.cos(route.startHeading);
    const rz = Math.sin(route.startHeading);
    const startOff = def.discipline === 'drag' ? -2.6 : 0;
    this.physics.resetVehicle(
      PLAYER_BODY_ID,
      route.startPos.x + rx * startOff,
      route.startPos.y,
      route.startPos.z + rz * startOff,
      route.startHeading,
      0
    );
    this.vfx.clearSkids();

    // Spawn AI opponents with REAL Rapier dynamic physics bodies (fallback to LOD0 cleanly when no LOD1 exists!).
    const pool = ['svj', 'gtr', 'c4s', 'r34', 'c7', 'p1gtr', 'stratos'].filter((id) => id !== this.save.car);
    const aniso = QUALITY_SPECS[this.save.quality].anisotropy;
    for (let k = 0; k < def.aiCount; k++) {
      const vid = pool[k % pool.length];
      const spec = vehicleById(vid);
      const car = await CarModel.load(spec, defaultCustom(), 1, aniso);
      if (token !== this.eventToken || this.dead) {
        car?.dispose();
        return;
      }
      if (!car) continue;
      this.driveScene.add(car.root);
      const bodyId = `rival_${k}`;
      this.physics.createVehicle(bodyId, vid, car.meta.dims, car.meta.wheels, spec.top, spec.offroad, undefined, false);
      const side = def.discipline === 'drag' ? 2.6 : k % 2 ? 3.8 : -3.8;
      const back = def.discipline === 'drag' ? 0 : -(Math.floor(k / 2) + 1) * 6.5;
      const spX = route.startPos.x + Math.sin(route.startHeading) * back + rx * side;
      const spZ = route.startPos.z + Math.cos(route.startHeading) * back + rz * side;
      this.physics.resetVehicle(bodyId, spX, this.graph.heightAt(spX, spZ), spZ, route.startHeading, 0);
      this.rivals.push({
        car,
        ai: {
          id: bodyId,
          name: ['K. Sato', 'M. Tanaka', 'R. Hayes', 'E. Rossi'][k % 4],
          vehicleId: vid,
          personality: PERSONALITIES[k % PERSONALITIES.length],
          routePoints: route.points,
          routeIndex: 0,
          lastFrac: 0,
          lap: 1,
          progress: back,
          finished: false,
          finishTime: 0,
          stuckTimer: 0,
          recoverTimer: 0,
          laneOffset: side * 0.4,
          lastControl: { throttle: 0, brake: 0, steer: 0, handbrake: false },
        },
      });
    }

    // Load local Ghost lap if one exists for Time Attack!
    let ghostPlayback: GhostSample[] | null = null;
    let ghostMesh: THREE.Mesh | null = null;
    if (def.discipline === 'time_attack' && this.save.ghosts[def.id]?.length) {
      ghostPlayback = this.save.ghosts[def.id];
      ghostMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.9, 1.15, 4.4),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.36, wireframe: true })
      );
      this.driveScene.add(ghostMesh);
    }

    this.activeEvent = {
      def,
      route,
      lap: 1,
      cpIdx: 0,
      sector: 1,
      sectorStartTime: 0,
      lastSectorTime: null,
      time: 0,
      countdown: 3.1,
      dragLight: 0,
      reactionTime: null,
      trapSpeed: null,
      foulStart: false,
      startScoredDrift: this.driftTotal,
      ghostSamples: [],
      ghostRecordTimer: 0,
      ghostPlayback,
      ghostMesh,
    };
    this.raceState = 'countdown';
    this.lastResult = null;
    this.onResult(null);
    this.paused = false;
    this.keys.clear();
    this.camSys.reset();
    this.lastOdoX = route.startPos.x;
    this.lastOdoZ = route.startPos.z;
    this.setScreen('drive');
    this.flash(`${def.name} — Ready!`);
  }

  private clearRivals() {
    for (const r of this.rivals) {
      r.car.dispose();
      this.physics?.removeVehicle(r.ai.id);
    }
    this.rivals = [];
    for (const obj of this.customEventProps) obj.removeFromParent();
    this.customEventProps = [];
    if (this.activeEvent?.ghostMesh) {
      this.activeEvent.ghostMesh.removeFromParent();
      this.activeEvent.ghostMesh.geometry.dispose();
      (this.activeEvent.ghostMesh.material as THREE.Material).dispose();
    }
  }

  repair() {
    const sim = this.physics?.vehicles.get(PLAYER_BODY_ID);
    if (sim) sim.health = 100;
    if (this.car?.damaged) {
      void this.selectCar(this.save.car, this.status.screen === 'drive');
    }
    this.flash('Vehicle repaired');
  }

  returnToRoad() {
    const t = this.playerTelemetry();
    if (!t || !this.physics) return;
    const hit = this.graph.nearestRoad(t.pos.x, t.pos.z, 5);
    if (!hit) return;
    const heading = Math.atan2(hit.tangent.x, hit.tangent.z);
    this.physics.resetVehicle(PLAYER_BODY_ID, hit.point.x, hit.point.y, hit.point.z, heading, 0);
    this.flash(`Returned to ${hit.segment.name}`);
  }

  togglePause() {
    if (this.status.screen !== 'drive') return;
    this.paused = !this.paused;
    this.keys.clear();
    this.clearTouch();
    if (this.paused) {
      this.audio.update(900, 0, 0, 0, 0, 'asphalt', this.env.weather, false, 0);
    }
    this.emitHud();
  }

  cycleCamera() {
    const name = this.camSys.cycle();
    this.flash(name === 'Cockpit' && !this.car?.spec.eye ? 'Bumper view (no cockpit model)' : `${name} camera`);
  }

  private resetCarPoseForGarage() {
    if (!this.car) return;
    this.car.root.position.set(0, 0, 0);
    this.car.root.rotation.set(0, 0, 0);
    this.car.tilt.position.set(0, 0, 0);
    this.car.tilt.rotation.set(0, 0, 0);
    this.car.chassis.position.set(0, 0, 0);
    this.car.chassis.rotation.set(0, 0, 0);
    this.car.setSteering(0);
    this.car.setLights({ head: false, brake: false, reverse: false, left: false, right: false });
    for (const w of this.car.wheels) w.steer.position.copy(w.base);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.code === 'F3') {
      e.preventDefault();
      this.save.showDiagnostics = !this.save.showDiagnostics;
      this.persist();
      return;
    }
    if (this.status.screen !== 'drive') return;
    const k = this.save.keys;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    this.audio.start();
    if (e.repeat) return;

    if (e.code === k.camera) this.cycleCamera();
    else if (e.code === k.lights) {
      this.lightsOn = !this.lightsOn;
      this.flash(this.lightsOn ? 'Headlights ON' : 'Headlights OFF');
    } else if (e.code === k.indLeft) this.indicator = this.indicator === -1 ? 0 : -1;
    else if (e.code === k.indRight) this.indicator = this.indicator === 1 ? 0 : 1;
    else if (e.code === k.repair) this.repair();
    else if (e.code === k.reset) this.returnToRoad();
    else if (e.code === k.shiftUp) this.shiftUpPulse = true;
    else if (e.code === k.shiftDown) this.shiftDownPulse = true;
    else if (e.code === k.map) this.setScreen('map');
    else if (e.code === k.pause || e.code === 'KeyP') this.togglePause();
    else if (e.code === 'Enter' && !this.paused && !this.lastResult && this.nearAction) this.nearAction();
    else if (e.code === 'Enter' && !this.paused && !this.lastResult && !this.activeEvent) void this.startEvent('evt_festival_circuit');
  }

  private flash(msg: string) {
    this.message = msg;
    this.messageT = 2.6;
    if (this.save.accessibility.subtitles) this.subtitle = msg;
  }

  private playerTelemetry() {
    return this.physics?.vehicles.get(PLAYER_BODY_ID)?.telemetry ?? null;
  }

  /* ---------------- simulation tick ---------------- */

  private readGamepad(): ControlInput | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    const gp = pads.find((p): p is Gamepad => Boolean(p && p.connected));
    if (!gp) return null;

    const deadzone = (v: number, dz = 0.12) => (Math.abs(v) < dz ? 0 : (v - Math.sign(v) * dz) / (1 - dz));
    const steer = clamp(-deadzone(gp.axes[0] ?? 0) * this.save.accessibility.steerSensitivity, -1, 1);
    const throttle = clamp(gp.buttons[7]?.value ?? 0, 0, 1);
    const brake = clamp(gp.buttons[6]?.value ?? 0, 0, 1);
    const handbrake = Boolean(gp.buttons[0]?.pressed || gp.buttons[1]?.pressed);

    const pressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
    const edge = (idx: number) => pressed(idx) && !this.prevGpBtns[idx];
    if (edge(5)) this.shiftUpPulse = true; // RB
    if (edge(4)) this.shiftDownPulse = true; // LB
    if (edge(3)) this.cycleCamera(); // Y
    if (edge(2)) { this.lightsOn = !this.lightsOn; this.flash(this.lightsOn ? 'Headlights ON' : 'Headlights OFF'); } // X
    if (edge(9)) this.togglePause(); // Start
    this.prevGpBtns = gp.buttons.map((b) => b.pressed);

    if (throttle < 0.02 && brake < 0.02 && Math.abs(steer) < 0.02 && !handbrake) return null;
    return { throttle, brake, steer, handbrake, shiftUp: false, shiftDown: false };
  }

  private rumbleGamepad(strength: number) {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    const gp = navigator.getGamepads().find((p): p is Gamepad => Boolean(p && p.connected));
    const act = gp && (gp as Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: Record<string, number>) => Promise<void> } }).vibrationActuator;
    if (act?.playEffect) {
      void act.playEffect('dual-rumble', { duration: 140, strongMagnitude: clamp(strength, 0, 1), weakMagnitude: clamp(strength * 0.6, 0, 1) }).catch(() => {});
    }
  }

  private gatherPlayerInput(dt: number): ControlInput {
    const k = this.save.keys;
    const has = (...codes: string[]) => codes.some((c) => this.keys.has(c));

    // Optional Accessibility AutoDrive mode with persistent routeIndex so it completes the full route!
    if (this.save.assists.autoDrive) {
      const t = this.playerTelemetry();
      if (t) {
        const pts = this.activeEvent?.route.points ?? this.activeGps?.waypoints ?? this.graph.mainLoop.samples;
        const isLoop = this.activeEvent ? this.activeEvent.route.isLoop : !this.activeGps;
        if (!this.autoDriveState || this.autoDriveState.routePoints !== pts) {
          this.autoDriveState = {
            id: 'auto', name: 'Auto', vehicleId: this.save.car, personality: 'smooth',
            routePoints: pts, routeIndex: 0, lap: 1, progress: 0, finished: false, finishTime: 0,
            stuckTimer: 0, recoverTimer: 0, laneOffset: 0, lastControl: { throttle: 0, brake: 0, steer: 0, handbrake: false },
          };
        }
        const sim = this.physics?.vehicles.get(PLAYER_BODY_ID);
        return computeAiRaceInput(
          this.autoDriveState,
          t.pos,
          t.heading,
          t.speedMs,
          (sim?.specs.gripMu ?? 1.25) * this.env.gripMult,
          'average',
          this.rivals.map((r) => {
            const rt = this.physics?.vehicles.get(r.ai.id)?.telemetry;
            return { x: rt?.pos.x ?? 0, z: rt?.pos.z ?? 0, speed: rt?.speedMs ?? 0 };
          }),
          dt,
          isLoop
        );
      }
    }

    const gp = this.readGamepad();
    const kbThrottle = has(k.throttle, 'ArrowUp') || this.touch.up ? 1 : 0;
    const kbBrake = has(k.brake, 'ArrowDown') || this.touch.down ? 1 : 0;
    const rawSteer = (has(k.left, 'ArrowLeft') || this.touch.left ? 1 : 0) - (has(k.right, 'ArrowRight') || this.touch.right ? 1 : 0);
    const kbHandbrake = has(k.handbrake) || this.touch.hand;
    const shiftUp = this.shiftUpPulse;
    const shiftDown = this.shiftDownPulse;
    this.shiftUpPulse = false;
    this.shiftDownPulse = false;

    return {
      throttle: gp ? Math.max(kbThrottle, gp.throttle) : kbThrottle,
      brake: gp ? Math.max(kbBrake, gp.brake) : kbBrake,
      steer: gp && Math.abs(gp.steer) > Math.abs(rawSteer) ? gp.steer : clamp(rawSteer * this.save.accessibility.steerSensitivity, -1, 1),
      handbrake: kbHandbrake || Boolean(gp?.handbrake),
      shiftUp,
      shiftDown,
    };
  }

  private physicsStep(dt: number) {
    if (!this.physics || !this.car) return;

    const pInput = this.gatherPlayerInput(dt);
    const inputs = new Map<string, ControlInput>([[PLAYER_BODY_ID, pInput]]);
    const lockedIds = new Set<string>();
    const isCountdown = this.raceState === 'countdown';
    if (isCountdown) lockedIds.add(PLAYER_BODY_ID);

    // AI rivals run full physics with modular AI controllers.
    const aiT0 = performance.now();
    const oppList = [
      { x: this.playerTelemetry()?.pos.x ?? 0, z: this.playerTelemetry()?.pos.z ?? 0, speed: this.playerTelemetry()?.speedMs ?? 0 },
      ...this.rivals.map((r) => {
        const t = this.physics!.vehicles.get(r.ai.id)?.telemetry;
        return { x: t?.pos.x ?? 0, z: t?.pos.z ?? 0, speed: t?.speedMs ?? 0 };
      }),
    ];
    for (let rIdx = 0; rIdx < this.rivals.length; rIdx++) {
      const r = this.rivals[rIdx];
      if (isCountdown) {
        lockedIds.add(r.ai.id);
        inputs.set(r.ai.id, { throttle: 0.4, brake: 0, steer: 0, handbrake: false });
        continue;
      }
      const sim = this.physics.vehicles.get(r.ai.id);
      if (!sim) continue;
      inputs.set(
        r.ai.id,
        computeAiRaceInput(
          r.ai,
          sim.telemetry.pos,
          sim.telemetry.heading,
          sim.telemetry.speedMs,
          sim.specs.gripMu * this.env.gripMult,
          this.save.assists.difficulty,
          oppList.filter((_, idx) => idx !== rIdx + 1),
          dt,
          this.activeEvent?.route.isLoop ?? true
        )
      );
    }
    this.aiStepMs = performance.now() - aiT0;

    this.physics.wetness = this.env.wetness;
    this.physics.seasonGripMult = this.env.gripMult;

    this.physics.step(dt, inputs, this.save.assists, lockedIds, (vehId, ev) => {
      if (vehId === PLAYER_BODY_ID && this.car) {
        this.car.dent(ev.point, ev.normal, ev.severity);
        this.vfx.emitSparks(ev.point, 48, this.graph.heightAt(ev.point.x, ev.point.z));
        this.audio.playImpact(ev.severity);
        this.camSys.addShake(ev.severity * 0.42);
        this.rumbleGamepad(ev.severity * 0.8);
      }
    });

    // Update civilian traffic AND toggle Rapier kinematic collider enabled state so hidden traffic never collides!
    const pt = this.playerTelemetry();
    const showTraffic = Boolean(pt && this.save.traffic && (!this.activeEvent || this.activeEvent.def.trafficOn));
    if (showTraffic && pt) {
      updateTrafficAgents(this.trafficAgents, this.graph, { x: pt.pos.x, z: pt.pos.z, speed: pt.speedMs }, dt);
      for (const tv of this.traffic) {
        tv.lod.visible = true;
        tv.lod.position.set(tv.agent.x, tv.agent.y, tv.agent.z);
        tv.lod.rotation.y = tv.agent.ry;
        this.physics.setNpcPose(tv.agent.id, tv.agent.x, tv.agent.y, tv.agent.z, tv.agent.ry);
        for (const m of tv.lods) m?.spinWheels(tv.agent.speed * dt);
      }
    } else {
      for (const tv of this.traffic) {
        tv.lod.visible = false;
        this.physics.setNpcEnabled(tv.agent.id, false);
      }
    }

    if (!pt) return;

    // Sync player CarModel transform with exact ground-flush tyre contact + sprung chassis compression!
    let avgGround = 0;
    let avgComp = 0;
    let avgRest = 0;
    for (let i = 0; i < 4; i++) {
      avgGround += pt.wheels[i].groundY;
      avgComp += pt.wheels[i].compression;
      avgRest += pt.wheels[i].restCompression;
    }
    avgGround *= 0.25;
    avgComp *= 0.25;
    avgRest *= 0.25;

    this.car.root.position.set(pt.pos.x, avgGround, pt.pos.z);
    this.car.root.quaternion.copy(pt.quat);
    this.car.tilt.position.set(0, 0, 0);
    this.car.tilt.rotation.set(0, 0, 0);
    // Ride height is applied exactly once on car.body (relative to bodyBaseY); chassis holds suspension travel only!
    this.car.chassis.position.y = clamp(avgRest - avgComp, -0.07, 0.09);
    this.car.chassis.rotation.set(pt.pitchOffset, 0, pt.rollOffset);
    this.car.setSteering(pt.steerAngle);
    for (let i = 0; i < Math.min(4, this.car.wheels.length); i++) {
      const visualW = this.car.wheels[i];
      const physW = pt.wheels[i];
      visualW.spin.rotation.x = physW.spinAngle;
      // Place each wheel flush on its individual ground height WITHOUT double-counting slope pitch/roll!
      visualW.steer.position.y = visualW.base.y + computeResidualWheelDropY(
        visualW.base,
        avgGround,
        pt.quat,
        physW.groundY,
        this._wheelOffsetScratch,
        this._wheelUpScratch,
        visualW.r
      );
    }

    // Sync rivals with exact ground-flush tyre contact.
    for (const r of this.rivals) {
      const rt = this.physics.vehicles.get(r.ai.id)?.telemetry;
      if (!rt) continue;
      const rAvgG = (rt.wheels[0].groundY + rt.wheels[1].groundY + rt.wheels[2].groundY + rt.wheels[3].groundY) * 0.25;
      r.car.root.position.set(rt.pos.x, rAvgG, rt.pos.z);
      r.car.root.quaternion.copy(rt.quat);
      r.car.chassis.position.y = 0;
      r.car.setSteering(rt.steerAngle);
      for (let i = 0; i < Math.min(4, r.car.wheels.length); i++) {
        const rw = r.car.wheels[i];
        rw.spin.rotation.x = rt.wheels[i].spinAngle;
        rw.steer.position.y = rw.base.y + computeResidualWheelDropY(
          rw.base,
          rAvgG,
          rt.quat,
          rt.wheels[i].groundY,
          this._wheelOffsetScratch,
          this._wheelUpScratch,
          rw.r
        );
      }
    }

    // Exhaust backfire pop on upshift!
    if (pt.gear > this.prevGear && pt.speedMs > 12) {
      this.audio.playShiftPop();
      this._scratchVec.set(0, 0.45, -this.car.meta.dims[2] * 0.48).applyQuaternion(pt.quat).add(pt.pos);
      this.vfx.emitExhaustPop(this._scratchVec);
    }
    this.prevGear = pt.gear;

    // Headlight spotlight beam & lamp sprites
    this._scratchFwd.set(0, 0, 1).applyQuaternion(pt.quat);
    this.car.setLights({
      head: this.lightsOn,
      brake: pInput.brake > 0 && pt.forwardSpeedMs > 0.5,
      reverse: pt.gear < 0,
      left: this.indicator === -1 && performance.now() % 700 < 350,
      right: this.indicator === 1 && performance.now() % 700 < 350,
    });
    const beamOn = this.lightsOn && !this.car.brokenHead.every(Boolean);
    this.spot.intensity = beamOn ? 180 : 0;
    this.spot.position.copy(pt.pos).addScaledVector(this._scratchFwd, this.car.meta.dims[2] * 0.5).setY(pt.pos.y + 0.85);
    this.spot.target.position.copy(pt.pos).addScaledVector(this._scratchFwd, 28).setY(pt.pos.y);

    // Drift scoring with multiplier combo!
    const slip = Math.abs(pt.lateralSpeedMs);
    if (slip > 3.2 && pt.speedMs > 9) {
      this.driftMult = Math.min(5, 1 + Math.floor(this.drift / 600));
      this.drift += slip * pt.speedMs * dt * 0.72 * this.driftMult;
      this.driftHold = 1.2;
    } else if (this.drift > 0 && (this.driftHold -= dt) <= 0) {
      const banked = Math.round(this.drift);
      this.driftTotal += banked;
      if (banked > this.save.bestDrift) this.save.bestDrift = banked;
      evaluateNewAchievements(this.save);
      this.persist();
      this.flash(`Drift banked +${banked.toLocaleString()} pts`);
      this.drift = 0;
      this.driftMult = 1;
    }

    // Slope-aligned skid marks & pooled surface VFX
    this.skidTick += dt;
    if (pt.skidIntensity > 0.2 && this.skidTick > 0.04) {
      this.skidTick = 0;
      for (const w of [pt.wheels[2], pt.wheels[3]]) {
        if (w.grounded) {
          const sample = this.graph.heightAndSurfaceAt(w.worldPos.x, w.worldPos.z);
          this.vfx.stampSkid(w.worldPos.x, sample.y, w.worldPos.z, pt.heading, pt.speedMs * 0.08 + 0.6, sample.road?.normal);
          if (Math.random() < 0.7) {
            const pCol = pt.surface === 'gravel' || pt.surface === 'dirt' ? '#9c8360' : this.env.wetness > 0.35 ? '#cbd5e1' : '#d4d4d8';
            this._scratchPuff.set(w.worldPos.x, sample.y + 0.22, w.worldPos.z);
            this.vfx.emitPuff(this._scratchPuff, pCol, 0.75);
          }
        }
      }
    }
    const sim = this.physics.vehicles.get(PLAYER_BODY_ID)!;
    if (sim.health < 45 && Math.random() < dt * 8) {
      this._scratchPuff.set(0, 0.9, 1.4).applyQuaternion(pt.quat).add(pt.pos);
      this.vfx.emitPuff(this._scratchPuff, '#3f3f46', 0.65);
    }

    // Announce & persist every distinct Danger Sign jump (no high-water lockout!).
    if (pt.lastJumpDistance !== this.lastJumpSeen && pt.lastJumpDistance > 8) {
      this.lastJumpSeen = pt.lastJumpDistance;
      this.flash(`Airborne Jump: ${pt.lastJumpDistance.toFixed(1)} m!`);
      const nearDs = WORLD_ACTIVITIES.find((a) => a.kind === 'danger_sign' && Math.hypot(pt.pos.x - a.x, pt.pos.z - a.z) < 120);
      if (nearDs && pt.lastJumpDistance > (this.save.dangerSigns[nearDs.id] ?? 0)) {
        this.save.dangerSigns[nearDs.id] = Math.round(pt.lastJumpDistance * 10) / 10;
        this.persist();
      }
    }

    // Update water splash safety rescue.
    if (pt.pos.y < -1.85 && Math.hypot(pt.pos.x - LAKE.x, pt.pos.z - LAKE.z) < LAKE.r + 30) {
      this.flash('Splash! Returned to shoreline road');
      this.returnToRoad();
    }

    // Odometer tracking.
    const moved = Math.hypot(pt.pos.x - this.lastOdoX, pt.pos.z - this.lastOdoZ);
    if (moved < 30) this.save.totalDistanceKm += moved / 1000;
    this.lastOdoX = pt.pos.x;
    this.lastOdoZ = pt.pos.z;

    // Audio update (passes real wetness for wet-asphalt spray!).
    this.audio.update(pt.rpm, pInput.throttle, pt.speedMs, pt.skidIntensity, pt.boost, pt.surface, this.env.weather, !this.paused, this.env.wetness);

    this.updateOpenWorldActivities(pt.pos, pt.speedMs * 3.6);
    this.updateEventProgress(dt, pt, pInput.throttle);
  }

  private updateOpenWorldActivities(pos: THREE.Vector3, speedKmh: number) {
    this.nearPrompt = null;
    this.nearAction = null;

    // Road segment discovery!
    const road = this.graph.nearestRoad(pos.x, pos.z, 1);
    if (road && road.onRoad && !this.save.discoveredRoads.includes(road.segment.id)) {
      this.save.discoveredRoads.push(road.segment.id);
      this.save.xp += 150;
      this.save.credits += 1500;
      this.flash(`Road Discovered: ${road.segment.name} (+1,500 CR)`);
      this.persist();
    }

    for (const act of WORLD_ACTIVITIES) {
      const d = Math.hypot(pos.x - act.x, pos.z - act.z);
      if (d > act.radius) continue;

      if (act.kind === 'landmark' && !this.save.discoveredLandmarks.includes(act.id)) {
        this.save.discoveredLandmarks.push(act.id);
        this.save.xp += 350;
        this.save.credits += 5000;
        evaluateNewAchievements(this.save);
        this.audio.playCheckpoint();
        this.flash(`Landmark Discovered: ${act.name} (+5,000 CR)`);
        this.persist();
      } else if (act.kind === 'barn_find' && act.rewardCar && !this.save.discoveredBarnFinds.includes(act.id)) {
        this.save.discoveredBarnFinds.push(act.id);
        if (!this.save.ownedCars.includes(act.rewardCar)) this.save.ownedCars.push(act.rewardCar);
        this.save.xp += 800;
        evaluateNewAchievements(this.save);
        this.audio.playFinish();
        this.flash(`Barn Find Discovered! Restored ${vehicleById(act.rewardCar).name}!`);
        this.persist();
      } else if (act.kind === 'speed_trap') {
        const prev = this.save.speedTraps[act.id] ?? 0;
        if (speedKmh > prev && speedKmh > 60) {
          this.save.speedTraps[act.id] = Math.round(speedKmh);
          this.audio.playTone(1040, 0.14, 'sine', 0.2);
          this.flash(`Speed Trap: ${Math.round(speedKmh)} km/h (PB!)`);
          this.persist();
        }
      } else if (act.kind === 'drift_zone' && this.drift > (this.save.driftZones[act.id] ?? 0) && this.drift > 200) {
        this.save.driftZones[act.id] = Math.round(this.drift);
        this.persist();
      } else if (act.kind === 'property') {
        this.nearPrompt = `Press Enter — Visit ${act.name}`;
        this.nearAction = () => {
          if (this.save.ownedProperties.includes(act.id)) this.save.activeProperty = act.id;
          this.setScreen('properties');
        };
      }
    }
  }

  private updateEventProgress(dt: number, pt: NonNullable<ReturnType<typeof this.playerTelemetry>>, throttle = 0) {
    const ev = this.activeEvent;
    if (!ev) {
      this.cpMarker.visible = false;
      return;
    }

    if (this.raceState === 'countdown') {
      const prevInt = Math.ceil(ev.countdown);
      ev.countdown -= dt;
      const curInt = Math.ceil(ev.countdown);
      const stage = ev.countdown <= 0 ? 4 : Math.max(1, 4 - curInt);
      ev.dragLight = stage;
      if (ev.def.district === 'festival' || ev.def.discipline === 'drag') {
        this.world.setGantryLights(stage);
      }
      if (curInt !== prevInt && curInt > 0) this.audio.playCountdown(false);
      if (ev.countdown <= 0) {
        this.raceState = 'racing';
        ev.reactionTime = null;
        this.playerLapStartTime = 0;
        this.playerPrevLap = 1;
        this.audio.playCountdown(true);
        this.flash(ev.def.discipline === 'drag' ? 'GREEN LIGHT — LAUNCH!' : 'GO!');
      }
      return;
    }

    if (this.raceState !== 'racing') return;

    ev.time += dt;
    if (ev.def.discipline === 'drag' && ev.reactionTime === null && throttle > 0.15) {
      ev.reactionTime = Number(ev.time.toFixed(3));
    }
    if (ev.def.discipline === 'drag' && pt.speedMs > 1) {
      const kmh = pt.speedMs * 3.6;
      if (ev.trapSpeed === null || kmh > ev.trapSpeed) ev.trapSpeed = kmh;
    }

    // Track real rival progress & lap crossings ONCE per lap (fixes multi-lap instant-finish bug!).
    const totalPts = Math.max(1, ev.route.points.length);
    for (const r of this.rivals) {
      const rTel = this.physics?.vehicles.get(r.ai.id)?.telemetry;
      if (!rTel || r.ai.finished) continue;
      const frac = r.ai.routeIndex / totalPts;
      const prevFrac = r.ai.lastFrac ?? frac;
      if (ev.route.isLoop && prevFrac > 0.8 && frac < 0.2) {
        r.ai.lap++;
      }
      r.ai.lastFrac = frac;
      r.ai.progress = (r.ai.lap - 1) * totalPts + r.ai.routeIndex;
      if (
        (ev.def.laps > 1 && r.ai.lap > ev.def.laps) ||
        (ev.def.laps === 1 && r.ai.routeIndex >= totalPts - 4 && prevFrac > 0.65)
      ) {
        r.ai.finished = true;
        r.ai.finishTime = ev.time;
      }
    }

    // Record local Ghost samples at 10 Hz for Time Attack replay!
    ev.ghostRecordTimer += dt;
    if (ev.def.discipline === 'time_attack' && ev.ghostRecordTimer >= 0.1) {
      ev.ghostRecordTimer = 0;
      ev.ghostSamples.push({ t: ev.time, x: pt.pos.x, y: pt.pos.y, z: pt.pos.z, ry: pt.heading });
    }
    if (ev.ghostMesh && ev.ghostPlayback?.length) {
      // Interpolate smoothly between 10 Hz ghost samples!
      const list = ev.ghostPlayback;
      let idx = list.findIndex((s) => s.t >= ev.time);
      if (idx < 0) idx = list.length - 1;
      const b = list[idx];
      const a = list[Math.max(0, idx - 1)];
      const span = Math.max(0.001, b.t - a.t);
      const u = clamp((ev.time - a.t) / span, 0, 1);
      ev.ghostMesh.position.set(
        THREE.MathUtils.lerp(a.x, b.x, u),
        THREE.MathUtils.lerp(a.y, b.y, u) + 0.58,
        THREE.MathUtils.lerp(a.z, b.z, u)
      );
      let dRy = b.ry - a.ry;
      if (dRy > Math.PI) dRy -= Math.PI * 2;
      if (dRy < -Math.PI) dRy += Math.PI * 2;
      ev.ghostMesh.rotation.y = a.ry + dRy * u;
    }

    // Floating cyan checkpoint marker with Y-elevation check so stacked bridge/touge roads don't cross-trigger!
    const cp = ev.route.checkpoints[ev.cpIdx];
    if (cp) {
      this.cpMarker.visible = true;
      this.cpMarker.position.set(cp.pos.x, cp.pos.y + 4.5, cp.pos.z);
      this.cpMarker.rotation.y += dt * 1.4;

      if (
        Math.hypot(pt.pos.x - cp.pos.x, pt.pos.z - cp.pos.z) <= cp.radius &&
        Math.abs(pt.pos.y - cp.pos.y) <= 12
      ) {
        ev.cpIdx++;
        if (ev.cpIdx === Math.floor(ev.route.checkpoints.length / 2)) {
          ev.lastSectorTime = ev.time - ev.sectorStartTime;
          ev.sectorStartTime = ev.time;
          ev.sector = 2;
        }
        this.audio.playCheckpoint();
        if (ev.cpIdx >= ev.route.checkpoints.length) {
          // Record individual lap time for bestLap!
          const lapDuration = ev.time - this.playerLapStartTime;
          if (ev.def.discipline === 'circuit' && lapDuration > 2 && (this.save.bestLap === null || lapDuration < this.save.bestLap)) {
            this.save.bestLap = lapDuration;
          }
          this.playerLapStartTime = ev.time;
          if (ev.lap < ev.def.laps) {
            ev.lap++;
            this.playerPrevLap = ev.lap;
            ev.cpIdx = 0;
            ev.sector = 1;
            ev.sectorStartTime = ev.time;
            this.flash(`Lap ${ev.lap}/${ev.def.laps}!`);
          } else {
            this.finishEvent(ev);
          }
        }
      }
    }
    void this.playerPrevLap;
  }

  private computeLiveStanding(ev: ActiveEventRuntime): number {
    const totalPts = Math.max(1, ev.route.points.length);
    const totalCps = Math.max(1, ev.route.checkpoints.length);
    const playerProgress = (ev.lap - 1) * totalPts + (ev.cpIdx / totalCps) * totalPts;
    let ahead = 0;
    for (const r of this.rivals) {
      if (r.ai.finished || r.ai.progress > playerProgress) ahead++;
    }
    return 1 + ahead;
  }

  private finishEvent(ev: ActiveEventRuntime) {
    this.raceState = 'finished';
    this.cpMarker.visible = false;
    this.audio.playFinish();
    // Bank any live drift combo at finish line so points aren't discarded!
    if (this.drift > 0) {
      const banked = Math.round(this.drift);
      this.driftTotal += banked;
      if (banked > this.save.bestDrift) this.save.bestDrift = banked;
      this.drift = 0;
      this.driftMult = 1;
    }
    const rawStanding = 1 + this.rivals.filter((r) => r.ai.finished).length;
    const score = Math.max(0, this.driftTotal - ev.startScoredDrift);
    const targetHit = !ev.def.targetScore || score >= ev.def.targetScore;
    // Never show "P2 of 1" on solo Drift/Rush events!
    const playerStanding = this.rivals.length === 0
      ? 1
      : (ev.def.discipline === 'drift' || ev.def.discipline === 'rush') && !targetHit
        ? Math.min(1 + this.rivals.length, rawStanding + 1)
        : rawStanding;
    const prevTier = getTierForXp(this.save.xp).tier.id;
    const rec = this.save.eventRecords[ev.def.id] ?? { bestTime: null, bestScore: null, bestFinish: null, wins: 0, attempts: 0 };
    rec.attempts++;
    const isNewBest = rec.bestTime === null || ev.time < rec.bestTime;
    if (isNewBest) rec.bestTime = ev.time;
    if (rec.bestScore === null || score > rec.bestScore) rec.bestScore = score;
    if (rec.bestFinish === null || playerStanding < rec.bestFinish) rec.bestFinish = playerStanding;
    if (playerStanding === 1 && targetHit) {
      rec.wins++;
      this.save.totalWins++;
    }
    this.save.totalRaces++;
    this.save.eventRecords[ev.def.id] = rec;

    if (ev.def.discipline === 'time_attack' && isNewBest && ev.ghostSamples.length > 5) {
      this.save.ghosts[ev.def.id] = ev.ghostSamples;
    }

    const posMult = !targetHit ? 0.45 : playerStanding === 1 ? 1.0 : playerStanding === 2 ? 0.72 : playerStanding === 3 ? 0.52 : 0.35;
    const diffMult = this.save.assists.difficulty === 'unbeatable' ? 1.35 : this.save.assists.difficulty === 'pro' ? 1.2 : 1.0;
    const creditsEarned = Math.round(ev.def.baseCredits * posMult * diffMult);
    const xpEarned = Math.round(ev.def.baseXp * posMult * diffMult);
    this.save.credits += creditsEarned;
    this.save.xp += xpEarned;

    const newAch = evaluateNewAchievements(this.save);
    const afterTier = getTierForXp(this.save.xp).tier;
    const leveledUp = afterTier.id !== prevTier;
    if (leveledUp && afterTier.creditBonus > 0) {
      this.save.credits += afterTier.creditBonus;
    }
    this.persist();

    const standings = [
      { name: this.save.playerName, position: playerStanding, time: ev.time, isPlayer: true, status: 'Finished' },
      ...this.rivals
        .map((r) => ({
          name: r.ai.name,
          position: 0,
          time: r.ai.finished ? r.ai.finishTime : null,
          isPlayer: false,
          progress: r.ai.progress,
          status: r.ai.finished ? 'Finished' : 'Running',
        }))
        .sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity) || b.progress - a.progress)
        .map((r, i) => ({
          name: r.name,
          position: i + 1 >= playerStanding ? i + 2 : i + 1,
          time: r.time,
          isPlayer: false,
          status: r.status,
        })),
    ].sort((a, b) => a.position - b.position);

    const summary: RaceResultSummary = {
      eventId: ev.def.id,
      eventName: ev.def.name,
      discipline: ev.def.discipline,
      position: playerStanding,
      totalRacers: 1 + this.rivals.length,
      time: ev.time,
      bestTime: rec.bestTime,
      isNewBest,
      score,
      reactionTime: ev.reactionTime,
      trapSpeed: ev.trapSpeed ? Math.round(ev.trapSpeed) : null,
      creditsEarned,
      xpEarned,
      leveledUp,
      newTierName: leveledUp ? afterTier.name : null,
      unlockedAchievements: newAch.map((a) => a.name),
      standings,
    };
    this.lastResult = summary;
    this.onResult(summary);
  }

  private syncMpAvatars(dt: number) {
    const alive = new Set<string>();
    for (const p of this.mp.state.players) {
      alive.add(p.id);
      let av = this.mpAvatars.get(p.id);
      if (!av) {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(2.0, 1.25, 4.5),
          new THREE.MeshStandardMaterial({ color: p.paint ?? '#22d3ee', roughness: 0.3, metalness: 0.6 })
        );
        this.driveScene.add(mesh);
        av = { mesh, target: new THREE.Vector3(p.x, p.y + 0.65, p.z), targetRy: p.ry };
        this.mpAvatars.set(p.id, av);
      }
      av.target.set(p.x, p.y + 0.65, p.z);
      av.targetRy = p.ry;
      av.mesh.position.lerp(av.target, 1 - Math.exp(-dt * 12));
      av.mesh.rotation.y = av.targetRy;
    }
    for (const [id, av] of this.mpAvatars) {
      if (!alive.has(id)) {
        av.mesh.removeFromParent();
        av.mesh.geometry.dispose();
        (av.mesh.material as THREE.Material).dispose();
        this.mpAvatars.delete(id);
      }
    }
  }

  /* ---------------- render loop & telemetry ---------------- */

  private resize() {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.pipeline.resize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.prevNow) / 1000));
    this.prevNow = now;
    this.lastFrameMs = rawDt * 1000;
    this.tick(rawDt);
  };

  private tick(dt: number) {
    const driving = this.status.screen === 'drive';
    if (driving && this.car && this.physics && !this.paused) {
      this.accumulator = Math.min(0.1, this.accumulator + dt);
      while (this.accumulator >= FIXED_DT) {
        this.physicsStep(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
      this.vfx.update(dt);
      this.syncMpAvatars(dt);
      this.messageT = Math.max(0, this.messageT - dt);
    }

    const simPlayer = this.physics?.vehicles.get(PLAYER_BODY_ID);
    const pt = simPlayer?.telemetry ?? null;
    // Apply smooth fixed-timestep horizontal/rotation interpolation between Rapier ticks using true equilibriumY!
    if (driving && pt && simPlayer && this.car) {
      const alpha = clamp(this.accumulator / FIXED_DT, 0, 1);
      const ix = THREE.MathUtils.lerp(pt.prevPos.x, pt.pos.x, alpha);
      const iz = THREE.MathUtils.lerp(pt.prevPos.z, pt.pos.z, alpha);
      const avgG = (pt.wheels[0].groundY + pt.wheels[1].groundY + pt.wheels[2].groundY + pt.wheels[3].groundY) * 0.25;
      const interpY = THREE.MathUtils.lerp(pt.prevPos.y, pt.pos.y, alpha);
      const airLift = pt.airborne ? Math.max(0, interpY - avgG - simPlayer.equilibriumY) : 0;
      this._interpPos.set(ix, avgG + airLift, iz);
      this.car.root.position.copy(this._interpPos);
      this.car.root.quaternion.slerpQuaternions(pt.prevQuat, pt.quat, alpha);
      for (const r of this.rivals) {
        const rSim = this.physics?.vehicles.get(r.ai.id);
        const rt = rSim?.telemetry;
        if (!rt || !rSim) continue;
        const rAvgG = (rt.wheels[0].groundY + rt.wheels[1].groundY + rt.wheels[2].groundY + rt.wheels[3].groundY) * 0.25;
        const rAir = rt.airborne ? Math.max(0, THREE.MathUtils.lerp(rt.prevPos.y, rt.pos.y, alpha) - rAvgG - rSim.equilibriumY) : 0;
        r.car.root.position.set(THREE.MathUtils.lerp(rt.prevPos.x, rt.pos.x, alpha), rAvgG + rAir, THREE.MathUtils.lerp(rt.prevPos.z, rt.pos.z, alpha));
        r.car.root.quaternion.slerpQuaternions(rt.prevQuat, rt.quat, alpha);
      }
    }
    const qSpec = QUALITY_SPECS[this.save.quality];
    const focus = driving && pt ? this._interpPos : this._zeroVec;
    if (driving) {
      const envDt = this.paused ? 0 : dt;
      this.env.update(envDt, this.save.env, focus, this.driveScene);
      this.world.setWetness(this.env.wetness);
      this.world.setNightFactor(this.env.nightFactor);
      this.world.update(this.camera.position, envDt, qSpec.chunkRadius, qSpec.drawDistScale);
    }

    const lookSide = (this.keys.has('BracketLeft') ? 1 : 0) - (this.keys.has('BracketRight') ? 1 : 0);
    const lookBack = this.keys.has('KeyB');
    this.camSys.update(
      this.camera,
      dt,
      driving,
      this.status.screen === 'garage' && this.status.interior,
      this.car,
      driving && pt ? this._interpPos : this._zeroVec,
      pt?.heading ?? 0,
      pt?.speedMs ?? 0,
      lookSide,
      lookBack,
      (x, z) => this.graph.heightAt(x, z),
      this.status.screen === 'menu',
      this.paused
    );

    // Balanced cabin exposure (avoids stark blown-out bright white interiors like Veyron while keeping dark cabins clear at night!).
    const inCabin = !!this.car?.spec.eye && (driving ? this.camSys.mode === 3 : this.status.interior);
    this.pipeline.activeRenderer.toneMappingExposure = inCabin
      ? THREE.MathUtils.lerp(0.96, 1.22, this.env.nightFactor)
      : THREE.MathUtils.lerp(0.94, 1.14, this.env.nightFactor);
    const activeScene = driving ? this.driveScene : this.garageScene;
    if (this.cabinLight.parent !== activeScene) activeScene.add(this.cabinLight);
    this.cabinLight.intensity = inCabin ? THREE.MathUtils.lerp(0.45, 1.15, this.env.nightFactor) : 0;
    if (inCabin && this.car?.spec.eye) {
      const eye = this.car.spec.eye;
      this.car.sprungBody.localToWorld(this.cabinLight.position.set(eye[0] * 0.2, eye[1] + 0.04, eye[2] + 0.16));
    }

    // Offset camera slightly in garage so car stays centered clear of the right customization panel.
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.status.screen === 'garage' && !this.status.interior) {
      this.camera.setViewOffset(w, h, w > 900 ? 170 : 0, h * 0.08, w, h);
    } else {
      this.camera.clearViewOffset();
    }

    this.pipeline.updateDynamicRes(this.lastFrameMs, driving && !this.paused);
    this.pipeline.render(activeScene, this.camera);

    if (driving && (this.hudTimer += dt) >= 0.075) {
      this.hudTimer = 0;
      this.emitHud();
      this.drawMinimap();
    }
    if (this.save.showDiagnostics && (this.diagTimer += dt) >= 0.25) {
      this.diagTimer = 0;
      this.emitDiagnostics();
    }
  }

  private drawMinimap() {
    const cv = this.minimap;
    const pt = this.playerTelemetry();
    if (!cv || !pt) return;
    const g = cv.getContext('2d')!;
    const S = cv.width;
    const scale = S / 440;
    g.clearRect(0, 0, S, S);
    g.save();
    g.fillStyle = 'rgba(8,10,16,.78)';
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(pt.heading - Math.PI);
    g.scale(scale, scale);
    g.translate(-pt.pos.x, -pt.pos.z);

    // Bay water
    g.fillStyle = '#0e4f68';
    g.beginPath();
    g.arc(LAKE.x, LAKE.z, LAKE.r, 0, Math.PI * 2);
    g.fill();

    // Road graph network
    g.strokeStyle = '#64748b';
    g.lineCap = 'round';
    for (const seg of this.graph.segmentList) {
      g.lineWidth = seg.surface === 'gravel' ? 9 : 14;
      g.strokeStyle = seg.surface === 'gravel' ? '#a16207' : '#8d95a5';
      g.beginPath();
      seg.samples.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.z) : g.lineTo(p.x, p.z)));
      g.stroke();
    }

    // Active GPS route ribbon
    if (this.activeGps?.waypoints.length) {
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 10;
      g.beginPath();
      this.activeGps.waypoints.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.z) : g.lineTo(p.x, p.z)));
      g.stroke();
    }

    const dot = (x: number, z: number, col: string, r: number) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(x, z, r / scale, 0, Math.PI * 2);
      g.fill();
    };
    if (this.activeEvent?.route.checkpoints[this.activeEvent.cpIdx]) {
      const cp = this.activeEvent.route.checkpoints[this.activeEvent.cpIdx];
      dot(cp.pos.x, cp.pos.z, '#22d3ee', 6);
    }
    for (const r of this.rivals) {
      const rt = this.physics?.vehicles.get(r.ai.id)?.telemetry;
      if (rt) dot(rt.pos.x, rt.pos.z, '#ec4899', 4);
    }
    for (const a of this.trafficAgents) {
      if (this.save.traffic) dot(a.x, a.z, '#facc15', 3);
    }
    for (const p of this.mp.state.players) dot(p.x, p.z, '#38bdf8', 4.5);
    dot(pt.pos.x, pt.pos.z, '#4ade80', 5.5);
    g.restore();
  }

  private emitHud() {
    const pt = this.playerTelemetry();
    const sim = this.physics?.vehicles.get(PLAYER_BODY_ID);
    if (!pt || !sim) return;

    // Proximity radar blips relative to player heading (+dx = true RIGHT side of car!).
    const radar: RadarBlip[] = [];
    const cosH = Math.cos(pt.heading);
    const sinH = Math.sin(pt.heading);
    let closestDist = Infinity;
    const addBlip = (ox: number, oz: number, kind: RadarBlip['kind']) => {
      const dx = ox - pt.pos.x;
      const dz = oz - pt.pos.z;
      const relRight = -dx * cosH + dz * sinH;
      const relFwd = dx * sinH + dz * cosH;
      const dist = Math.hypot(relRight, relFwd);
      if (dist < 35) {
        radar.push({ dx: relRight, dz: relFwd, kind });
        if (dist < closestDist) closestDist = dist;
      }
    };
    for (const r of this.rivals) {
      const rt = this.physics?.vehicles.get(r.ai.id)?.telemetry;
      if (rt) addBlip(rt.pos.x, rt.pos.z, 'rival');
    }
    if (this.save.traffic) {
      for (const a of this.trafficAgents) addBlip(a.x, a.z, 'traffic');
    }
    for (const p of this.mp.state.players) addBlip(p.x, p.z, 'mp');

    // FH6-inspired blind-spot proximity audio cue for cockpit/bonnet/bumper cameras!
    if (this.save.accessibility.proximityRadar && !this.paused && pt.speedMs > 6 && closestDist < 8.5 && this.camSys.mode >= 2 && this.camSys.mode <= 4) {
      this.audio.playProximityCue(clamp(1 - closestDist / 8.5, 0, 1));
    }

    let gpsDist: number | null = null;
    if (this.gpsTarget) gpsDist = Math.hypot(this.gpsTarget.x - pt.pos.x, this.gpsTarget.z - pt.pos.z);

    const ev = this.activeEvent;
    this.onHud({
      speed: Math.round(pt.speedMs * 3.6),
      rpm: Math.round(pt.rpm),
      redline: pt.redline,
      gear: pt.gear < 0 ? 'R' : pt.speedMs < 0.4 ? 'N' : String(pt.gear),
      boost: pt.boost,
      damage: Math.round(100 - sim.health),
      camera: CAMERA_MODES[this.camSys.mode],
      surface: pt.surface,
      district: this.graph.districtAt(pt.pos.x, pt.pos.z),
      drift: Math.round(this.drift),
      driftMult: this.driftMult,
      driftTotal: this.driftTotal,
      lights: this.lightsOn,
      indicator: this.indicator,
      absActive: pt.absActive,
      tcsActive: pt.tcsActive,
      escActive: pt.escActive,
      autoDrive: this.save.assists.autoDrive,
      paused: this.paused,
      weather: this.env.weather,
      season: this.env.season,
      timeOfDay: this.env.timeOfDay,
      wetness: this.env.wetness,
      credits: this.save.credits,
      xp: this.save.xp,
      tierName: getTierForXp(this.save.xp).tier.name,
      gpsDistance: gpsDist,
      gpsEta: this.activeGps ? Math.round(this.activeGps.etaS) : null,
      gpsTurn: this.activeGps?.nextTurn ?? '',
      radar,
      race: {
        state: this.raceState,
        eventId: ev?.def.id ?? null,
        eventName: ev?.def.name ?? '',
        discipline: ev?.def.discipline ?? null,
        count: ev?.countdown ?? 0,
        time: ev?.time ?? 0,
        lap: ev?.lap ?? 1,
        totalLaps: ev?.def.laps ?? 1,
        sector: ev?.sector ?? 1,
        lastSectorTime: ev?.lastSectorTime ?? null,
        checkpoint: ev?.cpIdx ?? 0,
        totalCheckpoints: ev?.route.checkpoints.length ?? 0,
        position: ev ? (this.raceState === 'racing' ? this.computeLiveStanding(ev) : 1 + this.rivals.filter((r) => r.ai.finished).length) : 1,
        totalRacers: 1 + this.rivals.length,
        best: ev ? this.save.eventRecords[ev.def.id]?.bestTime ?? null : this.save.bestLap,
        dragLight: ev?.dragLight ?? 0,
        reactionTime: ev?.reactionTime ?? null,
        trapSpeed: ev?.trapSpeed ? Math.round(ev.trapSpeed) : null,
        targetScore: ev?.def.targetScore ?? null,
      },
      message: this.messageT > 0 ? this.message : '',
      subtitle: this.subtitle,
      nearPrompt: this.nearPrompt,
      playerX: pt.pos.x,
      playerZ: pt.pos.z,
      playerHeading: pt.heading,
    });
  }

  private emitDiagnostics() {
    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.onDiagnostics({
      fps: Math.round(1000 / Math.max(1, this.lastFrameMs)),
      frameMs: Number(this.lastFrameMs.toFixed(1)),
      physicsMs: Number((this.physics?.lastStepMs ?? 0).toFixed(2)),
      aiMs: Number(this.aiStepMs.toFixed(2)),
      calls: this.pipeline.activeRenderer.info.render.calls,
      triangles: this.pipeline.activeRenderer.info.render.triangles,
      activeChunks: this.world.activeChunks,
      totalChunks: this.world.totalChunks,
      instances: this.world.instanceCount,
      rapierBodies: this.physics?.bodyCount ?? 0,
      backend: this.pipeline.backend,
      webgpuAvailable: this.pipeline.webgpuAvailable,
      pixelRatio: Number(this.pipeline.currentPixelRatio.toFixed(2)),
      failedAssets: failedAssets.length,
      cachedModels: cachedModelCount(),
      memoryMb: perfMem ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024)) : null,
    });
  }

  exportSave(): string {
    return this.saves.exportJson(this.save);
  }

  importSave(json: string): boolean {
    try {
      this.save = this.saves.importJson(json);
      this.persist();
      this.audio.applySettings(this.save.audio);
      this.pipeline.setQuality(this.save.quality, this.save.dynamicRes);
      this.world.applySeason(this.save.env.season);
      return true;
    } catch {
      return false;
    }
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((fn) => fn());
    this.cleanup = [];
    this.clearRivals();
    this.car?.dispose();
    for (const tv of this.traffic) {
      tv.lods.forEach((m) => m?.dispose());
      tv.lod.removeFromParent();
    }
    this.traffic = [];
    for (const av of this.mpAvatars.values()) {
      av.mesh.removeFromParent();
      av.mesh.geometry.dispose();
      (av.mesh.material as THREE.Material).dispose();
    }
    this.mpAvatars.clear();
    this.cpMarker.geometry.dispose();
    (this.cpMarker.material as THREE.Material).dispose();
    this.garageFloorMat.dispose();
    this.garageFloorGeo?.dispose();
    this.garageRingGeo?.dispose();
    this.garageRingMat?.dispose();
    this.skyTex?.dispose();
    this.envTex?.dispose();
    this.world.dispose();
    this.env.dispose();
    this.vfx.dispose();
    this.physics?.dispose();
    this.audio.dispose();
    this.mp.dispose();
    this.saves.dispose();
    this.pipeline.dispose();
    disposeAllCachedAssets();
  }
}

export { ACHIEVEMENTS, EVENT_CATALOG, PROPERTIES, VEHICLES, WORLD_ACTIVITIES };
