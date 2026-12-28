import * as THREE from 'three';
import type { RoadGraph } from './roadGraph';
import type { DistrictId, EventDiscipline, SeasonType, WeatherType } from './types';

export interface RaceEventDef {
  id: string;
  name: string;
  discipline: EventDiscipline;
  district: DistrictId;
  description: string;
  laps: number;
  aiCount: number;
  weather: WeatherType;
  season: SeasonType;
  timeOfDay: number;
  baseCredits: number;
  baseXp: number;
  targetScore?: number; // for drift / rush events
  segmentIds: string[];
  reverse?: boolean;
  trafficOn: boolean;
  recommendedClass: string;
}

export const EVENT_CATALOG: RaceEventDef[] = [
  {
    id: 'evt_proving_ground',
    name: 'Festival Handling Proving Ground',
    discipline: 'circuit',
    district: 'festival',
    description: 'Dedicated test track combining straightaway, elevation crest, high-speed sweep, kerbs, and gravel hairpin.',
    laps: 2,
    aiCount: 3,
    weather: 'clear',
    season: 'summer',
    timeOfDay: 13.5,
    baseCredits: 12000,
    baseXp: 700,
    // Ordered as a true closed node-continuous loop: fest_w -> fest_e -> drag_end -> fest_w!
    segmentIds: ['festival_straight', 'proving_ground_gravel', 'festival_drag'],
    trafficOn: false,
    recommendedClass: 'A',
  },
  {
    id: 'evt_festival_circuit',
    name: 'Akagi Horizon Grand Circuit',
    discipline: 'circuit',
    district: 'festival',
    description: '2-lap flagship circuit looping Festival Plaza, Shin-Minato, Kuroshio Touge, and Sora Valley.',
    laps: 2,
    aiCount: 4,
    weather: 'clear',
    season: 'autumn',
    timeOfDay: 14.5,
    baseCredits: 22000,
    baseXp: 1200,
    segmentIds: ['festival_straight', 'kaigan_highway', 'shin_minato_ave', 'neon_boulevard', 'touge_ascent', 'touge_switchbacks', 'touge_descent', 'forest_run', 'sora_valley_rd', 'festival_approach'],
    trafficOn: false,
    recommendedClass: 'S1',
  },
  {
    id: 'evt_neon_street',
    name: 'Shin-Minato Neon Midnight',
    discipline: 'street',
    district: 'metro',
    description: 'High-speed midnight street sprint through Neon Boulevard with live civilian traffic.',
    laps: 1,
    aiCount: 4,
    weather: 'rain',
    season: 'autumn',
    timeOfDay: 22.8,
    baseCredits: 18500,
    baseXp: 1050,
    segmentIds: ['kaigan_highway', 'shin_minato_ave', 'neon_boulevard', 'touge_ascent'],
    trafficOn: true,
    recommendedClass: 'A',
  },
  {
    id: 'evt_touge_battle',
    name: 'Kuroshio Summit Touge Duel',
    discipline: 'touge',
    district: 'touge',
    description: 'Technical head-to-head mountain pass climb up the Kuroshio hairpins.',
    laps: 1,
    aiCount: 1,
    weather: 'fog',
    season: 'autumn',
    timeOfDay: 18.2,
    baseCredits: 20000,
    baseXp: 1150,
    segmentIds: ['touge_ascent', 'touge_switchbacks', 'touge_descent'],
    trafficOn: false,
    recommendedClass: 'A',
  },
  {
    id: 'evt_festival_drag',
    name: 'Quarter-Mile Launch Shootout',
    discipline: 'drag',
    district: 'festival',
    description: 'Pure 400m straight-line launch showdown. Nail the green light for maximum reaction time!',
    laps: 1,
    aiCount: 1,
    weather: 'clear',
    season: 'summer',
    timeOfDay: 16.0,
    baseCredits: 14000,
    baseXp: 800,
    segmentIds: ['festival_drag'],
    trafficOn: false,
    recommendedClass: 'S2',
  },
  {
    id: 'evt_touge_drift',
    name: 'Kuroshio Drift Crown',
    discipline: 'drift',
    district: 'touge',
    description: 'Link long sideways angles across the switchbacks before the clock runs out.',
    laps: 1,
    aiCount: 0,
    weather: 'cloudy',
    season: 'spring',
    timeOfDay: 16.8,
    baseCredits: 16500,
    baseXp: 950,
    targetScore: 4500,
    segmentIds: ['touge_switchbacks', 'touge_descent'],
    trafficOn: false,
    recommendedClass: 'A',
  },
  {
    id: 'evt_time_attack',
    name: 'Akagi Express Time Attack',
    discipline: 'time_attack',
    district: 'coast',
    description: 'Beat your personal ghost lap across the bay bridge and coastal sweep.',
    laps: 1,
    aiCount: 0,
    weather: 'clear',
    season: 'spring',
    timeOfDay: 9.5,
    baseCredits: 15000,
    baseXp: 900,
    segmentIds: ['festival_straight', 'kaigan_highway', 'shin_minato_ave', 'akagi_bridge', 'festival_approach'],
    trafficOn: false,
    recommendedClass: 'S1',
  },
  {
    id: 'evt_sora_rally',
    name: 'Sora Valley Dirt Rally',
    discipline: 'rally',
    district: 'rural',
    description: 'Loose gravel special stage through Sora Valley forests and ridge climbs.',
    laps: 1,
    aiCount: 3,
    weather: 'overcast',
    season: 'autumn',
    timeOfDay: 11.2,
    baseCredits: 19000,
    baseXp: 1100,
    // Continuous route: rural_s -> rural_n -> touge_w -> touge_peak!
    segmentIds: ['sora_valley_rd', 'sora_rally', 'touge_descent'],
    trafficOn: false,
    recommendedClass: 'B',
  },
  {
    id: 'evt_horizon_rush',
    name: 'Festival Rush Precision Run',
    discipline: 'rush',
    district: 'festival',
    description: 'High-tempo sprint across the Festival apron, bridge viaduct, and coastal straight.',
    laps: 1,
    aiCount: 0,
    weather: 'clear',
    season: 'summer',
    timeOfDay: 13.0,
    baseCredits: 16000,
    baseXp: 920,
    targetScore: 3000,
    segmentIds: ['festival_approach', 'festival_straight', 'kaigan_highway'],
    trafficOn: false,
    recommendedClass: 'A',
  },
  {
    id: 'evt_showcase_storm',
    name: 'Kaigan Storm Hyper-Showcase',
    discipline: 'showcase',
    district: 'coast',
    description: 'Cinematic dusk storm run across the entire island peninsula against elite hypercars.',
    laps: 1,
    aiCount: 4,
    weather: 'storm',
    season: 'winter',
    timeOfDay: 17.6,
    baseCredits: 32000,
    baseXp: 1850,
    segmentIds: ['festival_straight', 'kaigan_highway', 'shin_minato_ave', 'akagi_bridge', 'festival_approach'],
    trafficOn: false,
    recommendedClass: 'S2',
  },
];

