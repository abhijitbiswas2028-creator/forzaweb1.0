import type {
  CustomConfig,
  Drivetrain,
  EngineLayout,
  InductionType,
  PaintFinish,
  TuningConfig,
  UpgradeLevels,
} from './types';

export interface VehiclePhysicsProfile {
  manufacturer: string;
  year: number;
  massKg: number;
  powerHp: number;
  torqueNm: number;
  redlineRpm: number;
  idleRpm: number;
  engine: EngineLayout;
  induction: InductionType;
  drivetrain: Drivetrain;
  awdFrontBias: number; // 0..0.5
  gearRatios: number[];
  finalDrive: number;
  weightFrontBias: number; // 0.35..0.62
  cogHeight: number; // m above ground
  dragCoeff: number; // Cd
  frontalArea: number; // m^2
  downforceCoeff: number; // Cl at high speed
  springRate: number; // N/m per wheel
  damping: number; // Ns/m per wheel
  suspensionTravel: number; // m
  baseGrip: number; // peak mu on dry asphalt
  price: number;
  barnFind?: boolean;
}

export interface EffectiveSpecs {
  massKg: number;
  powerHp: number;
  torqueNm: number;
  topSpeedKmh: number;
  zeroToHundredS: number;
  gripMu: number;
  offroadRating: number;
  brakingPower: number;
  aeroDrag: number;
  aeroDownforce: number;
  springRate: number;
  damping: number;
  rideHeight: number;
  antiRollFront: number;
  antiRollRear: number;
  brakeBalance: number;
  diffLock: number;
  finalDrive: number;
  gearRatios: number[];
  pi: number; // Performance Index 100..999
  piClass: 'D' | 'C' | 'B' | 'A' | 'S1' | 'S2' | 'X';
  boostBar: number;
}

export interface UpgradeCatalogItem {
  key: keyof UpgradeLevels;
  label: string;
  description: string;
  costs: [number, number, number];
  labels: [string, string, string, string];
}

export const UPGRADE_CATALOG: UpgradeCatalogItem[] = [
  { key: 'engine', label: 'Engine Internals', description: 'Forged pistons, cams & ECU map (+power & torque)', costs: [12000, 28000, 55000], labels: ['Stock', 'Street', 'Sport', 'Race'] },
  { key: 'turbo', label: 'Forced Induction', description: 'Boost pressure & response upgrade', costs: [14000, 32000, 62000], labels: ['Stock', 'Stage 1', 'Stage 2', 'Pro Boost'] },
  { key: 'intake', label: 'Air Intake', description: 'Cold-air manifold & throttle body', costs: [5000, 12000, 22000], labels: ['Stock', 'Street', 'Sport', 'Race'] },
  { key: 'exhaust', label: 'Exhaust System', description: 'Titanium headers & flow efficiency', costs: [6500, 15000, 28000], labels: ['Stock', 'Street', 'Sport', 'Titanium'] },
  { key: 'transmission', label: 'Transmission', description: 'Faster shift speed & closer ratios', costs: [8000, 18000, 34000], labels: ['Stock', 'Street', 'Sport', 'Sequential'] },
  { key: 'differential', label: 'Differential', description: 'Higher torque locking stability', costs: [6000, 14000, 26000], labels: ['Stock', '1-Way', '1.5-Way', '2-Way LSD'] },
  { key: 'suspension', label: 'Suspension', description: 'Coilover spring/damper precision', costs: [9000, 20000, 38000], labels: ['Stock', 'Street', 'Sport', 'Race Coil'] },
  { key: 'brakes', label: 'Braking System', description: 'Carbon-ceramic rotors & calipers', costs: [7500, 16500, 31000], labels: ['Stock', 'Street', 'Sport', 'Carbon'] },
  { key: 'tyres', label: 'Tyre Compound', description: 'Lateral & longitudinal friction grip', costs: [10000, 24000, 46000], labels: ['Stock', 'Sport', 'Semi-Slick', 'R-Slick'] },
  { key: 'weight', label: 'Weight Reduction', description: 'Carbon body panels & stripped trim', costs: [11000, 26000, 50000], labels: ['Stock', 'Stage 1', 'Stage 2', 'Full Carbon'] },
  { key: 'aero', label: 'Aerodynamics', description: 'Splitter, diffuser & wing downforce', costs: [9500, 22000, 42000], labels: ['Stock', 'Street', 'Track', 'GT3 Aero'] },
];

