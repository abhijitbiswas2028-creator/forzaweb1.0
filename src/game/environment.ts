import * as THREE from 'three';
import type { EnvironmentSettings, SeasonType, WeatherType } from './types';

export interface WeatherParams {
  fogDensity: number;
  sunScale: number;
  cloudTint: number;
  targetWetness: number;
  gripMult: number;
  rainRate: number;
  snowRate: number;
  stormy: boolean;
}

const WEATHER_SPECS: Record<WeatherType, WeatherParams> = {
  clear: { fogDensity: 0.00055, sunScale: 1.0, cloudTint: 0xffffff, targetWetness: 0, gripMult: 1.0, rainRate: 0, snowRate: 0, stormy: false },
  cloudy: { fogDensity: 0.00075, sunScale: 0.78, cloudTint: 0xd1d5db, targetWetness: 0, gripMult: 1.0, rainRate: 0, snowRate: 0, stormy: false },
  overcast: { fogDensity: 0.00105, sunScale: 0.56, cloudTint: 0x94a3b8, targetWetness: 0.12, gripMult: 0.96, rainRate: 0, snowRate: 0, stormy: false },
  rain: { fogDensity: 0.00145, sunScale: 0.42, cloudTint: 0x64748b, targetWetness: 0.75, gripMult: 0.8, rainRate: 1.0, snowRate: 0, stormy: false },
  heavy_rain: { fogDensity: 0.0021, sunScale: 0.3, cloudTint: 0x475569, targetWetness: 1.0, gripMult: 0.68, rainRate: 2.0, snowRate: 0, stormy: false },
  fog: { fogDensity: 0.0036, sunScale: 0.48, cloudTint: 0xcbd5e1, targetWetness: 0.25, gripMult: 0.92, rainRate: 0, snowRate: 0, stormy: false },
  snow: { fogDensity: 0.0019, sunScale: 0.58, cloudTint: 0xe2e8f0, targetWetness: 0.35, gripMult: 0.6, rainRate: 0, snowRate: 1.5, stormy: false },
  storm: { fogDensity: 0.0026, sunScale: 0.22, cloudTint: 0x334155, targetWetness: 1.0, gripMult: 0.62, rainRate: 2.5, snowRate: 0, stormy: true },
};

const SEASON_GRIP: Record<SeasonType, number> = {
  spring: 0.98,
  summer: 1.0,
  autumn: 0.95,
  winter: 0.82,
};

/**
 * Dynamic environment simulation:
 * - Procedural atmospheric scattering sky dome (sun disc, horizon glow, twilight, stars, fog masking).
 * - Continuous configurable Day/Night cycle.
 * - Smoothly transitioning Weather (clear/cloudy/overcast/rain/heavy_rain/fog/snow/storm).
 * - Pooled rain/snow precipitation + Spring sakura petals & Autumn falling leaves!
 * - Texel-snapped directional shadows eliminating shimmer while driving.
 * - Zero per-frame GC allocations.
 */
export class EnvironmentSystem {
  readonly skyMesh: THREE.Mesh;
  readonly precipPoints: THREE.Points;
  readonly foliagePoints: THREE.Points;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  private skyMat: THREE.ShaderMaterial;
  private precipGeo: THREE.BufferGeometry;
  private precipMat: THREE.PointsMaterial;
  private precipPositions: Float32Array;
  private precipSpeeds: Float32Array;
  private readonly precipCount = 900;

  private foliageGeo: THREE.BufferGeometry;
  private foliageMat: THREE.PointsMaterial;
  private foliagePositions: Float32Array;
  private foliagePhases: Float32Array;
  private readonly foliageCount = 260;

  timeOfDay = 10.5;
  weather: WeatherType = 'clear';
  season: SeasonType = 'autumn';
  wetness = 0;
  nightFactor = 0;
  gripMult = 1;
  private animTime = 0;
  private weatherTimer = 0;
  private lightningFlash = 0;
  private thunderCooldown = 8;
  private lastSettingTime = 10.5;
  private lastSettingWeather: WeatherType = 'clear';
  onThunder: () => void = () => {};

