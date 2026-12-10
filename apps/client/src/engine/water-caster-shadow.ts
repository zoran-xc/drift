import * as THREE from 'three';

// The shadow belongs to the directional light, so both water renderers can
// receive it without a third depth pass or their own geometry approximation.
const DEPTH_VISIBILITY = /* glsl */ `
#include <packing>
uniform sampler2D uCasterDepth;
uniform mat4 uCasterProjection;
uniform vec2 uCasterTexel;
uniform float uCasterShadow, uCasterBias;

float waterCasterVisibility(vec3 worldPosition) {
  if (uCasterShadow < .01) return 1.;
  vec4 projected = uCasterProjection * vec4(worldPosition,1.);
  vec3 samplePosition = projected.xyz / projected.w;
  float margin = min(min(samplePosition.x,1.-samplePosition.x),min(samplePosition.y,1.-samplePosition.y));
  if (margin <= .002 || samplePosition.z < 0. || samplePosition.z >= 1.) return 1.;
  float z = samplePosition.z + uCasterBias;
  float visibility = 0.;
  visibility += step(z,unpackRGBAToDepth(texture2D(uCasterDepth,samplePosition.xy + uCasterTexel*vec2(-.7,-.7))));
  visibility += step(z,unpackRGBAToDepth(texture2D(uCasterDepth,samplePosition.xy + uCasterTexel*vec2(-.7,.7))));
  visibility += step(z,unpackRGBAToDepth(texture2D(uCasterDepth,samplePosition.xy + uCasterTexel*vec2(.7,-.7))));
  visibility += step(z,unpackRGBAToDepth(texture2D(uCasterDepth,samplePosition.xy + uCasterTexel*vec2(.7,.7))));
  return mix(1.,visibility*.25,uCasterShadow * smoothstep(.002,.055,margin));
}
`;

export class WaterCasterShadow {
  private readonly uniforms = {
    uCasterDepth: { value: null as THREE.Texture | null },
    uCasterProjection: { value: new THREE.Matrix4() },
    uCasterTexel: { value: new THREE.Vector2() },
    uCasterShadow: { value: 0 },
    uCasterBias: { value: 0 },
  };

  public attach(surface: THREE.Object3D): void {
    if (!(surface instanceof THREE.Mesh) || !(surface.material instanceof THREE.ShaderMaterial)) return;
    const material = surface.material;
    if ('uCasterShadow' in material.uniforms) return;
    const shader = material.fragmentShader;
    const spectral = shader.includes('varying vec3 vWorld;');
    const nl = spectral ? 'float nv = max(0.0, dot(N, V)), nl = max(0.0, dot(N, L));' : 'float nl=max(dot(N,L),0.);';
    if (!shader.includes(nl) || !shader.includes('void main() {')) return;
    const world = spectral ? 'vWorld' : 'vWorldPos';
    material.fragmentShader = shader
      .replace('void main() {', DEPTH_VISIBILITY + '\nvoid main() {')
      .replace(nl, `${nl}\n    float casterSun = gl_FrontFacing ? waterCasterVisibility(${world}) : 1.;\n    nl *= casterSun;`)
      .replace(/(glitter\s*\*\s*uLightStrength|\(glint\s*\+\s*sheen\))/g, '$1 * casterSun');
    Object.assign(material.uniforms, this.uniforms);
    material.needsUpdate = true;
  }

  public update(light: THREE.DirectionalLight, renderer: THREE.WebGLRenderer): void {
    const map = light.shadow.map;
    const enabled = light.castShadow && renderer.shadowMap.enabled && map !== null;
    this.uniforms.uCasterShadow.value = enabled ? Math.min(.92, light.shadow.intensity) : 0;
    if (!enabled || !map) return;
    this.uniforms.uCasterDepth.value = map.texture;
    this.uniforms.uCasterProjection.value.copy(light.shadow.matrix);
    this.uniforms.uCasterTexel.value.set(1/map.width, 1/map.height);
    this.uniforms.uCasterBias.value = light.shadow.bias - .00035;
  }
}
