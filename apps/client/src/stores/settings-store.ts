import { create } from 'zustand';
import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_USER_SETTINGS,
  GRAPHICS_QUALITIES,
  normalizeGraphicsAdvancedOverrides,
  normalizeGraphicsBrightness,
  normalizeGraphicsRenderScale,
  normalizeLightingOverrides,
  type AudioSettings,
  type ControlSettings,
  type GraphicsSettings,
  type KeyAction,
  type KeyBindings,
  type UserSettings,
} from '@drift/shared';

const SETTINGS_STORAGE_KEY = 'drift_user_settings_v1';

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

function loadSettings(): UserSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return cloneDefaultSettings();
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    const controls = parsed.controls;
    const graphics = parsed.graphics;
    const audio = parsed.audio;
    const keys = parsed.keyBindings;

    const mergedKeys: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
    if (keys && typeof keys === 'object') {
      for (const action of Object.keys(DEFAULT_KEY_BINDINGS) as KeyAction[]) {
        const candidate = keys[action];
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          mergedKeys[action] = candidate;
        }
      }
    }

    const settings: UserSettings = {
      controls: {
        mouseSensitivity: clampNumber(
          controls?.mouseSensitivity,
          0.1,
          3.0,
          DEFAULT_USER_SETTINGS.controls.mouseSensitivity,
        ),
        cursorSensitivity: clampNumber(
          controls?.cursorSensitivity,
          0.1,
          3.0,
          DEFAULT_USER_SETTINGS.controls.cursorSensitivity,
        ),
        lookSensitivity: clampNumber(
          controls?.lookSensitivity,
          0.1,
          3.0,
          DEFAULT_USER_SETTINGS.controls.lookSensitivity,
        ),
        invertHotbarScroll:
          typeof controls?.invertHotbarScroll === 'boolean'
            ? controls.invertHotbarScroll
            : DEFAULT_USER_SETTINGS.controls.invertHotbarScroll,
        lockHorizon:
          typeof controls?.lockHorizon === 'boolean'
            ? controls.lockHorizon
            : DEFAULT_USER_SETTINGS.controls.lockHorizon,
        toggleSprint:
          typeof controls?.toggleSprint === 'boolean'
            ? controls.toggleSprint
            : DEFAULT_USER_SETTINGS.controls.toggleSprint,
        toggleCrouch:
          typeof controls?.toggleCrouch === 'boolean'
            ? controls.toggleCrouch
            : DEFAULT_USER_SETTINGS.controls.toggleCrouch,
      },
      graphics: {
        brightness: normalizeGraphicsBrightness(graphics?.brightness),
        renderScale: normalizeGraphicsRenderScale(graphics?.renderScale),
        fov: clampNumber(graphics?.fov, 55, 110, DEFAULT_USER_SETTINGS.graphics.fov),
        quality: GRAPHICS_QUALITIES.find((quality) => quality === graphics?.quality) ?? DEFAULT_USER_SETTINGS.graphics.quality,
        advanced: {
          ...normalizeLightingOverrides(graphics?.lighting),
          ...normalizeGraphicsAdvancedOverrides(graphics?.advanced),
        },
        showFps:
          typeof graphics?.showFps === 'boolean'
            ? graphics.showFps
            : DEFAULT_USER_SETTINGS.graphics.showFps,
      },
      audio: {
        masterVolume: clampNumber(audio?.masterVolume, 0, 1, DEFAULT_USER_SETTINGS.audio.masterVolume),
        oceanVolume: clampNumber(audio?.oceanVolume, 0, 1, DEFAULT_USER_SETTINGS.audio.oceanVolume),
        sfxVolume: clampNumber(audio?.sfxVolume, 0, 1, DEFAULT_USER_SETTINGS.audio.sfxVolume),
      },
      keyBindings: mergedKeys,
    };
    if (graphics?.lighting !== undefined) persistSettings(settings);
    return settings;
  } catch {
    return cloneDefaultSettings();
  }
}

function cloneDefaultSettings(): UserSettings {
  return {
    controls: { ...DEFAULT_USER_SETTINGS.controls },
    graphics: { ...DEFAULT_USER_SETTINGS.graphics, advanced: {} },
    audio: { ...DEFAULT_USER_SETTINGS.audio },
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

function persistSettings(settings: UserSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略隐私模式存储限制
  }
}

export interface SettingsState {
  settings: UserSettings;
  updateControls: (patch: Partial<ControlSettings>) => void;
  updateGraphics: (patch: Partial<GraphicsSettings>) => void;
  updateAudio: (patch: Partial<AudioSettings>) => void;
  setKeyBinding: (action: KeyAction, code: string) => void;
  resetKeyBindings: () => void;
  resetAllSettings: () => void;
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  settings: loadSettings(),

  updateControls: (patch) =>
    set((state) => {
      const next: UserSettings = {
        ...state.settings,
        controls: { ...state.settings.controls, ...patch },
      };
      persistSettings(next);
      return { settings: next };
    }),

  updateGraphics: ({ lighting, advanced, ...patch }) =>
    set((state) => {
      const next: UserSettings = {
        ...state.settings,
        graphics: {
          ...state.settings.graphics,
          ...patch,
          advanced: advanced === undefined
            ? { ...state.settings.graphics.advanced, ...normalizeLightingOverrides(lighting) }
            : { ...normalizeLightingOverrides(lighting), ...normalizeGraphicsAdvancedOverrides(advanced) },
          brightness: normalizeGraphicsBrightness(patch.brightness ?? state.settings.graphics.brightness),
          renderScale: normalizeGraphicsRenderScale(patch.renderScale ?? state.settings.graphics.renderScale),
        },
      };
      persistSettings(next);
      return { settings: next };
    }),

  updateAudio: (patch) =>
    set((state) => {
      const next: UserSettings = {
        ...state.settings,
        audio: { ...state.settings.audio, ...patch },
      };
      persistSettings(next);
      return { settings: next };
    }),

  setKeyBinding: (action, code) =>
    set((state) => {
      const next: UserSettings = {
        ...state.settings,
        keyBindings: {
          ...state.settings.keyBindings,
          [action]: code,
        },
      };
      persistSettings(next);
      return { settings: next };
    }),

  resetKeyBindings: () =>
    set((state) => {
      const next: UserSettings = {
        ...state.settings,
        keyBindings: { ...DEFAULT_KEY_BINDINGS },
      };
      persistSettings(next);
      return { settings: next };
    }),

  resetAllSettings: () =>
    set(() => {
      const next = cloneDefaultSettings();
      persistSettings(next);
      return { settings: next };
    }),
}));
