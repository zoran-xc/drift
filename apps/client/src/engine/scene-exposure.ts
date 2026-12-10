import { GRAPHICS_BRIGHTNESS } from '@drift/shared';

const STANDARD_EXPOSURE = 1.08;

/** The renderer applies exposure in linear color before ACES tone mapping. */
export function getSceneExposure(brightness: number, daylight: number, previewNightFloor: number | null): number {
  const night = 1 - Math.max(0, Math.min(1, daylight));
  const standard = GRAPHICS_BRIGHTNESS.standard;
  // A menu preview floor fades away at dawn and never changes the saved time or its sky.
  const previewBrightness = previewNightFloor === null
    ? brightness
    : Math.max(brightness, brightness + (previewNightFloor - brightness) * night);
  const nightBoost = Math.max(0, previewBrightness - standard) * night * 2;
  return STANDARD_EXPOSURE * (previewBrightness + nightBoost);
}
