export interface ControlSettings {
  mouseSensitivity: number;
  cursorSensitivity: number;
  lookSensitivity: number;
  invertHotbarScroll: boolean;
  lockHorizon: boolean;
  toggleSprint: boolean;
  toggleCrouch: boolean;
}

export const GRAPHICS_QUALITIES = ['low', 'medium', 'high', 'ultra'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];
export type ToneMappingProfile = 'realistic' | 'warm_cinema' | 'crisp_daylight';

export interface GraphicsAdvancedOverrides {
  aerialPerspective?: boolean;
  volumetricFog?: 'off' | 'low' | 'high';
  cloudQuality?: 'off' | 'fast' | 'medium' | 'high' | 'ultra';
  cloudLayers?: 'single' | 'multi';
  cloudShadows?: boolean;
  skyIbl?: 'off' | 'low' | 'high';
  indirect?: boolean;
  solarGlare?: boolean;
  toneProfile?: ToneMappingProfile;
  shadowQuality?: 'off' | 'low' | 'medium' | 'high';
  raftShadows?: boolean;
  entityShadows?: boolean;
  oceanMode?: 'smooth_analytic' | 'fft_medium' | 'fft_high';
  waterOptics?: boolean;
  foliageQuality?: 'low' | 'medium' | 'high';
}

export type ResolvedGraphicsProfile = Required<GraphicsAdvancedOverrides>;

const BOOLEANS = [false, true] as const;
export const GRAPHICS_OVERRIDE_VALUES = {
  aerialPerspective: BOOLEANS,
  volumetricFog: ['off', 'low', 'high'],
  cloudQuality: ['off', 'fast', 'medium', 'high', 'ultra'],
  cloudLayers: ['single', 'multi'],
  cloudShadows: BOOLEANS,
  skyIbl: ['off', 'low', 'high'],
  indirect: BOOLEANS,
  solarGlare: BOOLEANS,
  toneProfile: ['realistic', 'warm_cinema', 'crisp_daylight'],
  shadowQuality: ['off', 'low', 'medium', 'high'],
  raftShadows: BOOLEANS,
  entityShadows: BOOLEANS,
  oceanMode: ['smooth_analytic', 'fft_medium', 'fft_high'],
  waterOptics: BOOLEANS,
  foliageQuality: ['low', 'medium', 'high'],
} as const satisfies { [K in keyof ResolvedGraphicsProfile]: readonly ResolvedGraphicsProfile[K][] };

const LOW_PROFILE: ResolvedGraphicsProfile = {
  aerialPerspective: true, volumetricFog: 'off', cloudQuality: 'fast', cloudLayers: 'multi', cloudShadows: false,
  skyIbl: 'low', indirect: false, solarGlare: false, toneProfile: 'realistic',
  shadowQuality: 'off', raftShadows: false, entityShadows: false,
  oceanMode: 'smooth_analytic', waterOptics: false, foliageQuality: 'low',
};
const MEDIUM_PROFILE: ResolvedGraphicsProfile = {
  ...LOW_PROFILE, volumetricFog: 'low', cloudQuality: 'medium', cloudShadows: true, solarGlare: true,
  shadowQuality: 'medium', raftShadows: true, entityShadows: true,
  oceanMode: 'fft_medium', waterOptics: true, foliageQuality: 'medium',
};
const HIGH_PROFILE: ResolvedGraphicsProfile = {
  ...MEDIUM_PROFILE, volumetricFog: 'high', cloudQuality: 'high', skyIbl: 'high', indirect: true,
  shadowQuality: 'high', oceanMode: 'fft_high', foliageQuality: 'high',
};
const GRAPHICS_PROFILES: Readonly<Record<GraphicsQuality, ResolvedGraphicsProfile>> = {
  low: LOW_PROFILE, medium: MEDIUM_PROFILE, high: HIGH_PROFILE, ultra: { ...HIGH_PROFILE, cloudQuality: 'ultra' },
};

export const PIXEL_RATIO_CAP: Readonly<Record<GraphicsQuality, number>> = { low: 1, medium: 1.5, high: 2, ultra: 2 };

