import * as THREE from 'three';

/** Rasterize only the displaced water mesh, with a close near plane so the lens can cut the wave. */
export class WaterlineMask {
  public readonly target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  public readonly edge = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly edgeScene = new THREE.Scene();
  private readonly edgeCamera = new THREE.Camera();
  private readonly edgeGeometry = new THREE.BufferGeometry();
  private readonly edgeMaterial: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private surface: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private proxy: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  public constructor() {
    this.target.texture.name = 'drift-waterline-mask';
    this.edge.texture.name = 'drift-lens-waterline';
    this.edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.edgeMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uMask: { value: this.target.texture },
        uLens: { value: new THREE.Vector3() },
        uDepth: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying float vX;
        void main() {
          vX = position.x * .5 + .5;
          gl_Position = vec4(position.xy, 0., 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMask;
        uniform vec3 uLens;
        uniform float uDepth;
        varying float vX;

        float wetAt(float y) {
          vec2 uv = vec2(vX, y);
          vec2 mask = texture2D(uMask, uv).rg;
          float tangent = step(0., uDepth - dot(uLens, vec3(uv * 2. - 1., 1.)));
          return mask.r + tangent * (1. - mask.g);
        }

        void main() {
          // Keep only water connected to the bottom of the lens, not distant wave intersections.
          float edge = 0.;
          if (wetAt(0.) > .5) {
            edge = 1.;
            for (int i = 1; i <= 24; ++i) {
              float y = float(i) / 24.;
              if (wetAt(y) < .5) {
                float lo = y - 1. / 24.;
                float hi = y;
                for (int j = 0; j < 5; ++j) {
                  float mid = (lo + hi) * .5;
                  if (wetAt(mid) > .5) lo = mid;
                  else hi = mid;
                }
                edge = (lo + hi) * .5;
                break;
              }
            }
          }
          float bits = edge * 255.;
          gl_FragColor = vec4(floor(bits) / 255., fract(bits), 0., 1.);
        }
      `,
    });
    const triangle = new THREE.Mesh(this.edgeGeometry, this.edgeMaterial);
    triangle.frustumCulled = false;
    this.edgeScene.add(triangle);
    this.scene.background = new THREE.Color(0);
  }

  public warm(renderer: THREE.WebGLRenderer, object: THREE.Object3D, width: number, height: number): void {
    if (!this.prepare(object, width, height)) return;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.target);
      renderer.compile(this.scene, this.camera);
      renderer.setRenderTarget(this.edge);
      renderer.compile(this.edgeScene, this.edgeCamera);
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
    this.edge.setSize(this.target.width, 1);
    return true;
  }

  public render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera,
    object: THREE.Object3D, width: number, height: number, depth: number, normal: THREE.Vector3): boolean {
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

    const p = camera.projectionMatrix.elements;
    const m = this.camera.matrixWorld.elements;
    const x = normal.x * m[0]! + normal.y * m[1]! + normal.z * m[2]!;
    const y = normal.x * m[4]! + normal.y * m[5]! + normal.z * m[6]!;
    const z = normal.x * m[8]! + normal.y * m[9]! + normal.z * m[10]!;
    this.edgeMaterial.uniforms.uLens!.value.set(x / p[0]!, y / p[5]!, -z).multiplyScalar(camera.near);
    this.edgeMaterial.uniforms.uDepth!.value = depth;
    renderer.setRenderTarget(this.edge);
    renderer.render(this.edgeScene, this.edgeCamera);
    return true;
  }

  public dispose(): void {
    this.proxy?.material.dispose();
    this.target.dispose();
    this.edge.dispose();
    this.edgeGeometry.dispose();
    this.edgeMaterial.dispose();
  }
}
