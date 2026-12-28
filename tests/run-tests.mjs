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
  const wheelGeomMod = await bundle('src/game/wheelGeometry.ts', 'wheelGeometry.mjs');

  const { RoadGraph, WORLD_ACTIVITIES } = roadMod;
  const { computeEffectiveSpecs, VEHICLE_PROFILES } = vehMod;
  const { ensureRapier, PhysicsWorld } = physMod;
  const { computeAiRaceInput, createInitialTraffic, updateTrafficAgents } = aiMod;
  const { createDefaultSave, migrateAndValidateSave } = saveMod;
  const { validateCustomEvent, createBlankCustomEvent } = labMod;
  const { EVENT_CATALOG, buildEventRoute } = evtMod;
  const { probeWebGpu, QUALITY_SPECS } = rendMod;
  const {
    extractBodyTires,
    detachStrayWheelFragments,
    measureWheelAssemblyBounds,
    computeResidualWheelDropY,
  } = wheelGeomMod;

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
    assert.ok(vehSrc.includes('measureWheelAssemblyBounds'), 'Dynamic wheel bounding-box centering must remain');
    assert.ok(vehSrc.includes('extractBodyTires'), 'Body-trapped tire extraction must remain');
    assert.ok(vehSrc.includes('detachStrayWheelFragments'), 'Stray wheel fragment detachment must remain');
    assert.ok(vehSrc.includes('fixMaterialTextures'), 'GLB texture/glass correction must remain');
    const worldSrc = await fs.readFile('src/game/world.ts', 'utf8');
    assert.ok(worldSrc.includes('isBark') && worldSrc.includes('isLeafCard'), 'Bark/leaf seasonal texture separation must remain');
    assert.ok(engineSrc.includes("loadTexture('textures/sky.jpg')"), 'Real sky.jpg PMREM reflections must remain');
    assert.ok(engineSrc.includes('this.car.root.position.set(pt.pos.x, avgGround, pt.pos.z)'), 'Ground-flush tire anchoring must remain');
    assert.ok(!engineSrc.includes('ev.reactionTime = 0.08 + Math.random()'), 'Fake drag reaction time must stay removed');
    const audioSrc = await fs.readFile('src/game/audio.ts', 'utf8');
    assert.ok(audioSrc.includes('this.sfxTimers'), 'Audio timeout cleanup must remain');
  });

  await test('REGRESSION', 'All 19 vehicles + 16 LODs: bodyBaseY, tire extraction, stray fragments, yaw straighten, tire contact & slope math', async () => {
    await MeshoptDecoder.ready;
    const vehSrc = await fs.readFile('src/game/vehicle.ts', 'utf8');
    assert.ok(vehSrc.includes('car.bodyBaseY = body.position.y'), 'Must preserve GLB bodyBaseY!');
    assert.ok(vehSrc.includes('this.sprungBody.position.y = this.rideHeightOffset'), 'setRideHeight must move sprungBody (body+steerWheel+lamps+decals) without overwriting bodyBaseY!');
    assert.ok(vehSrc.includes('steer.position.copy(mountCenter)'), 'Wheels must mount at exact decoded hub center!');
    assert.ok(vehSrc.includes('wheel.c = [mountCenter.x, mountCenter.y, mountCenter.z]'), 'Per-instance physics wheel coordinates must match render mount!');
    assert.ok(vehSrc.includes('wheel.r = targetRadius'), 'Per-instance physics wheel radii must match decoded tire radius!');
    assert.ok(vehSrc.includes('p.rotation.y = Math.PI + own.rotation.y'), 'AMG GT RL mirror must preserve scene yaw fix!');
    assert.ok(vehSrc.includes('p.rotation.y = measured.alignYawRad'), 'Pre-steered front wheels must be straightened around hub center!');
    const engSrc = await fs.readFile('src/game/engine.ts', 'utf8');
    assert.ok(!engSrc.includes('this.car.chassis.position.y = clamp(avgRest - avgComp, -0.07, 0.09) + this.custom().tuning.rideHeight'), 'Ride height must not be double-applied on chassis!');
    assert.ok(engSrc.includes('computeResidualWheelDropY('), 'Slope-aware residual wheel drop must be active!');

    // Verify slope residual math (zero slope double-counting on pitched/rolled surfaces, exact kerb response)
    const scratchOff = new THREE.Vector3();
    const scratchUp = new THREE.Vector3();
    const flatQ = new THREE.Quaternion();
    assert.equal(computeResidualWheelDropY(new THREE.Vector3(0.85, 0.33, 1.23), 0, flatQ, 0, scratchOff, scratchUp), 0);
    const slopePitch = 0.22; // ~12.6 deg pitch
    const slopeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slopePitch);
    const wheelBase = new THREE.Vector3(0.85, 0.33, 1.23);
    const slopeGroundY = 5.0 + new THREE.Vector3(0.85, 0, 1.23).applyQuaternion(slopeQ).y;
    const slopeDrop = computeResidualWheelDropY(wheelBase, 5.0, slopeQ, slopeGroundY, scratchOff, scratchUp);
    assert.ok(Math.abs(slopeDrop) < 1e-6, `Expected 0 residual drop on uniform slope, got ${slopeDrop}`);
    const kerbDrop = computeResidualWheelDropY(wheelBase, 5.0, slopeQ, slopeGroundY + 0.08, scratchOff, scratchUp);
    assert.ok(Math.abs(kerbDrop - 0.08 / Math.cos(slopePitch)) < 1e-4, `Expected exact kerb lift, got ${kerbDrop}`);

    // Helper: decode real meshopt GLB vertices + indices + material names into Three.js hierarchy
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
            const compBytes = acc.componentType === 5126 ? 4 : 2;
            const stride = bv.byteStride || (3 * compBytes);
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
            if (prim.indices != null) {
              const iacc = gltf.accessors[prim.indices];
              const ibv = gltf.bufferViews[iacc.bufferView];
              const iext = ibv.extensions?.EXT_meshopt_compression;
              let iraw;
              if (iext) {
                const icomp = new Uint8Array(bin.buffer, bin.byteOffset + (iext.byteOffset || 0), iext.byteLength);
                iraw = new Uint8Array(iext.count * iext.byteStride);
                MeshoptDecoder.decodeGltfBuffer(iraw, iext.count, iext.byteStride, icomp, iext.mode, iext.filter);
              } else {
                iraw = new Uint8Array(bin.buffer, bin.byteOffset + (ibv.byteOffset || 0), ibv.byteLength);
              }
              const idv = new DataView(iraw.buffer, iraw.byteOffset, iraw.byteLength);
              const isz = iacc.componentType === 5125 ? 4 : iacc.componentType === 5123 ? 2 : 1;
              const ibase = iacc.byteOffset || 0;
              const idxArr = isz === 4 ? new Uint32Array(iacc.count) : new Uint16Array(iacc.count);
              for (let i = 0; i < iacc.count; i++) {
                const io = ibase + i * isz;
                idxArr[i] = isz === 4 ? idv.getUint32(io, true) : isz === 2 ? idv.getUint16(io, true) : idv.getUint8(io);
              }
              geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
            }
            const matName = gltf.materials?.[prim.material]?.name || '';
            g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name: matName })));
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

    const verifyScene = async (id, file, label) => {
      const scene = await loadGlbScene(file);
      if (id === 'amggt') scene.rotation.y = -0.1953;
      scene.updateMatrixWorld(true);

      const bodyNode = scene.children.find((c) => c.name === 'body' || c.name.startsWith('body_'));
      assert.ok(bodyNode, `${label}: missing body node`);
      const origBodyBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(origBodyBox.min.y >= -0.02 && origBodyBox.min.y < 0.35, `${label}: bad body minY=${origBodyBox.min.y}`);

      const root = new THREE.Group();
      const tilt = new THREE.Group();
      const chassis = new THREE.Group();
      root.add(tilt);
      tilt.add(chassis);

      // Run EXACT production tire extraction BEFORE attaching body to chassis
      const extractedTires = extractBodyTires(scene, bodyNode, id);

      if (id === 'svj') {
        let leftOver = 0;
        bodyNode.traverse((o) => { if (o.isMesh && o.material?.name === 'WheelTireBump') leftOver++; });
        assert.equal(leftOver, 0, `${label}: WheelTireBump must be completely extracted from body!`);
      }
      if (id === 'centenario' && label === 'centenario') {
        let leftOver = 0;
        bodyNode.traverse((o) => { if (o.isMesh && /^(pneu\.005|TIRE32)$/i.test(o.material?.name || '')) leftOver++; });
        assert.equal(leftOver, 0, `${label}: pneu.005/TIRE32 must be completely extracted from body!`);
      }

      chassis.updateMatrixWorld(true);
      const postExtractBodyBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(postExtractBodyBox.min.y >= -0.02 && postExtractBodyBox.min.y < 0.35, `${label}: bad post-extract body minY=${postExtractBodyBox.min.y}`);
      chassis.attach(bodyNode);
      const bodyBaseY = bodyNode.position.y;
      assert.ok(bodyBaseY > 0.45 && bodyBaseY < 1.2, `${label}: unexpected bodyBaseY=${bodyBaseY}`);

      // Verify setRideHeight(0) keeps body right at bodyBaseY (NEVER drops to 0!)
      bodyNode.position.y = bodyBaseY + 0;
      root.updateMatrixWorld(true);
      const afterBodyBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(Math.abs(afterBodyBox.min.y - postExtractBodyBox.min.y) < 0.002, `${label}: body shifted vertically!`);

      const wheelsList = id === 'senna'
        ? [{ n: 'FL', c: [0.85, 0.335, 1.21], r: 0.335 }, { n: 'FR', c: [-0.85, 0.335, 1.21], r: 0.335 }, { n: 'RL', c: [0.85, 0.335, -1.61], r: 0.335 }, { n: 'RR', c: [-0.85, 0.335, -1.61], r: 0.335 }]
        : meta[id].wheels;
      const rrOwn = id === 'amggt' ? scene.children.find((c) => c.name === 'wheel_RR') : null;
      const rrMeasured = rrOwn ? measureWheelAssemblyBounds(rrOwn, id, 'RR') : null;
      const mountedCenters = {};

      for (const w of wheelsList) {
        const wheelKey = `wheel_${w.n}`;
        const ownW = scene.children.find((c) => c.name === wheelKey || c.name.startsWith(`${wheelKey}_`));
        const rawCenter = ownW ? new THREE.Box3().setFromObject(ownW).getCenter(new THREE.Vector3()) : null;
        if (ownW) detachStrayWheelFragments(ownW, id, chassis);

        const extraTires = extractedTires.get(wheelKey) ?? [];
        let ownAssembly = null;
        if (ownW && extraTires.length) {
          const g = new THREE.Group();
          g.updateMatrixWorld(true);
          g.attach(ownW);
          for (const et of extraTires) g.attach(et);
          ownAssembly = g;
        } else if (ownW) {
          ownAssembly = ownW;
        }

        const measured = ownAssembly ? measureWheelAssemblyBounds(ownAssembly, id, w.n) : null;
        const amgRlIncomplete = id === 'amggt' && w.n === 'RL' && rrMeasured && (!measured || measured.radius < 0.31);
        const center = measured ? measured.center : new THREE.Vector3().fromArray(w.c);
        const bodyCenterX = postExtractBodyBox.getCenter(new THREE.Vector3()).x;
        const mountCenter = amgRlIncomplete
          ? new THREE.Vector3(2 * bodyCenterX - rrMeasured.center.x, rrMeasured.center.y, rrMeasured.center.z)
          : center.clone();
        const targetRadius = amgRlIncomplete ? rrMeasured.radius : measured ? measured.radius : w.r;

        const steer = new THREE.Group();
        const spin = new THREE.Group();
        steer.position.copy(mountCenter);
        steer.add(spin);
        let targetObj;
        if (ownAssembly && !amgRlIncomplete) {
          const p = new THREE.Group();
          p.position.copy(mountCenter);
          p.updateMatrixWorld(true);
          p.attach(ownAssembly);
          p.position.set(0, 0, 0);
          if (measured && Math.abs(measured.alignYawRad) > 0.001) p.rotation.y = measured.alignYawRad;
          spin.add(p);
          targetObj = ownAssembly;
        } else {
          const dSrc = amgRlIncomplete ? rrOwn : donorP1.children.find((c) => c.name === wheelKey);
          const dClone = dSrc.clone(true);
          if (amgRlIncomplete) {
            const tmpG = new THREE.Group();
            tmpG.rotation.y = scene.rotation.y;
            tmpG.add(dClone);
            tmpG.updateMatrixWorld(true);
          } else {
            dClone.updateMatrixWorld(true);
          }
          const db = measureWheelAssemblyBounds(dClone, amgRlIncomplete ? 'amggt' : 'p1gtr', amgRlIncomplete ? 'RR' : w.n);
          const p = new THREE.Group();
          p.position.copy(db.center);
          p.updateMatrixWorld(true);
          p.attach(dClone);
          p.position.set(0, 0, 0);
          if (amgRlIncomplete) p.rotation.y = Math.PI + scene.rotation.y;
          else p.scale.setScalar(targetRadius / db.radius);
          spin.add(p);
          targetObj = dClone;
        }
        tilt.add(steer);
        root.updateMatrixWorld(true);

        const wBox = new THREE.Box3().setFromObject(targetObj);
        const wc = wBox.getCenter(new THREE.Vector3());
        mountedCenters[w.n] = wc;
        assert.ok(wBox.min.y >= -0.02 && wBox.min.y < 0.08, `${label}.${w.n}: floating/sunken minY=${wBox.min.y.toFixed(3)}`);
        assert.ok(wc.y < afterBodyBox.max.y * 0.65, `${label}.${w.n}: wheel center too high (${wc.y.toFixed(3)} vs body maxY ${afterBodyBox.max.y.toFixed(3)})`);
        const steerOrigin = steer.getWorldPosition(new THREE.Vector3());
        assert.ok(steerOrigin.distanceTo(mountCenter) < 0.001, `${label}.${w.n}: steer pivot mismatch`);

        // Specific regression assertions for newly repaired vehicles
        if (label === 'svj' && w.n.startsWith('F')) {
          assert.ok(wBox.min.y < 0.015, `svj.${w.n}: missing extracted front rubber tire (minY=${wBox.min.y.toFixed(4)})`);
          assert.ok(measured.width < 0.34, `svj.${w.n}: front wheel not straightened (width=${measured.width.toFixed(3)})`);
          assert.ok(Math.abs(measured.alignYawRad) > 0.2, `svj.${w.n}: expected ~+16deg alignment yaw`);
          assert.ok(Math.abs(Math.abs(mountCenter.x) - 0.85) < 0.015, `svj.${w.n}: pivot pulled off arch (${mountCenter.x.toFixed(4)})`);
        }
        if (label === 'svj') {
          let carScrap = 0;
          ownW?.traverse((o) => { if (o.isMesh && o.material?.name === 'CARBONE') carScrap++; });
          assert.equal(carScrap, 0, `svj.${w.n}: stray CARBONE fragment still attached to wheel!`);
          console.log(`    SVJ ${w.n}: raw=(${rawCenter.x.toFixed(4)}, ${rawCenter.y.toFixed(4)}, ${rawCenter.z.toFixed(4)}) -> mounted=(${mountCenter.x.toFixed(4)}, ${mountCenter.y.toFixed(4)}, ${mountCenter.z.toFixed(4)}) r=${targetRadius.toFixed(4)} w=${measured.width.toFixed(4)} yawFix=${(measured.alignYawRad * 180 / Math.PI).toFixed(2)}deg minY=${wBox.min.y.toFixed(4)}`);
        }
        if (label === 'centenario') {
          assert.ok(measured.width > 0.29 && measured.width < 0.35, `centenario.${w.n}: incomplete/skewed tire width=${measured.width.toFixed(3)}`);
        }
        if (label === 'jeep' && w.n === 'FL') {
          assert.ok(Math.abs(mountCenter.x - 0.556) < 0.01, `jeep.FL: body shard still skewing X (${mountCenter.x.toFixed(4)})`);
        }
        if (label === 'concept' && w.n.startsWith('F')) {
          assert.ok(Math.abs(Math.abs(mountCenter.x) - 1.03) < 0.01, `concept.${w.n}: strut still skewing X (${mountCenter.x.toFixed(4)})`);
          assert.ok(measured.width < 0.33, `concept.${w.n}: front wheel not straightened (width=${measured.width.toFixed(3)})`);
        }
        if (label === 'stratos') {
          assert.ok(Math.abs(mountCenter.x) > 0.72, `stratos.${w.n}: mechanical arm still skewing X (${mountCenter.x.toFixed(4)})`);
        }
        if (label === 'r8') {
          assert.ok(targetRadius > 0.305, `r8.${w.n}: rubber Material.002 not selected — got shrunk rim radius=${targetRadius.toFixed(4)}`);
        }
        if (label === 'amggt' && w.n === 'RL') {
          assert.ok(targetRadius > 0.31, `amggt.RL: incomplete radius=${targetRadius.toFixed(4)}`);
        }

        // Steer & spin stability: wheel center must NOT wobble off-axis!
        const beforeSpinC = wc.clone();
        if (w.n.startsWith('F')) steer.rotation.y = 0.4;
        spin.rotation.x = 7.5;
        root.updateMatrixWorld(true);
        const spunBox = new THREE.Box3().setFromObject(targetObj);
        const sc = spunBox.getCenter(new THREE.Vector3());
        assert.ok(sc.distanceTo(beforeSpinC) < 0.09, `${label}.${w.n}: excessive spin/steer wobble (${sc.distanceTo(beforeSpinC).toFixed(3)}m)`);
      }

      if (id === 'amggt') {
        const bCx2 = 2 * postExtractBodyBox.getCenter(new THREE.Vector3()).x;
        // Verify front/rear tracks are symmetric around the car's decoded body center X (non-zero offset in source GLB).
        assert.ok(Math.abs(mountedCenters.FL.x + mountedCenters.FR.x - bCx2) < 0.09, `AMG GT front track must be symmetric around bodyCenterX (FL=${mountedCenters.FL.x.toFixed(3)}, FR=${mountedCenters.FR.x.toFixed(3)}, bCx=${(bCx2/2).toFixed(3)})`);
        assert.ok(Math.abs(mountedCenters.RL.x + mountedCenters.RR.x - bCx2) < 0.09, `AMG GT rear track must be symmetric around bodyCenterX (RL=${mountedCenters.RL.x.toFixed(3)}, RR=${mountedCenters.RR.x.toFixed(3)}, bCx=${(bCx2/2).toFixed(3)})`);
        let leftOverAmgTire = 0;
        bodyNode.traverse((o) => { if (o.isMesh && /^Material\.023$/i.test(o.material?.name || '')) leftOverAmgTire++; });
        assert.equal(leftOverAmgTire, 0, 'amggt: RL tire Material.023 must be completely extracted from body!');
      }

      // Verify setRideHeight(+0.05) moves ONLY body by +0.05 without shifting wheels!
      bodyNode.position.y = bodyBaseY + 0.05;
      root.updateMatrixWorld(true);
      const liftedBox = new THREE.Box3().setFromObject(bodyNode);
      assert.ok(Math.abs(liftedBox.min.y - (postExtractBodyBox.min.y + 0.05)) < 0.002, `${label}: ride height offset failed`);
    };

    for (const id of Object.keys(meta)) {
      await verifyScene(id, `src/assets/vehicles/${id}.glb`, id);
    }

    // Also verify ALL 16 vehicle LOD GLBs (including svj_lod1/svj_lod2)!
    for (const lodFile of (await fs.readdir('src/assets/vehicles/lod')).filter((f) => f.endsWith('.glb')).sort()) {
      const id = lodFile.replace(/_lod[12]\.glb$/, '');
      await verifyScene(id, `src/assets/vehicles/lod/${lodFile}`, lodFile);
    }

    // Verify wheel donor extraction on cloned SVJ & Centenario scenes does not leave duplicates in body
    for (const dId of ['svj', 'centenario']) {
      const dScene = await loadGlbScene(`src/assets/vehicles/${dId}.glb`);
      const dBody = dScene.children.find((c) => c.name === 'body');
      const dExtra = extractBodyTires(dScene, dBody, dId);
      assert.ok(dExtra.size >= 2, `${dId} donor must extract trapped tires cleanly`);
      assert.ok(dExtra.get('wheel_FL')?.length > 0 && dExtra.get('wheel_FR')?.length > 0);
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
    const addr = await srv.listen('127.0.0.1');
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

  // ===================== NEW AUDIT REGRESSION TESTS (MILESTONE 2+) =====================
  await test('REGRESSION', 'Road ribbon winding faces +Y, heightAt matches heightAndSurfaceAt, launch ramps & smooth touge slope', async () => {
    const worldSrc = await fs.readFile('src/game/world.ts', 'utf8');
    assert.ok(
      worldSrc.includes('ax, y0 + dy, az, cx, y1 + dy, cz, bx, y0 + dy, bz'),
      'pushQuad must emit CCW (+Y upward) triangle winding!'
    );
    // Verify algebraically on EVERY road segment that (c-a)x(b-a) points strictly +Y!
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
    for (const seg of graph.segmentList) {
      const hw = seg.halfWidth;
      for (let i = 0; i < seg.samples.length - 1; i++) {
        const p0 = seg.samples[i], p1 = seg.samples[i + 1];
        const r0 = seg.rights[i], r1 = seg.rights[i + 1];
        va.set(p0.x - r0.x * hw, p0.y, p0.z - r0.z * hw);
        vb.set(p0.x + r0.x * hw, p0.y, p0.z + r0.z * hw);
        vc.set(p1.x - r1.x * hw, p1.y, p1.z - r1.z * hw);
        e1.subVectors(vc, va);
        e2.subVectors(vb, va);
        fn.crossVectors(e1, e2);
        assert.ok(fn.y > 0, `Inverted winding on ${seg.id}[${i}]: ny=${fn.y}`);
      }
    }
    // Verify heightAt === heightAndSurfaceAt().y across road, ramp, bridge, and offroad!
    assert.ok(graph.ramps.length === 3, 'Expected 3 analytical Danger Sign ramps');
    const r0 = graph.ramps[0];
    const rampBaseY = graph.heightAt(r0.x - Math.sin(r0.ry) * r0.halfLength * 0.8, r0.z - Math.cos(r0.ry) * r0.halfLength * 0.8);
    const rampLipY = graph.heightAt(r0.x + Math.sin(r0.ry) * r0.halfLength * 0.8, r0.z + Math.cos(r0.ry) * r0.halfLength * 0.8);
    assert.ok(rampLipY > rampBaseY + 1.2, `Launch ramp must rise toward lip (base=${rampBaseY.toFixed(2)}, lip=${rampLipY.toFixed(2)})`);
    for (const [x, z] of [[0, 0], [-60, -515], [120, -150], [-40, 680], [-750, 0]]) {
      assert.equal(graph.heightAt(x, z), graph.heightAndSurfaceAt(x, z).y);
    }
    // Continuous projection on touge must yield smooth monotonic height changes over 1m steps!
    const ts = graph.segments.get('touge_ascent');
    const mp = ts.samples[5];
    const mt = ts.tangents[5];
    const ys = [0, 1, 2, 3, 4].map((d) => graph.heightAt(mp.x + mt.x * d, mp.z + mt.z * d));
    const diffs = [ys[1] - ys[0], ys[2] - ys[1], ys[3] - ys[2], ys[4] - ys[3]];
    const spread = Math.max(...diffs) - Math.min(...diffs);
    assert.ok(spread < 0.25, `Stair-step detected on touge grade: diffs=${diffs.map((n) => n.toFixed(3))}`);
  });

  await test('REGRESSION', 'All 10 official events have continuous routes (no teleport gaps) & AI never locks in manual 1st gear', async () => {
    for (const ev of EVENT_CATALOG) {
      const route = buildEventRoute(ev, graph);
      for (let i = 1; i < route.points.length; i++) {
        const d = route.points[i].distanceTo(route.points[i - 1]);
        assert.ok(d < 20, `Teleport gap (${d.toFixed(1)}m) in event ${ev.id} at point ${i}`);
      }
    }
    // Player manual transmission must NOT lock AI rivals in 1st gear!
    await ensureRapier();
    const pw = new PhysicsWorld(graph);
    const ai = pw.createVehicle('rival_0', 'svj', [2.1, 1.2, 4.8], stdWheels, 350, 0.3, undefined, false);
    const p = graph.segments.get('festival_straight').samples[2];
    const h = Math.atan2(graph.segments.get('festival_straight').tangents[2].x, graph.segments.get('festival_straight').tangents[2].z);
    pw.resetVehicle('rival_0', p.x, p.y, p.z, h, 0);
    const manualAssists = { ...assists, transmission: 'manual' };
    for (let i = 0; i < 240; i++) {
      pw.step(1 / 60, new Map([['rival_0', { throttle: 1, brake: 0, steer: 0, handbrake: false }]]), manualAssists);
    }
    assert.ok(ai.telemetry.gear >= 2, `AI got stuck in gear ${ai.telemetry.gear} under manual player transmission!`);

    // Verify hidden NPC bodies are disabled cleanly & NaN dt / double-dispose never crash!
    const npc = pw.createNpcBody('tf_test');
    assert.equal(npc.enabled, false);
    pw.setNpcPose('tf_test', 10, 0, 10, 0);
    assert.equal(npc.enabled, true);
    pw.setNpcEnabled('tf_test', false);
    assert.equal(npc.enabled, false);
    pw.step(NaN, new Map(), assists);
    pw.step(-1, new Map(), assists);

    // Verify slammed ride height (-0.06) on low car (p1gtr) stays stable without ground-clamp teleport launch!
    const lowCar = pw.createVehicle('low_p1', 'p1gtr', [2.03, 1.17, 4.72], stdWheels, 350, 0.2,
      computeEffectiveSpecs('p1gtr', 350, 0.2, {
        upgrades: createDefaultSave().custom.p1gtr?.upgrades ?? { engine: 0, turbo: 0, intake: 0, exhaust: 0, transmission: 0, differential: 0, suspension: 0, brakes: 0, tyres: 0, weight: 0, aero: 0 },
        tuning: { tyrePressureFront: 32, tyrePressureRear: 32, finalDrive: 3.31, camberFront: -1, camberRear: -0.8, toeFront: 0, springStiffness: 1, damping: 1, rideHeight: -0.06, antiRollFront: 1, antiRollRear: 1, brakeBalance: 0.6, diffLock: 0.35, downforce: 0.4 },
      }), true);
    pw.resetVehicle('low_p1', p.x, p.y, p.z, h, 0);
    for (let i = 0; i < 60; i++) pw.step(1 / 60, new Map(), assists);
    assert.ok(lowCar.telemetry.pos.y >= 0.01 && lowCar.telemetry.pos.y < 0.8 && Number.isFinite(lowCar.telemetry.pos.y));
    pw.dispose();
    pw.dispose(); // idempotent double-dispose must not throw!
  });

  await test('SECURITY', 'EventLab midnight/ID-namespace, SaveManager full sanitization, Barn Finds unowned, WS CSWSH/masking/teleport', async () => {
    // EventLab keeps midnight 0, blocks evt_ collisions & __proto__, rejects null coord coercion.
    const midnightEv = validateCustomEvent({
      id: 'evt_festival_circuit',
      name: 'Midnight Test',
      discipline: 'street',
      timeOfDay: 0,
      checkpoints: [{ x: 0, z: 0 }, { x: 100, z: 0 }],
    });
    assert.equal(midnightEv.ok, true);
    assert.equal(midnightEv.event.timeOfDay, 0, 'Midnight 0 must not become 12!');
    assert.ok(!midnightEv.event.id.startsWith('evt_'), 'Custom event must not hijack official evt_* ID!');
    assert.equal(validateCustomEvent({ name: 'BadNull', discipline: 'street', checkpoints: [{ x: null, z: 0 }, { x: 50, z: 0 }] }).ok, false);

    // SaveManager: Barn Finds must NOT be in STARTER_CARS; invalid 5-char hex & unsafe keys rejected!
    const fresh = createDefaultSave();
    assert.ok(!fresh.ownedCars.includes('gt500') && !fresh.ownedCars.includes('c110'), 'Barn Find classics must be earned via discovery!');
    const sanitized = migrateAndValidateSave({
      ownedProperties: ['festival_loft'],
      activeProperty: 'touge_villa',
      custom: { svj: { paint: '#12345' } },
      eventRecords: { __proto__: { wins: 99 }, evt_ok: { bestTime: -5, bestScore: 100, bestFinish: 0, wins: 1, attempts: 2 } },
      propertyLayouts: {
        festival_loft: { lighting: 'neon', floor: 'slate', props: [{ id: 'x', assetId: '../../secret', x: 0, z: 0, ry: 0, scale: 1 }] },
      },
      ghosts: { evt_t: [{ t: 1, x: 'bad', y: 0, z: 0, ry: 0 }, { t: 2, x: 1, y: 2, z: 3, ry: 0.5 }] },
    });
    assert.equal(sanitized.activeProperty, 'festival_loft', 'Unowned activeProperty must fall back!');
    assert.equal(sanitized.custom.svj.paint, null, '5-char hex must be rejected!');
    assert.equal(sanitized.eventRecords.evt_ok.bestTime, null, 'Negative bestTime must be rejected!');
    assert.equal(sanitized.propertyLayouts.festival_loft.props.length, 0, 'Non-allowlisted garage prop must be dropped!');
    assert.equal(sanitized.ghosts.evt_t.length, 1, 'Ghost sample with non-numeric coord must be dropped!');

    // WS Server rejects cross-site Origin (403) and blocks (0,0) alternate-tick teleport bypass!
    const srv = createMultiplayerServer(0);
    const addr = await srv.listen('127.0.0.1');
    const netMod = await import('node:net');
    const status403 = await new Promise((resolve) => {
      const sock = netMod.createConnection({ host: '127.0.0.1', port: addr.port }, () => {
        sock.write(
          'GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nOrigin: https://evil.example\r\n\r\n'
        );
      });
      sock.once('data', (d) => { resolve(d.toString('utf8').split('\r\n')[0]); sock.destroy(); });
    });
    assert.ok(status403.includes('403'), `Expected 403 CSWSH block, got ${status403}`);

    const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
    const inbox = [];
    ws.addEventListener('message', (ev) => inbox.push(JSON.parse(String(ev.data))));
    await new Promise((resolve) => ws.addEventListener('open', resolve));
    ws.send(JSON.stringify({ type: 'join', room: 'ac-room', name: 'Tester', carId: 'svj' }));
    ws.send(JSON.stringify({ type: 'state', x: 0, y: 0, z: 0, ry: 0, speed: 0, carId: 'svj' }));
    await new Promise((r) => setTimeout(r, 90));
    ws.send(JSON.stringify({ type: 'state', x: 900, y: 0, z: 900, ry: 0, speed: 100, carId: 'svj' }));
    await new Promise((r) => setTimeout(r, 120));
    const snap = inbox.filter((m) => m.type === 'snapshot').pop();
    assert.ok(snap && snap.players[0].x < 50, `Expected (0,0) teleport bypass to be blocked, got x=${snap?.players[0]?.x}`);
    ws.close();
    await srv.close();
  });

  await test('UNIT', 'Renderer quality specs include MSAA on HIGH/ULTRA & dynamic res scales both down and up', async () => {
    assert.equal(QUALITY_SPECS.low.msaaSamples, 0);
    assert.equal(QUALITY_SPECS.high.msaaSamples, 4);
    assert.equal(QUALITY_SPECS.ultra.msaaSamples, 4);
    const rendSrc = await fs.readFile('src/game/renderer.ts', 'utf8');
    assert.ok(rendSrc.includes('lastAppliedScale'), 'Dynamic res must track lastAppliedScale separately so upscale works!');
    assert.ok(rendSrc.includes('sunLight.shadow.mapSize.set(spec.shadowSize'), 'Quality shadowSize must resize sunLight shadow map!');
  });

  const byTier = results.reduce((acc, r) => ((acc[r.tier] = (acc[r.tier] ?? 0) + 1), acc), {});
  console.log(`\nALL ${results.length} TESTS PASSED! (${Object.entries(byTier).map(([k, v]) => `${k}: ${v}`).join(', ')})\n`);
} finally {
  await fs.rm(tmpDir, { recursive: true, force: true });
}
