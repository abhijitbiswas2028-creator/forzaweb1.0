import type { SaveDataV2 } from './types';

export interface CampaignTier {
  id: string;
  name: string;
  xpRequired: number;
  creditBonus: number;
  perks: string;
}

export const CAMPAIGN_TIERS: CampaignTier[] = [
  { id: 'visitor', name: 'Festival Visitor', xpRequired: 0, creditBonus: 0, perks: 'Free roam & starter garage unlocked.' },
  { id: 'qualifier', name: 'Qualifier', xpRequired: 900, creditBonus: 15000, perks: 'Street & Drift event access.' },
  { id: 'member', name: 'Festival Member', xpRequired: 2400, creditBonus: 25000, perks: 'Tuning shop & EventLab published.' },
  { id: 'rookie', name: 'Rookie Driver', xpRequired: 4800, creditBonus: 35000, perks: 'Kuroshio Touge duels unlocked.' },
  { id: 'street_runner', name: 'Street Runner', xpRequired: 8500, creditBonus: 50000, perks: 'Shin-Minato penthouse discount.' },
  { id: 'touge_spec', name: 'Touge Specialist', xpRequired: 14000, creditBonus: 75000, perks: 'Elite AI difficulty bonus +25%.' },
  { id: 'pro', name: 'Pro Racer', xpRequired: 21000, creditBonus: 110000, perks: 'Hypercar Showcase invitation.' },
  { id: 'elite', name: 'Horizon Elite', xpRequired: 30000, creditBonus: 160000, perks: 'Master livery badges unlocked.' },
  { id: 'legend', name: 'Horizon X Legend', xpRequired: 42000, creditBonus: 250000, perks: 'Crown status across Akagi Bay!' },
];

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  xp: number;
  credits: number;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_win', name: 'First Checkered Flag', description: 'Win any official race event.', xp: 400, credits: 10000 },
  { id: 'five_wins', name: 'Podium Regular', description: 'Win 5 race events.', xp: 1000, credits: 25000 },
  { id: 'drift_king', name: 'Sideways Artist', description: 'Bank a single drift combo over 2,000 points.', xp: 500, credits: 15000 },
  { id: 'explorer', name: 'Akagi Explorer', description: 'Discover at least 3 landmarks.', xp: 600, credits: 18000 },
  { id: 'barn_hunter', name: 'Barn Find Restorer', description: 'Discover a hidden classic barn find.', xp: 750, credits: 20000 },
  { id: 'tuner', name: 'Garage Engineer', description: 'Install upgrades on a vehicle.', xp: 300, credits: 8000 },
  { id: 'collector', name: 'Curator', description: 'Own 12 or more vehicles.', xp: 800, credits: 30000 },
  { id: 'creator', name: 'Event Architect', description: 'Save a custom event in EventLab.', xp: 400, credits: 12000 },
];

export interface PropertyDef {
  id: string;
  name: string;
  district: string;
  price: number;
  description: string;
  slots: number;
}

export const PROPERTIES: PropertyDef[] = [
  { id: 'festival_loft', name: 'Festival Loft Garage', district: 'Horizon X Festival', price: 0, description: 'Contemporary glass-front showroom next to the paddock straight.', slots: 4 },
  { id: 'neon_penthouse', name: 'Shin-Minato Sky Deck', district: 'Shin-Minato Metro', price: 145000, description: 'Rooftop steel-and-concrete bay overlooking Neon Boulevard.', slots: 6 },
  { id: 'touge_villa', name: 'Kuroshio Ridge Villa', district: 'Kuroshio Touge', price: 220000, description: 'Minimalist cedar mountain sanctuary perched above the hairpins.', slots: 6 },
];

export function getTierForXp(xp: number): { tier: CampaignTier; index: number; next: CampaignTier | null; progress: number } {
  let idx = 0;
  for (let i = 0; i < CAMPAIGN_TIERS.length; i++) {
    if (xp >= CAMPAIGN_TIERS[i].xpRequired) idx = i;
  }
  const tier = CAMPAIGN_TIERS[idx];
  const next = CAMPAIGN_TIERS[idx + 1] ?? null;
  const progress = next
    ? Math.max(0, Math.min(1, (xp - tier.xpRequired) / Math.max(1, next.xpRequired - tier.xpRequired)))
    : 1;
  return { tier, index: idx, next, progress };
}

export function evaluateNewAchievements(save: SaveDataV2): AchievementDef[] {
  const unlocked: AchievementDef[] = [];
  const check = (id: string, cond: boolean) => {
    if (!cond || save.achievements.includes(id)) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) {
      save.achievements.push(id);
      save.xp += def.xp;
      save.credits += def.credits;
      unlocked.push(def);
    }
  };
  check('first_win', save.totalWins >= 1);
  check('five_wins', save.totalWins >= 5);
  check('drift_king', save.bestDrift >= 2000);
  check('explorer', save.discoveredLandmarks.length >= 3);
  check('barn_hunter', save.discoveredBarnFinds.length >= 1);
  check('tuner', Object.values(save.custom).some((c) => Object.values(c.upgrades).some((lvl) => lvl > 0)));
  check('collector', save.ownedCars.length >= 12);
  check('creator', save.customEvents.length >= 1);
  return unlocked;
}
