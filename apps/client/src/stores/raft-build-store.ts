import { create } from 'zustand';
import { DEFAULT_BUILD_MODE, type BuildRotation, type HammerBuildMode } from '../ui/hud/raft-build-target.js';

interface BuildSelection {
  mode: HammerBuildMode;
  rotation: BuildRotation;
  mirrored: boolean;
}

interface BuildMenuState extends BuildSelection {
  open: boolean;
  furnitureAngle: number;
  furnitureMirrored: boolean;
  turnFurniture: (delta: number) => void;
  mirrorFurniture: () => void;
  show: (open: boolean) => void;
  choose: (mode: HammerBuildMode) => void;
  sample: (selection: BuildSelection) => void;
  turn: () => void;
  mirror: () => void;
}

export const useRaftBuildStore = create<BuildMenuState>((set) => ({
  open: false,
  furnitureAngle: 0,
  furnitureMirrored: false,
  turnFurniture: delta => set(s => {
    const angle = s.furnitureAngle + delta;
    return { furnitureAngle: Math.atan2(Math.sin(angle), Math.cos(angle)) };
  }),
  mirrorFurniture: () => set(s => ({ furnitureMirrored: !s.furnitureMirrored })),
  mode: DEFAULT_BUILD_MODE,
  rotation: 0,
  mirrored: false,
  show: (open) => set({ open }),
  choose: (mode) => set({ mode }),
  sample: (selection) => set(selection),
  turn: () => set((s) => ({ rotation: ((s.rotation + 1) % 4) as BuildRotation })),
  mirror: () => set((s) => ({ mirrored: !s.mirrored })),
}));
