import { WORLD_GRAVITY_MPS2 } from '@drift/shared';

const PRIMARY_K = .072;
const SECONDARY_K = .089;
const PRIMARY_AMP = 5.50;
const SECONDARY_AMP = .90;
const TAU = 2 * Math.PI;

/** Deep-water dispersion. Wrap angles, not time, to keep the crests moving without phase jumps. */
export function hurricaneSwellPhase(time: number): [number, number] {
  return [Math.sqrt(WORLD_GRAVITY_MPS2 * PRIMARY_K) * time % TAU,
    Math.sqrt(WORLD_GRAVITY_MPS2 * SECONDARY_K) * time % TAU];
}

// Shared by both visible water surfaces. Offset is zero in the near-water sampler and player/raft safety zone.
export const HURRICANE_SWELL = /* glsl */ `
  uniform float uHurricane;
  uniform vec4 uStormSwell; // primary heading (cos,sin), two wrapped phases

  vec3 stormSwellRamp(vec2 delta, float lo, float hi) {
    float radius = length(delta);
    float t = clamp((radius - lo) / (hi - lo), 0., 1.);
    return vec3(t * t * (3. - 2. * t),
      delta * ((6. * t * (1. - t)) / ((hi - lo) * max(radius, .01))));
  }

  // x = height, yz = world-space slope, w = intermittent foam lip.
  vec4 hurricaneSwell(vec2 p, vec2 eye, vec2 raft, out float gain, out vec2 gainSlope) {
    gain = 0.;
    gainSlope = vec2(0.);
    if (uHurricane <= .001) return vec4(0.);
    vec3 eyeRamp = stormSwellRamp(p - eye, 24., 47.);
    vec3 raftRamp = stormSwellRamp(p - raft, 15., 35.);
    vec3 boundary = stormSwellRamp(p - eye, 132., 195.);
    gain = eyeRamp.x * raftRamp.x * (1. - boundary.x) * uHurricane;
    if (gain <= .001) return vec4(0.);
    gainSlope = uHurricane * ((eyeRamp.yz * raftRamp.x + raftRamp.yz * eyeRamp.x)
      * (1. - boundary.x) - eyeRamp.x * raftRamp.x * boundary.yz);

    vec2 d = uStormSwell.xy;
    vec2 crossWind = vec2(-d.y, d.x);
    vec2 crossing = d * .819 + crossWind * .574;
    vec2 k0 = d * ${PRIMARY_K}, k1 = crossing * ${SECONDARY_K};
    // The peak varies along each front, rather than forming a straight wall across the ocean.
    vec2 groupK = crossWind * .068 + d * .019;
    float groupPhase = dot(p, groupK);
    float groupShape = .91 + .09 * sin(groupPhase);
    // A weaker, angled train crosses the predominant storm swell.
    float a = dot(p, k0) - uStormSwell.z - 1.57;
    float b = dot(p, k1) - uStormSwell.w - .82;
    float sa = sin(a), sb = sin(b);
    float crest = sa + .22 * (sa * sa - .5);
    float wave = ${PRIMARY_AMP} * groupShape * crest + ${SECONDARY_AMP} * sb;
    vec2 slope = ${PRIMARY_AMP} * (groupShape * cos(a) * (1. + .44 * sa) * k0
      + crest * .09 * cos(groupPhase) * groupK) + ${SECONDARY_AMP} * cos(b) * k1;
    float lip = gain * smoothstep(.90, .995, sa) * smoothstep(.82, .99, groupShape + .04 * sb);
    return vec4(gain * wave, gain * slope + gainSlope * wave, lip);
  }

  vec4 hurricaneSwell(vec2 p, vec2 eye, vec2 raft, out float gain) {
    vec2 gainSlope;
    return hurricaneSwell(p, eye, raft, gain, gainSlope);
  }
`;
