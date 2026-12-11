import * as THREE from 'three';
import { PlasticHookVisuals } from './plastic-hook-visuals.js';
import type { RaftBuildPreviewModel } from './raft-build-preview.js';
import {
  createStarterShipConstruct,
  DEFAULT_USER_SETTINGS,
  DEFAULT_AVATAR_DNA,
  GAME_CONFIG,
  getRaftSpawnPoint,
  findClearRaftStand,
  getInitialRaftSpawnPoint,
  getRoomTimeMs,
  getSnapshotWorldTimeMs,
  getSnapshotDayOffsetSec,
  getSnapshotSeasonEpochSec,
  getWaveHeight,
  isPositionOverRaft,
  normalizeGraphicsBrightness,
  normalizeGraphicsRenderScale,
  PIXEL_RATIO_CAP,
  resolveGraphicsProfile,
  RUNNING_ROOM_CLOCK,
  sampleOceanCurrent,
  getOceanTimeSec,
  type AvatarDNA,
  type ConstructData,
  type FlotsamBody,
  type FlotsamObserver,
  type GraphicsAdvancedOverrides,
  type GraphicsQuality,
  type LightingOverrides,
  type ResolvedGraphicsProfile,
  type SeaState,
  type PlayerMovePayload,
  type RoomClockState,
  type RaftMotion,
  type UserSettings,
  type WorldDropData,
  type WorldSnapshot,
} from '@drift/shared';
import { CameraRig } from './camera-rig.js';
import { DebugCamera, type DebugDragMode } from './debug-camera.js';
import { getSceneExposure, SCENE_TONE } from './scene-exposure.js';
import { createAtmosphereUniforms, syncAtmosphereWeather, volumetricFogSteps,
  type AtmosphereViewUniforms } from './atmosphere-scattering.js';
import { DynamicSkyIbl } from './dynamic-sky-ibl.js';
import { DropsRenderer } from './drops-renderer.js';
import { FirstPersonBody } from './first-person-body.js';
import type { StudioGripAngle } from './first-person-grip.js';
import type { BodyHandAction } from './body-hand-motion.js';
import { PickupOutline } from './pickup-outline.js';
import { FlotsamAmbience } from './flotsam-ambience.js';
import { FlotsamSpawnOverlay, type FlotsamSpawnPreview } from './flotsam-spawn-overlay.js';
import { OceanAtmosphere, type OceanPreviewControls } from './ocean-atmosphere.js';
import { OceanRenderer } from './ocean-renderer.js';
import type { TerrainTestMode } from './player-animation.js';
import { StudioTerrainStage } from './studio-terrain-stage.js';
import {
  getAvatarRightHandFrame,
  applyAvatarDNA,
  createStylizedPlayerMesh,
  disposePlayerMesh,
  getPlayerAnimDebug,
  setPlayerHeldItem,
  updatePlayerLocomotionAnimation,
  type AnimDebugSnapshot,
  type PreviewActionId,
} from './player-asset.js';
import { FirstPersonController, type LocalPlayerHudState } from './player-controller.js';
import { RAFT_DECK_TOP_Y, RaftRenderer } from './raft-renderer.js';
import { RemotePlayerManager, type RoomPlayerVisual } from './remote-players.js';
import { SkyDome } from './sky-dome.js';
import { OceanContactEffects } from './ocean-contact-effects.js';
import type { OceanDemoDrop } from './ocean-demo-drops.js';
import { RenderedWaterSampler } from './rendered-water-sampler.js';
import { UnderwaterPass } from './underwater-pass.js';
import { WeatherEffects } from './weather-effects.js';
import { StormLightning } from './storm-lightning.js';
import { createFftWater } from './spectral-water/index.js';
import { SolarGlare } from './solar-glare.js';
import { CasterShadows } from './caster-shadows.js';
import { FlagThroughWater } from './flag-through-water.js';
import { CLOUD_SHADOW_SAMPLE_GLSL } from './cloud-shadows.js';
import { ScreenGi } from './screen-gi.js';
import type { OpaqueWaterCapture } from './water-optics-pass.js';

export type { AnimDebugSnapshot, PreviewActionId, RoomPlayerVisual, TerrainTestMode };
export type SceneMode = 'menu' | 'studio' | 'room';

export interface GraphicsApplyOptions {
  advanced?: GraphicsAdvancedOverrides;
  brightness?: number;
  renderScale?: number;
  lighting?: LightingOverrides;
  fov: number;
  quality: GraphicsQuality;
}

export interface StudioPreviewConfig {
  action: PreviewActionId;
  terrainMode: TerrainTestMode;
  speed: number;
  paused: boolean;
  heldItemId: string | null;
  gripAngle?: StudioGripAngle | null;
  orbitYaw: number;
  orbitPitch: number;
  orbitDistance: number;
}

/** Advanced ocean surface, also used to switch renderers in the comparison preview. */
interface OceanExperiment {
  mesh?: THREE.Object3D;
  update?(dt: number, time: number, sea: SeaState, environment: OceanAtmosphere, camera: THREE.Camera, raft: THREE.Vector3): void;
  renderOpaque?(scene: THREE.Scene, camera: THREE.Camera, omit: readonly THREE.Object3D[]): OpaqueWaterCapture | undefined;
  setCurrent?(x: number, z: number): void;
  setImpacts?(sources: readonly THREE.Vector4[]): void;
  dispose(): void;
}
type OceanExperimentFactory = (
  original: OceanRenderer, renderer: THREE.WebGLRenderer,
) => OceanExperiment;

const SKY_FOG_COLOR_HEX = 0xbfe7f5;
const SKY_FOG_DENSITY = 0.0048;
const SKY_BG_COLOR_HEX = 0x9bd7f0;
const NEAR_WATERLINE = .15;
const WET_LENS_DURATION = .60;

function clampFov(fov: number): number {
  return Math.max(45, Math.min(110, fov));
}

export class DriftSceneManager {
  private readonly container: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly hookVisuals: PlasticHookVisuals;
  private hookChargeSince: number | null = null;
  private hookChargeDuration = 1100;
  private readonly hookRopeOrigin = (userId: string, out: THREE.Vector3, direction?: THREE.Vector3) => userId === this.localUserId
    ? this.firstPersonBody.getHookRopeOrigin(out, direction) : this.remotePlayers.getHookRopeOrigin(userId, out, direction);
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;

  private readonly cameraRig = new CameraRig();
  private readonly atmosphere = new OceanAtmosphere();
  private readonly atmosphereUniforms = createAtmosphereUniforms(this.atmosphere);
  private readonly atmosphereViewUniforms: AtmosphereViewUniforms;
  private readonly dynamicSkyIbl: DynamicSkyIbl;
  private readonly controller: FirstPersonController;
  private readonly firstPersonBody: FirstPersonBody;
  private readonly remotePlayers: RemotePlayerManager;
  private readonly dropsRenderer: DropsRenderer;
  private readonly skyDome: SkyDome;
  private readonly oceanRenderer: OceanRenderer;
  private readonly contactEffects: OceanContactEffects;
  private readonly weatherEffects = new WeatherEffects();
  private readonly stormLightning = new StormLightning();
  private readonly skipInRefraction: readonly THREE.Object3D[];
  private underwater = false;
  private underwaterPass: UnderwaterPass | null = null;
  private renderedWater: RenderedWaterSampler | null = null;
  private readonly sampleDebrisWater = (x: number, z: number): number => {
    const time = this.atmosphere.waveTime;
    return this.renderedWater?.sample(x, z, time) ?? getWaveHeight(x, z, time, this.atmosphere.sea.waveScale);
  };
  private readonly localWaterNormal = new THREE.Vector3(0, 1, 0);
  private hasDived = false;
  private wetLensRemaining = 0;
  private splashCloseup = false;
  private activeOceanMode: ResolvedGraphicsProfile['oceanMode'] = 'smooth_analytic';
  private capturesOpaqueWater = false;
  private activeWaterOptics = false;
  private contactDrops: readonly WorldDropData[] = [];
  private oceanExperiment: OceanExperiment | null = null;
  private oceanProbe: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> | null = null;
  private readonly raftRenderer: RaftRenderer;
  private readonly flotsamAmbience: FlotsamAmbience;
  private readonly flotsamSpawnOverlay = new FlotsamSpawnOverlay();
  private flotsamSpawnPreview: FlotsamSpawnPreview | null = null;
  private flotsamRoomBodies: readonly FlotsamBody[] = [];
  private readonly pickupOutline = new PickupOutline();

