import { smoothStep, type SkyState } from '@drift/shared';

export const MARINE_PRESETS = {
  clear: { sea: 0, sky: 0, precipitation: 0, fog: 0, wind: 1.5 },
  fair: { sea: 1, sky: 1.5, precipitation: 0, fog: 0, wind: 3 },
  drizzle: { sea: .7, sky: 2.5, precipitation: .24, fog: 0, wind: 3 },
  rain: { sea: 1.35, sky: 2.65, precipitation: .52, fog: null, wind: 5 },
  heavy: { sea: 2.1, sky: 2.8, precipitation: .76, fog: null, wind: 8 },
  thunder: { sea: 1.95, sky: 2.93, precipitation: .64, fog: null, wind: 7 },
  gale: { sea: 2.7, sky: 3, precipitation: .89, fog: null, wind: 11 },
  cyclone: { sea: 3, sky: 3, precipitation: 1, fog: null, wind: 15, hurricane: 1 },
  fog: { sea: .65, sky: 2, precipitation: 0, fog: .92, wind: 1.5 },
} as const;

export const CLOUD_FORMS = {
  auto: [1, 1, 1, 0, 0],
  cumulus: [1, .12, .15, 0, 0],
  stratus: [1, .18, .15, 1, 0],
  altocumulus: [.1, 1, .22, 0, 0],
  cirrus: [0, .12, 1, 0, 0],
  nimbostratus: [1, 1, 0, 1, 0],
  cumulonimbus: [1, .36, .15, 0, 1],
} as const;

export type CloudForm = keyof typeof CLOUD_FORMS;

/** Weather targets ease together: a rain front raises the cloud base coverage
 * and opacity before rain can reach the camera. Fog remains independent. */
export function marineCloudTarget(sky: SkyState, rain: number, form: CloudForm): {
  sky: SkyState;
  layers: (typeof CLOUD_FORMS)[CloudForm];
  sheet: number;
  tower: number;
  loweredBase: number;
  deepening: number;
  ceiling: number;
} {
  const layers = CLOUD_FORMS[form];
  const wet = smoothStep(0, .24, rain);
  const tower = Math.max(layers[4], smoothStep(.56, .96, rain));
  const sheet = Math.max(layers[3], wet * (1 - tower));
  const downpour = smoothStep(.40, .95, rain);
  const ceiling = smoothStep(.67, .94, rain) * smoothStep(.60, .91, sky.storm);
  return {
    sky: {
      cloudCover: Math.max(sky.cloudCover, wet * (.86 + .13 * tower), form === 'auto' ? 0 : .61),
      cloudLayers: Math.max(sky.cloudLayers, wet * .86, form === 'auto' ? 0 : .84),
      storm: Math.max(sky.storm, wet * (.23 + rain * .54), tower * .83),
    },
    layers,
    sheet,
    tower,
    loweredBase: 1 - .47 * downpour - .16 * ceiling,
    deepening: 1 + 1.08 * downpour + .54 * ceiling,
    ceiling,
  };
}
