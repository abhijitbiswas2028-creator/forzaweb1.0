import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { ROAD_SURFACE_FRICTION } from './physicsSurface';
import { RoadGraph } from './roadGraph';
import type { DrivingAssists, SurfaceType } from './types';
import { computeEffectiveSpecs, VEHICLE_PROFILES, type EffectiveSpecs } from './vehicles';
import type { StaticCollider } from './world';

export { ROAD_SURFACE_FRICTION };

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1 (+left, -right)
  handbrake: boolean;
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface WheelState {
  localPos: THREE.Vector3;
  worldPos: THREE.Vector3;
  radius: number;
  front: boolean;
  compression: number; // 0..travel
  restCompression: number; // static equilibrium compression
  groundY: number; // exact world road/terrain Y under wheel
  grounded: boolean;
  slipRatio: number;
  slipAngle: number;
  loadN: number;
  spinAngle: number;
  spinOmega: number;
  surface: SurfaceType;
}

export interface ImpactEvent {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  severity: number; // 0..1
  impactSpeed: number; // m/s
}

export interface VehicleTelemetry {
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  quat: THREE.Quaternion;
  prevQuat: THREE.Quaternion;
  vel: THREE.Vector3;
  speedMs: number;
  forwardSpeedMs: number;
  lateralSpeedMs: number;
  heading: number;
  yawRate: number;
  steerAngle: number;
  rpm: number;
  redline: number;
  gear: number; // -1 R, 0 N, 1..6
  boost: number; // 0..1
  pitchOffset: number;
  rollOffset: number;
  surface: SurfaceType;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  airborne: boolean;
  airTime: number;
  jumpDistance: number;
  lastJumpDistance: number;
  skidIntensity: number; // 0..1
  shiftEvent: number; // >0 briefly after gear shift (for exhaust pop)
  wheels: WheelState[];
}

export interface VehicleSimBody {
  id: string;
  vehicleId: string;
  rigidBody: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  specs: EffectiveSpecs;
  profile: (typeof VEHICLE_PROFILES)[string];
  halfWidth: number;
  halfHeight: number;
  halfLength: number;
  equilibriumY: number;
  telemetry: VehicleTelemetry;
  health: number; // 0..100
  isPlayer: boolean;
  privateShiftCooldown: number;
  lastVel: THREE.Vector3;
  lastImpactTime: number;
  jumpStart: THREE.Vector3 | null;
}

export interface NpcKinematicBody {
  id: string;
  rigidBody: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  enabled: boolean;
}

const clamp = THREE.MathUtils.clamp;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

let rapierInitPromise: Promise<void> | null = null;
export function ensureRapier(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init()
      .then(() => undefined)
      .catch((e) => {
        rapierInitPromise = null; // allow retry on transient WASM fetch failure
        throw e;
      });
  }
  return rapierInitPromise;
}

/** Normalized engine torque curve (0..1) given RPM ratio (0..1). */
function engineTorqueCurve(rpmRatio: number, isElectric: boolean): number {
  if (isElectric) {
    return rpmRatio < 0.45 ? 1.0 : clamp(1.0 - (rpmRatio - 0.45) * 0.72, 0.55, 1.0);
  }
  // Smooth bell curve peaking around 62% of redline.
  const x = rpmRatio;
  if (x < 0.15) return 0.55 + x * 1.4;
  if (x < 0.65) return 0.76 + ((x - 0.15) / 0.5) * 0.24;
  return Math.max(0.62, 1.0 - ((x - 0.65) / 0.35) * 0.34);
}

/** Pacejka-inspired simplified magic formula curve returning normalized friction force (-1..1). */
function pacejka(slip: number, stiffness: number, peak = 1.0): number {
  const B = stiffness;
  const C = 1.35;
  const D = peak;
  const E = 0.35;
  const Bx = B * slip;
  return D * Math.sin(C * Math.atan(Bx - E * (Bx - Math.atan(Bx))));
}