  // Reusable scratch objects (zero per-frame GC churn!)
  private readonly _sunDir = new THREE.Vector3();
  private readonly _zenith = new THREE.Color();
  private readonly _horizon = new THREE.Color();
  private readonly _sunCol = new THREE.Color();
  private readonly _colDayZenith = new THREE.Color('#1d4ed8');
  private readonly _colTwilightZ = new THREE.Color('#3b2f63');
  private readonly _colNightZ = new THREE.Color('#020617');
  private readonly _colDayH = new THREE.Color('#b8daf2');
  private readonly _colTwilightH = new THREE.Color('#f97316');
  private readonly _colNightH = new THREE.Color('#0f172a');
  private readonly _colSunDay = new THREE.Color('#fff5d6');
  private readonly _colSunTwi = new THREE.Color('#ff8c42');
  private readonly _colMoon = new THREE.Color('#93c5fd');
  private readonly _colCloud = new THREE.Color();
  private readonly _colFlashH = new THREE.Color('#e0f2fe');
  private readonly _colFlashZ = new THREE.Color('#cbd5e1');
  private readonly _colGroundDay = new THREE.Color('#7c6f52');
  private readonly _colGroundNight = new THREE.Color('#1e293b');
  private readonly _colGroundWinter = new THREE.Color('#cbd5e1');

  constructor(scene: THREE.Scene) {
    this.sunLight = new THREE.DirectionalLight('#fff5e0', 2.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sunLight.shadow.camera, { left: -64, right: 64, top: 64, bottom: -64, near: 1, far: 300 });
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.04;

    this.hemiLight = new THREE.HemisphereLight('#cfe7ff', '#7c6f52', 1.0);
    this.fog = new THREE.FogExp2('#b6cade', 0.00055);
    scene.fog = this.fog;
    scene.add(this.hemiLight, this.sunLight, this.sunLight.target);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
        uZenith: { value: new THREE.Color('#1d4ed8') },
        uHorizon: { value: new THREE.Color('#bae6fd') },
        uSunColor: { value: new THREE.Color('#fff7d6') },
        uNight: { value: 0 },
        uHaze: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform float uNight;
        uniform float uHaze;
        varying vec3 vWorldDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float sunVis = (1.0 - uNight * 0.9) * (1.0 - uHaze * 0.85);
          col += uSunColor * pow(sunDot, 220.0) * 1.2 * sunVis;
          col += uSunColor * pow(sunDot, 12.0) * 0.25 * sunVis;
          if (uNight > 0.15 && uHaze < 0.6 && d.y > 0.08) {
            vec2 g = floor(d.xz / (d.y + 0.22) * 85.0);
            float star = step(0.9965, hash(g)) * (0.4 + 0.6 * hash(g + 7.1));
            col += vec3(star * uNight * smoothstep(0.08, 0.38, d.y) * (1.0 - uHaze));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2800, 32, 18), this.skyMat);
    scene.add(this.skyMesh);

