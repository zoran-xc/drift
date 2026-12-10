import * as THREE from 'three';

const FOAM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FOAM_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec2 centered = (vUv - 0.5) * 2.0;
    float boxDist = max(abs(centered.x), abs(centered.y));

    float innerMask = smoothstep(0.56, 0.72, boxDist);
    float outerMask = 1.0 - smoothstep(0.76, 0.99, boxDist);
    float ring = innerMask * outerMask;

    float wavePulse = 0.72 + 0.28 * sin(uTime * 2.6 + (centered.x + centered.y) * 5.0);
    float ripple = 0.68 + 0.32 * cos(uTime * 3.2 - boxDist * 18.0 + centered.x * 4.0);
    float alpha = ring * wavePulse * ripple * 0.52;

    if (alpha < 0.015) {
      discard;
    }

    gl_FragColor = vec4(0.95, 0.99, 1.0, alpha);
  }
`;

export class RaftFoamLayer {
  public readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;

  public constructor(tileSize: number, maxCapacity: number) {
    this.geometry = new THREE.PlaneGeometry(tileSize * 1.48, tileSize * 1.48);
    this.geometry.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: FOAM_VERTEX_SHADER,
      fragmentShader: FOAM_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, maxCapacity);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.count = 0;
  }

  public setTime(elapsedSec: number): void {
    const timeUniform = this.material.uniforms['uTime'];
    if (timeUniform) {
      timeUniform.value = elapsedSec;
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
