/** Depth-aware refraction and local reflection, shared by both ocean surfaces. */
export const OPTICS_FUNCTIONS = /* glsl */ `
  uniform sampler2D uOpticsScene;
  uniform sampler2D uOpticsDepth;
  uniform vec2 uOpticsViewport, uOpticsCaptureSize;
  uniform mat4 uOpticsProjection;
  uniform mat4 uOpticsInvProjection;

  bool insideOptics(vec2 uv) {
    return all(greaterThan(uv, vec2(.002))) && all(lessThan(uv, vec2(.998)));
  }

  vec3 opticsViewAt(vec2 uv, float depth) {
    vec4 view = uOpticsInvProjection * vec4(uv * 2. - 1., depth * 2. - 1., 1.);
    return view.xyz / view.w;
  }

  vec2 opticsProject(vec3 point) {
    vec4 clip = uOpticsProjection * vec4(point, 1.);
    return clip.xy / clip.w * .5 + .5;
  }

  vec2 opticsTexel(vec2 uv) {
    return (floor(uv * uOpticsCaptureSize) + .5) / uOpticsCaptureSize;
  }

  vec3 opticsRefraction(vec2 uv, vec3 surface, vec3 V, vec3 N, vec3 surfaceNormal, vec3 volumeColor) {
    // Keep the warp independent of object depth so a silhouette cannot be sampled at two positions.
    vec3 bent = refract(-V, N, 1. / 1.333);
    vec2 offset = opticsProject(surface + bent * .90) - uv;
    vec2 warped = uv + clamp(offset, vec2(-.055), vec2(.055));
    vec2 sampleUV = opticsTexel(insideOptics(warped) ? warped : uv);
    float raw = texture2D(uOpticsDepth, sampleUV).r;
    if (raw >= .99999) return volumeColor;
    vec3 hit = opticsViewAt(sampleUV, raw);
    float signedDepth = dot(surfaceNormal, surface - hit);
    if (signedDepth < 0. || surface.z - hit.z < .02) {
      // Redirect above-water leakage, but never restore a silhouette when the warped ray misses.
      sampleUV = opticsTexel(uv);
      raw = texture2D(uOpticsDepth, sampleUV).r;
      if (raw >= .99999) return volumeColor;
      hit = opticsViewAt(sampleUV, raw);
      signedDepth = dot(surfaceNormal, surface - hit);
    }
    if (signedDepth <= 0. || surface.z - hit.z < .02) return volumeColor;

    float path = min(25., length(hit - surface));
    vec3 transmittance = exp(-vec3(.47, .16, .10) * path);
    return mix(volumeColor, texture2D(uOpticsScene, sampleUV).rgb,
      transmittance * smoothstep(0., .055, signedDepth));
  }

  vec3 opticsReflection(vec3 surface, vec3 V, vec3 N, vec3 surfaceNormal, vec3 env) {
    vec3 rayDir = reflect(-V, N);
    vec3 start = surface + N * .08;
    float lastDifference = -1.;
    // Short local rays can see the visible raft. Off-screen/sky hits use the
    // existing environment color rather than smearing edge pixels across the ocean.
    #ifdef DRIFT_DEFAULT_WATER
      const int REFLECTION_STEPS = 9;
    #else
      const int REFLECTION_STEPS = 12;
    #endif
    for (int i = 0; i < REFLECTION_STEPS; i++) {
      float stepIndex = float(i);
      vec3 point = start + rayDir * (.12 + stepIndex * stepIndex * .12);
      if (point.z >= -.1) break;
      vec2 uv = opticsProject(point);
      if (!insideOptics(uv)) break;
      uv = opticsTexel(uv);
      float depth = texture2D(uOpticsDepth, uv).r;
      if (depth >= .99999) { lastDifference = -1.; continue; }
      vec3 hit = opticsViewAt(uv, depth);
      float difference = hit.z - point.z;
      if (lastDifference < 0. && difference >= 0. && difference < (.33 + stepIndex * .15)) {
        if (dot(surfaceNormal, hit - surface) > .10) {
          float border = min(min(uv.x, uv.y), min(1.-uv.x, 1.-uv.y));
          float trust = smoothstep(.01,.12,border) * (1.-smoothstep(7.,15.,length(hit - surface)));
          return mix(env, texture2D(uOpticsScene, uv).rgb, trust);
        }
      }
      lastDifference = difference;
    }
    return env;
  }
`;
