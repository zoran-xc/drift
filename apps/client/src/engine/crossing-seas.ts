// A short-lived bound crest where two oblique wave trains meet. This is not
// a second water surface: the same displaced mesh is used by optics and probes.
export const CROSSING_SEAS = /* glsl */ `
uniform vec2 uCrossCurrent;

vec4 crossingCrest(vec2 p, float clock, float chop) {
  float severity = smoothstep(.30, .94, chop);
  if (severity == 0.0) return vec4(0.0);

  // Bend one wave train over tens of metres: knots form in patches rather than on a grid.
  vec2 k1 = vec2(.39, .14), k2 = vec2(-.17, .48), bend = vec2(.034, -.058);
  float turn = dot(p, bend) + .16 * clock;
  float a = dot(p, k1) - 2.43 * clock;
  float b = dot(p, k2) - 2.30 * clock + .96 * sin(turn);
  float sa = max(0.0, sin(a)), sb = max(0.0, sin(b));
  float aa = sa * sa, bb = sb * sb;
  float ca = cos(a), cb = cos(b);
  // A small bound harmonic gives each crest a steeper front and a longer back.
  float skewA = 1.0 + .37 * ca, skewB = 1.0 + .31 * cb;
  float frontA = aa * sa * skewA, frontB = bb * sb * skewB;
  float focus = aa * bb;
  float set = .70 + .30 * sin(turn);
  // Opposing flow steepens a front; it doesn't create a separate wave train.
  float opposing = max(-dot(uCrossCurrent, normalize(k1)), -dot(uCrossCurrent, normalize(k2)));
  float height = .78 * severity * (1.0 + .32 * clamp(opposing, 0.0, .95));
  float strength = height * set;
  float peak = frontA * frontB - .045;
  vec2 gradB = k2 + .96 * cos(turn) * bend;
  float da = aa * (3.0 * ca * skewA - .37 * aa);
  float db = bb * (3.0 * cb * skewB - .31 * bb);
  vec2 slope = strength * (da * frontB * k1 + db * frontA * gradB)
    + .30 * height * cos(turn) * bend * peak;
  float foam = smoothstep(.63, .91, focus)
    * smoothstep(-.08, .34, ca + cb) * severity * set;
  return vec4(strength * peak, slope, foam);
}
`;
