export const CONTACT_VERTEX = /* glsl */ `
  attribute vec4 aContact;
  attribute float aDetail;
  varying vec2 vPatch;
  varying vec4 vContact;
  varying float vDetail;
  void main() {
    vPatch = uv * 2.0 - 1.0;
    vContact = aContact;
    vDetail = aDetail;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;
export const CONTACT_FRAGMENT = /* glsl */ `
  uniform float uTime, uDaylight, uRingGain;
  varying vec2 vPatch;
  varying vec4 vContact;
  varying float vDetail;

  void main() {
    vec2 p = vPatch;
    float seed = vContact.z;
    float wet = vContact.x;
    float ring = vContact.y;
    float age = vContact.w;
    float grain = 0.50;
    float irregular = 0.0;
    // Per-instance branch: small patches use one smooth lobe, not sub-pixel grain.
    if (vDetail > 0.035) {
      float detail = smoothstep(0.035, 0.22, vDetail);
      grain += detail * 0.29 * sin(p.x*23.0 + sin(p.y*17.0) * 1.48 + seed)
        * sin(p.y*28.0 - sin(p.x*19.0) * 1.31 - uTime*0.67);
      irregular = detail * (0.03*sin(13.0*p.x+5.0*p.y+seed) + 0.023*sin(21.0*p.y-7.0*p.x-uTime*0.86));
      if (vDetail > 0.36) {
        grain += smoothstep(0.36, 0.65, vDetail) * 0.13 * cos(p.x*62.0 + p.y*51.0 + seed);
      }
    }
    float r = length(p) + irregular;
    float aa = max(fwidth(r), 0.007) * 0.80;
    float ribbon = 1.0 - smoothstep(0.028, mix(0.18, 0.11, vDetail) + aa, abs(r - 0.70));
    float echo = 1.0 - smoothstep(0.015, 0.045 + aa, abs(r - 0.48));
    float breakup = mix(0.35, 1.0, smoothstep(0.36, 0.65, grain));
    float activeRing = (ribbon + echo * (0.29*vDetail)) * mix(0.62, breakup, vDetail) * wet;
    float edge = (1.0 - smoothstep(0.34, 0.98, r)) *
      (0.34 + 0.66 * smoothstep(0.36 - wet*0.08, 0.72, grain));
    // An irregular dry interior leaves only pieces of foam; never a filled white disk.
    // Older impact patches tear into flecks instead of fading as an intact line.
    float scatter = mix(1.0, smoothstep(0.20,0.51,grain), smoothstep(0.11,0.86,age));
    float clutch = edge * smoothstep(-0.98, -0.25, p.y) * wet * scatter;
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
  attribute vec3 aVelocity;
  uniform float uPixelScale;
  varying vec3 vDrop;
  varying vec2 vAxis;
  varying float vStretch;
  varying float vBeadDetail;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * eye;
    vec4 travel = projectionMatrix * (modelViewMatrix * vec4(aVelocity, 0.0));
    vec2 screen = (travel.xy - gl_Position.xy * travel.w / max(0.5, gl_Position.w)) * vec2(1.0,-1.0);
    vAxis = length(screen) > 0.004 ? normalize(screen) : vec2(0.0, 1.0);
    vStretch = clamp(length(aVelocity) * 0.075, 0.0, 0.50);
    float depth = projectionMatrix[2].w != 0.0 ? max(0.38,-eye.z) : 1.0;
    float pixels = aDrop.x * uPixelScale / depth;
    vBeadDetail = smoothstep(2.3, 7.0, pixels);
    gl_PointSize = clamp(pixels, 1.0, 22.0);
    vDrop = aDrop;
  }
`;
export const DROPLET_FRAGMENT = /* glsl */ `
  uniform float uDaylight;
  varying vec3 vDrop;
  varying vec2 vAxis;
  varying float vStretch;
  varying float vBeadDetail;
  void main() {
    vec2 p = gl_PointCoord*2.0-1.0;
    p = vec2(dot(p,vec2(vAxis.y,-vAxis.x)), dot(p,vAxis));
    // Narrow pointed tail aligned to velocity, with a solid leading bead.
    p.y = (p.y+0.10*vStretch) * (1.22-0.23*vStretch);
    p.x *= 1.20 + max(0.0,-p.y) * (0.25 + vStretch);
    float r = length(p);
    float aa = clamp(fwidth(r)*mix(0.73,0.35,vBeadDetail), 0.018, 0.30);
    float alpha = (1.0-smoothstep(0.84-aa,0.84+aa,r)) * vDrop.y;
    if (alpha < 0.018) discard;
    float glint = 0.0, edge = 0.0;
    if (vBeadDetail > 0.01) {
      glint = (1.0-smoothstep(0.13,0.39,length(p-vec2(-0.23,0.29))))*0.84*vBeadDetail;
      edge = smoothstep(0.47,0.81,r) * smoothstep(-0.28,0.61,p.y) * 0.34*vBeadDetail;
    }
    vec3 water = mix(vec3(0.12,0.33,0.43),vec3(0.21,0.64,0.75),uDaylight);
    vec3 top = mix(vec3(0.40,0.61,0.72),vec3(1.0,1.0,0.96),uDaylight);
    gl_FragColor = vec4(mix(water,top,clamp(glint+edge+vDrop.z*0.17,0.0,1.0)),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
