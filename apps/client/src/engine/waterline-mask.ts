import * as THREE from 'three';

/** Rasterize only the displaced water mesh, with a close near plane so the lens can cut the wave. */
export class WaterlineMask {
  public readonly target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private surface: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private proxy: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  public constructor() {
    this.target.texture.name = 'drift-waterline-mask';
    this.scene.background = new THREE.Color(0);
  }

  public warm(renderer: THREE.WebGLRenderer, object: THREE.Object3D, width: number, height: number): void {
    if (!this.prepare(object, width, height)) return;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.compile(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  private prepare(object: THREE.Object3D, width: number, height: number): boolean {
    if (!(object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial)) return false;
    if (this.surface !== object || !this.proxy) {
      if (this.proxy) {
        this.scene.remove(this.proxy);
        this.proxy.material.dispose();
      }
      this.surface = object;
      const material = new THREE.ShaderMaterial({
        vertexShader: this.surface.material.vertexShader,
        uniforms: { ...this.surface.material.uniforms, uLensDepth: { value: 0 } },
        defines: this.surface.material.defines,
        side: THREE.DoubleSide,
        fragmentShader: /* glsl */ `
          uniform float uLensDepth;
          void main() {
            bool beforeLens = gl_FragCoord.z < uLensDepth;
            bool wet = gl_FrontFacing == beforeLens;
            gl_FragColor = vec4(wet ? 1. : 0., 1., 0., 1.);
          }
        `,
      });
      this.proxy = new THREE.Mesh(this.surface.geometry, material);
      this.proxy.frustumCulled = false;
      this.proxy.matrixAutoUpdate = false;
      this.scene.add(this.proxy);
    }

    this.target.setSize(Math.max(1, Math.ceil(width * .5)), Math.max(1, Math.ceil(height * .5)));
    return true;
  }

  public render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera,
    object: THREE.Object3D, width: number, height: number): boolean {
    if (!this.prepare(object, width, height) || !this.proxy || !this.surface) return false;
    this.camera.copy(camera, false);
    // X/Y projection stays the same; extend only depth so the near-plane cut is measurable.
    this.camera.near = .008;
    this.camera.far = 36;
    this.camera.updateProjectionMatrix();
    const n = this.camera.near;
    const f = this.camera.far;
    this.proxy.material.uniforms.uLensDepth!.value = (1 - n / camera.near) * f / (f - n);
    this.surface.updateWorldMatrix(true, false);
    this.proxy.matrix.copy(this.surface.matrixWorld);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    return true;
  }

  public dispose(): void {
    this.proxy?.material.dispose();
    this.target.dispose();
  }
}
