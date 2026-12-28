import * as THREE from 'three';
import type { CarModel } from './vehicle';

export const CAMERA_MODES = ['Chase', 'Far chase', 'Bonnet', 'Cockpit', 'Bumper', 'Cinematic'] as const;
export type CameraModeIndex = 0 | 1 | 2 | 3 | 4 | 5;

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

/**
 * Unified camera controller supporting Chase, Far Chase, Bonnet, Cockpit/Driver,
 * Bumper, Cinematic Orbit, Garage Orbit/Interior, Look Left/Right/Back,
 * velocity FOV warp, camera-local shake, collision avoidance, and zero per-frame allocations.
 */
export class CameraSystem {
  mode: CameraModeIndex = 0;
  orbit = { yaw: 0.85, pitch: 0.22, dist: 7.4, spin: true };
  lookYaw = 0;
  private camPos = new THREE.Vector3();
  private hasCamPos = false;
  private lastMode: CameraModeIndex = 0;
  private prevLookBack = false;
  private cineAngle = 0;
  private shake = 0;

  private readonly _fwd = new THREE.Vector3();
  private readonly _target = new THREE.Vector3();
  private readonly _want = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();
  private readonly _camUp = new THREE.Vector3();

  reset() {
    this.camPos.set(0, 0, 0);
    this.hasCamPos = false;
    this.prevLookBack = false;
    this.shake = 0;
  }

  addShake(intensity: number) {
    this.shake = Math.min(0.65, this.shake + intensity);
  }

  cycle(): string {
    this.mode = ((this.mode + 1) % CAMERA_MODES.length) as CameraModeIndex;
    this.hasCamPos = false;
    return CAMERA_MODES[this.mode];
  }

