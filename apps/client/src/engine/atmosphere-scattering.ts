import * as THREE from 'three';
import { GAME_CONFIG, type GraphicsQuality, type ResolvedGraphicsProfile } from '@drift/shared';
import { CLOUD_SHADOW_SAMPLE_GLSL, type CloudShadowUniforms } from './cloud-shadows.js';
import type { OceanAtmosphere } from './ocean-atmosphere.js';

export function createAtmosphereUniforms(sky?: OceanAtmosphere) {
  return {
    uDriftSkySun: { value: sky?.sunDirection ?? new THREE.Vector3(.55, .42, -.72).normalize() },
    uDriftSkyMoon: { value: sky?.moonDirection ?? new THREE.Vector3(-.55, -.42, .72).normalize() },
    uDriftSkyTone: { value: new THREE.Color(1, 1, 1) },
    uDriftSkyState: { value: new THREE.Vector4(1, 0, 0, .34) },
    uDriftMistColor: { value: sky?.fogColor ?? new THREE.Color(0xb0c0c5) },
    uDriftAtmosphereFog: { value: new THREE.Vector4(.0048, 0, 1, 0) },
    uDriftFogSun: { value: sky?.lightDirection ?? new THREE.Vector3(0, 1, 0) },
    uDriftFogLight: { value: sky?.sunColor ?? new THREE.Color(0xfff3dc) },
    uDriftFogSunStrength: { value: 1 },
  };
}

export type AtmosphereUniforms = ReturnType<typeof createAtmosphereUniforms>;
export type AtmosphereViewUniforms = AtmosphereUniforms & CloudShadowUniforms;

export function volumetricFogSteps(quality: GraphicsQuality, fog: ResolvedGraphicsProfile['volumetricFog']): number {
  return fog === 'off' ? 0 : fog === 'low' ? 8 : quality === 'ultra' ? 24 : 16;
}

export function syncAtmosphereWeather(uniforms: AtmosphereUniforms, sky: OceanAtmosphere, cover: number): void {
  uniforms.uDriftSkyState.value.set(sky.daylight, sky.twilight, sky.sky.storm, cover);
  uniforms.uDriftAtmosphereFog.value.x = sky.airFogDensity;
  uniforms.uDriftAtmosphereFog.value.y = sky.seaFog;
  uniforms.uDriftFogSunStrength.value = sky.reflectionStrength;
}

export const ATMOSPHERE_SKY_GLSL = /* glsl */ `
  uniform vec3 uDriftSkySun, uDriftSkyMoon, uDriftSkyTone;
  uniform vec4 uDriftSkyState;

  float driftHenyeyGreenstein(float cosine, float g) {
    return (1.0 - g*g) / (12.5663706 * pow(max(.001, 1.0 + g*g - 2.0*g*cosine), 1.5));
  }

  vec3 evalAtmosphereSky(vec3 dir, vec3 sunDir, vec3 moonDir, float daylight, float twilight, float storm) {
    float airMass = 1.0 / (max(dir.y, 0.0) + 0.14);
    float sunCosine = clamp(dot(dir, sunDir), -1.0, 1.0);
    float rayleighPhase = .75 * (1.0 + sunCosine*sunCosine);
    vec3 rayleigh = (1.0 - exp(-airMass * vec3(.115, .225, .555))) * vec3(.96, 1.07, 1.17);
    float aerosol = 1.0 - exp(-airMass * .105);
    float sunMie = driftHenyeyGreenstein(sunCosine, .76) * aerosol;
    float moonMie = driftHenyeyGreenstein(clamp(dot(dir, moonDir), -1.0, 1.0), .76) * aerosol;
    vec3 day = rayleigh * mix(.80, 1.0, rayleighPhase * .6667) + vec3(.027, .044, .060)
      + vec3(1.0, .80, .56) * (.23 * sunMie);
    vec3 night = rayleigh * vec3(.030, .047, .093) + vec3(.003, .008, .018)
      + vec3(.28, .47, .84) * (.037 * moonMie);
    vec3 sky = mix(night, day, daylight);
    float elevation = max(dir.y, 0.0);
    float warm = pow(max(0.0, sunCosine), 2.6) * exp(-6.0 * elevation);
    sky += vec3(.76, .29, .081) * warm * twilight * (1.0 - .64 * storm);
    float opposite = pow(max(0.0, -sunCosine), 2.1) * exp(-4.3 * elevation);
    vec3 belt = mix(vec3(.065, .086, .160), vec3(.23, .145, .235), smoothstep(.03, .16, elevation));
    sky = mix(sky, belt, twilight * opposite * .54);
    vec3 overcast = mix(vec3(.013, .025, .045), vec3(.22, .31, .38), daylight) * (.67 + .33 * aerosol);
    return mix(sky, overcast, .82 * storm);
  }

  vec3 driftSkyRadiance(vec3 dir) {
    return evalAtmosphereSky(dir, uDriftSkySun, uDriftSkyMoon, uDriftSkyState.x, uDriftSkyState.y, uDriftSkyState.z)
      * uDriftSkyTone;
  }
`;

