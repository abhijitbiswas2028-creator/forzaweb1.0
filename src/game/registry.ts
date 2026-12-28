import meta from './carMeta.json';
import manifest from '../assets/asset-manifest.json';

export type ManifestAsset = (typeof manifest.assets)[number];
export const MANIFEST = manifest.assets;

const urls = import.meta.glob('../assets/**/*.{glb,jpg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const assetUrl = (path: string): string | undefined => urls[`../assets/${path}`];

export interface Vehicle {
  id: string;
  name: string;
  category: string;
  top: number; // km/h
  accel: number; // m/s² at launch
  grip: number; // lateral g
  offroad: number; // 0..1
  eye: [number, number, number] | null; // driver eye position, only where the model has a real interior
  paint: RegExp | null;
}

type V = Omit<Vehicle, 'id'>;
const v = (name: string, category: string, top: number, accel: number, grip: number, eye: V['eye'], paint: RegExp | null, offroad = 0.35): V =>
  ({ name, category, top, accel, grip, eye, paint, offroad });

const table: Record<string, V> = {
  c4s: v('Porsche 911 C4S Aerokit', 'Sports', 306, 9.6, 1.35, [0.37, 1.07, -0.18], null, 0.5),
  svj: v('Lamborghini Aventador SVJ', 'Supercar', 350, 11, 1.45, null, /CARROSSERIE/),
  centenario: v('Lamborghini Centenario', 'Hypercar', 350, 11, 1.45, [0.4, 0.93, -0.35], /Carbon_R|Body_Colour/),
  p1gtr: v('McLaren P1 GTR', 'Racing / GT', 350, 11.2, 1.6, null, /main_body/, 0.2),
  senna: v('McLaren Senna', 'Supercar', 340, 11, 1.62, [0.37, 0.98, -0.25], /^body$/, 0.2),
  veyron: v('Bugatti Veyron', 'Hypercar', 407, 11.5, 1.4, [0.37, 0.98, -0.2], null),
  amggt: v('Mercedes-AMG GT', 'Sports', 315, 9.4, 1.3, null, /^Material\.001$/),
  m3: v('BMW M3 (E36, stance build)', 'Sports', 250, 7.4, 1.15, [0.37, 1.1, -0.25], /CarPaint/),
  r8: v('Audi R8', 'Sports', 301, 9, 1.3, null, /^material$/),
  gtr: v('Nissan GT-R (widebody)', 'JDM', 315, 10.4, 1.4, [0.38, 1.05, -0.35], /^auto$/, 0.45),
  c7: v('Chevrolet Corvette C7', 'Sports', 315, 9.6, 1.3, null, /^material$/),
  gt500: v('1967 Ford Mustang', 'Muscle', 245, 7.6, 1.05, [0.37, 1.1, -0.45], /^Paint$/),
  demon: v('Dodge Challenger Demon', 'Muscle', 320, 11, 1.1, null, /pCube157SG$/),
  r34: v('Nissan Skyline R34 GT-R', 'JDM', 265, 8.6, 1.3, null, /^Material\.001$/, 0.45),
  c110: v('Nissan Skyline 2000 GT-R (C110)', 'Classic', 210, 6.4, 1.05, null, /^Paint$/),
  stratos: v('Lancia Stratos HF Rally', 'Rally', 232, 8.6, 1.35, [0.3, 1.04, -0.24], /bodywork/, 0.85),
  jeep: v('Willys Jeep', 'Off-road', 125, 5, 0.9, [0.33, 1.45, -0.75], /^body$/, 1),
  urus: v('Lamborghini Urus', 'Luxury SUV', 305, 9.4, 1.2, null, /^body$/, 0.75),
  concept: v('Khronos Car Concept', 'Concept', 330, 10.6, 1.45, [-0.4, 0.95, -0.2], /^Paint \d/),
};

export const VEHICLES: Vehicle[] = Object.entries(table).map(([id, x]) => ({ id, ...x }));
export const vehicleById = (id: string) => VEHICLES.find((x) => x.id === id) ?? VEHICLES[0];

export type CarMeta = {
  dims: number[];
  wheels: { n: string; c: number[]; r: number }[];
  steer: number[] | null;
  axis: number[] | null;
  tris: number;
  flipped?: boolean;
};

/** Vehicles verified to have both _lod1.glb and _lod2.glb in src/assets/vehicles/lod/. */
export const VEHICLES_WITH_LOD = new Set(['c110', 'c4s', 'c7', 'gt500', 'm3', 'r34', 'svj', 'urus']);

export function hasVehicleLod(id: string): boolean {
  return VEHICLES_WITH_LOD.has(id);
}

export function carMeta(id: string): CarMeta {
  const raw = (meta as unknown as Record<string, CarMeta>)[id] ?? (meta as unknown as Record<string, CarMeta>).c4s;
  const clone: CarMeta = {
    dims: [...raw.dims],
    wheels: raw.wheels.map((w) => ({ n: w.n, c: [...w.c], r: w.r })),
    steer: raw.steer ? [...raw.steer] : null,
    axis: raw.axis ? [...raw.axis] : null,
    tris: raw.tris,
    flipped: raw.flipped,
  };
  // The Senna source file ships without wheels: positions measured from its arches, meshes donated by the P1 GTR.
  if (id === 'senna' && !clone.wheels.length) {
    const w = (n: string, x: number, z: number) => ({ n, c: [x, 0.335, z], r: 0.335 });
    clone.wheels = [w('FL', 0.85, 1.21), w('FR', -0.85, 1.21), w('RL', 0.85, -1.61), w('RR', -0.85, -1.61)];
  }
  return clone;
}

export const DONOR_WHEELS: Record<string, string> = { senna: 'p1gtr' };

export const credit = (id: string) => MANIFEST.find((a) => a.id === id);
export const thumbUrl = (id: string) => assetUrl(`thumbs/${id}.webp`)!;

export interface Custom {
  paint: string | null;
  wheels: string; // 'stock' | 'rim' | donor vehicle id
  rim: string | null;
  finish?: import('./types').PaintFinish;
  caliper?: string | null;
  rideHeight?: number;
}
export const defaultCustom = (): Custom => ({ paint: null, wheels: 'stock', rim: null, finish: 'metallic', caliper: null, rideHeight: 0 });

export const WHEEL_OPTIONS = [
  { id: 'stock', name: 'Stock' },
  { id: 'rim', name: 'SAAB 5-spoke' },
  { id: 'centenario', name: 'Centenario' },
  { id: 'p1gtr', name: 'P1 GTR' },
  { id: 'svj', name: 'SVJ' },
  { id: 'c4s', name: '911 alloys' },
  { id: 'gt500', name: 'Classic chrome' },
  { id: 'stratos', name: 'Rally gold' },
  { id: 'jeep', name: 'Off-road' },
];
