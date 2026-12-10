export const CONTACT_VERTEX = /* glsl */ `
  attribute vec4 aContact;
  varying vec2 vPatch;
  varying vec4 vContact;
  void main() {
    vPatch = uv * 2.0 - 1.0;
    vContact = aContact;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
export const CONTACT_FRAGMENT = /* glsl */ `
  uniform float uTime, uDaylight, uRingGain;
  varying vec2 vPatch;
  varying vec4 vContact;

  void main() {
    vec2 p = vPatch;
    float seed = vContact.z;
    float wet = vContact.x;
    float ring = vContact.y;
    float age = vContact.w;
    float grain = 0.50 + 0.29 * sin(p.x*23.0 + sin(p.y*17.0) * 1.48 + seed)
      * sin(p.y*28.0 - sin(p.x*19.0) * 1.31 - uTime*0.67)
      + 0.13 * cos(p.x*62.0 + p.y*51.0 + seed);
    float irregular = 0.03*sin(13.0*p.x+5.0*p.y+seed) + 0.023*sin(21.0*p.y-7.0*p.x-uTime*0.86);
    float r = length(p) + irregular;
    float aa = max(fwidth(r), 0.007) * 0.80;
    float ribbon = 1.0 - smoothstep(0.028, 0.11 + aa, abs(r - 0.70));
    float echo = 1.0 - smoothstep(0.015, 0.045 + aa, abs(r - 0.48));
    float breakup = mix(0.35, 1.0, smoothstep(0.36, 0.65, grain));
    float activeRing = (ribbon + echo*0.29) * breakup * wet;
    float edge = (1.0 - smoothstep(0.34, 0.98, r)) *
      (0.34 + 0.66 * smoothstep(0.36 - wet*0.08, 0.72, grain));
    // An irregular dry interior leaves only pieces of foam; never a filled white disk.
    float clutch = edge * smoothstep(-0.98, -0.25, p.y) * wet;
    float ringAlpha = activeRing * mix(1.0, 0.70, age) * uRingGain;
    float alpha = mix(clutch * 0.65, ringAlpha, ring);
    if (alpha < 0.009) discard;
    vec3 light = mix(vec3(0.12,0.27,0.35), vec3(0.77,0.91,0.87), uDaylight);
    vec3 teal = mix(vec3(0.07,0.21,0.27),vec3(0.24,0.57,0.59),uDaylight);
    vec3 color = mix(teal, light, clamp(0.57 + grain*0.50 + activeRing*0.26, 0.0, 1.0));
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const DROPLET_VERTEX = /* glsl */ `
  attribute vec3 aDrop;
  uniform float uPixelScale;
  varying vec3 vDrop;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position,1.0);
    gl_Position = projectionMatrix * eye;
    gl_PointSize = clamp(aDrop.x * uPixelScale/max(1.0,-eye.z), 1.0, 18.0);
    vDrop = aDrop;
  }
`;
export const DROPLET_FRAGMENT = /* glsl */ `
  uniform float uDaylight;
  varying vec3 vDrop;
  void main() {
    vec2 p = gl_PointCoord*2.0-1.0;
    float angle = vDrop.z * 6.283185;
    p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle))*p;
    float r = length(vec2(p.x*1.23, p.y*0.86));
    float alpha = (1.0-smoothstep(0.47,0.95,r))*vDrop.y;
    if (alpha < 0.01) discard;
    float glint = (1.0-smoothstep(0.1,0.89,length(p+vec2(.29,.27))))*0.65;
    vec3 water = mix(vec3(0.13,0.35,0.45),vec3(0.53,0.80,0.83),uDaylight);
    vec3 top = mix(vec3(0.29,0.56,0.69),vec3(0.96,0.99,0.93),uDaylight);
    gl_FragColor = vec4(mix(water,top,glint), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
