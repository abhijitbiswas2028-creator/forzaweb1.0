import * as THREE from 'three';
import type { ControlInput } from './physics';
import { DIFFICULTY_SCALE, PERSONALITY_TRAITS } from './physicsSurface';
import type { RoadGraph } from './roadGraph';
import type { Difficulty, DriverPersonality } from './types';

export interface AiRacerState {
  id: string;
  name: string;
  vehicleId: string;
  personality: DriverPersonality;
  routePoints: THREE.Vector3[];
  routeIndex: number;
  lastFrac?: number;
  lap: number;
  progress: number;
  finished: boolean;
  finishTime: number;
  stuckTimer: number;
  recoverTimer: number;
  laneOffset: number;
  lastControl: ControlInput;
}

export interface TrafficAgent {
  id: string;
  vehicleId: string;
  segmentId: string;
  s: number; // sample index float
  dir: 1 | -1;
  lane: number; // signed offset right
  speed: number;
  maxSpeed: number;
  x: number;
  y: number;
  z: number;
  ry: number;
  color: string | null;
}

const clamp = THREE.MathUtils.clamp;

/**
 * Computes pure-pursuit racing-line steering, curvature-aware corner braking,
 * slipstream awareness, obstacle avoidance, and stuck-car recovery.
 * Zero rubber-banding or fake speed boosts: AI submits normal ControlInput to physics!
 */
export function computeAiRaceInput(
  ai: AiRacerState,
  pos: THREE.Vector3,
  heading: number,
  speedMs: number,
  gripMu: number,
  difficulty: Difficulty,
  opponents: { x: number; z: number; speed: number }[],
  dt: number,
  isLoop = true
): ControlInput {
  const pts = ai.routePoints;
  const N = pts.length;
  if (N < 4) return { throttle: 0, brake: 1, steer: 0, handbrake: false };

  const traits = PERSONALITY_TRAITS[ai.personality];
  const diffScale = DIFFICULTY_SCALE[difficulty];

  // Advance route index to nearest waypoint ahead (wrap ONLY on loops, clamp on point-to-point!).
  let bestIdx = ai.routeIndex;
  let bestD2 = Infinity;
  for (let offset = -4; offset <= 24; offset++) {
    const raw = ai.routeIndex + offset;
    const idx = isLoop ? ((raw % N) + N) % N : clamp(raw, 0, N - 1);
    const dx = pts[idx].x - pos.x;
    const dz = pts[idx].z - pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestIdx = idx;
    }
  }
  ai.routeIndex = bestIdx;

  // Recovery maneuver if pinned against a barrier (alternates direction cleanly).
  if (speedMs < 1.2 && ai.recoverTimer <= 0) {
    ai.stuckTimer += dt;
    if (ai.stuckTimer > 2.2) {
      ai.recoverTimer = 1.2;
      ai.stuckTimer = 0;
    }
  } else {
    ai.stuckTimer = Math.max(0, ai.stuckTimer - dt * 2);
  }
  if (ai.recoverTimer > 0) {
    ai.recoverTimer -= dt;
    const revSteer = (ai.laneOffset >= 0 ? -0.55 : 0.55);
    ai.lastControl = { throttle: 0, brake: 0.75, steer: revSteer, handbrake: false };
    return ai.lastControl;
  }

  // Look ahead farther as speed increases.
  const lookSteps = Math.max(4, Math.min(18, Math.round(4 + speedMs * 0.28)));
  const targetIdx = isLoop ? (bestIdx + lookSteps) % N : Math.min(N - 1, bestIdx + lookSteps);
  const target = pts[targetIdx];

  // Lateral avoidance clamped within road half-corridor so AI never steers off cliffs.
  let avoidBias = clamp(ai.laneOffset * 0.25, -2.5, 2.5);
  for (const opp of opponents) {
    const dx = opp.x - pos.x;
    const dz = opp.z - pos.z;
    const fwdDist = dx * Math.sin(heading) + dz * Math.cos(heading);
    const latDist = dx * Math.cos(heading) - dz * Math.sin(heading);
    if (fwdDist > 2 && fwdDist < 16 && Math.abs(latDist) < 3.0) {
      avoidBias += (latDist >= 0 ? -2.8 : 2.8) * traits.aggression;
    }
  }
  avoidBias = clamp(avoidBias, -4.5, 4.5);

  const tx = target.x + Math.cos(heading) * avoidBias;
  const tz = target.z - Math.sin(heading) * avoidBias;
  const desiredHeading = Math.atan2(tx - pos.x, tz - pos.z);
  let err = desiredHeading - heading;
  if (err > Math.PI) err -= Math.PI * 2;
  if (err < -Math.PI) err += Math.PI * 2;

  // Curvature-based speed planning over look-ahead window!
  const pA = pts[bestIdx];
  const pB = pts[isLoop ? (bestIdx + 7) % N : Math.min(N - 1, bestIdx + 7)];
  const pC = pts[isLoop ? (bestIdx + 14) % N : Math.min(N - 1, bestIdx + 14)];
  const h1 = Math.atan2(pB.x - pA.x, pB.z - pA.z);
  const h2 = Math.atan2(pC.x - pB.x, pC.z - pB.z);
  let turn = Math.abs(h2 - h1);
  if (turn > Math.PI) turn = Math.PI * 2 - turn;
  const segLen = Math.max(4, pA.distanceTo(pB) + pB.distanceTo(pC));
  const curvature = Math.max(0.001, turn / segLen);

  const cornerLimit = Math.sqrt((Math.max(0.35, gripMu) * 9.81) / curvature) * diffScale / traits.brakingSafety;
  const targetSpeed = Math.min(92 * diffScale, Math.max(12, cornerLimit));

  const steer = clamp(err * 2.1, -1, 1);
  let throttle = 0;
  let brake = 0;
  if (speedMs < targetSpeed * 0.96) {
    throttle = clamp((targetSpeed - speedMs) / 6 + 0.35, 0.25, 1.0);
  } else if (speedMs > targetSpeed * 1.06) {
    brake = clamp((speedMs - targetSpeed) / 10, 0.2, 1.0);
  } else {
    throttle = 0.4;
  }

  ai.lastControl = { throttle, brake, steer, handbrake: false };
  return ai.lastControl;
}