    // Pooled precipitation particle cloud (rain streaks or snow flakes).
    this.precipPositions = new Float32Array(this.precipCount * 3);
    this.precipSpeeds = new Float32Array(this.precipCount);
    for (let i = 0; i < this.precipCount; i++) {
      this.precipPositions[i * 3] = (Math.random() - 0.5) * 90;
      this.precipPositions[i * 3 + 1] = Math.random() * 40;
      this.precipPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      this.precipSpeeds[i] = 0.75 + Math.random() * 0.55;
    }
    this.precipGeo = new THREE.BufferGeometry();
    this.precipGeo.setAttribute('position', new THREE.BufferAttribute(this.precipPositions, 3));
    this.precipMat = new THREE.PointsMaterial({
      color: '#cbd5e1',
      size: 0.22,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.precipPoints = new THREE.Points(this.precipGeo, this.precipMat);
    this.precipPoints.frustumCulled = false;
    this.precipPoints.visible = false;
    scene.add(this.precipPoints);

    // Seasonal Japanese drifting particle layer (Spring cherry blossoms / Autumn ginkgo leaves!).
    this.foliagePositions = new Float32Array(this.foliageCount * 3);
    this.foliagePhases = new Float32Array(this.foliageCount);
    for (let i = 0; i < this.foliageCount; i++) {
      this.foliagePositions[i * 3] = (Math.random() - 0.5) * 70;
      this.foliagePositions[i * 3 + 1] = Math.random() * 20;
      this.foliagePositions[i * 3 + 2] = (Math.random() - 0.5) * 70;
      this.foliagePhases[i] = Math.random() * Math.PI * 2;
    }
    this.foliageGeo = new THREE.BufferGeometry();
    this.foliageGeo.setAttribute('position', new THREE.BufferAttribute(this.foliagePositions, 3));
    this.foliageMat = new THREE.PointsMaterial({
      color: '#f9a8d4',
      size: 0.34,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    this.foliagePoints = new THREE.Points(this.foliageGeo, this.foliageMat);
    this.foliagePoints.frustumCulled = false;
    this.foliagePoints.visible = false;
    scene.add(this.foliagePoints);
  }

  applySettings(env: EnvironmentSettings) {
    this.timeOfDay = env.timeOfDay;
    this.lastSettingTime = env.timeOfDay;
    this.weather = env.weather;
    this.lastSettingWeather = env.weather;
    this.season = env.season;
  }

  update(dt: number, envSettings: EnvironmentSettings, focusPos: THREE.Vector3, scene: THREE.Scene) {
    if (dt > 0) this.animTime += dt;

    // Apply explicit user settings changes without snapping back live dynamic state unnecessarily.
    if (envSettings.timeOfDay !== this.lastSettingTime) {
      this.timeOfDay = envSettings.timeOfDay;
      this.lastSettingTime = envSettings.timeOfDay;
    }
    if (envSettings.weather !== this.lastSettingWeather) {
      this.weather = envSettings.weather;
      this.lastSettingWeather = envSettings.weather;
    }

    if (dt > 0 && envSettings.timeSpeed > 0) {
      this.timeOfDay = (this.timeOfDay + (dt * envSettings.timeSpeed) / 3600 * 6) % 24;
    }

    if (dt > 0 && envSettings.autoWeather) {
      this.weatherTimer += dt;
      if (this.weatherTimer > 75) {
        this.weatherTimer = 0;
        const pool: WeatherType[] = this.season === 'winter'
          ? ['clear', 'cloudy', 'overcast', 'snow', 'fog']
          : this.season === 'spring'
            ? ['clear', 'cloudy', 'rain', 'overcast', 'clear']
            : ['clear', 'cloudy', 'clear', 'rain', 'storm', 'fog'];
        this.weather = pool[Math.floor(Math.random() * pool.length)];
      }
    }
    this.season = envSettings.season;

    const wp = WEATHER_SPECS[this.weather];
    if (dt > 0) {
      this.wetness += (wp.targetWetness - this.wetness) * (1 - Math.exp(-dt * 0.4));
      const targetGrip = wp.gripMult * SEASON_GRIP[this.season];
      this.gripMult += (targetGrip - this.gripMult) * (1 - Math.exp(-dt * 1.2));
    }

    const sunAngle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    this._sunDir.set(Math.cos(sunAngle) * 0.78, sunY, 0.45).normalize();
    this.nightFactor = THREE.MathUtils.clamp((-sunY + 0.12) / 0.35, 0, 1);
    const twilight = Math.exp(-Math.pow((sunY - 0.04) / 0.16, 2));

    if (dt > 0 && wp.stormy) {
      this.thunderCooldown -= dt;
      if (this.thunderCooldown <= 0) {
        this.thunderCooldown = 9 + Math.random() * 14;
        this.lightningFlash = 1.0;
        this.onThunder();
      }
    }
    if (dt > 0 && this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);
    }

    this._colCloud.setHex(wp.cloudTint);
    this._zenith.copy(this._colDayZenith)
      .lerp(this._colTwilightZ, twilight * 0.75)
      .lerp(this._colNightZ, this.nightFactor)
      .lerp(this._colCloud, (1 - wp.sunScale) * 0.55);
    this._horizon.copy(this._colDayH)
      .lerp(this._colTwilightH, twilight * 0.68)
      .lerp(this._colNightH, this.nightFactor)
      .lerp(this._colCloud, (1 - wp.sunScale) * 0.65);
    this._sunCol.copy(this._colSunDay).lerp(this._colSunTwi, twilight * 0.75);

    if (this.lightningFlash > 0.05) {
      this._horizon.lerp(this._colFlashH, this.lightningFlash * 0.75);
      this._zenith.lerp(this._colFlashZ, this.lightningFlash * 0.45);
    }

    this.skyMat.uniforms.uSunDir.value.copy(this._sunDir);
    this.skyMat.uniforms.uZenith.value.copy(this._zenith);
    this.skyMat.uniforms.uHorizon.value.copy(this._horizon);
    this.skyMat.uniforms.uSunColor.value.copy(this._sunCol);
    this.skyMat.uniforms.uNight.value = this.nightFactor;
    this.skyMat.uniforms.uHaze.value = THREE.MathUtils.clamp((wp.fogDensity - 0.00055) / 0.0028, 0, 1);

    this.skyMesh.position.copy(focusPos);
    this.fog.color.copy(this._horizon);
    this.fog.density = wp.fogDensity * (1 + this.nightFactor * 0.25);

    // Texel-snapped directional shadow target eliminates shimmering edges when driving!
    const daySun = Math.max(0, sunY);
    this.sunLight.intensity = (0.35 + daySun * 2.55) * wp.sunScale * (1 - this.nightFactor * 0.82) + this.lightningFlash * 4.0;
    this.sunLight.color.copy(this.nightFactor > 0.6 ? this._colMoon : this._sunCol);
    const snap = 128 / Math.max(512, this.sunLight.shadow.mapSize.x);
    const sx = Math.round(focusPos.x / snap) * snap;
    const sz = Math.round(focusPos.z / snap) * snap;
    this.sunLight.position.set(
      sx + this._sunDir.x * 95,
      focusPos.y + Math.max(18, Math.abs(this._sunDir.y) * 95),
      sz + this._sunDir.z * 95
    );
    this.sunLight.target.position.set(sx, focusPos.y, sz);
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.15, 0.28, this.nightFactor) * (0.6 + wp.sunScale * 0.4);
    this.hemiLight.color.copy(this._zenith).lerp(this._horizon, 0.5);
    this.hemiLight.groundColor
      .copy(this.season === 'winter' ? this._colGroundWinter : this._colGroundDay)
      .lerp(this._colGroundNight, this.nightFactor);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.95, 0.26, this.nightFactor) * (0.55 + wp.sunScale * 0.45);

    // Rain / snow particles with draw-range scaling by weather intensity.
    const isRain = wp.rainRate > 0;
    const isSnow = wp.snowRate > 0;
    this.precipPoints.visible = isRain || isSnow;
    if (this.precipPoints.visible && dt > 0) {
      const activeCount = Math.min(
        this.precipCount,
        Math.round(this.precipCount * Math.min(1, (isRain ? wp.rainRate : wp.snowRate) * 0.45))
      );
      this.precipGeo.setDrawRange(0, activeCount);
      this.precipMat.color.set(isSnow ? '#f8fafc' : '#bae6fd');
      this.precipMat.size = isSnow ? 0.34 : 0.16;
      this.precipMat.opacity = isSnow ? 0.85 : 0.52;
      const fallSpeed = isRain ? 28 * wp.rainRate : 3.2 * wp.snowRate;
      const driftX = isSnow ? Math.sin(this.animTime) * 1.4 : -2.5;
      const pos = this.precipPositions;
      for (let i = 0; i < activeCount; i++) {
        const ix = i * 3;
        pos[ix] += driftX * dt;
        pos[ix + 1] -= fallSpeed * this.precipSpeeds[i] * dt;
        if (pos[ix] > 45) pos[ix] -= 90;
        else if (pos[ix] < -45) pos[ix] += 90;
        if (pos[ix + 1] < -4) {
          pos[ix] = (Math.random() - 0.5) * 90;
          pos[ix + 1] = 36 + Math.random() * 8;
          pos[ix + 2] = (Math.random() - 0.5) * 90;
        }
      }
      this.precipGeo.attributes.position.needsUpdate = true;
      this.precipPoints.position.set(focusPos.x, focusPos.y, focusPos.z);
    }

    // Seasonal Japanese drifting petals (Spring) & falling ginkgo/maple leaves (Autumn)!
    const showFoliage = (this.season === 'spring' || this.season === 'autumn') && !isRain && !isSnow;
    this.foliagePoints.visible = showFoliage;
    if (showFoliage && dt > 0) {
      this.foliageMat.color.set(this.season === 'spring' ? '#fbcfe8' : '#f59e0b');
      this.foliageMat.size = this.season === 'spring' ? 0.28 : 0.36;
      const pos = this.foliagePositions;
      for (let i = 0; i < this.foliageCount; i++) {
        const ix = i * 3;
        const ph = this.foliagePhases[i];
        pos[ix] += (Math.sin(this.animTime * 1.1 + ph) * 1.8 + 0.65) * dt;
        pos[ix + 1] -= (this.season === 'spring' ? 1.4 : 2.1) * dt;
        pos[ix + 2] += Math.cos(this.animTime * 0.8 + ph) * 1.1 * dt;
        if (pos[ix] > 35) pos[ix] -= 70;
        else if (pos[ix] < -35) pos[ix] += 70;
        if (pos[ix + 2] > 35) pos[ix + 2] -= 70;
        else if (pos[ix + 2] < -35) pos[ix + 2] += 70;
        if (pos[ix + 1] < -2) {
          pos[ix] = (Math.random() - 0.5) * 70;
          pos[ix + 1] = 16 + Math.random() * 8;
          pos[ix + 2] = (Math.random() - 0.5) * 70;
        }
      }
      this.foliageGeo.attributes.position.needsUpdate = true;
      this.foliagePoints.position.set(focusPos.x, focusPos.y, focusPos.z);
    }
  }

  dispose() {
    this.skyMesh.removeFromParent();
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.precipPoints.removeFromParent();
    this.precipGeo.dispose();
    this.precipMat.dispose();
    this.foliagePoints.removeFromParent();
    this.foliageGeo.dispose();
    this.foliageMat.dispose();
    this.sunLight.removeFromParent();
    this.sunLight.target.removeFromParent();
    this.sunLight.dispose();
    this.hemiLight.removeFromParent();
    this.hemiLight.dispose();
  }
}