/**
 * Authoritative Rapier 3D WASM physics world paired with custom 4-wheel
 * raycast suspension, Pacejka tyre curves, torque/gearbox/drivetrain,
 * aerodynamic drag/downforce, ABS/TCS/ESC assists, and static world colliders.
 */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  readonly graph: RoadGraph;
  readonly vehicles = new Map<string, VehicleSimBody>();
  readonly npcs = new Map<string, NpcKinematicBody>();
  private staticBody: RAPIER.RigidBody | null = null;
  private disposed = false;
  private simTime = 0;
  private _lastStepMs = 0;
  wetness = 0; // 0..1 from weather system
  seasonGripMult = 1.0;

  // Reusable scratch vectors to avoid GC churn inside 60 Hz physics loop.
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _surfNorm = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _q = new THREE.Quaternion();
  private readonly _wheelLocal = new THREE.Vector3();
  private readonly _wheelWorld = new THREE.Vector3();
  private readonly _contactVel = new THREE.Vector3();
  private readonly _groundPoints: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  ];
  private readonly _surfNormals: THREE.Vector3[] = [
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 1, 0),
  ];
  private _stepSamplesMs: number[] = [];

  getStepProfile(): { meanMs: number; maxMs: number; p95Ms: number; sampleCount: number } {
    if (!this._stepSamplesMs.length) return { meanMs: 0, maxMs: 0, p95Ms: 0, sampleCount: 0 };
    const sorted = [...this._stepSamplesMs].sort((a, b) => a - b);
    const meanMs = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    return { meanMs, maxMs: sorted[sorted.length - 1], p95Ms, sampleCount: sorted.length };
  }

  /** Recovers a stuck, flipped, or submerged vehicle back onto the nearest valid road segment. */
  recoverVehicle(id: string): { x: number; y: number; z: number; roadName: string } | null {
    const v = this.vehicles.get(id);
    if (!v) return null;
    const hit = this.graph.nearestRoad(v.telemetry.pos.x, v.telemetry.pos.z, 6);
    if (!hit) return null;
    const heading = Math.atan2(hit.tangent.x, hit.tangent.z);
    this.resetVehicle(id, hit.point.x, hit.point.y, hit.point.z, heading, 0);
    return { x: hit.point.x, y: hit.point.y, z: hit.point.z, roadName: hit.segment.name };
  }

  constructor(graph: RoadGraph) {
    this.graph = graph;
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.integrationParameters.dt = 1 / 60;
  }

  get bodyCount(): number {
    return this.world.bodies.len();
  }

  get lastStepMs(): number {
    return this._lastStepMs;
  }

  addStaticColliders(colliders: StaticCollider[]) {
    // Attach all static environment colliders to ONE shared fixed RigidBody (instead of 2,500+ separate bodies!).
    if (!this.staticBody) {
      this.staticBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    }
    for (const c of colliders) {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z)) continue;
      let colDesc: RAPIER.ColliderDesc;
      if (c.r > 0) {
        if (!Number.isFinite(c.r) || !Number.isFinite(c.hy) || c.hy <= 0.01) continue;
        colDesc = RAPIER.ColliderDesc.cylinder(Math.max(0.05, c.hy), Math.max(0.05, c.r));
      } else {
        if (!Number.isFinite(c.hx) || !Number.isFinite(c.hy) || !Number.isFinite(c.hz)) continue;
        colDesc = RAPIER.ColliderDesc.cuboid(Math.max(0.08, c.hx), Math.max(0.08, c.hy), Math.max(0.08, c.hz));
      }
      colDesc.setTranslation(c.x, c.y, c.z).setRestitution(0.25).setFriction(0.5);
      if (c.ry && Number.isFinite(c.ry)) {
        this._q.setFromAxisAngle(this._worldUp, c.ry);
        colDesc.setRotation({ x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w });
      }
      this.world.createCollider(colDesc, this.staticBody);
    }
  }

  createNpcBody(id: string, hx = 0.95, hy = 0.6, hz = 2.25): NpcKinematicBody {
    this.removeNpcBody(id);
    const rb = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -100, 0).setEnabled(false)
    );
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setRestitution(0.3).setFriction(0.4),
      rb
    );
    const entry: NpcKinematicBody = { id, rigidBody: rb, collider: col, enabled: false };
    this.npcs.set(id, entry);
    return entry;
  }

  setNpcEnabled(id: string, enabled: boolean) {
    const n = this.npcs.get(id);
    if (!n || n.enabled === enabled) return;
    n.enabled = enabled;
    n.rigidBody.setEnabled(enabled);
  }

  setNpcPose(id: string, x: number, y: number, z: number, ry: number) {
    const n = this.npcs.get(id);
    if (!n) return;
    if (!n.enabled) {
      n.enabled = true;
      n.rigidBody.setEnabled(true);
    }
    this._q.setFromAxisAngle(this._worldUp, ry);
    n.rigidBody.setNextKinematicTranslation({ x, y: y + 0.65, z });
    n.rigidBody.setNextKinematicRotation({ x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w });
  }

  removeNpcBody(id: string) {
    const old = this.npcs.get(id);
    if (old) {
      this.world.removeRigidBody(old.rigidBody);
      this.npcs.delete(id);
    }
  }

  createVehicle(
    id: string,
    vehicleId: string,
    dims: number[],
    wheelMeta: { n: string; c: number[]; r: number }[],
    baseTopKmh: number,
    baseOffroad: number,
    specsOverride?: EffectiveSpecs,
    isPlayer = false
  ): VehicleSimBody {
    this.removeVehicle(id);
    const profile = VEHICLE_PROFILES[vehicleId] ?? VEHICLE_PROFILES.c4s;
    const specs = specsOverride ?? computeEffectiveSpecs(vehicleId, baseTopKmh, baseOffroad);

    const hw = Math.max(0.75, (dims[0] || 1.95) * 0.48);
    const hh = Math.max(0.38, (dims[1] || 1.25) * 0.34);
    const hl = Math.max(1.6, (dims[2] || 4.5) * 0.47);

    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.0, 0)
      .setLinearDamping(0.04)
      .setAngularDamping(0.55)
      .setCanSleep(false);

    const safeMass = Number.isFinite(specs.massKg) ? Math.max(400, specs.massKg) : 1400;
    const rb = this.world.createRigidBody(desc);
    if (isPlayer) rb.enableCcd(true);
    const colDesc = RAPIER.ColliderDesc.cuboid(hw, hh, hl)
      .setMass(safeMass)
      .setRestitution(0.18)
      .setFriction(0.35)
      .setTranslation(0, hh * 0.72, 0);
    const collider = this.world.createCollider(colDesc, rb);

    const fallbackWheels = [
      { n: 'FL', c: [0.8, 0.34, 1.3], r: 0.34 },
      { n: 'FR', c: [-0.8, 0.34, 1.3], r: 0.34 },
      { n: 'RL', c: [0.8, 0.34, -1.3], r: 0.34 },
      { n: 'RR', c: [-0.8, 0.34, -1.3], r: 0.34 },
    ];
    const wm = wheelMeta.length >= 4 ? wheelMeta : fallbackWheels;
    const orderRank = (n: string) => (n === 'FL' ? 0 : n === 'FR' ? 1 : n === 'RL' ? 2 : 3);
    const orderedWm = [...wm.slice(0, 4)].sort((a, b) => orderRank(a.n) - orderRank(b.n));
    const wheels: WheelState[] = orderedWm.map((w) => {
      const cx = Array.isArray(w.c) && Number.isFinite(w.c[0]) ? w.c[0] : 0.8;
      const cy = Array.isArray(w.c) && Number.isFinite(w.c[1]) ? w.c[1] : 0.34;
      const cz = Array.isArray(w.c) && Number.isFinite(w.c[2]) ? w.c[2] : 1.3;
      const wr = Number.isFinite(w.r) && w.r > 0.15 ? w.r : 0.34;
      return {
        localPos: new THREE.Vector3(cx, cy + 0.08, cz),
        worldPos: new THREE.Vector3(),
        radius: Math.max(0.2, wr),
        front: w.n.startsWith('F'),
        compression: 0.04,
        restCompression: (safeMass * GRAVITY * 0.25) / Math.max(1000, specs.springRate),
        groundY: 0,
        grounded: true,
        slipRatio: 0,
        slipAngle: 0,
        loadN: (safeMass * GRAVITY) / 4,
        spinAngle: 0,
        spinOmega: 0,
        surface: 'asphalt',
      };
    });

    const avgR = wheels.reduce((s, w) => s + w.radius, 0) / 4;
    const avgLocalY = wheels.reduce((s, w) => s + w.localPos.y, 0) / 4;
    const restLen = profile.suspensionTravel + 0.28 + clamp(specs.rideHeight, -0.06, 0.08);
    const restComp = (safeMass * GRAVITY * 0.25) / Math.max(1000, specs.springRate);
    const equilibriumY = Math.max(0.06, restLen - restComp - avgLocalY + avgR * 0.65);

    const sim: VehicleSimBody = {
      id,
      vehicleId,
      rigidBody: rb,
      collider,
      specs: { ...specs, massKg: safeMass, gearRatios: specs.gearRatios.length ? specs.gearRatios : [3.5, 2.2, 1.5, 1.15, 0.92, 0.78] },
      profile,
      halfWidth: hw,
      halfHeight: hh,
      halfLength: hl,
      equilibriumY,
      health: 100,
      isPlayer,
      privateShiftCooldown: 0,
      lastVel: new THREE.Vector3(),
      lastImpactTime: -1,
      jumpStart: null,
      telemetry: {
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        prevQuat: new THREE.Quaternion(),
        vel: new THREE.Vector3(),
        speedMs: 0,
        forwardSpeedMs: 0,
        lateralSpeedMs: 0,
        heading: 0,
        yawRate: 0,
        steerAngle: 0,
        rpm: profile.idleRpm || 900,
        redline: profile.redlineRpm,
        gear: 1,
        boost: 0,
        pitchOffset: 0,
        rollOffset: 0,
        surface: 'asphalt',
        absActive: false,
        tcsActive: false,
        escActive: false,
        airborne: false,
        airTime: 0,
        jumpDistance: 0,
        lastJumpDistance: 0,
        skidIntensity: 0,
        shiftEvent: 0,
        wheels,
      },
    };
    this.vehicles.set(id, sim);
    return sim;
  }

  updateVehicleSpecs(id: string, specs: EffectiveSpecs) {
    const v = this.vehicles.get(id);
    if (!v) return;
    const safeMass = Number.isFinite(specs.massKg) ? Math.max(400, specs.massKg) : v.specs.massKg;
    const safeRatios = specs.gearRatios.length ? specs.gearRatios : v.specs.gearRatios;
    v.specs = { ...specs, massKg: safeMass, gearRatios: safeRatios };
    v.collider.setMass(safeMass);
    v.telemetry.gear = clamp(v.telemetry.gear, -1, safeRatios.length);
    const avgR = v.telemetry.wheels.reduce((s, w) => s + w.radius, 0) / 4;
    const avgLocalY = v.telemetry.wheels.reduce((s, w) => s + w.localPos.y, 0) / 4;
    const restLen = v.profile.suspensionTravel + 0.28 + clamp(specs.rideHeight, -0.06, 0.08);
    const restComp = (safeMass * GRAVITY * 0.25) / Math.max(1000, specs.springRate);
    v.equilibriumY = Math.max(0.06, restLen - restComp - avgLocalY + avgR * 0.65);
    for (const w of v.telemetry.wheels) w.restCompression = restComp;
  }

  removeVehicle(id: string) {
    const v = this.vehicles.get(id);
    if (v) {
      this.world.removeRigidBody(v.rigidBody);
      this.vehicles.delete(id);
    }
  }

  resetVehicle(id: string, x: number, y: number, z: number, heading: number, initialSpeed = 0) {
    const v = this.vehicles.get(id);
    if (!v) return;
    const ground = this.graph.heightAt(x, z);
    const py = Math.max(y, ground) + v.equilibriumY;
    this._q.setFromAxisAngle(this._worldUp, heading);
    v.rigidBody.setTranslation({ x, y: py, z }, true);
    v.rigidBody.setRotation({ x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w }, true);
    const vx = Math.sin(heading) * initialSpeed;
    const vz = Math.cos(heading) * initialSpeed;
    v.rigidBody.setLinvel({ x: vx, y: 0, z: vz }, true);
    v.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.rigidBody.resetForces(true);
    v.rigidBody.resetTorques(true);
    v.lastVel.set(vx, 0, vz);
    v.lastImpactTime = -1;
    v.privateShiftCooldown = 0;
    v.jumpStart = null;
    const t = v.telemetry;
    t.pos.set(x, py, z);
    t.prevPos.set(x, py, z);
    t.quat.copy(this._q);
    t.prevQuat.copy(this._q);
    t.vel.set(vx, 0, vz);
    t.speedMs = Math.abs(initialSpeed);
    t.forwardSpeedMs = initialSpeed;
    t.lateralSpeedMs = 0;
    t.heading = heading;
    t.yawRate = 0;
    t.gear = 1;
    t.rpm = v.profile.idleRpm || 900;
    t.boost = 0;
    t.steerAngle = 0;
    t.pitchOffset = 0;
    t.rollOffset = 0;
    t.absActive = false;
    t.tcsActive = false;
    t.escActive = false;
    t.skidIntensity = 0;
    t.shiftEvent = 0;
    t.airborne = false;
    t.airTime = 0;
    t.jumpDistance = 0;
    t.lastJumpDistance = 0;
    for (const w of t.wheels) {
      w.groundY = ground;
      w.grounded = true;
      w.compression = w.restCompression;
      w.slipRatio = 0;
      w.slipAngle = 0;
      w.spinOmega = initialSpeed / w.radius;
    }
  }

  step(
    rawDt: number,
    inputs: Map<string, ControlInput>,
    assists: DrivingAssists,
    lockedIds?: Set<string>,
    onImpact?: (vehId: string, event: ImpactEvent) => void
  ): void {
    if (this.disposed || !Number.isFinite(rawDt) || rawDt <= 0) return;
    const dt = Math.min(0.05, rawDt);
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.simTime += dt;

    for (const v of this.vehicles.values()) {
      const inp = inputs.get(v.id) ?? { throttle: 0, brake: 0, steer: 0, handbrake: false };
      const locked = lockedIds?.has(v.id) ?? false;
      this.applyVehicleForces(v, inp, assists, locked, dt);
    }

    this.world.integrationParameters.dt = dt;
    this.world.step();

    // Sync post-step telemetry & detect real collision impulses (horizontal + hard vertical landings).
    for (const v of this.vehicles.values()) {
      const tr = v.rigidBody.translation();
      const rt = v.rigidBody.rotation();
      let lv = v.rigidBody.linvel();
      const av = v.rigidBody.angvel();
      const t = v.telemetry;

      // Guard against NaN poisoning from extreme numerical spikes.
      if (!Number.isFinite(tr.x) || !Number.isFinite(tr.y) || !Number.isFinite(tr.z) || !Number.isFinite(lv.x)) {
        this.recoverVehicle(v.id);
        continue;
      }

      t.prevPos.copy(t.pos);
      t.prevQuat.copy(t.quat);
      t.pos.set(tr.x, tr.y, tr.z);
      t.quat.set(rt.x, rt.y, rt.z, rt.w);

      // World boundary containment: reflect ONLY the violating axis and update local vel immediately!
      let bouncedWall = false;
      let bx = t.pos.x, bz = t.pos.z, bvx = lv.x, bvz = lv.z;
      if (Math.abs(bx) > 1140) {
        bx = clamp(bx, -1140, 1140);
        bvx = -lv.x * 0.35;
        bouncedWall = true;
      }
      if (Math.abs(bz) > 1140) {
        bz = clamp(bz, -1140, 1140);
        bvz = -lv.z * 0.35;
        bouncedWall = true;
      }
      if (bouncedWall) {
        v.rigidBody.setTranslation({ x: bx, y: t.pos.y, z: bz }, true);
        v.rigidBody.setLinvel({ x: bvx, y: lv.y, z: bvz }, true);
        t.pos.set(bx, t.pos.y, bz);
        lv = { x: bvx, y: lv.y, z: bvz };
      }

      t.vel.set(lv.x, lv.y, lv.z);
      t.speedMs = t.vel.length();

      // Compute horizontal + heavy vertical delta-V against previous velocity using deterministic simTime!
      const dvx = lv.x - v.lastVel.x;
      const dvy = Math.max(0, lv.y - v.lastVel.y - 1.5);
      const dvz = lv.z - v.lastVel.z;
      const dv = Math.hypot(dvx, dvy * 0.75, dvz);
      if (dv > 3.6 && this.simTime - v.lastImpactTime > 0.22 && !bouncedWall) {
        v.lastImpactTime = this.simTime;
        const severity = clamp((dv - 3.6) / 28, 0.06, 1.0);
        const normal = this._v1.set(dvx, dvy, dvz).normalize();
        // Clamp impact contact onto actual chassis box instead of projecting side hits outside doors!
        const localN = this._v3.copy(normal).applyQuaternion(this._q.copy(t.quat).invert());
        const cx = clamp(-localN.x * v.halfWidth * 1.1, -v.halfWidth, v.halfWidth);
        const cz = clamp(-localN.z * v.halfLength * 1.1, -v.halfLength, v.halfLength);
        const contact = this._v2.set(cx, 0.52, cz).applyQuaternion(t.quat).add(t.pos);
        if (v.isPlayer && !assists.cosmeticDamageOnly) {
          v.health = Math.max(0, v.health - severity * 28);
        }
        if (onImpact) {
          onImpact(v.id, { point: contact.clone(), normal: normal.clone(), severity, impactSpeed: dv });
        }
      }
      v.lastVel.copy(t.vel);

      this._fwd.set(0, 0, 1).applyQuaternion(t.quat);
      t.heading = Math.atan2(this._fwd.x, this._fwd.z);
      t.yawRate = av.y;
      t.forwardSpeedMs = t.vel.dot(this._fwd);
      this._right.set(-this._fwd.z, 0, this._fwd.x);
      t.lateralSpeedMs = t.vel.dot(this._right);

      // Update wheel spin angles.
      const isLocked = lockedIds?.has(v.id) ?? false;
      for (const w of t.wheels) {
        const targetOmega = t.forwardSpeedMs / w.radius;
        if (!isLocked && Math.abs(t.forwardSpeedMs) > 0.2) {
          w.spinOmega += (targetOmega - w.spinOmega) * Math.min(1, dt * 14);
        } else {
          w.spinOmega *= Math.exp(-8 * dt);
        }
        w.spinAngle += w.spinOmega * dt;
      }

      // Track Danger Sign air time & jump distance (trigger airborne at any speed when all 4 wheels leave ground!).
      const anyGrounded = t.wheels.some((w) => w.grounded);
      if (!anyGrounded) {
        if (!t.airborne) {
          t.airborne = true;
          t.airTime = 0;
          v.jumpStart = t.pos.clone();
        }
        t.airTime += dt;
        if (v.jumpStart) t.jumpDistance = Math.hypot(t.pos.x - v.jumpStart.x, t.pos.z - v.jumpStart.z);
      } else if (t.airborne) {
        if (t.airTime > 0.35 && t.jumpDistance > 4) {
          t.lastJumpDistance = t.jumpDistance;
        }
        t.airborne = false;
        t.airTime = 0;
        t.jumpDistance = 0;
        v.jumpStart = null;
      }

      if (t.shiftEvent > 0) t.shiftEvent = Math.max(0, t.shiftEvent - dt);
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._lastStepMs = t1 - t0;
    this._stepSamplesMs.push(this._lastStepMs);
    if (this._stepSamplesMs.length > 180) this._stepSamplesMs.shift();
  }

  private applyVehicleForces(
    v: VehicleSimBody,
    inp: ControlInput,
    assists: DrivingAssists,
    locked: boolean,
    dt: number
  ) {
    const rb = v.rigidBody;
    rb.resetForces(true);
    rb.resetTorques(true);

    const tr = rb.translation();
    const rt = rb.rotation();
    const lv = rb.linvel();
    const av = rb.angvel();
    const t = v.telemetry;

    this._q.set(rt.x, rt.y, rt.z, rt.w);
    this._fwd.set(0, 0, 1).applyQuaternion(this._q).normalize();
    this._up.set(0, 1, 0).applyQuaternion(this._q).normalize();
    this._right.set(1, 0, 0).applyQuaternion(this._q).normalize(); // local +X is left in car GLB convention
    // Car forward = +Z, up = +Y, local +X = left, so right = -X.
    const fwd = this._fwd;
    const up = this._up;
    const left = this._right;
    const vel = this._v1.set(lv.x, lv.y, lv.z);
    const vf = vel.dot(fwd);
    const speed = vel.length();

    const mass = v.specs.massKg;
    const prof = v.profile;
    const damageFactor = assists.cosmeticDamageOnly ? 1.0 : 0.62 + 0.38 * (v.health / 100);

    // Speed-sensitive steering angle with smooth damping & optional assist.
    const maxSteer = 0.54 / (1 + Math.abs(vf) / 26);
    const steerTarget = clamp(inp.steer, -1, 1) * maxSteer;
    const steerRate = inp.steer !== 0 ? 7.5 : 10.5;
    t.steerAngle += (steerTarget - t.steerAngle) * (1 - Math.exp(-steerRate * dt));

    // Gearbox (Automatic or Manual — ALWAYS automatic for AI rivals so they never lock in 1st gear!).
    v.privateShiftCooldown = Math.max(0, v.privateShiftCooldown - dt);
    const ratios = v.specs.gearRatios;
    // Use rear wheel radius on RWD/AWD staggered fitments for accurate engine RPM!
    const wheelR = (prof.drivetrain === 'FWD' ? t.wheels[0]?.radius : t.wheels[2]?.radius) ?? 0.34;
    const speedRpm = (gearIdx: number) => {
      const r = gearIdx > 0 ? ratios[gearIdx - 1] * v.specs.finalDrive : ratios[0] * v.specs.finalDrive;
      return (Math.abs(vf) / Math.max(0.25, wheelR)) * (60 / (Math.PI * 2)) * r;
    };

    const isManual = v.isPlayer && assists.transmission === 'manual';
    if (isManual && !locked) {
      if (inp.shiftUp && v.privateShiftCooldown <= 0 && t.gear < ratios.length) {
        t.gear = t.gear + 1; // supports -1 -> 0 (N) -> 1 -> ...
        t.shiftEvent = 0.16;
        v.privateShiftCooldown = 0.2;
      }
      if (inp.shiftDown && v.privateShiftCooldown <= 0 && t.gear > -1) {
        t.gear = t.gear - 1;
        t.shiftEvent = 0.14;
        v.privateShiftCooldown = 0.2;
      }
    } else if (!locked) {
      if (inp.brake > 0.2 && vf < 0.8 && inp.throttle < 0.1) {
        t.gear = -1;
      } else if (t.gear <= 0 && inp.throttle > 0.1 && vf > -1.0) {
        t.gear = 1;
      } else if (t.gear > 0 && v.privateShiftCooldown <= 0) {
        const curRpm = speedRpm(t.gear);
        if (curRpm > prof.redlineRpm * 0.92 && t.gear < ratios.length && inp.throttle > 0.1) {
          t.gear++;
          t.shiftEvent = 0.16;
          v.privateShiftCooldown = 0.22;
        } else if (t.gear > 1 && speedRpm(t.gear - 1) < prof.redlineRpm * 0.72 && curRpm < prof.redlineRpm * 0.44) {
          t.gear--;
          v.privateShiftCooldown = 0.18;
        }
      }
    }

    const activeRatio = t.gear > 0 ? ratios[t.gear - 1] * v.specs.finalDrive : ratios[0] * v.specs.finalDrive * 1.1;
    const rawRpm = locked || t.gear === 0
      ? (prof.idleRpm || 900) + inp.throttle * (prof.redlineRpm * 0.72 - (prof.idleRpm || 900))
      : Math.max(prof.idleRpm || 900, speedRpm(Math.max(1, Math.abs(t.gear))) + (inp.throttle > 0 && Math.abs(vf) < 4 ? inp.throttle * 1800 : 0));
    t.rpm += (Math.min(prof.redlineRpm, rawRpm) - t.rpm) * (1 - Math.exp(-12 * dt));

    // Forced induction boost spool (laggy turbo vs instant supercharger).
    const wantBoost = v.specs.boostBar > 0 && inp.throttle > 0.25 && t.rpm > prof.redlineRpm * 0.28
      ? clamp((t.rpm - prof.redlineRpm * 0.25) / (prof.redlineRpm * 0.55), 0, 1) * inp.throttle
      : 0;
    const spoolRate = prof.induction === 'Supercharged' ? 14 : 4.2;
    t.boost += (wantBoost - t.boost) * (1 - Math.exp(-spoolRate * dt));

    const rpmRatio = clamp(t.rpm / Math.max(1, prof.redlineRpm), 0, 1);
    const engineTorque = v.specs.torqueNm * engineTorqueCurve(rpmRatio, prof.engine === 'EV') * damageFactor * (1 + t.boost * 0.16);

    // Aerodynamic drag & downforce at chassis center.
    const aeroDragN = 0.5 * AIR_DENSITY * v.specs.aeroDrag * prof.frontalArea * speed * speed;
    if (speed > 0.2) {
      rb.addForce(
        { x: (-vel.x / speed) * aeroDragN, y: (-vel.y / speed) * aeroDragN, z: (-vel.z / speed) * aeroDragN },
        true
      );
    }
    const downforceN = 0.5 * AIR_DENSITY * v.specs.aeroDownforce * prof.frontalArea * vf * vf;
    rb.addForce({ x: -up.x * downforceN, y: -up.y * downforceN, z: -up.z * downforceN }, true);

    // Independent 4-wheel suspension + anti-roll bar + Pacejka tyre friction circle!
    const restLen = prof.suspensionTravel + 0.28 + clamp(v.specs.rideHeight, -0.06, 0.08);
    const compressions: number[] = [0, 0, 0, 0];
    const normalLoads: number[] = [0, 0, 0, 0];
    let groundedCount = 0;
    let dominantSurface: SurfaceType = 'asphalt';
    let maxSkid = 0;
    let absTrig = false;
    let tcsTrig = false;

    // Real clutch engagement slip during launch/gear changes so torque transfers smoothly.
    const clutchFactor = t.shiftEvent > 0.08 ? 0.35 : Math.abs(vf) < 3.5 && inp.throttle > 0.1 ? 0.85 : 1.0;
    const topSpeedMs = v.specs.topSpeedKmh / 3.6;
    const speedFade = clamp((topSpeedMs + 4 - vf) / 6, 0, 1);
    const totalDriveTorque = locked || t.gear === 0
      ? 0
      : t.gear > 0 && inp.throttle > 0 && vf > -1.0
        ? engineTorque * activeRatio * inp.throttle * 0.92 * clutchFactor * speedFade
        : t.gear < 0 && (isManual ? inp.throttle > 0 : inp.brake > 0) && vf > -14
          ? -engineTorque * activeRatio * (isManual ? inp.throttle : inp.brake) * 0.42
          : 0;

    // First pass: sample ground height & compute spring-damper compression for all 4 wheels.
    for (let i = 0; i < 4; i++) {
      const w = t.wheels[i];
      this._wheelLocal.copy(w.localPos);
      this._wheelWorld.copy(this._wheelLocal).applyQuaternion(this._q).add(this._v2.set(tr.x, tr.y, tr.z));
      w.worldPos.copy(this._wheelWorld);

      const sample = this.graph.heightAndSurfaceAt(this._wheelWorld.x, this._wheelWorld.z);
      w.groundY = sample.y;
      w.restCompression = (mass * GRAVITY * 0.25) / Math.max(1000, v.specs.springRate);
      const wheelBottomDist = this._wheelWorld.y - sample.y - w.radius * 0.65;
      const comp = restLen - wheelBottomDist;
      this._groundPoints[i].set(this._wheelWorld.x, sample.y, this._wheelWorld.z);
      if (sample.road) {
        this._surfNormals[i].copy(sample.road.normal);
      } else {
        this._surfNormals[i].set(0, 1, 0);
      }
      w.surface = sample.surface;

      if (comp > 0) {
        groundedCount++;
        w.grounded = true;
        compressions[i] = clamp(comp, 0, restLen + 0.14);
        const velAtPt = rb.velocityAtPoint({ x: this._wheelWorld.x, y: this._wheelWorld.y, z: this._wheelWorld.z });
        const compVel = -(velAtPt.x * up.x + velAtPt.y * up.y + velAtPt.z * up.z);
        const springF = compressions[i] * v.specs.springRate;
        const damperF = compVel * v.specs.damping;
        normalLoads[i] = clamp(springF + damperF, 0, mass * GRAVITY * 2.8);
        w.compression = compressions[i];
        dominantSurface = sample.surface;
      } else {
        w.grounded = false;
        w.compression = 0;
        normalLoads[i] = 0;
      }
    }

    // Anti-roll bars balance left/right suspension loads per axle WITHOUT injecting net upward force!
    const maxCornerLoad = mass * GRAVITY * 2.8;
    if (t.wheels[0].grounded && t.wheels[1].grounded) {
      const rawArbF = (compressions[0] - compressions[1]) * 18000 * v.specs.antiRollFront;
      const arbF = clamp(rawArbF, -normalLoads[0], normalLoads[1]);
      const clampedF = clamp(arbF, -(maxCornerLoad - normalLoads[1]), maxCornerLoad - normalLoads[0]);
      normalLoads[0] += clampedF;
      normalLoads[1] -= clampedF;
    }
    if (t.wheels[2].grounded && t.wheels[3].grounded) {
      const rawArbR = (compressions[2] - compressions[3]) * 18000 * v.specs.antiRollRear;
      const arbR = clamp(rawArbR, -normalLoads[2], normalLoads[3]);
      const clampedR = clamp(arbR, -(maxCornerLoad - normalLoads[3]), maxCornerLoad - normalLoads[2]);
      normalLoads[2] += clampedR;
      normalLoads[3] -= clampedR;
    }

    // Second pass: apply suspension + slope-tangent tyre forces at each wheel contact.
    const driveSplitFront = prof.drivetrain === 'FWD' ? 1 : prof.drivetrain === 'RWD' ? 0 : prof.awdFrontBias;
    const maxBrakeForce = mass * GRAVITY * 1.45 * v.specs.brakingPower;

    for (let i = 0; i < 4; i++) {
      const w = t.wheels[i];
      w.loadN = normalLoads[i];
      if (!w.grounded || normalLoads[i] <= 1) continue;

      const gp = this._groundPoints[i];
      const sn = this._surfNormals[i];
      const applyPt = { x: w.worldPos.x, y: tr.y + v.halfHeight * 0.25, z: w.worldPos.z };
      rb.addForceAtPoint(
        { x: up.x * normalLoads[i], y: up.y * normalLoads[i], z: up.z * normalLoads[i] },
        { x: gp.x, y: tr.y, z: gp.z },
        true
      );

      // Compute slope-tangent wheel heading axes (full 3D unit vectors so uphill/downhill force never shrinks!).
      const steer = w.front ? t.steerAngle : 0;
      const cosS = Math.cos(steer);
      const sinS = Math.sin(steer);
      this._surfNorm.copy(sn);
      // Forward tangent projected onto surface plane.
      let wfX = fwd.x * cosS + left.x * sinS;
      let wfY = fwd.y * cosS + left.y * sinS;
      let wfZ = fwd.z * cosS + left.z * sinS;
      const dotFN = wfX * sn.x + wfY * sn.y + wfZ * sn.z;
      wfX -= sn.x * dotFN; wfY -= sn.y * dotFN; wfZ -= sn.z * dotFN;
      const wfLen = Math.hypot(wfX, wfY, wfZ) || 1;
      wfX /= wfLen; wfY /= wfLen; wfZ /= wfLen;

      let wlX = left.x * cosS - fwd.x * sinS;
      let wlY = left.y * cosS - fwd.y * sinS;
      let wlZ = left.z * cosS - fwd.z * sinS;
      const dotLN = wlX * sn.x + wlY * sn.y + wlZ * sn.z;
      wlX -= sn.x * dotLN; wlY -= sn.y * dotLN; wlZ -= sn.z * dotLN;
      const wlLen = Math.hypot(wlX, wlY, wlZ) || 1;
      wlX /= wlLen; wlY /= wlLen; wlZ /= wlLen;

      const ptV = rb.velocityAtPoint({ x: w.worldPos.x, y: w.worldPos.y, z: w.worldPos.z });
      this._contactVel.set(ptV.x, ptV.y, ptV.z);
      const vLong = this._contactVel.x * wfX + this._contactVel.y * wfY + this._contactVel.z * wfZ;
      const vLat = this._contactVel.x * wlX + this._contactVel.y * wlY + this._contactVel.z * wlZ;

      // Effective surface friction (blends wet asphalt, off-road rating, season ice/snow).
      let baseMu = ROAD_SURFACE_FRICTION[w.surface];
      if (w.surface === 'asphalt' && this.wetness > 0.05) {
        baseMu *= 1 - this.wetness * 0.28;
      }
      if (w.surface === 'gravel' || w.surface === 'dirt' || w.surface === 'grass' || w.surface === 'sand' || w.surface === 'snow') {
        baseMu *= 0.72 + v.specs.offroadRating * 0.55;
      }
      const mu = v.specs.gripMu * baseMu * this.seasonGripMult;
      const fz = normalLoads[i] + downforceN * 0.25;
      const maxGripN = mu * fz;

      // Longitudinal force: engine drive with real LSD torque biasing + brakes + handbrake + rolling resistance.
      const axleShare = w.front ? driveSplitFront : 1 - driveSplitFront;
      const peerIdx = i % 2 === 0 ? i + 1 : i - 1;
      const axleLoadSum = Math.max(1, normalLoads[i] + normalLoads[peerIdx]);
      const openShare = 0.5;
      const lockedShare = normalLoads[i] / axleLoadSum;
      const wheelDiffShare = openShare + (lockedShare - openShare) * v.specs.diffLock;
      let fLong = (totalDriveTorque * axleShare * wheelDiffShare) / w.radius;

      // Engine braking off-throttle.
      if (inp.throttle < 0.05 && inp.brake < 0.05 && !locked && Math.abs(vLong) > 0.4) {
        fLong -= Math.sign(vLong) * (160 + 0.45 * vLong * vLong * 0.1);
      }

      // Service brakes with balance & optional ABS (works in BOTH forward and reverse!).
      if (locked) {
        fLong = -clamp(vLong * mass * 4, -maxGripN, maxGripN);
      } else {
        const brakeShare = w.front ? v.specs.brakeBalance * 0.5 : (1 - v.specs.brakeBalance) * 0.5;
        const brakingFwd = inp.brake > 0 && vLong > 0.6;
        const brakingRev = (isManual ? inp.brake > 0 : inp.throttle > 0) && vLong < -0.6;
        if (brakingFwd || brakingRev) {
          const pedal = brakingFwd ? inp.brake : isManual ? inp.brake : inp.throttle;
          let bf = pedal * maxBrakeForce * brakeShare;
          if (assists.abs && bf > maxGripN * 0.92) {
            bf = maxGripN * 0.92;
            absTrig = true;
          }
          fLong += brakingFwd ? -bf : bf;
        }
      }

      // Handbrake locks rear wheels strongly for drifting!
      let latScale = 1.0;
      if (inp.handbrake && !w.front) {
        fLong -= Math.sign(vLong) * Math.min(Math.abs(vLong) * mass * 1.8, maxGripN * 0.85);
        latScale = 0.28;
      }

      // TCS caps wheelspin longitudinal force.
      if (assists.tcs && inp.throttle > 0.1 && Math.abs(fLong) > maxGripN * 0.94 && !inp.handbrake) {
        fLong = Math.sign(fLong) * maxGripN * 0.94;
        tcsTrig = true;
      }

      // Lateral slip angle & Pacejka lateral force.
      const slipAngle = Math.atan2(vLat, Math.max(Math.abs(vLong), 2.5));
      w.slipAngle = slipAngle;
      w.slipRatio = maxGripN > 1 ? fLong / maxGripN : 0;

      const latStiff = Math.abs(vLong) < 2.5 ? 11.0 : w.front ? 6.8 : 6.4 + v.specs.diffLock * 1.2;
      let fLat = -pacejka(slipAngle, latStiff, 1.0) * maxGripN * latScale;
      if (Math.abs(vLong) < 1.2) {
        fLat = clamp(-vLat * mass * 2.5, -maxGripN, maxGripN);
      }

      // Combined friction circle clamps (Fx, Fy) within mu * Fz!
      const mag = Math.hypot(fLong, fLat);
      if (mag > maxGripN && mag > 1e-3) {
        const s = maxGripN / mag;
        fLong *= s;
        fLat *= s;
        maxSkid = Math.max(maxSkid, clamp((mag / maxGripN - 1) * 0.9 + Math.abs(slipAngle) * 0.7, 0, 1));
      } else if (Math.abs(slipAngle) > 0.22 && speed > 8) {
        maxSkid = Math.max(maxSkid, clamp((Math.abs(slipAngle) - 0.2) * 1.8, 0, 1));
      }

      const fx = wfX * fLong + wlX * fLat;
      const fy = wfY * fLong + wlY * fLat;
      const fzW = wfZ * fLong + wlZ * fLat;
      rb.addForceAtPoint({ x: fx, y: fy, z: fzW }, applyPt, true);
    }

    // ESC (Electronic Stability Control): gently damps excessive unintended yaw spin!
    let escTrig = false;
    if (assists.esc && groundedCount >= 3 && !inp.handbrake && speed > 10) {
      const desiredYaw = (vf / Math.max(2.2, v.halfLength * 1.25)) * Math.tan(t.steerAngle);
      const yawErr = av.y - desiredYaw;
      if (Math.abs(yawErr) > 0.45) {
        rb.addTorque({ x: 0, y: clamp(-yawErr * mass * 2.8, -mass * 12, mass * 12), z: 0 }, true);
        escTrig = true;
      }
    }

    // Upright chassis restoring torque with upside-down singularity recovery!
    if (groundedCount >= 1 || up.y < 0.85) {
      const restore = up.y < 0.35 ? 18 : 6.5;
      if (up.y < -0.95) {
        // Dead upside down: cross(up, worldUp) == 0, so nudge gently along local roll axis!
        rb.addTorque({ x: 0, y: 0, z: mass * restore * 0.6 }, true);
      } else {
        this._v3.crossVectors(up, this._worldUp);
        const torqueX = this._v3.x * mass * restore;
        const torqueZ = this._v3.z * mass * restore;
        rb.addTorque({ x: torqueX - av.x * mass * 1.8, y: -av.y * mass * 0.12, z: torqueZ - av.z * mass * 2.1 }, true);
      }
    }

    // Safety ground-floor prevention (below slammed ride-height equilibrium so low supercars never fight the clamp!).
    const centerSample = this.graph.heightAndSurfaceAt(tr.x, tr.z);
    const minCenterY = centerSample.y + 0.02;
    if (tr.y < minCenterY) {
      rb.setTranslation({ x: tr.x, y: minCenterY + 0.02, z: tr.z }, true);
      if (lv.y < 0) rb.setLinvel({ x: lv.x, y: Math.max(0, -lv.y * 0.12), z: lv.z }, true);
    }

    t.surface = dominantSurface;
    t.absActive = absTrig;
    t.tcsActive = tcsTrig;
    t.escActive = escTrig;
    t.skidIntensity = inp.handbrake && speed > 5 ? Math.max(0.7, maxSkid) : maxSkid;
    t.pitchOffset = clamp(-inp.throttle * 0.014 + inp.brake * 0.02, -0.032, 0.032);
    t.rollOffset = clamp(av.y * vf * 0.0014, -0.045, 0.045);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.vehicles.clear();
    this.npcs.clear();
    this.staticBody = null;
    this.world.free();
  }
}
