import type { CustomEventDef, Difficulty, EventDiscipline, SeasonType, WeatherType } from './types';

const VALID_DISCIPLINES: EventDiscipline[] = [
  'circuit', 'street', 'touge', 'drag', 'drift', 'time_attack', 'rally', 'rush', 'showcase',
];
const VALID_WEATHERS: WeatherType[] = ['clear', 'cloudy', 'overcast', 'rain', 'heavy_rain', 'fog', 'snow', 'storm'];
const VALID_SEASONS: SeasonType[] = ['spring', 'summer', 'autumn', 'winter'];
const VALID_DIFFICULTIES: Difficulty[] = ['novice', 'average', 'pro', 'unbeatable'];
const ALLOWED_PROPS = new Set(['cone', 'tyres', 'jersey', 'guard', 'flag', 'barrel', 'billboard', 'closed', 'hydrant']);
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;
const stripCtrl = (s: string) => s.replace(CTRL_RE, '').trim();
const strictNum = (v: unknown): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') return Number(v);
  return NaN;
};

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  event?: CustomEventDef;
}

/**
 * Strictly validates user-created EventLab JSON.
 * Never evaluates arbitrary code or allows unsafe strings/coordinates.
 */
export function validateCustomEvent(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Event payload must be a JSON object.'] };
  }
  const r = raw as Record<string, unknown>;

  const name = typeof r.name === 'string' ? stripCtrl(r.name).slice(0, 60) : '';
  if (name.length < 2) errors.push('Event name must be at least 2 characters.');

  const discipline = VALID_DISCIPLINES.includes(r.discipline as EventDiscipline)
    ? (r.discipline as EventDiscipline)
    : null;
  if (!discipline) errors.push(`Invalid discipline. Allowed: ${VALID_DISCIPLINES.join(', ')}`);

  const checkpoints: CustomEventDef['checkpoints'] = [];
  if (!Array.isArray(r.checkpoints) || r.checkpoints.length < 2 || r.checkpoints.length > 40) {
    errors.push('Event must contain between 2 and 40 checkpoints.');
  } else {
    for (let i = 0; i < r.checkpoints.length; i++) {
      const cp = r.checkpoints[i] as Record<string, unknown> | null;
      if (!cp || typeof cp !== 'object') {
        errors.push(`Checkpoint ${i + 1} must be an object.`);
        continue;
      }
      const x = strictNum(cp.x), y = cp.y === undefined ? 0 : strictNum(cp.y), z = strictNum(cp.z), rad = cp.r === undefined ? 22 : strictNum(cp.r);
      if (![x, y, z, rad].every(Number.isFinite)) {
        errors.push(`Checkpoint ${i + 1} has non-finite coordinates.`);
        continue;
      }
      if (Math.abs(x) > 1150 || Math.abs(z) > 1150 || y < -10 || y > 200) {
        errors.push(`Checkpoint ${i + 1} is outside playable world bounds.`);
        continue;
      }
      checkpoints.push({ x, y, z, r: Math.max(8, Math.min(60, rad)) });
    }
  }

  const props: CustomEventDef['props'] = [];
  if (Array.isArray(r.props)) {
    if (r.props.length > 100) errors.push('Maximum 100 props allowed per custom event.');
    for (let i = 0; i < Math.min(100, r.props.length); i++) {
      const p = r.props[i] as Record<string, unknown> | null;
      if (!p || typeof p !== 'object') continue;
      const assetId = String(p.assetId ?? '');
      if (!ALLOWED_PROPS.has(assetId)) {
        errors.push(`Disallowed prop asset: ${assetId}`);
        continue;
      }
      const x = strictNum(p.x), y = p.y === undefined ? 0 : strictNum(p.y), z = strictNum(p.z), ry = p.ry === undefined ? 0 : strictNum(p.ry), scale = p.scale === undefined ? 1 : strictNum(p.scale);
      if (![x, y, z, ry, scale].every(Number.isFinite)) continue;
      props.push({
        assetId,
        x: Math.max(-1150, Math.min(1150, x)),
        y: Math.max(-10, Math.min(200, y)),
        z: Math.max(-1150, Math.min(1150, z)),
        ry: ((ry % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
        scale: Math.max(0.4, Math.min(2.5, scale)),
      });
    }
  }

  if (errors.length > 0 || !discipline) return { ok: false, errors };

  const now = Date.now();
  const rawId = typeof r.id === 'string' && /^[a-zA-Z0-9_-]{3,48}$/.test(r.id) ? r.id : '';
  const safeId = rawId && !UNSAFE_KEYS.has(rawId) && !rawId.startsWith('evt_')
    ? rawId
    : `ev_${now}_${Math.floor(Math.random() * 999)}`;
  const rawLaps = r.laps === undefined ? 1 : strictNum(r.laps);
  const rawAi = r.aiCount === undefined ? 2 : strictNum(r.aiCount);
  const rawTod = r.timeOfDay === undefined ? 12 : strictNum(r.timeOfDay);
  const rawLimit = r.timeLimit === undefined ? 240 : strictNum(r.timeLimit);
  const rawCreated = r.createdAt === undefined ? now : strictNum(r.createdAt);

  const laps = Math.max(1, Math.min(10, Math.round(Number.isFinite(rawLaps) ? rawLaps : 1)));
  const aiCount = Math.max(0, Math.min(4, Math.round(Number.isFinite(rawAi) ? rawAi : 2)));
  // Explicitly accept midnight (0)!
  const timeOfDay = Math.max(0, Math.min(24, Number.isFinite(rawTod) ? rawTod : 12));
  const timeLimit = Math.max(30, Math.min(1200, Number.isFinite(rawLimit) ? rawLimit : 240));

  return {
    ok: true,
    errors: [],
    event: {
      id: safeId,
      name,
      discipline,
      description: typeof r.description === 'string' ? stripCtrl(r.description).slice(0, 200) : '',
      laps,
      weather: VALID_WEATHERS.includes(r.weather as WeatherType) ? (r.weather as WeatherType) : 'clear',
      season: VALID_SEASONS.includes(r.season as SeasonType) ? (r.season as SeasonType) : 'autumn',
      timeOfDay,
      vehicleClass: typeof r.vehicleClass === 'string' ? stripCtrl(r.vehicleClass).slice(0, 24) : 'Any',
      aiCount,
      difficulty: VALID_DIFFICULTIES.includes(r.difficulty as Difficulty) ? (r.difficulty as Difficulty) : 'average',
      timeLimit,
      checkpoints,
      props,
      createdAt: Number.isFinite(rawCreated) && rawCreated > 0 ? rawCreated : now,
      updatedAt: now,
    },
  };
}

export function createBlankCustomEvent(name = 'New Akagi Route'): CustomEventDef {
  const now = Date.now();
  return {
    id: `ev_${now}`,
    name,
    discipline: 'street',
    description: 'Player-created route across Akagi Bay.',
    laps: 1,
    weather: 'clear',
    season: 'autumn',
    timeOfDay: 16.5,
    vehicleClass: 'Any',
    aiCount: 3,
    difficulty: 'average',
    timeLimit: 240,
    checkpoints: [
      { x: -240, y: 0, z: -510, r: 22 },
      { x: 160, y: 0, z: -510, r: 22 },
      { x: 480, y: 0, z: -430, r: 22 },
    ],
    props: [],
    createdAt: now,
    updatedAt: now,
  };
}