export const PAINT_FINISHES: { id: PaintFinish; label: string; metalness: number; roughness: number; clearcoat: number; iridescence: number }[] = [
  { id: 'gloss', label: 'Gloss', metalness: 0.15, roughness: 0.18, clearcoat: 1.0, iridescence: 0 },
  { id: 'metallic', label: 'Metallic', metalness: 0.68, roughness: 0.22, clearcoat: 0.9, iridescence: 0 },
  { id: 'matte', label: 'Matte', metalness: 0.2, roughness: 0.72, clearcoat: 0.0, iridescence: 0 },
  { id: 'pearlescent', label: 'Pearl', metalness: 0.55, roughness: 0.16, clearcoat: 1.0, iridescence: 0.85 },
  { id: 'carbon', label: 'Carbon', metalness: 0.35, roughness: 0.36, clearcoat: 0.75, iridescence: 0.12 },
];

export const VEHICLE_PROFILES: Record<string, VehiclePhysicsProfile> = {
  c4s: {
    manufacturer: 'Porsche', year: 2017, massKg: 1495, powerHp: 450, torqueNm: 550, redlineRpm: 7500, idleRpm: 850,
    engine: 'H6', induction: 'TwinTurbo', drivetrain: 'AWD', awdFrontBias: 0.35,
    gearRatios: [3.91, 2.29, 1.55, 1.21, 0.96, 0.78], finalDrive: 3.44, weightFrontBias: 0.39, cogHeight: 0.44,
    dragCoeff: 0.29, frontalArea: 2.02, downforceCoeff: 0.32, springRate: 44000, damping: 4600, suspensionTravel: 0.16,
    baseGrip: 1.38, price: 135000,
  },
  svj: {
    manufacturer: 'Lamborghini', year: 2019, massKg: 1525, powerHp: 770, torqueNm: 720, redlineRpm: 8700, idleRpm: 950,
    engine: 'V12', induction: 'NA', drivetrain: 'AWD', awdFrontBias: 0.3,
    gearRatios: [3.9, 2.44, 1.81, 1.46, 1.19, 0.97], finalDrive: 3.19, weightFrontBias: 0.43, cogHeight: 0.39,
    dragCoeff: 0.31, frontalArea: 2.0, downforceCoeff: 0.85, springRate: 56000, damping: 5400, suspensionTravel: 0.13,
    baseGrip: 1.52, price: 515000,
  },
  centenario: {
    manufacturer: 'Lamborghini', year: 2016, massKg: 1520, powerHp: 770, torqueNm: 690, redlineRpm: 8500, idleRpm: 950,
    engine: 'V12', induction: 'NA', drivetrain: 'AWD', awdFrontBias: 0.32,
    gearRatios: [3.88, 2.4, 1.79, 1.44, 1.17, 0.95], finalDrive: 3.18, weightFrontBias: 0.43, cogHeight: 0.38,
    dragCoeff: 0.3, frontalArea: 1.98, downforceCoeff: 0.9, springRate: 58000, damping: 5600, suspensionTravel: 0.13,
    baseGrip: 1.54, price: 1900000,
  },
  p1gtr: {
    manufacturer: 'McLaren', year: 2015, massKg: 1440, powerHp: 986, torqueNm: 980, redlineRpm: 8500, idleRpm: 1000,
    engine: 'V8', induction: 'TwinTurbo', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.98, 2.61, 1.91, 1.48, 1.16, 0.91], finalDrive: 3.31, weightFrontBias: 0.41, cogHeight: 0.36,
    dragCoeff: 0.34, frontalArea: 1.92, downforceCoeff: 1.35, springRate: 68000, damping: 6400, suspensionTravel: 0.11,
    baseGrip: 1.72, price: 2200000,
  },
  senna: {
    manufacturer: 'McLaren', year: 2018, massKg: 1309, powerHp: 800, torqueNm: 800, redlineRpm: 8500, idleRpm: 950,
    engine: 'V8', induction: 'TwinTurbo', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.98, 2.61, 1.91, 1.48, 1.16, 0.91], finalDrive: 3.36, weightFrontBias: 0.42, cogHeight: 0.36,
    dragCoeff: 0.36, frontalArea: 1.9, downforceCoeff: 1.45, springRate: 66000, damping: 6200, suspensionTravel: 0.11,
    baseGrip: 1.74, price: 1200000,
  },
  veyron: {
    manufacturer: 'Bugatti', year: 2010, massKg: 1888, powerHp: 1001, torqueNm: 1250, redlineRpm: 6700, idleRpm: 800,
    engine: 'W16', induction: 'TwinTurbo', drivetrain: 'AWD', awdFrontBias: 0.35,
    gearRatios: [3.18, 2.26, 1.68, 1.29, 1.02, 0.81], finalDrive: 2.95, weightFrontBias: 0.44, cogHeight: 0.42,
    dragCoeff: 0.28, frontalArea: 2.08, downforceCoeff: 0.65, springRate: 54000, damping: 5500, suspensionTravel: 0.14,
    baseGrip: 1.46, price: 1750000,
  },
  amggt: {
    manufacturer: 'Mercedes-AMG', year: 2018, massKg: 1645, powerHp: 522, torqueNm: 670, redlineRpm: 7200, idleRpm: 800,
    engine: 'V8', induction: 'TwinTurbo', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.4, 2.19, 1.63, 1.29, 1.03, 0.84], finalDrive: 3.88, weightFrontBias: 0.47, cogHeight: 0.43,
    dragCoeff: 0.32, frontalArea: 2.06, downforceCoeff: 0.35, springRate: 46000, damping: 4700, suspensionTravel: 0.15,
    baseGrip: 1.36, price: 145000,
  },
  m3: {
    manufacturer: 'BMW', year: 1995, massKg: 1420, powerHp: 321, torqueNm: 350, redlineRpm: 7600, idleRpm: 850,
    engine: 'I6', induction: 'NA', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [4.2, 2.49, 1.66, 1.24, 1.0, 0.83], finalDrive: 3.23, weightFrontBias: 0.51, cogHeight: 0.47,
    dragCoeff: 0.32, frontalArea: 2.04, downforceCoeff: 0.15, springRate: 38000, damping: 4000, suspensionTravel: 0.17,
    baseGrip: 1.24, price: 42000,
  },
  r8: {
    manufacturer: 'Audi', year: 2017, massKg: 1595, powerHp: 540, torqueNm: 540, redlineRpm: 8700, idleRpm: 900,
    engine: 'V10', induction: 'NA', drivetrain: 'AWD', awdFrontBias: 0.35,
    gearRatios: [3.13, 2.08, 1.51, 1.19, 0.97, 0.82], finalDrive: 3.85, weightFrontBias: 0.42, cogHeight: 0.41,
    dragCoeff: 0.32, frontalArea: 2.01, downforceCoeff: 0.42, springRate: 48000, damping: 4900, suspensionTravel: 0.14,
    baseGrip: 1.4, price: 168000,
  },
  gtr: {
    manufacturer: 'Nissan', year: 2018, massKg: 1750, powerHp: 600, torqueNm: 652, redlineRpm: 7100, idleRpm: 850,
    engine: 'V6', induction: 'TwinTurbo', drivetrain: 'AWD', awdFrontBias: 0.4,
    gearRatios: [4.05, 2.3, 1.6, 1.24, 1.0, 0.79], finalDrive: 3.7, weightFrontBias: 0.54, cogHeight: 0.45,
    dragCoeff: 0.27, frontalArea: 2.15, downforceCoeff: 0.48, springRate: 50000, damping: 5100, suspensionTravel: 0.15,
    baseGrip: 1.46, price: 118000,
  },
  c7: {
    manufacturer: 'Chevrolet', year: 2016, massKg: 1530, powerHp: 460, torqueNm: 630, redlineRpm: 6600, idleRpm: 750,
    engine: 'V8', induction: 'NA', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [2.97, 2.07, 1.43, 1.0, 0.84, 0.71], finalDrive: 3.42, weightFrontBias: 0.5, cogHeight: 0.43,
    dragCoeff: 0.3, frontalArea: 2.04, downforceCoeff: 0.3, springRate: 44000, damping: 4500, suspensionTravel: 0.15,
    baseGrip: 1.35, price: 72000,
  },
  gt500: {
    manufacturer: 'Ford', year: 1967, massKg: 1480, powerHp: 355, torqueNm: 570, redlineRpm: 6200, idleRpm: 750,
    engine: 'V8', induction: 'NA', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [2.78, 1.93, 1.36, 1.0, 0.82, 0.68], finalDrive: 3.5, weightFrontBias: 0.55, cogHeight: 0.52,
    dragCoeff: 0.44, frontalArea: 2.12, downforceCoeff: 0.08, springRate: 30000, damping: 3200, suspensionTravel: 0.21,
    baseGrip: 1.12, price: 95000, barnFind: true,
  },
  demon: {
    manufacturer: 'Dodge', year: 2018, massKg: 1940, powerHp: 840, torqueNm: 1044, redlineRpm: 6500, idleRpm: 800,
    engine: 'V8', induction: 'Supercharged', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.14, 2.1, 1.52, 1.18, 0.94, 0.76], finalDrive: 3.09, weightFrontBias: 0.56, cogHeight: 0.5,
    dragCoeff: 0.36, frontalArea: 2.28, downforceCoeff: 0.14, springRate: 36000, damping: 3800, suspensionTravel: 0.19,
    baseGrip: 1.24, price: 112000,
  },
  r34: {
    manufacturer: 'Nissan', year: 1999, massKg: 1560, powerHp: 330, torqueNm: 400, redlineRpm: 8000, idleRpm: 900,
    engine: 'I6', induction: 'TwinTurbo', drivetrain: 'AWD', awdFrontBias: 0.4,
    gearRatios: [3.82, 2.36, 1.68, 1.31, 1.0, 0.79], finalDrive: 3.55, weightFrontBias: 0.55, cogHeight: 0.47,
    dragCoeff: 0.34, frontalArea: 2.08, downforceCoeff: 0.28, springRate: 40000, damping: 4200, suspensionTravel: 0.17,
    baseGrip: 1.34, price: 88000,
  },
  c110: {
    manufacturer: 'Nissan', year: 1973, massKg: 1145, powerHp: 160, torqueNm: 177, redlineRpm: 7200, idleRpm: 900,
    engine: 'I6', induction: 'NA', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.32, 2.07, 1.31, 1.0, 0.86, 0.75], finalDrive: 4.11, weightFrontBias: 0.52, cogHeight: 0.5,
    dragCoeff: 0.43, frontalArea: 1.98, downforceCoeff: 0.05, springRate: 28000, damping: 3000, suspensionTravel: 0.2,
    baseGrip: 1.1, price: 120000, barnFind: true,
  },
  stratos: {
    manufacturer: 'Lancia', year: 1974, massKg: 980, powerHp: 280, torqueNm: 265, redlineRpm: 7800, idleRpm: 1000,
    engine: 'V6', induction: 'NA', drivetrain: 'RWD', awdFrontBias: 0,
    gearRatios: [3.5, 2.25, 1.6, 1.25, 0.99, 0.82], finalDrive: 4.05, weightFrontBias: 0.41, cogHeight: 0.46,
    dragCoeff: 0.39, frontalArea: 1.92, downforceCoeff: 0.24, springRate: 30000, damping: 3500, suspensionTravel: 0.26,
    baseGrip: 1.32, price: 240000,
  },
  jeep: {
    manufacturer: 'Willys', year: 1945, massKg: 1050, powerHp: 90, torqueNm: 185, redlineRpm: 4600, idleRpm: 750,
    engine: 'I4', induction: 'NA', drivetrain: 'AWD', awdFrontBias: 0.5,
    gearRatios: [2.8, 1.9, 1.35, 1.0, 0.82, 0.68], finalDrive: 5.38, weightFrontBias: 0.52, cogHeight: 0.62,
    dragCoeff: 0.64, frontalArea: 2.32, downforceCoeff: 0, springRate: 24000, damping: 2800, suspensionTravel: 0.32,
    baseGrip: 0.95, price: 28000,
  },
  urus: {
    manufacturer: 'Lamborghini', year: 2020, massKg: 2197, powerHp: 650, torqueNm: 850, redlineRpm: 6800, idleRpm: 800,
    engine: 'V8', induction: 'TwinTurbo', drivetrain: 'AWD', awdFrontBias: 0.4,
    gearRatios: [4.1, 2.6, 1.85, 1.38, 1.08, 0.85], finalDrive: 3.35, weightFrontBias: 0.53, cogHeight: 0.61,
    dragCoeff: 0.34, frontalArea: 2.75, downforceCoeff: 0.25, springRate: 52000, damping: 5500, suspensionTravel: 0.25,
    baseGrip: 1.28, price: 235000,
  },
  concept: {
    manufacturer: 'Khronos', year: 2025, massKg: 1410, powerHp: 820, torqueNm: 920, redlineRpm: 9200, idleRpm: 0,
    engine: 'EV', induction: 'Electric', drivetrain: 'AWD', awdFrontBias: 0.42,
    gearRatios: [3.2, 2.1, 1.5, 1.15, 0.92, 0.78], finalDrive: 3.6, weightFrontBias: 0.46, cogHeight: 0.37,
    dragCoeff: 0.23, frontalArea: 1.94, downforceCoeff: 0.72, springRate: 56000, damping: 5600, suspensionTravel: 0.14,
    baseGrip: 1.5, price: 680000,
  },
};

