// FFT surface changes rendering only, not collision or raft simulation.
import * as THREE from 'three';
import { FLOTSAM_SPAWN_CONFIG, GAME_CONFIG } from '@drift/shared';
import { CASCADE_LENGTHS, OceanSim, defaultOceanParams } from './ocean-sim.js';
import { OceanSpray } from '../ocean-spray.js';
import { createCloudShadowUniforms } from '../cloud-shadows.js';
import { attachWaterOptics } from '../water-optics-pass.js';
import { hurricaneSwellPhase } from '../hurricane-swell.js';
import { COLOR_STAGE, FRAGMENT, OPTICAL_COLOR, VERTEX } from './surface.js';

const clamp01 = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;

function makeGeometry() {
  const width = 440;
  const geometry = new THREE.PlaneGeometry(width, width, 224, 224);
  geometry.rotateX(-Math.PI / 2);
  const p = geometry.getAttribute('position');
  const half = width * .5;
  const warp = (coordinate) => {
    const at = coordinate * (0.15 + 0.85 * (Math.abs(coordinate / half) ** 1.7));
    const far = FLOTSAM_SPAWN_CONFIG.previewMaxRadius + 24;
    return Math.sign(at) * (Math.abs(at) + Math.max(0, Math.abs(at) - 135) * (far - half) / (half - 135));
  };
  for (let i = 0; i < p.count; i += 1) {
    p.setX(i, warp(p.getX(i)));
    p.setZ(i, warp(p.getZ(i)));
  }
  return geometry;
}

