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
 * - Procedural atmospheric scattering sky dome (sun disc, horizon glow, twilight, stars).
 * - Continuous configurable Day/Night cycle.
 * - Smoothly transitioning Weather (clear/cloudy/overcast/rain/heavy_rain/fog/snow/storm).
 * - Pooled rain/snow precipitation streaks following the camera.
 * - Thunder/lightning flash events for storms.
 * - Season-linked grip & atmosphere tuning.
 */
export class EnvironmentSystem {
  readonly skyMesh: THREE.Mesh;
  readonly precipPoints: THREE.Points;
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  private skyMat: THREE.ShaderMaterial;
  private precipGeo: THREE.BufferGeometry;
  private precipMat: THREE.PointsMaterial;
  private precipPositions: Float32Array;
  private precipSpeeds: Float32Array;
  private readonly precipCount = 900;

  timeOfDay = 10.5;
  weather: WeatherType = 'clear';
  season: SeasonType = 'autumn';
  wetness = 0;
  nightFactor = 0;
  gripMult = 1;
  private weatherTimer = 0;
  private lightningFlash = 0;
  private thunderCooldown = 8;
  onThunder: () => void = () => {};

  constructor(scene: THREE.Scene) {
    this.sunLight = new THREE.DirectionalLight('#fff5e0', 2.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sunLight.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 300 });
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.04;

    this.hemiLight = new THREE.HemisphereLight('#cfe7ff', '#7c6f52', 1.0);
    this.fog = new THREE.FogExp2('#b6cade', 0.00055);
    scene.fog = this.fog;
    scene.add(this.hemiLight, this.sunLight, this.sunLight.target);

