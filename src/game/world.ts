import * as THREE from 'three';
import { loadModel, loadTexture } from './assets';
import { LAKE, RoadGraph, TERRAIN_SEG, WATER_LEVEL, WORLD_ACTIVITIES, WORLD_SIZE } from './roadGraph';
import type { SeasonType } from './types';

export interface StaticCollider {
  id: string;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  ry: number;
  r: number; // >0 cylinder/circle collider
}

const CHUNK_SIZE = 240;

const SEASON_TINTS: Record<SeasonType, { foliage: number; grass: number; snowLine: number }> = {
  spring: { foliage: 0xf9a8d4, grass: 0x9ec47c, snowLine: 52 },
  summer: { foliage: 0x6ba85b, grass: 0x89b366, snowLine: 68 },
  autumn: { foliage: 0xd97736, grass: 0xa89f5c, snowLine: 56 },
  winter: { foliage: 0xcbd5e1, grass: 0xbfc9cf, snowLine: 24 },
};

/**
 * Spatial chunk-streaming world builder for the Akagi Bay & Kuroshio Region.
 * Partitions scenery/buildings/vegetation into 240m chunks, creates real sloped
 * road ribbons with proper normals, seasonal foliage tinting, Japanese-inspired
 * landmarks, night-reactive emissive lights, and exports authoritative colliders
 * for Rapier 3D physics.
 */
export class OpenWorld {
  readonly group = new THREE.Group();
  readonly graph: RoadGraph;
  readonly colliders: StaticCollider[] = [];
  readonly nightEmissives: { mat: THREE.MeshStandardMaterial; base: number }[] = [];
  readonly foliageMats: THREE.MeshStandardMaterial[] = [];
  readonly gantryLights: THREE.MeshBasicMaterial[] = [];
  readonly waterMat: THREE.MeshStandardMaterial[] = [];
  private asphaltMat: THREE.MeshStandardMaterial | null = null;
  private terrainMat: THREE.MeshStandardMaterial | null = null;
  private terrainGeo: THREE.PlaneGeometry | null = null;
  private terrainBaseColors: Float32Array | null = null;
  private waterMesh: THREE.Mesh | null = null;
  private chunks = new Map<string, THREE.Group>();
  private lodMeshes: { mesh: THREE.InstancedMesh; x: number; z: number; maxDist: number }[] = [];
  private footprints: { x: number; z: number; r: number }[] = [];
  private placements = new Map<string, THREE.Matrix4[]>();
  private ownedGeos: THREE.BufferGeometry[] = [];
  private ownedMats: THREE.Material[] = [];
  private ownedTex: THREE.Texture[] = [];
  private instancedMeshes: THREE.InstancedMesh[] = [];
  private beaconMeshes: { mesh: THREE.Mesh; baseY: number; phase: number }[] = [];
  private animTime = 0;
  private lastSeason: SeasonType | null = null;
  private gpsLine: THREE.Line | null = null;
  private activeChunkCount = 0;
  private instanceTotal = 0;
  private colliderGrid = new Map<string, StaticCollider[]>();

  constructor(graph?: RoadGraph) {
    this.graph = graph ?? new RoadGraph();
  }

  get totalChunks(): number {
    return this.chunks.size;
  }

  get activeChunks(): number {
    return this.activeChunkCount;
  }

  get instanceCount(): number {
    return this.instanceTotal;
  }

  collidersNear(x: number, z: number): StaticCollider[] {
    return this.colliderGrid.get(`${Math.floor(x / 30)},${Math.floor(z / 30)}`) ?? [];
  }

  private addCollider(c: StaticCollider) {
    this.colliders.push(c);
    const R = c.r || Math.hypot(c.hx, c.hz);
    for (let gx = Math.floor((c.x - R) / 30); gx <= Math.floor((c.x + R) / 30); gx++) {
      for (let gz = Math.floor((c.z - R) / 30); gz <= Math.floor((c.z + R) / 30); gz++) {
        const k = `${gx},${gz}`;
        let list = this.colliderGrid.get(k);
        if (!list) {
          list = [];
          this.colliderGrid.set(k, list);
        }
        list.push(c);
      }
    }
  }