export function piToClass(pi: number): EffectiveSpecs['piClass'] {
  if (pi >= 999) return 'X';
  if (pi >= 901) return 'S2';
  if (pi >= 801) return 'S1';
  if (pi >= 701) return 'A';
  if (pi >= 601) return 'B';
  if (pi >= 501) return 'C';
  return 'D';
}

export function computeEffectiveSpecs(
  id: string,
  baseTopKmh: number,
  baseOffroad: number,
  custom?: Pick<CustomConfig, 'upgrades' | 'tuning'>
): EffectiveSpecs {
  const prof = VEHICLE_PROFILES[id] ?? VEHICLE_PROFILES.c4s;
  const rawU: UpgradeLevels = custom?.upgrades ?? {
    engine: 0, turbo: 0, intake: 0, exhaust: 0, transmission: 0,
    differential: 0, suspension: 0, brakes: 0, tyres: 0, weight: 0, aero: 0,
  };
  const cl = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
  const isEv = prof.engine === 'EV';
  const u: UpgradeLevels = {
    engine: Math.round(cl(rawU.engine, 0, 3)),
    turbo: isEv ? 0 : Math.round(cl(rawU.turbo, 0, 3)),
    intake: isEv ? 0 : Math.round(cl(rawU.intake, 0, 3)),
    exhaust: isEv ? 0 : Math.round(cl(rawU.exhaust, 0, 3)),
    transmission: Math.round(cl(rawU.transmission, 0, 3)),
    differential: Math.round(cl(rawU.differential, 0, 3)),
    suspension: Math.round(cl(rawU.suspension, 0, 3)),
    brakes: Math.round(cl(rawU.brakes, 0, 3)),
    tyres: Math.round(cl(rawU.tyres, 0, 3)),
    weight: Math.round(cl(rawU.weight, 0, 3)),
    aero: Math.round(cl(rawU.aero, 0, 3)),
  };
  const rawT: TuningConfig = custom?.tuning ?? {
    tyrePressureFront: 32, tyrePressureRear: 32, finalDrive: prof.finalDrive,
    camberFront: -1.0, camberRear: -0.8, toeFront: 0,
    springStiffness: 1, damping: 1, rideHeight: 0,
    antiRollFront: 1, antiRollRear: 1, brakeBalance: 0.6, diffLock: 0.35, downforce: 0.4,
  };
  const t: TuningConfig = {
    tyrePressureFront: cl(rawT.tyrePressureFront, 22, 44),
    tyrePressureRear: cl(rawT.tyrePressureRear, 22, 44),
    finalDrive: cl(rawT.finalDrive || prof.finalDrive, 2.5, 5.5),
    camberFront: cl(rawT.camberFront, -4.0, 0),
    camberRear: cl(rawT.camberRear, -4.0, 0),
    toeFront: cl(rawT.toeFront, -1, 1),
    springStiffness: cl(rawT.springStiffness, 0.6, 1.6),
    damping: cl(rawT.damping, 0.6, 1.6),
    rideHeight: cl(rawT.rideHeight, -0.06, 0.08),
    antiRollFront: cl(rawT.antiRollFront, 0.5, 1.5),
    antiRollRear: cl(rawT.antiRollRear, 0.5, 1.5),
    brakeBalance: cl(rawT.brakeBalance, 0.35, 0.75),
    diffLock: cl(rawT.diffLock, 0, 1),
    downforce: cl(rawT.downforce, 0, 1),
  };

  const safeBaseTop = Number.isFinite(baseTopKmh) && baseTopKmh > 60 ? baseTopKmh : 240;
  const safeBaseOff = cl(baseOffroad, 0, 1);

  const powerMult = 1 + u.engine * 0.08 + u.turbo * 0.11 + u.intake * 0.035 + u.exhaust * 0.04;
  const massKg = Math.max(400, Math.round(prof.massKg * (1 - u.weight * 0.055)));
  const powerHp = Math.round(prof.powerHp * powerMult);
  const torqueNm = Math.round(prof.torqueNm * (1 + u.engine * 0.07 + u.turbo * 0.12 + u.exhaust * 0.035));
  const boostBar = prof.induction === 'NA' || isEv
    ? (u.turbo > 0 ? 0.4 + u.turbo * 0.35 : 0)
    : 0.7 + u.turbo * 0.35;

  // Tyre grip includes upgrade + mild camber & optimal pressure (~32 psi) tuning.
  const pressPenalty = (Math.abs(t.tyrePressureFront - 32) + Math.abs(t.tyrePressureRear - 32)) * 0.004;
  const camberBonus = Math.min(0.06, Math.max(0, -(t.camberFront + t.camberRear) * 0.01));
  const gripMu = Math.max(0.7, prof.baseGrip * (1 + u.tyres * 0.075) + camberBonus - pressPenalty);

  // Aero drag scales with both downforce slider and upgrade tier so extra downforce carries real drag cost.
  const aeroDrag = prof.dragCoeff * (1 + (u.aero * 0.04 + Math.max(0, t.downforce - 0.4) * 0.06));
  const aeroDownforce = (prof.downforceCoeff + u.aero * 0.25) * (0.55 + t.downforce * 0.9);
  const brakingPower = 1.0 + u.brakes * 0.12;
  const offroadRating = Math.min(1, safeBaseOff + (u.suspension >= 2 ? 0.08 : 0) + (t.rideHeight > 0.02 ? 0.1 : 0));

  // Derive realistic top speed from aerodynamic power balance vs gearing.
  const powerWatts = powerHp * 745.7;
  const aeroTopMs = Math.cbrt((powerWatts * 0.88) / Math.max(0.05, 0.5 * 1.225 * aeroDrag * prof.frontalArea));
  const gearFactor = Math.min(1.22, prof.finalDrive / Math.max(2.5, t.finalDrive));
  const rawTopKmh = Math.min(aeroTopMs * 3.6, safeBaseTop * Math.pow(powerMult, 0.36) * (0.94 + gearFactor * 0.08));
  const topSpeedKmh = Math.round(Math.max(105, Math.min(485, rawTopKmh)));

  // Approximate 0-100 km/h from power/weight, grip & drivetrain.
  const launchGrip = prof.drivetrain === 'AWD' ? 1.22 : prof.drivetrain === 'RWD' ? 1.0 : 0.86;
  const pwRatio = powerHp / Math.max(0.4, massKg / 1000);
  const shiftBonus = 1 - u.transmission * 0.04;
  const zeroToHundredS = Number(Math.max(1.7, Math.min(14, (1320 / Math.max(1, pwRatio * launchGrip * Math.sqrt(gripMu))) * shiftBonus)).toFixed(1));

  // Compute Forza-inspired PI (100..999).
  const speedScore = topSpeedKmh * 1.02;
  const accelScore = (10 / zeroToHundredS) * 105;
  const handleScore = gripMu * 215 + aeroDownforce * 50 + brakingPower * 45;
  const pi = Math.round(Math.max(100, Math.min(999, 130 + speedScore * 0.58 + accelScore * 0.72 + handleScore * 0.62)));

  return {
    massKg,
    powerHp,
    torqueNm,
    topSpeedKmh,
    zeroToHundredS,
    gripMu,
    offroadRating,
    brakingPower,
    aeroDrag,
    aeroDownforce,
    springRate: prof.springRate * (1 + u.suspension * 0.08) * t.springStiffness,
    damping: prof.damping * (1 + u.suspension * 0.08) * t.damping,
    rideHeight: t.rideHeight,
    antiRollFront: t.antiRollFront,
    antiRollRear: t.antiRollRear,
    brakeBalance: t.brakeBalance,
    diffLock: Math.min(1, t.diffLock + u.differential * 0.08),
    finalDrive: t.finalDrive,
    gearRatios: u.transmission >= 2
      ? prof.gearRatios.map((r, i) => (i === 0 ? r * 1.02 : r * (1 + u.transmission * 0.012)))
      : [...prof.gearRatios],
    pi,
    piClass: piToClass(pi),
    boostBar,
  };
}
