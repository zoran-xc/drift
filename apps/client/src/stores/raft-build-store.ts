import { create } from 'zustand';
import type { BuildRotation, HammerBuildMode } from '../ui/hud/raft-build-target.js';

interface BuildMenuState {
  open: boolean;
  mode: HammerBuildMode;
  rotation: BuildRotation;
  show: (open: boolean) => void;
  choose: (mode: HammerBuildMode) => void;
  turn: () => void;
}

export const useRaftBuildStore = create<BuildMenuState>((set) => ({
  open: false,
  mode: 'deck',
  rotation: 0,
  show: (open) => set({ open }),
  choose: (mode) => set({ mode }),
  turn: () => set((s) => ({ rotation: ((s.rotation + 1) % 4) as BuildRotation })),
}));