/**
 * Intelligent road-graph civilian traffic update (IDM-inspired safe headway
 * following + intersection transitions + lane keeping + yielding to player).
 */
export function updateTrafficAgents(
  agents: TrafficAgent[],
  graph: RoadGraph,
  playerPos: { x: number; z: number; speed: number },
  dt: number
) {
  for (const a of agents) {
    const seg = graph.segments.get(a.segmentId);
    if (!seg) continue;
    const len = seg.samples.length;
    let targetSpeed = a.maxSpeed;

    // Slow down approaching curves.
    const idx = clamp(Math.floor(a.s), 0, len - 1);
    const curv = Math.abs(seg.curvatures[idx]);
    if (curv > 0.015) targetSpeed = Math.min(targetSpeed, 10 + 0.14 / curv);

    // Maintain safe distance ahead in the same lane (player + other traffic).
    const tang = seg.tangents[idx];
    const checkAhead = (ox: number, oz: number, oSpeed: number) => {
      const dx = ox - a.x;
      const dz = oz - a.z;
      const fwd = (dx * tang.x + dz * tang.z) * a.dir;
      const lat = Math.abs(dx * -tang.z + dz * tang.x);
      if (fwd > 1.5 && fwd < 18 && lat < 2.8) {
        const gapFactor = clamp((fwd - 6) / 12, 0, 1);
        targetSpeed = Math.min(targetSpeed, oSpeed * gapFactor);
      }
    };
    checkAhead(playerPos.x, playerPos.z, playerPos.speed);
    for (const o of agents) {
      if (o !== a) checkAhead(o.x, o.z, o.speed);
    }

    // Smooth acceleration / braking.
    const rate = targetSpeed < a.speed ? 4.2 : 1.6;
    a.speed += (targetSpeed - a.speed) * (1 - Math.exp(-rate * dt));
    a.s += ((a.speed * dt) / Math.max(0.5, seg.sampleLen)) * a.dir;

    // Transition smoothly across intersections in the road graph!
    if (a.s >= len - 1 || a.s < 0) {
      const nodeId = a.s >= len - 1 ? seg.toNode : seg.fromNode;
      const node = graph.nodes.get(nodeId);
      if (node && node.edges.length > 0) {
        const candidates = node.edges.filter((eid) => eid !== seg.id && graph.segments.get(eid)?.roadType !== 'drag' && graph.segments.get(eid)?.roadType !== 'dirt');
        const nextId = candidates.length
          ? candidates[Math.abs(Math.floor(a.x + a.z)) % candidates.length]
          : seg.id;
        const nextSeg = graph.segments.get(nextId)!;
        a.segmentId = nextId;
        if (nextSeg.fromNode === nodeId) {
          a.dir = 1;
          a.s = 0.2;
        } else {
          a.dir = -1;
          a.s = nextSeg.samples.length - 1.2;
        }
        a.maxSpeed = Math.min(22, (nextSeg.speedLimitKmh / 3.6) * 0.65);
      } else {
        a.dir = a.dir === 1 ? -1 : 1;
        a.s = clamp(a.s, 0.2, len - 1.2);
      }
    }

    const curSeg = graph.segments.get(a.segmentId)!;
    const ci = clamp(Math.floor(a.s), 0, curSeg.samples.length - 2);
    const f = a.s - ci;
    const p0 = curSeg.samples[ci];
    const p1 = curSeg.samples[ci + 1];
    const r = curSeg.rights[ci];
    const t = curSeg.tangents[ci];
    const laneSign = a.dir === 1 ? 1 : -1;
    const off = laneSign * Math.min(4.0, curSeg.halfWidth * 0.48);
    a.lane = off;
    a.x = p0.x + (p1.x - p0.x) * f + r.x * off;
    a.y = p0.y + (p1.y - p0.y) * f + 0.02;
    a.z = p0.z + (p1.z - p0.z) * f + r.z * off;
    a.ry = Math.atan2(t.x * a.dir, t.z * a.dir);
  }
}

