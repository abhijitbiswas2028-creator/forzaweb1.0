import * as THREE from 'three';
import type { CarModel } from './vehicle';

export const CAMERA_MODES = ['Chase', 'Far chase', 'Bonnet', 'Cockpit', 'Bumper', 'Cinematic'] as const;
export type CameraModeIndex = 0 | 1 | 2 | 3 | 4 | 5;

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

/**
 * Unified camera controller supporting Chase, Far Chase, Bonnet, Cockpit/Driver,
 * Bumper, Cinematic Orbit, Garage Orbit/Interior, Look Left/Right/Back,
 * velocity FOV warp, collision shake impulse, and terrain clearance clamping.
 */
export class CameraSystem {
  mode: CameraModeIndex = 0;
  orbit = { yaw: 0.85, pitch: 0.22, dist: 7.4, spin: true };
  lookYaw = 0;
  private camPos = new THREE.Vector3();
  private cineAngle = 0;
  private shake = 0;

  reset() {
    this.camPos.set(0, 0, 0);
    this.shake = 0;
  }

  addShake(intensity: number) {
    this.shake = Math.min(0.65, this.shake + intensity);
  }

  cycle(): string {
    this.mode = ((this.mode + 1) % CAMERA_MODES.length) as CameraModeIndex;
    return CAMERA_MODES[this.mode];
  }

  private interiorCamera(camera: THREE.PerspectiveCamera, car: CarModel, yaw: number) {
    const eye = car.spec.eye!;
    car.root.updateMatrixWorld(true);
    camera.position.set(eye[0], eye[1], eye[2]);
    car.chassis.localToWorld(camera.position);
    const target = new THREE.Vector3(eye[0] + Math.sin(yaw), eye[1] - 0.16, eye[2] + Math.cos(yaw));
    car.chassis.localToWorld(target);
    camera.lookAt(target);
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
    isMenuOrReplay = false
  ) {
    if (!car) return;
    const [, h, l] = car.meta.dims;
    let fov = 56;
    let near = 0.1;

    if (!isDriving) {
      if (interiorInGarage && car.spec.eye) {
        fov = 75;
        near = 0.03;
        this.interiorCamera(camera, car, this.lookYaw);
      } else {
        if (this.orbit.spin || isMenuOrReplay) this.orbit.yaw += dt * (isMenuOrReplay ? 0.16 : 0.18);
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
      const fwd = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
      const back = lookBack ? Math.PI : 0;
      this.lookYaw = damp(this.lookYaw, lookSide * 1.25, 10, dt);

      if (this.mode === 3 && car.spec.eye) {
        fov = 76;
        near = 0.03;
        this.interiorCamera(camera, car, this.lookYaw + back);
      } else if (this.mode === 2 || this.mode === 4 || (this.mode === 3 && !car.spec.eye)) {
        fov = 68 + Math.min(speedMs * 0.16, 16);
        car.root.updateMatrixWorld(true);
        const isBonnet = this.mode === 2;
        camera.position.set(0, isBonnet ? h * 0.9 : h * 0.42, isBonnet ? l * 0.08 : l * 0.51);
        car.tilt.localToWorld(camera.position);
        const a = heading + this.lookYaw + back;
        camera.lookAt(
          camera.position.x + Math.sin(a) * 14,
          camera.position.y - (isBonnet ? 0.7 : 0.15),
          camera.position.z + Math.cos(a) * 14
        );
      } else if (this.mode === 5) {
        this.cineAngle += dt * 0.35;
        const r = 9.5 + l * 0.25;
        const want = new THREE.Vector3(
          pos.x + Math.sin(heading + this.cineAngle) * r,
          pos.y + 3.2 + Math.sin(this.cineAngle * 1.5) * 1.1,
          pos.z + Math.cos(heading + this.cineAngle) * r
        );
        want.y = Math.max(want.y, heightAt(want.x, want.z) + 1.1);
        if (this.camPos.lengthSq() === 0) this.camPos.copy(want);
        this.camPos.lerp(want, 1 - Math.exp(-dt * 4.5));
        camera.position.copy(this.camPos);
        camera.lookAt(pos.x, pos.y + 0.85, pos.z);
        fov = 48;
      } else {
        const dist = (this.mode === 1 ? 10.6 : 6.4) + l * 0.12;
        const a = heading + this.lookYaw + back;
        const want = new THREE.Vector3(
          pos.x - Math.sin(a) * dist,
          pos.y + (this.mode === 1 ? 3.8 : 2.35),
          pos.z - Math.cos(a) * dist
        );
        want.y = Math.max(want.y, heightAt(want.x, want.z) + 0.85);
        if (this.camPos.lengthSq() === 0 || lookBack || this.camPos.distanceTo(want) > 35) {
          this.camPos.copy(want);
        }
        this.camPos.lerp(want, 1 - Math.exp(-dt * 8.5));
        camera.position.copy(this.camPos);
        camera.lookAt(pos.x + fwd.x * (back ? 0 : 2.6), pos.y + 0.95, pos.z + fwd.z * (back ? 0 : 2.6));
        fov = 58 + Math.min(speedMs * 0.22, 22);
      }

      if (this.shake > 0.002) {
        camera.position.x += (Math.random() - 0.5) * this.shake;
        camera.position.y += (Math.random() - 0.5) * this.shake * 0.7;
        this.shake *= Math.exp(-9 * dt);
      }
    }

    if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
  }
}
