import { FLOTSAM_SPAWN_TINT } from '../flotsam-spawn-overlay.js';
import { CLOUD_SHADOW_RECEIVER_GLSL } from '../cloud-shadows.js';
import { HURRICANE_SWELL } from '../hurricane-swell.js';
import { CROSSING_SEAS } from '../crossing-seas.js';
import { MARINE_MIST } from '../marine-mist.js';
import { SPRAY_VERTEX_INPUT, WHITEWATER } from '../whitewater.js';
import { UNDERWATER_SURFACE } from '../underwater-surface.js';

// Drift surface using the spectral height, slope, and accumulated folding textures.
// Matches the shared long waves under the raft; spectral detail takes over offshore.
const RAFT_WATER = /* glsl */ `
uniform float uWaveScale, uSurfaceClock;
uniform vec2 uRaft;

vec4 raftPhases(vec2 p) {
  return vec4(.14*p.x + 1.05*uSurfaceClock, .11*p.y - .82*uSurfaceClock,
    dot(p, vec2(.08,.09)) + 1.45*uSurfaceClock, dot(p, vec2(.21,-.17)) + 1.90*uSurfaceClock);
}
float raftBlend(vec2 p) {
  return 1.0 - smoothstep(2.5, 16.0, distance(p, uRaft));
}
`;

export const COLOR_STAGE = 'vec3 color = mix(body, reflection, min(fresnel, 0.91));';
export const OPTICAL_COLOR = /* glsl */ `
  ${COLOR_STAGE}
  vec3 surface = (viewMatrix * vec4(vWorld, 1.)).xyz;
  vec3 surfaceNormal = normalize(cross(dFdx(surface), dFdy(surface)));
  if (gl_FrontFacing && depth < 42.0) {
    vec2 uv = gl_FragCoord.xy / uOpticsViewport;
    vec3 viewNormal = normalize(mat3(viewMatrix) * N);
    vec3 viewEye = normalize(-surface);
    vec3 transmitted = opticsRefraction(uv, surface, viewEye, viewNormal, surfaceNormal, body);
    vec3 reflected = reflection;
    float trust = smoothstep(.075,.16,fresnel) * (1.0 - smoothstep(18.0,36.0,depth));
    #ifdef DRIFT_DEFAULT_WATER
      trust *= 1.0 - smoothstep(12.0, 24.0, depth);
    #endif
    if (trust > 0.0) {
      reflected = mix(reflection, opticsReflection(surface, viewEye, viewNormal, surfaceNormal, reflection), trust);
    }
    color = mix(color, mix(transmitted, reflected, min(fresnel, 0.91)), 1.0 - smoothstep(26.0, 42.0, depth));
  }
`;

