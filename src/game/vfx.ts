import * as THREE from 'three';

interface Puff {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vel: THREE.Vector3;
}

/**
 * Pooled VFX manager:
 * - Tyre smoke, dirt/gravel dust, wet water spray, damage smoke, exhaust flames.
 * - Collision sparks.
 * - Persistent tyre skid-mark ribbon segments.
 * Zero unbounded runtime allocations.
 */
export class VfxSystem {
  readonly group = new THREE.Group();
  private puffs: Puff[] = [];
  private smokeTex: THREE.CanvasTexture;
  private sparks: THREE.Points;
  private sparkVel: THREE.Vector3[] = [];
  private sparkLife = 0;

  private skidMesh: THREE.InstancedMesh;
  private skidHead = 0;
  private readonly skidCap = 320;
  private skidMatrix = new THREE.Matrix4();
  private skidQuat = new THREE.Quaternion();
  private skidScale = new THREE.Vector3(0.28, 1, 0.9);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(maxPuffs = 120) {
    // Soft radial puff texture
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.smokeTex = new THREE.CanvasTexture(c);

    for (let i = 0; i < maxPuffs; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: '#cccccc',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.group.add(sprite);
      this.puffs.push({ sprite, life: 0, maxLife: 1, vel: new THREE.Vector3() });
    }

    // Spark burst pool
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(72 * 3), 3));
    const sparkMat = new THREE.PointsMaterial({ color: '#ffb347', size: 0.14, transparent: true, opacity: 0.95, toneMapped: false });
    this.sparks = new THREE.Points(sparkGeo, sparkMat);
    this.sparks.visible = false;
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks);
    this.sparkVel = Array.from({ length: 72 }, () => new THREE.Vector3());

    // Instanced skid-mark pool (zero GC!)
    const skidGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: '#141418',
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.skidCap);
    this.skidMesh.frustumCulled = false;
    const hideMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidCap; i++) this.skidMesh.setMatrixAt(i, hideMat);
    this.group.add(this.skidMesh);
  }

  emitPuff(at: THREE.Vector3, color: string, size: number, life = 1.0, rise = 0.85) {
    const p = this.puffs.find((x) => x.life <= 0);
    if (!p) return;
    p.life = life;
    p.maxLife = life;
    p.sprite.position.copy(at);
    p.sprite.scale.setScalar(size);
    p.sprite.material.color.set(color);
    p.sprite.material.opacity = 0.42;
    p.sprite.visible = true;
    p.vel.set((Math.random() - 0.5) * 0.9, rise + Math.random() * 0.5, (Math.random() - 0.5) * 0.9);
  }

  emitExhaustPop(at: THREE.Vector3) {
    this.emitPuff(at, '#ff7a18', 0.42, 0.14, 0.1);
  }

  emitSparks(at: THREE.Vector3, count = 48) {
    const attr = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    const n = Math.min(count, this.sparkVel.length);
    for (let i = 0; i < this.sparkVel.length; i++) {
      attr.setXYZ(i, at.x, at.y, at.z);
      if (i < n) {
        this.sparkVel[i].set((Math.random() - 0.5) * 11, 1.5 + Math.random() * 5.5, (Math.random() - 0.5) * 11);
      } else {
        this.sparkVel[i].set(0, 0, 0);
      }
    }
    attr.needsUpdate = true;
    this.sparkLife = 0.55;
    this.sparks.visible = true;
  }

  stampSkid(x: number, y: number, z: number, heading: number, length = 1.1) {
    this.skidQuat.setFromAxisAngle(this.up, heading);
    this.skidScale.set(0.28, 1, Math.max(0.45, length));
    this.skidMatrix.compose(new THREE.Vector3(x, y + 0.045, z), this.skidQuat, this.skidScale);
    this.skidMesh.setMatrixAt(this.skidHead, this.skidMatrix);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidHead = (this.skidHead + 1) % this.skidCap;
  }

  clearSkids() {
    const hideMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.skidCap; i++) this.skidMesh.setMatrixAt(i, hideMat);
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidHead = 0;
  }

  update(dt: number) {
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.multiplyScalar(1 + dt * 1.25);
      p.sprite.material.opacity = (p.life / p.maxLife) * 0.4;
    }

    if (this.sparkLife > 0) {
      this.sparkLife -= dt;
      const attr = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.sparkVel.length; i++) {
        const v = this.sparkVel[i];
        v.y -= 15 * dt;
        attr.setXYZ(i, attr.getX(i) + v.x * dt, Math.max(0.05, attr.getY(i) + v.y * dt), attr.getZ(i) + v.z * dt);
      }
      attr.needsUpdate = true;
      if (this.sparkLife <= 0) this.sparks.visible = false;
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const p of this.puffs) p.sprite.material.dispose();
    this.smokeTex.dispose();
    this.sparks.geometry.dispose();
    (this.sparks.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
  }
}
