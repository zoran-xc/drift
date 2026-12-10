/** Analytic sky transmission through a wavy water-to-air interface, for both ocean renderers. */
export const UNDERWATER_SURFACE = /* glsl */ `
  uniform vec3 uFlagThroughWater, uFlagMarkerAxis;
  uniform float uFlagTransmission;

  float refractedFlagLight(vec3 surface, vec3 airRay) {
    if (uFlagTransmission < .001) return 0.;
    vec3 fromCenter = surface - uFlagThroughWater;
    float parallel = dot(airRay,uFlagMarkerAxis);
    float alongFlag = (dot(fromCenter,uFlagMarkerAxis) - parallel*dot(fromCenter,airRay))
      / max(.0001,1. - parallel*parallel);
    vec3 p = uFlagThroughWater + clamp(alongFlag,-.118,.118)*uFlagMarkerAxis - surface;
    float alongRay = dot(p,airRay);
    if (alongRay <= 0.) return 0.;
    float distanceToFlag = length(p - airRay*alongRay);
    float core = 1. - smoothstep(.006,.020,distanceToFlag);
    float halo = 1. - smoothstep(.009,.044,distanceToFlag);
    return (.78*core + .16*halo) * uFlagTransmission;
  }

  vec3 undersideColor(vec3 surface, vec3 ray, vec3 normal, vec3 light, vec3 skyHorizon, vec3 lightColor,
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
    if (window > .001) sky += vec3(.24,.54,.18) * refractedFlagLight(surface,airRay);
    return mix(reflectedWater, sky, window) + skyHorizon * (.13 * foam);
  }
`;
