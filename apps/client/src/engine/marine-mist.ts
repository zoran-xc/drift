// Closed-form Beer–Lambert extinction through an exponentially thinning sea layer.
// The surfaces and sky use the same world height and incident light, without a render pass.
export const MARINE_MIST = /* glsl */ `
  vec3 marineMist(vec3 radiance, vec3 eye, vec3 ray, float distance,
                  float fog, vec3 ambient, vec3 lightDir, vec3 light, float strength) {
    if (fog <= .001) return radiance;

    float endHeight = eye.y + distance * ray.y;
    if (max(eye.y, endHeight) < 0.) return radiance;
    if ((eye.y < 0.) != (endHeight < 0.)) {
      distance *= max(eye.y, endHeight) / max(.001, abs(eye.y - endHeight));
    }
    float start = max(eye.y, 0.);
    float end = max(endHeight, 0.);
    float difference = abs(end - start) / 8.0;
    float meanDensity = exp(-min(start, end) / 8.0) *
      (difference < .002 ? 1. : (1. - exp(-difference)) / difference);
    float opacity = 1. - exp(-.072 * fog * meanDensity * distance);
    float cosine = clamp(dot(ray, lightDir), -1., 1.);
    float phase = .32 / pow(1.34 - 1.16 * cosine, 1.5);
    vec3 scatter = ambient + light * (min(phase, 3.0) * .20 * strength);
    return mix(radiance, scatter, opacity);
  }
`;
