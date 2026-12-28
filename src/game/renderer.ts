import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { QualityProfile, RendererBackend } from './types';

export interface QualitySpec {
  maxPixelRatio: number;
  shadows: boolean;
  shadowSize: number;
  bloom: boolean;
  bloomStrength: number;
  drawDistScale: number;
  chunkRadius: number;
  maxParticles: number;
  vegetationScale: number;
  anisotropy: number;
}

export const QUALITY_SPECS: Record<QualityProfile, QualitySpec> = {
  low: {
    maxPixelRatio: 0.9,
    shadows: false,
    shadowSize: 512,
    bloom: false,
    bloomStrength: 0,
    drawDistScale: 0.6,
    chunkRadius: 2,
    maxParticles: 60,
    vegetationScale: 0.45,
    anisotropy: 2,
  },
  medium: {
    maxPixelRatio: 1.25,
    shadows: true,
    shadowSize: 1024,
    bloom: false,
    bloomStrength: 0,
    drawDistScale: 0.85,
    chunkRadius: 3,
    maxParticles: 110,
    vegetationScale: 0.72,
    anisotropy: 4,
  },
  high: {
    maxPixelRatio: 1.6,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    bloomStrength: 0.22,
    drawDistScale: 1.0,
    chunkRadius: 3,
    maxParticles: 180,
    vegetationScale: 1.0,
    anisotropy: 8,
  },
  ultra: {
    maxPixelRatio: 2.0,
    shadows: true,
    shadowSize: 4096,
    bloom: true,
    bloomStrength: 0.3,
    drawDistScale: 1.35,
    chunkRadius: 4,
    maxParticles: 260,
    vegetationScale: 1.0,
    anisotropy: 16,
  },
};

export interface WebGpuInitResult {
  available: boolean;
  initialized: boolean;
  backend: RendererBackend;
  reason: string;
}

