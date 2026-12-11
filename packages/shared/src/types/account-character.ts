import { DEFAULT_AVATAR_DNA, sanitizeAvatarDNA, type AvatarDNA, type AvatarGender } from './avatar.js';

export const ACCOUNT_CHARACTER_HEIGHT_METERS: Readonly<Record<AvatarGender, number>> = { male: 1.80, female: 1.70 };
export const ACCOUNT_CHARACTER_PROPORTIONS = {
  headScale: [.96, 1.04],
  shoulderWidth: [.94, 1.06],
  legRatio: [.97, 1.03],
} as const;
export type AccountCharacterProportion = keyof typeof ACCOUNT_CHARACTER_PROPORTIONS;

function narrow(value: number, key: AccountCharacterProportion): number {
  const [min, max] = ACCOUNT_CHARACTER_PROPORTIONS[key];
  return Math.round(100 * Math.min(max, Math.max(min, value))) / 100;
}

/** Only appearance leaves this boundary; no arbitrary attributes or world/equipment state. */
export function sanitizeAccountCharacter(raw: unknown): AvatarDNA | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const input = raw as Partial<AvatarDNA>;
  if (input.gender !== 'male' && input.gender !== 'female') return null;
  const base = sanitizeAvatarDNA(input);
  return {
    ...DEFAULT_AVATAR_DNA,
    gender: base.gender,
    proportions: {
      preset: 'balanced',
      heightScale: 1,
      headScale: narrow(base.proportions.headScale, 'headScale'),
      shoulderWidth: narrow(base.proportions.shoulderWidth, 'shoulderWidth'),
      legRatio: narrow(base.proportions.legRatio, 'legRatio'),
    },
    face: { ...DEFAULT_AVATAR_DNA.face },
    hair: { ...DEFAULT_AVATAR_DNA.hair, style: base.hair.style, hat: base.hair.hat },
    outfit: { ...DEFAULT_AVATAR_DNA.outfit, top: base.outfit.top, bottom: base.outfit.bottom, shoes: base.outfit.shoes },
  };
}
