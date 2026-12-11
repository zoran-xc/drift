import {
  GRAPHICS_BRIGHTNESS, GRAPHICS_OVERRIDE_VALUES, GRAPHICS_QUALITIES, GRAPHICS_RENDER_SCALE,
  resolveGraphicsProfile, type GraphicsQuality, type GraphicsSettings, type ResolvedGraphicsProfile,
} from '@drift/shared';
import { t } from '../i18n/language.js';
import { DxSelect } from './kit/Select.js';
import { SettingSliderRow, SettingToggleRow } from './SettingsRows.js';

const PRESET_LABELS: Record<GraphicsQuality, string> = {
  low: '流畅', medium: '标准', high: '高画质', ultra: '极致',
};
const VALUE_LABELS: Record<string, string> = {
  true: '开启', false: '关闭', off: '关闭', low: '低', medium: '中', high: '高', ultra: '极致',
  fast: '快速', single: '低层云', multi: '多层云',
  realistic: '写实海洋', warm_cinema: '温暖电影', crisp_daylight: '清透日光',
  smooth_analytic: '解析波', fft_medium: '频谱波（中）', fft_high: '频谱波（高）',
};

type AdvancedField = keyof ResolvedGraphicsProfile;
type Cost = '极低' | '低' | '中' | '高';
const ROWS: Record<AdvancedField, readonly [label: string, hint: string, cost: Cost, pending?: true]> = {
  toneProfile: ['色调基调', '调整画面的冷暖与对比度。', '极低', true],
  cloudQuality: ['云层质量', '选择云体的细节和采样精度。', '高'],
  cloudLayers: ['多层云系', '选择只绘制低层云，或保留中层与高层云。', '中'],
  cloudShadows: ['云影', '云层经过时，海面和物体的直射光随之变化。', '低'],
  aerialPerspective: ['航空透视', '让远景逐渐融入天空和地平线。', '低', true],
  volumetricFog: ['体积雾与云隙光柱', '让穿过云隙的阳光在雾中形成光柱。', '高', true],
  skyIbl: ['动态天空反射（IBL）', '让材质随天空和天气改变反光。', '中', true],
  indirect: ['间接光照（SSGI）', '不透明物体反弹光线，需要频谱波。', '高'],
  solarGlare: ['太阳眩光', '直视未被挡住的太阳时出现。', '低'],
  shadowQuality: ['阴影精度', '提高阴影图分辨率。关闭后，两类实体阴影均不绘制。', '高'],
  raftShadows: ['船体与建筑阴影', '船板、墙壁和地形挡住光线。', '中'],
  entityShadows: ['角色与物品阴影', '角色和可移动物体投下的阴影。', '中'],
  oceanMode: ['海面渲染模式', '频谱波需要显卡支持浮点渲染，解析波适合较低预算。', '高'],
  waterOptics: ['水面折射与反射光学', '频谱波支持基于场景颜色和深度的水面光学。', '高'],
  foliageQuality: ['植被与树叶质量', '调整树叶的透光、边缘表现与细节。', '中', true],
};
const ADVANCED_GROUPS: ReadonlyArray<readonly [string, readonly AdvancedField[]]> = [
  ['大气、云层与体积雾', ['cloudQuality', 'cloudLayers', 'cloudShadows', 'aerialPerspective', 'volumetricFog']],
  ['全局光照与阴影', ['skyIbl', 'indirect', 'solarGlare', 'shadowQuality', 'raftShadows', 'entityShadows']],
  ['海洋与植被', ['oceanMode', 'waterOptics', 'foliageQuality']],
];