  private readonly solarGlare: SolarGlare;
  private readonly casterShadows: CasterShadows;
  private readonly flagThroughWater = new FlagThroughWater();
  private readonly screenGi: ScreenGi;
  private readonly glareOccluders: THREE.Object3D[];
  private graphics: ResolvedGraphicsProfile;
  private graphicsOverrides: GraphicsAdvancedOverrides;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;

  private readonly skyFogColor = new THREE.Color(SKY_FOG_COLOR_HEX);
  private readonly skyBgColor = new THREE.Color(SKY_BG_COLOR_HEX);
  private readonly studioFocusWorld = new THREE.Vector3();
  private readonly studioGripUp = new THREE.Vector3();
  private readonly studioGripRight = new THREE.Vector3();
  private readonly studioGripEye = new THREE.Vector3();
  private readonly menuFocusWorld = new THREE.Vector3();

  private readonly starterConstruct: ConstructData;
  private roomConstruct: ConstructData | null = null;
  private menuWorld: WorldSnapshot | null = null;
  private menuWorldTimeMs: number | null = null;
  private menuDayOffsetSec = 0;
  private menuSeasonEpochSec: number | undefined;
  private menuAvatarDna = DEFAULT_AVATAR_DNA;
  private roomPlayersData: RoomPlayerVisual[] = [];
  private localUserId: string | null = null;
  private hasInitialLocalPose = false;
  private desiredInputEnabled = false;

  private readonly menuPlayer: THREE.Group;
  private readonly studioTerrainStage = new StudioTerrainStage();
  private studioConfig: StudioPreviewConfig = {
    action: 'idle',
    terrainMode: 'flat',
    speed: 1,
    paused: false,
    heldItemId: null,
    orbitYaw: 0.62,
    orbitPitch: 0.14,
    orbitDistance: 2.85,
  };
  private studioAnimTimeSec = 0;
  private pendingStudioStepSec = 0;
  private onAnimDebugCb: ((debug: AnimDebugSnapshot) => void) | null = null;
  private lastAnimDebugEmitMs = 0;

  private mode: SceneMode = 'menu';
  private quality: GraphicsQuality;
  private renderScale: number = DEFAULT_USER_SETTINGS.graphics.renderScale;
  private brightness: number;
  private previewNightBrightnessFloor: number | null = null;
  private disposed = false;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private worldClock: RoomClockState = RUNNING_ROOM_CLOCK;
  private frozenSceneNeedsDraw = false;
  private restoreRoomViewAfterDebug = false;
  private readonly frozenCameraPosition = new THREE.Vector3();
  private frozenBodyVisible = false;
  private readonly frozenCameraRotation = new THREE.Quaternion();
  private lastHudEmitMs = 0;
  private onHudUpdateCb: ((hud: LocalPlayerHudState & { eyeHeight: number }) => void) | null = null;
  private onFocusedDropChangeCb: ((drop: WorldDropData | null) => void) | null = null;
  private lastFocusedDropId: string | null = null;
  private lastFocusedDropCount: number | null = null;
  private hasPrevLocalPos = false;
  private prevLocalX = 0;
  private prevLocalY = 0;
  private prevLocalZ = 0;

  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly onWindowResizeBound: () => void;

  public constructor(container: HTMLElement, options?: Partial<GraphicsApplyOptions>) {
    this.container = container;
    this.quality = options?.quality ?? DEFAULT_USER_SETTINGS.graphics.quality;
    this.graphicsOverrides = { ...options?.lighting, ...options?.advanced };
    this.graphics = resolveGraphicsProfile(this.quality, this.graphicsOverrides);
    this.brightness = normalizeGraphicsBrightness(options?.brightness);
    this.renderScale = normalizeGraphicsRenderScale(options?.renderScale);
    const initialFov = clampFov(options?.fov ?? DEFAULT_USER_SETTINGS.graphics.fov);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.scene = new THREE.Scene();
    this.hookVisuals = new PlasticHookVisuals(this.scene);
    this.scene.background = this.skyBgColor.clone();
    this.scene.fog = new THREE.FogExp2(SKY_FOG_COLOR_HEX, SKY_FOG_DENSITY);

    this.camera = new THREE.PerspectiveCamera(initialFov, width / height, 0.1, 420);
    this.cameraRig.syncInitial(this.camera);
    this.scene.add(this.camera);

    this.firstPersonBody = new FirstPersonBody(this.camera);
    this.scene.add(this.firstPersonBody.group);

    this.renderer = new THREE.WebGLRenderer({
      stencil: true,
      antialias: this.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.screenGi = new ScreenGi(this.renderer);
    this.renderer.localClippingEnabled = true;
    this.renderer.setSize(width, height, false);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_CAP[this.quality]) * this.renderScale,
    );
    this.updateExposure();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    // Interpolate depth comparisons across texels rather than displaying the shadow grid.
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.controller = new FirstPersonController(
      this.renderer.domElement,
      this.camera,
      DEFAULT_USER_SETTINGS,
    );

    this.skyDome = new SkyDome(this.atmosphereUniforms);
    this.atmosphereViewUniforms = { ...this.atmosphereUniforms, ...this.skyDome.cloudShadows.uniforms };
    this.dynamicSkyIbl = new DynamicSkyIbl(this.renderer, this.scene, this.atmosphereUniforms);
    this.solarGlare = new SolarGlare({ uniforms: this.skyDome.cloudShadows.uniforms, glsl: CLOUD_SHADOW_SAMPLE_GLSL });
    this.scene.add(this.skyDome.group, this.solarGlare.mesh);
    this.weatherEffects.setAtmosphereUniforms(this.atmosphereViewUniforms);

    this.hemiLight = new THREE.HemisphereLight(0x8fd3ff, 0x1d5a73, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4dc, 1.9);
    this.sunLight.position.copy(this.skyDome.sunDirection).multiplyScalar(32);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -14;
    this.sunLight.shadow.camera.right = 14;
    this.sunLight.shadow.camera.top = 14;
    this.sunLight.shadow.camera.bottom = -14;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight, this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0x9bdcff, 0.38);
    this.fillLight.position.set(-18, 12, 20);
    this.scene.add(this.fillLight);

    this.oceanRenderer = new OceanRenderer({
      quality: this.quality,
      sunDirection: this.skyDome.sunDirection,
      fogColor: this.skyFogColor,
      maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy(),
      atmosphere: this.atmosphereViewUniforms,
    });
    this.flotsamSpawnOverlay.bind(this.oceanRenderer.mesh.material);
    this.flagThroughWater.attach(this.oceanRenderer.mesh);
    this.scene.add(this.oceanRenderer.mesh);

    this.raftRenderer = new RaftRenderer();
    this.scene.add(this.raftRenderer.group);
    this.contactEffects = new OceanContactEffects(this.quality);
    this.scene.add(this.contactEffects.group, this.weatherEffects.rain, this.weatherEffects.impacts.mesh, this.stormLightning.group);
    this.skipInRefraction = [this.skyDome.group, this.solarGlare.mesh, this.contactEffects.splashGeometry,
      this.weatherEffects.rain, this.weatherEffects.impacts.mesh, this.stormLightning.group,
      this.raftRenderer.buildPreviewOverlay, this.pickupOutline.mesh];
    this.weatherEffects.addCloudShadowsTo(this.scene);
    this.remotePlayers = new RemotePlayerManager(this.scene, this.raftRenderer.playerMountGroup);
    this.dropsRenderer = new DropsRenderer(this.scene, this.raftRenderer.playerMountGroup);

    this.flotsamAmbience = new FlotsamAmbience();
    this.scene.add(this.flotsamAmbience.group);

    this.starterConstruct = createStarterShipConstruct();
    this.raftRenderer.setConstruct(this.starterConstruct);

    this.menuPlayer = createStylizedPlayerMesh({
      username: 'navigator',
      heldItemId: null,
    });
    this.menuPlayer.position.copy(findClearRaftStand(this.starterConstruct) ?? { x: 0, y: RAFT_DECK_TOP_Y, z: 0 });
    this.menuPlayer.rotation.y = 0.52;
    this.raftRenderer.playerMountGroup.add(this.menuPlayer);

    // 动作预览室专用 1:1 位移同步滚动楼梯/斜坡/甲板校准台
    this.studioTerrainStage.root.position.copy(this.menuPlayer.position);
    this.studioTerrainStage.root.rotation.copy(this.menuPlayer.rotation);
    this.scene.add(this.studioTerrainStage.root);
    this.glareOccluders = [this.raftRenderer.group, this.studioTerrainStage.root];
    this.casterShadows = new CasterShadows(this.renderer, this.scene, this.sunLight,
      this.glareOccluders, [this.raftRenderer.playerMountGroup]);
    this.applyGraphicsProfile();

