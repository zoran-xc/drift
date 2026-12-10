import * as THREE from 'three';

const FRAGMENT = /* glsl */ `
uniform vec3 uSprayTint;
varying float vDroplet;
void main() {
  vec2 p = (2.0*gl_PointCoord-1.0)*vec2(1.15,.86);
  float r = dot(p,p);
  if (r > 1.0) discard;
  float rim = 1.0 - smoothstep(.64,1.0,r);
  float glint = 1.0-smoothstep(.015,.22,length(p-vec2(-.25,-.35)));
  gl_FragColor = vec4(uSprayTint*(.56 + .48*glint),rim*vDroplet*.88);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class OceanSpray extends THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  public constructor(vertexShader: string, waterUniforms: Record<string, THREE.IUniform>, countPerCell: number) {
    const side = 35;
    const count = side * side * countPerCell;
    const points = new Float32Array(count * 3);
    const lanes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const cell = Math.floor(i / countPerCell);
      const p = i * 3;
      points[p] = cell % side - (side >> 1);
      points[p + 2] = Math.floor(cell / side) - (side >> 1);
      lanes[i] = i % countPerCell;
    }
    const mesh = new THREE.BufferGeometry();
    mesh.setAttribute('position', new THREE.BufferAttribute(points, 3));
    mesh.setAttribute('aLane', new THREE.BufferAttribute(lanes, 1));
    super(mesh, new THREE.ShaderMaterial({
      uniforms: {
        ...waterUniforms,
        uSprayPixels: { value: 680 },
        uSprayTint: { value: new THREE.Color() },
      },
      defines: { DRIFT_BREAKING_SPRAY: 1 },
      vertexShader, fragmentShader: FRAGMENT, depthWrite: false, transparent: true,
    }));
    this.name = 'breaking-water-spray';
    this.frustumCulled = false;
    this.visible = false;
    this.onBeforeRender = (renderer, _scene, camera) => {
      this.material.uniforms.uSprayPixels!.value = renderer.domElement.height *
        (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5]! * .5;
    };
  }

  public update(chop: number, night: number): void {
    this.visible = chop > .38;
    (this.material.uniforms.uSprayTint!.value as THREE.Color)
      .setRGB(.79 - .54 * night, .88 - .52 * night, .86 - .45 * night);
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
