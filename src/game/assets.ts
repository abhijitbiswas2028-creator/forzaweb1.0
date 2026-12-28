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
  gen: number;
}

const cache = new Map<string, CacheEntry>();
const texCache = new Map<string, Promise<THREE.Texture>>();
const failedSet = new Set<string>();
let cacheGeneration = 0;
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
 * - Uses a cache generation counter so in-flight loads completing after teardown are cleanly disposed.
 */
export function loadModel(path: string): Promise<THREE.Group | null> {
  const existing = cache.get(path);
  if (existing) {
    existing.lastUsed = performance.now();
    return existing.promise;
  }
  const url = assetUrl(path);
  const t0 = performance.now();
  const gen = cacheGeneration;
  const entry: CacheEntry = {
    promise: Promise.resolve(null),
    group: null,
    refs: 0,
    lastUsed: t0,
    isCar: path.startsWith('vehicles/') && !path.includes('/lod/'),
    gen,
  };
  entry.promise = (url ? loader.loadAsync(url).then((g) => g.scene) : Promise.reject(new Error(`Missing asset URL: ${path}`)))
    .then((scene) => {
      if (entry.gen !== cacheGeneration || cache.get(path) !== entry) {
        disposeObject(scene, true);
        return null;
      }
      entry.group = scene;
      failedSet.delete(path);
      syncFailed();
      assetLoadTimes.set(path, performance.now() - t0);
      return scene;
    })
    .catch((e) => {
      if (entry.gen === cacheGeneration) {
        console.error(`[assets] failed to load ${path}:`, e);
        failedSet.add(path);
        syncFailed();
        if (cache.get(path) === entry) cache.delete(path);
      }
      return null;
    });
  cache.set(path, entry);
  return entry.promise;
}

/** Atomically loads and retains a model so concurrent eviction cannot race between await and retain. */
export async function loadAndRetainModel(path: string): Promise<THREE.Group | null> {
  const scene = await loadModel(path);
  if (!scene) return null;
  retainModel(path);
  return scene;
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
    if (m.geometry && !disposedGeos.has(m.geometry)) {
      disposedGeos.add(m.geometry);
      m.geometry.dispose();
    }
    const rawMat = m.material;
    if (!rawMat) return;
    const list = Array.isArray(rawMat) ? rawMat : [rawMat];
    for (const mat of list) {
      if (!mat || disposedMats.has(mat)) continue;
      disposedMats.add(mat);
      if (textures) {
        for (const val of Object.values(mat)) {
          const tex = val as THREE.Texture | null | undefined;
          if (tex?.isTexture && !disposedTex.has(tex)) {
            disposedTex.add(tex);
            tex.dispose();
          }
        }
        const shader = mat as THREE.ShaderMaterial;
        if (shader.uniforms) {
          for (const u of Object.values(shader.uniforms)) {
            const tex = u?.value as THREE.Texture | null | undefined;
            if (tex?.isTexture && !disposedTex.has(tex)) {
              disposedTex.add(tex);
              tex.dispose();
            }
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
  cacheGeneration++;
  for (const [, entry] of cache) {
    if (entry.group) disposeObject(entry.group, true);
  }
  cache.clear();
  for (const [, p] of texCache) {
    void p.then((t) => t.dispose());
  }
  texCache.clear();
  assetLoadTimes.clear();
  failedSet.clear();
  syncFailed();
}

export function loadTexture(path: string): Promise<THREE.Texture> {
  const cached = texCache.get(path);
  if (cached) return cached;
  const url = assetUrl(path);
  if (!url) {
    failedSet.add(path);
    syncFailed();
    const t = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255]), 1, 1);
    t.needsUpdate = true;
    return Promise.resolve(t);
  }
  const gen = cacheGeneration;
  const p = new THREE.TextureLoader().loadAsync(url)
    .then((tex) => {
      if (gen !== cacheGeneration) {
        tex.dispose();
        return tex;
      }
      failedSet.delete(path);
      syncFailed();
      return tex;
    })
    .catch((e) => {
      if (gen === cacheGeneration) {
        console.error(`[assets] texture ${path}:`, e);
        failedSet.add(path);
        syncFailed();
        texCache.delete(path);
      }
      const t = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255]), 1, 1);
      t.needsUpdate = true;
      return t;
    });
  texCache.set(path, p);
  return p;
}
