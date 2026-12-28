import { validateCustomEvent } from './eventlab';
import type {
  CustomConfig,
  KeyBindings,
  PropertyLayout,
  SaveDataV2,
  TuningConfig,
  UpgradeLevels,
} from './types';

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_GARAGE_PROPS = new Set(['cone', 'tyres', 'jersey', 'guard', 'flag', 'barrel', 'billboard', 'hydrant', 'closed', 'stand', 'lamp', 'sign', 'rowboat']);
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const isSafeKey = (k: string) => k.length > 0 && k.length <= 64 && !UNSAFE_KEYS.has(k);
const safeHex = (v: unknown) => (typeof v === 'string' && HEX_COLOR_RE.test(v) ? v : null);
const safeWsUrl = (v: unknown, fallback: string) => {
  if (typeof v !== 'string') return fallback;
  try {
    const u = new URL(v);
    return (u.protocol === 'ws:' || u.protocol === 'wss:') && u.hostname ? v.slice(0, 180) : fallback;
  } catch {
    return fallback;
  }
};

export const DEFAULT_UPGRADES = (): UpgradeLevels => ({
  engine: 0,
  turbo: 0,
  intake: 0,
  exhaust: 0,
  transmission: 0,
  differential: 0,
  suspension: 0,
  brakes: 0,
  tyres: 0,
  weight: 0,
  aero: 0,
});

export const DEFAULT_TUNING = (): TuningConfig => ({
  tyrePressureFront: 32,
  tyrePressureRear: 32,
  finalDrive: 3.7,
  camberFront: -1.0,
  camberRear: -0.8,
  toeFront: 0.0,
  springStiffness: 1.0,
  damping: 1.0,
  rideHeight: 0,
  antiRollFront: 1.0,
  antiRollRear: 1.0,
  brakeBalance: 0.6,
  diffLock: 0.35,
  downforce: 0.4,
});

export const DEFAULT_CUSTOM = (): CustomConfig => ({
  paint: null,
  secondaryPaint: null,
  finish: 'metallic',
  wheels: 'stock',
  rim: null,
  caliper: null,
  liveryNumber: '',
  presetName: 'Stock',
  upgrades: DEFAULT_UPGRADES(),
  tuning: DEFAULT_TUNING(),
});

export const DEFAULT_KEYS = (): KeyBindings => ({
  throttle: 'KeyW',
  brake: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  handbrake: 'Space',
  shiftUp: 'KeyE',
  shiftDown: 'KeyQ',
  camera: 'KeyC',
  lights: 'KeyL',
  indLeft: 'KeyZ',
  indRight: 'KeyX',
  repair: 'KeyR',
  reset: 'KeyT',
  map: 'KeyM',
  pause: 'Escape',
});

export const DEFAULT_PROPERTY_LAYOUT = (): PropertyLayout => ({
  lighting: 'showroom',
  floor: 'slate',
  showcaseCars: ['svj', 'r34', 'c4s'],
  props: [
    { id: 'p1', assetId: 'tyres', x: -7, z: -6, ry: 0.6, scale: 0.5 },
    { id: 'p2', assetId: 'barrel', x: 6.5, z: -5, ry: 0, scale: 1 },
    { id: 'p3', assetId: 'flag', x: -4.5, z: -8, ry: 0.2, scale: 0.8 },
    { id: 'p4', assetId: 'flag', x: 4.5, z: -8, ry: -0.2, scale: 0.8 },
  ],
});

/** Starter vehicles immediately owned (excludes Barn Find classics gt500 & c110 so discovery rewards real restorations!). */
export const STARTER_CARS = ['svj', 'c4s', 'gtr', 'r34', 'm3', 'stratos', 'jeep'];

