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

  float foamHash(vec2 p) {
    vec3 h = fract(vec3(p.xyx) * .1031);
    h += dot(h, h.yzx + 33.33);
    return fract((h.x + h.y) * h.z);
  }
  float foamNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(foamHash(i), foamHash(i+vec2(1,0)), f.x),
      mix(foamHash(i+vec2(0,1)), foamHash(i+vec2(1,1)), f.x), f.y);
  }

  void main() {
    vec2 p = vPatch;
    float seed = vContact.z;
    float wet = vContact.x;
    float ring = vContact.y;
    float age = vContact.w;
    float grain = 0.50;
    float irregular = 0.0;
    // Per-instance branch: small patches use one smooth lobe, not sub-pixel grain.
    if (ring > .5 && vDetail > 0.035) {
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
    float activeRing = ring * (ribbon + echo * (0.29*vDetail)) * mix(0.62, breakup, vDetail) * wet;
    float alpha = activeRing * mix(1.0, 0.70, age) * uRingGain;
    if (ring < .5) {
      // PlaneGeometry is rotated into XZ: +UV.y is the inner (model-facing) edge.
      float flow = (1.0 - p.y) * 0.5;
      vec2 q = vec2(p.x * 3.4 + seed * 9.7, flow * 5.6 - age * 1.9);
      float warp = vDetail > .20 ? foamNoise(q * .51 + vec2(2.0, seed)) : .5;
      float lace = foamNoise(q + vec2(0.0, warp * 1.75));
      float flecks = vDetail > .38 ? foamNoise(q * vec2(2.6, 3.7) + warp) : lace;
      float rim = 1.0 - smoothstep(0.02, 0.18 + warp * 0.21, flow);
      float breakupMask = smoothstep(0.48 + flow * 0.22 + age * 0.15, 0.72 + flow * 0.18 + age * 0.12, lace * 0.68 + flecks * 0.32);
      float feather = (1.0 - smoothstep(0.56, 1.0, abs(p.x))) * (1.0 - smoothstep(0.74, 1.0, flow));
      alpha = feather * wet * (rim * (0.20 + lace * 0.50) + breakupMask * (0.88 - flow * 0.44));
    }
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
  uniform float uPixelScale, uCssScale;
  varying vec3 vDrop;
  varying vec2 vAxis;
  varying float vStretch;
  varying float vBeadDetail;
  varying float vClose;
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
    float cssPixels = aDrop.x * uCssScale / depth;
    vec2 offset = (modelMatrix * vec4(position, 1.0)).xz - cameraPosition.xz;
    vClose = (1.0 - smoothstep(3.75*3.75, 5.75*5.75, dot(offset, offset)))
      * smoothstep(6.0, 13.0, cssPixels);
    // Trim the unused outer square of the tighter close silhouette.
    gl_PointSize = clamp(pixels, 1.0, 22.0) * (1.0 - 0.12*vClose);
    vDrop = aDrop;
  }
`;
export const DROPLET_FRAGMENT = /* glsl */ `
  uniform float uDaylight;
  varying vec3 vDrop;
  varying vec2 vAxis;
  varying float vStretch;
  varying float vBeadDetail;
  varying float vClose;
  void main() {
    vec2 p = (gl_PointCoord*2.0-1.0) * (1.0 - 0.12*vClose);
    p = vec2(dot(p,vec2(vAxis.y,-vAxis.x)), dot(p,vAxis));
    vec4 hero;
    if (vClose > 0.01) {
      // Leading liquid lens and drawn-out neck. Paint one offset satellite inside
      // selected large sprites rather than adding another particle or draw pass.
      float side = vDrop.z < 0.50 ? -1.0 : 1.0;
      float primary = smoothstep(0.20, 0.86, vDrop.z);
      vec2 q = (p - vec2(-0.10*side, 0.15)) * vec2(1.57, 1.17);
      q.x *= 1.0 + max(-q.y, 0.0) * (0.49 + vStretch + primary * 0.35);
      float body = length(q);
      float aa = clamp(fwidth(body) * 0.49, 0.029, 0.15);
      float lens = 1.0 - smoothstep(0.79-aa, 0.79+aa, body);
      vec2 b = p - vec2(0.62*side, -0.42 - 0.10*primary);
      b.y *= 0.86;
      float satellite = (1.0-smoothstep(0.0085,0.038,dot(b,b)))
        * smoothstep(0.57,0.69,vDrop.z) * smoothstep(0.55,0.95,vClose);
      if (vClose >= 0.995 && max(lens,satellite)*vDrop.y < 0.018) discard;
      vec2 gleam = (q-vec2(-0.29,0.34))*vec2(1.0,1.46);
      float spec = 1.0-smoothstep(0.0064,0.0841,dot(gleam,gleam));
      float rim = smoothstep(0.50,0.79,body) * smoothstep(-0.35,0.47,q.y+q.x*0.69);
      vec2 bounce = (q-vec2(0.20,-0.32))*vec2(1.47,0.91);
      float caustic = 1.0-smoothstep(0.0009,0.0784,dot(bounce,bounce));
      float shine = max(spec * 0.92 + rim * 0.56 + caustic * 0.33, satellite * 0.84);
      vec3 glass = mix(vec3(0.07,0.24,0.33),vec3(0.085,0.35,0.45),uDaylight);
      vec3 sun = mix(vec3(0.38,0.61,0.72),vec3(0.94,1.0,0.97),uDaylight);
      hero = vec4(mix(glass,sun,clamp(shine,0.0,1.0)),
        max(lens * (0.75 + shine*0.25), satellite * 0.80) * vDrop.y);
    }
    // Narrow pointed tail aligned to velocity, with a solid leading bead.
    p.y = (p.y+0.10*vStretch) * (1.22-0.23*vStretch);
    p.x *= 1.20 + max(0.0,-p.y) * (0.25 + vStretch);
    float r = length(p);
    float aa = clamp(fwidth(r)*mix(0.73,0.35,vBeadDetail), 0.018, 0.30);
    float alpha = (1.0-smoothstep(0.84-aa,0.84+aa,r)) * vDrop.y;
    if (alpha < 0.018 && vClose <= 0.01) discard;
    float glint = 0.0, edge = 0.0;
    if (vBeadDetail > 0.01) {
      glint = (1.0-smoothstep(0.13,0.39,length(p-vec2(-0.23,0.29))))*0.84*vBeadDetail;
      edge = smoothstep(0.47,0.81,r) * smoothstep(-0.28,0.61,p.y) * 0.34*vBeadDetail;
    }
    vec3 water = mix(vec3(0.12,0.33,0.43),vec3(0.21,0.64,0.75),uDaylight);
    vec3 top = mix(vec3(0.40,0.61,0.72),vec3(1.0,1.0,0.96),uDaylight);
    vec4 base = vec4(mix(water,top,clamp(glint+edge+vDrop.z*0.17,0.0,1.0)),alpha);
    gl_FragColor = vClose > 0.01 ? mix(base,hero,vClose) : base;
    if (gl_FragColor.a < 0.018) discard;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
