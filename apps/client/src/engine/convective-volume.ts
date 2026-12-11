/** Shape a thick cloud from a continuous horizontal weather footprint. */
export const CONVECTIVE_GLSL = /* glsl */ `
  float cloudFootprint(vec2 p, float lod) {
    // The old marine silhouettes come from this connected noise field:
    // preserve the broad shape instead of reseeding it as separate puffs.
    vec3 map = textureLod(uCloudNoise, vec3(p, .25), lod).rgb;
    return map.r + (map.g - .5) * .29 + (map.b - .5) * .20;
  }

  float bankProfile(float footprint, float h, float edge, float tower) {
    float fill = smoothstep(-.035,.19,footprint - edge);
    float top = mix(.30,1.0, smoothstep(-.062,.235,footprint-edge)) + .10 * tower;
    float base = .024 + .065 * (1.-fill);
    return fill * smoothstep(base,base+.28,h) * (1.-smoothstep(top-.29,top+.085,h));
  }

  float bankDensity(vec3 pos, float lod, float edge, float tower, float fine) {
    if (pos.z < .012 || pos.z > 1.14) return 0.;
    float cover = cloudFootprint(pos.xy,lod);
    float profile = bankProfile(cover,pos.z,edge,tower);
    if (cover < edge-.075 || fine < .01) return profile;
    // Erosion mostly roughens the shoulders and rim, not the entire silhouette.
    vec2 granules = textureLod(uCloudNoise,vec3(pos.xy*3.2 + vec2(.34,.19),.12+pos.z*.59),lod*.56).gb;
    float erosion = (granules.x-.50)*.10 + (granules.y-.52)*.095;
    return bankProfile(cover+erosion*fine,pos.z+(granules.y-.51)*.12*fine,edge,tower);
  }

  vec4 farBank(vec2 base, vec2 span, float lod, float edge, float tower, float presence,
               vec3 key, CloudPalette palette) {
    vec2 center = base + span*.29;
    float fill = smoothstep(-.023,.13,cloudFootprint(center,lod)-edge);
    if (fill < .006) return vec4(0.);
    float front = smoothstep(-.02,.17,cloudFootprint(center + key.xz*.058,lod+.1)-edge);
    float direct = .30 + .57*(1.-front)*smoothstep(.06,.53,fill);
    float depth = cloudExtinction(fill) * (2.4 + tower) * sqrt(uCloudAltitudes.y);
    return vec4(cloudLighting(palette,direct,.43), (1.-exp(-depth))*presence);
  }

  vec4 convectiveClouds(vec3 dir, vec2 projection, float mip, vec3 key, CloudPalette palette, vec2 anchor) {
    float tower = max(smoothstep(.23,.87,uStorm) * (1. - uCloudStructure.x), uCloudStructure.y);
    float presence = smoothstep(.095,.24,dir.y) * smoothstep(.044,.265,uCloudCover);
    if (presence < .002) return vec4(0.);
    float edge = mix(.620,.468,smoothstep(.23,.92,uCloudCover));
    vec2 base = projection + uCloudDrift.xy + anchor;
    // Keep the original wind-stretched footprints in the same sky, then
    // intersect their vertical density profile instead of layering cards.
    vec2 span = projection * mix(.46,1.58,tower) * uCloudAltitudes.y / uCloudAltitudes.x;
    float weight = smoothstep(.18,.39,dir.y);
    float lod = max(mip,mix(1.46,0.,weight));
    #if DRIFT_CLOUD_QUALITY == 0
      return farBank(base,span,lod,edge,tower,presence,key,palette);
    #else
      vec4 distant = vec4(0.);
      if (weight < .998) {
        distant = farBank(base,span,lod,edge,tower,presence,key,palette);
        if (weight < .003) return distant;
      }
      #if DRIFT_CLOUD_QUALITY == 1
        const int STEPS = 12;
      #elif DRIFT_CLOUD_QUALITY == 2
        const int STEPS = 20;
      #else
        const int STEPS = 32;
      #endif
      float stepSize = 1.14 / float(STEPS);
      float path = min(1.8, .86 + .27 / (dir.y+.13)) * sqrt(uCloudAltitudes.y);
      float stepTau = mix(12., 17.,tower)*path*stepSize;
      float fine = smoothstep(.22,.56,dir.y);
      vec3 lightStep = vec3(key.xz*.128, .073+.21*max(0.,key.y));
      float transmittance = 1.;
      vec3 scatter = vec3(0.);
      // Decouple the integration grid from the horizontal profile. Tiny
      // screen-stable jitter trades leftover contour bands for fine grain.
      float phase = (textureLod(uCloudNoise,vec3(base * 2.6,.67),lod).b - .5) * 1.4
        + (hash(gl_FragCoord.xy)-.5)*.36;
      float previous = 0.;
      for (int i=0; i<STEPS; ++i) {
        float h = (float(i)+1.+phase)*stepSize;
        float end = bankDensity(vec3(base + span*h,h),lod,edge,tower,fine);
        float segmentMass = .5*(previous+end);
        // Integrate a continuous segment between samples. Shade at its density
        // centroid rather than laying down equally spaced lit contour lines.
        h -= stepSize * (2.*previous+end) / max(3.*(previous+end),.001);
        previous = end;
        if (segmentMass < .004) continue;
        vec3 pos = vec3(base+span*h,h);
        float sunward = bankDensity(pos + lightStep,lod+.37,edge,tower,0.);
        #if DRIFT_CLOUD_QUALITY > 1
          sunward = .62*sunward + .38*bankDensity(pos + lightStep*1.95,lod+.43,edge,tower,0.);
        #endif
        float lit = .17 + .70*exp(-2.22*sunward-.40*segmentMass);
        float absorbed = 1. - exp(-cloudExtinction(segmentMass)*stepTau);
        vec3 illumination = cloudLighting(palette,lit,h);
        if (uCloudIndirect > .5) {
          // Directional sky entry through the same column, plus a bounded
          // scattered contribution from nearby directly lit droplets.
          float above = bankDensity(pos + vec3(0.,0.,.25),lod+.42,edge,tower,0.);
          float skyEntry = exp(-1.62*above);
          float transmittedSun = exp(-1.28*sunward);
          float reScatter = (1.-exp(-.86*segmentMass)) * transmittedSun;
          illumination += palette.ambient * (.26*skyEntry-.23*(1.-skyEntry));
          illumination += palette.direct * (.14*reScatter);
        }
        scatter += transmittance*absorbed*illumination;
        transmittance *= 1.-absorbed;
        if (transmittance < .012) break;
      }
      float nearAlpha = (1.-transmittance)*presence;
      float alpha = mix(distant.a,nearAlpha,weight);
      vec3 premul = mix(distant.rgb*distant.a,scatter*presence,weight);
      return vec4(premul/max(alpha,.0001),alpha);
    #endif
  }
`;
