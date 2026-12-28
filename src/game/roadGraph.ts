import * as THREE from 'three';
import type { DistrictId, SurfaceType } from './types';

export type RoadType = 'circuit' | 'highway' | 'urban' | 'touge' | 'rural' | 'coast' | 'dirt' | 'drag' | 'bridge';

export interface RoadNode {
  id: string;
  x: number;
  y: number;
  z: number;
  district: DistrictId;
  edges: string[];
}

export interface RoadSegment {
  id: string;
  name: string;
  fromNode: string;
  toNode: string;
  roadType: RoadType;
  surface: SurfaceType;
  district: DistrictId;
  halfWidth: number;
  lanes: number;
  speedLimitKmh: number;
  twoWay: boolean;
  length: number;
  sampleLen: number;
  samples: THREE.Vector3[];
  tangents: THREE.Vector3[];
  rights: THREE.Vector3[];
  normals: THREE.Vector3[];
  curvatures: number[]; // signed turn rate rad/m
}

export interface WorldActivity {
  id: string;
  kind: 'landmark' | 'speed_trap' | 'drift_zone' | 'danger_sign' | 'barn_find' | 'property';
  name: string;
  description: string;
  district: DistrictId;
  x: number;
  y: number;
  z: number;
  ry?: number;
  radius: number;
  target?: number;
  rewardCar?: string;
  price?: number;
}

export const WORLD_SIZE = 2400;
export const WORLD_HALF = WORLD_SIZE / 2;
export const TERRAIN_SEG = 240;
export const WATER_LEVEL = -1.3;
export const LAKE = { x: 120, z: -40, r: 235 };

