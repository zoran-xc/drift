import * as THREE from 'three';

export interface SolarGlareCloudPatch {
  uniforms: Record<string, THREE.IUniform>;
  glsl: string;
}

export interface SolarGlareFrame {
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  cloudTransmission: number;
  underwater: boolean;
  dtSec: number;
  /** World matrices must reflect the most recent scene update. Exclude the sea and sky. */
  occluders: readonly THREE.Object3D[];
  sampleWaterHeight?: (x: number, z: number) => number;
}

const GLARE_VERTEX = /* glsl */ `
  uniform vec2 uCenter, uHalfExtent;
  varying vec2 vGlare;
  void main() {
    vGlare = position.xy;
    gl_Position = vec4(uCenter + position.xy * uHalfExtent, 0.0, 1.0);
  }
`;

function glareFragment(cloudGLSL: string): string {
  return /* glsl */ `
    uniform float uStrength;
    uniform vec3 uTint, uEyeWorld;
    varying vec2 vGlare;
    ${cloudGLSL}

    void main() {
      float r = length(vGlare);
      if (r >= 1.0) discard;
      float scatter = .20 * exp(-r * r * 6.) + .30 * exp(-r * r * 24.);
      float core = .35 * exp(-r * r * 122.);
      float ringRadius = (r - .33) * 21.;
      float ring = exp(-ringRadius * ringRadius) * .033;
      float streak = .044 * exp(-vGlare.y * vGlare.y * 620.)
        * exp(-abs(vGlare.x) * 5.);
      float edge = 1. - smoothstep(.62, 1., r);
      float cloudVisibility = ${cloudGLSL ? 'driftCloudVisibility(uEyeWorld)' : '1.0'};
      float mask = smoothstep(.09, .85, clamp(cloudVisibility, 0., 1.));
      gl_FragColor = vec4(uTint, (scatter + core + ring + streak) * edge * uStrength * mask);
      #include <colorspace_fragment>
    }
  `;
}

const WATER_RAY_STEPS = [.5, 1.2, 2.6, 4.6, 7.5, 11.5, 17, 25, 38, 57, 82] as const;
const VISIBLE_DISTANCE = 245;

function isSolidHit(object: THREE.Object3D, camera: THREE.Camera): boolean {
  if (!(object instanceof THREE.Mesh) || !object.layers.test(camera.layers)) return false;
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  const material = object.material;
  const opaque = (m: THREE.Material) => m.visible && m.depthWrite && !m.transparent;
  return Array.isArray(material) ? material.some(opaque) : opaque(material);
}

/** One bounded clip-space quad, no offscreen target or extra render pass. */
export class SolarGlare {
  private readonly ray = new THREE.Raycaster();
  private readonly hits: THREE.Intersection[] = [];
  private readonly origin = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly clip = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly previousOrigin = new THREE.Vector3(Infinity, 0, 0);
  private readonly previousDirection = new THREE.Vector3();
  private readonly uniforms = {
    uCenter: { value: new THREE.Vector2() },
    uHalfExtent: { value: new THREE.Vector2() },
    uStrength: { value: 0 },
    uEyeWorld: { value: this.origin },
    uTint: { value: new THREE.Color() },
  };
  private pollRemaining = 0;
  private solidClear = true;
  public readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

  public constructor(cloudPatch?: SolarGlareCloudPatch) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { ...cloudPatch?.uniforms, ...this.uniforms },
      vertexShader: GLARE_VERTEX,
      fragmentShader: glareFragment(cloudPatch?.glsl ?? ''),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }));
    this.mesh.name = 'drift-solar-glare';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2000;
    this.mesh.visible = false;
  }

  public update(camera: THREE.PerspectiveCamera, frame: SolarGlareFrame): void {
    const dt = Math.max(0, frame.dtSec);
    this.pollRemaining -= dt;
    camera.getWorldPosition(this.origin);
    camera.getWorldDirection(this.forward);
    this.direction.copy(frame.sunDirection).normalize();
    const altitude = this.direction.y;
    const transmission = THREE.MathUtils.clamp(frame.cloudTransmission, 0, 1);

    if (altitude <= 0 || this.forward.dot(this.direction) <= .001) {
      this.hide();
      return;
    }
    this.clip.copy(this.origin).addScaledVector(this.direction, 50).project(camera);
    const screenRadius = Math.max(Math.abs(this.clip.x), Math.abs(this.clip.y));
    if (screenRadius >= 1) {
      this.hide();
      return;
    }
    this.uniforms.uCenter.value.set(this.clip.x, this.clip.y);
    const halfHeight = THREE.MathUtils.clamp(camera.projectionMatrix.elements[5]! * .185, .22, .94);
    this.uniforms.uHalfExtent.value.set(halfHeight / camera.aspect, halfHeight);
    this.uniforms.uTint.value.copy(frame.sunColor).lerp(WHITE, .27);
    let target = 0;
    if (!frame.underwater && transmission > .015) {
      const moved = this.origin.distanceToSquared(this.previousOrigin) > .16;
      const sunMoved = this.direction.dot(this.previousDirection) < .99995;
      if (this.pollRemaining <= 0 || moved || sunMoved) {
        this.pollRemaining = .085;
        this.solidClear = !this.hasSolidHit(camera, frame.occluders);
        this.previousOrigin.copy(this.origin);
        this.previousDirection.copy(this.direction);
      }
      const edge = 1 - THREE.MathUtils.smoothstep(screenRadius, .74, 1);
      const height = THREE.MathUtils.smoothstep(altitude, 0, .055);
      const waterClear = !frame.sampleWaterHeight || this.hasClearWaterRay(frame.sampleWaterHeight);
      if (this.solidClear && waterClear) target = .85 * edge * height * transmission;
    } else {
      this.pollRemaining = 0;
    }

    const strength = this.uniforms.uStrength;
    strength.value = THREE.MathUtils.damp(strength.value, target, target > strength.value ? 8 : 24, dt);
    this.mesh.visible = strength.value > .003;
  }

  private hide(): void {
    this.uniforms.uStrength.value = 0;
    this.mesh.visible = false;
    this.pollRemaining = 0;
  }

  private hasSolidHit(camera: THREE.PerspectiveCamera, occluders: readonly THREE.Object3D[]): boolean {
    this.ray.set(this.origin, this.direction);
    // Three.js uses the camera to intersect nested sprites before filtering out non-solids.
    this.ray.camera = camera;
    this.ray.near = camera.near;
    this.ray.far = Math.min(camera.far, VISIBLE_DISTANCE);
    this.ray.layers.mask = camera.layers.mask;
    for (const root of occluders) {
      if (!root.visible) continue;
      this.hits.length = 0;
      this.ray.intersectObject(root, true, this.hits);
      if (this.hits.some((hit) => isSolidHit(hit.object, camera))) return true;
    }
    return false;
  }

  private hasClearWaterRay(sample: (x: number, z: number) => number): boolean {
    const { x, y, z } = this.origin;
    const sun = this.direction;
    for (const d of WATER_RAY_STEPS) {
      if (sample(x + sun.x * d, z + sun.z * d) > y + sun.y * d + .03) return false;
    }
    return true;
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const WHITE = new THREE.Color(0xffffff);
