import { create } from 'zustand';
import {
  DEFAULT_AVATAR_DNA,
  sanitizeAvatarDNA,
  type AvatarDNA,
} from '@drift/shared';
import type {
  AnimDebugSnapshot,
  PreviewActionId,
  TerrainTestMode,
} from '../engine/player-animation.js';

const STORAGE_KEY = 'drift_avatar_dna_v1';

import type { StudioGripAngle } from '../engine/first-person-grip.js';

export type { StudioGripAngle };

export type StudioCameraPreset = 'front' | 'three_quarter' | 'side' | 'back';

export const STUDIO_CAMERA_YAW: Record<StudioCameraPreset, number> = {
  front: 0,
  three_quarter: 0.62,
  side: Math.PI * 0.5,
  back: Math.PI,
};

function loadInitialDNA(): AvatarDNA {
  if (typeof window === 'undefined') return DEFAULT_AVATAR_DNA;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_AVATAR_DNA;
    return sanitizeAvatarDNA(JSON.parse(raw));
  } catch {
    return DEFAULT_AVATAR_DNA;
  }
}

function persistDNA(dna: AvatarDNA): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(dna));
  } catch {
    // 忽略隐私模式存储受限
  }
}

export interface AvatarStoreState {
  dna: AvatarDNA;
  previewAction: PreviewActionId;
  terrainMode: TerrainTestMode;
  previewSpeed: number;
  previewPaused: boolean;
  previewHeldItemId: string | null;
  cameraPreset: StudioCameraPreset;
  gripAngle: StudioGripAngle | null;
  orbitYaw: number;
  orbitPitch: number;
  orbitDistance: number;
  stepTrigger: number;
  animDebug: AnimDebugSnapshot;

  setDNA: (dna: AvatarDNA) => void;
  patchDNA: (updater: (prev: AvatarDNA) => AvatarDNA) => void;
  resetDNA: () => void;

  setPreviewAction: (action: PreviewActionId) => void;
  setTerrainMode: (mode: TerrainTestMode) => void;
  setPreviewSpeed: (speed: number) => void;
  setPreviewPaused: (paused: boolean) => void;
  setPreviewHeldItemId: (itemId: string | null) => void;
  setCameraPreset: (preset: StudioCameraPreset) => void;
  setGripAngle: (angle: StudioGripAngle | null) => void;
  setOrbitAngles: (yaw: number, pitch: number, distance?: number) => void;
  triggerSingleStep: () => void;
  setAnimDebug: (debug: AnimDebugSnapshot) => void;
}

export const useAvatarStore = create<AvatarStoreState>()((set) => ({
  dna: loadInitialDNA(),
  previewAction: 'idle',
  terrainMode: 'flat',
  previewSpeed: 1,
  previewPaused: false,
  previewHeldItemId: null,
  cameraPreset: 'three_quarter',
  gripAngle: null,
  orbitYaw: STUDIO_CAMERA_YAW.three_quarter,
  orbitPitch: 0.14,
  orbitDistance: 2.85,
  stepTrigger: 0,
  animDebug: {
    state: 'idle',
    phase: 0,
    airHeight: 0,
    landingWeight: 0,
    leftFootHeight: 0,
    rightFootHeight: 0,
    leftPlanted: true,
    rightPlanted: true,
    travelZ: 0,
  },

  setDNA: (raw) => {
    const dna = sanitizeAvatarDNA(raw);
    persistDNA(dna);
    set({ dna });
  },
  patchDNA: (updater) =>
    set((state) => {
      const dna = sanitizeAvatarDNA(updater(state.dna));
      persistDNA(dna);
      return { dna };
    }),
  resetDNA: () => {
    persistDNA(DEFAULT_AVATAR_DNA);
    set({ dna: DEFAULT_AVATAR_DNA });
  },

  setPreviewAction: (previewAction) => set({ previewAction }),
  setTerrainMode: (terrainMode) => set({ terrainMode }),
  setPreviewSpeed: (previewSpeed) => set({ previewSpeed }),
  setPreviewPaused: (previewPaused) => set({ previewPaused }),
  setPreviewHeldItemId: (previewHeldItemId) => set({ previewHeldItemId }),
  setGripAngle: (gripAngle) => set((state) => ({ gripAngle,
    previewHeldItemId: gripAngle && !state.gripAngle ? state.previewHeldItemId ?? 'tool_hammer' : state.previewHeldItemId,
  })),
  setCameraPreset: (cameraPreset) =>
    set({
      cameraPreset,
      gripAngle: null,
      orbitYaw: STUDIO_CAMERA_YAW[cameraPreset],
      orbitPitch: 0.14,
    }),
  setOrbitAngles: (orbitYaw, orbitPitch, orbitDistance) =>
    set((state) => ({
      orbitYaw,
      orbitPitch: Math.max(-0.25, Math.min(0.65, orbitPitch)),
      orbitDistance:
        orbitDistance !== undefined
          ? Math.max(1.65, Math.min(4.6, orbitDistance))
          : state.orbitDistance,
    })),
  triggerSingleStep: () => set((state) => ({ previewPaused: true, stepTrigger: state.stepTrigger + 1 })),
  setAnimDebug: (animDebug) => set({ animDebug }),
}));
