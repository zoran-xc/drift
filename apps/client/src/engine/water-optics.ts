/** Depth-aware refraction and local reflection, shared by both ocean surfaces. */
export const OPTICS_FUNCTIONS = /* glsl */ `
  uniform sampler2D uOpticsScene;
  uniform sampler2D uOpticsDepth;
  uniform vec2 uOpticsViewport;
  uniform mat4 uOpticsProjection;
  uniform mat4 uOpticsInvProjection;
  uniform mat4 uOpticsCameraWorld;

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

  vec3 opticsRefraction(vec2 uv, vec3 surface, vec3 V, vec3 N, vec3 volumeColor) {
    float directDepth = texture2D(uOpticsDepth, uv).r;
    if (directDepth >= .99999) return volumeColor;
    vec3 direct = opticsViewAt(uv, directDepth);
    if (surface.z - direct.z <= .025) return volumeColor;

    // Snell's law at the air/water boundary. A short probe keeps distortion
    // near the matching portion of the captured scene instead of across the deck.
    vec3 bent = refract(-V, N, 1. / 1.333);
    vec2 offset = opticsProject(surface + bent * clamp(length(direct - surface) * .58, .25, 4.0)) - uv;
    vec2 warped = uv + clamp(offset, vec2(-.062), vec2(.062));
    if (insideOptics(warped)) {
      float warpedDepth = texture2D(uOpticsDepth, warped).r;
      if (warpedDepth < .99999) {
        vec3 hit = opticsViewAt(warped, warpedDepth);
        // Foreground rejection prevents above-water deck pixels being dragged into water.
        // Reject large depth jumps as well: on silhouettes, keep the undistorted hit.
        if (surface.z - hit.z > .055 && abs(hit.z - direct.z) < 2.6) {
          uv = warped;
          direct = hit;
        }
      }
    }

    float path = min(25., length(direct - surface));
    vec3 transmittance = exp(-vec3(.47, .16, .10) * path);
    return mix(volumeColor, texture2D(uOpticsScene, uv).rgb,
      transmittance * smoothstep(.025, .12, surface.z - direct.z));
  }

  vec3 opticsReflection(vec3 surface, vec3 V, vec3 N, vec3 worldSurface, vec3 env) {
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
      float depth = texture2D(uOpticsDepth, uv).r;
      if (depth >= .99999) { lastDifference = -1.; continue; }
      vec3 hit = opticsViewAt(uv, depth);
      float difference = hit.z - point.z;
      if (lastDifference < 0. && difference >= 0. && difference < (.33 + stepIndex * .15)) {
        vec3 hitWorld = (uOpticsCameraWorld * vec4(hit, 1.)).xyz;
        if (hitWorld.y > worldSurface.y + .10) {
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

export const OPTICS_COLOR = /* glsl */ `
  vec3 color = mix(glass, reflected, clamp(fresnel*.70+.10,0.,.92));
  if (gl_FrontFacing) {
    vec2 uv = gl_FragCoord.xy / uOpticsViewport;
    vec3 surface = (viewMatrix * vec4(vWorldPos, 1.)).xyz;
    vec3 viewNormal = normalize(mat3(viewMatrix) * N);
    vec3 viewEye = normalize(-surface);
    vec3 bodyLight = mix(glass, uDeepColor * (.30 + .42 * daylight), .30);
    vec3 transmission = opticsRefraction(uv, surface, viewEye, viewNormal, bodyLight);
    vec3 reflectance = reflected;
    if (fresnel > .075 && dist < 38.) {
      reflectance = opticsReflection(surface, viewEye, viewNormal, vWorldPos, reflected);
    }
    color = mix(transmission, reflectance, fresnel);
  }
`;
