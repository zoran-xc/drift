import { FLOTSAM_SPAWN_TINT } from './flotsam-spawn-overlay.js';
import { CLOUD_SHADOW_RECEIVER_GLSL } from './cloud-shadows.js';
import { HURRICANE_SWELL } from './hurricane-swell.js';
import { CROSSING_SEAS } from './crossing-seas.js';
import { MARINE_MIST } from './marine-mist.js';
import { SPRAY_VERTEX_INPUT, WHITEWATER } from './whitewater.js';
import { UNDERWATER_SURFACE } from './underwater-surface.js';

// These broad bands retain the same phase and base height as shared/world/ocean.ts.
// Gerstner-style lateral compression, wind waves and whitewater remain render-only.
export const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime, uSeaLevel, uWaveScale, uChop;
  uniform vec2 uWaveRotation, uStormRaft;
  varying vec3 vWorldPos;
  varying vec2 vSeaUV;
  varying float vCompression, vCrest, vFront, vBody, vCrossing;

  ${CROSSING_SEAS}
  ${HURRICANE_SWELL}
  ${SPRAY_VERTEX_INPUT}

  void addWave(vec2 k, float phase, float amplitude, float lean, float sharp,
               inout vec2 offset, inout float height, inout float compress,
               inout float crest, inout float front, inout float body) {
    float s = sin(phase), c = cos(phase);
    vec2 dir = normalize(k);
    float peaked = s + sharp * (s * s - 0.5);
    height += amplitude * peaked;
    // Compression tightens the crest; the second term leans it into the front face.
    offset += lean * dir * amplitude * (c + 0.22 * (s * s - 0.5));
    float pinch = max(0.0, s * lean * amplitude * length(k));
    compress += pinch;
    crest = max(crest, smoothstep(0.72, 1.0, s) * min(1.0, amplitude * 1.7));
    front = max(front, smoothstep(0.12, 0.82, s) * smoothstep(0.10, 0.85, c) * min(1.0, amplitude * 1.4));
    body += amplitude * s;
  }

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef DRIFT_BREAKING_SPRAY
      vec2 cell = floor(cameraPosition.xz/2.8) + position.xz;
      vec3 seeds = spraySeeds(cell);
      world.xz = spraySeedPoint(cell,seeds);
      if (distance(world.xz,cameraPosition.xz) > 49.0) {
        vDroplet = 0.0;
        gl_Position = vec4(2.0,2.0,2.0,1.0);
        return;
      }
    #endif
    vec2 uv = world.xz;
    float t = uTime, g = uWaveScale, chop = uChop;
    float seaPower = smoothstep(0.10, 0.93, chop);
    vec2 offset = vec2(0.0);
    float h = 0.0, j = 0.0, crest = 0.0, front = 0.0, body = 0.0;
    float lean = 0.12 + 0.94 * seaPower;
    addWave(vec2(.14,0.), .14*uv.x + 1.05*t, .22*g, lean, .34*chop, offset,h,j,crest,front,body);
    addWave(vec2(0.,-.11), .11*uv.y - .82*t + 1.5707963, .18*g, -lean, .34*chop, offset,h,j,crest,front,body);
    addWave(vec2(.08,.09), dot(uv,vec2(.08,.09)) + 1.45*t, .09*g, .42*lean, .20*chop, offset,h,j,crest,front,body);
    addWave(vec2(.21,-.17), dot(uv,vec2(.21,-.17)) + 1.90*t + 1.5707963, .04*g, .56*lean, .28*chop, offset,h,j,crest,front,body);

    // Offset wave groups break up the otherwise ruler-straight crests.
    float setShape = .70 + .35*sin(dot(uv,vec2(.066,-.036)) + .24*t)
                        + .13*cos(dot(uv,vec2(.035,.071)) - .31*t);
    float warped = .51*sin(dot(uv,vec2(.13,-.23)) + .78*t);
    float wind = (.02 + .67 * seaPower) * setShape;
    vec2 localWindPoint = uv - uStormRaft;
    mat2 windRotation = mat2(uWaveRotation.x, uWaveRotation.y, -uWaveRotation.y, uWaveRotation.x);
    addWave(windRotation * vec2(.37,.24), dot(uv,vec2(.37,.24)) + dot(localWindPoint,windRotation * vec2(.37,.24) - vec2(.37,.24)) + 2.01*t + warped, wind, 1.03, .46*chop, offset,h,j,crest,front,body);
    addWave(windRotation * vec2(-.19,.48), dot(uv,vec2(-.19,.48)) + dot(localWindPoint,windRotation * vec2(-.19,.48) - vec2(-.19,.48)) + 2.46*t - warped*.68, wind*.59, .73, .33*chop, offset,h,j,crest,front,body);
    addWave(windRotation * vec2(.59,-.17), dot(uv,vec2(.59,-.17)) + dot(localWindPoint,windRotation * vec2(.59,-.17) - vec2(.59,-.17)) + 2.69*t + warped, wind*.42, .78, .31*chop, offset,h,j,crest,front,body);
    addWave(windRotation * vec2(.73,.54), dot(uv,vec2(.73,.54)) + dot(localWindPoint,windRotation * vec2(.73,.54) - vec2(.73,.54)) + 3.02*t, wind*.20, .56, .25*chop, offset,h,j,crest,front,body);
    float travel = length(cameraPosition.xz-uv);
    float near = 1.0-smoothstep(28.0,107.0,travel);
    h += near * (.014 + .062*seaPower) *
      (sin(dot(uv,vec2(1.29,.61))+3.57*t+warped)+.51*sin(dot(uv,vec2(-1.06,1.85))+4.42*t));
    vec4 crossing = crossingCrest(uv, t, chop);
    float crossDetail = 1.0 - smoothstep(53.0, 96.0, travel);
    h += crossing.x * crossDetail;
    float stormBlend;
    vec4 hurricane = hurricaneSwell(uv, cameraPosition.xz, uStormRaft, stormBlend);
    h = h * (1. - .72 * stormBlend) + hurricane.x;
    vCrossing = max(crossing.w * crossDetail, hurricane.w);
    body += hurricane.x * .38;
    world.xz += offset;
    world.y = uSeaLevel + h;
    vWorldPos = world.xyz;
    vSeaUV = uv;
    vCompression = j;
    vCrest = crest;
    vFront = front;
    vBody = body;
    #ifdef DRIFT_BREAKING_SPRAY
      float crestPower = smoothstep(.56,.94,crest+.24*j);
      launchSpray(world.xyz,max(crestPower,vCrossing),uFoamClock,uCrossCurrent,chop,cell,seeds);
    #else
      gl_Position = projectionMatrix * viewMatrix * world;
    #endif
  }