export function createDefaultSave(): SaveDataV2 {
  return {
    version: 2,
    playerName: 'Driver',
    credits: 185000,
    xp: 0,
    car: 'svj',
    ownedCars: [...STARTER_CARS],
    favouriteCars: ['svj', 'r34'],
    custom: {},
    bestLap: null,
    bestDrift: 0,
    eventRecords: {},
    ghosts: {},
    discoveredRoads: [],
    discoveredLandmarks: [],
    discoveredBarnFinds: [],
    speedTraps: {},
    driftZones: {},
    dangerSigns: {},
    achievements: [],
    ownedProperties: ['festival_loft'],
    activeProperty: 'festival_loft',
    propertyLayouts: {
      festival_loft: DEFAULT_PROPERTY_LAYOUT(),
    },
    customEvents: [],
    totalDistanceKm: 0,
    totalWins: 0,
    totalRaces: 0,
    traffic: true,
    quality: 'high',
    dynamicRes: true,
    preferWebGpu: false,
    assists: {
      abs: true,
      tcs: true,
      esc: true,
      steeringAssist: 0.35,
      transmission: 'auto',
      difficulty: 'average',
      autoDrive: false,
      cosmeticDamageOnly: false,
    },
    audio: {
      master: 0.6,
      engine: 0.85,
      sfx: 0.8,
      ambience: 0.55,
      music: 0.28,
      muted: false,
      playlist: 'pulse',
    },
    accessibility: {
      textSize: 'normal',
      highContrast: false,
      colorSafe: false,
      uiScale: 1,
      subtitles: true,
      proximityRadar: true,
      steerSensitivity: 1.0,
    },
    keys: DEFAULT_KEYS(),
    env: {
      timeOfDay: 10.5,
      timeSpeed: 10,
      weather: 'clear',
      season: 'autumn',
      autoWeather: false,
    },
    mpServerUrl: 'ws://localhost:8787',
    showDiagnostics: false,
  };
}

const num = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const arrStr = (v: unknown, fallback: string[]) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : fallback;

function sanitizeUpgrades(raw: unknown): UpgradeLevels {
  const b = DEFAULT_UPGRADES();
  if (!raw || typeof raw !== 'object') return b;
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(b) as (keyof UpgradeLevels)[]) b[k] = Math.round(num(r[k], 0, 3, 0));
  return b;
}

function sanitizeTuning(raw: unknown): TuningConfig {
  const b = DEFAULT_TUNING();
  if (!raw || typeof raw !== 'object') return b;
  const r = raw as Record<string, unknown>;
  return {
    tyrePressureFront: num(r.tyrePressureFront, 22, 44, b.tyrePressureFront),
    tyrePressureRear: num(r.tyrePressureRear, 22, 44, b.tyrePressureRear),
    finalDrive: num(r.finalDrive, 2.5, 5.0, b.finalDrive),
    camberFront: num(r.camberFront, -4.0, 0, b.camberFront),
    camberRear: num(r.camberRear, -4.0, 0, b.camberRear),
    toeFront: num(r.toeFront, -1, 1, b.toeFront),
    springStiffness: num(r.springStiffness, 0.6, 1.6, b.springStiffness),
    damping: num(r.damping, 0.6, 1.6, b.damping),
    rideHeight: num(r.rideHeight, -0.06, 0.08, b.rideHeight),
    antiRollFront: num(r.antiRollFront, 0.5, 1.5, b.antiRollFront),
    antiRollRear: num(r.antiRollRear, 0.5, 1.5, b.antiRollRear),
    brakeBalance: num(r.brakeBalance, 0.35, 0.75, b.brakeBalance),
    diffLock: num(r.diffLock, 0, 1, b.diffLock),
    downforce: num(r.downforce, 0, 1, b.downforce),
  };
}

export function sanitizeCustom(raw: unknown): CustomConfig {
  const b = DEFAULT_CUSTOM();
  if (!raw || typeof raw !== 'object') return b;
  const r = raw as Record<string, unknown>;
  const finish = ['gloss', 'metallic', 'matte', 'pearlescent', 'carbon'].includes(String(r.finish))
    ? (r.finish as CustomConfig['finish'])
    : b.finish;
  return {
    paint: safeHex(r.paint),
    secondaryPaint: safeHex(r.secondaryPaint),
    finish,
    wheels: str(r.wheels, b.wheels).slice(0, 24),
    rim: safeHex(r.rim),
    caliper: safeHex(r.caliper),
    liveryNumber: str(r.liveryNumber, '').slice(0, 3),
    presetName: str(r.presetName, 'Custom').slice(0, 40),
    upgrades: sanitizeUpgrades(r.upgrades),
    tuning: sanitizeTuning(r.tuning),
  };
}