export const ATMOSPHERE_VIEW_GLSL = ATMOSPHERE_SKY_GLSL + CLOUD_SHADOW_SAMPLE_GLSL + /* glsl */ `
  uniform vec3 uDriftMistColor, uDriftFogSun, uDriftFogLight;
  uniform float uDriftFogSunStrength;
  uniform vec4 uDriftAtmosphereFog;

  const float DRIFT_SCALE_HEIGHT = 14.0;
  const float DRIFT_SEA_LEVEL = ${GAME_CONFIG.SEA_LEVEL.toFixed(2)};

  // Integral of exponential density along the portion of the ray above the water.
  float driftAirColumn(vec3 eye, vec3 target, float distance) {
    float start = eye.y - DRIFT_SEA_LEVEL, end = target.y - DRIFT_SEA_LEVEL;
    if (max(start, end) < 0.0) return 0.0;
    if (min(start, end) < 0.0) distance *= max(start, end) / max(.0001, abs(end - start));
    start = max(0.0, start);
    end = max(0.0, end);
    float delta = abs(start - end) / DRIFT_SCALE_HEIGHT;
    float mean = delta < .001 ? 1.0 - .5 * delta : (1.0 - exp(-delta)) / delta;
    return distance * exp(-min(start, end) / DRIFT_SCALE_HEIGHT) * mean;
  }

  vec3 evalVolumetricFog(vec3 eye, vec3 ray, float distance) {
    float steps = uDriftAtmosphereFog.w;
    float end = min(140.0, distance);
    if (steps < 1.0 || end <= 4.0 || uDriftSkyState.x <= .02 || eye.y < DRIFT_SEA_LEVEL) return vec3(0.0);
    float density = .004 + .023 * uDriftAtmosphereFog.y + .009 * uDriftSkyState.w;
    float phase = driftHenyeyGreenstein(clamp(dot(ray, uDriftFogSun), -1.0, 1.0), .68);
    if (phase * uDriftFogSunStrength < .001) return vec3(0.0);
    float stride = (end - 4.0) / steps;
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    float visibleColumn = 0.0;
    for (int i = 0; i < 24; ++i) {
      if (float(i) >= steps) break;
      vec3 samplePos = eye + ray * (4.0 + (float(i) + jitter) * stride);
      if (samplePos.y < DRIFT_SEA_LEVEL) break;
      float localDensity = exp(-max(0.0, samplePos.y - DRIFT_SEA_LEVEL) / DRIFT_SCALE_HEIGHT);
      visibleColumn += localDensity * driftCloudVisibility(samplePos);
    }
    return uDriftFogLight * uDriftSkyTone * (1.0 - exp(-visibleColumn * density * stride))
      * phase * uDriftFogSunStrength * .65;
  }

  vec3 applyAerialPerspective(vec3 radiance, vec3 eye, vec3 target, float aerialWeight) {
    vec3 delta = target - eye;
    float distance = length(delta);
    vec3 ray = delta / max(distance, .0001);
    float seaFog = uDriftAtmosphereFog.y;
    float density = uDriftAtmosphereFog.x * uDriftAtmosphereFog.z * aerialWeight + .060 * seaFog;
    if (density > .0001) {
      float opacity = 1.0 - exp(-density * driftAirColumn(eye, target, distance));
      vec3 scatter = mix(driftSkyRadiance(ray), uDriftMistColor * uDriftSkyTone, .75 * seaFog);
      float mie = driftHenyeyGreenstein(clamp(dot(ray, uDriftFogSun), -1.0, 1.0), .76);
      scatter += uDriftFogLight * uDriftSkyTone * (mie * .20 * uDriftFogSunStrength);
      radiance = mix(radiance, scatter, opacity);
    }
    return radiance + evalVolumetricFog(eye, ray, distance);
  }
`;