  private interiorCamera(camera: THREE.PerspectiveCamera, car: CarModel, yaw: number) {
    const eye = car.spec.eye!;
    car.root.updateMatrixWorld(false);
    camera.position.set(eye[0], eye[1], eye[2]);
    car.sprungBody.localToWorld(camera.position);
    // Look slightly higher (-0.07 instead of -0.16) so road sightlines stay clear above the dashboard!
    this._target.set(eye[0] + Math.sin(yaw), eye[1] - 0.07, eye[2] + Math.cos(yaw));
    car.sprungBody.localToWorld(this._target);
    camera.lookAt(this._target);
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    isDriving: boolean,
    interiorInGarage: boolean,
    car: CarModel | null,
    pos: THREE.Vector3,
    heading: number,
    speedMs: number,
    lookSide: number,
    lookBack: boolean,
    heightAt: (x: number, z: number) => number,
    isMenuOrReplay = false,
    paused = false
  ) {
    if (!car) return;
    const [, h, l] = car.meta.dims;
    let fov = 56;
    let near = 0.12;
    const stepDt = paused ? 0 : dt;

    if (!isDriving) {
      if (interiorInGarage && car.spec.eye) {
        fov = 74;
        near = 0.06;
        this.interiorCamera(camera, car, this.lookYaw);
      } else {
        if ((this.orbit.spin || isMenuOrReplay) && !paused) {
          this.orbit.yaw += stepDt * (isMenuOrReplay ? 0.16 : 0.18);
        }
        const fit = Math.max(1, 1.35 / Math.max(0.6, camera.aspect));
        const d = (isMenuOrReplay ? 6.8 : this.orbit.dist) * fit;
        const p = isMenuOrReplay ? 0.18 : this.orbit.pitch;
        camera.position.set(
          Math.sin(this.orbit.yaw) * Math.cos(p) * d,
          0.65 + Math.sin(p) * d,
          Math.cos(this.orbit.yaw) * Math.cos(p) * d
        );
        camera.lookAt(0, 0.42, 0);
        fov = 42;
      }
    } else {
      if (this.mode !== this.lastMode) {
        this.hasCamPos = false;
        this.lastMode = this.mode;
      }
      this._fwd.set(Math.sin(heading), 0, Math.cos(heading));
      const back = lookBack ? Math.PI : 0;
      const snapLook = lookBack !== this.prevLookBack;
      this.prevLookBack = lookBack;
      if (!paused) this.lookYaw = damp(this.lookYaw, lookSide * 1.25, 10, stepDt);

      const isCloseView = this.mode === 2 || this.mode === 3 || this.mode === 4;
      if (this.mode === 3 && car.spec.eye) {
        fov = 75;
        near = 0.06; // 0.06 vs far=3400 drastically reduces Z-fighting vs old 0.03 vs 6000!
        this.interiorCamera(camera, car, this.lookYaw + back);
      } else if (this.mode === 2 || this.mode === 4 || (this.mode === 3 && !car.spec.eye)) {
        fov = 68 + Math.min(speedMs * 0.16, 16);
        car.root.updateMatrixWorld(false);
        const isBonnet = this.mode === 2;
        camera.position.set(0, isBonnet ? h * 0.9 : h * 0.42, isBonnet ? l * 0.08 : l * 0.51);
        car.tilt.localToWorld(camera.position);
        const a = this.lookYaw + back;
        this._target.set(Math.sin(a) * 14, isBonnet ? h * 0.35 : h * 0.32, Math.cos(a) * 14);
        car.tilt.localToWorld(this._target);
        camera.lookAt(this._target);
      } else if (this.mode === 5) {
        if (!paused) this.cineAngle += stepDt * 0.35;
        const r = 9.5 + l * 0.25;
        this._want.set(
          pos.x + Math.sin(heading + this.cineAngle) * r,
          pos.y + 3.2 + Math.sin(this.cineAngle * 1.5) * 1.1,
          pos.z + Math.cos(heading + this.cineAngle) * r
        );
        this._want.y = Math.max(this._want.y, heightAt(this._want.x, this._want.z) + 1.1);
        if (!this.hasCamPos) {
          this.camPos.copy(this._want);
          this.hasCamPos = true;
        } else if (!paused) {
          this.camPos.lerp(this._want, 1 - Math.exp(-stepDt * 4.5));
        }
        camera.position.copy(this.camPos);
        camera.lookAt(pos.x, pos.y + 0.85, pos.z);
        fov = 48;
      } else {
        const dist = (this.mode === 1 ? 10.6 : 6.4) + l * 0.12;
        const a = heading + this.lookYaw + back;
        this._want.set(
          pos.x - Math.sin(a) * dist,
          pos.y + (this.mode === 1 ? 3.8 : 2.35),
          pos.z - Math.cos(a) * dist
        );
        this._want.y = Math.max(this._want.y, heightAt(this._want.x, this._want.z) + 0.95);
        // Snap on mode change, look-back press/release, or large teleports so camera NEVER whips through cabin!
        if (!this.hasCamPos || snapLook || this.camPos.distanceTo(this._want) > 35) {
          this.camPos.copy(this._want);
          this.hasCamPos = true;
        } else if (!paused) {
          this.camPos.lerp(this._want, 1 - Math.exp(-stepDt * 8.5));
        }
        camera.position.copy(this.camPos);
        camera.lookAt(pos.x + this._fwd.x * (back ? 0 : 2.8), pos.y + 0.98, pos.z + this._fwd.z * (back ? 0 : 2.8));
        fov = 58 + Math.min(speedMs * 0.22, 22);
      }

      // Camera-local micro shake scaled down inside Cockpit/Bonnet/Bumper so lens stays inside the car.
      if (this.shake > 0.002 && !paused) {
        const amp = isCloseView ? this.shake * 0.14 : this.shake;
        camera.getWorldDirection(this._fwd);
        this._camRight.crossVectors(this._fwd, camera.up).normalize();
        this._camUp.crossVectors(this._camRight, this._fwd).normalize();
        camera.position.addScaledVector(this._camRight, (Math.random() - 0.5) * amp);
        camera.position.addScaledVector(this._camUp, (Math.random() - 0.5) * amp * 0.65);
        this.shake *= Math.exp(-9 * stepDt);
      }
    }

    if (Math.abs(camera.fov - fov) > 0.25 || camera.near !== near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }
}
