/** Analytic cumulus clusters with continuous ray intervals, not height slices. */
export const CONVECTIVE_GLSL = /* glsl */ `
  const float CLOUD_CELL = 1.78;
  const float CLOUD_MAP = 16.;

  vec4 cloudCellJitter(vec2 cell) {
    vec2 id = mod(cell, CLOUD_MAP);
    vec4 p = fract(id.xyxy * vec4(.1031,.11369,.13787,.09987)
      + id.yxyx * vec4(.1372,.19349,.1099,.1481));
    p += dot(p, p.wzxy + 32.31);
    return fract((p.xxyy + p.yzwx) * p.zywx);
  }

  struct CloudHit {
    float nearT;
    float farT;
    vec3 normal;
  };

  void intersectPuff(inout CloudHit hit, vec3 origin, vec3 ray, vec3 center, vec3 radius,
                     float rayNear, float rayFar) {
    vec3 o = (origin - center) / radius;
    vec3 v = ray / radius;
    float a = dot(v,v);
    float b = dot(o,v);
    float c = dot(o,o) - 1.;
    float discriminant = b*b - a*c;
    if (discriminant <= 0.) return;
    float root = sqrt(discriminant);
    float entry = max(rayNear, (-b - root) / a);
    float exit = min(rayFar, (-b + root) / a);
    if (exit <= entry) return;
    vec3 normal = (o + v * entry) / radius;
    if (hit.nearT < hit.farT) {
      // A rounded implicit join instead of a sharp edge where the puffs meet.
      hit.normal = mix(normal, hit.normal, smoothstep(-.055,.055,entry-hit.nearT));
    } else {
      hit.normal = normal;
    }
    hit.nearT = min(hit.nearT, entry);
    hit.farT = max(hit.farT, exit);
  }

  CloudHit cloudCluster(vec3 origin, vec3 ray, vec4 seed, float tower,
                        float growth, float rayNear, float rayFar) {
    CloudHit hit = CloudHit(rayFar, rayNear, vec3(0.,0.,-1.));
    float spread = mix(.82,1.09,seed.y) * growth;
    float swivel = mix(-.054,.055,seed.w);
    float billow = mix(-.072,.091,seed.z);
    intersectPuff(hit, origin, ray, vec3(-.052,.018,.27), vec3(.33,.269,.31) * spread, rayNear, rayFar);
    intersectPuff(hit, origin, ray, vec3(-.16,swivel,.46 + billow), vec3(.205,.183,.31) * spread, rayNear, rayFar);
    intersectPuff(hit, origin, ray, vec3(.167,-.036,.34 - billow), vec3(.213,.203,.264) * spread, rayNear, rayFar);
    intersectPuff(hit, origin, ray, vec3(.035 + swivel,.048,.556 + billow + tower*.105),
                  vec3(.189,.185,.31) * spread, rayNear, rayFar);
    intersectPuff(hit, origin, ray, vec3(swivel,-.151,.371), vec3(.198,.17,.254) * spread, rayNear, rayFar);
    return hit;
  }

  vec4 convectiveClouds(vec3 dir, vec2 projection, float mip, vec3 key, CloudPalette palette) {
    float tower = max(smoothstep(.23,.87,uStorm) * (1. - uCloudStructure.x), uCloudStructure.y);
    float cover = .82 * pow(smoothstep(.05,.93,uCloudCover), .74);
    if (cover < .001 || dir.y < .07) return vec4(0.);
    vec2 atlas = uCloudDrift.xy * CLOUD_MAP;
    float base = .81 * uCloudAltitudes.x;
    float depth = mix(1.27,2.67,tower) * uCloudAltitudes.y;
    float t = base * .88 / dir.y;
    float endT = min((base + 1.14 * depth) / dir.y, 10.7);
    if (endT <= t) return vec4(0.);
    vec2 rayMap = dir.xz / CLOUD_CELL;
    // Use DDA only across the finite region the ray sees in the cloud layer.
    // Planar atlas cell edges never show; every lobe fits in its own cell.
    vec2 grid = floor(atlas + rayMap * t);
    vec2 advance = vec2(rayMap.x < 0. ? -1. : 1., rayMap.y < 0. ? -1. : 1.);
    vec2 inverse = advance / max(abs(rayMap), vec2(.0001));
    vec2 boundary = (grid + max(advance,0.) - atlas) * inverse;
    vec2 cellWidth = abs(inverse);
    vec3 accumulated = vec3(0.);
    float transmission = 1.;
    #if DRIFT_CLOUD_QUALITY == 0
      const int CELLS = 7;
    #else
      const int CELLS = 12;
    #endif
    for (int i = 0; i < CELLS; ++i) {
      float exitT = min(endT, min(boundary.x,boundary.y));
      vec4 seed = cloudCellJitter(grid);
      float growth = smoothstep(seed.x - .10, seed.x + .06, cover);
      if (growth > .08) {
        vec2 center = grid + .50 + (seed.yz - .5) * .094;
        vec2 axis = normalize(seed.zw - .5 + vec2(.003,-.006));
        vec2 across = vec2(-axis.y,axis.x);
        vec2 offset = atlas - center;
        float localY = depth * mix(.80,1.15,seed.w);
        float cloudBase = base * mix(.88,1.21,seed.z);
        vec3 start = vec3(dot(offset,axis),dot(offset,across),-cloudBase/localY);
        vec3 ray = vec3(dot(rayMap,axis),dot(rayMap,across),dir.y/localY);
        #if DRIFT_CLOUD_QUALITY > 0
          // A shell warp breaks the perfect ellipsoids into smaller eddies.
          float detail = 1. - smoothstep(3.1,8.6,t);
          if (detail > .01) {
            float middle = (t + exitT) * .50;
            vec3 shellUv = vec3(dir.xz * middle * .80 + atlas * (6. / CLOUD_MAP), .37 + dir.y * middle * .33);
            vec3 field = textureLod(uCloudNoise,shellUv,max(0.,mip*.57)).rgb;
            start += (field - .5) * vec3(.133,.124,.156) * detail;
          }
        #endif
        CloudHit hit = cloudCluster(start, ray, seed, tower, growth, t, exitT);
        if (hit.farT > hit.nearT) {
          float path = hit.farT - hit.nearT;
          float height = clamp((dir.y * hit.nearT - cloudBase) / localY,0.,1.);
          vec3 localNormal = hit.normal / vec3(CLOUD_CELL,CLOUD_CELL,localY);
          vec2 normalXZ = axis * localNormal.x + across * localNormal.y;
          vec3 normal = normalize(vec3(normalXZ.x,localNormal.z,normalXZ.y));
          normal = normalize(mix(vec3(0.,-1.,0.),normal,smoothstep(0.,.11,height)));
          vec3 daylightDir = normalize(vec3(key.x,max(key.y,.18),key.z));
          // Multiple scattering lights the shady side; the direct lobe keeps
          // a broad, distinctly sunward highlight rather than a hard rim.
          float lit = .15 + .83 * smoothstep(-.59,.89,dot(normal,daylightDir));
          #if DRIFT_CLOUD_QUALITY > 0
            if (detail > .12) {
              float lod = max(0.,mip*.45);
              vec3 lightRay = vec3(dot(daylightDir.xz,axis)/CLOUD_CELL,
                                   dot(daylightDir.xz,across)/CLOUD_CELL,daylightDir.y/localY);
              CloudHit blocker = cloudCluster(start + ray * hit.nearT, lightRay, seed, tower, growth, .045,.62);
              float blocked = max(0.,blocker.farT-blocker.nearT);
              vec3 contact = dir * hit.nearT;
              vec3 grainUv = vec3(contact.xz*.98 + atlas * (9./CLOUD_MAP), .21 + contact.y * .77);
              vec3 sunUv = vec3(daylightDir.xz,.77 * daylightDir.y) * .056;
              float grain = textureLod(uCloudNoise,grainUv,lod).b;
              float ridge = textureLod(uCloudNoise,grainUv+sunUv,lod).b - grain;
              lit = .17 + (lit - .13) * exp(-2.35 * blocked * detail)
                + (ridge * .49 + (grain - .51) * .18) * detail;
            }
          #endif
          float distanceFade = 1. - smoothstep(4.4,10.4,hit.nearT);
          float opticalDepth = path * smoothstep(0., .16, path) * mix(10.,12.8,tower);
          float absorb = (1. - exp(-opticalDepth)) * distanceFade;
          vec3 tint = cloudLighting(palette, max(.13,lit + .06), mix(.24,.91,height));
          accumulated += transmission * absorb * tint;
          transmission *= 1. - absorb;
          if (transmission < .018) break;
        }
      }
      if (exitT >= endT) break;
      t = exitT;
      if (boundary.x < boundary.y) {
        boundary.x += cellWidth.x;
        grid.x += advance.x;
      } else {
        boundary.y += cellWidth.y;
        grid.y += advance.y;
      }
    }
    float alpha = 1. - transmission;
    return vec4(accumulated / max(alpha,.0001), alpha);
  }
`;
