export type QualityProfile = 'low' | 'medium' | 'high' | 'ultra';
export type RendererBackend = 'webgpu' | 'webgl2';
export type WeatherType = 'clear' | 'cloudy' | 'overcast' | 'rain' | 'heavy_rain' | 'fog' | 'snow' | 'storm';
export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';
export type Difficulty = 'novice' | 'average' | 'pro' | 'unbeatable';
export type DriverPersonality = 'aggressive' | 'defensive' | 'technical' | 'smooth' | 'opportunistic' | 'beginner';
export type PaintFinish = 'gloss' | 'metallic' | 'matte' | 'pearlescent' | 'carbon';
export type Drivetrain = 'FWD' | 'RWD' | 'AWD';
export type EngineLayout = 'I4' | 'I6' | 'H6' | 'V6' | 'V8' | 'V10' | 'V12' | 'W16' | 'EV';
export type InductionType = 'NA' | 'Turbo' | 'TwinTurbo' | 'Supercharged' | 'Electric';
export type SurfaceType = 'asphalt' | 'wet_asphalt' | 'gravel' | 'dirt' | 'grass' | 'snow' | 'ice' | 'sand' | 'kerb';
export type DistrictId = 'festival' | 'metro' | 'touge' | 'rural' | 'coast';
export type EventDiscipline =
  | 'circuit'
  | 'street'
  | 'touge'
  | 'drag'
  | 'drift'
  | 'time_attack'
  | 'rally'
  | 'rush'
  | 'showcase';

export type ScreenMode =
  | 'menu'
  | 'garage'
  | 'drive'
  | 'map'
  | 'events'
  | 'campaign'
  | 'properties'
  | 'eventlab'
  | 'multiplayer'
  | 'settings';

export type GarageTab = 'collection' | 'paint' | 'wheels' | 'upgrades' | 'tuning' | 'compare';

export interface UpgradeLevels {
  engine: number; // 0..3
  turbo: number; // 0..3
  intake: number; // 0..3
  exhaust: number; // 0..3
  transmission: number; // 0..3
  differential: number; // 0..3
  suspension: number; // 0..3
  brakes: number; // 0..3
  tyres: number; // 0..3
  weight: number; // 0..3
  aero: number; // 0..3
}

export interface TuningConfig {
  tyrePressureFront: number; // psi 22..44
  tyrePressureRear: number; // psi 22..44
  finalDrive: number; // 2.5..5.0
  camberFront: number; // deg -4.0..0
  camberRear: number; // deg -4.0..0
  toeFront: number; // deg -1..1
  springStiffness: number; // 0.6..1.6 multiplier
  damping: number; // 0.6..1.6 multiplier
  rideHeight: number; // -0.06..0.08 m
  antiRollFront: number; // 0.5..1.5
  antiRollRear: number; // 0.5..1.5
  brakeBalance: number; // 0.35..0.75 (front share)
  diffLock: number; // 0..1
  downforce: number; // 0..1
}

export interface CustomConfig {
  paint: string | null;
  secondaryPaint: string | null;
  finish: PaintFinish;
  wheels: string; // 'stock' | 'rim' | donor vehicle id
  rim: string | null;
  caliper: string | null;
  liveryNumber: string;
  presetName: string;
  upgrades: UpgradeLevels;
  tuning: TuningConfig;
}

export interface DrivingAssists {
  abs: boolean;
  tcs: boolean;
  esc: boolean;
  steeringAssist: number; // 0..1
  transmission: 'auto' | 'manual';
  difficulty: Difficulty;
  autoDrive: boolean;
  cosmeticDamageOnly: boolean;
}

export interface AudioSettings {
  master: number; // 0..1
  engine: number;
  sfx: number;
  ambience: number;
  music: number;
  muted: boolean;
  playlist: 'off' | 'pulse' | 'midnight' | 'mountain';
}

export interface AccessibilitySettings {
  textSize: 'normal' | 'large' | 'xlarge';
  highContrast: boolean;
  colorSafe: boolean;
  uiScale: number; // 0.85..1.25
  subtitles: boolean;
  proximityRadar: boolean;
  steerSensitivity: number; // 0.5..1.8
}

export interface KeyBindings {
  throttle: string;
  brake: string;
  left: string;
  right: string;
  handbrake: string;
  shiftUp: string;
  shiftDown: string;
  camera: string;
  lights: string;
  indLeft: string;
  indRight: string;
  repair: string;
  reset: string;
  map: string;
  pause: string;
}

export interface EnvironmentSettings {
  timeOfDay: number; // 0..24
  timeSpeed: number; // 0 = frozen, 1, 10, 60
  weather: WeatherType;
  season: SeasonType;
  autoWeather: boolean;
}

export interface PropertyLayoutProp {
  id: string;
  assetId: string;
  x: number;
  z: number;
  ry: number;
  scale: number;
}

export interface PropertyLayout {
  lighting: 'showroom' | 'sunset' | 'neon' | 'daylight';
  floor: 'slate' | 'concrete' | 'wood' | 'checkered';
  showcaseCars: string[];
  props: PropertyLayoutProp[];
}

