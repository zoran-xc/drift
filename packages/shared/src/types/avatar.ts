/**
 * 浮木 (Drift) — 自主建模模块化二次元写实比例角色契约 (AvatarDNA)
 * 所有五官、发型、服装、身材比例均由几十字节 JSON 驱动，本地持久化并随房间联机实时同步。
 */

export type AvatarGender = 'male' | 'female';
export type BodyPresetId = 'balanced' | 'slender' | 'athletic' | 'petite';
export type EyeStyleId = 'bright' | 'sharp' | 'gentle' | 'cat';
export type BrowStyleId = 'natural' | 'bold' | 'soft' | 'arched';
export type MouthStyleId = 'smile' | 'calm' | 'smirk' | 'cheerful';

export type HairStyleId = 'short_layered' | 'long_straight' | 'high_ponytail' | 'bob_cut';
export type HatStyleId = 'none' | 'straw_hat' | 'captain_cap';
export type TopStyleId = 'sailor_shirt' | 'adventure_vest' | 'coastal_jacket';
export type BottomStyleId = 'cargo_pants' | 'sailor_shorts' | 'pleated_skirt';
export type ShoeStyleId = 'leather_boots' | 'deck_sneakers';

export interface AvatarProportions {
  preset: BodyPresetId;
  heightScale: number;    // 0.88 ~ 1.12
  headScale: number;      // 0.90 ~ 1.12
  shoulderWidth: number;  // 0.86 ~ 1.16
  legRatio: number;       // 0.92 ~ 1.12
}

export interface AvatarFaceConfig {
  skinTone: string;
  eyeStyle: EyeStyleId;
  eyeColor: string;
  browStyle: BrowStyleId;
  mouthStyle: MouthStyleId;
  blush: boolean;
}

export interface AvatarHairConfig {
  style: HairStyleId;
  color: string;
  hat: HatStyleId;
}

export interface AvatarOutfitConfig {
  top: TopStyleId;
  topColor: string;
  topAccent: string;
  bottom: BottomStyleId;
  bottomColor: string;
  shoes: ShoeStyleId;
  shoeColor: string;
}

export interface AvatarDNA {
  gender: AvatarGender;
  proportions: AvatarProportions;
  face: AvatarFaceConfig;
  hair: AvatarHairConfig;
  outfit: AvatarOutfitConfig;
}

export interface AvatarOptionMeta<T extends string> {
  id: T;
  label: string;
}

export const BODY_PRESETS: Record<BodyPresetId, Omit<AvatarProportions, 'preset'> & { label: string }> = {
  balanced: { label: '标准修长', heightScale: 1.0, headScale: 1.0, shoulderWidth: 1.0, legRatio: 1.0 },
  slender: { label: '纤细高挑', heightScale: 1.04, headScale: 0.95, shoulderWidth: 0.91, legRatio: 1.07 },
  athletic: { label: '挺拔健朗', heightScale: 1.06, headScale: 0.96, shoulderWidth: 1.12, legRatio: 1.02 },
  petite: { label: '轻巧灵动', heightScale: 0.91, headScale: 1.06, shoulderWidth: 0.92, legRatio: 0.96 },
};

export const EYE_STYLES: readonly AvatarOptionMeta<EyeStyleId>[] = [
  { id: 'bright', label: '澄澈元气' },
  { id: 'sharp', label: '冷峻锐眼' },
  { id: 'gentle', label: '温柔垂眼' },
  { id: 'cat', label: '灵动上挑' },
];

export const BROW_STYLES: readonly AvatarOptionMeta<BrowStyleId>[] = [
  { id: 'natural', label: '自然平眉' },
  { id: 'bold', label: '英气剑眉' },
  { id: 'soft', label: '柔和弯眉' },
  { id: 'arched', label: '微挑飒眉' },
];

export const MOUTH_STYLES: readonly AvatarOptionMeta<MouthStyleId>[] = [
  { id: 'smile', label: '微笑' },
  { id: 'calm', label: '淡定' },
  { id: 'smirk', label: '自信微扬' },
  { id: 'cheerful', label: '元气开朗' },
];

export const HAIR_STYLES: readonly AvatarOptionMeta<HairStyleId>[] = [
  { id: 'short_layered', label: '层次短发' },
  { id: 'long_straight', label: '海风长直' },
  { id: 'high_ponytail', label: '活力高马尾' },
  { id: 'bob_cut', label: '清爽齐肩发' },
];

export const HAT_STYLES: readonly AvatarOptionMeta<HatStyleId>[] = [
  { id: 'none', label: '无头饰' },
  { id: 'straw_hat', label: '航海草帽' },
  { id: 'captain_cap', label: '水手贝雷帽' },
];

export const TOP_STYLES: readonly AvatarOptionMeta<TopStyleId>[] = [
  { id: 'sailor_shirt', label: '水手翻领衫' },
  { id: 'adventure_vest', label: '探险马甲' },
  { id: 'coastal_jacket', label: '海风短外套' },
];