export function createFftWater(renderer, withOptics = false, quality = 'high') {
  if (!renderer.extensions.has('EXT_color_buffer_float')) {
    throw new Error('FFT ocean needs WebGL2 EXT_color_buffer_float');
  }
  const viewport = new THREE.Vector4();
  const scissor = new THREE.Vector4();
  function withRenderState(callback) {
    const target = renderer.getRenderTarget();
    const activeCubeFace = renderer.getActiveCubeFace();
    const activeMipmapLevel = renderer.getActiveMipmapLevel();
    renderer.getViewport(viewport);
    renderer.getScissor(scissor);
    const scissorTest = renderer.getScissorTest();
    try {
      renderer.setScissorTest(false);
      return callback();
    } finally {
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      renderer.setRenderTarget(target, activeCubeFace, activeMipmapLevel);
    }
  }
  const params = defaultOceanParams();
  const sim = withRenderState(() => new OceanSim(renderer, params));
  const u = {
    ...createCloudShadowUniforms(),
    uDisp0: { value: sim.displacement[0] },
    uDisp1: { value: sim.displacement[1] },
    uDisp2: { value: sim.displacement[2] },
    uSlope0: { value: sim.slope[0] },
    uSlope1: { value: sim.slope[1] },
    uSlope2: { value: sim.slope[2] },
    uSlope3: { value: sim.slope[3] },
    uLength: { value: new THREE.Vector4(...CASCADE_LENGTHS) },
    uSurfaceClock: { value: 0 },
    uFoamClock: { value: 0 },
    uWindRipples: { value: new THREE.Vector3(1, 0, 0) },
    uCrossCurrent: { value: new THREE.Vector2() },
    uWaveScale: { value: 0 },
    uHurricane: { value: 0 },
    uStormSwell: { value: new THREE.Vector4(1, 0, 0, 0) },
    uRaft: { value: new THREE.Vector2() },
    uImpacts: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -1, 0)) },
    uSeaLevel: { value: GAME_CONFIG.SEA_LEVEL },
    uHorizon: { value: new THREE.Color(0xa9d7eb) },
    uSunColor: { value: new THREE.Color(0xfff3dc) },
    uLightDirection: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
    uDaylight: { value: 1 },
    uReflection: { value: 0.9 },
    uFogDensity: { value: 0.007 },
    uSeaFog: { value: 0 },
    uFogColor: { value: new THREE.Color() },
    uFoam: { value: 0 },
    uChop: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    side: THREE.DoubleSide, depthWrite: true,
    defines: quality === 'medium' ? { DRIFT_DEFAULT_WATER: 1 } : {},
  });
  const mesh = new THREE.Mesh(makeGeometry(), material);
  mesh.name = 'drift-spectral-water';
  mesh.frustumCulled = false;
  const spray = new OceanSpray(VERTEX, u, quality === 'medium' ? 2 : 3);
  mesh.add(spray);
  const optics = withOptics ? attachWaterOptics(mesh, renderer, COLOR_STAGE, OPTICAL_COLOR, quality === 'medium' ? .48 : .70) : null;
  const center = new THREE.Vector3();
  let prevTime = Number.NaN;
  let foamEpoch;
  let prevScale = -1;
  let prevChop = -1;
  let prevSpectrum = -1;
  let prevDirection = Number.NaN;
  let dtSinceUpdate = 0;
  let disposed = false;

  return {
    mesh,
    renderOpaque: optics?.renderOpaque,
    setCurrent(x, z) { u.uCrossCurrent.value.set(x, z); },
    setImpacts(sources) { u.uImpacts.value = sources; },
    update(dt, waveTime, sea, environment, camera, raft) {
      if (disposed) return;
      const chop = clamp01(sea.chop, 0, 1);
      const foam = clamp01(sea.foam, 0, 1);
      const scale = Math.max(0, sea.waveScale);
      if (environment) {
        u.uHorizon.value.copy(environment.horizonColor);
        u.uSunColor.value.copy(environment.sunColor);
        u.uLightDirection.value.copy(environment.lightDirection);
        u.uDaylight.value = environment.daylight;
        const dir = environment.windRippleDirection;
        if (dir) u.uWindRipples.value.set(dir.x, dir.y, (environment.surfaceWindSpeed ?? 0) / 13);
        u.uReflection.value = environment.reflectionStrength;
        u.uFogDensity.value = environment.airFogDensity ?? environment.fogDensity;
        u.uSeaFog.value = environment.seaFog ?? 0;
        u.uFogColor.value.copy(environment.fogColor);
        u.uHurricane.value = clamp01(environment.hurricane ?? 0, 0, 1);
        if (u.uHurricane.value > .001) {
          const dir = environment.waveDirection;
          u.uStormSwell.value.set(Math.cos(dir), Math.sin(dir), ...hurricaneSwellPhase(environment.spectralTime));
        }
      }
      const spectralTime = environment?.spectralTime ?? waveTime;
      foamEpoch ??= Math.floor(spectralTime / 4096) * 4096;
      u.uFoamClock.value = spectralTime - foamEpoch;
      u.uSurfaceClock.value = waveTime;
      u.uWaveScale.value = scale;
      if (raft) u.uRaft.value.set(raft.x, raft.z);
      u.uFoam.value = foam;
      u.uChop.value = chop;
      spray.update(chop, 1 - u.uDaylight.value);
      if (camera) {
        camera.getWorldPosition(center);
        mesh.position.x = center.x;
        mesh.position.z = center.z;
      }
      dtSinceUpdate += Math.max(0, dt);
      const delta = waveTime - prevTime;
      const direction = THREE.MathUtils.radToDeg(environment?.waveDirection ?? 0);
      const directionChanged = direction !== prevDirection;
      const shapeChanged = directionChanged || Math.abs(scale - prevScale) > 0.0001 || Math.abs(chop - prevChop) > 0.0001;
      if ((delta === 0 && !shapeChanged) || (delta > 0 && delta < 1/32)) return;

      // Stable seeded wind/swell spectrum: rising sea shifts the peak and widens whitecap coverage.
      const severity = THREE.MathUtils.smoothstep(scale, 0.14, 6.1);
      if (Math.abs(severity - prevSpectrum) > 0.0001) {
        params.windSpeed = mix(5.5, 10.4, severity);
        params.fetchKm = mix(70, 230, severity);
        params.windSwell = mix(0.38, 0.18, severity);
        params.swellScale = mix(0.45, 0.80, severity);
        params.swellDirection = mix(-15, -84, THREE.MathUtils.smoothstep(scale, 1.27, 6.1));
        params.swellWindSpeed = mix(6.0, 8.0, severity);
        params.swellFetchKm = mix(450, 760, severity);
        sim.dirty = true;
        prevSpectrum = severity;
      }
      if (directionChanged) {
        params.windDirection = 20 + direction;
        sim.dirty = true;
        prevDirection = direction;
      }
      params.waveGain = (scale * 0.24) / (1 + Math.max(0, scale - 1) * 0.46);
      params.choppiness = mix(0.58, 1.18, chop);
      params.foamRecovery = mix(1.08, 0.46, foam);
      const frameDt = Math.min(dtSinceUpdate, 0.12);
      const time = ((spectralTime % 300) + 300) % 300;
      sim.time = (time + 300 - frameDt) % 300;
      withRenderState(() => sim.update(frameDt));
      u.uDisp0.value = sim.displacement[0];
      u.uDisp1.value = sim.displacement[1];
      u.uDisp2.value = sim.displacement[2];
      u.uSlope0.value = sim.slope[0];
      u.uSlope1.value = sim.slope[1];
      u.uSlope2.value = sim.slope[2];
      u.uSlope3.value = sim.slope[3];
      prevScale = scale;
      prevChop = chop;
      prevTime = waveTime;
      dtSinceUpdate = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      optics?.dispose();
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
      spray.dispose();
      sim.dispose();
    },
  };
}