export interface GhostSample {
  t: number;
  x: number;
  y: number;
  z: number;
  ry: number;
}

export interface CustomEventDef {
  id: string;
  name: string;
  discipline: EventDiscipline;
  description: string;
  laps: number;
  weather: WeatherType;
  season: SeasonType;
  timeOfDay: number;
  vehicleClass: string; // 'Any' or category
  aiCount: number;
  difficulty: Difficulty;
  timeLimit: number;
  checkpoints: { x: number; y: number; z: number; r: number }[];
  props: { assetId: string; x: number; y: number; z: number; ry: number; scale: number }[];
  createdAt: number;
  updatedAt: number;
}

export interface EventRecord {
  bestTime: number | null;
  bestScore: number | null;
  bestFinish: number | null;
  wins: number;
  attempts: number;
}

export interface SaveDataV2 {
  version: 2;
  playerName: string;
  credits: number;
  xp: number;
  car: string;
  ownedCars: string[];
  favouriteCars: string[];
  custom: Record<string, CustomConfig>;
  bestLap: number | null;
  bestDrift: number;
  eventRecords: Record<string, EventRecord>;
  ghosts: Record<string, GhostSample[]>;
  discoveredRoads: string[];
  discoveredLandmarks: string[];
  discoveredBarnFinds: string[];
  speedTraps: Record<string, number>;
  driftZones: Record<string, number>;
  dangerSigns: Record<string, number>;
  achievements: string[];
  ownedProperties: string[];
  activeProperty: string;
  propertyLayouts: Record<string, PropertyLayout>;
  customEvents: CustomEventDef[];
  totalDistanceKm: number;
  totalWins: number;
  totalRaces: number;
  traffic: boolean;
  quality: QualityProfile;
  dynamicRes: boolean;
  preferWebGpu: boolean;
  assists: DrivingAssists;
  audio: AudioSettings;
  accessibility: AccessibilitySettings;
  keys: KeyBindings;
  env: EnvironmentSettings;
  mpServerUrl: string;
  showDiagnostics: boolean;
}

export interface RadarBlip {
  dx: number; // relative right m
  dz: number; // relative forward m
  kind: 'rival' | 'traffic' | 'mp';
}

export interface RaceHudState {
  state: 'free' | 'countdown' | 'racing' | 'finished';
  eventId: string | null;
  eventName: string;
  discipline: EventDiscipline | null;
  count: number;
  time: number;
  lap: number;
  totalLaps: number;
  sector: number;
  lastSectorTime: number | null;
  checkpoint: number;
  totalCheckpoints: number;
  position: number;
  totalRacers: number;
  best: number | null;
  dragLight: number; // 0..4 amber/green, -1 foul
  reactionTime: number | null;
  trapSpeed: number | null;
  targetScore: number | null;
}

export interface RaceResultSummary {
  eventId: string;
  eventName: string;
  discipline: EventDiscipline;
  position: number;
  totalRacers: number;
  time: number;
  bestTime: number | null;
  isNewBest: boolean;
  score: number;
  reactionTime: number | null;
  trapSpeed: number | null;
  creditsEarned: number;
  xpEarned: number;
  leveledUp: boolean;
  newTierName: string | null;
  unlockedAchievements: string[];
  standings: { name: string; position: number; time: number | null; isPlayer: boolean; status?: string }[];
}

export interface HudSnapshot {
  speed: number;
  rpm: number;
  redline: number;
  gear: string;
  boost: number; // 0..1
  damage: number;
  camera: string;
  surface: SurfaceType;
  district: DistrictId;
  drift: number;
  driftMult: number;
  driftTotal: number;
  lights: boolean;
  indicator: number;
  absActive: boolean;
  tcsActive: boolean;
  escActive: boolean;
  autoDrive: boolean;
  paused: boolean;
  weather: WeatherType;
  season: SeasonType;
  timeOfDay: number;
  wetness: number;
  credits: number;
  xp: number;
  tierName: string;
  gpsDistance: number | null;
  gpsEta: number | null;
  gpsTurn: string;
  radar: RadarBlip[];
  race: RaceHudState;
  message: string;
  subtitle: string;
  nearPrompt: string | null;
  playerX: number;
  playerZ: number;
  playerHeading: number;
}

export interface DiagnosticsSnapshot {
  fps: number;
  frameMs: number;
  physicsMs: number;
  aiMs: number;
  calls: number;
  triangles: number;
  activeChunks: number;
  totalChunks: number;
  instances: number;
  rapierBodies: number;
  backend: RendererBackend;
  webgpuAvailable: boolean;
  pixelRatio: number;
  failedAssets: number;
  cachedModels: number;
  memoryMb: number | null;
}

export interface EngineStatus {
  screen: ScreenMode;
  carLoading: boolean;
  worldReady: boolean;
  physicsReady: boolean;
  progress: number;
  loadingLabel: string;
  interior: boolean;
  failed: number;
  error: string | null;
  backend: RendererBackend;
  webgpuAvailable: boolean;
  backendReason?: string;
}
