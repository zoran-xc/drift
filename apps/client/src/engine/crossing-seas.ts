// A short-lived bound crest where two oblique wave trains meet. This is not
// a second water surface: the same displaced mesh is used by optics and probes.
export const CROSSING_SEAS = /* glsl */ `
uniform vec2 uCrossCurrent;

float crossingWhitewater(vec2 wave) {
  return max(
    smoothstep(.87, .99, wave.x) * smoothstep(.28, .82, wave.y),
    smoothstep(.87, .99, wave.y) * smoothstep(.28, .82, wave.x));
}

vec4 crossingCrest(vec2 p, float clock, float chop) {
  float severity = smoothstep(.30, .94, chop);
  if (severity == 0.0) return vec4(0.0);

  // The two fronts curve independently, then only overlapping packets carry sharp crests.
  vec2 k1 = vec2(.39, .14), k2 = vec2(-.17, .48);
  vec2 bendA = vec2(.051,.081), bendB = vec2(.111,-.064);
  float u = dot(p, bendA) + .17 * clock, v = dot(p, bendB) - .31 * clock;
  float warpA = sin(u), warpB = sin(v);
  float a = dot(p, k1) - 2.43 * clock + 1.66 * warpA + 1.09 * warpB;
  float b = dot(p, k2) - 2.30 * clock - 1.48 * warpA + 1.46 * warpB;
  float sa = max(0.0, sin(a)), sb = max(0.0, sin(b));
  float aa = sa * sa, bb = sb * sb;
  float ca = cos(a), cb = cos(b);
  // A small bound harmonic gives each crest a steeper front and a longer back.
  float skewA = 1.0 + .37 * ca, skewB = 1.0 + .31 * cb;
  float frontA = aa * sa * skewA, frontB = bb * sb * skewB;
  vec2 packetA = vec2(.107,.149), packetB = vec2(-.159,.097);
  float c = dot(p, packetA) - .42 * clock + .65 * warpB;
  float d = dot(p, packetB) - .29 * clock - .48 * warpA;
  float energy = .61 * sin(c) + .39 * sin(d);
  float gate = clamp((energy + .40) / 1.0, 0.0, 1.0);
  float set = .10 + .90 * gate * gate * (3.0 - 2.0 * gate);
  // Opposing flow steepens a front; it doesn't create a separate wave train.
  float opposing = max(-dot(uCrossCurrent, normalize(k1)), -dot(uCrossCurrent, normalize(k2)));
  float height = .78 * severity * (1.0 + .32 * clamp(opposing, 0.0, .95));
  float strength = height * set;
  float peak = frontA * frontB - .045;
  vec2 gradU = cos(u) * bendA, gradV = cos(v) * bendB;
  vec2 gradA = k1 + 1.66 * gradU + 1.09 * gradV;
  vec2 gradB = k2 - 1.48 * gradU + 1.46 * gradV;
  vec2 gradEnergy = .61 * cos(c) * (packetA + .65 * gradV)
    + .39 * cos(d) * (packetB - .48 * gradU);
  float da = aa * (3.0 * ca * skewA - .37 * aa);
  float db = bb * (3.0 * cb * skewB - .31 * bb);
  vec2 slope = strength * (da * frontB * gradA + db * frontA * gradB)
    + 5.4 * height * gate * (1.0 - gate) * gradEnergy * peak;
  float foam = 0.0;
  float breaking = smoothstep(.49, .87, chop) * smoothstep(.37, .88, set);
  if (breaking > 0.0) {
    // Follow an older point on the crest as the water carries its whitewater away.
    // Two decaying age bands approximate a short trail without a history texture.
    vec2 drift = .53 * normalize(k1 + k2) + uCrossCurrent * .44;
    vec2 along = vec2(dot(gradA, drift), dot(gradB, drift))
      + vec2(-2.43 + .2822 * cos(u) - .3379 * cos(v),
             -2.30 - .2516 * cos(u) - .4526 * cos(v));
    vec2 phase = vec2(a, b);
    float fresh = crossingWhitewater(vec2(sa, sb)) * smoothstep(-.12, .28, ca + cb);
    float wake = .53 * crossingWhitewater(sin(phase - along * .36))
      + .25 * crossingWhitewater(sin(phase - along * (.91 + .19 * warpA)));
    foam = breaking * max(fresh, wake);
  }
  return vec4(strength * peak, slope, foam);
}
`;
