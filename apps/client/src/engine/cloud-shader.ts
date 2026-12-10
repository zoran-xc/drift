/**
 * One bounded convective volume, with filtered footprints for distant clouds
 * and the stratiform layers. Marine altitude is measured in relative units.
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

  float cloudMass(vec3 field, float h, float threshold, float tower) {
    if (h <= 0. || h >= 1.) return 0.;
    // Low flat condensation level, then increasingly broken lobes at the crown.
    float base = smoothstep(0., .13, h);
    float crown = smoothstep(.25, 1., h);
    float edge = field.r + (field.g - .50) * .33 - crown * mix(.26, .16, tower) - threshold;
    float erosion = (field.b - .54) * mix(.28,.21,tower);
    return base * smoothstep(-.012, .105, edge + erosion);
  }

  float cloudVolumeMass(vec3 p, float h, float threshold, float tower) {
    if (h <= 0. || h >= 1.) return 0.;
    return cloudMass(textureLod(uCloudNoise, p, 0.).rgb, h, threshold, tower);
  }

  struct CloudPalette {
    vec3 ambient;
    vec3 direct;
    vec3 rim;
  };

  CloudPalette cloudPalette(float sunAlign, vec3 sunColor, float warmth) {
    vec3 ambient = mix(vec3(.012,.021,.037), vec3(.20,.30,.40), uDaylight);
    ambient = mix(ambient, vec3(.082,.116,.167) * (.28 + .72 * uDaylight), uStorm);
    vec3 direct = mix(vec3(.058,.077,.112), mix(vec3(.85,.83,.78), sunColor * .81, warmth * .68), uDaylight);
    direct *= mix(1., .26, uStorm);
    vec3 rim = sunColor * pow(sunAlign, 9.) * mix(1.,.25,uStorm) * uDaylight * (.12 + .21 * warmth);
    return CloudPalette(ambient, direct, rim);
  }

  vec3 cloudLighting(CloudPalette palette, float direct, float altitude) {
    vec3 ambient = palette.ambient * mix(.73,1.27,altitude);
    return ambient + palette.direct * direct + palette.rim * direct * direct;
  }

  vec2 filteredVolumeField(vec3 p, float lod) {
    return textureLod(uCloudNoise, p, lod).rg;
  }

  // Base heights of ~0.7, ~1.1, ~3.4 and ~8 altitude units are projected
  // independently, so the layers have different apparent sizes and motion.
  vec4 marineDeck(vec3 dir, float mip, CloudPalette palette) {
    vec2 p = dir.xz * (.28 / (dir.y + .085));
    vec2 uv = vec2(p.x + p.y * .20, p.y * 1.30) + uCloudDrift.xy + vec2(.26,.71);
    uv += vec2(.16,.27) * sin(dot(p,vec2(1.60,-.92))) + vec2(.21,-.11) * sin(dot(p,vec2(.70,1.81)));
    vec3 field = textureLod(uCloudNoise, vec3(uv, .56), max(0., mip - .08)).rgb;
    float deck = smoothstep(.34, .85, uCloudCover);
    float threshold = mix(.68, .35, deck);
    float density = smoothstep(threshold, threshold + .17, mix(field.r, field.g, .30) + .11 * (field.b - .5));
    float alpha = density * deck * smoothstep(.068,.22,dir.y) * mix(.59,.94,uStorm);
    float light = .68 - density * .38 + .30 * (field.b - .50);
    #if DRIFT_CLOUD_QUALITY > 0
      if (alpha > .04 && dir.y > .24) {
        // Oblique directional probe on the thin stratiform footprint, not a second march.
        vec3 key = mix(uMoonDirection, uSunDirection, uDaylight);
        vec2 shift = vec2(key.x + key.z * .20, key.z * 1.30);
        vec2 sunward = filteredVolumeField(vec3(uv + shift * .059, .59 + .04 * key.y), mip);
        float blocker = smoothstep(threshold, threshold + .17, mix(sunward.r, sunward.g, .30));
        light *= mix(1., exp(-1.44 * blocker), smoothstep(.24, .47, dir.y));
      }
    #endif
    return vec4(cloudLighting(palette, light, .37), alpha);
  }

  vec4 convectiveImpostor(vec2 enter, vec2 delta, float lod, float threshold,
                          float tower, float opacity, CloudPalette palette) {
    // The same footprint and extinction as the nearby volume, filtered when distant.
    vec3 field = textureLod(uCloudNoise, vec3(enter + delta * .31, .29), lod).rgb;
    float density = cloudMass(field, .32, threshold - .027, tower);
    float light = .75 - .52 * density + .18 * (field.b - .50);
    return vec4(cloudLighting(palette, light, .42),
      1. - exp(-density * mix(3.2, 4.8, tower) * opacity));
  }

  vec4 convectiveClouds(vec3 dir, vec2 projection, float mip, vec3 key, CloudPalette palette) {
    float y = dir.y;
    float reach = 1. / (y + .085);
    float tower = smoothstep(.23, .87, uStorm);
    // Start at the same base; storm growth extends upward instead of scaling the whole slab.
    vec2 enter = projection + uCloudDrift.xy;
    vec2 delta = projection * mix(.26, 1.70, tower);
    float opacity = smoothstep(.04,.28,uCloudCover) * smoothstep(.065,.24,y);
    float threshold = mix(.659, .505, smoothstep(.26,.92,uCloudCover));
    float nearWeight = smoothstep(.16, .40, y);
    float farMip = max(mip, mix(1.65, 0., nearWeight));
    #if DRIFT_CLOUD_QUALITY == 0
      return convectiveImpostor(enter, delta, farMip, threshold, tower, opacity, palette);
    #else
      vec4 farCloud = vec4(0.);
      if (nearWeight < .999) {
        farCloud = convectiveImpostor(enter, delta, farMip, threshold, tower, opacity, palette);
        if (nearWeight < .001) return farCloud;
      }
      #if DRIFT_CLOUD_QUALITY == 1
        const int STEPS = 5;
      #else
        const int STEPS = 10;
      #endif
      float probeWeight = smoothstep(.40, .81, nearWeight);
      float depth = mix(.30, .53, tower);
      float rise = .11 + .24 * max(key.y,0.);
      vec3 lightOffset = vec3(key.xz * .115, rise * depth);
      #if DRIFT_CLOUD_QUALITY == 1
        float direct = 1.;
        if (probeWeight > .001) {
          // Stable point within the cloud base profile. Latching to the first
          // nonzero march step makes neighboring pixels jump between probes.
          const float LIGHT_H = .40;
          vec3 probe = vec3(enter + delta * LIGHT_H, .16 + LIGHT_H * depth) + lightOffset;
          float blocker = cloudVolumeMass(probe, LIGHT_H + rise, threshold, tower);
          direct = mix(1., exp(-2.25 * blocker), probeWeight);
        }
      #endif
      vec3 accum = vec3(0.);
      float transmission = 1.;
      float stepCount = floor(mix(2., float(STEPS), smoothstep(.16,.85,nearWeight)) + .5);
      float stepOpacity = min(2.1, .87 + reach * .21) * mix(5.0, 7.0, tower) * opacity / stepCount;
      float jitter = (volumeField(vec3(dir.xz * 1.3 + .19, .87)).g - .5) * .60;
      for (int i = 0; i < STEPS; ++i) {
        if (float(i) >= stepCount) break;
        float h = (float(i) + .5 + jitter) / stepCount;
        vec3 samplePos = vec3(enter + delta * h, .16 + h * depth);
        float density = cloudVolumeMass(samplePos, h, threshold, tower);
        if (density < .002) continue;
        // Beer attenuation through the sunward sample dims interiors, while
        // a thin directly lit crest still receives most of the key light.
        float light = .77 - .51 * density;
        #if DRIFT_CLOUD_QUALITY == 1
          light *= direct;
        #else
          if (probeWeight > .001) {
            float blocker = cloudVolumeMass(samplePos + lightOffset, h + rise, threshold, tower);
            light *= mix(1., exp(-2.25 * blocker), probeWeight);
          }
        #endif
        float absorbed = 1. - exp(-density * stepOpacity);
        accum += transmission * absorbed * cloudLighting(palette, light, h);
        transmission *= 1. - absorbed;
        if (transmission < .025) break;
      }
      float alpha = mix(farCloud.a, 1. - transmission, nearWeight);
      vec3 light = mix(farCloud.rgb * farCloud.a, accum, nearWeight);
      return vec4(light / max(alpha, .0001), alpha);
    #endif
  }

  vec4 middleClouds(vec3 dir, float mip) {
    vec2 p = dir.xz * (.68 / (dir.y + .10));
    vec2 uv = vec2(p.x*.87 - p.y*.21, p.y*.84 + p.x*.27) + uCloudDrift.zw + vec2(.73,.46);
    uv += .16 * sin(vec2(dot(p,vec2(1.29,.78)),dot(p,vec2(.47,-1.56))));
    vec2 field = filteredVolumeField(vec3(uv, .42), mip + .37);
    // A moist mid-level deck closes the gaps into a veil, independently of the low deck.
    float front = smoothstep(.53,.94,uCloudLayers) * smoothstep(.18,.72,uStorm);
    float edge = mix(.54,.37,front);
    float density = smoothstep(edge, edge + .16, mix(field.r, field.g, .48));
    float coverage = smoothstep(.34,.81,uCloudLayers) * mix(.54,.80,front);
    vec3 color = mix(vec3(.048,.065,.100), mix(vec3(.68,.76,.81),vec3(.40,.49,.59),front), uDaylight);
    return vec4(color, density * coverage * smoothstep(.095,.29,dir.y));
  }

  vec4 upperClouds(vec3 dir, float mip) {
    vec2 p = dir.xz * (1.57 / (dir.y + .14));
    vec2 uv = vec2(.29 * p.x + .12 * p.y, 1.02 * p.y - .63 * p.x) + uHighCloudDrift;
    // Wind-stretched filaments bend and merge rather than repeating straight bands.
    uv += vec2(.23,.38) * sin(dot(p,vec2(.87,.69))) + vec2(-.12,.17) * sin(dot(p,vec2(1.41,-.82)));
    vec2 field = filteredVolumeField(vec3(uv, .83), mip + .60);
    float wisps = smoothstep(.058,.23,dir.y) * smoothstep(.37,.77,uCloudLayers);
    float thinVeil = smoothstep(.45,.93,uCloudLayers) * (1. - smoothstep(.30,.75,uStorm));
    float filament = smoothstep(.52,.74,mix(field.r,field.g,.66));
    float film = smoothstep(.29,.75,field.r);
    float density = mix(filament,film,thinVeil * .72);
    vec3 color = mix(vec3(.048,.063,.102), vec3(.79,.88,.96), uDaylight);
    return vec4(color, density * wisps * mix(.44, .13, uStorm));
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