export function normalizeGraphicsAdvancedOverrides(input: unknown): GraphicsAdvancedOverrides {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const candidate = input as Record<string, unknown>;
  return Object.fromEntries(Object.entries(GRAPHICS_OVERRIDE_VALUES).flatMap(([key, values]) =>
    values.some((value) => value === candidate[key]) ? [[key, candidate[key]]] : []));
}

export function resolveGraphicsProfile(
  quality: GraphicsQuality, overrides: GraphicsAdvancedOverrides = {},
): ResolvedGraphicsProfile {
  return { ...GRAPHICS_PROFILES[quality], ...normalizeGraphicsAdvancedOverrides(overrides) };
}

export const LIGHTING_FEATURES = [
  'indirect', 'solarGlare', 'cloudShadows', 'raftShadows', 'entityShadows',
] as const;
export type LightingFeature = (typeof LIGHTING_FEATURES)[number];
export type LightingOverrides = Partial<Record<LightingFeature, boolean>>;
export type ResolvedLighting = Record<LightingFeature, boolean>;

export function normalizeLightingOverrides(input: unknown): LightingOverrides {
  if (input === null || typeof input !== 'object') return {};
  const candidate = input as Record<string, unknown>;
  const output: LightingOverrides = {};
  for (const key of LIGHTING_FEATURES) {
    if (typeof candidate[key] === 'boolean') output[key] = candidate[key];
  }
  return output;
}

export function resolveLighting(quality: GraphicsQuality, overrides: LightingOverrides = {}): ResolvedLighting {
  const profile = resolveGraphicsProfile(quality, overrides);
  // Legacy callers treated these three passes as unavailable in the low preset.
  const fast = quality === 'low';
  return {
    indirect: !fast && profile.indirect,
    solarGlare: profile.solarGlare,
    cloudShadows: profile.cloudShadows,
    raftShadows: !fast && profile.raftShadows,
    entityShadows: !fast && profile.entityShadows,
  };
}

export const GRAPHICS_BRIGHTNESS = { min: 0.6, max: 1.8, step: 0.05, standard: 1 } as const;

export function normalizeGraphicsBrightness(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return GRAPHICS_BRIGHTNESS.standard;
  return Math.max(GRAPHICS_BRIGHTNESS.min, Math.min(GRAPHICS_BRIGHTNESS.max, value));
}

export const GRAPHICS_RENDER_SCALE = { min: 0.6, max: 1, step: 0.05, standard: 1 } as const;

export function normalizeGraphicsRenderScale(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return GRAPHICS_RENDER_SCALE.standard;
  return Math.max(GRAPHICS_RENDER_SCALE.min, Math.min(GRAPHICS_RENDER_SCALE.max, value));
}

export interface GraphicsSettings {
  brightness: number;
  renderScale: number;
  fov: number;
  quality: GraphicsQuality;
  showFps: boolean;
  advanced: GraphicsAdvancedOverrides;
  lighting?: LightingOverrides;
}

export interface AudioSettings {
  masterVolume: number;
  oceanVolume: number;
  sfxVolume: number;
}

export type KeyAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'crouchDive'
  | 'jumpSwimUp'
  | 'primaryAction'
  | 'secondaryAction'
  | 'interact'
  | 'toggleInventory'
  | 'rotate'
  | 'mirror'
  | 'remove'
  | 'dropItem'
  | 'hotbar1'
  | 'hotbar2'
  | 'hotbar3'
  | 'hotbar4'
  | 'hotbar5'
  | 'hotbar6'
  | 'hotbar7'
  | 'hotbar8'
  | 'hotbar9';

export type KeyBindings = Record<KeyAction, string>;

export interface UserSettings {
  controls: ControlSettings;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  keyBindings: KeyBindings;
}

export type KeyBindingGroup = 'movement' | 'actions' | 'building' | 'hotbar';

export interface KeyActionMeta {
  action: KeyAction;
  label: string;
  hint?: string;
  group: KeyBindingGroup;
}