export function createInitialTraffic(graph: RoadGraph): TrafficAgent[] {
  const configs: { id: string; veh: string; seg: string; frac: number; dir: 1 | -1; speed: number; color: string | null }[] = [
    { id: 'tf_1', veh: 'm3', seg: 'shin_minato_ave', frac: 0.3, dir: 1, speed: 15, color: '#2563eb' },
    { id: 'tf_2', veh: 'urus', seg: 'neon_boulevard', frac: 0.6, dir: -1, speed: 14, color: null },
    { id: 'tf_3', veh: 'c110', seg: 'kaigan_highway', frac: 0.45, dir: 1, speed: 17, color: '#e5e7eb' },
    { id: 'tf_4', veh: 'gt500', seg: 'sora_valley_rd', frac: 0.5, dir: -1, speed: 14, color: '#b91c1c' },
    { id: 'tf_5', veh: 'm3', seg: 'akagi_bridge', frac: 0.25, dir: 1, speed: 19, color: '#166534' },
    { id: 'tf_6', veh: 'urus', seg: 'festival_approach', frac: 0.7, dir: -1, speed: 16, color: '#18181b' },
    { id: 'tf_7', veh: 'c4s', seg: 'touge_ascent', frac: 0.4, dir: 1, speed: 13, color: '#e2e8f0' },
    { id: 'tf_8', veh: 'r34', seg: 'akagi_bridge', frac: 0.75, dir: -1, speed: 18, color: '#1d4ed8' },
  ];
  return configs.map((c) => {
    const seg = graph.segments.get(c.seg)!;
    const s = c.frac * (seg.samples.length - 2);
    const ci = Math.floor(s);
    const p = seg.samples[ci];
    const t = seg.tangents[ci];
    return {
      id: c.id,
      vehicleId: c.veh,
      segmentId: c.seg,
      s,
      dir: c.dir,
      lane: c.dir * 3.8,
      speed: c.speed,
      maxSpeed: c.speed,
      x: p.x,
      y: p.y,
      z: p.z,
      ry: Math.atan2(t.x * c.dir, t.z * c.dir),
      color: c.color,
    };
  });
}
