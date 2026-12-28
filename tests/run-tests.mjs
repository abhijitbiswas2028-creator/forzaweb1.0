import assert from 'node:assert/strict';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createMultiplayerServer } from '../server/mp-server.mjs';

const cacheRoot = path.join(process.cwd(), 'node_modules', '.cache');
await fs.mkdir(cacheRoot, { recursive: true });
const tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'fhx-test-'));

async function bundle(entry, outfile) {
  const out = path.join(tmpDir, outfile);
  await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: ['@dimforge/rapier3d-compat'],
    logLevel: 'silent',
  });
  return import(pathToFileURL(out).href);
}

const results = [];
async function test(tier, name, fn) {
  const t0 = performance.now();
  await fn();
  const ms = (performance.now() - t0).toFixed(1);
  results.push({ tier, name, ms });
  console.log(`  PASS  [${tier}] ${name} (${ms} ms)`);
}

try {
  console.log('\nForza Horizon X — Unit, Integration, Regression & System Test Suite\n');

  const roadMod = await bundle('src/game/roadGraph.ts', 'roadGraph.mjs');
  const vehMod = await bundle('src/game/vehicles.ts', 'vehicles.mjs');
  const physMod = await bundle('src/game/physics.ts', 'physics.mjs');
  const aiMod = await bundle('src/game/ai.ts', 'ai.mjs');
  const saveMod = await bundle('src/game/storage.ts', 'storage.mjs');
  const labMod = await bundle('src/game/eventlab.ts', 'eventlab.mjs');
  const evtMod = await bundle('src/game/events.ts', 'events.mjs');
  const rendMod = await bundle('src/game/renderer.ts', 'renderer.mjs');

  const { RoadGraph, WORLD_ACTIVITIES } = roadMod;
  const { computeEffectiveSpecs, VEHICLE_PROFILES } = vehMod;
  const { ensureRapier, PhysicsWorld } = physMod;
  const { computeAiRaceInput, createInitialTraffic, updateTrafficAgents } = aiMod;
  const { createDefaultSave, migrateAndValidateSave } = saveMod;
  const { validateCustomEvent, createBlankCustomEvent } = labMod;
  const { EVENT_CATALOG, buildEventRoute } = evtMod;
  const { probeWebGpu, QUALITY_SPECS } = rendMod;

  const graph = new RoadGraph();
  const assists = {
    abs: true, tcs: true, esc: true, steeringAssist: 0.3,
    transmission: 'auto', difficulty: 'pro', autoDrive: false, cosmeticDamageOnly: false,
  };
  const stdWheels = [
    { n: 'FL', c: [0.85, 0.34, 1.3], r: 0.34 },
    { n: 'FR', c: [-0.85, 0.34, 1.3], r: 0.34 },
    { n: 'RL', c: [0.85, 0.34, -1.3], r: 0.34 },
    { n: 'RR', c: [-0.85, 0.34, -1.3], r: 0.34 },
  ];

  // ===================== UNIT TESTS =====================
  await test('UNIT', 'RoadGraph: integrity check (all nodes connected, 0 NaNs, endpoint continuity)', () => {
    const res = graph.verifyIntegrity();
    assert.equal(res.ok, true, `Graph integrity errors: ${res.errors.join('; ')}`);
    assert.equal(res.disconnectedNodes.length, 0);
    assert.ok(res.maxEndpointErrorM < 0.05, `Endpoint mismatch: ${res.maxEndpointErrorM}m`);
    assert.ok(graph.segmentList.length >= 16, 'Expected >= 16 segments including Proving Ground');
    assert.ok(graph.segments.has('proving_ground_north'));
    assert.ok(graph.segments.has('proving_ground_gravel'));
    assert.ok(WORLD_ACTIVITIES.length >= 15);
  });

  await test('UNIT', 'RoadGraph: A* GPS route calculation across districts', () => {
    const route = graph.findRoute(-240, -510, -40, 680);
    assert.ok(route && route.segmentIds.length >= 2 && route.distanceM > 500 && route.etaS > 10);
    const localRoute = graph.findRoute(-200, -510, 100, -510);
    assert.ok(localRoute && localRoute.distanceM > 200);
  });

  await test('UNIT', 'Vehicles: 19 profiles, upgrade PI delta, tuning physics mutation', () => {
    assert.equal(Object.keys(VEHICLE_PROFILES).length, 19);
    const stock = computeEffectiveSpecs('r34', 265, 0.45);
    const tuned = computeEffectiveSpecs('r34', 265, 0.45, {
      upgrades: { engine: 3, turbo: 3, intake: 2, exhaust: 2, transmission: 2, differential: 2, suspension: 2, brakes: 3, tyres: 3, weight: 3, aero: 2 },
      tuning: {
        tyrePressureFront: 31, tyrePressureRear: 31, finalDrive: 3.4, camberFront: -1.8, camberRear: -1.4,
        toeFront: 0, springStiffness: 1.35, damping: 1.25, rideHeight: -0.04, antiRollFront: 1.2, antiRollRear: 1.1,
        brakeBalance: 0.65, diffLock: 0.75, downforce: 0.85,
      },
    });
    assert.ok(tuned.pi > stock.pi + 80);
    assert.ok(tuned.powerHp > stock.powerHp && tuned.massKg < stock.massKg && tuned.gripMu > stock.gripMu);
    assert.ok(tuned.springRate > stock.springRate && tuned.diffLock > stock.diffLock);
  });

  await test('UNIT', 'Events: all 10 events across 9 disciplines build valid routes', () => {
    assert.ok(EVENT_CATALOG.length >= 10);
    const disciplines = new Set(EVENT_CATALOG.map((e) => e.discipline));
    for (const d of ['circuit', 'street', 'touge', 'drag', 'drift', 'time_attack', 'rally', 'rush', 'showcase']) {
      assert.ok(disciplines.has(d), `Missing discipline ${d}`);
      const ev = EVENT_CATALOG.find((e) => e.discipline === d);
      const r = buildEventRoute(ev, graph);
      assert.ok(r.points.length >= 10 && r.checkpoints.length >= 2 && r.lengthM > 200);
    }
  });

  await test('UNIT', 'Storage: v1->v2 migration, clamping & corruption recovery', () => {
    const migrated = migrateAndValidateSave({ car: 'r34', bestLap: 91.4, bestDrift: 1200, muted: true, quality: 'low', credits: -999999 });
    assert.equal(migrated.version, 2);
    assert.equal(migrated.car, 'r34');
    assert.equal(migrated.audio.muted, true);
    assert.equal(migrated.quality, 'low');
    assert.equal(migrated.credits, 0);
    assert.equal(migrated.preferWebGpu, false);
    assert.deepEqual(migrateAndValidateSave('corrupt').version, createDefaultSave().version);
  });

  await test('UNIT', 'EventLab: accepts valid event & rejects bad/injection payloads', () => {
    assert.equal(validateCustomEvent(createBlankCustomEvent('Midnight Touge')).ok, true);
    const bad = validateCustomEvent({
      name: 'x', discipline: 'flying_saucer',
      checkpoints: [{ x: 99999, z: 0 }],
      props: [{ assetId: '<script>alert(1)</script>', x: 0, z: 0 }],
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 3);
  });

  await test('UNIT', 'Renderer: WebGPU probe falls back cleanly in non-GPU env & quality tiers valid', async () => {
    const probe = await probeWebGpu();
    assert.equal(probe.available, false);
    assert.ok(probe.reason.length > 5);
    assert.ok(QUALITY_SPECS.low.shadows === false && QUALITY_SPECS.ultra.shadowSize === 4096);
  });

  // ===================== INTEGRATION TESTS =====================
  await test('INTEGRATION', 'Assets: 78 manifest files + 19 thumbs verified on disk with GLB v2 headers', async () => {
    const manifest = JSON.parse(await fs.readFile('src/assets/asset-manifest.json', 'utf8'));
    assert.equal(manifest.assets.length, 78);
    for (const a of manifest.assets) {
      const st = await fs.stat(a.file);
      assert.equal(st.size, a.bytes, `Byte size mismatch for ${a.file}`);
      if (a.file.endsWith('.glb')) {
        const fh = await fs.open(a.file, 'r');
        const hdr = Buffer.alloc(12);
        await fh.read(hdr, 0, 12, 0);
        await fh.close();
        assert.equal(hdr.toString('ascii', 0, 4), 'glTF', `Bad magic in ${a.file}`);
        assert.equal(hdr.readUInt32LE(4), 2, `Bad glTF version in ${a.file}`);
      }
    }
    const thumbs = (await fs.readdir('src/assets/thumbs')).filter((f) => f.endsWith('.webp'));
    assert.equal(thumbs.length, 19);
    const metaRaw = JSON.parse(await fs.readFile('src/game/carMeta.json', 'utf8'));
    assert.equal(Object.keys(metaRaw).length, 19);
  });

  await test('INTEGRATION', 'Rapier 3D Physics: accel, brake, steer, drift, hill, bridge, surface, collision & recovery', async () => {
    await ensureRapier();
    const pw = new PhysicsWorld(graph);
    const car = pw.createVehicle('player', 'svj', [2.1, 1.2, 4.8], stdWheels, 350, 0.3, undefined, true);
    const fest = graph.segments.get('festival_straight');
    const p0 = fest.samples[2];
    const h0 = Math.atan2(fest.tangents[2].x, fest.tangents[2].z);
    pw.resetVehicle('player', p0.x, p0.y, p0.z, h0, 0);

    // 1. Straight acceleration (3s WOT)
    for (let i = 0; i < 180; i++) {
      pw.step(1 / 60, new Map([['player', { throttle: 1, brake: 0, steer: 0, handbrake: false }]]), assists);
    }
    assert.ok(car.telemetry.speedMs * 3.6 > 85, `Expected >85 km/h, got ${(car.telemetry.speedMs * 3.6).toFixed(1)}`);
    assert.ok(car.telemetry.gear >= 2 && car.telemetry.rpm > 3000);
    assert.ok(Math.abs(car.telemetry.wheels[0].spinAngle) > 2);

    // 2. Hard braking on asphalt
    const vPreBrake = car.telemetry.speedMs;
    for (let i = 0; i < 90; i++) {
      pw.step(1 / 60, new Map([['player', { throttle: 0, brake: 1, steer: 0, handbrake: false }]]), assists);
    }
    assert.ok(car.telemetry.speedMs < vPreBrake * 0.45, `Asphalt braking too weak: ${vPreBrake.toFixed(1)} -> ${car.telemetry.speedMs.toFixed(1)}`);

    // 3. Handbrake Drift (angle + skid intensity!)
    pw.resetVehicle('player', p0.x, p0.y, p0.z, h0, 26);
    let maxSkid = 0;
    let maxLat = 0;
    for (let i = 0; i < 75; i++) {
      pw.step(1 / 60, new Map([['player', { throttle: 1, brake: 0, steer: 0.9, handbrake: i < 45 }]]), assists);
      maxSkid = Math.max(maxSkid, car.telemetry.skidIntensity);
      maxLat = Math.max(maxLat, Math.abs(car.telemetry.lateralSpeedMs));
    }
    assert.ok(maxSkid >= 0.5 && maxLat > 2.5, `Expected drift skid/slip (skid=${maxSkid.toFixed(2)}, lat=${maxLat.toFixed(2)})`);

    // 4. Surface detection (gravel on proving_ground_gravel, grass off-road)
    const gravSeg = graph.segments.get('proving_ground_gravel');
    const gp = gravSeg.samples[Math.floor(gravSeg.samples.length / 2)];
    pw.resetVehicle('player', gp.x, gp.y, gp.z, 0, 0);
    pw.step(1 / 60, new Map(), assists);
    assert.equal(car.telemetry.surface, 'gravel');

    pw.resetVehicle('player', -750, graph.heightAt(-750, 0), 0, 0, 0);
    pw.step(1 / 60, new Map(), assists);
    assert.equal(car.telemetry.surface, 'grass');

    // 5. Mountain peak elevation (Kuroshio Touge > 50m!) & Bridge (> 5m)
    pw.resetVehicle('player', -40, 58, 680, 0, 0);
    for (let i = 0; i < 30; i++) pw.step(1 / 60, new Map(), assists);
    assert.ok(car.telemetry.pos.y > 55, `Expected mountain elevation > 55m, got ${car.telemetry.pos.y}`);

    const br = graph.segments.get('akagi_bridge');
    const midBr = br.samples[Math.floor(br.samples.length / 2)];
    pw.resetVehicle('player', midBr.x, midBr.y, midBr.z, 0, 0);
    for (let i = 0; i < 60; i++) pw.step(1 / 60, new Map(), assists);
    assert.ok(car.telemetry.pos.y > 5.0, `Car fell through bridge! y=${car.telemetry.pos.y}`);

    // 6. Real wall collision impulse + damage
    pw.addStaticColliders([{ id: 'test_wall', x: -240, y: 2, z: -760, hx: 15, hy: 3, hz: 2, ry: 0, r: 0 }]);
    pw.resetVehicle('player', -240, 0, -715, Math.PI, 28);
    let impactSeen = false;
    for (let i = 0; i < 160; i++) {
      pw.step(1 / 60, new Map([['player', { throttle: 1, brake: 0, steer: 0, handbrake: false }]]), assists, undefined, (_id, ev) => {
        if (ev.severity > 0.1) impactSeen = true;
      });
    }
    assert.ok(car.telemetry.pos.z > -762, `Car tunneled past wall! z=${car.telemetry.pos.z}`);
    assert.ok(impactSeen || car.health < 100, 'Expected real collision impulse & health reduction');

    // 7. Vehicle recovery returns off-road/wrecked car cleanly onto road
    pw.resetVehicle('player', -750, 12, 0, 0, 0);
    const rec = pw.recoverVehicle('player');
    assert.ok(rec && Math.hypot(car.telemetry.pos.x - rec.x, car.telemetry.pos.z - rec.z) < 0.5);

    pw.dispose();
  });

  // ===================== REGRESSION TESTS =====================
  await test('REGRESSION', 'Fixed bugs stay fixed (non-recursive heightAt, trapSpeed peak, envTex dispose, interpolation, WS GUID)', async () => {
    // Non-recursive heightAt across all world quadrants
    for (const [x, z] of [[0, 0], [-600, 400], [560, 0], [120, -40], [-40, 680], [-240, -700]]) {
      assert.ok(Number.isFinite(graph.heightAt(x, z)));
    }
    const engineSrc = await fs.readFile('src/game/engine.ts', 'utf8');
    assert.ok(engineSrc.includes('this.envTex?.dispose()'), 'envTex must be disposed');
    assert.ok(engineSrc.includes('this.garageFloorGeo?.dispose()'), 'garageFloorGeo must be disposed');
    assert.ok(engineSrc.includes('THREE.MathUtils.lerp(pt.prevPos.x, pt.pos.x, alpha)'), 'Fixed-timestep interpolation must be active');
    assert.ok(!engineSrc.includes('ev.trapSpeed === null && pt.speedMs > 5'), 'Drag trapSpeed regression must not return');
    assert.ok(!engineSrc.includes('ev.time + (i + 1) * 1.8'), 'Fabricated AI finish times must not return');
    const mpSrc = await fs.readFile('server/mp-server.mjs', 'utf8');
    assert.ok(mpSrc.includes('258EAFA5-E914-47DA-95CA-C5AB0DC85B11'), 'Valid RFC-6455 GUID required');
    const regSrc = await fs.readFile('src/game/registry.ts', 'utf8');
    assert.ok(!regSrc.includes('wheels: [w(\'FL\', 0.83, 1.38)'), 'Old wrong AMG GT wheel arch override must stay removed');
    const vehSrc = await fs.readFile('src/game/vehicle.ts', 'utf8');
    assert.ok(vehSrc.includes('scene.rotation.y = -0.1953'), 'AMG GT yaw correction must remain');
    assert.ok(vehSrc.includes('measureWheelBounds'), 'Dynamic wheel bounding-box centering must remain');
    assert.ok(vehSrc.includes('fixMaterialTextures'), 'GLB texture/glass correction must remain');
    const worldSrc = await fs.readFile('src/game/world.ts', 'utf8');
    assert.ok(worldSrc.includes('isBark') && worldSrc.includes('isLeafCard'), 'Bark/leaf seasonal texture separation must remain');
    assert.ok(engineSrc.includes("loadTexture('textures/sky.jpg')"), 'Real sky.jpg PMREM reflections must remain');
    assert.ok(engineSrc.includes('this.car.root.position.set(pt.pos.x, avgGround, pt.pos.z)'), 'Ground-flush tire anchoring must remain');
    assert.ok(!engineSrc.includes('ev.reactionTime = 0.08 + Math.random()'), 'Fake drag reaction time must stay removed');
    const audioSrc = await fs.readFile('src/game/audio.ts', 'utf8');
    assert.ok(audioSrc.includes('this.sfxTimers'), 'Audio timeout cleanup must remain');
  });

  await test('REGRESSION', 'All 19 vehicles: bodyBaseY preservation, exact wheel-arch centers, tire contact, steer/spin stability & AMG GT symmetry', async () => {
    await MeshoptDecoder.ready;
    const vehSrc = await fs.readFile('src/game/vehicle.ts', 'utf8');
    assert.ok(vehSrc.includes('car.bodyBaseY = body.position.y'), 'Must preserve GLB bodyBaseY!');
    assert.ok(vehSrc.includes('this.body.position.y = this.bodyBaseY + this.rideHeightOffset'), 'setRideHeight must never overwrite body.position.y with 0!');
    assert.ok(vehSrc.includes('steer.position.set(centerVec.x, mountY, centerVec.z)'), 'Wheels must mount at authored arch Y!');
    assert.ok(vehSrc.includes('p.rotation.y = Math.PI + own.rotation.y'), 'AMG GT RL mirror must preserve scene yaw fix!');
    const engSrc = await fs.readFile('src/game/engine.ts', 'utf8');
    assert.ok(!engSrc.includes('this.car.chassis.position.y = clamp(avgRest - avgComp, -0.07, 0.09) + this.custom().tuning.rideHeight'), 'Ride height must not be double-applied on chassis!');

    // Helper: decode real meshopt GLB vertices into Three.js hierarchy
    const loadGlbScene = async (file) => {
      const buf = await fs.readFile(file);
      const jsonLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
      const bin = buf.subarray(20 + jsonLen + 8);
      const buildNode = (idx) => {
        const n = gltf.nodes[idx];
        const g = new THREE.Group();
        g.name = n.name || '';
        if (n.matrix) new THREE.Matrix4().fromArray(n.matrix).decompose(g.position, g.quaternion, g.scale);
        else {
          if (n.translation) g.position.fromArray(n.translation);
          if (n.rotation) g.quaternion.fromArray(n.rotation);
          if (n.scale) g.scale.fromArray(n.scale);
        }
        if (n.mesh != null) {
          for (const prim of gltf.meshes[n.mesh].primitives) {
            const acc = gltf.accessors[prim.attributes.POSITION];
            const bv = gltf.bufferViews[acc.bufferView];
            const ext = bv.extensions?.EXT_meshopt_compression;
            let raw;
            if (ext) {
              const comp = new Uint8Array(bin.buffer, bin.byteOffset + (ext.byteOffset || 0), ext.byteLength);
              raw = new Uint8Array(ext.count * ext.byteStride);
              MeshoptDecoder.decodeGltfBuffer(raw, ext.count, ext.byteStride, comp, ext.mode, ext.filter);
            } else {
              raw = new Uint8Array(bin.buffer, bin.byteOffset + (bv.byteOffset || 0), bv.byteLength);
            }
            const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
            const stride = bv.byteStride || (acc.componentType === 5126 ? 12 : 6);
            const base = acc.byteOffset || 0;
            const pos = new Float32Array(acc.count * 3);
            for (let i = 0; i < acc.count; i++) {
              const o = base + i * stride;
              if (acc.componentType === 5126) {
                pos[i * 3] = dv.getFloat32(o, true);
                pos[i * 3 + 1] = dv.getFloat32(o + 4, true);
                pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
              } else if (acc.componentType === 5122) {
                const s = acc.normalized ? 1 / 32767 : 1;
                pos[i * 3] = dv.getInt16(o, true) * s;
                pos[i * 3 + 1] = dv.getInt16(o + 2, true) * s;
                pos[i * 3 + 2] = dv.getInt16(o + 4, true) * s;
              }
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
          }
        }
        for (const ch of n.children || []) g.add(buildNode(ch));
        return g;
      };
      const sc = new THREE.Group();
      for (const r of gltf.scenes[gltf.scene || 0].nodes || []) sc.add(buildNode(r));
      return sc;
    };

    const meta = JSON.parse(await fs.readFile('src/game/carMeta.json', 'utf8'));
    const donorP1 = await loadGlbScene('src/assets/vehicles/p1gtr.glb');
    donorP1.updateMatrixWorld(true);

    for (const id of Object.keys(meta)) {
      const scene = await loadGlbScene(`src/assets/vehicles/${id}.glb`);
      if (id === 'amggt') scene.rotation.y = -0.1953;
      scene.updateMatrixWorld(true);

      const bodyNode = scene.children.find((c) => c.name === 'body' || c.name.startsWith('body_'));
      assert.ok(bodyNode, `${id}: missing body node`);
      const origBodyBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(origBodyBox.min.y >= -0.02 && origBodyBox.min.y < 0.35, `${id}: bad body minY=${origBodyBox.min.y}`);

      const root = new THREE.Group();
      const tilt = new THREE.Group();
      const chassis = new THREE.Group();
      root.add(tilt);
      tilt.add(chassis);
      chassis.updateMatrixWorld(true);
      chassis.attach(bodyNode);
      const bodyBaseY = bodyNode.position.y;
      assert.ok(bodyBaseY > 0.45 && bodyBaseY < 1.2, `${id}: unexpected bodyBaseY=${bodyBaseY}`);

      // Verify setRideHeight(0) keeps body right at bodyBaseY (NEVER drops to 0!)
      bodyNode.position.y = bodyBaseY + 0;
      root.updateMatrixWorld(true);
      const afterBodyBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(Math.abs(afterBodyBox.min.y - origBodyBox.min.y) < 0.002, `${id}: body shifted vertically!`);

      const wheelsList = id === 'senna'
        ? [{ n: 'FL', c: [0.85, 0.335, 1.21], r: 0.335 }, { n: 'FR', c: [-0.85, 0.335, 1.21], r: 0.335 }, { n: 'RL', c: [0.85, 0.335, -1.61], r: 0.335 }, { n: 'RR', c: [-0.85, 0.335, -1.61], r: 0.335 }]
        : meta[id].wheels;
      const rrNode = id === 'amggt' ? scene.children.find((c) => c.name === 'wheel_RR') : null;
      const rrBox = rrNode ? new THREE.Box3().setFromObject(rrNode) : null;
      const mountedCenters = {};

      for (const w of wheelsList) {
        const ownW = scene.children.find((c) => c.name === `wheel_${w.n}` || c.name.startsWith(`wheel_${w.n}_`));
        const srcBox = ownW ? new THREE.Box3().setFromObject(ownW) : null;
        const center = srcBox ? srcBox.getCenter(new THREE.Vector3()) : new THREE.Vector3().fromArray(w.c);
        const isAmgRl = id === 'amggt' && w.n === 'RL' && rrBox;
        const mountY = isAmgRl ? rrBox.getCenter(new THREE.Vector3()).y : center.y;

        const steer = new THREE.Group();
        const spin = new THREE.Group();
        steer.position.set(center.x, mountY, center.z);
        steer.add(spin);
        let targetObj;
        if (ownW && !isAmgRl) {
          const p = new THREE.Group();
          p.position.set(center.x, mountY, center.z);
          p.updateMatrixWorld(true);
          p.attach(ownW);
          p.position.set(0, 0, 0);
          spin.add(p);
          targetObj = ownW;
        } else {
          const dSrc = isAmgRl ? rrNode : donorP1.children.find((c) => c.name === `wheel_${w.n}`);
          const dClone = dSrc.clone(true);
          dClone.updateMatrixWorld(true);
          const db = new THREE.Box3().setFromObject(dClone);
          const dc = db.getCenter(new THREE.Vector3());
          const ds = db.getSize(new THREE.Vector3());
          const dr = Math.max(ds.y, ds.z) / 2;
          const p = new THREE.Group();
          p.position.copy(dc);
          p.updateMatrixWorld(true);
          p.attach(dClone);
          p.position.set(0, 0, 0);
          if (isAmgRl) p.rotation.y = Math.PI + scene.rotation.y;
          else p.scale.setScalar(w.r / dr);
          spin.add(p);
          targetObj = dClone;
        }
        tilt.add(steer);
        root.updateMatrixWorld(true);

        const wBox = new THREE.Box3().setFromObject(targetObj);
        const wc = wBox.getCenter(new THREE.Vector3());
        mountedCenters[w.n] = wc;
        assert.ok(wBox.min.y >= -0.02 && wBox.min.y < 0.08, `${id}.${w.n}: floating/sunken minY=${wBox.min.y.toFixed(3)}`);
        assert.ok(wc.y < afterBodyBox.max.y * 0.65, `${id}.${w.n}: wheel center too high (${wc.y.toFixed(3)} vs body maxY ${afterBodyBox.max.y.toFixed(3)})`);
        const tol = isAmgRl ? 0.025 : 0.01;
        assert.ok(Math.abs(wc.x - center.x) < tol && Math.abs(wc.z - center.z) < tol, `${id}.${w.n}: pivot mismatch dx=${(wc.x - center.x).toFixed(4)} dz=${(wc.z - center.z).toFixed(4)}`);

        // Steer & spin stability: wheel center must NOT wobble off-axis!
        if (w.n.startsWith('F')) steer.rotation.y = 0.4;
        spin.rotation.x = 7.5;
        root.updateMatrixWorld(true);
        const spunBox = new THREE.Box3().setFromObject(targetObj);
        const sc = spunBox.getCenter(new THREE.Vector3());
        assert.ok(sc.distanceTo(wc) < 0.09, `${id}.${w.n}: excessive spin/steer wobble (${sc.distanceTo(wc).toFixed(3)}m)`);
      }

      // Verify AMG GT post-rotation symmetry
      if (id === 'amggt') {
        assert.ok(Math.abs(mountedCenters.FL.x + mountedCenters.FR.x) < 0.08, 'AMG GT front track must be symmetric');
        assert.ok(Math.abs(mountedCenters.RL.x + mountedCenters.RR.x) < 0.08, 'AMG GT rear track must be symmetric');
      }

      // Verify setRideHeight(+0.05) moves ONLY body by +0.05 without shifting wheels!
      bodyNode.position.y = bodyBaseY + 0.05;
      root.updateMatrixWorld(true);
      const liftedBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(Math.abs(liftedBox.min.y - (origBodyBox.min.y + 0.05)) < 0.002, `${id}: ride height offset failed`);
    }

    // Also verify ALL 16 vehicle LOD GLBs (including svj_lod1/svj_lod2) preserve bodyBaseY and wheel clearance!
    for (const lodFile of (await fs.readdir('src/assets/vehicles/lod')).filter((f) => f.endsWith('.glb')).sort()) {
      const lsc = await loadGlbScene(`src/assets/vehicles/lod/${lodFile}`);
      lsc.updateMatrixWorld(true);
      const lBody = lsc.children.find((c) => c.name === 'body' || c.name.startsWith('body_'));
      assert.ok(lBody && lBody.position.y > 0.45 && lBody.position.y < 1.2, `${lodFile}: unexpected bodyBaseY`);
      const lBodyBox = new THREE.Box3().setFromObject(lBody);
      assert.ok(lBodyBox.min.y >= -0.02 && lBodyBox.min.y < 0.35, `${lodFile}: bad body minY=${lBodyBox.min.y}`);
      for (const ch of lsc.children.filter((c) => /^wheel_/.test(c.name))) {
        const wb = new THREE.Box3().setFromObject(ch);
        assert.ok(wb.min.y >= -0.02 && wb.min.y < 0.08, `${lodFile}.${ch.name}: floating/sunken minY=${wb.min.y}`);
        assert.ok(wb.getCenter(new THREE.Vector3()).y < lBodyBox.max.y * 0.65, `${lodFile}.${ch.name}: wheel above body!`);
      }
    }
  });

  await test('SECURITY', 'Storage & MP server reject malicious save imports, bad hex, non-ws URLs, oversized frames', async () => {
    const dirty = migrateAndValidateSave({
      mpServerUrl: 'javascript:alert(1)',
      custom: {
        svj: { paint: 'url(evil)', rim: '#ff0000', finish: 'gloss' },
        __proto__: { polluted: true },
      },
      customEvents: [
        { id: 'bad1', name: 'x', discipline: 'fly', checkpoints: [] },
        createBlankCustomEvent('Safe Race'),
      ],
    });
    assert.equal(dirty.mpServerUrl, 'ws://localhost:8787');
    assert.equal(dirty.custom.svj.paint, null);
    assert.equal(dirty.custom.svj.rim, '#ff0000');
    assert.equal(dirty.customEvents.length, 1);
    assert.equal(dirty.customEvents[0].name, 'Safe Race');
    assert.equal(({}).polluted, undefined);

    // Verify oversized WS payload & bad carId/paint are rejected without crashing server.
    const srv = createMultiplayerServer(0);
    const addr = await srv.listen();
    const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
    const inbox = [];
    ws.addEventListener('message', (ev) => inbox.push(JSON.parse(String(ev.data))));
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    ws.send(JSON.stringify({ type: 'join', room: '../bad room!', name: '<script>', carId: '../../etc', paint: 'red;evil' }));
    ws.send('{not valid json');
    await new Promise((r) => setTimeout(r, 120));
    const snap = inbox.filter((m) => m.type === 'snapshot').pop();
    assert.ok(snap && snap.players.length === 1);
    assert.equal(snap.players[0].carId, 'svj');
    assert.equal(snap.players[0].paint, null);

    // Send oversized >4KB message; server must close socket cleanly and stay healthy.
    let closed = false;
    ws.addEventListener('close', () => { closed = true; });
    try { ws.send('x'.repeat(5000)); } catch { /* expected */ }
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(closed, true, 'Oversized frame should terminate socket');
    const health = await fetch(`http://127.0.0.1:${addr.port}/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');
    await srv.close();
  });

  // ===================== SYSTEM TESTS =====================
  await test('SYSTEM', 'Proving Ground 5-car AI+Physics endurance run (600 ticks, profiling & leak check)', async () => {
    await ensureRapier();
    const pw = new PhysicsWorld(graph);
    const pgEvent = EVENT_CATALOG.find((e) => e.id === 'evt_proving_ground');
    const route = buildEventRoute(pgEvent, graph);
    const racers = [];
    for (let k = 0; k < 4; k++) {
      const id = `r_${k}`;
      const sim = pw.createVehicle(id, ['svj', 'gtr', 'c4s', 'r34'][k], [2.0, 1.25, 4.6], stdWheels, 320, 0.35, undefined, k === 0);
      const sx = route.startPos.x + (k % 2 ? 3.5 : -3.5);
      const sz = route.startPos.z - Math.floor(k / 2) * 6.5;
      pw.resetVehicle(id, sx, graph.heightAt(sx, sz), sz, route.startHeading, 0);
      racers.push({
        sim,
        startPos: { x: sx, z: sz },
        ai: {
          id, name: `AI ${k}`, vehicleId: 'svj', personality: ['aggressive', 'technical', 'smooth', 'defensive'][k],
          routePoints: route.points, routeIndex: 0, lap: 1, progress: 0,
          finished: false, finishTime: 0, stuckTimer: 0, recoverTimer: 0, laneOffset: 0,
          lastControl: { throttle: 0, brake: 0, steer: 0, handbrake: false },
        },
      });
    }
    const baseBodies = pw.bodyCount;
    for (let tick = 0; tick < 600; tick++) {
      const inputs = new Map();
      const opps = racers.map((r) => ({ x: r.sim.telemetry.pos.x, z: r.sim.telemetry.pos.z, speed: r.sim.telemetry.speedMs }));
      racers.forEach((r, idx) => {
        inputs.set(r.ai.id, computeAiRaceInput(r.ai, r.sim.telemetry.pos, r.sim.telemetry.heading, r.sim.telemetry.speedMs, r.sim.specs.gripMu, 'pro', opps.filter((_, j) => j !== idx), 1 / 60));
      });
      pw.step(1 / 60, inputs, assists);
    }
    assert.equal(pw.bodyCount, baseBodies, 'Rapier body count leaked during simulation!');
    for (const r of racers) {
      const moved = Math.hypot(r.sim.telemetry.pos.x - r.startPos.x, r.sim.telemetry.pos.z - r.startPos.z);
      assert.ok(Number.isFinite(r.sim.telemetry.pos.x) && Number.isFinite(r.sim.telemetry.pos.y) && Number.isFinite(r.sim.telemetry.pos.z));
      assert.ok(moved > 40, `Racer ${r.ai.id} failed to drive forward (moved=${moved.toFixed(1)}m)`);
    }
    const prof = pw.getStepProfile();
    console.log(`        -> Physics Profile (4 dynamic vehicles @ 60Hz): mean=${prof.meanMs.toFixed(2)}ms p95=${prof.p95Ms.toFixed(2)}ms max=${prof.maxMs.toFixed(2)}ms`);
    assert.ok(prof.p95Ms < 12, `Physics step too slow (p95=${prof.p95Ms.toFixed(2)}ms)`);
    pw.dispose();
  });

  await test('SYSTEM', 'Traffic network traversal: 8 agents across 1200 ticks with intersections', () => {
    const agents = createInitialTraffic(graph);
    assert.equal(agents.length, 8);
    const seenSegments = new Set(agents.map((a) => a.segmentId));
    for (let i = 0; i < 1200; i++) {
      updateTrafficAgents(agents, graph, { x: 9999, z: 9999, speed: 0 }, 1 / 60);
      for (const a of agents) {
        assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z));
        seenSegments.add(a.segmentId);
      }
    }
    assert.ok(seenSegments.size >= 7, 'Traffic should traverse multiple connected road segments');
  });

  await test('SYSTEM', 'Live WebSocket Multiplayer: 2 clients, room sync, chat, ping & anti-cheat', async () => {
    const srv = createMultiplayerServer(0);
    const addr = await srv.listen();
    const port = addr.port;
    const health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    const openClient = (name) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        const inbox = [];
        ws.addEventListener('message', (ev) => inbox.push(JSON.parse(String(ev.data))));
        ws.addEventListener('open', () => {
          ws.send(JSON.stringify({ type: 'join', room: 'sys-room', name, carId: 'svj' }));
          resolve({ ws, inbox });
        });
        ws.addEventListener('error', reject);
      });

    const a = await openClient('Alice');
    const b = await openClient('Bob');
    a.ws.send(JSON.stringify({ type: 'ping', t: 123 }));
    a.ws.send(JSON.stringify({ type: 'state', x: 10, y: 0, z: 20, ry: 0.5, speed: 120, carId: 'svj' }));
    b.ws.send(JSON.stringify({ type: 'state', x: 5, y: 0, z: 5, ry: 0, speed: 60, carId: 'r34' }));
    await new Promise((r) => setTimeout(r, 120));
    b.ws.send(JSON.stringify({ type: 'state', x: 1100, y: 0, z: 1100, ry: 0, speed: 9999, carId: 'r34' }));
    a.ws.send(JSON.stringify({ type: 'chat', text: 'See you at Proving Ground!' }));
    await new Promise((r) => setTimeout(r, 200));

    assert.ok(a.inbox.some((m) => m.type === 'pong'));
    const snap = a.inbox.filter((m) => m.type === 'snapshot').pop();
    assert.ok(snap && snap.players.length === 2);
    const bobState = snap.players.find((p) => p.name === 'Bob');
    assert.ok(bobState.x < 100, `Anti-cheat failed: bob.x=${bobState.x}`);
    assert.ok(b.inbox.some((m) => m.type === 'chat' && m.text === 'See you at Proving Ground!'));

    a.ws.close();
    b.ws.close();
    await srv.close();
    assert.equal(srv.stats().players, 0);
  });

  const byTier = results.reduce((acc, r) => ((acc[r.tier] = (acc[r.tier] ?? 0) + 1), acc), {});
  console.log(`\nALL ${results.length} TESTS PASSED! (${Object.entries(byTier).map(([k, v]) => `${k}: ${v}`).join(', ')})\n`);
} finally {
  await fs.rm(tmpDir, { recursive: true, force: true });
}