`;

export const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime, uFogDensity, uFoam, uChop, uNight, uRippleDetail, uLightStrength;
  uniform vec3 uSunDirection, uSunColor, uSkyReflectionColor, uFogColor;
  uniform vec3 uShallowColor, uDeepColor;
  uniform float uStorm, uSeaFog;

  varying vec3 vWorldPos;
  varying vec2 vSeaUV;
  varying float vCompression, vCrest, vFront, vBody, vCrossing;

  uniform sampler2D uSurfaceNoise;
  ${UNDERWATER_SURFACE}
  ${WHITEWATER}
  uniform float uFoamClock;
  uniform vec2 uCrossCurrent;
  ${MARINE_MIST}
  ${FLOTSAM_SPAWN_TINT}
  ${CLOUD_SHADOW_RECEIVER_GLSL}

  void main() {
    vec3 eye=cameraPosition-vWorldPos;
    float dist=length(eye);
    vec3 V=eye/max(.0001,dist), L=normalize(uSunDirection);
    float detail=1.0-smoothstep(15.,92.,dist);
    float daylight=1.0-uNight;
    float wind=smoothstep(.09,.97,uChop);
    vec2 p=vSeaUV;
    float t=uTime;
    vec2 drift=vec2(.29,.19)*t;
    vec2 coarse=texture2D(uSurfaceNoise, (p-drift*.4)*.024).rg;
    float seaPatches=coarse.r;
    float riff=coarse.g;
    float warp=1.5*seaPatches+1.25*riff;
    vec2 ripple=
      vec2(.050,.034)*cos(dot(p,vec2(2.51,1.11))+3.12*t+warp)
      +vec2(.035,-.060)*sin(dot(p,vec2(1.48,-3.21))+4.02*t-warp*.85)
      +vec2(.037,.026)*sin(dot(p,vec2(5.20,2.16))+5.81*t+warp)*uRippleDetail
      +vec2(-.014,.023)*cos(dot(p,vec2(-7.37,3.03))+7.04*t-warp)*uRippleDetail;

    vec3 geom=normalize(cross(dFdx(vWorldPos),dFdy(vWorldPos)));
    // dFdx/dFdy orient the normal towards the visible side; choose the water top.
    if (!gl_FrontFacing) geom=-geom;
    vec3 N=normalize(geom+vec3(ripple.x,0.,ripple.y)*detail*mix(.37,2.6,wind)*(.50+riff));
    float nv=clamp(dot(N,V),0.,1.);
    float direct = driftCloudReceiver(vWorldPos);
    float nl=max(dot(N,L),0.);
    nl *= direct;
    float fresnel=.020+.980*pow(1.0-nv,5.0);
    float facingSky=clamp(reflect(-V,N).y,0.,1.);
    float relief=smoothstep(-.34,.66,vBody/(.5+wind*1.3));
    float weight=clamp(.23+relief*.27+seaPatches*.18,0.,1.);
    vec3 glass=mix(uDeepColor,uShallowColor,weight);
    glass *= mix(.63,.22,wind)*(.68+.44*nl)*mix(.25,1.0,daylight);
    // Light through the lip. The deeper face remains cool rather than uniformly glossy.
    float scatter=smoothstep(.36,.79,vCrest)*(.36+.64*vFront)
      *pow(clamp(dot(V,normalize(-L+.64*N)),0.,1.),2.3);
    glass+=uShallowColor*scatter*mix(.16,1.25,wind)*mix(.13,1.,daylight)*mix(1.,.54,uStorm)*direct;
    glass+=uShallowColor*wind*relief*relief*(.08+.13*seaPatches)*daylight;
    vec3 reflected=uSkyReflectionColor*mix(.37,.86,1.0-facingSky)
      *mix(.64,1.08,seaPatches)*mix(1.0,.63,uStorm);
    vec3 color=mix(glass,reflected,clamp(fresnel*.70+.10,0.,.92));

    vec3 H=normalize(L+V+vec3(0.,.001,0.));
    float hdot=max(dot(N,H),0.);
    float glitter=pow(hdot,mix(170.,56.,wind))*.23+pow(hdot,mix(680.,230.,wind))*1.15;
    color+=uSunColor*glitter*uLightStrength*direct*mix(.42,1.12,riff);

    // Bright, torn caps occupy only the crest. The trailing sheet is a much thinner,
    // dimmer lace advected away from it; don't fill the whole wave face with white.
    float pinch=smoothstep(.13,.32,vCompression);
    float tip=smoothstep(mix(.93,.72,uFoam),mix(.99,.97,uFoam),vCrest+.10*pinch);
    vec2 foamGrain=foamLayers(p,uFoamClock,uCrossCurrent,1.0-smoothstep(10.,33.,dist));
    float grain=foamGrain.x;
    float fine=foamGrain.y;
    float breakup=smoothstep(.23,.74,.43*grain+.57*fine);
    float filament=smoothstep(.34,.74,fine)*smoothstep(.24,.67,grain);
    float cap=tip*mix(.12,1.,breakup)*mix(.66,1.,pinch);
    float trailing=smoothstep(.16,.61,vFront+pinch*.30)*(1.-tip*.64)
      *smoothstep(.25,.70,seaPatches+.15*grain);
    float scattered=wind*.22*smoothstep(.34,.68,seaPatches)*smoothstep(.29,.74,riff);
    float foam=clamp(uFoam*(cap*.62+(trailing*.49+scattered)*filament+vCrossing*.48*smoothstep(.30,.77,breakup+.38*vCrossing)),0.,.87);
    foam*=1.0-smoothstep(83.,176.,dist);
    vec3 foamColor=mix(vec3(.39,.52,.55),vec3(.88,.97,.96),tip*mix(.46,1.,breakup))
      *mix(.22,1.,daylight)*mix(.80,1.0,nl)*mix(1.0,.48,uStorm);
    color=mix(color,foamColor,foam);

    if (!gl_FrontFacing) {
      // Calmer low-quality waves use the continuous ripple slope to soften mesh-facet edges.
      vec3 waterNormal=normalize(mix(vec3(0.,1.,0.),geom,.60+.28*wind)+vec3(ripple.x,0.,ripple.y)*detail);
      vec3 reflectedWater=glass*(.36+.42*relief+.13*riff);
      color=undersideColor(vWorldPos,-V,waterNormal,L,uFogColor,uSunColor,reflectedWater,daylight,foam);
    }

    float fogArg=uFogDensity*dist;
    float atmos=1.0-exp(-fogArg*fogArg);
    if (gl_FrontFacing) {
      color=mix(color,uSkyReflectionColor,max(atmos,smoothstep(151.,205.,dist)));
      color=marineMist(color,cameraPosition,-V,dist,uSeaFog,uFogColor,L,uSunColor,uLightStrength);
    }
    gl_FragColor=vec4(tintFlotsamSpawnZone(color, vSeaUV),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
