/**
 * Bounded one-slab volume, not a whole-sky raymarch. Low samples the same shape
 * as an impostor; medium integrates extinction; high adds short light probes.
 */
export const CLOUD_GLSL = /* glsl */ `
  uniform highp sampler3D uCloudNoise;

  vec2 volumeField(vec3 p) {
    return textureLod(uCloudNoise, p, 0.).rg;
  }

  // Explicit mip levels stay well-defined inside divergent shading branches.
  float cloudPixelMip(vec2 projected) {
    vec2 dx = dFdx(projected);
    vec2 dy = dFdy(projected);
    float texels = float(textureSize(uCloudNoise, 0).x);
    return clamp(log2(max(1., max(length(dx), length(dy)) * texels)), 0., 3.);
  }

  float cloudMass(vec2 field, float altitude, float softness) {
    if (altitude <= 0.0 || altitude >= 1.0) return 0.0;
    float profile = smoothstep(.00, .25, altitude) * (1.0 - smoothstep(.56, 1., altitude));
    float fairWeather = 4. * uCloudCover * (1. - uCloudCover);
    float threshold = mix(.80, .30, uCloudCover) - .055 * fairWeather + (1. - profile) * .27;
    return smoothstep(threshold - .026 * softness, threshold + .135 + .035 * softness,
      field.r + (.49 - field.g) * mix(.23, .10, softness)) * profile;
  }

  float cloudVolumeMass(vec3 p, float y) {
    if (y <= 0. || y >= 1.) return 0.;
    return cloudMass(volumeField(p), y, 0.);
  }

  struct CloudPalette {
    vec3 top;
    vec3 base;
    vec3 rim;
  };

  CloudPalette cloudPalette(float sunAlign, vec3 sunColor, float warmth) {
    vec3 top = mix(vec3(.090,.119,.180), vec3(.98,.97,.93), uDaylight);
    vec3 base = mix(vec3(.012,.021,.038), vec3(.28,.40,.53), uDaylight);
    top = mix(top, vec3(.25,.32,.42) * (.28 + .72 * uDaylight), uStorm);
    base = mix(base, vec3(.077,.113,.165) * (.23 + .77 * uDaylight), uStorm);
    vec3 rim = sunColor * (pow(sunAlign, 8.) * (1. - .66 * uStorm) * uDaylight * (.10 + .20 * warmth));
    return CloudPalette(top, base, rim);
  }

  vec3 cloudLighting(CloudPalette palette, float lighting, float altitude) {
    return mix(palette.base, palette.top, clamp(lighting * .77 + altitude * .30, 0., 1.))
      + palette.rim * lighting;
  }

  vec2 filteredVolumeField(vec3 p, float lod) {
    return textureLod(uCloudNoise, p, lod).rg;
  }

  vec4 marineImpostor(vec2 enter, vec2 delta, float lod, float softness, float opacity,
                     CloudPalette palette) {
    // One filtered footprint instead of repeating density and shadow probes.
    vec2 field = filteredVolumeField(vec3(enter + delta * .45, .31), lod);
    float density = cloudMass(field, .47, softness);
    float light = .83 - density * .43;
    return vec4(cloudLighting(palette, light, .48),
      1. - exp(-density * mix(3.6, 5.0, softness) * opacity));
  }

  vec4 lowClouds(vec3 dir, vec2 projection, float mip, vec3 sun, vec3 moon,
                 vec3 sunColor, float sunAlign, float warmth) {
    // The camera angle sets travel through the marine slab. Far bands soften
    // and drop to the impostor; FOV and framebuffer size come from the ray derivatives.
    float y = max(dir.y, 0.);
    float reach = 1. / (y + .085);
    vec2 enter = projection * .5 + uCloudDrift * .11;
    vec2 delta = projection * .39;
    float opacity = smoothstep(.018,.165,uCloudCover) * smoothstep(.008,.105,y);
    float nearWeight = smoothstep(.165, .40, y);
    float farMip = max(mip, mix(1.55, 0., nearWeight));
    CloudPalette palette = cloudPalette(sunAlign, sunColor, warmth);
    vec4 farCloud = vec4(0.);
    #if DRIFT_CLOUD_QUALITY == 0
      return marineImpostor(enter, delta, farMip, 1. - nearWeight, opacity, palette);
    #else
      if (nearWeight < .999) {
        farCloud = marineImpostor(enter, delta, farMip, 1. - nearWeight, opacity, palette);
        if (nearWeight < .001) return farCloud;
      }
      #if DRIFT_CLOUD_QUALITY == 1
        const int STEPS = 5;
      #else
        const int STEPS = 10;
        float probeWeight = smoothstep(.45, .87, nearWeight);
        vec3 key = mix(moon, sun, uDaylight);
        vec3 offset = vec3(key.xz * .047, (abs(key.y) + .22) * .12);
      #endif
      vec3 accum = vec3(0.);
      float transmission = 1.;
      // Use a shorter march where the filtered distant layer still supplies most of the coverage.
      float stepCount = floor(mix(2., float(STEPS), smoothstep(.16,.85,nearWeight)) + .5);
      float stepOpacity = min(2.1, .87 + reach * .21) * 4.4 * opacity / stepCount;
      // Fractional substeps from a smooth directional field reduce parallel contours.
      float jitter = (volumeField(vec3(dir.xz * 1.3 + .19, .87)).g - .5) * .65;
      for (int i = 0; i < STEPS; ++i) {
        if (float(i) >= stepCount) break;
        float h = (float(i) + .5 + jitter) / stepCount;
        vec3 samplePos = vec3(enter + delta * h, .13 + h * .40);
        float density = cloudVolumeMass(samplePos, h);
        if (density < .002) continue;
        float light = 1.0 - .57 * density;
        #if DRIFT_CLOUD_QUALITY == 2
          if (probeWeight > .001) {
            float endA = h + offset.z * 2.5;
            float endB = h + offset.z * 5.75;
            float probeA = cloudVolumeMass(samplePos + offset, endA);
            float probeB = cloudVolumeMass(samplePos + offset * 2.3, endB);
            light = mix(light, exp(-(probeA * .88 + probeB * .57)), probeWeight);
          }
        #endif
        float absorbed = 1. - exp(-density * stepOpacity);
        accum += transmission * absorbed * cloudLighting(palette, light, h);
        transmission *= 1. - absorbed;
        if (transmission < .025) break;
      }
      // Blend premultiplied coverage so a thin distant edge doesn't darken the volume.
      float alpha = mix(farCloud.a, 1. - transmission, nearWeight);
      vec3 light = mix(farCloud.rgb * farCloud.a, accum, nearWeight);
      return vec4(light / max(alpha, .0001), alpha);
    #endif
  }

  vec4 upperClouds(vec3 dir, float mip) {
    vec2 p = dir.xz / (max(dir.y, 0.) + .17);
    vec2 drift = vec2(uCloudDrift.y, -uCloudDrift.x * .32) * .09;
    vec2 noiseCoord = p * vec2(.32, .57) + drift + vec2(.47, .24);
    float cirrusDetail = smoothstep(.10,.28,dir.y);
    float cirrusMip = max(mip, mix(1.35, .0, cirrusDetail));
    vec2 pattern = filteredVolumeField(vec3(noiseCoord, .83), cirrusMip);
    float field = pattern.r;
    if (cirrusDetail > .001) {
      float strand = volumeField(vec3(noiseCoord * vec2(.75, 1.7) + .34 * pattern.r, .68)).g;
      field = mix(field, strand, .37 * cirrusDetail);
    }
    float density = smoothstep(.585, .74, field + uCloudCover * .075);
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