export async function probeWebGpu(): Promise<{ available: boolean; reason: string }> {
  if (typeof navigator === 'undefined') {
    return { available: false, reason: 'Navigator API unavailable (non-browser runtime).' };
  }
  const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return { available: false, reason: 'WebGPU API (navigator.gpu) not supported by this browser.' };
  }
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return { available: false, reason: 'WebGPU adapter request returned null.' };
    return { available: true, reason: 'WebGPU adapter acquired.' };
  } catch (e) {
    return { available: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Attempts real Three.js WebGPURenderer initialization when WebGPU is available
 * and explicitly opted in; guarantees clean WebGL2 fallback reporting exact reason.
 */
export async function attemptWebGpuInit(
  canvas: HTMLCanvasElement,
  preferWebGpu: boolean
): Promise<{ result: WebGpuInitResult; webgpuRenderer: THREE.WebGLRenderer | null }> {
  const probe = await probeWebGpu();
  if (!probe.available) {
    return {
      result: { available: false, initialized: false, backend: 'webgl2', reason: probe.reason },
      webgpuRenderer: null,
    };
  }
  if (!preferWebGpu) {
    return {
      result: {
        available: true,
        initialized: false,
        backend: 'webgl2',
        reason: 'WebGPU adapter detected; running hardened WebGL2 path for full post-processing compatibility.',
      },
      webgpuRenderer: null,
    };
  }
  try {
    const mod = await import('three/webgpu');
    const candidate = new mod.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    await candidate.init();
    const isGpu = Boolean((candidate as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend);
    if (!isGpu) {
      candidate.dispose();
      return {
        result: {
          available: true,
          initialized: false,
          backend: 'webgl2',
          reason: 'WebGPURenderer initialized non-WebGPU backend; falling back to WebGL2.',
        },
        webgpuRenderer: null,
      };
    }
    candidate.toneMapping = THREE.ACESFilmicToneMapping;
    candidate.toneMappingExposure = 0.95;
    candidate.outputColorSpace = THREE.SRGBColorSpace;
    return {
      result: { available: true, initialized: true, backend: 'webgpu', reason: 'WebGPU backend active.' },
      webgpuRenderer: candidate as unknown as THREE.WebGLRenderer,
    };
  } catch (e) {
    return {
      result: {
        available: true,
        initialized: false,
        backend: 'webgl2',
        reason: `WebGPU init failed (${e instanceof Error ? e.message : String(e)}); fell back to WebGL2.`,
      },
      webgpuRenderer: null,
    };
  }
}

/**
 * Unified rendering pipeline supporting:
 * - Real Three.js WebGPU adapter detection & optional WebGPURenderer initialization.
 * - Rock-solid WebGL2 fallback with ACES Filmic tone mapping + UnrealBloomPass.
 * - Adaptive dynamic resolution scaling targeting smooth 60 FPS.
 * - Full GPU resource disposal.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private webgpuRenderer: THREE.WebGLRenderer | null = null;
  backend: RendererBackend = 'webgl2';
  webgpuAvailable = false;
  backendReason = 'Initializing WebGL2 fallback...';

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private activeQuality: QualityProfile = 'high';
  private dynamicScale = 1.0;
  private avgFrameMs = 16.7;
  private dynamicEnabled = true;

  constructor(canvas: HTMLCanvasElement, initialQuality: QualityProfile) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.activeQuality = initialQuality;

    void this.initializeBackendProbe(canvas, false);
  }

  async initializeBackendProbe(canvas: HTMLCanvasElement, preferWebGpu: boolean): Promise<WebGpuInitResult> {
    const { result, webgpuRenderer } = await attemptWebGpuInit(canvas, preferWebGpu);
    this.webgpuAvailable = result.available;
    this.backendReason = result.reason;
    if (result.initialized && webgpuRenderer) {
      this.webgpuRenderer = webgpuRenderer;
      this.backend = 'webgpu';
    } else {
      this.backend = 'webgl2';
    }
    return result;
  }

  get activeRenderer(): THREE.WebGLRenderer {
    return this.webgpuRenderer ?? this.renderer;
  }

  get spec(): QualitySpec {
    return QUALITY_SPECS[this.activeQuality];
  }

  get currentPixelRatio(): number {
    return this.activeRenderer.getPixelRatio();
  }

  setQuality(profile: QualityProfile, dynamicEnabled: boolean) {
    this.activeQuality = profile;
    this.dynamicEnabled = dynamicEnabled;
    if (!dynamicEnabled) this.dynamicScale = 1.0;
    const spec = QUALITY_SPECS[profile];
    this.renderer.shadowMap.enabled = spec.shadows;
    if (this.bloomPass) {
      this.bloomPass.enabled = spec.bloom;
      this.bloomPass.strength = spec.bloomStrength;
    }
    if (typeof window !== 'undefined') {
      this.resize(window.innerWidth, window.innerHeight);
    }
  }

  ensureComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (this.composer || this.backend === 'webgpu') return;
    const w = Math.max(1, typeof window !== 'undefined' ? window.innerWidth : 1280);
    const h = Math.max(1, typeof window !== 'undefined' ? window.innerHeight : 720);
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), this.spec.bloomStrength, 0.45, 0.92);
    this.bloomPass.enabled = this.spec.bloom;
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  resize(w: number, h: number) {
    const spec = QUALITY_SPECS[this.activeQuality];
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const baseDpr = Math.min(dpr, spec.maxPixelRatio);
    const effective = Math.max(0.65, baseDpr * (this.dynamicEnabled ? this.dynamicScale : 1));
    this.renderer.setPixelRatio(effective);
    this.renderer.setSize(w, h, false);
    if (this.webgpuRenderer) {
      this.webgpuRenderer.setPixelRatio(effective);
      this.webgpuRenderer.setSize(w, h, false);
    }
    if (this.composer) {
      this.composer.setPixelRatio(effective);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, w), Math.max(1, h));
    }
  }

  updateDynamicRes(frameMs: number) {
    if (!this.dynamicEnabled) return;
    this.avgFrameMs = this.avgFrameMs * 0.92 + frameMs * 0.08;
    const prev = this.dynamicScale;
    if (this.avgFrameMs > 24 && this.dynamicScale > 0.72) {
      this.dynamicScale = Math.max(0.72, this.dynamicScale - 0.04);
    } else if (this.avgFrameMs < 15.5 && this.dynamicScale < 1.0) {
      this.dynamicScale = Math.min(1.0, this.dynamicScale + 0.02);
    }
    if (Math.abs(this.dynamicScale - prev) >= 0.03 && typeof window !== 'undefined') {
      this.resize(window.innerWidth, window.innerHeight);
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (this.backend === 'webgpu' && this.webgpuRenderer) {
      this.webgpuRenderer.render(scene, camera);
    } else if (this.spec.bloom && this.composer && this.renderPass) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      this.composer.render();
    } else {
      this.renderer.render(scene, camera);
    }
  }

  dispose() {
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.webgpuRenderer?.dispose();
    this.renderer.dispose();
  }
}
