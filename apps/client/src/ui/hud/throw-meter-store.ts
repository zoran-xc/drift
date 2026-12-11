import { create } from 'zustand';

export const HOOK_CHARGE_MS = 1100;

export const useThrowMeter = create<{ hookStartedAt: number | null; throwStartedAt: number | null }>(
  () => ({ hookStartedAt: null, throwStartedAt: null }),
);
