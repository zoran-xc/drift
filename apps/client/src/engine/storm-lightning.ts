import * as THREE from 'three';
import { GAME_CONFIG, type AudioSettings } from '@drift/shared';

const FIRST_MIN_SEC = 2.4;
const NEXT_MIN_SEC = 10;
const FLASH_SEC = .37;

function seededRandom(seed: number): () => number {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

/** Local thunder is eligible only when a rainy storm, not merely cloud cover, has arrived. */
export class StormStrikeClock {
  private until = 0;
  private charged = false;
  private readonly random: () => number;

  public constructor(seed = 1977) {
    this.random = seededRandom(seed);
  }

  public update(dt: number, storm: number, rain: number, visible: boolean): boolean {
    if (!visible || storm < .66 || rain < .58) {
      this.charged = false;
      return false;
    }
    if (!this.charged) {
      this.charged = true;
      this.until = FIRST_MIN_SEC + this.random() * 2.1;
    }
    this.until -= dt;
    if (this.until > 0) return false;
    this.until = NEXT_MIN_SEC + this.random() * 14;
    return true;
  }
}

function buildGlow(): THREE.DataTexture {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1);
      const i = (y * size + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
      pixels[i + 3] = Math.round(255 * Math.max(0, 1 - r * r) ** 3);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function buildThunder(audio: AudioContext): AudioBuffer {
  // Generate once on the first audible strike. The two noise bands make a crack
  // and a slow, naturally uneven roll without a download or background decoder.
  const rate = 12000;
  const buffer = audio.createBuffer(1, rate * 3.6, rate);
  const data = buffer.getChannelData(0);
  const random = seededRandom(33457);
  let deep = 0, mid = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const noise = random() * 2 - 1;
    deep += (noise - deep) * .027;
    mid += (noise - mid) * .14;
    const attack = Math.min(1, t / .085);
    const release = Math.min(1, (3.6 - t) / .24);
    const roll = (Math.exp(-t * 1.6) + .48 * Math.exp(-((t - .92) ** 2) * 6)
      + .20 * Math.exp(-((t - 1.7) ** 2) * 4)) * .72;
    data[i] = (deep * 2.2 * roll + (mid - deep) * .39 * Math.exp(-t * 5.4)) * attack * release;
  }
  return buffer;
}

/** Brief localized strike and delayed thunder; zero render draws between strikes. */
export class StormLightning {
  public readonly group = new THREE.Group();
  private readonly clock: StormStrikeClock;
  private readonly random: () => number;
  private readonly forward = new THREE.Vector3();
  private readonly points = new Float32Array(11 * 6);
  private readonly vertices = new THREE.BufferAttribute(this.points, 3).setUsage(THREE.DynamicDrawUsage);
  private readonly glowTexture = buildGlow();
  private readonly glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: this.glowTexture, color: 0xc6d6ff, opacity: 0, fog: false, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  private readonly bolt = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    color: 0xd2dcff, opacity: 0, fog: false, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private sample: AudioBuffer | null = null;
  private age = Infinity;
  private thunderIn = Infinity;
  private volume = 0;

  public constructor(seed = 1977) {
    this.clock = new StormStrikeClock(seed);
    this.random = seededRandom(seed ^ 4631);
    this.group.name = 'world-storm-lightning';
    this.group.visible = false;
    this.glow.renderOrder = 1;
    this.bolt.renderOrder = 2;
    this.bolt.frustumCulled = false;
    this.bolt.geometry.setAttribute('position', this.vertices);
    this.group.add(this.glow, this.bolt);
    window.addEventListener('pointerdown', this.unlockAudio);
    window.addEventListener('keydown', this.unlockAudio);
  }

  public setAudio(settings: AudioSettings): void {
    this.volume = settings.masterVolume * settings.sfxVolume;
    if (this.output && this.context) {
      this.output.gain.setTargetAtTime(this.volume * .48, this.context.currentTime, .02);
    }
  }

  public update(dt: number, storm: number, rain: number, camera: THREE.Camera, aboveWater: boolean): void {
    if (this.clock.update(dt, storm, rain, aboveWater)) this.strike(camera);
    if (!aboveWater) {
      this.age = this.thunderIn = Infinity;
    } else {
      this.age += dt;
      this.thunderIn -= dt;
      if (this.thunderIn <= 0) {
        this.thunderIn = Infinity;
        this.playThunder();
      }
    }
    // A single smooth, bounded pulse, confined to the strike area. No global exposure
    // changes or strobing; reduced motion suppresses the entire visual effect.
    this.group.visible = dt > 0 && !this.reducedMotion.matches && this.age < FLASH_SEC;
    if (this.group.visible) {
      const brightness = THREE.MathUtils.smoothstep(this.age, 0, .05)
        * (1 - THREE.MathUtils.smoothstep(this.age, .05, FLASH_SEC));
      this.glow.material.opacity = .26 * brightness;
      this.bolt.material.opacity = .85 * brightness ** 1.6;
    }
  }

  private strike(camera: THREE.Camera): void {
    camera.getWorldDirection(this.forward);
    const direction = Math.atan2(this.forward.z, this.forward.x) + (this.random() - .5) * .91;
    const distance = 55 + this.random() * 40;
    const x = camera.position.x + Math.cos(direction) * distance;
    const z = camera.position.z + Math.sin(direction) * distance;
    const y = GAME_CONFIG.SEA_LEVEL + 23 + this.random() * 13;
    this.glow.position.set(x, y - 1.7, z);
    this.glow.scale.set(41, 24, 1);
    let cursor = 0;
    let aX = x, aY = y, aZ = z;
    for (let step = 1; step <= 8; step++) {
      const bX = aX + (this.random() - .5) * 4.3;
      const bY = THREE.MathUtils.lerp(y, GAME_CONFIG.SEA_LEVEL + 1, step / 8);
      const bZ = aZ + (this.random() - .5) * 3.6;
      this.points.set([aX, aY, aZ, bX, bY, bZ], cursor);
      cursor += 6;
      aX = bX; aY = bY; aZ = bZ;
    }
    const fork = 2 * 6;
    aX = this.points[fork]!; aY = this.points[fork + 1]!; aZ = this.points[fork + 2]!;
    const side = this.random() > .5 ? 1 : -1;
    for (let step = 0; step < 3; step++) {
      const bX = aX + side * (1.2 + this.random() * 2.1);
      const bY = aY - 1.1 - this.random() * 1.8;
      const bZ = aZ + (this.random() - .5) * 2;
      this.points.set([aX, aY, aZ, bX, bY, bZ], cursor);
      cursor += 6;
      aX = bX; aY = bY; aZ = bZ;
    }
    this.vertices.needsUpdate = true;
    this.age = 0;
    // The visible storm is compressed into the scene distance; preserve the sound's
    // larger perceived distance with a varied delay rather than a simultaneous boom.
    this.thunderIn = 1.2 + (distance - 55) / 40 * 1.8;
  }

  private unlockAudio = (event: Event): void => {
    if (!event.isTrusted || !this.volume || !window.AudioContext) return;
    if (!this.context) {
      try {
        this.context = new AudioContext();
        this.output = this.context.createGain();
        this.output.gain.value = this.volume * .48;
        this.output.connect(this.context.destination);
      } catch { return; }
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
  };

  private playThunder(): void {
    const audio = this.context;
    if (!audio || audio.state !== 'running' || !this.output || !this.volume) return;
    const source = audio.createBufferSource();
    source.buffer = this.sample ??= buildThunder(audio);
    source.playbackRate.value = .86 + this.random() * .22;
    source.connect(this.output);
    source.onended = () => source.disconnect();
    source.start();
  }

  public dispose(): void {
    window.removeEventListener('pointerdown', this.unlockAudio);
    window.removeEventListener('keydown', this.unlockAudio);
    this.group.removeFromParent();
    this.bolt.geometry.dispose();
    this.bolt.material.dispose();
    this.glow.material.dispose();
    this.glowTexture.dispose();
    if (this.context) void this.context.close().catch(() => {});
  }
}