export const VERTEX = /* glsl */ `
uniform sampler2D uDisp0, uDisp1, uDisp2;
uniform vec4 uLength;
uniform float uSeaLevel;
uniform vec4 uImpacts[4];
uniform float uChop;
uniform vec3 uWindRipples;
${CROSSING_SEAS}
${HURRICANE_SWELL}
${RAFT_WATER}
varying vec3 vWorld;
varying vec2 vSample, vFineSample;
varying mat2 vFineJacobian;
varying vec4 vDisturbance;
varying float vStormLip;
${SPRAY_VERTEX_INPUT}
#ifdef DRIFT_BREAKING_SPRAY
uniform sampler2D uSlope0;
#endif

void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  #ifdef DRIFT_BREAKING_SPRAY
    vec2 cell = floor(cameraPosition.xz/2.8) + position.xz;
    vec3 seeds = spraySeeds(cell);
    w.xz = spraySeedPoint(cell,seeds);
    if (distance(w.xz,cameraPosition.xz) > 49.0) {
      vDroplet = 0.0;
      gl_Position = vec4(2.0,2.0,2.0,1.0);
      return;
    }
  #endif
  vSample = w.xz;
  // Break the short FFT tiles in world space: height, normals and folding share the warp.
  vec2 w0 = vec2(.106,.092), w1 = vec2(-.161,.067), w2 = vec2(.213,-.239);
  vec2 d0 = vec2(1.9,-1.4), d1 = vec2(1.4,1.8), d2 = vec2(.62,.52);
  vec3 phase = vec3(dot(w.xz,w0), dot(w.xz,w1), dot(w.xz,w2));
  vec3 warp = sin(phase), deriv = cos(phase);
  vFineSample = w.xz + d0 * warp.x + d1 * warp.y + d2 * warp.z;
  vFineJacobian = mat2(1.0) + outerProduct(d0 * deriv.x, w0)
    + outerProduct(d1 * deriv.y, w1) + outerProduct(d2 * deriv.z, w2);
  float distanceToEye = distance(w.xz, cameraPosition.xz);
  // Filter displacement by local vertex spacing, not by screen-space triangle edges.
  float grid = max(abs(position.x), abs(position.z));
  #ifdef DRIFT_BREAKING_SPRAY
    grid = max(abs(w.x-cameraPosition.x),abs(w.z-cameraPosition.z));
  #endif
  float spacing = mix(.295, 4.9, pow(clamp(grid / 220.0, 0.0, 1.0), .78));
  vec3 mip = max(vec3(0.0), log2(vec3(spacing * 256.0) / uLength.xyz));
  vec3 displacement = textureLod(uDisp0, w.xz / uLength.x, mip.x).xyz
    + textureLod(uDisp1, w.xz / uLength.y, mip.y).xyz * (1.0 - smoothstep(95.0, 190.0, distanceToEye))
    + textureLod(uDisp2, vFineSample / uLength.z, mip.z).xyz * (1.0 - smoothstep(12.0, 50.0, distanceToEye));
  vec4 q = raftPhases(vSample);
  float nearRaft = raftBlend(vSample);
  float sharedHeight = dot(vec4(sin(q.x), cos(q.y), sin(q.z), cos(q.w)), vec4(.22,.18,.09,.04)) * uWaveScale;
  displacement.y = mix(displacement.y, sharedHeight * .76 + displacement.y * .24, nearRaft);
  displacement.xz *= mix(1.0, .15, nearRaft);
  vec4 crossing = crossingCrest(vSample, uSurfaceClock, uChop)
    * (1.0 - smoothstep(53.0, 96.0, distanceToEye)) * mix(1.0, .38, nearRaft);
  displacement.y += crossing.x;
  float stormBlend;
  vec4 hurricane = hurricaneSwell(vSample, cameraPosition.xz, uRaft, stormBlend);
  // Preserve local contact waves, but don't stack two full sea states offshore.
  displacement.y = displacement.y * (1. - .72 * stormBlend) + hurricane.x;
  // Only the nearby short-wave band responds. Never rebuild/rotate the long swell spectrum.
  float shortWaveFade = (1.0 - smoothstep(15., 58., distanceToEye)) * (1.0 - .65 * stormBlend);
  float windStrength = clamp(uWindRipples.z, 0., 1.);
  vec2 fixedK = vec2(.62, .28), windK = uWindRipples.xy * 1.18;
  vec2 k = mix(fixedK, windK, .52 * windStrength);
  float gust = dot(vSample, fixedK) + dot(vSample - uRaft, k - fixedK) - uSurfaceClock * 2.65;
  float smallWind = .047 * windStrength * shortWaveFade * mix(.42, .86, uChop);
  displacement.y += sin(gust) * smallWind;
  vDisturbance = vec4(crossing.yz + hurricane.yz + k * (smallWind * cos(gust)), crossing.w, stormBlend);
  vStormLip = hurricane.w;
  // Short circular pulses deform only the visible water; collisions still use the shared sea plane.
  if (distanceToEye < 34.0) {
    for (int i = 0; i < 4; ++i) {
      vec4 hit = uImpacts[i];
      if (hit.z < 0.0 || hit.z > 2.0) continue;
      vec2 d = vSample - hit.xy;
      float r = length(d);
      float q = r - (.16 + hit.z * 2.35);
      if (abs(q) > 1.2) continue;
      float envelope = min(1.7, hit.w) * .090 * exp(-4.5*q*q - 1.9*hit.z)
        * smoothstep(0.02, 0.15, r) * (1.0 - smoothstep(24.0, 34.0, distanceToEye));
      float phase = q * 6.6;
      displacement.y += envelope * sin(phase);
      vDisturbance.xy += envelope * (6.6*cos(phase) - 9.0*q*sin(phase)) * d / max(r, .10);
    }
  }
  w.xyz += displacement;
  w.y += uSeaLevel;
  vWorld = w.xyz;
  #ifdef DRIFT_BREAKING_SPRAY
    float fold = 1.0 - min(textureLod(uDisp0,vSample/uLength.x,0.0).a,
                          textureLod(uDisp1,vSample/uLength.y,0.0).a);
    float top = smoothstep(.05,.63,displacement.y);
    float steep = smoothstep(.12,.42,length(textureLod(uSlope0,vSample/uLength.x,0.0).xy));
    float breakForce = max(max(smoothstep(.21,.69,fold),top*steep*.88)*(1.0-stormBlend),
                           max(crossing.w,hurricane.w));
    launchSpray(w.xyz, breakForce, uFoamClock, uCrossCurrent, uChop, cell, seeds);
  #else
    gl_Position = projectionMatrix * viewMatrix * w;
  #endif
}
`;

