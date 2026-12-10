import * as THREE from 'three';

const PROBE_RADIUS = .24;
const PROBE_HEIGHT = 12;
const PATCH_RADIUS = 9;

// The ocean meshes are centered on (or snapped within four metres of) the eye.
function localPatch(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const remap = new Map<number, number>();
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (let i = 0; i < (index?.count ?? positions.count); i += 3) {
    const a = index?.getX(i) ?? i;
    const b = index?.getX(i + 1) ?? i + 1;
    const c = index?.getX(i + 2) ?? i + 2;
    if ([a, b, c].every(j => Math.abs(positions.getX(j)) > PATCH_RADIUS || Math.abs(positions.getZ(j)) > PATCH_RADIUS)) continue;
    for (const j of [a, b, c]) {
      let mapped = remap.get(j);
      if (mapped === undefined) {
        mapped = vertices.length / 3;
        remap.set(j, mapped);
        vertices.push(positions.getX(j), positions.getY(j), positions.getZ(j));
      }
      triangles.push(mapped);
    }
  }
  const patch = new THREE.BufferGeometry();
  patch.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  patch.setIndex(triangles);
  return patch;
}

/** Sample the actual displaced mesh around the lens, without a GPU-to-CPU round trip. */
export class WaterlineMask {
  private readonly probe = new THREE.WebGLRenderTarget(32, 32);
  public readonly edge = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly edgeScene = new THREE.Scene();
  private readonly edgeCamera = new THREE.Camera();
  private readonly edgeGeometry = new THREE.BufferGeometry();
  private readonly edgeMaterial: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-PROBE_RADIUS, PROBE_RADIUS, PROBE_RADIUS, -PROBE_RADIUS, 0, PROBE_HEIGHT * 2);
  private surface: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private proxy: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;

  public constructor() {
    this.probe.texture.name = 'drift-lens-displaced-height';
    this.edge.texture.name = 'drift-lens-waterline';
    this.camera.up.set(0, 0, -1);
    this.edgeGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.edgeMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSurfaceDepth: { value: this.probe.texture },
        uLensToWorld: { value: new THREE.Matrix3() },
        uDepth: { value: 0 },
        uProbeRadius: { value: PROBE_RADIUS },
        uProbeHeight: { value: PROBE_HEIGHT },
      },
      vertexShader: /* glsl */ `
        varying float vX;
        void main() {
          vX = position.x * .5 + .5;
          gl_Position = vec4(position.xy, 0., 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uSurfaceDepth;
        uniform mat3 uLensToWorld;
        uniform float uDepth, uProbeRadius, uProbeHeight;
        varying float vX;

        float surfaceAt(vec2 uv) {
          vec3 encoded = texture2D(uSurfaceDepth, uv).rgb;
          float depth = encoded.r + encoded.g / 255.;
          return mix(uDepth, (1. - 2. * depth) * uProbeHeight, encoded.b);
        }

        float wetAt(float y) {
          vec3 lens = uLensToWorld * vec3(vec2(vX, y) * 2. - 1., 1.);
          vec2 uv = vec2(lens.x, -lens.z) / (2. * uProbeRadius) + .5;
          return step(lens.y, surfaceAt(uv));
        }

        vec2 encode(float x) {
          float bits = clamp(x, 0., 1.) * 255.;
          return vec2(floor(bits) / 255., fract(bits));
        }

        void main() {
          // Keep a continuous wet region from the bottom of the lens.
          float edge = 0.;
          if (wetAt(0.) > .5) {
            edge = 1.;
            for (int i = 1; i <= 16; ++i) {
              float y = float(i) / 16.;
              if (wetAt(y) < .5) {
                float lo = y - 1. / 16.;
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
          gl_FragColor = vec4(encode(edge), encode(surfaceAt(vec2(.5)) / (2. * uProbeHeight) + .5));
        }
      `,
    });
    const triangle = new THREE.Mesh(this.edgeGeometry, this.edgeMaterial);
    triangle.frustumCulled = false;
    this.edgeScene.add(triangle);
    this.scene.background = new THREE.Color(0);
  }

  public warm(renderer: THREE.WebGLRenderer, object: THREE.Object3D, width: number): void {
    if (!this.prepare(object, width)) return;
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.probe);
      renderer.compile(this.scene, this.camera);
      renderer.setRenderTarget(this.edge);
      renderer.compile(this.edgeScene, this.edgeCamera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  private prepare(object: THREE.Object3D, width: number): boolean {
    if (!(object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial)) return false;
    if (this.surface !== object || !this.proxy) {
      this.disposePatch();
      this.surface = object;
      const material = new THREE.ShaderMaterial({
        vertexShader: this.surface.material.vertexShader,
        uniforms: this.surface.material.uniforms,
        defines: this.surface.material.defines,
        side: THREE.DoubleSide,
        fragmentShader: /* glsl */ `
          void main() {
            float bits = gl_FragCoord.z * 255.;
            gl_FragColor = vec4(floor(bits) / 255., fract(bits), 1., 1.);
          }
        `,
      });
      this.proxy = new THREE.Mesh(localPatch(this.surface.geometry), material);
      this.proxy.frustumCulled = false;
      this.proxy.matrixAutoUpdate = false;
      this.scene.add(this.proxy);
    }
    this.edge.setSize(Math.max(1, Math.ceil(width * .5)), 1);
    return true;
  }

  public render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera,
    object: THREE.Object3D, width: number, depth: number): boolean {
    if (!this.prepare(object, width) || !this.proxy || !this.surface) return false;
    const eye = camera.position;
    const p = camera.projectionMatrix.elements;
    const x = camera.near / p[0]!;
    const y = camera.near / p[5]!;
    const z = -camera.near;
    const radius = Math.max(PROBE_RADIUS, Math.hypot(x, y, z) + .015);
    if (this.camera.right !== radius) {
      this.camera.left = this.camera.bottom = -radius;
      this.camera.right = this.camera.top = radius;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.set(eye.x, eye.y + PROBE_HEIGHT, eye.z);
    this.camera.lookAt(eye);
    this.surface.updateWorldMatrix(true, false);
    this.proxy.matrix.copy(this.surface.matrixWorld);
    renderer.setRenderTarget(this.probe);
    renderer.render(this.scene, this.camera);

    camera.updateWorldMatrix(true, false);
    const m = camera.matrixWorld.elements;
    this.edgeMaterial.uniforms.uLensToWorld!.value.set(
      m[0]! * x, m[4]! * y, m[8]! * z,
      m[1]! * x, m[5]! * y, m[9]! * z,
      m[2]! * x, m[6]! * y, m[10]! * z,
    );
    this.edgeMaterial.uniforms.uDepth!.value = depth;
    this.edgeMaterial.uniforms.uProbeRadius!.value = radius;
    renderer.setRenderTarget(this.edge);
    renderer.render(this.edgeScene, this.edgeCamera);
    return true;
  }

  private disposePatch(): void {
    if (!this.proxy) return;
    this.scene.remove(this.proxy);
    this.proxy.geometry.dispose();
    this.proxy.material.dispose();
  }

  public dispose(): void {
    this.disposePatch();
    this.probe.dispose();
    this.edge.dispose();
    this.edgeGeometry.dispose();
    this.edgeMaterial.dispose();
  }
}