/** Validates and migrates legacy v1 localStorage or partial/corrupted v2 JSON into a safe SaveDataV2. */
export function migrateAndValidateSave(raw: unknown): SaveDataV2 {
  const d = createDefaultSave();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;

  d.playerName = str(r.playerName, d.playerName).slice(0, 24) || 'Driver';
  d.credits = Math.round(num(r.credits, 0, 999_999_999, d.credits));
  d.xp = Math.round(num(r.xp, 0, 999_999_999, d.xp));
  d.car = str(r.car, d.car);

  const owned = arrStr(r.ownedCars, d.ownedCars);
  if (owned.length) d.ownedCars = [...new Set([...owned, ...STARTER_CARS.slice(0, 3)])];
  if (!d.ownedCars.includes(d.car)) d.ownedCars.push(d.car);

  d.favouriteCars = arrStr(r.favouriteCars, d.favouriteCars);
  d.bestLap = typeof r.bestLap === 'number' && Number.isFinite(r.bestLap) && r.bestLap > 1 ? r.bestLap : null;
  d.bestDrift = Math.round(num(r.bestDrift, 0, 99_999_999, 0));

  if (r.custom && typeof r.custom === 'object') {
    for (const [id, c] of Object.entries(r.custom as Record<string, unknown>)) {
      if (!isSafeKey(id)) continue;
      d.custom[id] = sanitizeCustom(c);
    }
  }

  if (r.eventRecords && typeof r.eventRecords === 'object') {
    for (const [id, rec] of Object.entries(r.eventRecords as Record<string, unknown>)) {
      if (!isSafeKey(id) || !rec || typeof rec !== 'object') continue;
      const e = rec as Record<string, unknown>;
      d.eventRecords[id] = {
        bestTime: typeof e.bestTime === 'number' && Number.isFinite(e.bestTime) && e.bestTime >= 0 ? e.bestTime : null,
        bestScore: typeof e.bestScore === 'number' && Number.isFinite(e.bestScore) && e.bestScore >= 0 ? e.bestScore : null,
        bestFinish: typeof e.bestFinish === 'number' && Number.isFinite(e.bestFinish) && e.bestFinish >= 1 ? Math.round(e.bestFinish) : null,
        wins: Math.round(num(e.wins, 0, 99999, 0)),
        attempts: Math.round(num(e.attempts, 0, 99999, 0)),
      };
    }
  }

  if (r.ghosts && typeof r.ghosts === 'object') {
    for (const [id, list] of Object.entries(r.ghosts as Record<string, unknown>)) {
      if (!isSafeKey(id) || !Array.isArray(list)) continue;
      d.ghosts[id] = list
        .filter((s): s is Record<string, number> => {
          if (!s || typeof s !== 'object') return false;
          const o = s as Record<string, unknown>;
          return [o.t, o.x, o.y, o.z, o.ry].every((n) => typeof n === 'number' && Number.isFinite(n));
        })
        .slice(0, 2400)
        .map((s) => ({ t: s.t, x: s.x, y: s.y, z: s.z, ry: s.ry }));
    }
  }

  d.discoveredRoads = arrStr(r.discoveredRoads, []).slice(0, 200);
  d.discoveredLandmarks = arrStr(r.discoveredLandmarks, []).slice(0, 100);
  d.discoveredBarnFinds = arrStr(r.discoveredBarnFinds, []).slice(0, 50);
  d.achievements = arrStr(r.achievements, []).slice(0, 100);

  for (const mapKey of ['speedTraps', 'driftZones', 'dangerSigns'] as const) {
    const src = r[mapKey];
    if (src && typeof src === 'object') {
      for (const [k, v] of Object.entries(src as Record<string, unknown>)) {
        if (!isSafeKey(k)) continue;
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) d[mapKey][k] = v;
      }
    }
  }

  const props = arrStr(r.ownedProperties, d.ownedProperties).slice(0, 20);
  d.ownedProperties = props.length ? [...new Set(['festival_loft', ...props])] : d.ownedProperties;
  const wantActive = str(r.activeProperty, d.ownedProperties[0]);
  d.activeProperty = d.ownedProperties.includes(wantActive) ? wantActive : d.ownedProperties[0];
  if (r.propertyLayouts && typeof r.propertyLayouts === 'object') {
    for (const [pid, layout] of Object.entries(r.propertyLayouts as Record<string, unknown>)) {
      if (!isSafeKey(pid) || !layout || typeof layout !== 'object') continue;
      const l = layout as Record<string, unknown>;
      d.propertyLayouts[pid] = {
        lighting: ['showroom', 'sunset', 'neon', 'daylight'].includes(String(l.lighting))
          ? (l.lighting as PropertyLayout['lighting'])
          : 'showroom',
        floor: ['slate', 'concrete', 'wood', 'checkered'].includes(String(l.floor))
          ? (l.floor as PropertyLayout['floor'])
          : 'slate',
        showcaseCars: arrStr(l.showcaseCars, ['svj', 'r34', 'c4s']).slice(0, 6),
        props: Array.isArray(l.props)
          ? l.props
              .filter((p): p is Record<string, unknown> =>
                !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).assetId === 'string' && ALLOWED_GARAGE_PROPS.has(String((p as Record<string, unknown>).assetId))
              )
              .slice(0, 60)
              .map((p, i) => ({
                id: str(p.id, `p${i}`).slice(0, 32),
                assetId: String(p.assetId),
                x: num(p.x, -25, 25, 0),
                z: num(p.z, -25, 25, 0),
                ry: num(p.ry, -Math.PI * 2, Math.PI * 2, 0),
                scale: num(p.scale, 0.3, 2.5, 1),
              }))
          : [],
      };
    }
  }

  if (Array.isArray(r.customEvents)) {
    d.customEvents = r.customEvents
      .slice(0, 50)
      .map((e) => validateCustomEvent(e))
      .filter((res) => res.ok && res.event)
      .map((res) => res.event!);
  }

  d.totalDistanceKm = num(r.totalDistanceKm, 0, 10_000_000, 0);
  d.totalWins = Math.round(num(r.totalWins, 0, 999999, 0));
  d.totalRaces = Math.round(num(r.totalRaces, 0, 999999, 0));
  d.traffic = bool(r.traffic, true);
  // Migrate legacy v1 'high'/'low' as well as new 4-tier profiles.
  d.quality = ['low', 'medium', 'high', 'ultra'].includes(String(r.quality)) ? (r.quality as SaveDataV2['quality']) : 'high';
  d.dynamicRes = bool(r.dynamicRes, true);
  d.preferWebGpu = bool(r.preferWebGpu, false);

  if (r.assists && typeof r.assists === 'object') {
    const a = r.assists as Record<string, unknown>;
    d.assists = {
      abs: bool(a.abs, true),
      tcs: bool(a.tcs, true),
      esc: bool(a.esc, true),
      steeringAssist: num(a.steeringAssist, 0, 1, 0.35),
      transmission: a.transmission === 'manual' ? 'manual' : 'auto',
      difficulty: ['novice', 'average', 'pro', 'unbeatable'].includes(String(a.difficulty))
        ? (a.difficulty as SaveDataV2['assists']['difficulty'])
        : 'average',
      autoDrive: bool(a.autoDrive, false),
      cosmeticDamageOnly: bool(a.cosmeticDamageOnly, false),
    };
  }

  if (r.audio && typeof r.audio === 'object') {
    const a = r.audio as Record<string, unknown>;
    d.audio = {
      master: num(a.master, 0, 1, d.audio.master),
      engine: num(a.engine, 0, 1, d.audio.engine),
      sfx: num(a.sfx, 0, 1, d.audio.sfx),
      ambience: num(a.ambience, 0, 1, d.audio.ambience),
      music: num(a.music, 0, 1, d.audio.music),
      muted: bool(a.muted, bool(r.muted, false)),
      playlist: ['off', 'pulse', 'midnight', 'mountain'].includes(String(a.playlist))
        ? (a.playlist as SaveDataV2['audio']['playlist'])
        : 'pulse',
    };
  } else {
    d.audio.muted = bool(r.muted, false);
  }

  if (r.accessibility && typeof r.accessibility === 'object') {
    const a = r.accessibility as Record<string, unknown>;
    d.accessibility = {
      textSize: ['normal', 'large', 'xlarge'].includes(String(a.textSize)) ? (a.textSize as SaveDataV2['accessibility']['textSize']) : 'normal',
      highContrast: bool(a.highContrast, false),
      colorSafe: bool(a.colorSafe, false),
      uiScale: num(a.uiScale, 0.85, 1.25, 1),
      subtitles: bool(a.subtitles, true),
      proximityRadar: bool(a.proximityRadar, true),
      steerSensitivity: num(a.steerSensitivity, 0.5, 1.8, 1),
    };
  }

  if (r.keys && typeof r.keys === 'object') {
    const k = r.keys as Record<string, unknown>;
    for (const field of Object.keys(d.keys) as (keyof KeyBindings)[]) {
      d.keys[field] = str(k[field], d.keys[field]);
    }
  }

  if (r.env && typeof r.env === 'object') {
    const e = r.env as Record<string, unknown>;
    d.env = {
      timeOfDay: num(e.timeOfDay, 0, 24, d.env.timeOfDay),
      timeSpeed: num(e.timeSpeed, 0, 120, d.env.timeSpeed),
      weather: ['clear', 'cloudy', 'overcast', 'rain', 'heavy_rain', 'fog', 'snow', 'storm'].includes(String(e.weather))
        ? (e.weather as SaveDataV2['env']['weather'])
        : 'clear',
      season: ['spring', 'summer', 'autumn', 'winter'].includes(String(e.season))
        ? (e.season as SaveDataV2['env']['season'])
        : 'autumn',
      autoWeather: bool(e.autoWeather, false),
    };
  }

  d.mpServerUrl = safeWsUrl(r.mpServerUrl, d.mpServerUrl);
  d.showDiagnostics = bool(r.showDiagnostics, false);
  return d;
}

