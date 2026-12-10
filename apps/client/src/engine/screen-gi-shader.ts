/** View-space, depth-validated local diffuse transport. All source radiance is from the pre-GI capture. */
export const SCREEN_GI_FRAGMENT = /* glsl */ `
  uniform sampler2D uSceneColor, uSceneDepth;
  uniform vec2 uDepthTexel;
  uniform mat4 uProjection, uInverseProjection;
  uniform float uSamples;
  varying vec2 vUv;

  vec3 positionAt(vec2 uv, float depth) {
    vec4 p = uInverseProjection * vec4(uv * 2. - 1., depth * 2. - 1., 1.);
    return p.xyz / p.w;
  }
  bool inFrame(vec2 uv) {
    return all(greaterThan(uv, uDepthTexel)) && all(lessThan(uv, 1. - uDepthTexel));
  }
  vec2 depthCenter(vec2 uv) {
    return (floor(uv / uDepthTexel) + .5) * uDepthTexel;
  }
  vec3 depthPosition(vec2 uv) {
    return positionAt(uv, texture2D(uSceneDepth, uv).r);
  }
  vec3 surfaceNormal(vec2 uv, vec3 p) {
    vec2 dx = vec2(uDepthTexel.x, 0.);
    vec2 dy = vec2(0., uDepthTexel.y);
    vec3 a = p - depthPosition(uv - dx);
    vec3 b = depthPosition(uv + dx) - p;
    vec3 c = p - depthPosition(uv - dy);
    vec3 d = depthPosition(uv + dy) - p;
    vec3 vx = abs(a.z) < abs(b.z) ? a : b;
    vec3 vy = abs(c.z) < abs(d.z) ? c : d;
    // Avoid contributing reconstructed normals on depth breaks or thin isolated pixels.
    if (abs(vx.z) > .07 + .025 * -p.z || abs(vy.z) > .07 + .025 * -p.z) return vec3(0.);
    vec3 n = cross(vx, vy);
    return n * inversesqrt(max(dot(n,n), 1e-12)) * (dot(n, -p) >= 0. ? 1. : -1.);
  }
  vec2 projectUv(vec3 p) {
    vec4 clip = uProjection * vec4(p, 1.);
    return clip.xy / clip.w * .5 + .5;
  }
  bool openSegment(vec3 from, vec3 to) {
    // An opaque surface closer than the segment conservatively blocks the link.
    // Rejecting ambiguous links is preferable to light leaking through walls.
    for (int j = 1; j <= 5; ++j) {
      vec3 probe = mix(from, to, float(j) / 6.);
      vec2 uv = projectUv(probe);
      if (!inFrame(uv)) return false;
      float hit = texture2D(uSceneDepth, uv).r;
      if (hit >= .999999) continue;
      float wall = -positionAt(uv, hit).z;
      if (wall < -probe.z - (.035 + .009 * -probe.z)) return false;
    }
    return true;
  }
  void main() {
    gl_FragColor = vec4(0.);
    // With nearest depth, reconstruct geometry at the sampled texel center.
    // Using the unsnapped shading UV produces alternating normal slopes on a plane.
    vec2 base = depthCenter(vUv);
    float depth = texture2D(uSceneDepth, base).r;
    if (!inFrame(base) || depth >= .999999) return;
    vec3 p = positionAt(base, depth);
    if (-p.z > 36. || -p.z < .2) return;
    vec3 n = surfaceNormal(base, p);
    if (dot(n,n) < .6) return;

    const float radius = 3.4;
    vec2 focal = vec2(uProjection[0][0], uProjection[1][1]);
    vec2 footprint = min(vec2(.28), .5 * radius * focal / max(.5, -p.z));
    vec3 incoming = vec3(0.);
    // A fixed stratified disk; no per-frame noise reset, temporal history, or stale pixels.
    float phase = dot(vUv, vec2(2.1, -1.7));
    for (int i = 0; i < 16; ++i) {
      if (float(i) >= uSamples) break;
      float ring = sqrt((float(i) + .5) / uSamples);
      float angle = phase + float(i) * 2.3999632;
      vec2 uv = depthCenter(base + vec2(cos(angle), sin(angle)) * footprint * ring);
      if (!inFrame(uv)) continue;
      float sampleDepth = texture2D(uSceneDepth, uv).r;
      if (sampleDepth >= .999999) continue;
      vec3 q = positionAt(uv, sampleDepth);
      vec3 delta = q - p;
      float distance2 = dot(delta, delta);
      if (distance2 < .018 || distance2 > radius * radius) continue;
      vec3 l = delta * inversesqrt(distance2);
      float receiver = dot(n, l);
      if (receiver < .045) continue;
      vec3 sourceNormal = surfaceNormal(uv, q);
      float emitter = dot(sourceNormal, -l);
      if (emitter < .045) continue;
      if (!openSegment(p + n * .045, q + sourceNormal * .045)) continue;

      // The disk sample's solid angle, converted to source patch area; divide by pi
      // for a Lambertian receiver. Limit the weight of unresolved near-field patches.
      vec2 worldFootprint = 2. * footprint * -q.z / focal;
      float sourceViewCos = max(.3, dot(sourceNormal, normalize(-q)));
      float areaOverPi = worldFootprint.x * worldFootprint.y / (uSamples * sourceViewCos);
      float formFactor = min(.23, receiver * emitter * areaOverPi / (distance2 + .025));
      float rangeFade = 1. - smoothstep(radius * .68, radius, sqrt(distance2));
      vec3 radiance = clamp(texture2D(uSceneColor, uv).rgb, vec3(0.), vec3(2.5));
      incoming += radiance * (formFactor * rangeFade);
    }
    gl_FragColor = vec4(min(incoming, vec3(.6)), -p.z);
  }
`;

export const SCREEN_GI_RECEIVER_DECLARATIONS = /* glsl */ `
  uniform bool uDriftGiEnabled;
  uniform sampler2D uDriftGiResult;
  uniform mat4 uDriftGiProjection;
  uniform vec2 uDriftGiSize;
  vec3 driftGiTap(vec2 cell, float depth, float weight) {
    vec4 tap = texture2D(uDriftGiResult, (cell + .5) / uDriftGiSize);
    float gate = 1. - smoothstep(.035 + .008 * depth, .09 + .018 * depth, abs(tap.a - depth));
    return tap.rgb * (gate * weight);
  }
  vec3 driftBounce(vec3 viewPosition) {
    float depth = -viewPosition.z;
    if (depth > 36. || depth < .2) return vec3(0.);
    vec4 clip = uDriftGiProjection * vec4(viewPosition, 1.);
    vec2 uv = clip.xy / clip.w * .5 + .5;
    if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return vec3(0.);
    vec2 grid = uv * uDriftGiSize - .5;
    vec2 cell = floor(grid), f = fract(grid);
    // Depth-aware upsampling discards mismatched pixels without normalizing tiny
    // surviving weights (which would reintroduce halos around geometry edges).
    return driftGiTap(cell, depth, (1. - f.x) * (1. - f.y))
      + driftGiTap(cell + vec2(1., 0.), depth, f.x * (1. - f.y))
      + driftGiTap(cell + vec2(0., 1.), depth, (1. - f.x) * f.y)
      + driftGiTap(cell + 1., depth, f.x * f.y);
  }
`;