    this.onWindowResizeBound = () => this.handleResize();
    window.addEventListener('resize', this.onWindowResizeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }

    this.applyModeVisuals();
    this.syncOceanQuality();
    this.startLoop();
    // Leave the first visible frame alone; shader/target setup should not wait for the first dive.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (this.disposed || this.underwaterPass) return;
      this.underwaterPass = new UnderwaterPass(this.renderer);
      this.underwaterPass.warm(this.scene, this.camera, this.oceanExperiment?.mesh ?? this.oceanRenderer.mesh);
    }));
  }

  public setEnvironmentSeed(seed: number): void {
    if (this.atmosphere.seed === seed) return;
    this.atmosphere.seed = seed;
    this.atmosphere.resetTransition();
    this.frozenSceneNeedsDraw = true;
  }

  private syncOceanQuality(): void {
    const mode = this.renderer.extensions.has('EXT_color_buffer_float') ? this.graphics.oceanMode : 'smooth_analytic';
    const optics = mode !== 'smooth_analytic' && this.graphics.waterOptics;
    const capture = mode !== 'smooth_analytic' && (optics || this.graphics.indirect);
    if (mode === this.activeOceanMode && optics === this.activeWaterOptics && capture === this.capturesOpaqueWater) return;
    if (this.worldClock.pausedAtMs !== null) this.restoreRoomViewAfterDebug = true;
    this.activeOceanMode = mode;
    this.activeWaterOptics = optics;
    this.capturesOpaqueWater = capture;
    this.replaceOceanSurface(mode === 'smooth_analytic' ? null : (_ocean, renderer) => {
      const surface = createFftWater(renderer, optics, mode === 'fft_medium' ? 'medium' : 'high', capture, this.atmosphereViewUniforms);
      if (surface.mesh.material instanceof THREE.ShaderMaterial) this.flotsamSpawnOverlay.bind(surface.mesh.material);
      return surface;
    });
  }

  private replaceOceanSurface(factory: OceanExperimentFactory | null): void {
    if (this.oceanExperiment?.mesh) this.scene.remove(this.oceanExperiment.mesh);
    this.oceanExperiment?.dispose();
    this.oceanExperiment = null;
    this.contactEffects.setRippleSurfaceMode(false);
    this.oceanRenderer.mesh.visible = true;
    if (!factory) {
      this.updateStudioTerrainVisibility();
      return;
    }
    const experiment = factory(this.oceanRenderer, this.renderer);
    this.oceanExperiment = experiment;
    this.contactEffects.setRippleSurfaceMode(Boolean(experiment.setImpacts));
    if (experiment.mesh) {
      this.flagThroughWater.attach(experiment.mesh);
      this.scene.add(experiment.mesh);
      this.oceanRenderer.mesh.visible = false;
    }
    this.updateStudioTerrainVisibility();
  }

  public setOceanProbe(enabled: boolean): void {
    if (enabled && !this.atmosphere.preview) return;
    if (enabled && !this.oceanProbe) {
      const geometry = new THREE.BoxGeometry(.27, .32, .27);
      const material = new THREE.MeshStandardMaterial({ roughness: .58 });
      const probe = new THREE.InstancedMesh(geometry, material, 21);
      const transform = new THREE.Matrix4();
      for (let i = 0; i < 21; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        transform.makeTranslation(3.5 + (col - 1) * .9, .95 - row * .33, 3.65);
        probe.setMatrixAt(i, transform);
        probe.setColorAt(i, new THREE.Color((i + row) % 2 ? 0xecce92 : 0xBD643B));
      }
      probe.instanceMatrix.needsUpdate = true;
      this.oceanProbe = probe;
      this.scene.add(probe);
    }
    if (this.oceanProbe) this.oceanProbe.visible = enabled;
  }

  public setFlotsamSpawnPreview(next: FlotsamSpawnPreview | null): void {
    const previous = this.flotsamSpawnPreview;
    this.flotsamSpawnPreview = this.atmosphere.preview && next?.enabled ? next : null;
    if (!this.flotsamSpawnPreview) this.flotsamSpawnOverlay.hide();
    const fly = this.flotsamSpawnPreview?.flight ?? false;
    if (fly === Boolean(previous?.flight)) return;
    this.resetDebugCamera();
    if (!fly) return;
    const ship = this.raftRenderer.getCurrentConstruct();
    const player = this.mode === 'room' ? this.controller.getNetworkPose(ship) : null;
    const start = player ?? (ship ? getRaftSpawnPoint(ship) : this.raftRenderer.group.position);
    this.camera.position.set(start.x, start.y + GAME_CONFIG.PLAYER_EYE_HEIGHT, start.z);
    this.camera.rotation.set(-.23, player?.yaw ?? -.65, 0, 'YXZ');
    this.camera.getWorldDirection(this.debugViewRay);
    this.debugFocusPoint.copy(this.camera.position).add(this.debugViewRay);
    this.debugCamera.frame(this.camera, this.debugFocusPoint, 1);
  }

  private updateFlotsamSpawnPreview(nowMs: number): void {
    const preview = this.flotsamSpawnPreview;
    if (!preview) return;
    const ship = this.raftRenderer.getCurrentConstruct();
    const observers: FlotsamObserver[] = [];
    if (this.mode === 'room') for (const player of this.roomPlayersData) {
      const { x, y, z, yaw, pitch } = player;
      if (x !== undefined && y !== undefined && z !== undefined && yaw !== undefined && pitch !== undefined)
        observers.push({ x, y, z, yaw, pitch });
    }
    this.flotsamSpawnOverlay.update(nowMs, preview.radius, this.camera, ship ? [ship] : [], observers,
      this.flotsamRoomBodies, this.contactDrops);
  }

  public demoOceanSplash(drop: OceanDemoDrop): void {
    if (!this.atmosphere.preview) return;
    const { x, z } = this.raftRenderer.group.position;
    this.contactEffects.spawnDemoDrop(x + 3.15, z + 2.55, drop, this.atmosphere.seed);
  }

  public setSplashCloseup(enabled: boolean): void {
    if (enabled !== this.splashCloseup) this.resetDebugCamera();
    this.splashCloseup = enabled;
  }

  private readonly debugCamera = new DebugCamera();
  private readonly debugViewRay = new THREE.Vector3();
  private readonly debugFocusPoint = new THREE.Vector3();

  private getDebugFocusDistance(): number {
    if (this.debugCamera.active) return 0;
    const camera = this.camera;
    if (this.mode === 'studio') return camera.position.distanceTo(this.studioFocusWorld);
    if (this.splashCloseup || this.mode === 'menu') return camera.position.distanceTo(this.debugFocusPoint);

    const { x, y, z } = camera.position;
    const sky = this.atmosphere;
    camera.getWorldDirection(this.debugViewRay);
    const baseline = getWaveHeight(x, z, sky.waveTime, sky.sea.waveScale) - y;
    const depth = baseline / this.debugViewRay.y;
    // The sea anchors a downward view. At the horizon use a comfortable local pivot.
    return depth >= 1.5 && depth <= 32 ? depth : 9;
  }

  public setDebugCameraKey(code: string, down: boolean): void { this.debugCamera.key(code, down); }
  public releaseDebugCameraKeys(): void { this.debugCamera.releaseKeys(); }
  public resetDebugCamera(): void { this.debugCamera.reset(); }

  public frameDebugCamera(): void {
    const camera = this.camera;
    if (this.mode === 'studio') {
      this.menuPlayer.updateWorldMatrix(true, false);
      const target = this.debugFocusPoint.set(0, 1.02, 0).applyMatrix4(this.menuPlayer.matrixWorld);
      this.debugCamera.frame(camera, target, this.studioConfig.orbitDistance);
      return;
    }
    const target = this.raftRenderer.group.localToWorld(this.raftRenderer.getLocalBoundsCenter(this.debugFocusPoint));
    const fov = THREE.MathUtils.degToRad(camera.getEffectiveFOV()) * .5;
    const halfAngle = Math.min(fov, Math.atan(Math.tan(fov) * camera.aspect));
    this.debugCamera.frame(camera, target, 1.15 * this.raftRenderer.getBoundingRadius() / Math.sin(halfAngle));
  }

  public dragDebugCamera(mode: DebugDragMode, dx: number, dy: number, height: number, shift: boolean): void {
    this.debugCamera.drag(this.camera, this.getDebugFocusDistance(), mode, dx, dy, height, shift);
  }

  public scrollDebugCamera(pixels: number, flying: boolean, x: number, y: number): void {
    this.debugCamera.scroll(this.camera, this.getDebugFocusDistance(), pixels, flying, x, y);
  }

  public setWorldClock(clock: RoomClockState | null): void {
    if (this.worldClock.pausedAtMs === null && clock?.pausedAtMs != null) {
      this.frozenCameraPosition.copy(this.camera.position);
      this.frozenCameraRotation.copy(this.camera.quaternion);
      this.frozenBodyVisible = this.firstPersonBody.group.visible;
    }
    this.worldClock = clock ?? RUNNING_ROOM_CLOCK;
    this.frozenSceneNeedsDraw = true;
  }

  public setOceanPreview(controls: OceanPreviewControls | null): void {
    if (!controls && this.atmosphere.preview) {
      this.resetDebugCamera();
      this.contactEffects.clearDemoDrop();
      this.restoreRoomViewAfterDebug = true;
      this.atmosphere.resetTransition();
    }
    this.atmosphere.preview = controls;
  }

  private aimAtWaterline(): void {
    const { x, y, z } = this.raftRenderer.group.position;
    this.camera.position.set(x + 6.55, y + 2.10, z + 5.42);
    this.debugFocusPoint.set(x + 3.15, y + 0.52, z + 2.55);
    this.camera.lookAt(this.debugFocusPoint);
  }

  public setMode(mode: SceneMode): void {
    if (this.mode === mode) return;
    this.resetDebugCamera();
    this.mode = mode;
    this.atmosphere.resetTransition();
    this.frozenSceneNeedsDraw = true;
    this.hasDived = false;
    this.wetLensRemaining = 0;
    this.applyModeVisuals();
  }

  public setMenuWorld(snapshot: WorldSnapshot | null): void {
    if (this.menuWorld === snapshot) return;
    const newRaft = this.menuWorld?.worldId !== snapshot?.worldId ||
      this.menuWorld?.constructs[0] !== snapshot?.constructs[0];
    this.menuWorld = snapshot;
    this.menuWorldTimeMs = snapshot ? getSnapshotWorldTimeMs(snapshot) : null;
    this.menuDayOffsetSec = snapshot ? getSnapshotDayOffsetSec(snapshot) : 0;
    this.menuSeasonEpochSec = snapshot ? getSnapshotSeasonEpochSec(snapshot) : undefined;
    this.setPreviewNightBrightnessFloor(snapshot ? 1.35 : null);
    if (this.mode === 'menu') this.applyMenuWorld(newRaft);
  }

  private getMenuSavePlayer() {
    const players = this.menuWorld?.players;
    if (!players) return undefined;
    return (this.localUserId ? players[this.localUserId] : undefined) ?? Object.values(players)[0];
  }

  private applyMenuWorld(snapCamera = false): void {
    const saved = this.menuWorld;
    const construct = saved?.constructs[0] ?? this.starterConstruct;
    this.raftRenderer.setConstruct(construct);
    if (snapCamera) {
      // Seed the camera before the first atmosphere/ocean update at the saved location.
      this.raftRenderer.getLocalBoundsCenter(this.menuFocusWorld);
      this.menuFocusWorld.applyAxisAngle(this.camera.up, construct.yaw).add(construct.origin);
      this.cameraRig.updateSavedWorld(this.camera, this.menuFocusWorld, this.raftRenderer.getBoundingRadius(), 0, this.elapsedSec, true);
    }
    this.atmosphere.seed = saved?.worldSeed ?? 0;
    this.atmosphere.resetTransition();
    const player = this.getMenuSavePlayer();
    applyAvatarDNA(this.menuPlayer, player?.avatarDna ?? this.menuAvatarDna);
    const stand = findClearRaftStand(construct, player?.position);
    this.menuPlayer.visible = stand !== null;
    if (stand) this.menuPlayer.position.copy(stand);
    // Saved gameplay facing stays untouched; the menu has its own portrait pose.
    this.menuPlayer.rotation.y = 0.52;
  }

  public setMenuAvatarDNA(dna: AvatarDNA): void {
    this.menuAvatarDna = dna;
    if (this.mode !== 'menu' || !this.getMenuSavePlayer()?.avatarDna) {
      applyAvatarDNA(this.menuPlayer, dna);
    }
    this.firstPersonBody.applyDNA(dna);
  }

  public setStudioConfig(config: StudioPreviewConfig): void {
    const old = this.studioConfig;
    if (old.orbitYaw !== config.orbitYaw || old.orbitPitch !== config.orbitPitch ||
        old.orbitDistance !== config.orbitDistance || old.gripAngle !== config.gripAngle) this.resetDebugCamera();
    this.studioConfig = config;
    if (this.mode === 'studio') {
      setPlayerHeldItem(this.menuPlayer, config.heldItemId);
      this.updateStudioTerrainVisibility();
    }
  }

  public stepStudioFrame(stepSec = 0.05): void {
    this.pendingStudioStepSec += Math.max(0.01, stepSec);
  }

  public setOnAnimDebug(cb: ((debug: AnimDebugSnapshot) => void) | null): void {
    this.onAnimDebugCb = cb;
  }

  private lastRaftMotion: RaftMotion | null = null;
  private displayedRaftMotion: RaftMotion | null = null;
  private raftMotionReceivedAt = 0;
  private readonly localRaftVelocity = { x: 0, z: 0 };

  public setRaftMotion(next: RaftMotion | null): void {
    const now = performance.now();
    const previous = this.lastRaftMotion;
    const elapsed = (now - this.raftMotionReceivedAt) * .001;
    if (previous && next && elapsed > 0 && elapsed < .25) {
      const sampleDt = Math.max(1 / GAME_CONFIG.SERVER_TICK_RATE, elapsed);
      const blend = -Math.expm1(-16 * sampleDt);
      this.localRaftVelocity.x += ((next.x - previous.x) / sampleDt - this.localRaftVelocity.x) * blend;
      this.localRaftVelocity.z += ((next.z - previous.z) / sampleDt - this.localRaftVelocity.z) * blend;
    } else {
      this.localRaftVelocity.x = this.localRaftVelocity.z = 0;
    }
    this.raftMotionReceivedAt = now;
    this.lastRaftMotion = next;
    if (!next) { this.displayedRaftMotion = null; this.raftRenderer.setMotion(null); }
  }

  private advanceRaftMotion(dt: number, carryPlayer: boolean): void {
    const next = this.mode === 'room' ? this.lastRaftMotion : null;
    const prev = this.displayedRaftMotion;
    if (!next || performance.now() - this.raftMotionReceivedAt > 250) {
      this.localRaftVelocity.x = this.localRaftVelocity.z = 0;
    }
    if (prev && next && dt > 0 && (Math.abs(prev.x - next.x) + Math.abs(prev.z - next.z) +
      Math.abs(prev.heave - next.heave) + Math.abs(prev.pitch - next.pitch) + Math.abs(prev.roll - next.roll)) > 1e-6) {
      const blend = -Math.expm1(-16 * dt);
      const lerp = (a: number, b: number) => a + (b - a) * blend;
      this.displayedRaftMotion = {
        x: lerp(prev.x, next.x), z: lerp(prev.z, next.z), heave: lerp(prev.heave, next.heave),
        pitch: lerp(prev.pitch, next.pitch), roll: lerp(prev.roll, next.roll),
      };
      const dx = this.displayedRaftMotion.x - prev.x, dz = this.displayedRaftMotion.z - prev.z;
      if (carryPlayer && this.controller.carryWithRaft(dx, dz)) {
        this.prevLocalX += dx;
        this.prevLocalZ += dz;
      }
    } else if (!prev || !next) {
      this.displayedRaftMotion = next;
    }
    if (this.displayedRaftMotion !== prev) this.raftRenderer.setMotion(this.displayedRaftMotion);
  }

  public setBuildPreview(target: RaftBuildPreviewModel | null): void {
    this.raftRenderer.setBuildPreview(this.mode === 'room' ? target : null);
  }

  public setConstruct(construct: ConstructData | null): void {
    this.roomConstruct = construct;
    if (this.mode === 'room') {
      this.raftRenderer.setConstruct(this.roomConstruct ?? this.starterConstruct);
      this.raftRenderer.setMotion(this.displayedRaftMotion ?? this.lastRaftMotion);
      this.remotePlayers.sync(
        this.roomPlayersData,
        this.localUserId,
        this.raftRenderer.getCurrentConstruct(),
      );
    }
  }

  public setPlayers(players: RoomPlayerVisual[]): void {
    this.roomPlayersData = players.slice();
    if (this.mode === 'room') {
      this.remotePlayers.sync(
        this.roomPlayersData,
        this.localUserId,
        this.raftRenderer.getCurrentConstruct(),
      );
    }
  }

  public setLocalUserId(userId: string | null): void {
    if (this.localUserId === userId) return;
    this.localUserId = userId;
    if (this.mode === 'menu' && this.menuWorld) this.applyMenuWorld();
    if (this.mode === 'room') {
      this.remotePlayers.sync(
        this.roomPlayersData,
        this.localUserId,
        this.raftRenderer.getCurrentConstruct(),
      );
    }
  }

  public setInitialLocalPose(pose: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
  }): void {
    this.hasInitialLocalPose = true;
    this.hasPrevLocalPos = false;
    this.controller.setPose(pose);
  }

  public playLocalHandAction(action: BodyHandAction, onContact?: () => void): boolean {
    return this.mode === 'room' && this.worldClock.pausedAtMs === null && !this.localLifeBlocked &&
      this.controller.getHudState().posture !== 'swim' && this.firstPersonBody.playAction(action, onContact);
  }

  public setLocalHookCharge(since: number | null, duration: number): void {
    this.hookChargeSince = since;
    this.hookChargeDuration = duration;
  }

  public setLocalHeldItem(itemId: string | null, removed = false): void {
    this.firstPersonBody.setHeldItem(itemId, removed || this.mode !== 'room');
  }

  public applyUserSettings(settings: UserSettings): void {
    this.applyGraphics(settings.graphics);
    this.controller.applySettings(settings);
    this.stormLightning.setAudio(settings.audio);
  }

  public setInputEnabled(enabled: boolean): void {
    this.desiredInputEnabled = enabled;
    this.controller.setInputEnabled(this.mode === 'room' && enabled);
  }

  public requestPointerLock(): void {
    if (this.mode === 'room') {
      this.controller.requestPointerLock();
    }
  }

  public exitPointerLock(): void {
    this.controller.exitPointerLock();
  }

  public setOnPointerLockChange(cb: (locked: boolean) => void): void {
    this.controller.setOnPointerLockChange(cb);
  }

  public setOnHudUpdate(cb: (hud: LocalPlayerHudState & { eyeHeight: number }) => void): void {
    this.onHudUpdateCb = cb;
  }

  public setFlotsam(positions: readonly FlotsamBody[]): void {
    this.flotsamRoomBodies = positions;
    this.flotsamAmbience.setRoomPositions(positions);
  }

  public setWorldDrops(drops: WorldDropData[]): void {
    this.contactDrops = drops;
    this.dropsRenderer.syncDrops(drops);
  }

  public setOnFocusedDropChange(cb: (drop: WorldDropData | null) => void): void {
    this.onFocusedDropChangeCb = cb;
  }

  private localLifeBlocked = false;
  public setLocalLifeBlocked(blocked: boolean): void { this.localLifeBlocked = blocked; }
  public setLocalSurvivalWeakened(weakened: boolean): void { this.controller.setSurvivalWeakened(weakened); }

  public getLocalNetworkPose(): PlayerMovePayload | null {
    if (this.mode !== 'room') return null;
    const pose = this.controller.getNetworkPose(this.raftRenderer.getCurrentConstruct());
    // Developer freeflight is local only; its virtual eye never moves the server's protection zone.
    if (this.debugCamera.active) return pose;
    return { ...pose, fov: this.camera.getEffectiveFOV(), aspect: this.camera.aspect, eyeHeight: this.camera.position.y - pose.y };
  }

  public setPreviewNightBrightnessFloor(brightness: number | null): void {
    this.previewNightBrightnessFloor = brightness === null ? null : normalizeGraphicsBrightness(brightness);
    this.updateExposure();
    this.frozenSceneNeedsDraw = true;
  }

  private updateExposure(): void {
    const previewFloor = this.mode === 'menu' ? this.previewNightBrightnessFloor : null;
    this.renderer.toneMappingExposure = getSceneExposure(this.brightness, this.atmosphere.daylight, previewFloor, this.graphics.toneProfile);
  }

  private applyGraphicsProfile(): void {
    this.casterShadows.configure({ quality: this.quality, ...this.graphics });
    this.weatherEffects.setCloudShadowsEnabled(this.graphics.cloudShadows);
    this.skyDome.setIndirectLighting(this.graphics.indirect);
    this.skyDome.setCloudProfile(this.graphics.cloudQuality, this.graphics.cloudLayers);
    this.renderer.shadowMap.enabled = this.sunLight.castShadow;
    const tone = SCENE_TONE[this.graphics.toneProfile];
    const [red, green, blue] = tone.skyTint;
    this.renderer.toneMapping = tone.mapping;
    this.atmosphereUniforms.uDriftSkyTone.value.setRGB(red, green, blue);
    this.atmosphereUniforms.uDriftAtmosphereFog.value.z = this.graphics.aerialPerspective ? 1 : 0;
    this.atmosphereUniforms.uDriftAtmosphereFog.value.w = volumetricFogSteps(this.quality, this.graphics.volumetricFog);
    this.dynamicSkyIbl.configure(this.quality, this.graphics.skyIbl, this.graphics.toneProfile);
    this.updateExposure();
  }

  public applyGraphics(settings: GraphicsApplyOptions): void {
    if (this.disposed) return;
    this.frozenSceneNeedsDraw = true;
    if (settings.brightness !== undefined) {
      this.brightness = normalizeGraphicsBrightness(settings.brightness);
      this.updateExposure();
    }
    const fov = clampFov(settings.fov);
    if (fov !== this.camera.fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const oldScale = this.renderScale ?? DEFAULT_USER_SETTINGS.graphics.renderScale;
    const scale = settings.renderScale === undefined ? oldScale : normalizeGraphicsRenderScale(settings.renderScale);
    if (this.quality !== settings.quality || oldScale !== scale) {
      this.renderScale = scale;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PIXEL_RATIO_CAP[settings.quality]) * scale);
    }
    if (settings.advanced !== undefined || settings.lighting !== undefined) {
      this.graphicsOverrides = { ...settings.lighting, ...settings.advanced };
    }
    if (this.quality !== settings.quality) {
      if (this.worldClock.pausedAtMs !== null) this.restoreRoomViewAfterDebug = true;
      this.quality = settings.quality;
      this.oceanRenderer.setQuality(this.quality);
      this.contactEffects.setQuality(this.quality);
    }
    this.graphics = resolveGraphicsProfile(this.quality, this.graphicsOverrides);
    this.applyGraphicsProfile();
    this.syncOceanQuality();
  }

  private updateStudioTerrainVisibility(): void {
    const action = this.studioConfig.action;
    const stageVisible = this.mode === 'studio' && action !== 'swim_idle' && action !== 'swim_move';
    const mount = stageVisible ? this.scene : this.raftRenderer.playerMountGroup;
    if (this.menuPlayer.parent !== mount) mount.add(this.menuPlayer);
    this.raftRenderer.group.visible = !stageVisible;
    this.flotsamAmbience.group.visible = !stageVisible;
    this.oceanRenderer.mesh.visible = !stageVisible && !this.oceanExperiment?.mesh;
    if (this.oceanExperiment?.mesh) this.oceanExperiment.mesh.visible = !stageVisible;
    this.studioTerrainStage.root.visible = stageVisible;
  }

  private applyModeVisuals(): void {
    this.camera.up.set(0, 1, 0);
    this.hasPrevLocalPos = false;
    if (this.mode === 'menu' || this.mode === 'studio') {
      this.hookVisuals.update([], null, this.camera, 0, this.sampleDebrisWater);
      this.setRaftMotion(null);
      this.raftRenderer.setBuildPreview(null);
      this.controller.setInputEnabled(false);
      this.controller.exitPointerLock();
      this.underwater = false;
      if (this.mode === 'menu') {
        this.hasInitialLocalPose = false;
        this.applyMenuWorld(true);
        this.remotePlayers.clear();
        setPlayerHeldItem(this.menuPlayer, null);
        this.studioTerrainStage.update(false, 'flat', 0);
      } else {
        this.raftRenderer.setConstruct(this.roomConstruct ?? this.starterConstruct);
        this.raftRenderer.setMotion(null);
        this.menuPlayer.position.copy(this.studioTerrainStage.root.position);
        this.menuPlayer.rotation.y = 0.52;
        applyAvatarDNA(this.menuPlayer, this.menuAvatarDna);
        setPlayerHeldItem(this.menuPlayer, this.studioConfig.heldItemId);
      }
      this.firstPersonBody.group.visible = false;
      if (this.mode === 'studio') this.menuPlayer.visible = true;
      this.updateStudioTerrainVisibility();
      return;
    }

    this.menuPlayer.visible = false;
    this.studioTerrainStage.update(false, 'flat', 0);
    this.updateStudioTerrainVisibility();
    const construct = this.roomConstruct ?? this.starterConstruct;
    this.raftRenderer.setConstruct(construct);
    if (!this.hasInitialLocalPose) {
      const spawn = getInitialRaftSpawnPoint(construct);
      this.controller.setPose({ x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0 });
    }
    this.controller.setInputEnabled(this.desiredInputEnabled);
    this.remotePlayers.sync(this.roomPlayersData, this.localUserId, construct);
  }

  private handleResize(): void {
    if (this.disposed) return;
    this.frozenSceneNeedsDraw = true;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      if (this.disposed) return;
      const frameSec = Math.max(0, (nowMs - this.lastFrameMs) * 0.001);
      const dtSec = Math.min(0.05, Math.max(0.001, frameSec));
      this.lastFrameMs = nowMs;
      this.rafId = window.requestAnimationFrame(tick);
      const sky = this.atmosphere;
      const worldFrozen = this.mode === 'room' && this.worldClock.pausedAtMs !== null;
      const running = !worldFrozen || sky.preview !== null;
      const refresh = this.restoreRoomViewAfterDebug;
      if (!running && !refresh && !this.frozenSceneNeedsDraw && !this.dynamicSkyIbl.needsBake(nowMs)) return;
      this.frozenSceneNeedsDraw = false;
      this.restoreRoomViewAfterDebug = false;

      const worldTimeMs = getRoomTimeMs(this.worldClock, Date.now());
      if (running || refresh) {
        const step = running ? dtSec : 0;
        this.update(step, nowMs, worldTimeMs, worldFrozen);
        if ((sky.preview || this.mode === 'studio') && this.debugCamera.update(this.camera, this.getDebugFocusDistance(), dtSec, this.flotsamSpawnPreview?.flight)) {
          this.firstPersonBody.group.visible = false;
          const eye = this.camera.position;
          this.underwater = !!sky.preview && eye.y < getWaveHeight(eye.x, eye.z, sky.waveTime, sky.sea.waveScale);
        }
        this.updateFlotsamSpawnPreview(nowMs);
        const visualDt = sky.preview?.playing === false ? 0 : step;
        if (this.oceanProbe?.visible) {
          this.oceanProbe.position.x = this.raftRenderer.group.position.x;
          this.oceanProbe.position.z = this.raftRenderer.group.position.z;
        }
        const waterVisible = this.oceanRenderer.mesh.visible || this.oceanExperiment?.mesh?.visible === true;
        this.weatherEffects.update(visualDt, sky, this.camera, this.quality, this.underwater,
          this.sampleDebrisWater, waterVisible);
        this.stormLightning.update(visualDt, sky.sky.storm, sky.precipitation, this.camera, waterVisible && !this.underwater);
        // Ballistic preview props use elapsed time, not the capped animation step.
        // Bound a single stall and leave paused/hidden previews frozen.
        const demoDt = sky.preview?.playing && document.visibilityState === 'visible' ? Math.min(frameSec, .5) : 0;
        this.contactEffects.update(visualDt, sky.waveTime, sky.sea, this.camera, this.raftRenderer,
          this.contactDrops, sky.daylight, this.mode === 'room' ? this.sampleDebrisWater : undefined,
          this.flotsamAmbience.group, worldTimeMs, this.container.clientHeight, demoDt);
        const flow = sky.preview?.currentSpeed != null
          ? { x: sky.previewCurrent.x, z: sky.previewCurrent.y }
          : this.mode === 'room' && sky.sea.chop > .30
            ? sampleOceanCurrent(sky.seed, this.camera.position.x, this.camera.position.z,
              getOceanTimeSec(worldTimeMs) - (this.worldClock.seasonEpochSec ?? 0)) : null;
        if (this.oceanRenderer.mesh.visible) this.oceanRenderer.setCurrent(flow?.x ?? 0, flow?.z ?? 0);
        else this.oceanExperiment?.setCurrent?.(flow?.x ?? 0, flow?.z ?? 0);
        this.oceanExperiment?.setImpacts?.(this.contactEffects.rippleSources);
        this.oceanExperiment?.update?.(visualDt, sky.waveTime, sky.sea, sky, this.camera, this.raftRenderer.group.position);
        const rainNeedsSurface = this.weatherEffects.impacts.mesh.visible;
        if (rainNeedsSurface || (this.mode === 'room' && !worldFrozen)) {
          const eye = this.camera.position;
          const nearby = (p: { x: number; z: number }) =>
            Math.abs(p.x - eye.x) < 16 && Math.abs(p.z - eye.z) < 16;
          if (rainNeedsSurface || nearby(this.raftRenderer.group.position) ||
              this.flotsamAmbience.group.children.some((item) => item.visible && nearby(item.position)) ||
              this.contactDrops.some((drop) => drop.phase === 'floating' && nearby(drop))) {
            this.renderedWater ??= new RenderedWaterSampler(this.renderer);
            this.renderedWater.request(this.oceanExperiment?.mesh ?? this.oceanRenderer.mesh,
              eye.x, eye.z, sky.waveTime, nowMs * .001);
          }
        }
      } else {
        this.updateAtmosphere(0, worldTimeMs);
      }
      this.raftRenderer.updateBuildPreviewOcclusion(this.camera.position);
      this.dynamicSkyIbl.update(nowMs, sky.environmentIntensity);
      const ibl = this.scene.environment !== null;
      this.hemiLight.intensity = sky.hemiIntensity * (ibl ? .45 : 1);
      this.fillLight.intensity = sky.fillIntensity * (ibl ? .35 : 1);
      const surface = this.oceanExperiment;
      const shadow = this.renderer.shadowMap;
      const previousAutoUpdate = shadow.autoUpdate;
      try {
        const lighting = this.graphics;
        this.skyDome.updateCloudShadows(this.renderer, this.camera.position,
          lighting.cloudShadows || lighting.solarGlare || lighting.volumetricFog !== 'off', this.quality);
        this.flagThroughWater.update(this.camera.position, this.raftRenderer, this.sampleDebrisWater);
        const bounceQuality = lighting.indirect && surface?.renderOpaque
          ? (this.quality === 'high' || this.quality === 'ultra' ? 'high' : 'medium') : null;
        this.screenGi.prepare(this.scene, bounceQuality);
        if (surface?.renderOpaque) {
          const capture = surface.renderOpaque(this.scene, this.camera, this.skipInRefraction);
          if (bounceQuality && capture) this.screenGi.compute(capture, this.camera);
          // Opaque capture already rendered the same scene's shadow map.
          shadow.autoUpdate = false;
        }
        if (lighting.solarGlare) {
          this.scene.updateMatrixWorld();
          this.solarGlare.update(this.camera, {
            sunDirection: sky.sunDirection, sunColor: sky.sunColor,
            cloudTransmission: (1 - .94 * sky.stormCeiling) * (1 - .47 * sky.seaFog),
            underwater: this.underwater, dtSec, occluders: this.glareOccluders,
            sampleWaterHeight: this.oceanRenderer.mesh.visible || surface?.mesh?.visible ? this.sampleDebrisWater : undefined,
          });
        } else this.solarGlare.mesh.visible = false;
        this.renderView(running ? dtSec : 0);
      } finally {
        shadow.autoUpdate = previousAutoUpdate;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private renderView(dtSec: number): void {
    const sky = this.atmosphere;
    const roomView = (this.mode === 'room' && !(sky.preview && this.splashCloseup)) ||
      !!(sky.preview && this.debugCamera.active);
    const eye = this.camera.position;
    const depth = roomView ? getWaveHeight(eye.x, eye.z, sky.waveTime, sky.sea.waveScale) - eye.y : -.5;
    // Match the FFT shader's shared-height bias for the broad phase; the actual
    // lens mask reads the displaced mesh. Offshore that bias goes to zero.
    let renderDepth = depth;
    let waveAllowance = 0;
    if (roomView && this.oceanExperiment?.mesh) {
      const raft = this.raftRenderer.group.position;
      const offshore = THREE.MathUtils.smoothstep(Math.hypot(eye.x - raft.x, eye.z - raft.z), 2.5, 16);
      const seaLevel = GAME_CONFIG.SEA_LEVEL;
      renderDepth = seaLevel + (depth + eye.y - seaLevel) * .76 * (1 - offshore) - eye.y;
      waveAllowance = .16 + .55 * sky.sea.waveScale;
    } else if (roomView) {
      // The procedural mesh retains the shared waves and adds wind crests.
      waveAllowance = .05 + .40 * sky.sea.waveScale * sky.sea.chop;
    }
    // Short crossing crests are render-only; the actual lens mask still classifies the displaced mesh.
    const crossingAllowance = 1.06 * THREE.MathUtils.smoothstep(sky.sea.chop, .30, .94);
    const nearWaterline = roomView && Math.abs(renderDepth) < NEAR_WATERLINE + waveAllowance + crossingAllowance;

    if (depth > .12) {
      this.hasDived = true;
      this.wetLensRemaining = 0;
    } else if (depth < -.04 && this.hasDived) {
      this.hasDived = false;
      this.wetLensRemaining = WET_LENS_DURATION;
    }
    this.wetLensRemaining = depth < -.40 ? 0 : Math.max(0, this.wetLensRemaining - dtSec);
    const wetLens = this.wetLensRemaining / WET_LENS_DURATION;

    if (renderDepth >= 0 || nearWaterline || wetLens > 0) {
      if (nearWaterline) {
        // Use the same wave as the player's immersion and estimate its local tangent.
        const d = .35;
        const sample = (x: number, z: number) => getWaveHeight(x, z, sky.waveTime, sky.sea.waveScale);
        this.localWaterNormal.set(sample(eye.x - d, eye.z) - sample(eye.x + d, eye.z), 2 * d,
          sample(eye.x, eye.z - d) - sample(eye.x, eye.z + d)).normalize();
      }
      this.underwaterPass ??= new UnderwaterPass(this.renderer);
      this.underwaterPass.render(this.scene, this.camera, renderDepth, sky.daylight, sky.lightDirection,
        nearWaterline, this.localWaterNormal, wetLens, this.oceanExperiment?.mesh ?? this.oceanRenderer.mesh);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateAtmosphere(dtSec: number, worldTimeMs: number): void {
    const sky = this.atmosphere;
    sky.update(dtSec, this.elapsedSec, this.mode === 'room', worldTimeMs,
      this.mode === 'menu' ? this.menuWorldTimeMs : null, this.camera.position.x, this.camera.position.z,
      this.mode === 'menu' ? this.menuDayOffsetSec : this.worldClock.dayOffsetSec ?? 0,
      this.mode === 'menu' ? this.menuSeasonEpochSec : this.worldClock.seasonEpochSec);
    syncAtmosphereWeather(this.atmosphereUniforms, sky, this.graphics.cloudQuality === 'off' ? 0 : sky.sky.cloudCover);
    this.updateExposure();
    this.skyFogColor.copy(sky.fogColor);
    this.skyBgColor.copy(sky.horizonColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(this.skyFogColor);
      this.scene.fog.density = sky.fogDensity;
    }
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.skyBgColor);
    this.oceanRenderer.setFogColor(this.skyFogColor);
    this.skyDome.setAtmosphere({
      ...sky.sky,
      sunDirection: sky.sunDirection,
      moonDirection: sky.moonDirection,
      daylight: sky.daylight,
      twilight: sky.twilight,
      cloudDrift: sky.cloudDrift,
      highCloudDrift: sky.highCloudDrift,
      cloudBands: sky.cloudBands,
      cloudAltitudes: sky.cloudAltitudes,
      cloudStructure: sky.cloudStructure,
      cloudFront: sky.cloudFront,
      cloudLight: sky.cloudLight,
      stormCeiling: sky.stormCeiling,
    });
  }

  private update(dtSec: number, nowMs: number, worldTimeMs: number, worldFrozen: boolean): void {
    const sky = this.atmosphere;
    const visualDt = sky.preview?.playing === false ? 0 : dtSec;
    if (!worldFrozen) this.elapsedSec += visualDt;
    this.updateAtmosphere(dtSec, worldTimeMs);
    this.sunLight.color.copy(sky.sunColor);
    this.sunLight.intensity = sky.keyIntensity;
    this.sunLight.target.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.sunLight.position
      .copy(sky.lightDirection)
      .multiplyScalar(32)
      .add(this.sunLight.target.position);
    this.hemiLight.color.copy(sky.horizonColor);
    this.hemiLight.groundColor.copy(sky.groundColor);
    this.fillLight.color.copy(sky.fillColor);
    if (this.oceanRenderer.mesh.visible) {
      this.oceanRenderer.setSeaState(sky.sea, {
        sunDirection: sky.lightDirection,
        sunColor: sky.sunColor,
        night: 1 - sky.daylight,
        lightStrength: sky.reflectionStrength,
        storm: sky.sky.storm,
      });
      this.oceanRenderer.setWaveDirection(sky.windWaveDirection);
      const raft = this.raftRenderer.group.position;
      const hurricane = 'hurricane' in sky && typeof sky.hurricane === 'number' ? sky.hurricane : 0;
      this.oceanRenderer.setHurricaneSwell(hurricane, sky.spectralTime, sky.waveDirection, raft.x, raft.z);
      this.oceanRenderer.setViewCenter(this.camera.position.x, this.camera.position.z);
      this.oceanRenderer.update(sky.waveTime, sky.spectralTime);
    }
    this.advanceRaftMotion(worldFrozen ? 0 : dtSec, !this.localLifeBlocked);
    const hull = this.raftRenderer.getCurrentConstruct();
    let riders = this.mode === 'menu' ? 1 : 0;
    if (this.mode === 'room' && hull) {
      for (const player of this.roomPlayersData) {
        if (player.x === undefined || player.y === undefined || player.z === undefined) continue;
        const dy = player.y - hull.origin.y - RAFT_DECK_TOP_Y;
        if (player.posture !== 'swim' && dy >= -.10 && dy <= .32 &&
            isPositionOverRaft(hull, player.x, player.z, .06)) riders++;
      }
    }
    this.raftRenderer.setRiderCount(riders);
    const flagWind = hull ? sky.getSurfaceWindAt(hull.origin.x, hull.origin.z) : sky.getSurfaceWindAt(0, 0);
    this.raftRenderer.update(sky.waveTime, sky.sea, visualDt, flagWind.heading, flagWind.speed);
    this.flotsamAmbience.update(
      visualDt,
      this.elapsedSec,
      sky.waveTime,
      sky.sea.waveScale,
      this.mode === 'room',
      this.mode === 'room' ? this.sampleDebrisWater : undefined,
      this.camera,
      this.container.clientHeight,
    );

    const waveTransform = this.raftRenderer.getCurrentWaveTransform();

    if (this.mode === 'studio') {
      const cfg = this.studioConfig;
      let animDt = 0;
      if (this.pendingStudioStepSec > 0) {
        animDt = this.pendingStudioStepSec;
        this.pendingStudioStepSec = 0;
        this.studioAnimTimeSec += animDt;
      } else if (!cfg.paused) {
        animDt = dtSec * cfg.speed;
        this.studioAnimTimeSec += animDt;
      }

      if (animDt > 0 || !cfg.paused) {
        updatePlayerLocomotionAnimation(this.menuPlayer, {
          dtSec: animDt,
          timeSec: this.studioAnimTimeSec,
          phaseOffset: 0,
          posture: 'stand',
          moving: false,
          sprinting: cfg.action === 'run' || cfg.action === 'swim_move',
          onRaft: !this.studioTerrainStage.root.visible,
          previewAction: cfg.action,
          terrainMode: cfg.terrainMode,
        });
      }

      const debug = getPlayerAnimDebug(this.menuPlayer);
      this.studioTerrainStage.update(this.studioTerrainStage.root.visible, cfg.terrainMode, debug.travelZ);

      this.menuPlayer.updateWorldMatrix(true, false);
      const gripFrame = cfg.gripAngle ? getAvatarRightHandFrame(this.menuPlayer) : undefined;
      if (gripFrame && cfg.gripAngle) {
        // Canonical hand space: +Z palm, -Z back, +Y thumb, -Y little finger.
        gripFrame.localToWorld(this.studioFocusWorld.set(-.086, 0, .028));
        this.studioGripUp.set(1, 0, 0).transformDirection(gripFrame.matrixWorld);
        this.studioGripEye.set(.10,
          cfg.gripAngle === 'thumb' ? 1 : cfg.gripAngle === 'fingers' ? -1 : 0,
          cfg.gripAngle === 'palm' ? 1 : cfg.gripAngle === 'back' ? -1 : .10)
          .transformDirection(gripFrame.matrixWorld);
        this.studioGripRight.crossVectors(this.studioGripUp, this.studioGripEye).normalize();
        this.studioFocusWorld.addScaledVector(this.studioGripRight, -.13);
        this.camera.up.copy(this.studioGripUp);
        this.camera.position.copy(this.studioFocusWorld).addScaledVector(this.studioGripEye, .44);
        this.camera.lookAt(this.studioFocusWorld);
      } else {
        this.studioFocusWorld.set(0, 1.02, 0).applyMatrix4(this.menuPlayer.matrixWorld);
        this.cameraRig.updateStudioOrbit(
          this.camera,
          this.studioFocusWorld,
          this.menuPlayer.rotation.y,
          cfg.orbitYaw,
          cfg.orbitPitch,
          cfg.orbitDistance,
          dtSec,
        );
      }
      this.underwater = false;

      if (this.onAnimDebugCb && nowMs - this.lastAnimDebugEmitMs >= 65) {
        this.lastAnimDebugEmitMs = nowMs;
        this.onAnimDebugCb(debug);
      }
      return;
    }

    if (this.mode === 'menu') {
      updatePlayerLocomotionAnimation(this.menuPlayer, {
        dtSec: visualDt,
        timeSec: this.elapsedSec,
        phaseOffset: 0.4,
        posture: 'stand',
        moving: false,
        sprinting: false,
        onRaft: true,
        raftRoll: waveTransform.roll,
        raftPitch: waveTransform.pitch,
      });
      if (sky.preview) {
        if (this.splashCloseup) {
          this.aimAtWaterline();
        } else {
          this.camera.position.set(7.9, 3.9, 9.3);
          this.debugFocusPoint.set(0.2, 0.48, -0.8);
          this.camera.lookAt(this.debugFocusPoint);
        }
      } else {
        this.raftRenderer.getLocalBoundsCenter(this.menuFocusWorld);
        this.raftRenderer.group.localToWorld(this.menuFocusWorld);
        this.cameraRig.updateSavedWorld(this.camera, this.menuFocusWorld, this.raftRenderer.getBoundingRadius(), dtSec, this.elapsedSec);
        this.cameraRig.faceMenuPortrait(this.camera, this.menuPlayer, dtSec);
      }
      this.underwater = false;
      this.pickupOutline.update(null, this.camera);
      this.syncFocusedDrop(
        this.dropsRenderer.update(
          this.elapsedSec,
          this.camera,
          false,
          sky.waveTime,
          sky.sea.waveScale,
          undefined,
          undefined,
          this.container.clientHeight,
        ),
      );
      return;
    }

    if (worldFrozen) {
      // Local developer weather can keep animating without advancing the player.
      const closeup = Boolean(sky.preview && this.splashCloseup);
      this.firstPersonBody.group.visible = this.frozenBodyVisible && !closeup;
      if (closeup) this.aimAtWaterline();
      else {
        this.camera.position.copy(this.frozenCameraPosition);
        this.camera.quaternion.copy(this.frozenCameraRotation);
      }
      this.underwater = !closeup && this.controller.getHudState().underwater;
      return;
    }

    const construct = this.raftRenderer.getCurrentConstruct();
    if (!this.localLifeBlocked) this.controller.update(dtSec, construct, this.localRaftVelocity);
    const hud = this.controller.getHudState();
    let localMoving = false;
    let localSprinting = false;
    const moveDeltaX = this.hasPrevLocalPos ? hud.x - this.prevLocalX : 0;
    const moveDeltaZ = this.hasPrevLocalPos ? hud.z - this.prevLocalZ : 0;
    const stepDistance = Math.hypot(moveDeltaX, moveDeltaZ);
    const verticalVelocity = this.hasPrevLocalPos ? (hud.y - this.prevLocalY) / dtSec : 0;
    if (this.hasPrevLocalPos) {
      const horizSpeed = stepDistance / dtSec;
      localMoving = horizSpeed > 0.25;
      const sprintThreshold =
        hud.posture === 'swim'
          ? GAME_CONFIG.SWIM_SPEED * 1.12
          : (GAME_CONFIG.WALK_SPEED + GAME_CONFIG.SPRINT_SPEED) * 0.5;
      localSprinting = localMoving && horizSpeed > sprintThreshold;
    }
    this.hasPrevLocalPos = true;
    this.prevLocalX = hud.x;
    this.prevLocalY = hud.y;
    this.prevLocalZ = hud.z;

    this.firstPersonBody.hookCharge = this.hookChargeSince === null ? 0 :
      THREE.MathUtils.clamp((nowMs - this.hookChargeSince) / this.hookChargeDuration, 0, 1);
    this.firstPersonBody.hookActive = Boolean(this.roomPlayersData.find(player => player.userId === this.localUserId)?.hookPhase);
    this.firstPersonBody.update(hud, {
      dtSec,
      timeSec: this.elapsedSec,
      phaseOffset: 0,
      moving: localMoving,
      sprinting: localSprinting,
      posture: hud.posture,
      stepDistance,
      moveDeltaX,
      moveDeltaZ,
      facingYaw: hud.yaw + Math.PI,
      verticalVelocity,
      onRaft: hud.onRaft,
    }, construct, waveTransform, hud.pitch, this.localLifeBlocked);
    this.controller.updateCamera(this.firstPersonBody.platformTilt, sky.waveTime, sky.sea.waveScale);
    this.hookVisuals.update(this.roomPlayersData, this.localUserId, this.camera, dtSec, this.sampleDebrisWater, this.hookRopeOrigin);
    const underwater = this.controller.getHudState().underwater;
    const regularDrop = this.dropsRenderer.update(this.elapsedSec, this.camera, true, sky.waveTime, sky.sea.waveScale,
      construct, this.sampleDebrisWater, this.container.clientHeight);
    const canPick = this.controller.isPointerLocked();
    const focused = canPick ? regularDrop ?? this.flotsamAmbience.getFocused(this.camera) : null;
    this.pickupOutline.update(focused
      ? regularDrop ? this.dropsRenderer.getPickupMesh(regularDrop.id) : this.flotsamAmbience.pickupMesh
      : null, this.camera);
    this.syncFocusedDrop(focused);

    const waterlineView = Boolean(sky.preview && this.splashCloseup);
    if (waterlineView) {
      this.firstPersonBody.group.visible = false;
      this.aimAtWaterline();
    }
    this.underwater = !waterlineView && underwater;
    if (this.onHudUpdateCb && nowMs - this.lastHudEmitMs >= 100) {
      this.lastHudEmitMs = nowMs;
      this.onHudUpdateCb({ ...hud, underwater, eyeHeight: this.camera.position.y - hud.y });
    }

    this.remotePlayers.update(dtSec, this.elapsedSec, construct, waveTransform);
  }

  private syncFocusedDrop(focused: WorldDropData | null): void {
    const nextId = focused?.id ?? null;
    const nextCount = focused?.count ?? null;
    if (nextId === this.lastFocusedDropId && nextCount === this.lastFocusedDropCount) {
      return;
    }
    this.lastFocusedDropId = nextId;
    this.lastFocusedDropCount = nextCount;
    this.onFocusedDropChangeCb?.(focused);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    window.removeEventListener('resize', this.onWindowResizeBound);
    this.resizeObserver?.disconnect();

    this.onHudUpdateCb = null;
    this.onFocusedDropChangeCb = null;
    this.onAnimDebugCb = null;
    this.lastFocusedDropId = null;
    this.lastFocusedDropCount = null;
    this.controller.dispose();
    this.firstPersonBody.dispose();
    this.hookVisuals.dispose();
    this.scene.remove(this.camera);
    this.remotePlayers.clear();
    this.dropsRenderer.dispose();
    this.replaceOceanSurface(null);
    this.menuPlayer.removeFromParent();
    this.studioTerrainStage.root.removeFromParent();
    disposePlayerMesh(this.menuPlayer);
    this.studioTerrainStage.dispose();
    this.flotsamSpawnOverlay.dispose();
    this.oceanProbe?.geometry.dispose();
    this.oceanProbe?.material.dispose();
    this.oceanRenderer.dispose();
    this.solarGlare.dispose();
    this.screenGi.dispose();
    this.casterShadows.dispose();
    this.dynamicSkyIbl.dispose();
    this.skyDome.dispose();
    this.contactEffects.dispose();
    this.weatherEffects.dispose();
    this.stormLightning.dispose();
    this.raftRenderer.dispose();
    this.pickupOutline.dispose();
    this.flotsamAmbience.dispose();

    this.underwaterPass?.dispose();
    this.renderedWater?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
