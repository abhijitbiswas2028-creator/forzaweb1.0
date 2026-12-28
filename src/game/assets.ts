import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { assetUrl } from './registry';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

interface CacheEntry {
  promise: Promise<THREE.Group | null>;
  group: THREE.Group | null;
  refs: number;
  lastUsed: number;
  isCar: boolean;
}

const cache = new Map<string, CacheEntry>();
const failedSet = new Set<string>();
export const failedAssets: string[] = [];
export const assetLoadTimes = new Map<string, number>();

function syncFailed() {
  failedAssets.length = 0;
  failedAssets.push(...failedSet);
}

/**
 * Ref-counted GLB loader.
 * - Never poisons the cache on transient failures (allows retry on subsequent requests).
 * - Tracks ref counts so eviction NEVER disposes geometry/textures still mounted in the scene.
 */
export function loadModel(path: string): Promise<THREE.Group | null> {
  const existing = cache.get(path);
  if (existing) {
    existing.lastUsed = performance.now();
    return existing.promise;
  }
  const url = assetUrl(path);
  const t0 = performance.now();
  const entry: CacheEntry = {
    promise: Promise.resolve(null),
    group: null,
    refs: 0,
    lastUsed: t0,
    isCar: path.startsWith('vehicles/') && !path.includes('/lod/'),
  };
  entry.promise = (url ? loader.loadAsync(url).then((g) => g.scene) : Promise.reject(new Error(`Missing asset URL: ${path}`)))
    .then((scene) => {
      entry.group = scene;
      failedSet.delete(path);
      syncFailed();
      assetLoadTimes.set(path, performance.now() - t0);
      return scene;
    })
    .catch((e) => {
      console.error(`[assets] failed to load ${path}:`, e);
      failedSet.add(path);
      syncFailed();
      cache.delete(path); // allow future retries instead of permanently caching null
      return null;
    });
  cache.set(path, entry);
  return entry.promise;
}

export function retainModel(path: string) {
  const e = cache.get(path);
  if (e) {
    e.refs++;
    e.lastUsed = performance.now();
  }
}

export function releaseModel(path: string) {
  const e = cache.get(path);
  if (e && e.refs > 0) e.refs--;
}

export function cachedModelCount(): number {
  return cache.size;
}

export function disposeObject(root: THREE.Object3D, textures = true) {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTex = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!disposedGeos.has(m.geometry)) {
      disposedGeos.add(m.geometry);
      m.geometry.dispose();
    }
    const list = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of list) {
      if (disposedMats.has(mat)) continue;
      disposedMats.add(mat);
      if (textures) {
        for (const val of Object.values(mat)) {
          const tex = val as THREE.Texture | null | undefined;
          if (tex?.isTexture && !disposedTex.has(tex)) {
            disposedTex.add(tex);
            tex.dispose();
          }
        }
      }
      mat.dispose();
    }
  });
}

/** Evict only unreferenced high-detail car templates beyond `keep` LRU entries. */
export function evictOldCars(current: string, keep = 6) {
  const cars = [...cache.entries()]
    .filter(([k, e]) => e.isCar && k !== current && e.refs === 0 && e.group)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  while (cars.length > keep) {
    const [path, entry] = cars.shift()!;
    cache.delete(path);
    if (entry.group) disposeObject(entry.group, true);
  }
}

export function disposeAllCachedAssets() {
  for (const [, entry] of cache) {
    if (entry.group) disposeObject(entry.group, true);
  }
  cache.clear();
  failedSet.clear();
  syncFailed();
}

export function loadTexture(path: string): Promise<THREE.Texture> {
  const url = assetUrl(path);
  if (!url) {
    failedSet.add(path);
    syncFailed();
    const t = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255]), 1, 1);
    t.needsUpdate = true;
    return Promise.resolve(t);
  }
  return new THREE.TextureLoader().loadAsync(url).catch((e) => {
    console.error(`[assets] texture ${path}:`, e);
    failedSet.add(path);
    syncFailed();
    const t = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  });
}
