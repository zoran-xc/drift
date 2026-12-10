export const SURVIVAL_DIFFICULTIES = {
  chill: 0,
  easy: .6,
  standard: 1,
  hard: 1.5,
} as const;

export type WorldDifficulty = keyof typeof SURVIVAL_DIFFICULTIES;
export const LOW_SURVIVAL_VITAL = 15;
export const WEAK_MOVEMENT_FACTOR = .6;

export const isSurvivalWeakened = (hunger?: number, thirst?: number) =>
  (hunger ?? 100) <= LOW_SURVIVAL_VITAL || (thirst ?? 100) <= LOW_SURVIVAL_VITAL;

export function normalizeVital(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100;
}

export function normalizeWorldDifficulty(value: unknown): WorldDifficulty {
  return typeof value === 'string' && Object.hasOwn(SURVIVAL_DIFFICULTIES, value) ? value as WorldDifficulty : 'standard';
}
