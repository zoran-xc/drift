/** Per-digit flexion in degrees, from the knuckle to the fingertip. */
type Flex = readonly [number, number, number];
type GripShape = { fingers: readonly [Flex, Flex, Flex, Flex]; thumb: readonly [number, number, number, number] };

export const HAND_GRIP_SHAPES = {
  fist: {
    fingers: [[47, 71, 50], [52, 73, 51], [53, 74, 49], [48, 67, 44]],
    thumb: [6, -38, 72, 31],
  },
  hollow: {
    fingers: [[20, 42, 27], [23, 47, 33], [25, 49, 32], [22, 44, 31]],
    thumb: [6, -27, 60, 21],
  },
  cup: {
    fingers: [[8, 12, 10], [10, 16, 13], [12, 19, 15], [14, 21, 17]],
    thumb: [9, -14, 26, 7],
  },
} as const satisfies Record<string, GripShape>;

export type HandGripShape = keyof typeof HAND_GRIP_SHAPES;

export const SKIN_SURFACE = { roughness: .92, metalness: 0, envMapIntensity: .42 } as const;
