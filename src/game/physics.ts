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
  telemetry: VehicleTelemetry;
  health: number; // 0..100
  isPlayer: boolean;
  privateShiftCooldown: number;
  lastVel: THREE.Vector3;
  lastImpactMs: number;
  jumpStart: THREE.Vector3 | null;
}

export interface NpcKinematicBody {
  id: string;
  rigidBody: RAPIER.RigidBody;
  collider: RAPIER.Collider;
}

const clamp = THREE.MathUtils.clamp;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

let rapierInitPromise: Promise<void> | null = null;
export function ensureRapier(): Promise<void> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init().then(() => undefined);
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
  private staticHandles: number[] = [];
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
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _q = new THREE.Quaternion();
  private readonly _wheelLocal = new THREE.Vector3();
  private readonly _wheelWorld = new THREE.Vector3();
  private readonly _contactVel = new THREE.Vector3();
  private readonly _impacts: ImpactEvent[] = [];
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
    for (const c of colliders) {
      const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, c.y, c.z);
      if (c.ry) {
        this._q.setFromAxisAngle(this._up.set(0, 1, 0), c.ry);
        desc.setRotation({ x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w });
      }
      const rb = this.world.createRigidBody(desc);
      const colDesc = c.r > 0
        ? RAPIER.ColliderDesc.cylinder(c.hy, c.r)
        : RAPIER.ColliderDesc.cuboid(Math.max(0.1, c.hx), Math.max(0.1, c.hy), Math.max(0.1, c.hz));
      colDesc.setRestitution(0.25).setFriction(0.5);
      this.world.createCollider(colDesc, rb);
      this.staticHandles.push(rb.handle);
    }
  }

  createNpcBody(id: string, hx = 0.95, hy = 0.6, hz = 2.25): NpcKinematicBody {
    this.removeNpcBody(id);
    const rb = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setRestitution(0.3).setFriction(0.4),
      rb
    );
    const entry: NpcKinematicBody = { id, rigidBody: rb, collider: col };
    this.npcs.set(id, entry);
    return entry;
  }

  setNpcPose(id: string, x: number, y: number, z: number, ry: number) {
    const n = this.npcs.get(id);
    if (!n) return;
    this._q.setFromAxisAngle(this._up.set(0, 1, 0), ry);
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

    const rb = this.world.createRigidBody(desc);
    if (isPlayer) rb.enableCcd(true);
    const colDesc = RAPIER.ColliderDesc.cuboid(hw, hh, hl)
      .setMass(specs.massKg)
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
    const wheels: WheelState[] = wm.slice(0, 4).map((w) => ({
      localPos: new THREE.Vector3(w.c[0], w.c[1] + 0.08, w.c[2]),
      worldPos: new THREE.Vector3(),
      radius: Math.max(0.24, w.r || 0.34),
      front: w.n.startsWith('F'),
      compression: 0.04,
      restCompression: 0.06,
      groundY: 0,
      grounded: true,
      slipRatio: 0,
      slipAngle: 0,
      loadN: (specs.massKg * GRAVITY) / 4,
      spinAngle: 0,
      spinOmega: 0,
      surface: 'asphalt',
    }));

    const sim: VehicleSimBody = {
      id,
      vehicleId,
      rigidBody: rb,
      collider,
      specs,
      profile,
      halfWidth: hw,
      halfHeight: hh,
      halfLength: hl,
      health: 100,
      isPlayer,
      privateShiftCooldown: 0,
      lastVel: new THREE.Vector3(),
      lastImpactMs: 0,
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
    v.specs = specs;
    v.collider.setMass(specs.massKg);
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
    const py = Math.max(y, ground) + 0.14;
    this._q.setFromAxisAngle(this._up.set(0, 1, 0), heading);
    v.rigidBody.setTranslation({ x, y: py, z }, true);
    v.rigidBody.setRotation({ x: this._q.x, y: this._q.y, z: this._q.z, w: this._q.w }, true);
    const vx = Math.sin(heading) * initialSpeed;
    const vz = Math.cos(heading) * initialSpeed;
    v.rigidBody.setLinvel({ x: vx, y: 0, z: vz }, true);
    v.rigidBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.rigidBody.resetForces(true);
    v.lastVel.set(vx, 0, vz);
    v.jumpStart = null;
    v.telemetry.pos.set(x, py, z);
    v.telemetry.prevPos.set(x, py, z);
    v.telemetry.quat.copy(this._q);
    v.telemetry.prevQuat.copy(this._q);
    v.telemetry.vel.set(vx, 0, vz);
    v.telemetry.heading = heading;
    v.telemetry.gear = 1;
    v.telemetry.rpm = v.profile.idleRpm || 900;
    v.telemetry.steerAngle = 0;
    v.telemetry.airborne = false;
    v.telemetry.airTime = 0;
    v.telemetry.jumpDistance = 0;
  }

  step(
    dt: number,
    inputs: Map<string, ControlInput>,
    assists: DrivingAssists,
    lockedIds?: Set<string>,
    onImpact?: (vehId: string, event: ImpactEvent) => void
  ): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._impacts.length = 0;

    for (const v of this.vehicles.values()) {
      const inp = inputs.get(v.id) ?? { throttle: 0, brake: 0, steer: 0, handbrake: false };
      const locked = lockedIds?.has(v.id) ?? false;
      this.applyVehicleForces(v, inp, assists, locked, dt);
    }

    this.world.integrationParameters.dt = dt;
    this.world.step();

    // Sync post-step telemetry & detect real collision impulses.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const v of this.vehicles.values()) {
      const tr = v.rigidBody.translation();
      const rt = v.rigidBody.rotation();
      const lv = v.rigidBody.linvel();
      const av = v.rigidBody.angvel();
      const t = v.telemetry;

      t.prevPos.copy(t.pos);
      t.prevQuat.copy(t.quat);
      t.pos.set(tr.x, tr.y, tr.z);
      t.quat.set(rt.x, rt.y, rt.z, rt.w);
      t.vel.set(lv.x, lv.y, lv.z);
      t.speedMs = t.vel.length();

      // World boundary containment (coast/island rim).
      if (Math.abs(t.pos.x) > 1140 || Math.abs(t.pos.z) > 1140) {
        const nx = clamp(t.pos.x, -1140, 1140);
        const nz = clamp(t.pos.z, -1140, 1140);
        v.rigidBody.setTranslation({ x: nx, y: t.pos.y, z: nz }, true);
        v.rigidBody.setLinvel({ x: lv.x * -0.35, y: lv.y, z: lv.z * -0.35 }, true);
        t.pos.set(nx, t.pos.y, nz);
      }

      // Compute delta-V against expected gravity/drag velocity to detect real Rapier collisions.
      const dvx = lv.x - v.lastVel.x;
      const dvz = lv.z - v.lastVel.z;
      const dv = Math.hypot(dvx, dvz);
      if (dv > 3.6 && now - v.lastImpactMs > 220) {
        v.lastImpactMs = now;
        const severity = clamp((dv - 3.6) / 28, 0.06, 1.0);
        const normal = this._v1.set(dvx, 0, dvz).normalize();
        const contact = this._v2.copy(t.pos).addScaledVector(normal, -v.halfLength * 0.65);
        contact.y += 0.55;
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

      // Track Danger Sign air time & jump distance.
      const anyGrounded = t.wheels.some((w) => w.grounded);
      if (!anyGrounded && t.speedMs > 8) {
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

    // Gearbox (Automatic or Manual).
    v.privateShiftCooldown = Math.max(0, v.privateShiftCooldown - dt);
    const ratios = v.specs.gearRatios;
    const wheelR = t.wheels[0]?.radius ?? 0.34;
    const speedRpm = (gearIdx: number) => {
      const r = gearIdx > 0 ? ratios[gearIdx - 1] * v.specs.finalDrive : ratios[0] * v.specs.finalDrive;
      return (Math.abs(vf) / Math.max(0.25, wheelR)) * (60 / (Math.PI * 2)) * r;
    };

    if (assists.transmission === 'manual' && !locked) {
      if (inp.shiftUp && v.privateShiftCooldown <= 0 && t.gear < ratios.length) {
        t.gear = t.gear <= 0 ? 1 : t.gear + 1;
        t.shiftEvent = 0.16;
        v.privateShiftCooldown = 0.2;
      }
      if (inp.shiftDown && v.privateShiftCooldown <= 0 && t.gear > -1) {
        t.gear = t.gear === 1 ? -1 : t.gear - 1;
        t.shiftEvent = 0.14;
        v.privateShiftCooldown = 0.2;
      }
    } else if (!locked) {
      if (inp.brake > 0.2 && vf < 0.8 && inp.throttle < 0.1) {
        t.gear = -1;
      } else if (t.gear <= 0 && (inp.throttle > 0.1 || vf > 0.5)) {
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
    const rawRpm = locked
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
    const groundPoints: THREE.Vector3[] = [];
    let groundedCount = 0;
    let dominantSurface: SurfaceType = 'asphalt';
    let maxSkid = 0;
    let absTrig = false;
    let tcsTrig = false;

    // Real clutch engagement slip during launch/gear changes so torque transfers smoothly.
    const clutchFactor = t.shiftEvent > 0.08 ? 0.35 : Math.abs(vf) < 3.5 && inp.throttle > 0.1 ? 0.85 : 1.0;
    const totalDriveTorque = locked
      ? 0
      : t.gear > 0 && inp.throttle > 0 && vf < v.specs.topSpeedKmh / 3.6 + 2
        ? engineTorque * activeRatio * inp.throttle * 0.92 * clutchFactor
        : t.gear < 0 && inp.brake > 0 && vf > -14
          ? -engineTorque * activeRatio * inp.brake * 0.42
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
      groundPoints.push(new THREE.Vector3(this._wheelWorld.x, sample.y, this._wheelWorld.z));
      w.surface = sample.surface;

      if (comp > 0) {
        groundedCount++;
        w.grounded = true;
        compressions[i] = clamp(comp, 0, restLen + 0.14);
        const velAtPt = rb.velocityAtPoint({ x: this._wheelWorld.x, y: this._wheelWorld.y, z: this._wheelWorld.z });
        const compVel = -(velAtPt.x * up.x + velAtPt.y * up.y + velAtPt.z * up.z);
        const springF = compressions[i] * v.specs.springRate;
        const damperF = compVel * v.specs.damping;
        // Safety cap prevents launch explosions on extreme landings.
        normalLoads[i] = clamp(springF + damperF, 0, mass * GRAVITY * 2.8);
        w.compression = compressions[i];
        dominantSurface = sample.surface;
      } else {
        w.grounded = false;
        w.compression = 0;
        normalLoads[i] = 0;
      }
    }

    // Anti-roll bars balance left/right suspension loads per axle!
    const arbFront = (compressions[0] - compressions[1]) * 18000 * v.specs.antiRollFront;
    const arbRear = (compressions[2] - compressions[3]) * 18000 * v.specs.antiRollRear;
    if (t.wheels[0].grounded && t.wheels[1].grounded) {
      normalLoads[0] = Math.max(0, normalLoads[0] + arbFront);
      normalLoads[1] = Math.max(0, normalLoads[1] - arbFront);
    }
    if (t.wheels[2].grounded && t.wheels[3].grounded) {
      normalLoads[2] = Math.max(0, normalLoads[2] + arbRear);
      normalLoads[3] = Math.max(0, normalLoads[3] - arbRear);
    }

    // Second pass: apply suspension + tyre lateral/longitudinal forces at each wheel contact.
    const driveSplitFront = prof.drivetrain === 'FWD' ? 1 : prof.drivetrain === 'RWD' ? 0 : prof.awdFrontBias;
    const maxBrakeForce = mass * GRAVITY * 1.45 * v.specs.brakingPower;

    for (let i = 0; i < 4; i++) {
      const w = t.wheels[i];
      w.loadN = normalLoads[i];
      if (!w.grounded || normalLoads[i] <= 1) continue;

      const gp = groundPoints[i];
      // Suspension force slightly closer to CoG height to avoid excessive body-roll flips.
      const applyPt = { x: w.worldPos.x, y: tr.y + v.halfHeight * 0.25, z: w.worldPos.z };
      rb.addForceAtPoint(
        { x: up.x * normalLoads[i], y: up.y * normalLoads[i], z: up.z * normalLoads[i] },
        { x: gp.x, y: tr.y, z: gp.z },
        true
      );

      // Compute wheel heading axes.
      const steer = w.front ? t.steerAngle : 0;
      const cosS = Math.cos(steer);
      const sinS = Math.sin(steer);
      const wfX = fwd.x * cosS + left.x * sinS;
      const wfZ = fwd.z * cosS + left.z * sinS;
      const wlX = left.x * cosS - fwd.x * sinS;
      const wlZ = left.z * cosS - fwd.z * sinS;

      const ptV = rb.velocityAtPoint({ x: w.worldPos.x, y: w.worldPos.y, z: w.worldPos.z });
      this._contactVel.set(ptV.x, ptV.y, ptV.z);
      const vLong = this._contactVel.x * wfX + this._contactVel.z * wfZ;
      const vLat = this._contactVel.x * wlX + this._contactVel.z * wlZ;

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
      // LSD transfers extra torque toward the heavier-loaded/higher-grip wheel proportional to diffLock!
      const openShare = 0.5;
      const lockedShare = normalLoads[i] / axleLoadSum;
      const wheelDiffShare = openShare + (lockedShare - openShare) * v.specs.diffLock;
      let fLong = (totalDriveTorque * axleShare * wheelDiffShare) / w.radius;

      // Engine braking off-throttle.
      if (inp.throttle < 0.05 && inp.brake < 0.05 && !locked && Math.abs(vLong) > 0.4) {
        fLong -= Math.sign(vLong) * (160 + 0.45 * vLong * vLong * 0.1);
      }

      // Service brakes with balance & optional ABS.
      if (locked) {
        fLong = -clamp(vLong * mass * 4, -maxGripN, maxGripN);
      } else if (inp.brake > 0 && vLong > 0.6) {
        const brakeShare = w.front ? v.specs.brakeBalance * 0.5 : (1 - v.specs.brakeBalance) * 0.5;
        let bf = inp.brake * maxBrakeForce * brakeShare;
        if (assists.abs && bf > maxGripN * 0.92) {
          bf = maxGripN * 0.92;
          absTrig = true;
        }
        fLong -= bf;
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

      // Extra low-speed lateral damping so parked car doesn't skate sideways.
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
      const fzW = wfZ * fLong + wlZ * fLat;
      rb.addForceAtPoint({ x: fx, y: 0, z: fzW }, applyPt, true);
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

    // Upright chassis restoring torque (prevents frustrating unrecoverable turtle flips while keeping real roll/pitch feel!).
    if (groundedCount >= 1 || up.y < 0.85) {
      const restore = up.y < 0.35 ? 18 : 6.5;
      this._v3.crossVectors(up, this._worldUp);
      const torqueX = this._v3.x * mass * restore;
      const torqueZ = this._v3.z * mass * restore;
      rb.addTorque({ x: torqueX - av.x * mass * 1.8, y: -av.y * mass * 0.25, z: torqueZ - av.z * mass * 2.1 }, true);
    }

    // Safety ground-floor prevention so car body never sinks below terrain or elevated bridge deck.
    const centerSample = this.graph.heightAndSurfaceAt(tr.x, tr.z);
    if (tr.y < centerSample.y + 0.08) {
      rb.setTranslation({ x: tr.x, y: centerSample.y + 0.12, z: tr.z }, true);
      if (lv.y < 0) rb.setLinvel({ x: lv.x, y: Math.max(0, -lv.y * 0.15), z: lv.z }, true);
    }

    t.surface = dominantSurface;
    t.absActive = absTrig;
    t.tcsActive = tcsTrig;
    t.escActive = escTrig;
    t.skidIntensity = inp.handbrake && speed > 5 ? Math.max(0.7, maxSkid) : maxSkid;
    t.pitchOffset = clamp(-inp.throttle * 0.018 + inp.brake * 0.025, -0.04, 0.04);
    t.rollOffset = clamp(av.y * vf * 0.0018, -0.055, 0.055);
  }

  dispose() {
    this.vehicles.clear();
    this.npcs.clear();
    this.staticHandles.length = 0;
    this.world.free();
  }
}
