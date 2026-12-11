import { create } from 'zustand';
import { DEFAULT_BUILD_MODE, type BuildRotation, type HammerBuildMode } from '../ui/hud/raft-build-target.js';

interface BuildSelection {
  mode: HammerBuildMode;
  rotation: BuildRotation;
  mirrored: boolean;
}

interface BuildMenuState extends BuildSelection {
  open: boolean;
  show: (open: boolean) => void;
  choose: (mode: HammerBuildMode) => void;
  sample: (selection: BuildSelection) => void;
  turn: () => void;
  mirror: () => void;
}

export const useRaftBuildStore = create<BuildMenuState>((set) => ({
  open: false,
  mode: DEFAULT_BUILD_MODE,
  rotation: 0,
  mirrored: false,
  show: (open) => set({ open }),
  choose: (mode) => set({ mode }),
  sample: (selection) => set(selection),
  turn: () => set((s) => ({ rotation: ((s.rotation + 1) % 4) as BuildRotation })),
  mirror: () => set((s) => ({ mirrored: !s.mirrored })),
}));
