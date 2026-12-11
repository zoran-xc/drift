import * as THREE from 'three';
import { GRAPHICS_BRIGHTNESS, type ToneMappingProfile } from '@drift/shared';

const STANDARD_EXPOSURE = 1.08;
export const SCENE_TONE = {
  realistic: { mapping: THREE.ACESFilmicToneMapping, exposure: 1, skyTint: [1, 1, 1] },
  warm_cinema: { mapping: THREE.CineonToneMapping, exposure: .95, skyTint: [1.10, .99, .87] },
  crisp_daylight: { mapping: THREE.NeutralToneMapping, exposure: 1.04, skyTint: [.94, 1.02, 1.10] },
} as const;

/** The renderer applies exposure in linear color before tone mapping. */
export function getSceneExposure(brightness: number, daylight: number, previewNightFloor: number | null,
  tone: ToneMappingProfile = 'realistic'): number {
  const night = 1 - Math.max(0, Math.min(1, daylight));
  const standard = GRAPHICS_BRIGHTNESS.standard;
  // A menu preview floor fades away at dawn and never changes the saved time or its sky.
  const previewBrightness = previewNightFloor === null
    ? brightness
    : Math.max(brightness, brightness + (previewNightFloor - brightness) * night);
  const nightBoost = Math.max(0, previewBrightness - standard) * night * 2;
  return STANDARD_EXPOSURE * SCENE_TONE[tone].exposure * (previewBrightness + nightBoost);
}