const smooth = (x: number, min: number, max: number) => {
  const t = Math.max(0, Math.min(1, (x - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

const hash2 = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Node coordinates define the interconnected Akagi Bay & Kuroshio Region. */
const RAW_NODES: Omit<RoadNode, 'edges'>[] = [
  { id: 'fest_w', x: -240, y: 0, z: -510, district: 'festival' },
  { id: 'fest_e', x: 160, y: 0, z: -510, district: 'festival' },
  { id: 'coast_s', x: 480, y: 0, z: -430, district: 'coast' },
  { id: 'metro_s', x: 560, y: 0, z: -120, district: 'metro' },
  { id: 'metro_n', x: 520, y: 0, z: 220, district: 'metro' },
  { id: 'touge_e', x: 260, y: 24, z: 540, district: 'touge' },
  { id: 'touge_peak', x: -40, y: 58, z: 680, district: 'touge' },
  { id: 'touge_w', x: -380, y: 28, z: 510, district: 'touge' },
  { id: 'rural_n', x: -580, y: 10, z: 180, district: 'rural' },
  { id: 'rural_s', x: -540, y: 3, z: -240, district: 'rural' },
  { id: 'drag_end', x: -240, y: 0, z: -980, district: 'festival' },
];

interface RawEdge {
  id: string;
  name: string;
  from: string;
  to: string;
  via: [number, number, number][];
  roadType: RoadType;
  surface: SurfaceType;
  district: DistrictId;
  halfWidth: number;
  lanes: number;
  speedLimitKmh: number;
  twoWay: boolean;
  spacing: number;
}

const RAW_EDGES: RawEdge[] = [
  {
    id: 'festival_straight',
    name: 'Horizon X Paddock Straight',
    from: 'fest_w',
    to: 'fest_e',
    via: [[-60, 0, -515], [40, 0, -515]],
    roadType: 'circuit',
    surface: 'asphalt',
    district: 'festival',
    halfWidth: 9.5,
    lanes: 4,
    speedLimitKmh: 180,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'kaigan_highway',
    name: 'Kaigan Coastal Highway',
    from: 'fest_e',
    to: 'coast_s',
    via: [[330, 0, -500]],
    roadType: 'coast',
    surface: 'asphalt',
    district: 'coast',
    halfWidth: 8.5,
    lanes: 2,
    speedLimitKmh: 160,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'shin_minato_ave',
    name: 'Shin-Minato Bay Avenue',
    from: 'coast_s',
    to: 'metro_s',
    via: [[565, 0, -290]],
    roadType: 'urban',
    surface: 'asphalt',
    district: 'metro',
    halfWidth: 9.0,
    lanes: 4,
    speedLimitKmh: 110,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'neon_boulevard',
    name: 'Kuroshio Neon Boulevard',
    from: 'metro_s',
    to: 'metro_n',
    via: [[615, 0, 50]],
    roadType: 'urban',
    surface: 'asphalt',
    district: 'metro',
    halfWidth: 9.0,
    lanes: 4,
    speedLimitKmh: 100,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'touge_ascent',
    name: 'Kuroshio East Touge',
    from: 'metro_n',
    to: 'touge_e',
    via: [[470, 5, 360], [390, 14, 415], [340, 19, 495]],
    roadType: 'touge',
    surface: 'asphalt',
    district: 'touge',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 90,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'touge_switchbacks',
    name: 'Kuroshio Summit Switchbacks',
    from: 'touge_e',
    to: 'touge_peak',
    via: [[210, 31, 610], [140, 39, 555], [75, 48, 650]],
    roadType: 'touge',
    surface: 'asphalt',
    district: 'touge',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 75,
    twoWay: true,
    spacing: 4.5,
  },
  {
    id: 'touge_descent',
    name: 'Kuroshio West Hairpins',
    from: 'touge_peak',
    to: 'touge_w',
    via: [[-145, 51, 625], [-210, 42, 680], [-310, 35, 585]],
    roadType: 'touge',
    surface: 'asphalt',
    district: 'touge',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 80,
    twoWay: true,
    spacing: 4.5,
  },
  {
    id: 'forest_run',
    name: 'Cedar Ridge Pass',
    from: 'touge_w',
    to: 'rural_n',
    via: [[-485, 20, 405], [-560, 14, 300]],
    roadType: 'rural',
    surface: 'asphalt',
    district: 'rural',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 110,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'sora_valley_rd',
    name: 'Sora Valley Road',
    from: 'rural_n',
    to: 'rural_s',
    via: [[-520, 6, 40], [-610, 5, -90]],
    roadType: 'rural',
    surface: 'asphalt',
    district: 'rural',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 100,
    twoWay: true,
    spacing: 5,
  },
  {
    id: 'festival_approach',
    name: 'Shrine Gate Approach',
    from: 'rural_s',
    to: 'fest_w',
    via: [[-445, 1, -415], [-345, 0, -490]],
    roadType: 'rural',
    surface: 'asphalt',
    district: 'festival',
    halfWidth: 8.5,
    lanes: 2,
    speedLimitKmh: 140,
    twoWay: true,
    spacing: 5,
  },
  // Cross-bay express bridge connecting Metro to Rural/Festival!
  {
    id: 'akagi_bridge',
    name: 'Akagi Cross-Bay Express Bridge',
    from: 'metro_s',
    to: 'rural_s',
    via: [[330, 5, -135], [120, 8.5, -150], [-140, 6.5, -175], [-350, 3, -210]],
    roadType: 'bridge',
    surface: 'asphalt',
    district: 'coast',
    halfWidth: 8.0,
    lanes: 2,
    speedLimitKmh: 170,
    twoWay: true,
    spacing: 5.5,
  },
  // Unpaved Rally Gravel Stage through Sora Valley!
  {
    id: 'sora_rally',
    name: 'Sora Dirt Rally Stage',
    from: 'rural_n',
    to: 'touge_w',
    via: [[-410, 14, 165], [-260, 18, 285], [-330, 23, 390]],
    roadType: 'dirt',
    surface: 'gravel',
    district: 'rural',
    halfWidth: 6.5,
    lanes: 2,
    speedLimitKmh: 95,
    twoWay: true,
    spacing: 5,
  },
  // Dead-straight Festival 470m Drag Strip!
  {
    id: 'festival_drag',
    name: 'Festival Quarter-Mile Strip',
    from: 'fest_w',
    to: 'drag_end',
    via: [[-240, 0, -680], [-240, 0, -840]],
    roadType: 'drag',
    surface: 'asphalt',
    district: 'festival',
    halfWidth: 10,
    lanes: 2,
    speedLimitKmh: 360,
    twoWay: true,
    spacing: 6,
  },
  // High-speed Touge Crest Bypass
  {
    id: 'touge_bypass',
    name: 'Akagi Ridge Tunnel Bypass',
    from: 'touge_e',
    to: 'touge_w',
    via: [[40, 34, 465], [-170, 31, 455]],
    roadType: 'highway',
    surface: 'asphalt',
    district: 'touge',
    halfWidth: 8.0,
    lanes: 2,
    speedLimitKmh: 140,
    twoWay: true,
    spacing: 5.5,
  },
  // Dedicated Physics Proving Ground: straight, elevation hill/crest, fast corner, hairpin, kerbs, gravel & grass runoff!
  {
    id: 'proving_ground_north',
    name: 'Festival Proving Ground (Asphalt/Hill)',
    from: 'fest_w',
    to: 'fest_e',
    via: [[-200, 0, -640], [-75, 11, -725], [80, 0, -695], [190, 0, -620]],
    roadType: 'circuit',
    surface: 'asphalt',
    district: 'festival',
    halfWidth: 9.0,
    lanes: 2,
    speedLimitKmh: 220,
    twoWay: true,
    spacing: 4.5,
  },
  {
    id: 'proving_ground_gravel',
    name: 'Festival Proving Ground (Gravel Hairpin)',
    from: 'fest_e',
    to: 'drag_end',
    via: [[120, 0, -830], [-20, 4, -930], [-140, 0, -965]],
    roadType: 'dirt',
    surface: 'gravel',
    district: 'festival',
    halfWidth: 7.5,
    lanes: 2,
    speedLimitKmh: 120,
    twoWay: true,
    spacing: 5.0,
  },
];

export const MAIN_LOOP_IDS = [
  'festival_straight',
  'kaigan_highway',
  'shin_minato_ave',
  'neon_boulevard',
  'touge_ascent',
  'touge_switchbacks',
  'touge_descent',
  'forest_run',
  'sora_valley_rd',
  'festival_approach',
];

export const WORLD_ACTIVITIES: WorldActivity[] = [
  // Landmarks / Scenic Viewpoints
  { id: 'lm_festival', kind: 'landmark', name: 'Horizon X Festival Plaza', description: 'Heart of the Akagi Bay automotive festival.', district: 'festival', x: -60, y: 0, z: -515, radius: 32 },
  { id: 'lm_neon', kind: 'landmark', name: 'Shin-Minato Neon Crossing', description: 'Skyscraper corridor lit by towering digital billboards.', district: 'metro', x: 615, y: 0, z: 50, radius: 34 },
  { id: 'lm_summit', kind: 'landmark', name: 'Kuroshio Summit Overlook', description: 'Highest hairpin vantage point overlooking the bay.', district: 'touge', x: -40, y: 58, z: 680, radius: 30 },
  { id: 'lm_lighthouse', kind: 'landmark', name: 'Kaigan Point Lighthouse', description: 'Coastal beacon guarding Akagi Bay.', district: 'coast', x: 350, y: 2, z: -260, radius: 38 },
  { id: 'lm_torii', kind: 'landmark', name: 'Sora Valley Shrine Gate', description: 'Vermilion roadside torii framing the rural pass.', district: 'rural', x: -520, y: 6, z: 40, radius: 28 },
  { id: 'lm_bridge', kind: 'landmark', name: 'Akagi Cross-Bay Span', description: 'Long express viaduct linking metro docks to countryside.', district: 'coast', x: 120, y: 8.5, z: -150, radius: 42 },

  // Speed Traps
  { id: 'st_festival', kind: 'speed_trap', name: 'Festival Straight Trap', description: 'Hold flat out past the paddock gantry.', district: 'festival', x: 50, y: 0, z: -515, radius: 18, target: 260 },
  { id: 'st_bridge', kind: 'speed_trap', name: 'Bay Span Trap', description: 'High-speed crossing over Akagi Bay.', district: 'coast', x: 110, y: 8.5, z: -150, radius: 18, target: 280 },
  { id: 'st_coast', kind: 'speed_trap', name: 'Kaigan Sweep Trap', description: 'Fast coastal kink near the harbour.', district: 'coast', x: 400, y: 0, z: -475, radius: 18, target: 240 },
  { id: 'st_drag', kind: 'speed_trap', name: 'Quarter-Mile Trap', description: 'Top trap speed on the Festival drag strip.', district: 'festival', x: -240, y: 0, z: -910, radius: 20, target: 300 },

  // Drift Zones
  { id: 'dz_touge', kind: 'drift_zone', name: 'Kuroshio Hairpin Drift', description: 'Link consecutive alpine hairpins smoothly.', district: 'touge', x: 140, y: 39, z: 555, radius: 75, target: 2500 },
  { id: 'dz_metro', kind: 'drift_zone', name: 'Harbour Neon Drift', description: 'Slide wide beneath the city lights.', district: 'metro', x: 565, y: 0, z: -290, radius: 65, target: 2200 },
  { id: 'dz_rural', kind: 'drift_zone', name: 'Sora Gravel Slide', description: 'Long sideways dirt drift in the valley.', district: 'rural', x: -260, y: 18, z: 285, radius: 65, target: 1800 },

  // Danger Signs (jumps) — placed cleanly along straights/crests off racing intersections
  { id: 'ds_festival', kind: 'danger_sign', name: 'Paddock Launch Ramp', description: 'Launch clear down the festival apron.', district: 'festival', x: -120, y: 0, z: -515, radius: 18, target: 65 },
  { id: 'ds_valley', kind: 'danger_sign', name: 'Terrace Crest Jump', description: 'Hit the dirt crest with full rally commit.', district: 'rural', x: -410, y: 14, z: 165, radius: 18, target: 50 },
  { id: 'ds_coast', kind: 'danger_sign', name: 'Breakwater Leap', description: 'Soar alongside the harbour shoreline.', district: 'coast', x: 390, y: 0, z: -480, radius: 18, target: 55 },

  // Barn Finds (hidden classic restorations)
  { id: 'bf_gt500', kind: 'barn_find', name: 'Sora Old Barn', description: 'Dusty timber barn concealing a 1967 Mustang.', district: 'rural', x: -640, y: 4, z: -60, radius: 22, rewardCar: 'gt500' },
  { id: 'bf_c110', kind: 'barn_find', name: 'Old Coastal Garage', description: 'Forgotten shed housing a 1973 Skyline 2000 GT-R.', district: 'coast', x: 420, y: 0, z: -575, radius: 22, rewardCar: 'c110' },

  // Purchasable Player Properties / Garages
  { id: 'festival_loft', kind: 'property', name: 'Festival Loft Garage', description: 'Starter showroom right at Horizon X Festival Plaza.', district: 'festival', x: -200, y: 0, z: -460, radius: 24, price: 0 },
  { id: 'neon_penthouse', kind: 'property', name: 'Shin-Minato Sky Deck', description: 'Modern concrete showcase overlooking Neon Boulevard.', district: 'metro', x: 675, y: 0, z: 110, radius: 24, price: 145000 },
  { id: 'touge_villa', kind: 'property', name: 'Kuroshio Ridge Villa', description: 'Quiet timber sanctuary perched near the mountain pass.', district: 'touge', x: -120, y: 48, z: 590, radius: 24, price: 220000 },
];

export interface RoadHit {
  segment: RoadSegment;
  index: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  dist: number;
  signedOffset: number; // + right of segment tangent
  onRoad: boolean;
  onKerb: boolean;
  surface: SurfaceType;
}

export interface RouteResult {
  segmentIds: string[];
  waypoints: THREE.Vector3[];
  distanceM: number;
  etaS: number;
  nextTurn: string;
}

const GRID_CELL = 40;

export interface DangerSignRamp {
  id: string;
  x: number;
  y: number;
  z: number;
  ry: number; // forward +Z rotated by ry (ramp rises along forward direction)
  halfWidth: number;
  halfLength: number;
  rise: number; // total height gained along ramp length
}

export class RoadGraph {
  readonly nodes = new Map<string, RoadNode>();
  readonly segments = new Map<string, RoadSegment>();
  readonly segmentList: RoadSegment[] = [];
  readonly mainLoop: { samples: THREE.Vector3[]; tangents: THREE.Vector3[]; rights: THREE.Vector3[]; normals: THREE.Vector3[]; length: number; sampleLen: number };
  readonly ramps: DangerSignRamp[] = [];
  private spatialGrid = new Map<string, { seg: RoadSegment; i: number }[]>();
  private heights = new Float32Array((TERRAIN_SEG + 1) * (TERRAIN_SEG + 1));
  readonly totalRoadLengthM: number;

  constructor() {
    for (const n of RAW_NODES) {
      this.nodes.set(n.id, { ...n, edges: [] });
    }
    let totalLen = 0;
    for (const e of RAW_EDGES) {
      const seg = this.buildSegment(e);
      this.segments.set(seg.id, seg);
      this.segmentList.push(seg);
      this.nodes.get(e.from)!.edges.push(seg.id);
      this.nodes.get(e.to)!.edges.push(seg.id);
      totalLen += seg.length;

      for (let i = 0; i < seg.samples.length; i++) {
        const p = seg.samples[i];
        const k = `${Math.floor(p.x / GRID_CELL)},${Math.floor(p.z / GRID_CELL)}`;
        let bucket = this.spatialGrid.get(k);
        if (!bucket) {
          bucket = [];
          this.spatialGrid.set(k, bucket);
        }
        bucket.push({ seg, i });
      }
    }
    this.totalRoadLengthM = totalLen;

    // Build unified ordered main loop samples for circuit races & ambient loop traffic.
    const loopSamples: THREE.Vector3[] = [];
    const loopTangents: THREE.Vector3[] = [];
    const loopRights: THREE.Vector3[] = [];
    const loopNormals: THREE.Vector3[] = [];
    let loopLen = 0;
    for (const id of MAIN_LOOP_IDS) {
      const seg = this.segments.get(id)!;
      for (let i = 0; i < seg.samples.length - 1; i++) {
        loopSamples.push(seg.samples[i].clone());
        loopTangents.push(seg.tangents[i].clone());
        loopRights.push(seg.rights[i].clone());
        loopNormals.push(seg.normals[i].clone());
      }
      loopLen += seg.length;
    }
    this.mainLoop = {
      samples: loopSamples,
      tangents: loopTangents,
      rights: loopRights,
      normals: loopNormals,
      length: loopLen,
      sampleLen: loopLen / loopSamples.length,
    };

    this.buildHeightfield();

    // Build authoritative analytical Danger Sign launch ramps aligned to road tangents
    // so rendered ramps and physics ground height agree identically!
    for (const act of WORLD_ACTIVITIES) {
      if (act.kind !== 'danger_sign') continue;
      const hit = this.nearestRoad(act.x, act.z, 3);
      const ry = hit ? Math.atan2(hit.tangent.x, hit.tangent.z) : 0;
      const rx = hit ? hit.point.x + hit.right.x * 2.2 : act.x;
      const rz = hit ? hit.point.z + hit.right.z * 2.2 : act.z;
      const baseY = hit ? hit.point.y + 0.02 : this.terrainHeightRaw(rx, rz);
      this.ramps.push({
        id: act.id,
        x: rx,
        y: baseY,
        z: rz,
        ry,
        halfWidth: 3.25,
        halfLength: 5.5,
        rise: 2.35,
      });
    }
  }

  private buildSegment(e: RawEdge): RoadSegment {
    const start = this.nodes.get(e.from)!;
    const end = this.nodes.get(e.to)!;
    const pts = [
      new THREE.Vector3(start.x, start.y, start.z),
      ...e.via.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      new THREE.Vector3(end.x, end.y, end.z),
    ];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const length = curve.getLength();
    const count = Math.max(8, Math.round(length / e.spacing));
    const samples = curve.getSpacedPoints(count);
    const up = new THREE.Vector3(0, 1, 0);

    const tangents: THREE.Vector3[] = [];
    const rights: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    for (let i = 0; i < samples.length; i++) {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      const t = next.clone().sub(prev).normalize();
      // Right vector stays horizontal so road surface never banks uncontrollably into terrain.
      const r = new THREE.Vector3(t.z, 0, -t.x);
      if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
      r.normalize();
      const n = new THREE.Vector3().crossVectors(t, r).normalize();
      if (n.y < 0) n.negate();
      tangents.push(t);
      rights.push(r);
      normals.push(n);
    }

    const curvatures: number[] = [];
    const sampleLen = length / count;
    for (let i = 0; i < samples.length; i++) {
      const t0 = tangents[Math.max(0, i - 3)];
      const t1 = tangents[Math.min(samples.length - 1, i + 3)];
      const yaw0 = Math.atan2(t0.x, t0.z);
      const yaw1 = Math.atan2(t1.x, t1.z);
      let dYaw = yaw1 - yaw0;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      curvatures.push(dYaw / Math.max(sampleLen * 6, 1));
    }

    void up;
    return {
      id: e.id,
      name: e.name,
      fromNode: e.from,
      toNode: e.to,
      roadType: e.roadType,
      surface: e.surface,
      district: e.district,
      halfWidth: e.halfWidth,
      lanes: e.lanes,
      speedLimitKmh: e.speedLimitKmh,
      twoWay: e.twoWay,
      length,
      sampleLen,
      samples,
      tangents,
      rights,
      normals,
      curvatures,
    };
  }

  /** Continuous O(1) spatial-hash nearest-road lookup with polyline segment projection (no 5m stair-stepping!). */
  nearestRoad(x: number, z: number, maxSearchCells = 2): RoadHit | null {
    const cx = Math.floor(x / GRID_CELL);
    const cz = Math.floor(z / GRID_CELL);
    let bestSeg: RoadSegment | null = null;
    let bestIdx = 0;
    let bestD2 = Infinity;

    for (let radius = 1; radius <= maxSearchCells; radius++) {
      for (let gx = cx - radius; gx <= cx + radius; gx++) {
        for (let gz = cz - radius; gz <= cz + radius; gz++) {
          const bucket = this.spatialGrid.get(`${gx},${gz}`);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const item = bucket[b];
            const p = item.seg.samples[item.i];
            const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestSeg = item.seg;
              bestIdx = item.i;
            }
          }
        }
      }
      if (bestSeg !== null && bestD2 < (GRID_CELL * radius) ** 2) break;
    }

    if (bestSeg === null) return null;
    const seg: RoadSegment = bestSeg;
    const nS = seg.samples.length;

    // Project (x, z) continuously onto adjacent segment edges so Y, tangent & normal interpolate smoothly.
    let bestProjDist2 = bestD2;
    let projPt = seg.samples[bestIdx];
    let projTan = seg.tangents[bestIdx];
    let projRight = seg.rights[bestIdx];
    let projNorm = seg.normals[bestIdx];
    let projCurv = seg.curvatures[bestIdx];

    for (let eIdx = Math.max(0, bestIdx - 1); eIdx < Math.min(nS - 1, bestIdx + 1); eIdx++) {
      const a = seg.samples[eIdx];
      const b = seg.samples[eIdx + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const abLen2 = abx * abx + abz * abz;
      if (abLen2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / abLen2));
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const d2 = (px - x) ** 2 + (pz - z) ** 2;
      if (d2 < bestProjDist2) {
        bestProjDist2 = d2;
        projPt = new THREE.Vector3(px, a.y + (b.y - a.y) * t, pz);
        projTan = seg.tangents[eIdx].clone().lerp(seg.tangents[eIdx + 1], t).normalize();
        projRight = seg.rights[eIdx].clone().lerp(seg.rights[eIdx + 1], t).normalize();
        projNorm = seg.normals[eIdx].clone().lerp(seg.normals[eIdx + 1], t).normalize();
        projCurv = seg.curvatures[eIdx] + (seg.curvatures[eIdx + 1] - seg.curvatures[eIdx]) * t;
      }
    }

    const dx = x - projPt.x;
    const dz = z - projPt.z;
    const dist = Math.sqrt(bestProjDist2);
    // Note: in Three.js (+X left, +Y up, +Z forward), (t.z, 0, -t.x) points LEFT of travel tangent.
    const signedOffset = dx * projRight.x + dz * projRight.z;
    const absOff = Math.abs(signedOffset);
    const onRoad = absOff <= seg.halfWidth + 0.5 && dist <= seg.halfWidth + 2.5;
    const onKerb = !onRoad && absOff <= seg.halfWidth + 1.8 && dist <= seg.halfWidth + 3.2 && seg.surface === 'asphalt' && Math.abs(projCurv) > 0.014;
    const surface: SurfaceType = onKerb
      ? 'kerb'
      : onRoad
        ? seg.surface
        : this.offroadSurfaceAt(x, z);

    return {
      segment: seg,
      index: bestIdx,
      point: projPt,
      tangent: projTan,
      right: projRight,
      normal: projNorm,
      dist,
      signedOffset,
      onRoad,
      onKerb,
      surface,
    };
  }

  districtAt(x: number, z: number): DistrictId {
    if (z > 320) return 'touge';
    if (x > 300 && z > -280) return 'metro';
    if (z < -420 && x < 240 && x > -420) return 'festival';
    if (x > 80 && z < -20) return 'coast';
    return 'rural';
  }

  offroadSurfaceAt(x: number, z: number): SurfaceType {
    const h = this.terrainHeightRaw(x, z);
    const dLake = Math.hypot(x - LAKE.x, z - LAKE.z);
    if (h < WATER_LEVEL + 1.2 && dLake < LAKE.r + 35) return 'sand';
    if (h > 48 && z > 360) return 'snow';
    if (h > 30) return 'gravel';
    if (x > 360 && z > -260 && z < 300) return 'asphalt'; // urban plaza/concrete
    return 'grass';
  }

  private buildHeightfield() {
    const step = WORLD_SIZE / TERRAIN_SEG;
    for (let j = 0; j <= TERRAIN_SEG; j++) {
      for (let i = 0; i <= TERRAIN_SEG; i++) {
        const x = -WORLD_HALF + i * step;
        const z = -WORLD_HALF + j * step;

        // Macro terrain sculpture for each district.
        const festivalFlat = 1 - smooth(Math.hypot(x + 80, z + 560), 120, 320);
        const metroFlat = 1 - smooth(Math.hypot(x - 560, z - 20), 180, 360);
        const northMountain = smooth(z, 220, 740);
        const outerRim = smooth(Math.hypot(x, z), 780, 1140);

        const baseHills =
          valueNoise(x / 120, z / 120) * 14 +
          valueNoise(x / 46, z / 46) * 3.5;
        const mountains =
          northMountain * (valueNoise(x / 170, z / 170) * 68 + valueNoise(x / 68, z / 68) * 18) +
          outerRim * (valueNoise(x / 180, z / 180) * 52 + 12);

        let h = (baseHills + mountains) * (1 - Math.max(festivalFlat, metroFlat) * 0.96);

        // Carve Akagi Bay basin.
        const ld = Math.hypot(x - LAKE.x, z - LAKE.z) + (valueNoise(x / 55, z / 55) - 0.5) * 40;
        const lakeMask = 1 - smooth(ld, LAKE.r - 55, LAKE.r + 25);
        h = h * (1 - lakeMask) + -5.8 * lakeMask;

        // Smoothly carve terrain directly under every road segment (except bridge deck, which stays above water!).
        const hit = this.nearestRoad(x, z, 3);
        if (hit && hit.segment.roadType !== 'bridge') {
          const blend = 1 - smooth(hit.dist, hit.segment.halfWidth + 2, hit.segment.halfWidth + 30);
          h = h * (1 - blend) + (hit.point.y - 0.14) * blend;
        } else if (hit && hit.segment.roadType === 'bridge') {
          // Keep water deep beneath bridge deck so boats/bay look clean.
          const underDeck = 1 - smooth(hit.dist, hit.segment.halfWidth, hit.segment.halfWidth + 20);
          if (ld < LAKE.r) h = Math.min(h, -4.5 * underDeck + h * (1 - underDeck));
        }

        // Smoothly flatten Festival drag strip without sheer terrain cliff walls at edges.
        if (Math.abs(x + 240) < 68 && z < -460 && z > -1060) {
          const sx = 1 - smooth(Math.abs(x + 240), 22, 68);
          const sz = z < -980 ? 1 - smooth(-980 - z, 15, 80) : z > -510 ? 1 - smooth(z + 510, 15, 50) : 1;
          const flat = sx * sz;
          h = h * (1 - flat);
        }

        this.heights[j * (TERRAIN_SEG + 1) + i] = h;
      }
    }
  }

  terrainHeightRaw(x: number, z: number): number {
    const step = WORLD_SIZE / TERRAIN_SEG;
    const gx = THREE.MathUtils.clamp((x + WORLD_HALF) / step, 0, TERRAIN_SEG - 0.001);
    const gz = THREE.MathUtils.clamp((z + WORLD_HALF) / step, 0, TERRAIN_SEG - 0.001);
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const w = TERRAIN_SEG + 1;
    const a = this.heights[j * w + i];
    const b = this.heights[j * w + i + 1];
    const c = this.heights[(j + 1) * w + i];
    const d = this.heights[(j + 1) * w + i + 1];
    return fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  /** Returns ramp surface height if (x, z) lies on a Danger Sign launch ramp, else null. */
  private rampHeightAt(x: number, z: number): number | null {
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      const dx = x - r.x;
      const dz = z - r.z;
      const cs = Math.cos(-r.ry);
      const sn = Math.sin(-r.ry);
      const lx = dx * cs + dz * sn;
      const lz = -dx * sn + dz * cs;
      if (Math.abs(lx) <= r.halfWidth && Math.abs(lz) <= r.halfLength) {
        const u = (lz + r.halfLength) / (r.halfLength * 2); // 0 at base -> 1 at lip
        return r.y + u * r.rise;
      }
    }
    return null;
  }

  /**
   * Authoritative drivable ground height: unified with heightAndSurfaceAt(), respects
   * elevated bridges, analytical launch ramps, and smooth road shoulder transitions.
   */
  heightAt(x: number, z: number): number {
    return this.heightAndSurfaceAt(x, z).y;
  }

  heightAndSurfaceAt(x: number, z: number): { y: number; surface: SurfaceType; road: RoadHit | null } {
    const raw = this.terrainHeightRaw(x, z);
    const road = this.nearestRoad(x, z, 1);
    const rampY = this.rampHeightAt(x, z);
    if (road) {
      const absOff = Math.abs(road.signedOffset);
      if (absOff <= road.segment.halfWidth + 1.8 && road.dist <= road.segment.halfWidth + 3.0) {
        const roadY = road.point.y + 0.02;
        const baseY = road.segment.roadType === 'bridge' ? roadY : Math.max(raw, roadY);
        return {
          y: rampY !== null ? Math.max(baseY, rampY) : baseY,
          surface: rampY !== null ? 'kerb' : road.surface,
          road,
        };
      }
      if (road.segment.roadType !== 'bridge' && absOff <= road.segment.halfWidth + 5.0 && road.dist <= road.segment.halfWidth + 6.0) {
        // Smooth shoulder blend eliminating vertical cliff step at road edge!
        const blend = 1 - smooth(absOff, road.segment.halfWidth + 1.8, road.segment.halfWidth + 5.0);
        const y = raw * (1 - blend) + (road.point.y + 0.02) * blend;
        return { y: rampY !== null ? Math.max(y, rampY) : y, surface: this.offroadSurfaceAt(x, z), road };
      }
    }
    const finalY = rampY !== null ? Math.max(raw, rampY) : raw;
    return { y: finalY, surface: rampY !== null ? 'kerb' : this.offroadSurfaceAt(x, z), road };
  }

  /**
   * Regression integrity check: verifies every node is connected, endpoints match
   * node coordinates within tolerance, no NaN samples/normals exist, and graph is connected.
   */
  verifyIntegrity(): { ok: boolean; errors: string[]; disconnectedNodes: string[]; maxEndpointErrorM: number } {
    const errors: string[] = [];
    let maxEndpointErrorM = 0;

    for (const seg of this.segmentList) {
      const from = this.nodes.get(seg.fromNode);
      const to = this.nodes.get(seg.toNode);
      if (!from || !to) {
        errors.push(`Segment ${seg.id} references missing node.`);
        continue;
      }
      const pStart = seg.samples[0];
      const pEnd = seg.samples[seg.samples.length - 1];
      const eStart = Math.hypot(pStart.x - from.x, pStart.y - from.y, pStart.z - from.z);
      const eEnd = Math.hypot(pEnd.x - to.x, pEnd.y - to.y, pEnd.z - to.z);
      maxEndpointErrorM = Math.max(maxEndpointErrorM, eStart, eEnd);
      if (eStart > 0.25 || eEnd > 0.25) {
        errors.push(`Segment ${seg.id} endpoint discontinuity: start=${eStart.toFixed(2)}m end=${eEnd.toFixed(2)}m`);
      }
      for (let i = 0; i < seg.samples.length; i++) {
        const p = seg.samples[i];
        const n = seg.normals[i];
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z) || !Number.isFinite(n.y) || n.y <= 0.1) {
          errors.push(`Invalid sample/normal on ${seg.id}[${i}]`);
          break;
        }
      }
    }

    // BFS connectivity from fest_w across all nodes.
    const visited = new Set<string>();
    const queue = ['fest_w'];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      const node = this.nodes.get(cur);
      if (!node) continue;
      for (const eid of node.edges) {
        const s = this.segments.get(eid)!;
        const other = s.fromNode === cur ? s.toNode : s.fromNode;
        if (!visited.has(other)) queue.push(other);
      }
    }
    const disconnectedNodes = [...this.nodes.keys()].filter((id) => !visited.has(id));
    if (disconnectedNodes.length > 0) errors.push(`Disconnected nodes: ${disconnectedNodes.join(', ')}`);

    return { ok: errors.length === 0, errors, disconnectedNodes, maxEndpointErrorM };
  }

  getHeightfieldData(): Float32Array {
    return this.heights;
  }

  /** Real A* GPS route calculation across the Akagi Bay road network. */
  findRoute(fromX: number, fromZ: number, toX: number, toZ: number): RouteResult | null {
    const startHit = this.nearestRoad(fromX, fromZ, 4);
    const endHit = this.nearestRoad(toX, toZ, 4);
    if (!startHit || !endHit) return null;

    if (startHit.segment.id === endHit.segment.id) {
      const i0 = Math.min(startHit.index, endHit.index);
      const i1 = Math.max(startHit.index, endHit.index);
      const pts = startHit.segment.samples.slice(i0, i1 + 1);
      if (startHit.index > endHit.index) pts.reverse();
      let dist = 0;
      for (let i = 1; i < pts.length; i++) dist += pts[i].distanceTo(pts[i - 1]);
      return {
        segmentIds: [startHit.segment.id],
        waypoints: pts.map((p) => p.clone()),
        distanceM: dist,
        etaS: dist / ((startHit.segment.speedLimitKmh / 3.6) * 0.85),
        nextTurn: `Follow ${startHit.segment.name}`,
      };
    }

    const startNode = this.closestNode(fromX, fromZ);
    const endNode = this.closestNode(toX, toZ);
    if (!startNode || !endNode) return null;

    // Admissible travel-time A*: heuristic = Euclidean distance / 100 m/s (<= any legal segment time).
    const MAX_HEURISTIC_MS = 100;
    const hCost = (ax: number, az: number, bx: number, bz: number) => Math.hypot(bx - ax, bz - az) / MAX_HEURISTIC_MS;
    const gScore = new Map<string, number>([[startNode.id, 0]]);
    const fScore = new Map<string, number>([[startNode.id, hCost(startNode.x, startNode.z, endNode.x, endNode.z)]]);
    const cameFrom = new Map<string, { prev: string; segId: string }>();
    const open = new Set<string>([startNode.id]);

    while (open.size > 0) {
      let currentId = '';
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          currentId = id;
        }
      }
      if (currentId === endNode.id) break;
      open.delete(currentId);

      const current = this.nodes.get(currentId)!;
      for (const segId of current.edges) {
        const seg = this.segments.get(segId)!;
        const neighborId = seg.fromNode === currentId ? seg.toNode : seg.fromNode;
        const neighbor = this.nodes.get(neighborId)!;
        const speedMs = Math.max(12, Math.min(MAX_HEURISTIC_MS, seg.speedLimitKmh / 3.6));
        const cost = seg.length / speedMs;
        const tentative = (gScore.get(currentId) ?? Infinity) + cost;
        if (tentative < (gScore.get(neighborId) ?? Infinity)) {
          cameFrom.set(neighborId, { prev: currentId, segId });
          gScore.set(neighborId, tentative);
          fScore.set(neighborId, tentative + hCost(neighbor.x, neighbor.z, endNode.x, endNode.z));
          open.add(neighborId);
        }
      }
    }

    if (!cameFrom.has(endNode.id) && startNode.id !== endNode.id) return null;

    const segIds: string[] = [];
    const nodePath: string[] = [endNode.id];
    let cur = endNode.id;
    while (cameFrom.has(cur)) {
      const step = cameFrom.get(cur)!;
      segIds.unshift(step.segId);
      nodePath.unshift(step.prev);
      cur = step.prev;
    }

    const waypoints: THREE.Vector3[] = [];
    let distanceM = 0;
    let etaS = 0;
    for (let i = 0; i < segIds.length; i++) {
      const seg = this.segments.get(segIds[i])!;
      const forward = seg.fromNode === nodePath[i];
      const pts = forward ? seg.samples : [...seg.samples].reverse();
      for (let k = 0; k < pts.length; k += 2) {
        waypoints.push(pts[k].clone());
      }
      const lastPt = pts[pts.length - 1];
      if (!waypoints.length || waypoints[waypoints.length - 1].distanceToSquared(lastPt) > 0.5) {
        waypoints.push(lastPt.clone());
      }
      distanceM += seg.length;
      etaS += seg.length / ((seg.speedLimitKmh / 3.6) * 0.85);
    }
    const endSnap = endHit.point.clone();
    if (!waypoints.length || waypoints[waypoints.length - 1].distanceToSquared(endSnap) > 1.0) {
      waypoints.push(endSnap);
    }

    const firstSeg = segIds.length ? this.segments.get(segIds[0]) : startHit.segment;
    return {
      segmentIds: segIds,
      waypoints,
      distanceM,
      etaS,
      nextTurn: firstSeg ? `Follow ${firstSeg.name}` : 'Proceed to destination',
    };
  }

  private closestNode(x: number, z: number): RoadNode | null {
    let best: RoadNode | null = null;
    let bd = Infinity;
    for (const n of this.nodes.values()) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** Helper returning position & heading on the ordered main loop. */
  loopPoint(s: number, laneOffset: number, out = new THREE.Vector3()) {
    const N = this.mainLoop.samples.length;
    const wrapped = ((s % N) + N) % N;
    const k = Math.floor(wrapped);
    const f = wrapped - k;
    const kNext = (k + 1) % N;
    out.lerpVectors(this.mainLoop.samples[k], this.mainLoop.samples[kNext], f);
    const r = this.mainLoop.rights[k];
    out.x += r.x * laneOffset;
    out.z += r.z * laneOffset;
    out.y += 0.02;
    return out;
  }
}