export function GraphicsSettingsPanel({ graphics, updateGraphics }: {
  graphics: GraphicsSettings;
  updateGraphics: (patch: Partial<GraphicsSettings>) => void;
}) {
  const defaults = resolveGraphicsProfile(graphics.quality);
  const customized = Object.keys(graphics.advanced).length > 0;
  const advancedRow = (field: AdvancedField) => {
    const id = `graphics-${field}`;
    const choices = GRAPHICS_OVERRIDE_VALUES[field];
    const [label, hint, cost, pending] = ROWS[field];
    const inherited = String(defaults[field]);
    const override = graphics.advanced[field];
    return (
      <div className="setting-row graphics-select-row" key={field}>
        <div className="setting-label">
          <label htmlFor={id}>{t(label)}</label>
          <small>{t(hint)} {t('[开销：{0}]', t(cost))}</small>
          {pending && <small>{t('设置会保存，效果将在后续阶段接入。')}</small>}
        </div>
        <div className="setting-control">
          <DxSelect id={id} label={t(label)} value={override === undefined ? 'inherit' : String(override)}
            options={[
              { value: 'inherit', label: t('随画质（{0}）', t(VALUE_LABELS[inherited] ?? inherited)) },
              ...choices.map((value) => ({ value: String(value), label: t(VALUE_LABELS[String(value)] ?? String(value)) })),
            ]}
            onChange={(selected) => {
              const advanced = { ...graphics.advanced };
              if (selected === 'inherit') delete advanced[field];
              else {
                const value = choices.find((item) => String(item) === selected);
                if (value === undefined) return;
                Object.assign(advanced, { [field]: value });
              }
              updateGraphics({ advanced });
            }} />
        </div>
      </div>
    );
  };
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return (
    <section className="settings-section" aria-label={t('画面设置')}>
      <div className="setting-row">
        <div className="setting-label">
          <label htmlFor="graphics-preset">{t('整体画质')}</label>
          <small>{t('影响海面细节、阴影和画面精度。')}</small>
        </div>
        <div className="setting-control">
          <DxSelect id="graphics-preset" label={t('整体画质')} value={graphics.quality}
            onChange={(quality) => updateGraphics({ quality })}
            options={GRAPHICS_QUALITIES.map((value) => ({ value, label: t(PRESET_LABELS[value]) }))} />
        </div>
      </div>
      {customized && (
        <div className="graphics-customization">
          <span className="graphics-customization-badge" role="status">{t('已自定义')}</span>
          <button type="button" className="game-btn game-btn--ghost game-btn--sm" onClick={() => updateGraphics({ advanced: {} })}>
            {t('重置细项为当前预设')}
          </button>
        </div>
      )}
      <details className="setting-lighting graphics-settings-group" open>
        <summary>{t('基础显示')}</summary>
        <SettingSliderRow id="graphics-brightness" hintId="graphics-brightness-hint"
          label={t('画面亮度')} hint={t('只调整游戏画面；高亮度可让夜间更清楚。')}
          min={GRAPHICS_BRIGHTNESS.min} max={GRAPHICS_BRIGHTNESS.max} step={GRAPHICS_BRIGHTNESS.step}
          value={graphics.brightness} display={percent(graphics.brightness)} valueText={percent(graphics.brightness)}
          onChange={(brightness) => updateGraphics({ brightness })} />
        <SettingSliderRow id="graphics-fov" label={t('视野角度 (FOV)')} hint={t('调整第一人称广角，减少海上晕动感')}
          min={55} max={110} step={1} value={graphics.fov} display={`${graphics.fov}°`}
          onChange={(fov) => updateGraphics({ fov })} />
        <SettingSliderRow id="render-scale" label={t('渲染比例')} hint={t('调低比例可减轻显卡负担，界面文字不受影响。')}
          min={GRAPHICS_RENDER_SCALE.min} max={GRAPHICS_RENDER_SCALE.max} step={GRAPHICS_RENDER_SCALE.step}
          value={graphics.renderScale} display={percent(graphics.renderScale)} valueText={percent(graphics.renderScale)}
          onChange={(renderScale) => updateGraphics({ renderScale })} />
        {advancedRow('toneProfile')}
        <SettingToggleRow labelId="graphics-fps" label={t('显示帧率 (FPS)')} hint={t('在画面上显示实时渲染帧率')}
          checked={graphics.showFps} onLabel={t('开启')} offLabel={t('关闭')}
          onToggle={() => updateGraphics({ showFps: !graphics.showFps })} />
      </details>
      {ADVANCED_GROUPS.map(([label, fields]) => (
        <details className="setting-lighting graphics-settings-group" key={label}>
          <summary>{t(label)}</summary>
          {fields.map(advancedRow)}
        </details>
      ))}
    </section>
  );
}
