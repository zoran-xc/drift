/** Analytic sky transmission through a wavy water-to-air interface, for both ocean renderers. */
export const UNDERWATER_SURFACE = /* glsl */ `
  vec3 undersideColor(vec3 ray, vec3 normal, vec3 light, vec3 skyHorizon, vec3 lightColor,
    vec3 reflectedWater, float daylight, float foam) {
    // Reverse ray tracing from the swimmer: steep rays escape, shallow rays reflect back into water.
    const float waterIor = 1.333;
    float cosine = max(0., dot(ray, normal));
    float discriminant = 1. - waterIor * waterIor * (1. - cosine * cosine);
    float window = smoothstep(0., .12, discriminant) * (1. - .8 * foam);
    vec3 airRay = refract(ray, -normal, waterIor);
    float height = max(0., airRay.y);
    vec3 sky = mix(skyHorizon * .83, skyHorizon * vec3(.30, .64, .95), sqrt(height));
    float towardLight = max(0., dot(airRay, light));
    sky += lightColor * daylight * (.17 * pow(towardLight, 12.) + .85 * pow(towardLight, 100.));
    return mix(reflectedWater, sky, window) + skyHorizon * (.13 * foam);
  }
`;