export const BOTTOM_STYLES: readonly AvatarOptionMeta<BottomStyleId>[] = [
  { id: 'cargo_pants', label: '修身工装裤' },
  { id: 'sailor_shorts', label: '海滨短裤' },
  { id: 'pleated_skirt', label: '百褶短裙' },
];

export const SHOE_STYLES: readonly AvatarOptionMeta<ShoeStyleId>[] = [
  { id: 'leather_boots', label: '中筒航海靴' },
  { id: 'deck_sneakers', label: '轻便甲板鞋' },
];

export const SKIN_TONE_SWATCHES: readonly { label: string; hex: string }[] = [
  { label: '瓷白', hex: '#fde6d6' },
  { label: '自然暖白', hex: '#f5d2b8' },
  { label: '阳光浅麦', hex: '#e7ba94' },
  { label: '海风古铜', hex: '#cf986e' },
];

export const DEFAULT_AVATAR_DNA: AvatarDNA = {
  gender: 'male',
  proportions: {
    preset: 'balanced',
    heightScale: 1.0,
    headScale: 1.0,
    shoulderWidth: 1.0,
    legRatio: 1.0,
  },
  face: {
    skinTone: '#f5d2b8',
    eyeStyle: 'bright',
    eyeColor: '#2d7fb8',
    browStyle: 'natural',
    mouthStyle: 'smile',
    blush: true,
  },
  hair: {
    style: 'short_layered',
    color: '#2e3545',
    hat: 'none',
  },
  outfit: {
    top: 'sailor_shirt',
    topColor: '#f4f1e8',
    topAccent: '#2b5f87',
    bottom: 'cargo_pants',
    bottomColor: '#384654',
    shoes: 'leather_boots',
    shoeColor: '#5c3c24',
  },
};

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function validHex(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

function validEnum<T extends string>(v: unknown, list: readonly AvatarOptionMeta<T>[], fallback: T): T {
  return typeof v === 'string' && list.some((i) => i.id === v) ? (v as T) : fallback;
}

export function sanitizeAvatarDNA(raw: unknown): AvatarDNA {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_AVATAR_DNA);
  }
  const src = raw as Partial<AvatarDNA>;
  const p = src.proportions;
  const f = src.face;
  const h = src.hair;
  const o = src.outfit;

  const preset: BodyPresetId =
    p?.preset && p.preset in BODY_PRESETS ? p.preset : DEFAULT_AVATAR_DNA.proportions.preset;

  const gender: AvatarGender =
    src.gender === 'female' || src.gender === 'male' ? src.gender : DEFAULT_AVATAR_DNA.gender;

  return {
    gender,
    proportions: {
      preset,
      heightScale: clampNum(p?.heightScale, 0.88, 1.12, DEFAULT_AVATAR_DNA.proportions.heightScale),
      headScale: clampNum(p?.headScale, 0.9, 1.12, DEFAULT_AVATAR_DNA.proportions.headScale),
      shoulderWidth: clampNum(p?.shoulderWidth, 0.86, 1.16, DEFAULT_AVATAR_DNA.proportions.shoulderWidth),
      legRatio: clampNum(p?.legRatio, 0.92, 1.12, DEFAULT_AVATAR_DNA.proportions.legRatio),
    },
    face: {
      skinTone: validHex(f?.skinTone, DEFAULT_AVATAR_DNA.face.skinTone),
      eyeStyle: validEnum(f?.eyeStyle, EYE_STYLES, DEFAULT_AVATAR_DNA.face.eyeStyle),
      eyeColor: validHex(f?.eyeColor, DEFAULT_AVATAR_DNA.face.eyeColor),
      browStyle: validEnum(f?.browStyle, BROW_STYLES, DEFAULT_AVATAR_DNA.face.browStyle),
      mouthStyle: validEnum(f?.mouthStyle, MOUTH_STYLES, DEFAULT_AVATAR_DNA.face.mouthStyle),
      blush: typeof f?.blush === 'boolean' ? f.blush : DEFAULT_AVATAR_DNA.face.blush,
    },
    hair: {
      style: validEnum(h?.style, HAIR_STYLES, DEFAULT_AVATAR_DNA.hair.style),
      color: validHex(h?.color, DEFAULT_AVATAR_DNA.hair.color),
      hat: validEnum(h?.hat, HAT_STYLES, DEFAULT_AVATAR_DNA.hair.hat),
    },
    outfit: {
      top: validEnum(o?.top, TOP_STYLES, DEFAULT_AVATAR_DNA.outfit.top),
      topColor: validHex(o?.topColor, DEFAULT_AVATAR_DNA.outfit.topColor),
      topAccent: validHex(o?.topAccent, DEFAULT_AVATAR_DNA.outfit.topAccent),
      bottom: validEnum(o?.bottom, BOTTOM_STYLES, DEFAULT_AVATAR_DNA.outfit.bottom),
      bottomColor: validHex(o?.bottomColor, DEFAULT_AVATAR_DNA.outfit.bottomColor),
      shoes: validEnum(o?.shoes, SHOE_STYLES, DEFAULT_AVATAR_DNA.outfit.shoes),
      shoeColor: validHex(o?.shoeColor, DEFAULT_AVATAR_DNA.outfit.shoeColor),
    },
  };
}
