import * as THREE from 'three';
import { createOceanMeshPatch } from './ocean-mesh-patch.js';

type WaterMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
const SIZE = 48;
const SPAN = 32;
const SEARCH_HALF = SPAN * 0.5;
const SAMPLE_INTERVAL = 1 / 16;
const HEIGHT_RANGE = 24;

interface HeightGrid {
  data: Uint8Array;
  x: number;
  z: number;
  time: number;
}

function decode(data: Uint8Array, offset: number): number {
  return (data[offset]! * 256 + data[offset + 1]!) * HEIGHT_RANGE / 65535 - HEIGHT_RANGE / 2;
}

function readHeight(grid: HeightGrid, x: number, z: number): number | undefined {
  const u = ((x - grid.x) / SPAN + .5) * SIZE - .5;
  const v = (.5 - (z - grid.z) / SPAN) * SIZE - .5;
  const i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i + 1 >= SIZE || j + 1 >= SIZE) return;
  const q = (j * SIZE + i) * 4;

  if (!(grid.data[q + 2] && grid.data[q + 6] && grid.data[q + SIZE * 4 + 2] && grid.data[q + SIZE * 4 + 6])) return;
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(decode(grid.data, q), decode(grid.data, q + 4), u - i),
    THREE.MathUtils.lerp(decode(grid.data, q + SIZE * 4), decode(grid.data, q + SIZE * 4 + 4), u - i), v - j,
  );
}

/** One asynchronous, nearby height grid for all floating props; never changes gameplay physics. */
export class RenderedWaterSampler {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-SEARCH_HALF, SEARCH_HALF, SEARCH_HALF, -SEARCH_HALF, .1, 48);
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE);
  private readonly bytes = new Uint8Array(SIZE * SIZE * 4);
  private readonly history = [new Uint8Array(SIZE * SIZE * 4), new Uint8Array(SIZE * SIZE * 4)];
  private latest: HeightGrid | null = null;
  private prior: HeightGrid | null = null;
  private source: WaterMesh | null = null;
  private proxy: WaterMesh | null = null;
  private geometry: THREE.BufferGeometry | null = null;
  private pending = false;
  private inactive = false;
  private lastAt = -Infinity;
  private lastTime = -Infinity;
  private x = 0;
  private z = 0;

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color(0);
    this.camera.up.set(0, 0, -1);
  }

  public request(object: THREE.Object3D, x: number, z: number, waveTime: number, frameSec: number): void {
    if (this.pending || this.inactive ||
        !(object instanceof THREE.Mesh) || !(object.material instanceof THREE.ShaderMaterial)) return;
    const source: WaterMesh = object;
    const sourceChanged = this.source !== source || this.geometry !== source.geometry;
    if (!sourceChanged && (frameSec - this.lastAt < SAMPLE_INTERVAL ||
      (waveTime === this.lastTime && Math.hypot(x - this.x, z - this.z) < 1))) return;
    this.lastAt = frameSec;
    this.lastTime = waveTime;
    this.x = x;
    this.z = z;
    if (sourceChanged) {
      if (this.proxy) {
        this.proxy.removeFromParent();
        this.proxy.material.dispose();
        this.proxy.geometry.dispose();
      }
      this.source = source;
      this.geometry = source.geometry;
      this.latest = this.prior = null;
      const spectral = source.material.vertexShader.includes('varying vec3 vWorld;');
      const world = spectral ? 'vWorld' : 'vWorldPos';
      this.proxy = new THREE.Mesh(createOceanMeshPatch(source.geometry, SEARCH_HALF + 7), new THREE.ShaderMaterial({
        vertexShader: source.material.vertexShader,
        uniforms: source.material.uniforms,
        defines: source.material.defines,
        toneMapped: false,
        fragmentShader: /* glsl */ `
          varying vec3 ${world};
          void main() {
            float h = floor(clamp(.5 + ${world}.y / ${HEIGHT_RANGE.toFixed(1)}, 0., 1.) * 65535. + .5);
            gl_FragColor = vec4(floor(h / 256.), mod(h, 256.), 255., 255.) / 255.;
          }`,
      }));
      this.proxy.frustumCulled = false;
      this.proxy.matrixAutoUpdate = false;
      this.scene.add(this.proxy);
    }
    source.updateWorldMatrix(true, false);
    this.proxy!.matrix.copy(source.matrixWorld);
    this.camera.position.set(x, 20, z);
    this.camera.lookAt(x, 0, z);
    const previous = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.target);
      this.renderer.render(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(previous);
    }
    this.pending = true;
    void this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, SIZE, SIZE, this.bytes)
      .then(() => {
        if (this.inactive) return;
        const next = this.latest?.data === this.history[0] ? this.history[1]! : this.history[0]!;
        next.set(this.bytes);
        this.prior = this.latest;
        this.latest = { data: next, x, z, time: waveTime };
      })
      .catch(() => { this.inactive = true; this.latest = this.prior = null; })
      .finally(() => { this.pending = false; });
  }

  public sample(x: number, z: number, waveTime: number): number | undefined {
    const grid = this.latest;
    if (!grid || Math.abs(waveTime - grid.time) > .24) return;
    const height = readHeight(grid, x, z);
    if (height === undefined) return;
    const old = this.prior;
    if (!old || Math.abs(grid.time - old.time) < .014 || Math.abs(grid.time - old.time) > .25) return height;
    const priorHeight = readHeight(old, x, z);
    if (priorHeight === undefined) return height;
    const correction = (height - priorHeight) * Math.min(1.25, Math.max(0, (waveTime - grid.time) / (grid.time - old.time)));
    return height + THREE.MathUtils.clamp(correction, -.22, .22);
  }

  public dispose(): void {
    this.inactive = true;
    this.proxy?.material.dispose();
    this.proxy?.geometry.dispose();
    this.target.dispose();
  }
}