export const KEY_ACTION_META: readonly KeyActionMeta[] = [
  { action: 'moveForward', label: '前进', group: 'movement' },
  { action: 'moveBackward', label: '后退', group: 'movement' },
  { action: 'moveLeft', label: '向左移动', group: 'movement' },
  { action: 'moveRight', label: '向右移动', group: 'movement' },
  { action: 'sprint', label: '加速 / 冲刺', group: 'movement' },
  { action: 'crouchDive', label: '下蹲 / 水中下潜', hint: '陆地下蹲，入水后向下潜游', group: 'movement' },
  { action: 'jumpSwimUp', label: '跳跃 / 水中上浮', hint: '陆地跳跃，入水后向上浮游', group: 'movement' },

  { action: 'primaryAction', label: '操作一（主操作）', hint: '采集、使用工具、放置确认', group: 'actions' },
  { action: 'secondaryAction', label: '操作二（副操作）', hint: '蓄力、副手动作或取消', group: 'actions' },
  { action: 'interact', label: '互动 / 拾取', group: 'actions' },
  { action: 'toggleInventory', label: '打开 / 关闭背包', group: 'actions' },
  { action: 'dropItem', label: '丢弃物品', hint: '默认装箱；Shift 丢出原物', group: 'actions' },

  { action: 'rotate', label: '旋转建筑', group: 'building' },
  { action: 'mirror', label: '镜像翻转', group: 'building' },
  { action: 'remove', label: '移除 / 拆除', group: 'building' },

  { action: 'hotbar1', label: '物品栏 1', group: 'hotbar' },
  { action: 'hotbar2', label: '物品栏 2', group: 'hotbar' },
  { action: 'hotbar3', label: '物品栏 3', group: 'hotbar' },
  { action: 'hotbar4', label: '物品栏 4', group: 'hotbar' },
  { action: 'hotbar5', label: '物品栏 5', group: 'hotbar' },
  { action: 'hotbar6', label: '物品栏 6', group: 'hotbar' },
  { action: 'hotbar7', label: '物品栏 7', group: 'hotbar' },
  { action: 'hotbar8', label: '物品栏 8', group: 'hotbar' },
  { action: 'hotbar9', label: '物品栏 9', group: 'hotbar' },
] as const;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ControlLeft',
  crouchDive: 'ShiftLeft',
  jumpSwimUp: 'Space',
  primaryAction: 'Mouse0',
  secondaryAction: 'Mouse2',
  interact: 'KeyE',
  toggleInventory: 'Tab',
  rotate: 'KeyR',
  mirror: 'KeyZ',
  remove: 'KeyX',
  dropItem: 'KeyQ',
  hotbar1: 'Digit1',
  hotbar2: 'Digit2',
  hotbar3: 'Digit3',
  hotbar4: 'Digit4',
  hotbar5: 'Digit5',
  hotbar6: 'Digit6',
  hotbar7: 'Digit7',
  hotbar8: 'Digit8',
  hotbar9: 'Digit9',
};

/** 快捷栏槽位与键位动作一一对应，长度等于 GAME_CONFIG.HOTBAR_SIZE。 */
export const HOTBAR_ACTIONS: readonly KeyAction[] = [
  'hotbar1',
  'hotbar2',
  'hotbar3',
  'hotbar4',
  'hotbar5',
  'hotbar6',
  'hotbar7',
  'hotbar8',
  'hotbar9',
];

export const DEFAULT_USER_SETTINGS: UserSettings = {
  controls: {
    mouseSensitivity: 1.0,
    cursorSensitivity: 1.0,
    lookSensitivity: 1.0,
    invertHotbarScroll: false,
    lockHorizon: true,
    toggleSprint: false,
    toggleCrouch: false,
  },
  graphics: {
    brightness: GRAPHICS_BRIGHTNESS.standard,
    renderScale: GRAPHICS_RENDER_SCALE.standard,
    fov: 68,
    quality: 'medium',
    showFps: false,
    advanced: {},
  },
  audio: {
    masterVolume: 0.8,
    oceanVolume: 0.65,
    sfxVolume: 0.8,
  },
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

export function formatKeyCode(code: string): string {
  if (code === 'Mouse0') return '鼠标左键';
  if (code === 'Mouse1') return '鼠标中键';
  if (code === 'Mouse2') return '鼠标右键';
  if (code === 'Space') return 'Space';
  if (code === 'Escape') return 'ESC';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'Tab') return 'Tab';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}