  private getChunk(x: number, z: number): THREE.Group {
    const k = `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
    let g = this.chunks.get(k);
    if (!g) {
      g = new THREE.Group();
      g.name = `chunk_${k}`;
      g.userData.cx = (Math.floor(x / CHUNK_SIZE) + 0.5) * CHUNK_SIZE;
      g.userData.cz = (Math.floor(z / CHUNK_SIZE) + 0.5) * CHUNK_SIZE;
      this.chunks.set(k, g);
      this.group.add(g);
    }
    return g;
  }

  async build(onStep: (label: string) => void, vegetationScale = 1.0, anisotropy = 8) {
    await this.buildTerrainAndRoads(onStep, anisotropy);
    this.buildJapaneseLandmarks();
    this.buildActivityBeacons();

    const ids = [
      'bld1', 'bld2', 'bld3', 'bld4', 'bld5', 'bld6', 'tower',
      'house1', 'house2', 'house3', 'oldgarage', 'warehouse', 'billboard',
      'lamp', 'sign', 'tlight', 'guard', 'cone', 'closed', 'crowd',
      'pine', 'oak', 'palm', 'rowboat', 'pier', 'lighthouse', 'bridge',
      'mountain', 'stand', 'tyres', 'flag', 'rock', 'cliff', 'shrub',
      'fern', 'jersey', 'hydrant', 'barrel',
    ];
    const templates = new Map<string, THREE.Group>();
    const sizes = new Map<string, THREE.Vector3>();
    await Promise.all(
      ids.map(async (id) => {
        const g = await loadModel(`environments/${id}.glb`);
        if (g) {
          g.updateMatrixWorld(true);
          templates.set(id, g);
          sizes.set(id, new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()));
        }
        onStep(id);
      })
    );

    this.populate(sizes, vegetationScale);
    this.instantiate(templates, anisotropy);
  }

  private async buildTerrainAndRoads(onStep: (label: string) => void, anisotropy = 8) {
    const [asphalt, asphaltN, grass] = await Promise.all(
      ['asphalt', 'asphalt_n', 'grass'].map(async (n) => {
        const t = await loadTexture(`textures/${n}.jpg`);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        const wantCs = n === 'asphalt_n' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        if (t.colorSpace !== wantCs || t.anisotropy !== anisotropy) {
          t.colorSpace = wantCs;
          t.anisotropy = anisotropy;
          t.needsUpdate = true;
        }
        onStep(n);
        return t;
      })
    );

    // Terrain mesh sculpted directly from RoadGraph heightfield (no -0.06 drop so off-road tires & skids sit flush!).
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, TERRAIN_SEG, TERRAIN_SEG).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = this.graph.terrainHeightRaw(x, z);
      pos.setY(i, h);
      const d = this.graph.districtAt(x, z);
      if (h < WATER_LEVEL + 0.9 && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 50) c.set('#b8a47c');
      else if (d === 'metro' && h < 4) c.set('#7a7d84');
      else if (d === 'festival' && h < 3) c.set('#6d736e');
      else if (h > 46) c.set('#cfd8e3');
      else if (h > 28) c.set('#8f8b84');
      else c.setRGB(0.76, 0.92, 0.72);
      col.set([c.r, c.g, c.b], i * 3);
    }
    this.terrainBaseColors = new Float32Array(col);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    this.terrainGeo = geo;
    this.ownedGeos.push(geo);

    grass.repeat.set(WORLD_SIZE / 14, WORLD_SIZE / 14);
    const terrainMat = new THREE.MeshStandardMaterial({ map: grass, vertexColors: true, roughness: 0.98 });
    this.terrainMat = terrainMat;
    this.ownedMats.push(terrainMat);
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.receiveShadow = true;
    this.group.add(terrain);

    // Build sloped road ribbons for every segment in the road graph with TRUE normals!
    const asphaltMat = new THREE.MeshStandardMaterial({
      map: asphalt,
      normalMap: asphaltN,
      roughness: 0.82,
      metalness: 0.04,
      color: '#b4b8c2',
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const gravelMat = new THREE.MeshStandardMaterial({
      color: '#9c8360',
      roughness: 0.96,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const lineWhite = new THREE.MeshStandardMaterial({ color: '#eef2f7', roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const lineAmber = new THREE.MeshStandardMaterial({ color: '#f5b82e', roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const bridgeMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.65, metalness: 0.25 });
    this.asphaltMat = asphaltMat;
    this.ownedMats.push(asphaltMat, gravelMat, lineWhite, lineAmber, kerbMat, bridgeMat);

    const red = new THREE.Color('#dc2626');
    const white = new THREE.Color('#f1f5f9');

    for (const seg of this.graph.segmentList) {
      const P: number[] = [];
      const U: number[] = [];
      const Nn: number[] = [];
      const lpP: number[] = [];
      const lpN: number[] = [];
      const epP: number[] = [];
      const epN: number[] = [];
      const kP: number[] = [];
      const kC: number[] = [];
      const kN: number[] = [];

      const hw = seg.halfWidth;
      for (let i = 0; i < seg.samples.length - 1; i++) {
        const p0 = seg.samples[i];
        const p1 = seg.samples[i + 1];
        const r0 = seg.rights[i];
        const r1 = seg.rights[i + 1];
        const n0 = seg.normals[i];
        const n1 = seg.normals[i + 1];
        const v0 = (i * seg.sampleLen) / 7;
        const v1 = ((i + 1) * seg.sampleLen) / 7;
        const y0 = p0.y + 0.025;
        const y1 = p1.y + 0.025;

        const pushQuad = (arrP: number[], arrN: number[], arrU: number[] | null, offA: number, offB: number, dy: number) => {
          const ax = p0.x + r0.x * offA, az = p0.z + r0.z * offA;
          const bx = p0.x + r0.x * offB, bz = p0.z + r0.z * offB;
          const cx = p1.x + r1.x * offA, cz = p1.z + r1.z * offA;
          const dx = p1.x + r1.x * offB, dz = p1.z + r1.z * offB;
          // CCW winding from above (+Y): (a, c, b) and (c, d, b) so (c-a)x(b-a) points strictly +Y!
          // (Previous (a, b, c) wound downward -Y and caused FrontSide back-face culling of EVERY road!)
          arrP.push(
            ax, y0 + dy, az, cx, y1 + dy, cz, bx, y0 + dy, bz,
            cx, y1 + dy, cz, dx, y1 + dy, dz, bx, y0 + dy, bz
          );
          arrN.push(
            n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n0.x, n0.y, n0.z,
            n1.x, n1.y, n1.z, n1.x, n1.y, n1.z, n0.x, n0.y, n0.z
          );
          if (arrU) {
            arrU.push(offA / 7, v0, offA / 7, v1, offB / 7, v0, offA / 7, v1, offB / 7, v1, offB / 7, v0);
          }
        };

        pushQuad(P, Nn, U, -hw, hw, 0);

        if (seg.surface === 'asphalt') {
          // Real-world Japan road markings: solid yellow center line on winding Touge passes (no overtaking!),
          // dashed white/amber dividers on highways/avenues.
          if (seg.roadType === 'touge' || i % 4 < 2) pushQuad(lpP, lpN, null, -0.13, 0.13, 0.025);
          pushQuad(epP, epN, null, -hw + 0.35, -hw + 0.62, 0.025);
          pushQuad(epP, epN, null, hw - 0.62, hw - 0.35, 0.025);
          if (Math.abs(seg.curvatures[i]) > 0.014) {
            const cc = i % 2 ? red : white;
            pushQuad(kP, kN, null, -hw - 1.15, -hw, 0.03);
            pushQuad(kP, kN, null, hw, hw + 1.15, 0.03);
            for (let v = 0; v < 12; v++) kC.push(cc.r, cc.g, cc.b);
          }
        }
      }

      const addMesh = (posArr: number[], normArr: number[], mat: THREE.Material, uvArr?: number[], colArr?: number[]) => {
        if (!posArr.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
        if (uvArr) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
        if (colArr) g.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        this.ownedGeos.push(g);
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = true;
        this.group.add(m);
      };

      addMesh(P, Nn, seg.surface === 'gravel' ? gravelMat : asphaltMat, U);
      addMesh(lpP, lpN, lineAmber);
      addMesh(epP, epN, lineWhite);
      addMesh(kP, kN, kerbMat, undefined, kC);

      // Bridge side decks & pillars per chunk with real slope pitch & trimmed junction ends!
      if (seg.roadType === 'bridge') {
        const railGeo = new THREE.BoxGeometry(0.45, 1.05, 1);
        const pillarGeo = new THREE.BoxGeometry(2.2, 16, 2.2);
        this.ownedGeos.push(railGeo, pillarGeo);
        for (let i = 3; i < seg.samples.length - 6; i += 6) {
          const iEnd = Math.min(seg.samples.length - 2, i + 6);
          const p0 = seg.samples[i];
          const p1 = seg.samples[iEnd];
          const spanLen = Math.max(2, p0.distanceTo(p1));
          const midPt = p0.clone().lerp(p1, 0.5);
          const spanDir = p1.clone().sub(p0).normalize();
          const ry = Math.atan2(spanDir.x, spanDir.z);
          const pitch = -Math.asin(THREE.MathUtils.clamp(spanDir.y, -0.5, 0.5));
          const r = seg.rights[i];
          const chunk = this.getChunk(midPt.x, midPt.z);
          for (const side of [-1, 1]) {
            const rail = new THREE.Mesh(railGeo, bridgeMat);
            rail.scale.z = spanLen * 1.02;
            rail.position.set(midPt.x + r.x * side * (hw + 0.35), midPt.y + 0.55, midPt.z + r.z * side * (hw + 0.35));
            rail.rotation.order = 'YXZ';
            rail.rotation.set(pitch, ry, 0);
            chunk.add(rail);
            this.addCollider({
              id: `br_${seg.id}_${i}_${side}`,
              x: rail.position.x, y: midPt.y + 0.5, z: rail.position.z,
              hx: 0.35, hy: 1.0, hz: spanLen * 0.51, ry, r: 0,
            });
          }
          if (i % 12 === 3 && midPt.y > 0.8) {
            const pillar = new THREE.Mesh(pillarGeo, bridgeMat);
            pillar.position.set(midPt.x, midPt.y - 8, midPt.z);
            chunk.add(pillar);
          }
        }
      }
    }

    // Checkered Festival Start / Finish line
    const fest = this.graph.segments.get('festival_straight')!;
    const sPt = fest.samples[0];
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 16;
    const ctx = cv.getContext('2d')!;
    for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#111827' : '#f8fafc';
      ctx.fillRect(i * 4, j * 8, 4, 8);
    }
    const lineTex = new THREE.CanvasTexture(cv);
    lineTex.colorSpace = THREE.SRGBColorSpace;
    this.ownedTex.push(lineTex);
    const startGeo = new THREE.PlaneGeometry(fest.halfWidth * 2, 2.2).rotateX(-Math.PI / 2);
    const startMat = new THREE.MeshStandardMaterial({ map: lineTex });
    this.ownedGeos.push(startGeo);
    this.ownedMats.push(startMat);
    const startLine = new THREE.Mesh(startGeo, startMat);
    startLine.position.set(sPt.x, sPt.y + 0.055, sPt.z);
    startLine.rotation.y = Math.atan2(fest.tangents[0].x, fest.tangents[0].z);
    this.group.add(startLine);

    // Akagi Bay ocean/lake water mesh
    const waterNormal = asphaltN.clone();
    waterNormal.wrapS = waterNormal.wrapT = THREE.RepeatWrapping;
    waterNormal.colorSpace = THREE.NoColorSpace;
    waterNormal.repeat.set(36, 36);
    waterNormal.needsUpdate = true;
    this.ownedTex.push(waterNormal);
    const waterGeo = new THREE.CircleGeometry(LAKE.r + 65, 72).rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      color: '#155e75',
      metalness: 0.65,
      roughness: 0.14,
      transparent: true,
      opacity: 0.9,
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    this.ownedGeos.push(waterGeo);
    this.ownedMats.push(waterMat);
    this.waterMat.push(waterMat);
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.set(LAKE.x, WATER_LEVEL, LAKE.z);
    this.group.add(this.waterMesh);

    // Outer ocean skirt kept inside sky dome radius (2800m) so water never clips through horizon sky.
    const oceanGeo = new THREE.RingGeometry(1180, 2450, 64).rotateX(-Math.PI / 2);
    this.ownedGeos.push(oceanGeo);
    const ocean = new THREE.Mesh(oceanGeo, waterMat);
    ocean.position.y = WATER_LEVEL - 0.15;
    this.group.add(ocean);
  }

  private buildJapaneseLandmarks() {
    // 1. Horizon X Festival Start Gantry Arch placed 15m ahead of grid with countdown lights facing back toward drivers!
    const fest = this.graph.segments.get('festival_straight')!;
    const gIdx = Math.min(fest.samples.length - 1, 5);
    const p0 = fest.samples[gIdx];
    const ry0 = Math.atan2(fest.tangents[gIdx].x, fest.tangents[gIdx].z);
    const archGroup = new THREE.Group();
    archGroup.position.set(p0.x, p0.y, p0.z);
    archGroup.rotation.y = ry0;
    const steel = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.4, metalness: 0.8 });
    const neonPink = new THREE.MeshStandardMaterial({ color: '#ec4899', emissive: '#ec4899', emissiveIntensity: 1.6, roughness: 0.2 });
    this.ownedMats.push(steel, neonPink);
    this.nightEmissives.push({ mat: neonPink, base: 1.6 });

    for (const sx of [-1, 1]) {
      const postGeo = new THREE.BoxGeometry(0.9, 8.5, 1.2);
      this.ownedGeos.push(postGeo);
      const post = new THREE.Mesh(postGeo, steel);
      post.position.set(sx * (fest.halfWidth + 1.1), 4.25, 0);
      post.castShadow = true;
      archGroup.add(post);
      this.addCollider({
        id: `gantry_post_${sx}`, x: p0.x + fest.rights[gIdx].x * sx * (fest.halfWidth + 1.1),
        y: p0.y + 4, z: p0.z + fest.rights[gIdx].z * sx * (fest.halfWidth + 1.1),
        hx: 0.65, hy: 4.5, hz: 0.75, ry: ry0, r: 0,
      });
    }
    const beamGeo = new THREE.BoxGeometry((fest.halfWidth + 1.6) * 2, 1.4, 1.3);
    const trimGeo = new THREE.BoxGeometry((fest.halfWidth + 1.6) * 2, 0.2, 1.42);
    this.ownedGeos.push(beamGeo, trimGeo);
    const beam = new THREE.Mesh(beamGeo, steel);
    beam.position.y = 8.1;
    const trim = new THREE.Mesh(trimGeo, neonPink);
    trim.position.y = 7.45;
    archGroup.add(beam, trim);

    // 4 real start/drag countdown lights on the arch facing approaching grid drivers (-Z local).
    for (let i = 0; i < 4; i++) {
      const lm = new THREE.MeshBasicMaterial({ color: '#27272a', toneMapped: false });
      this.ownedMats.push(lm);
      this.gantryLights.push(lm);
      const lg = new THREE.CircleGeometry(0.32, 16);
      this.ownedGeos.push(lg);
      const lamp = new THREE.Mesh(lg, lm);
      lamp.position.set(-2.4 + i * 1.6, 8.1, -0.72);
      lamp.rotation.y = Math.PI;
      archGroup.add(lamp);
    }
    this.getChunk(p0.x, p0.z).add(archGroup);

    // 2. Vermilion Torii-inspired shrine gate in Sora Valley with colliders & road tangent alignment!
    const toriiHit = this.graph.nearestRoad(-520, 40, 2);
    const toriiRy = toriiHit ? Math.atan2(toriiHit.tangent.x, toriiHit.tangent.z) : 0;
    const toriiPos = toriiHit
      ? new THREE.Vector3(toriiHit.point.x, toriiHit.point.y, toriiHit.point.z)
      : new THREE.Vector3(-520, this.graph.heightAt(-520, 40), 40);
    const toriiMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.52, metalness: 0.08 });
    const toriiCap = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.65 });
    this.ownedMats.push(toriiMat, toriiCap);
    const torii = new THREE.Group();
    torii.position.copy(toriiPos);
    torii.rotation.y = toriiRy;
    const colGeo = new THREE.CylinderGeometry(0.45, 0.52, 9.2, 12);
    this.ownedGeos.push(colGeo);
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(colGeo, toriiMat);
      col.position.set(sx * 9.5, 4.6, 0);
      col.castShadow = true;
      torii.add(col);
      const wx = toriiPos.x + Math.cos(toriiRy) * sx * 9.5;
      const wz = toriiPos.z - Math.sin(toriiRy) * sx * 9.5;
      this.addCollider({ id: `torii_col_${sx}`, x: wx, y: toriiPos.y + 4.5, z: wz, hx: 0, hy: 4.6, hz: 0, ry: 0, r: 0.56 });
    }
    const nukiGeo = new THREE.BoxGeometry(22.5, 0.75, 0.65);
    const kasagiGeo = new THREE.BoxGeometry(25.5, 0.9, 1.4);
    this.ownedGeos.push(nukiGeo, kasagiGeo);
    const nuki = new THREE.Mesh(nukiGeo, toriiMat);
    nuki.position.y = 7.4;
    const kasagi = new THREE.Mesh(kasagiGeo, toriiCap);
    kasagi.position.y = 9.25;
    torii.add(nuki, kasagi);
    this.getChunk(toriiPos.x, toriiPos.z).add(torii);

    // 3. Shin-Minato Neon Billboards mounted on steel poles (no floating panels!).
    const neonColors = ['#ec4899', '#06b6d4', '#f59e0b', '#8b5cf6', '#10b981'];
    const neonMats = neonColors.map((col) => {
      const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.4, roughness: 0.25 });
      this.ownedMats.push(m);
      this.nightEmissives.push({ mat: m, base: 1.4 });
      return m;
    });
    const panelGeo = new THREE.BoxGeometry(0.35, 3.2, 8.2);
    const bbPoleGeo = new THREE.BoxGeometry(0.28, 8.6, 0.28);
    this.ownedGeos.push(panelGeo, bbPoleGeo);
    const urban = [...this.graph.segments.values()].filter((s) => s.roadType === 'urban');
    let bi = 0;
    for (const seg of urban) {
      for (let i = 6; i < seg.samples.length - 6; i += 14) {
        const p = seg.samples[i];
        const r = seg.rights[i];
        const side = bi % 2 ? 1 : -1;
        const bx = p.x + r.x * side * (seg.halfWidth + 7.5);
        const bz = p.z + r.z * side * (seg.halfWidth + 7.5);
        const bry = Math.atan2(seg.tangents[i].x, seg.tangents[i].z);
        const panel = new THREE.Mesh(panelGeo, neonMats[bi % neonMats.length]);
        panel.position.set(bx, p.y + 8.5, bz);
        panel.rotation.y = bry;
        const pole = new THREE.Mesh(bbPoleGeo, steel);
        pole.position.set(bx, p.y + 4.3, bz);
        const ch = this.getChunk(bx, bz);
        ch.add(panel, pole);
        this.addCollider({ id: `bb_pole_${bi}`, x: bx, y: p.y + 4.0, z: bz, hx: 0, hy: 4.3, hz: 0, ry: 0, r: 0.28 });
        bi++;
      }
    }

    // 4. Drag strip Christmas Tree lights & Launch ramps matching RoadGraph analytical ramps!
    const drag = this.graph.segments.get('festival_drag')!;
    const dp = drag.samples[2];
    const treeMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.5, metalness: 0.7 });
    this.ownedMats.push(treeMat);
    const treeGeo = new THREE.BoxGeometry(0.55, 3.8, 0.55);
    this.ownedGeos.push(treeGeo);
    const tree = new THREE.Mesh(treeGeo, treeMat);
    tree.position.set(dp.x - 11.2, dp.y + 1.9, dp.z);
    this.getChunk(tree.position.x, tree.position.z).add(tree);
    this.addCollider({ id: 'drag_tree', x: tree.position.x, y: dp.y + 1.9, z: tree.position.z, hx: 0.3, hy: 1.9, hz: 0.3, ry: 0, r: 0 });

    // Real-world sloped Danger Sign launch ramps matching RoadGraph.ramps identically!
    const rampMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.55 });
    this.ownedMats.push(rampMat);
    for (const r of this.graph.ramps) {
      const slopeLen = Math.hypot(r.halfLength * 2, r.rise);
      const pitch = -Math.atan2(r.rise, r.halfLength * 2);
      const rampGeo = new THREE.BoxGeometry(r.halfWidth * 2, 0.32, slopeLen);
      this.ownedGeos.push(rampGeo);
      const ramp = new THREE.Mesh(rampGeo, rampMat);
      ramp.position.set(r.x, r.y + r.rise * 0.5 - 0.12, r.z);
      ramp.rotation.order = 'YXZ';
      ramp.rotation.set(pitch, r.ry, 0);
      ramp.receiveShadow = true;
      ramp.castShadow = true;
      this.getChunk(r.x, r.z).add(ramp);
    }

    // 5. Japanese Touge reflective delineator posts (yūdō-hyō) along outer mountain curves!
    const delinPoleGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.05, 6);
    const delinHeadGeo = new THREE.BoxGeometry(0.14, 0.18, 0.08);
    const delinPostMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.6 });
    const delinRedMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.5, roughness: 0.25 });
    this.ownedGeos.push(delinPoleGeo, delinHeadGeo);
    this.ownedMats.push(delinPostMat, delinRedMat);
    this.nightEmissives.push({ mat: delinRedMat, base: 1.5 });
    for (const seg of this.graph.segmentList) {
      if (seg.roadType !== 'touge') continue;
      for (let i = 2; i < seg.samples.length - 2; i += 3) {
        const curv = seg.curvatures[i];
        if (Math.abs(curv) < 0.008) continue;
        const outside = curv > 0 ? -1 : 1;
        const p = seg.samples[i];
        const r = seg.rights[i];
        const dx = p.x + r.x * outside * (seg.halfWidth + 0.9);
        const dz = p.z + r.z * outside * (seg.halfWidth + 0.9);
        const post = new THREE.Mesh(delinPoleGeo, delinPostMat);
        post.position.set(dx, p.y + 0.52, dz);
        const refl = new THREE.Mesh(delinHeadGeo, delinRedMat);
        refl.position.set(dx, p.y + 0.92, dz);
        refl.rotation.y = Math.atan2(seg.tangents[i].x, seg.tangents[i].z);
        this.getChunk(dx, dz).add(post, refl);
      }
    }
  }

  private buildActivityBeacons() {
    const colorMap: Record<string, number> = {
      landmark: 0x38bdf8,
      speed_trap: 0xf43f5e,
      drift_zone: 0x22d3ee,
      danger_sign: 0xf97316,
      barn_find: 0xeab308,
      property: 0xa855f7,
    };
    for (let i = 0; i < WORLD_ACTIVITIES.length; i++) {
      const a = WORLD_ACTIVITIES[i];
      const geo = new THREE.TorusGeometry(2.6, 0.16, 8, 28);
      const mat = new THREE.MeshBasicMaterial({ color: colorMap[a.kind] ?? 0xffffff, transparent: true, opacity: 0.72, toneMapped: false });
      this.ownedGeos.push(geo);
      this.ownedMats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      const baseY = this.graph.heightAt(a.x, a.z) + 4.5;
      m.position.set(a.x, baseY, a.z);
      m.rotation.x = Math.PI / 2;
      this.getChunk(a.x, a.z).add(m);
      this.beaconMeshes.push({ mesh: m, baseY, phase: i * 0.9 });
    }
  }

  private free(x: number, z: number, r: number, roadClear = 4) {
    const hit = this.graph.nearestRoad(x, z, 2);
    if (hit && hit.dist < hit.segment.halfWidth + roadClear + r * 0.85) return false;
    return !this.footprints.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < (f.r + r) ** 2);
  }

  private put(id: string, x: number, z: number, ry = 0, s = 1, y?: number) {
    const yy = y ?? this.graph.terrainHeightRaw(x, z);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, yy, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
      new THREE.Vector3(s, s, s)
    );
    let list = this.placements.get(id);
    if (!list) {
      list = [];
      this.placements.set(id, list);
    }
    list.push(m);
    this.instanceTotal++;
  }

  private populate(sizes: Map<string, THREE.Vector3>, vegScale: number) {
    let seed = 4219;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const circle = (id: string, x: number, y: number, z: number, r: number, hy = 2.5) =>
      this.addCollider({ id, x, y, z, hx: 0, hy, hz: 0, ry: 0, r });
    const box = (id: string, x: number, y: number, z: number, hx: number, hy: number, hz: number, ry: number) =>
      this.addCollider({ id, x, y, z, hx, hy, hz, ry, r: 0 });

    const placeBuilding = (id: string, x: number, z: number, ry: number, s = 1) => {
      const sz = sizes.get(id);
      if (!sz) return false;
      const r = (Math.max(sz.x, sz.z) / 2) * s;
      if (!this.free(x, z, r, 4)) return false;
      const y = this.graph.terrainHeightRaw(x, z);
      this.footprints.push({ x, z, r });
      this.put(id, x, z, ry, s, y);
      box(`b_${id}_${x.toFixed(0)}_${z.toFixed(0)}`, x, y + (sz.y * s) / 2, z, (sz.x / 2) * s * 0.92, (sz.y / 2) * s, (sz.z / 2) * s * 0.92, ry);
      return true;
    };

    // Festival grandstands, crowd, flags, tyres & lamps!
    const fest = this.graph.segments.get('festival_straight')!;
    for (let i = 4; i < fest.samples.length - 4; i += 6) {
      const p = fest.samples[i];
      const r = fest.rights[i];
      const ry = Math.atan2(fest.tangents[i].x, fest.tangents[i].z);
      for (const side of [-1, 1]) {
        const fx = p.x + r.x * side * (fest.halfWidth + 2.8);
        const fz = p.z + r.z * side * (fest.halfWidth + 2.8);
        this.put('flag', fx, fz, ry + Math.PI / 2, 0.9, p.y);
        if (i % 12 === 4) {
          const sx = p.x + r.x * side * (fest.halfWidth + 11);
          const sz = p.z + r.z * side * (fest.halfWidth + 11);
          this.put('stand', sx, sz, ry + (side > 0 ? Math.PI : 0), 1, p.y);
          const sSize = sizes.get('stand');
          if (sSize) {
            box(`stand_${i}_${side}`, sx, p.y + sSize.y / 2, sz, sSize.x / 2, sSize.y / 2, sSize.z / 2, ry);
            this.footprints.push({ x: sx, z: sz, r: 11 });
          }
        }
        if (i < 24) {
          const cx = p.x + r.x * side * (fest.halfWidth + 2.1);
          const cz = p.z + r.z * side * (fest.halfWidth + 2.1);
          this.put('crowd', cx, cz, ry + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 1, p.y);
        }
      }
    }

    // Shin-Minato Tokyo-inspired high-rise skyline & street furniture!
    const towers = ['bld1', 'bld2', 'bld3', 'bld4', 'bld5', 'bld6', 'tower'];
    for (const seg of this.graph.segmentList) {
      if (seg.roadType === 'urban') {
        for (let i = 0; i < seg.samples.length; i += 4) {
          const p = seg.samples[i];
          const r = seg.rights[i];
          const ry = Math.atan2(seg.tangents[i].x, seg.tangents[i].z);
          for (const side of [-1, 1]) {
            const id = pick(towers);
            const sz = sizes.get(id);
            if (!sz) continue;
            for (const off of [9, 32, 65]) {
              const bx = p.x + r.x * side * (seg.halfWidth + off + sz.z / 2);
              const bz = p.z + r.z * side * (seg.halfWidth + off + sz.z / 2);
              if (placeBuilding(id, bx, bz, ry + (side > 0 ? -Math.PI / 2 : Math.PI / 2))) break;
            }
          }
          if (i % 8 === 0) {
            for (const side of [-1, 1]) {
              const lx = p.x + r.x * side * (seg.halfWidth + 1.5);
              const lz = p.z + r.z * side * (seg.halfWidth + 1.5);
              this.put('lamp', lx, lz, ry + (side > 0 ? Math.PI / 2 : -Math.PI / 2), 1, p.y);
              circle(`lamp_${seg.id}_${i}_${side}`, lx, p.y + 3, lz, 0.25, 3);
            }
          }
        }
      }

      // Touge hairpins: guardrails & jersey barriers on outside bends!
      if (seg.roadType === 'touge' || seg.roadType === 'coast') {
        for (let i = 2; i < seg.samples.length - 2; i += 2) {
          const p = seg.samples[i];
          const r = seg.rights[i];
          const ry = Math.atan2(seg.tangents[i].x, seg.tangents[i].z);
          const curv = seg.curvatures[i];
          if (Math.abs(curv) > 0.012) {
            const outside = curv > 0 ? -1 : 1;
            const jx = p.x + r.x * outside * (seg.halfWidth + 1.9);
            const jz = p.z + r.z * outside * (seg.halfWidth + 1.9);
            this.put('jersey', jx, jz, ry + Math.PI / 2, 1, p.y);
            box(`j_${seg.id}_${i}`, jx, p.y + 0.5, jz, 0.9, 0.6, 0.25, ry + Math.PI / 2);
          } else if (seg.roadType === 'touge' && i % 4 === 0) {
            for (const side of [-1, 1]) {
              const gx = p.x + r.x * side * (seg.halfWidth + 1.6);
              const gz = p.z + r.z * side * (seg.halfWidth + 1.6);
              this.put('guard', gx, gz, ry + Math.PI / 2, 1, p.y);
            }
          }
        }
      }

      // Rural houses (throttle house3 which is 47k tris / 48 mats for browser performance!)
      if (seg.roadType === 'rural') {
        for (let i = 6; i < seg.samples.length - 6; i += 14) {
          const p = seg.samples[i];
          const r = seg.rights[i];
          const ry = Math.atan2(seg.tangents[i].x, seg.tangents[i].z);
          const side = rnd() < 0.5 ? -1 : 1;
          const choice = rnd() < 0.14 ? 'house3' : pick(['house1', 'house2', 'oldgarage']);
          placeBuilding(choice, p.x + r.x * side * (seg.halfWidth + 20 + rnd() * 24), p.z + r.z * side * (seg.halfWidth + 20 + rnd() * 24), ry);
        }
      }
    }

    // Barn-find physical barns!
    placeBuilding('oldgarage', -640, -60, 0.6);
    placeBuilding('oldgarage', 420, -575, -0.4);
    placeBuilding('warehouse', -200, -430, 0);
    placeBuilding('lighthouse', 350, -260, 1.2);
    circle('lighthouse_c', 350, 4, -260, 4.0, 8);

    // Lake piers & rowboats
    for (const ang of [0.15, 1.0, 3.8]) {
      const x = LAKE.x + Math.cos(ang) * (LAKE.r - 12);
      const z = LAKE.z + Math.sin(ang) * (LAKE.r - 12);
      this.put('pier', x, z, -ang - Math.PI / 2, 1.3, WATER_LEVEL - 0.55);
      for (let b = 0; b < 2; b++) {
        this.put('rowboat', x - Math.cos(ang) * (10 + b * 6), z - Math.sin(ang) * (10 + b * 6), rnd() * 6, 1, WATER_LEVEL - 0.25);
      }
    }

    // Vegetation & cliffs scaled by quality profile!
    const treeBudget = Math.round(3200 * vegScale);
    for (let n = 0; n < treeBudget; n++) {
      const x = (rnd() - 0.5) * 2050;
      const z = (rnd() - 0.5) * 2050;
      const h = this.graph.terrainHeightRaw(x, z);
      if (h < WATER_LEVEL + 0.8) continue;
      if (!this.free(x, z, 2.2, 5)) continue;
      const d = this.graph.districtAt(x, z);
      if (d === 'metro' && rnd() < 0.72) continue;
      const id = d === 'touge' ? pick(['pine', 'pine', 'pine', 'rock']) : d === 'coast' ? pick(['palm', 'palm', 'oak']) : pick(['oak', 'pine', 'rock']);
      const s = 0.7 + rnd() * 0.85;
      this.put(id, x, z, rnd() * 6, id === 'rock' ? s * 1.4 : s, h);
      circle(`v_${n}`, x, h + 1.5, z, id === 'rock' ? 1.2 * s : 0.48 * s, 2.5);
    }

    const shrubBudget = Math.round(1400 * vegScale);
    for (let n = 0; n < shrubBudget; n++) {
      const seg = pick(this.graph.segmentList);
      if (seg.roadType === 'urban' || seg.roadType === 'bridge') continue;
      const i = Math.floor(rnd() * seg.samples.length);
      const p = seg.samples[i];
      const r = seg.rights[i];
      const side = rnd() < 0.5 ? -1 : 1;
      const x = p.x + r.x * side * (seg.halfWidth + 2.5 + rnd() * 14);
      const z = p.z + r.z * side * (seg.halfWidth + 2.5 + rnd() * 14);
      const h = this.graph.terrainHeightRaw(x, z);
      if (h < WATER_LEVEL + 0.5) continue;
      this.put(rnd() < 0.5 ? 'fern' : 'shrub', x, z, rnd() * 6, 0.8 + rnd() * 0.9, h);
    }

    for (let n = 0; n < 80; n++) {
      const x = (rnd() - 0.5) * 1800;
      const z = 300 + rnd() * 680;
      if (this.free(x, z, 11, 8)) {
        const h = this.graph.terrainHeightRaw(x, z);
        this.put('cliff', x, z, rnd() * 6, 1.1 + rnd() * 1.8, h - 1.5);
        circle(`cl_${n}`, x, h + 4, z, 5.5, 6);
        this.footprints.push({ x, z, r: 7 });
      }
    }

    // Horizon ring of dramatic alpine peaks
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.2;
      this.put('mountain', Math.cos(a) * 1480, Math.sin(a) * 1480, rnd() * 6, 2.0 + rnd() * 1.2, -16);
    }
  }

  private instantiate(templates: Map<string, THREE.Group>, anisotropy = 8) {
    const tmp = new THREE.Matrix4();
    const shadowExempt = new Set(['fern', 'shrub', 'mountain', 'cliff', 'crowd', 'flag', 'cone', 'barrel', 'hydrant', 'rowboat', 'tyres']);

    for (const [id, list] of this.placements) {
      const tpl = templates.get(id);
      if (!tpl) continue;
      const byChunk = new Map<string, THREE.Matrix4[]>();
      for (const m of list) {
        const k = id === 'mountain' ? 'horizon' : `${Math.floor(m.elements[12] / CHUNK_SIZE)},${Math.floor(m.elements[14] / CHUNK_SIZE)}`;
        let arr = byChunk.get(k);
        if (!arr) {
          arr = [];
          byChunk.set(k, arr);
        }
        arr.push(m);
      }

      tpl.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const mat = srcMat.clone() as THREE.MeshStandardMaterial;
        this.ownedMats.push(mat);

        const ensureTex = (tex: THREE.Texture | null | undefined, isColor: boolean) => {
          if (!tex) return;
          const wantCs = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          if (tex.colorSpace !== wantCs || tex.anisotropy !== anisotropy) {
            tex.colorSpace = wantCs;
            tex.anisotropy = anisotropy;
            tex.needsUpdate = true;
          }
        };
        ensureTex(mat.map, true);
        ensureTex(mat.emissiveMap, true);
        ensureTex(mat.normalMap, false);
        ensureTex(mat.roughnessMap, false);
        ensureTex(mat.metalnessMap, false);

        // Distinguish actual leaf/frond cutout materials from tree bark trunks!
        const matName = mat.name || '';
        const isBark = /bark|trank|trunk|wood|stem|lambert5sg/i.test(matName);
        const isLeafCard =
          (id === 'oak' && /branches|leaf|foliage/i.test(matName)) ||
          (id === 'pine' && /leav|needle/i.test(matName)) ||
          (id === 'palm' && !isBark) ||
          id === 'fern' ||
          id === 'shrub';

        if (isLeafCard || id === 'crowd' || id === 'flag') {
          mat.side = THREE.DoubleSide;
          if (isLeafCard || id === 'crowd') {
            if (mat.transparent || mat.alphaTest > 0) {
              mat.transparent = false;
              mat.depthWrite = true;
              mat.alphaTest = 0.45;
            }
          }
          if (isLeafCard && mat.map) {
            // Subtle sunlit translucency only during daytime (avoid glowing trees at midnight!).
            this.foliageMats.push(mat);
          }
        } else if (id === 'lamp' && /light/i.test(matName)) {
          mat.emissive.set('#fde68a');
          mat.emissiveIntensity = 0;
          this.nightEmissives.push({ mat, base: 1.5 });
        } else if (mat.transparent && mat.opacity >= 0.98 && !/glass|window|wire_/i.test(matName)) {
          mat.transparent = false;
          mat.depthWrite = true;
        }
        if (id === 'mountain') {
          mat.fog = true;
          mat.color.set('#94a3b8');
        }

        for (const [k, mats] of byChunk) {
          const inst = new THREE.InstancedMesh(mesh.geometry, mat, mats.length);
          for (let i = 0; i < mats.length; i++) {
            inst.setMatrixAt(i, tmp.multiplyMatrices(mats[i], mesh.matrixWorld));
          }
          inst.computeBoundingSphere();
          inst.castShadow = !shadowExempt.has(id);
          inst.receiveShadow = id !== 'mountain';
          this.instancedMeshes.push(inst);
          if (k === 'horizon') {
            this.group.add(inst);
          } else {
            const [gx, gz] = k.split(',').map(Number);
            this.getChunk(gx * CHUNK_SIZE + 1, gz * CHUNK_SIZE + 1).add(inst);
            const lodDist =
              id === 'fern' || id === 'shrub' ? 180 :
              id === 'crowd' || id === 'cone' || id === 'hydrant' ? 280 :
              id === 'pine' || id === 'oak' || id === 'palm' || id === 'rock' ? 520 : 0;
            if (lodDist > 0 && inst.boundingSphere) {
              const c = inst.boundingSphere.center;
              this.lodMeshes.push({ mesh: inst, x: c.x, z: c.z, maxDist: lodDist });
            }
          }
        }
      });
    }
  }

  /** Updates dynamic GPS route ribbon drawn right above the road! */
  setGpsRibbon(waypoints: THREE.Vector3[] | null) {
    if (this.gpsLine) {
      this.gpsLine.removeFromParent();
      this.gpsLine.geometry.dispose();
      (this.gpsLine.material as THREE.Material).dispose();
      this.gpsLine = null;
    }
    if (!waypoints || waypoints.length < 2) return;
    const pts = waypoints.map((p) => new THREE.Vector3(p.x, p.y + 0.65, p.z));
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.9 });
    this.gpsLine = new THREE.Line(geo, mat);
    this.group.add(this.gpsLine);
  }

  setGantryLights(stage: number) {
    // stage: 0 = off, 1..3 = amber countdown, 4 = green GO!
    this.gantryLights.forEach((m, i) => {
      if (stage === 0) m.color.set('#27272a');
      else if (stage === 4) m.color.set('#22c55e');
      else m.color.set(i < stage ? '#f59e0b' : '#450a0a');
    });
  }

  applySeason(season: SeasonType) {
    if (this.lastSeason === season) return;
    this.lastSeason = season;
    const tint = SEASON_TINTS[season];
    const white = new THREE.Color(0xffffff);
    const leafCol = new THREE.Color(tint.foliage);
    // Gentle multiplicative blend preserves original crisp leaf textures instead of flattening them!
    const blended = white.clone().lerp(leafCol, season === 'summer' ? 0.16 : 0.36);
    for (const m of this.foliageMats) {
      m.color.copy(blended);
    }
    if (this.terrainGeo && this.terrainBaseColors) {
      const pos = this.terrainGeo.attributes.position as THREE.BufferAttribute;
      const col = this.terrainGeo.attributes.color as THREE.BufferAttribute;
      const base = this.terrainBaseColors;
      const g = new THREE.Color(tint.grass);
      const snow = new THREE.Color('#dbeafe');
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > tint.snowLine) {
          col.setXYZ(i, snow.r, snow.g, snow.b);
        } else if (y > 0.8 && y <= 28) {
          col.setXYZ(i, base[i * 3] * 0.6 + g.r * 0.4, base[i * 3 + 1] * 0.6 + g.g * 0.4, base[i * 3 + 2] * 0.6 + g.b * 0.4);
        } else {
          col.setXYZ(i, base[i * 3], base[i * 3 + 1], base[i * 3 + 2]);
        }
      }
      col.needsUpdate = true;
    }
  }

  setWetness(wetness: number) {
    if (this.asphaltMat) {
      this.asphaltMat.roughness = THREE.MathUtils.lerp(0.84, 0.22, wetness);
      this.asphaltMat.metalness = THREE.MathUtils.lerp(0.04, 0.28, wetness);
    }
    if (this.terrainMat) {
      this.terrainMat.roughness = THREE.MathUtils.lerp(0.98, 0.52, wetness);
    }
  }

  setNightFactor(nightFactor: number) {
    for (const item of this.nightEmissives) {
      // Midday off (0.0); glows cleanly across dusk & night.
      item.mat.emissiveIntensity = item.base * Math.min(1.6, nightFactor * 1.45);
    }
  }

  /** Streams chunks in/out around the camera position based on quality chunkRadius and drawDistScale. */
  update(cam: THREE.Vector3, dt: number, chunkRadius = 3, drawDistScale = 1.0) {
    const maxDist = (chunkRadius + 0.85) * CHUNK_SIZE * Math.max(0.6, drawDistScale);
    let active = 0;
    for (const chunk of this.chunks.values()) {
      const dist = Math.hypot(chunk.userData.cx - cam.x, chunk.userData.cz - cam.z);
      const vis = dist <= maxDist;
      chunk.visible = vis;
      if (vis) active++;
    }
    this.activeChunkCount = active;

    // Fine-grained distance LOD culling only inside visible chunks.
    for (let i = 0; i < this.lodMeshes.length; i++) {
      const lm = this.lodMeshes[i];
      if (lm.mesh.parent && !lm.mesh.parent.visible) continue;
      lm.mesh.visible = Math.hypot(lm.x - cam.x, lm.z - cam.z) <= lm.maxDist * drawDistScale;
    }

    if (dt > 0) {
      this.animTime += dt;
      // Animate water normal ripples only when unpaused.
      for (const wm of this.waterMat) {
        if (wm.normalMap) {
          wm.normalMap.offset.x += dt * 0.01;
          wm.normalMap.offset.y += dt * 0.006;
        }
      }
      // Subtle floating animation on open-world activity beacons.
      const t = this.animTime * 2.0;
      for (const b of this.beaconMeshes) {
        b.mesh.position.y = b.baseY + Math.sin(t + b.phase) * 0.55;
        b.mesh.rotation.z = t * 0.5 + b.phase;
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.setGpsRibbon(null);
    for (const inst of this.instancedMeshes) inst.dispose();
    this.instancedMeshes = [];
    this.ownedGeos.forEach((g) => g.dispose());
    this.ownedMats.forEach((m) => m.dispose());
    this.ownedTex.forEach((t) => t.dispose());
    this.ownedGeos = [];
    this.ownedMats = [];
    this.ownedTex = [];
    this.chunks.clear();
    this.lodMeshes = [];
    this.colliders.length = 0;
    this.colliderGrid.clear();
    this.placements.clear();
  }
}