export interface BuiltEventRoute {
  points: THREE.Vector3[];
  checkpoints: { pos: THREE.Vector3; radius: number }[];
  startPos: THREE.Vector3;
  startHeading: number;
  lengthM: number;
  isLoop: boolean;
}

export function buildEventRoute(evt: RaceEventDef, graph: RoadGraph): BuiltEventRoute {
  const segs = evt.segmentIds
    .map((id) => graph.segments.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));
  const orderedSegs = evt.reverse ? [...segs].reverse() : segs;

  const pts: THREE.Vector3[] = [];
  let len = 0;
  let lastEndNode: string | null = null;
  let firstStartNode: string | null = null;

  for (let sIdx = 0; sIdx < orderedSegs.length; sIdx++) {
    const seg = orderedSegs[sIdx];
    const nextSeg = orderedSegs[sIdx + 1];
    let forward = !evt.reverse;
    if (lastEndNode !== null) {
      if (seg.fromNode === lastEndNode) forward = true;
      else if (seg.toNode === lastEndNode) forward = false;
    } else if (nextSeg) {
      // Orient the opening segment so its exit node connects to segment[1]!
      if (seg.toNode === nextSeg.fromNode || seg.toNode === nextSeg.toNode) forward = true;
      else if (seg.fromNode === nextSeg.fromNode || seg.fromNode === nextSeg.toNode) forward = false;
    }
    const startNode: string = forward ? seg.fromNode : seg.toNode;
    const endNode: string = forward ? seg.toNode : seg.fromNode;
    if (firstStartNode === null) firstStartNode = startNode;
    lastEndNode = endNode;

    const list = forward ? seg.samples : [...seg.samples].reverse();
    const startI = pts.length > 0 && pts[pts.length - 1].distanceToSquared(list[0]) < 1.0 ? 1 : 0;
    for (let i = startI; i < list.length; i++) {
      const p = list[i].clone();
      if (pts.length) len += pts[pts.length - 1].distanceTo(p);
      pts.push(p);
    }
  }

  if (pts.length < 2) {
    pts.push(...graph.mainLoop.samples.map((p) => p.clone()));
    len = graph.mainLoop.length;
    firstStartNode = 'fest_w';
    lastEndNode = 'fest_w';
  }

  const isLoop = evt.laps > 1 || (firstStartNode !== null && firstStartNode === lastEndNode) || pts[0].distanceTo(pts[pts.length - 1]) < 15;
  const cpCount = evt.discipline === 'drag' ? 2 : Math.min(8, Math.max(4, Math.floor(pts.length / 26)));
  const checkpoints: { pos: THREE.Vector3; radius: number }[] = [];
  for (let i = 1; i <= cpCount; i++) {
    const idx = Math.min(pts.length - 1, Math.round((i / cpCount) * (pts.length - 1)));
    checkpoints.push({ pos: pts[idx].clone(), radius: evt.discipline === 'drag' ? 22 : 24 });
  }

  const startPos = pts[0].clone();
  const next = pts[Math.min(2, pts.length - 1)];
  const startHeading = Math.atan2(next.x - startPos.x, next.z - startPos.z);

  return { points: pts, checkpoints, startPos, startHeading, lengthM: len, isLoop };
}
