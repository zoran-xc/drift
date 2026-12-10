import { CONVECTIVE_GLSL } from './convective-volume.js';

export const CLOUD_PARAMS_GLSL = /* glsl */ `
  uniform vec3 uSunDirection, uMoonDirection;
  uniform float uDaylight, uCloudCover, uCloudLayers, uStorm, uCloudLight, uStormCeiling, uCloudIndirect;
  uniform vec4 uCloudDrift, uCloudAltitudes, uCloudFront;
  uniform vec2 uHighCloudDrift, uCloudStructure;
  uniform vec3 uCloudBands;
`;

/**
 * One bounded convective volume, with filtered footprints for distant clouds
 * and the stratiform layers. Marine altitude is measured in relative units.
 */
export const CLOUD_GLSL = /* glsl */ `
  uniform highp sampler3D uCloudNoise;

  // One texture-space anchor for visible banks and light rays launched from the ocean.
  vec2 cloudWorldAnchor(vec2 worldXZ) {
    return worldXZ * .0046;
  }

  vec2 bankProjection(vec3 dir) {
    return dir.xz * (.245 * uCloudAltitudes.x / (max(0., dir.y) + .085));
  }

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

  // Thin edges stay wispy; condensed cloud rapidly gains optical depth
  // instead of letting the high cloud and blue sky show through its body.
  float cloudExtinction(float density) {
    return density * (1. + 3.6 * smoothstep(.07,.40,density));
  }

  struct CloudPalette {
    vec3 ambient;
    vec3 direct;
    vec3 rim;
  };

  CloudPalette cloudPalette(float sunAlign, vec3 sunColor, float warmth) {
    vec3 ambient = mix(vec3(.012,.021,.037), vec3(.145,.22,.31), uDaylight);
    ambient = mix(ambient, vec3(.082,.116,.167) * (.28 + .72 * uDaylight), uStorm);
    vec3 direct = mix(vec3(.058,.077,.112), mix(vec3(.85,.83,.78), sunColor * .81, warmth * .68), uDaylight);
    direct *= mix(1., .34, uStorm) * uCloudLight;
    vec3 rim = sunColor * pow(sunAlign, 9.) * mix(1.,.25,uStorm) * uDaylight * (.12 + .21 * warmth) * uCloudLight;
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
  vec4 marineDeck(vec3 dir, float mip, CloudPalette palette, vec2 anchor) {
    vec2 p = dir.xz * (.28 * uCloudAltitudes.x / (dir.y + .085)) + anchor;
    vec2 uv = vec2(p.x + p.y * .20, p.y * 1.30) + uCloudDrift.xy + vec2(.26,.71);
    uv += vec2(.16,.27) * sin(dot(p,vec2(1.60,-.92))) + vec2(.21,-.11) * sin(dot(p,vec2(.70,1.81)));
    vec3 field = textureLod(uCloudNoise, vec3(uv, .56), max(0., mip - .08)).rgb;
    // Catch the far side first; the bank sweeps from one horizon toward the zenith.
    float frontProjection = dot(dir.xz, uCloudFront.xy) / (dir.y + .19);
    float front = smoothstep(uCloudFront.z - .45, uCloudFront.z + .65,
      frontProjection + (field.g - .5) * .74) * uCloudFront.w;
    float deck = max(max(uCloudStructure.x, smoothstep(.34, .85, uCloudCover)), front * .85);
    float broken = (1. - uCloudStructure.x) * (1. - smoothstep(.14,.62,uStorm));
    float threshold = mix(.68, .35, deck) + broken * .075;
    float density = smoothstep(threshold, threshold + .17, mix(field.r, field.g, .30) + .11 * (field.b - .5));
    float horizonFade = smoothstep(.095,.26,dir.y);
    float alpha = density * deck * horizonFade * mix(.55,.98,max(uStorm, front * .7));
    alpha = mix(alpha, horizonFade * mix(.61,.97,density), uCloudStructure.x * uStorm);
    // A patchy deck changes the size of the gaps, not the opacity of every patch.
    float patches = (1. - exp(-2.4 * cloudExtinction(density))) * horizonFade;
    alpha = mix(alpha, patches, broken * smoothstep(.1,.64,deck));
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

  ${CONVECTIVE_GLSL}

  vec4 middleClouds(vec3 dir, float mip, vec2 anchor) {
    vec2 p = dir.xz * (.68 * uCloudAltitudes.z / (dir.y + .10)) + anchor;
    vec2 uv = vec2(p.x*.87 - p.y*.21, p.y*.84 + p.x*.27) + uCloudDrift.zw + vec2(.73,.46);
    uv += .16 * sin(vec2(dot(p,vec2(1.29,.78)),dot(p,vec2(.47,-1.56))));
    vec2 field = filteredVolumeField(vec3(uv, .42), mip + .37);
    // A moist mid-level deck closes the gaps into a veil, independently of the low deck.
    float front = smoothstep(.53,.94,uCloudLayers) * smoothstep(.18,.72,uStorm);
    float cover = smoothstep(.34,.90,uCloudLayers);
    float edge = mix(.65,.50,cover) - .13 * front;
    float density = smoothstep(edge, edge + .16, mix(field.r, field.g, .48));
    float alpha = 1. - exp(-2.3 * cloudExtinction(density));
    vec3 color = mix(vec3(.048,.065,.100), mix(vec3(.68,.76,.81),vec3(.40,.49,.59),front), uDaylight);
    return vec4(color, alpha * smoothstep(.34,.57,uCloudLayers) * smoothstep(.095,.29,dir.y));
  }

  vec4 upperClouds(vec3 dir, float mip, vec2 anchor) {
    vec2 p = dir.xz * (1.57 * uCloudAltitudes.w / (dir.y + .14)) + anchor;
    vec2 uv = vec2(.43 * p.x + .19 * p.y, .96 * p.y - .53 * p.x) + uHighCloudDrift;
    // Wind-stretched filaments bend and merge rather than repeating straight bands.
    uv += vec2(.23,.38) * sin(dot(p,vec2(.87,.69))) + vec2(-.12,.17) * sin(dot(p,vec2(1.41,-.82)));
    vec2 field = filteredVolumeField(vec3(uv, .83), mip + .60);
    float wisps = smoothstep(.058,.23,dir.y) * smoothstep(.37,.77,uCloudLayers);
    float thinVeil = smoothstep(.45,.93,uCloudLayers) * (1. - smoothstep(.30,.75,uStorm));
    float filament = smoothstep(.56,.76,mix(field.r,field.g,.55));
    float film = smoothstep(.42,.79,field.r);
    float density = mix(filament,film,thinVeil * .72);
    vec3 color = mix(vec3(.048,.063,.102), vec3(.79,.88,.96), uDaylight);
    return vec4(color, density * wisps * mix(.44, .13, uStorm));
  }

  float cloudColumnVisibility(vec3 light, vec2 anchor) {
    if (uCloudCover <= .018 || light.y <= .008) return 1.;
    const float SHADOW_LOD = .54;
    float visibility = 1.;
    CloudPalette unused = CloudPalette(vec3(0.), vec3(0.), vec3(0.));
    if (uStormCeiling < .985) {
      if (uCloudLayers > .18 && uCloudBands.z > .005)
        visibility *= 1. - upperClouds(light, SHADOW_LOD, anchor).a * uCloudBands.z;
      if (uCloudLayers > .34 && uCloudBands.y > .005)
        visibility *= 1. - middleClouds(light, SHADOW_LOD, anchor).a * uCloudBands.y;
      if (uCloudBands.x > .005 && uCloudStructure.x < .999)
        visibility *= 1. - convectiveClouds(light, bankProjection(light), SHADOW_LOD,
          light, unused, anchor).a * uCloudBands.x * (1. - uCloudStructure.x);
      if ((uCloudCover > .34 || uCloudFront.w > .01) && uCloudBands.x > .005)
        visibility *= 1. - marineDeck(light, SHADOW_LOD, unused, anchor).a * uCloudBands.x * (1. - .8 * uCloudStructure.y);
    }
    return visibility * (1. - uStormCeiling * smoothstep(.001,.055,light.y));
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
