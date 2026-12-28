import type { Difficulty, DriverPersonality } from './types';

export const ROAD_SURFACE_FRICTION = {
  asphalt: 1.0,
  wet_asphalt: 0.72,
  kerb: 0.9,
  gravel: 0.68,
  dirt: 0.62,
  grass: 0.52,
  sand: 0.45,
  snow: 0.42,
  ice: 0.25,
} as const;

export const DIFFICULTY_SCALE: Record<Difficulty, number> = {
  novice: 0.72,
  average: 0.86,
  pro: 0.96,
  unbeatable: 1.04,
};

export interface PersonalityTraits {
  aggression: number; // 0..1 overtaking eagerness
  brakingSafety: number; // higher = earlier/safer braking
  apexBias: number; // 0..1 racing-line tightening
  jitter: number; // subtle human variance
}

export const PERSONALITY_TRAITS: Record<DriverPersonality, PersonalityTraits> = {
  aggressive: { aggression: 0.92, brakingSafety: 0.88, apexBias: 0.85, jitter: 0.05 },
  defensive: { aggression: 0.35, brakingSafety: 0.98, apexBias: 0.7, jitter: 0.03 },
  technical: { aggression: 0.6, brakingSafety: 0.95, apexBias: 1.0, jitter: 0.015 },
  smooth: { aggression: 0.52, brakingSafety: 1.02, apexBias: 0.9, jitter: 0.02 },
  opportunistic: { aggression: 0.8, brakingSafety: 0.92, apexBias: 0.8, jitter: 0.04 },
  beginner: { aggression: 0.25, brakingSafety: 1.15, apexBias: 0.45, jitter: 0.09 },
};
