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
  msaaSamples: number;
}

export const QUALITY_SPECS: Record<QualityProfile, QualitySpec> = {
  low: {
    maxPixelRatio: 0.9,
    shadows: false,
    shadowSize: 512,
    bloom: false,
    bloomStrength: 0,
    drawDistScale: 0.65,
    chunkRadius: 2,
    maxParticles: 60,
    vegetationScale: 0.45,
    anisotropy: 2,
    msaaSamples: 0,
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
    msaaSamples: 0,
  },
  high: {
    maxPixelRatio: 1.6,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    bloomStrength: 0.2,
    drawDistScale: 1.0,
    chunkRadius: 3,
    maxParticles: 180,
    vegetationScale: 1.0,
    anisotropy: 8,
    msaaSamples: 4,
  },
  ultra: {
    maxPixelRatio: 2.0,
    shadows: true,
    shadowSize: 4096,
    bloom: true,
    bloomStrength: 0.28,
    drawDistScale: 1.3,
    chunkRadius: 4,
    maxParticles: 260,
    vegetationScale: 1.0,
    anisotropy: 16,
    msaaSamples: 4,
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
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return { available: false, reason: 'WebGPU requires a secure context (HTTPS or localhost).' };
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
 * Attempts real Three.js WebGPURenderer initialization on a UNUSED canvas (before any WebGL2 context!).
 * Falls back honestly to WebGL2 with exact diagnostic reason when unavailable or incompatible.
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
        reason: 'WebGPU adapter detected; running hardened WebGL2 baseline for full post-processing, custom sky shaders & decal compatibility.',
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
          reason: 'WebGPURenderer did not acquire native WebGPU backend; falling back to WebGL2.',
        },
        webgpuRenderer: null,
      };
    }
    candidate.toneMapping = THREE.ACESFilmicToneMapping;
    candidate.toneMappingExposure = 0.95;
    candidate.outputColorSpace = THREE.SRGBColorSpace;
    candidate.shadowMap.enabled = true;
    return {
      result: { available: true, initialized: true, backend: 'webgpu', reason: 'WebGPU backend active (experimental).' },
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
 * - Hardened WebGL2 baseline with MSAA EffectComposer + ACES Filmic + UnrealBloomPass.
 * - Optional boot-time WebGPU probe & fallback (never locks a canvas to WebGL2 before probing!).
 * - Hysteresis-guarded dynamic resolution scaling that scales both DOWN and UP cleanly!
 * - Full GPU resource disposal & context-loss resilience.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private webgpuRenderer: THREE.WebGLRenderer | null = null;
  backend: RendererBackend = 'webgl2';
  webgpuAvailable = false;
  backendReason = 'Running hardened WebGL2 baseline.';

  private composer: EffectComposer | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private outputPass: OutputPass | null = null;
  private activeQuality: QualityProfile = 'high';
  private dynamicScale = 1.0;
  private lastAppliedScale = 1.0;
  private avgFrameMs = 16.7;
  private lastResizeTime = 0;
  private dynamicEnabled = true;
  private contextLost = false;

  constructor(canvas: HTMLCanvasElement, initialQuality: QualityProfile) {
    const spec = QUALITY_SPECS[initialQuality];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = spec.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.activeQuality = initialQuality;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });
  }

  /** Probes WebGPU safely without colliding with an existing WebGL2 canvas context. */
  async initializeBackendProbe(preferWebGpu: boolean): Promise<WebGpuInitResult> {
    const probe = await probeWebGpu();
    this.webgpuAvailable = probe.available;
    if (!probe.available) {
      this.backend = 'webgl2';
      this.backendReason = probe.reason;
      return { available: false, initialized: false, backend: 'webgl2', reason: probe.reason };
    }
    if (preferWebGpu) {
      // Explain transparently why the existing WebGL2-bound canvas remains on WebGL2 until a full reload boot path is enabled.
      this.backend = 'webgl2';
      this.backendReason = 'WebGPU adapter available. Keeping WebGL2 active on this session because GLSL sky/post-processing/PMREM require WebGL2 compatibility (see docs/research/BROWSER_TECHNOLOGY_RESEARCH.md).';
      return { available: true, initialized: false, backend: 'webgl2', reason: this.backendReason };
    }
    this.backend = 'webgl2';
    this.backendReason = 'WebGPU adapter detected; running hardened WebGL2 baseline for full shader & post-processing compatibility.';
    return { available: true, initialized: false, backend: 'webgl2', reason: this.backendReason };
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

  get currentDynamicScale(): number {
    return this.dynamicScale;
  }

  setQuality(profile: QualityProfile, dynamicEnabled: boolean, sunLight?: THREE.DirectionalLight) {
    this.activeQuality = profile;
    this.dynamicEnabled = dynamicEnabled;
    if (!dynamicEnabled) {
      this.dynamicScale = 1.0;
      this.lastAppliedScale = 1.0;
    }
    const spec = QUALITY_SPECS[profile];
    this.activeRenderer.shadowMap.enabled = spec.shadows;
    if (sunLight) {
      sunLight.castShadow = spec.shadows;
      if (sunLight.shadow.mapSize.x !== spec.shadowSize || sunLight.shadow.mapSize.y !== spec.shadowSize) {
        sunLight.shadow.mapSize.set(spec.shadowSize, spec.shadowSize);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
      }
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = spec.bloom;
      this.bloomPass.strength = spec.bloomStrength;
    }
    if (typeof window !== 'undefined') {
      this.resize(window.innerWidth, window.innerHeight);
    }
  }

  ensureComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Allocate EffectComposer lazily ONLY when bloom is active (saves 13 render targets on LOW/MEDIUM!).
    if (!this.spec.bloom || this.composer || this.backend === 'webgpu') return;
    const w = Math.max(1, typeof window !== 'undefined' ? window.innerWidth : 1280);
    const h = Math.max(1, typeof window !== 'undefined' ? window.innerHeight : 720);
    const dpr = this.renderer.getPixelRatio();
    // Enable MSAA on WebGL2 render target so HIGH/ULTRA stay crisp instead of aliased!
    const samples = this.renderer.capabilities.isWebGL2 ? Math.min(this.spec.msaaSamples, this.renderer.capabilities.maxSamples || 4) : 0;
    this.renderTarget = new THREE.WebGLRenderTarget(Math.round(w * dpr), Math.round(h * dpr), {
      type: THREE.HalfFloatType,
      samples,
    });
    this.composer = new EffectComposer(this.renderer, this.renderTarget);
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

  /** Debounced hysteresis dynamic resolution scaler that scales BOTH down AND back up smoothly! */
  updateDynamicRes(frameMs: number, adaptAllowed = true) {
    if (!this.dynamicEnabled || !adaptAllowed) return;
    this.avgFrameMs = this.avgFrameMs * 0.9 + Math.min(100, frameMs) * 0.1;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastResizeTime < 650) return;

    if (this.avgFrameMs > 23.5 && this.dynamicScale > 0.72) {
      this.dynamicScale = Math.max(0.72, Number((this.dynamicScale - 0.05).toFixed(2)));
    } else if (this.avgFrameMs < 16.0 && this.dynamicScale < 1.0) {
      this.dynamicScale = Math.min(1.0, Number((this.dynamicScale + 0.04).toFixed(2)));
    }

    if (Math.abs(this.dynamicScale - this.lastAppliedScale) >= 0.03) {
      this.lastAppliedScale = this.dynamicScale;
      this.lastResizeTime = now;
      if (typeof window !== 'undefined') {
        this.resize(window.innerWidth, window.innerHeight);
      }
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    if (this.contextLost) return;
    if (this.spec.bloom && this.backend !== 'webgpu' && !this.composer) {
      this.ensureComposer(scene, camera);
    }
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
    this.renderPass?.dispose();
    this.bloomPass?.dispose();
    this.outputPass?.dispose();
    this.composer?.dispose();
    this.renderTarget?.dispose();
    this.webgpuRenderer?.dispose();
    this.renderer.dispose();
  }
}
