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
    // A short water path should not push a shallow silhouette a fixed meter sideways.
    // Use the straight hit to estimate travel, but fetch color only at the final sample.
    vec2 straightUV = opticsTexel(uv);
    float straightRaw = texture2D(uOpticsDepth, straightUV).r;
    vec3 bent = refract(-V, N, 1. / 1.333);
    float travel = .90;
    if (straightRaw < .99999) {
      vec3 straightHit = opticsViewAt(straightUV, straightRaw);
      float straightDepth = dot(surfaceNormal, surface - straightHit);
      // Reduced-resolution capture samples a neighboring camera ray. Comparing its
      // camera z with this pixel rejects valid fragments as a wave crosses a plank.
      // Use the geometric tangent plane; let the main depth test resolve the contact.
      if (abs(straightDepth) <= .025) return texture2D(uOpticsScene, straightUV).rgb;
      if (straightDepth > 0.) {
        travel = min(travel, straightDepth / max(.25, -dot(surfaceNormal, bent)));
      }
    }
    vec2 offset = opticsProject(surface + bent * travel) - uv;
    vec2 warped = uv + clamp(offset, vec2(-.055), vec2(.055));
    vec2 sampleUV = insideOptics(warped) ? opticsTexel(warped) : straightUV;
    float raw = texture2D(uOpticsDepth, sampleUV).r;
    if (raw >= .99999) return volumeColor;
    vec3 hit = opticsViewAt(sampleUV, raw);
    float signedDepth = dot(surfaceNormal, surface - hit);
    if (signedDepth <= 0.) {
      // Redirect above-water leakage, but never restore a silhouette when the warped ray misses.
      sampleUV = straightUV;
      if (straightRaw >= .99999) return volumeColor;
      hit = opticsViewAt(sampleUV, straightRaw);
      signedDepth = dot(surfaceNormal, surface - hit);
    }
    if (signedDepth <= 0.) return volumeColor;

    float path = min(25., length(hit - surface));
    // Beer–Lambert extinction: little color cast at the surface, warm wavelengths
    // disappear sooner farther down. Preserve the established deep-water coefficients.
    vec3 extinction = mix(vec3(.19, .13, .10), vec3(.47, .16, .10), smoothstep(.20, 1.10, path));
    vec3 transmittance = exp(-extinction * path);
    return mix(volumeColor, texture2D(uOpticsScene, sampleUV).rgb, transmittance);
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
