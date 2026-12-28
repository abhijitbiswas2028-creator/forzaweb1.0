import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { assetUrl } from './registry';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

const cache = new Map<string, Promise<THREE.Group | null>>();
export const failedAssets: string[] = [];

/** Cached GLB loader. Resolves to null (never throws) so one bad asset cannot take the game down. */
export function loadModel(path: string): Promise<THREE.Group | null> {
  let p = cache.get(path);
  if (!p) {
    const url = assetUrl(path);
    p = (url ? loader.loadAsync(url).then((g) => g.scene) : Promise.reject(new Error('missing file'))).catch((e) => {
      console.error(`[assets] failed to load ${path}:`, e);
      failedAssets.push(path);
      return null;
    });
    cache.set(path, p);
  }
  return p;
}

export function disposeObject(root: THREE.Object3D, textures = true) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      if (textures) for (const val of Object.values(mat)) if ((val as THREE.Texture)?.isTexture) (val as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}

/** Keep only a handful of high-detail player cars resident. */
const lru: string[] = [];
export async function evictOldCars(current: string, keep = 5) {
  const i = lru.indexOf(current);
  if (i >= 0) lru.splice(i, 1);
  lru.push(current);
  while (lru.length > keep) {
    const path = lru.shift()!;
    const g = await cache.get(path);
    cache.delete(path);
    if (g) disposeObject(g);
  }
}

export function loadTexture(path: string): Promise<THREE.Texture> {
  return new THREE.TextureLoader().loadAsync(assetUrl(path)!).catch((e) => {
    console.error(`[assets] texture ${path}:`, e);
    failedAssets.push(path);
    const t = new THREE.DataTexture(new Uint8Array([110, 110, 110, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  });
}
