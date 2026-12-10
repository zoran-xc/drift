/**
 * Bounded one-slab volume, not a whole-sky raymarch. Low samples the same shape
 * as an impostor; medium integrates extinction; high adds short light probes.
 */
export const CLOUD_GLSL = /* glsl */ `
  uniform highp sampler3D uCloudNoise;

  vec2 volumeField(vec3 p) {
    return texture(uCloudNoise, p).rg;
  }

  float cloudMass(vec3 fieldPosition, float altitude) {
    if (altitude <= 0.0 || altitude >= 1.0) return 0.0;
    vec2 field = volumeField(fieldPosition);
    float profile = smoothstep(.00, .25, altitude) * (1.0 - smoothstep(.56, 1., altitude));
    float fairWeather = 4. * uCloudCover * (1. - uCloudCover);
    float threshold = mix(.80, .30, uCloudCover) - .055 * fairWeather + (1. - profile) * .27;
    return smoothstep(threshold, threshold + .135, field.r + (.49 - field.g) * .23) * profile;
  }

  vec3 cloudLighting(float lighting, float height, float sunAlign, vec3 sunColor, float warmth) {
    float storm = uStorm;
    vec3 top = mix(vec3(.090,.119,.180), vec3(.98,.97,.93), uDaylight);
    vec3 base = mix(vec3(.012,.021,.038), vec3(.28,.40,.53), uDaylight);
    top = mix(top, vec3(.25,.32,.42) * (.28 + .72 * uDaylight), storm);
    base = mix(base, vec3(.077,.113,.165) * (.23 + .77 * uDaylight), storm);
    vec3 lit = mix(base, top, clamp(lighting * .77 + height * .3, 0., 1.));
    float rim = pow(sunAlign, 8.0) * lighting * (1. - .66 * storm) * uDaylight;
    return lit + sunColor * rim * (.10 + .20 * warmth);
  }

  vec4 lowClouds(vec3 dir, vec3 sun, vec3 moon, vec3 sunColor, float sunAlign, float warmth) {
    // Treat the marine boundary layer as gently curving near the horizon. The
    // projection and horizon fade avoid unbounded ray lengths at y=0.
    float y = max(dir.y, 0.);
    float reach = 1. / (y + .085);
    vec2 wind = uCloudDrift * .11;
    vec2 enter = dir.xz * (.50 * reach * .34) + wind;
    vec2 delta = dir.xz * (.39 * reach * .34);
    float fade = smoothstep(.008,.105,y);
    float opacity = smoothstep(.018,.165,uCloudCover) * fade;

    #if DRIFT_CLOUD_QUALITY == 0
      vec2 point = enter + delta * .45;
      float amount = cloudMass(vec3(point, .29), .45);
      float light = .72 + (volumeField(vec3(point + sun.xz * .027, .34)).g - .65) * .68;
      return vec4(cloudLighting(light,.48,sunAlign,sunColor,warmth), 1. - exp(-amount * 3.6 * opacity));
    #else
      #if DRIFT_CLOUD_QUALITY == 1
        const int STEPS = 5;
      #else
        const int STEPS = 10;
      #endif
      vec3 accum = vec3(0.);
      float transmission = 1.;
      float stepOpacity = min(2.1, .87 + reach * .21) * 4.4 * opacity / float(STEPS);
      // Fractional substeps from a smooth directional field reduce parallel
      // contours without temporal shimmer or screen-space pixel noise.
      float jitter = (volumeField(vec3(dir.xz * 1.3 + .19, .87)).g - .5) * .65;
      for (int i = 0; i < STEPS; ++i) {
        float h = (float(i) + .5 + jitter) / float(STEPS);
        vec2 footprint = enter + delta * h;
        vec3 samplePos = vec3(footprint, .13 + h * .40);
        float density = cloudMass(samplePos, h);
        if (density < .002) continue;
        float light = 1.0 - .57 * density;
        #if DRIFT_CLOUD_QUALITY == 2
          vec3 key = mix(moon, sun, uDaylight);
          vec3 offset = vec3(key.xz * .047, (abs(key.y) + .22) * .12);
          // Beer attenuation approximates local self-shadowing using just two probes.
          float probeA = cloudMass(samplePos + offset, h + offset.z * 2.5);
          float probeB = cloudMass(samplePos + offset * 2.3, h + offset.z * 5.75);
          light = exp(-(probeA * .88 + probeB * .57));
        #endif
        float absorbed = 1. - exp(-density * stepOpacity);
        accum += transmission * absorbed * cloudLighting(light, h, sunAlign, sunColor, warmth);
        transmission *= 1. - absorbed;
        if (transmission < .025) break;
      }
      float alpha = 1. - transmission;
      return vec4(accum / max(alpha, .0001), alpha);
    #endif
  }

  vec4 upperClouds(vec3 dir) {
    vec2 p = dir.xz / (max(dir.y, 0.) + .17);
    vec2 drift = vec2(uCloudDrift.y, -uCloudDrift.x * .32) * .09;
    vec2 noiseCoord = p * vec2(.32, .57) + drift + vec2(.47, .24);
    vec2 pattern = volumeField(vec3(noiseCoord, .83));
    float strand = volumeField(vec3(noiseCoord * vec2(.75, 1.7) + .34 * pattern.r, .68)).g;
    float density = smoothstep(.59, .73, mix(pattern.r, strand, .37) + uCloudCover * .075);
    float alpha = density * smoothstep(.025, .16, dir.y) * uCloudLayers * .83;
    vec3 color = mix(vec3(.047,.064,.105), vec3(.80,.88,.95), uDaylight);
    return vec4(mix(color, color * vec3(.60,.70,.83), uStorm), alpha);
  }

  vec3 galacticLight(vec3 dir, float starVis) {
    // A tilted great-circle viewed from within the disk: granular light with a
    // crooked dark dust lane, not an illustrated spiral outside the sky.
    vec3 normal = normalize(vec3(.69, .68, .23));
    float span = dot(dir, normal);
    if (abs(span) > .46) return vec3(0.);
    vec2 dust = volumeField(dir * .77 + vec3(.56,.29,.11));
    float fineDust = volumeField(dir * 3.1 + vec3(.49,.17,.32)).g;
    float core = smoothstep(.05,.92,dot(dir, normalize(vec3(-.25,.51,-.82))));
    float width = .095 + .12 * core;
    float haze = exp(-pow(abs(span) / width, 1.77));
    float lane = (1. - smoothstep(.008, .055, abs(span + (dust.g-.50)*.12 + (fineDust-.50)*.031)))
      * (.18 + .57 * smoothstep(.29, .67, dust.r));
    float granules = .12 + .88 * smoothstep(.24,.71,dust.r * .60 + fineDust * .40);
    vec3 color = mix(vec3(.036,.050,.096), vec3(.082,.076,.114), core);
    return color * haze * granules * (1.-lane) * starVis;
  }
`;