const DB_NAME = 'fhx-db';
const DB_VERSION = 1;
const STORE = 'saves';
const PRIMARY_KEY = 'primary';
const BACKUP_KEY = 'backup';
const LEGACY_LS_KEY = 'fhx-save-v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGet(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbAtomicSwapSave(db: IDBDatabase, clean: SaveDataV2): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const getReq = store.get(PRIMARY_KEY);
      getReq.onsuccess = () => {
        if (getReq.result && typeof getReq.result === 'object') {
          store.put(getReq.result, BACKUP_KEY);
        }
        store.put(clean, PRIMARY_KEY);
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

const isPlainObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export class SaveManager {
  private db: IDBDatabase | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private latest: SaveDataV2 = createDefaultSave();

  async load(): Promise<SaveDataV2> {
    this.db = await openDb();
    let loaded: unknown = null;

    if (this.db) {
      this.db.onversionchange = () => {
        this.db?.close();
        this.db = null;
      };
      const primary = await idbGet(this.db, PRIMARY_KEY);
      if (isPlainObj(primary)) loaded = primary;
      else {
        const backup = await idbGet(this.db, BACKUP_KEY);
        if (isPlainObj(backup)) loaded = backup;
      }
    }

    // Legacy v1 localStorage migration or full fallback when IndexedDB is unavailable.
    if (!loaded && typeof localStorage !== 'undefined') {
      try {
        const legacy = localStorage.getItem(LEGACY_LS_KEY);
        if (legacy) {
          const parsed: unknown = JSON.parse(legacy);
          if (isPlainObj(parsed)) loaded = parsed;
        }
      } catch {
        // Corrupted legacy JSON ignored safely.
      }
    }

    this.latest = migrateAndValidateSave(loaded);
    if (this.db && !loaded) {
      void this.flush(this.latest);
    }
    return this.latest;
  }

  scheduleSave(data: SaveDataV2, delayMs = 350) {
    this.latest = data;
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush(this.latest);
    }, delayMs);
  }

  async flush(data: SaveDataV2): Promise<void> {
    this.latest = data;
    this.dirty = false;
    const clean = migrateAndValidateSave(data);
    let savedToDb = false;
    if (this.db) {
      savedToDb = await idbAtomicSwapSave(this.db, clean);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        // Mirror FULL save if IndexedDB isn't available so zero progress is lost on reload; lightweight mirror otherwise.
        const payload = savedToDb
          ? { car: clean.car, bestLap: clean.bestLap, bestDrift: clean.bestDrift, muted: clean.audio.muted, traffic: clean.traffic, quality: clean.quality }
          : clean;
        localStorage.setItem(LEGACY_LS_KEY, JSON.stringify(payload));
      } catch {
        // Private browsing or quota full.
      }
    }
  }

  exportJson(data: SaveDataV2): string {
    return JSON.stringify(migrateAndValidateSave(data), null, 2);
  }

  importJson(json: string): SaveDataV2 {
    if (typeof json !== 'string') throw new Error('Save JSON must be a string.');
    const byteLen = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).length : json.length;
    if (byteLen > MAX_IMPORT_BYTES) {
      throw new Error('Save JSON exceeds maximum allowed size (2 MB).');
    }
    const parsed: unknown = JSON.parse(json);
    if (!isPlainObj(parsed)) {
      throw new Error('Save JSON must be an object.');
    }
    return migrateAndValidateSave(parsed);
  }

  dispose() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.dirty) {
      void this.flush(this.latest);
    }
    this.db?.close();
    this.db = null;
  }
}