    // Procedural atmospheric scattering sky dome shader.
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
        uZenith: { value: new THREE.Color('#1d4ed8') },
        uHorizon: { value: new THREE.Color('#bae6fd') },
        uSunColor: { value: new THREE.Color('#fff7d6') },
        uNight: { value: 0 },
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
        varying vec3 vWorldDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunDot, 220.0) * (1.2 - uNight * 0.9);
          col += uSunColor * pow(sunDot, 12.0) * 0.25 * (1.0 - uNight * 0.85);
          // Subtle starry sky at night
          if (uNight > 0.15 && d.y > 0.05) {
            vec2 g = floor(d.xz / (d.y + 0.15) * 90.0);
            float star = step(0.9965, hash(g)) * (0.4 + 0.6 * hash(g + 7.1));
            col += vec3(star * uNight * smoothstep(0.05, 0.35, d.y));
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
  }

  applySettings(env: EnvironmentSettings) {
    this.timeOfDay = env.timeOfDay;
    this.weather = env.weather;
    this.season = env.season;
  }

  update(dt: number, envSettings: EnvironmentSettings, focusPos: THREE.Vector3, scene: THREE.Scene) {
    // Advance continuous time-of-day.
    if (envSettings.timeSpeed > 0) {
      this.timeOfDay = (this.timeOfDay + (dt * envSettings.timeSpeed) / 3600 * 6) % 24;
    } else {
      this.timeOfDay = envSettings.timeOfDay;
    }

    // Auto-weather progression if enabled.
    if (envSettings.autoWeather) {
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
    } else {
      this.weather = envSettings.weather;
    }
    this.season = envSettings.season;

    const wp = WEATHER_SPECS[this.weather];
    this.wetness += (wp.targetWetness - this.wetness) * (1 - Math.exp(-dt * 0.4));
    this.gripMult = wp.gripMult * SEASON_GRIP[this.season];

    // Solar elevation angle from time of day (0..24h, noon = +PI/2).
    const sunAngle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle) * 0.78;
    const sunZ = 0.45;
    const sunDir = new THREE.Vector3(sunX, sunY, sunZ).normalize();
    this.nightFactor = THREE.MathUtils.clamp((-sunY + 0.12) / 0.35, 0, 1);
    const twilight = Math.exp(-Math.pow((sunY - 0.04) / 0.16, 2));

    // Storm lightning flashes!
    if (wp.stormy) {
      this.thunderCooldown -= dt;
      if (this.thunderCooldown <= 0) {
        this.thunderCooldown = 9 + Math.random() * 14;
        this.lightningFlash = 1.0;
        this.onThunder();
      }
    }
    if (this.lightningFlash > 0) this.lightningFlash = Math.max(0, this.lightningFlash - dt * 4.5);

    // Sky palette blending across day -> sunset -> night -> storm.
    const zenith = new THREE.Color('#1d4ed8')
      .lerp(new THREE.Color('#3b2f63'), twilight * 0.75)
      .lerp(new THREE.Color('#020617'), this.nightFactor)
      .lerp(new THREE.Color(wp.cloudTint), (1 - wp.sunScale) * 0.55);
    const horizon = new THREE.Color('#b8daf2')
      .lerp(new THREE.Color('#f97316'), twilight * 0.68)
      .lerp(new THREE.Color('#0f172a'), this.nightFactor)
      .lerp(new THREE.Color(wp.cloudTint), (1 - wp.sunScale) * 0.65);
    const sunCol = new THREE.Color('#fff5d6').lerp(new THREE.Color('#ff8c42'), twilight * 0.75);

    if (this.lightningFlash > 0.05) {
      horizon.lerp(new THREE.Color('#e0f2fe'), this.lightningFlash * 0.75);
      zenith.lerp(new THREE.Color('#cbd5e1'), this.lightningFlash * 0.45);
    }

    this.skyMat.uniforms.uSunDir.value.copy(sunDir);
    this.skyMat.uniforms.uZenith.value.copy(zenith);
    this.skyMat.uniforms.uHorizon.value.copy(horizon);
    this.skyMat.uniforms.uSunColor.value.copy(sunCol);
    this.skyMat.uniforms.uNight.value = this.nightFactor;

    this.skyMesh.position.copy(focusPos);
    this.fog.color.copy(horizon);
    this.fog.density = wp.fogDensity * (1 + this.nightFactor * 0.25);

    // Sun & hemisphere lighting.
    const daySun = Math.max(0, sunY);
    this.sunLight.intensity = (0.35 + daySun * 2.55) * wp.sunScale * (1 - this.nightFactor * 0.82) + this.lightningFlash * 4.0;
    this.sunLight.color.copy(this.nightFactor > 0.6 ? new THREE.Color('#93c5fd') : sunCol);
    this.sunLight.position.set(
      focusPos.x + sunDir.x * 95,
      focusPos.y + Math.max(18, Math.abs(sunDir.y) * 95),
      focusPos.z + sunDir.z * 95
    );
    this.sunLight.target.position.copy(focusPos);
    this.hemiLight.intensity = THREE.MathUtils.lerp(1.15, 0.28, this.nightFactor) * (0.6 + wp.sunScale * 0.4);
    this.hemiLight.color.copy(zenith).lerp(horizon, 0.5);
    scene.environmentIntensity = THREE.MathUtils.lerp(0.95, 0.26, this.nightFactor) * (0.55 + wp.sunScale * 0.45);

    // Update rain / snow particles around camera focus.
    const isRain = wp.rainRate > 0;
    const isSnow = wp.snowRate > 0;
    this.precipPoints.visible = isRain || isSnow;
    if (this.precipPoints.visible) {
      this.precipMat.color.set(isSnow ? '#f8fafc' : '#bae6fd');
      this.precipMat.size = isSnow ? 0.34 : 0.16;
      this.precipMat.opacity = isSnow ? 0.85 : 0.52;
      const fallSpeed = isRain ? 28 * wp.rainRate : 3.2 * wp.snowRate;
      const driftX = isSnow ? Math.sin(performance.now() * 0.001) * 1.4 : -2.5;
      const pos = this.precipPositions;
      for (let i = 0; i < this.precipCount; i++) {
        const ix = i * 3;
        pos[ix] += driftX * dt;
        pos[ix + 1] -= fallSpeed * this.precipSpeeds[i] * dt;
        if (pos[ix + 1] < -4) {
          pos[ix] = (Math.random() - 0.5) * 90;
          pos[ix + 1] = 36 + Math.random() * 8;
          pos[ix + 2] = (Math.random() - 0.5) * 90;
        }
      }
      this.precipGeo.attributes.position.needsUpdate = true;
      this.precipPoints.position.set(focusPos.x, focusPos.y, focusPos.z);
    }
  }

  dispose() {
    this.skyMesh.removeFromParent();
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.precipPoints.removeFromParent();
    this.precipGeo.dispose();
    this.precipMat.dispose();
    this.sunLight.removeFromParent();
    this.sunLight.target.removeFromParent();
    this.hemiLight.removeFromParent();
  }
}