export const FRAGMENT = /* glsl */ `
uniform sampler2D uDisp0, uDisp1, uDisp2, uSlope0, uSlope1, uSlope2, uSlope3;
uniform vec4 uLength;
uniform vec3 uHorizon, uSunColor, uLightDirection;
uniform float uDaylight, uReflection, uFogDensity, uFoam, uChop;
uniform vec4 uStormSwell;
uniform vec3 uFogColor;
uniform float uSeaFog;
${RAFT_WATER}
varying vec3 vWorld;
varying vec2 vSample, vFineSample;
varying mat2 vFineJacobian;
varying vec4 vDisturbance;
varying float vStormLip;
${UNDERWATER_SURFACE}
${MARINE_MIST}
${FLOTSAM_SPAWN_TINT}
${CLOUD_SHADOW_RECEIVER_GLSL}
${WHITEWATER}
uniform float uFoamClock;
uniform vec2 uCrossCurrent;

void main() {
  vec3 view = cameraPosition - vWorld;
  float depth = length(view);
  vec3 V = view / max(depth, 0.0001);
  vec3 L = normalize(uLightDirection);
  vec2 p0 = vSample / uLength.x, p1 = vSample / uLength.y;
  vec2 p2 = vFineSample / uLength.z, p3 = vFineSample / uLength.w;
  float mid = 1.0 - smoothstep(70.0, 168.0, depth);
  float fine = 1.0 - smoothstep(12.0, 50.0, depth);
  vec4 s0 = texture2D(uSlope0, p0), s1 = texture2D(uSlope1, p1);
  vec4 s2 = texture2D(uSlope2, p2), s3 = texture2D(uSlope3, p3);
  vec2 slope = clamp(s0.xy + s1.xy * mid + ((s2.xy + s3.xy * 0.40) * vFineJacobian) * fine, -4.0, 4.0);
  vec4 q = raftPhases(vSample);
  vec4 g = vec4(cos(q.x), -sin(q.y), cos(q.z), -sin(q.w)) * vec4(.22,.18,.09,.04) * uWaveScale;
  vec2 nearSlope = vec2(dot(g,vec4(.14,0.,.08,.21)), dot(g,vec4(0.,.11,.09,-.17)));
  slope = mix(slope, nearSlope * .76 + slope * .42, raftBlend(vSample));
  slope = slope * (1. - .72 * vDisturbance.w) + vDisturbance.xy;
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float unresolved = max(0.0, s1.z + s1.w - dot(s1.xy, s1.xy))
    + max(0.0, s2.z + s2.w - dot(s2.xy, s2.xy)) * 0.36;
  float direct = driftCloudReceiver(vWorld);
  float nv = max(0.0, dot(N, V)), nl = max(0.0, dot(N, L));
  nl *= direct;
  float fresnel = 0.023 + 0.977 * pow(1.0 - nv, 5.0);
  float sky = mix(0.14, 1.0, uDaylight);
  vec3 navy = mix(vec3(0.013, 0.100, 0.146), vec3(0.006, 0.034, 0.063), uChop);
  vec3 jade = mix(vec3(0.019, 0.247, 0.245), vec3(0.015, 0.183, 0.219), uChop);
  float crestLight = clamp(0.53 + vWorld.y * mix(0.49, 0.17, uChop), 0.06, 0.97);
  vec3 body = mix(navy, jade, crestLight) * sky * (0.61 + nl * 0.49);
  float transmission = pow(clamp(dot(V, normalize(-L + N * 0.28)), 0.0, 1.0), 3.0);
  body += jade * transmission * crestLight * 0.42 * uReflection * direct;

  vec3 R = reflect(-V, N);
  vec3 reflection = mix(uHorizon * 0.91, uHorizon * vec3(0.38, 0.72, 1.07),
    smoothstep(0.0, 0.75, R.y));
  ${COLOR_STAGE}
  vec3 H = normalize(L + V + vec3(0.0, 0.0001, 0.0));
  float shininess = mix(185.0, 44.0, clamp(uChop * 0.75 + sqrt(unresolved), 0.0, 1.0));
  float nh = max(0.0, dot(N, H));
  // Keep moon glints, but do not light up the whole repeating shoulder of each ripple.
  float glint = mix(1.08, 1.8, uDaylight) * pow(nh, shininess);
  float sheen = mix(.026, .10, uDaylight) * pow(nh, 12.0);
  color += uSunColor * uReflection * (glint + sheen) * direct;

  // Values below 1 correspond to spectral horizontal convergence. Time history
  // is already in .a: the patches persist and dissolve after the wave unfolds.
  float j0 = texture2D(uDisp0, p0).a;
  float j1 = texture2D(uDisp1, p1).a;
  float j2 = texture2D(uDisp2, p2).a;
  float fold = 1.0 - min(min(j0, mix(1.0, j1, mid)), mix(1.0, j2, fine));
  float onset = mix(0.78, 0.34, uFoam);
  // Packed folding repeats with the short FFT tile. It no longer describes
  // the tall offshore surface where the spectral displacement has receded.
  float cover = smoothstep(onset, onset + 0.39, fold) * uFoam * (1.0 - .94 * vDisturbance.w);
  vec2 foamGrain = vec2(.5);
  if (max(max(cover, vDisturbance.z), vStormLip) > .002 || !gl_FrontFacing) {
    foamGrain = foamLayers(vSample, uFoamClock, uCrossCurrent, fine);
  }
  float foamEdge = .40*foamGrain.x + .60*foamGrain.y;
  float torn = smoothstep(.39, .61, foamEdge);
  torn = mix(torn, max(torn, .38*smoothstep(.55,.73,foamGrain.y)), fine);
  float lace = mix(.18, 1.0, torn);
  float tornLip = vDisturbance.z * uFoam * mix(.20,.86,torn);
  float stormLip = vStormLip * uFoam * mix(.22,.90,torn);
  float foam = clamp(max(max(cover * lace, tornLip), stormLip) *
    (1.0 - smoothstep(88.0, 177.0, depth)), 0.0, 0.97);
  vec3 pale = mix(vec3(0.18, 0.37, 0.43), vec3(0.86, 0.91, 0.88), sky);
  color = mix(color, pale * (0.64 + 0.36 * nl), foam);
  if (!gl_FrontFacing) {
    vec3 reflectedWater = body * (.20 + .36 * crestLight + .12 * foamGrain.y * fine);
    float focusing = 1. + .22 * clamp(fold, -.6, .9) * fine;
    color = undersideColor(vWorld,-V, N, L, uHorizon * focusing, uSunColor, reflectedWater, uDaylight, foam);
  }
  float a = uFogDensity * depth;
  if (gl_FrontFacing) {
    color = mix(color, uHorizon, max(1.0 - exp(-a*a), smoothstep(140.0, 196.0, depth)));
    color = marineMist(color, cameraPosition, -V, depth, uSeaFog, uFogColor, L, uSunColor, uReflection);
  }
  gl_FragColor = vec4(tintFlotsamSpawnZone(color, vSample), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
