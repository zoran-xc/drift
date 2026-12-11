import { t } from '../i18n/language.js';
import { useState } from 'react';
import type { OceanPreviewControls } from '../engine/ocean-atmosphere.js';
import { MARINE_PRESETS, type CloudForm } from '../engine/marine-weather.js';
import { FLOTSAM_SPAWN_CONFIG, FLOTSAM_VARIANTS, RESOURCE_PARCEL_MIN, RESOURCE_STACK_LIMIT, getItemDef, OCEAN_SEASON_LABELS,
  type FlotsamKind, type OceanSeason, type WaterImpactMaterial } from '@drift/shared';
import type { DemoResourceId, OceanDemoDrop } from '../engine/ocean-demo-drops.js';
import type { FlotsamSpawnPreview } from '../engine/flotsam-spawn-overlay.js';
import { useAppStore } from '../stores/app-store.js';
import { DxSelect } from './kit/Select.js';
import { useSettingsStore } from '../stores/settings-store.js';

export interface OceanDebugState {
  controls: OceanPreviewControls;
  preset: PresetId;
  closeup: boolean;
  probe: boolean;
  spawn: FlotsamSpawnPreview;
  drop: { id: number; spec: OceanDemoDrop } | null;
}

export const DEFAULT_OCEAN_DEBUG: OceanDebugState = {
  preset: 'custom',
  controls: { sea: 1, sky: 1, hour: 15.4, playing: true, precipitation: null, fog: null },
  closeup: false,
  probe: false,
  spawn: { enabled: false, flight: false, radius: FLOTSAM_SPAWN_CONFIG.spawnRadius },
  drop: null,
};

const SEAS = ['平静', '中浪', '大浪', '巨浪'];
const SKIES = ['晴空', '薄云', '层云', '乌云'];
const PRESETS = {
  custom: '自定义', auto: '自动海况', clear: '晴空静海', fair: '晴间多云',
  drizzle: '小雨', rain: '中雨', heavy: '大雨', thunder: '雷阵雨', gale: '暴雨风暴', cyclone: '飓风海况', fog: '海雾',
} as const;
const CLOUD_LABELS: Record<CloudForm, string> = {
  auto: '随天气', cumulus: '低层积云', stratus: '低层层云', altocumulus: '中层高积云',
  cirrus: '高层卷云', nimbostratus: '雨层云', cumulonimbus: '积雨云',
};
const SEASONS = { auto: '随世界日历', ...OCEAN_SEASON_LABELS };
const RAIN_LABELS = ['无雨', '小雨', '中雨', '大雨', '暴雨'];
type PresetId = keyof typeof PRESETS;

function options<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: t(labels[value]) }));
}

function Dial({ label, value, min, max, step, reading, scroll = false, onChange }: {
  label: string; value: number; min: number; max: number; step: number;
  reading: string; scroll?: boolean; onChange: (value: number) => void;
}) {
  return (
    <label className="studio-ocean-range">
      <span>{label} <output>{reading}</output></span>
      <input aria-label={label} aria-valuetext={reading} type="range" min={min} max={max} step={step}
        value={value} onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        onWheel={scroll ? (e) => {
          if (document.activeElement === e.currentTarget && e.deltaY !== 0) {
            onChange((value + Math.sign(e.deltaY) * .25 + max) % max);
          }
        } : undefined} />
    </label>
  );
}

const MATERIALS = { wood: '木块', metal: '实心金属块', stone: '石块', plastic: '塑料块' } as const;
type DropChoice = { value: string; label: string; choice: OceanDemoDrop };
function dropChoices(): DropChoice[] {
  const items: DemoResourceId[] = ['plank', 'plastic', 'palm_leaf'];
  return [
    ...items.map((itemId): DropChoice => ({ value: itemId, label: t('{0}（堆叠）', t(getItemDef(itemId)!.name)),
      choice: { kind: 'resource', itemId, count: 1 } })),
    ...(Object.keys(FLOTSAM_VARIANTS) as FlotsamKind[]).map((variant): DropChoice => ({
      value: `debris:${variant}`, label: t(FLOTSAM_VARIANTS[variant].name), choice: { kind: 'debris', variant },
    })),
    ...(Object.keys(MATERIALS) as WaterImpactMaterial[]).map((material): DropChoice => ({
      value: `block:${material}`, label: t(MATERIALS[material]), choice: { kind: 'block', material },
    })),
  ];
}

function rangeLabel(labels: string[], value: number) {
  const a = Math.floor(value), b = Math.ceil(value);
  return a === b ? labels[a]! : `${labels[a]} → ${labels[b]}`;
}

function clockLabel(hours: number) {
  const minutes = Math.round(hours * 60) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function OceanDebugPanel({ state, onChange }: {
  state: OceanDebugState;
  onChange: (state: OceanDebugState) => void;
}) {
  const { controls, preset, spawn } = state;
  const [item, setItem] = useState('plank');
  const [count, setCount] = useState(1);
  const choices = dropChoices();
  const choice = (choices.find(entry => entry.value === item) ?? choices[0]!).choice;
  const resource = choice.kind === 'resource';
  const roomCount = useAppStore(s => !s.inRoom ? null
    : s.flotsam.reduce((count, body) => count + Number(body.active), 0)
      + s.worldDrops.reduce((count, drop) => count + Number(drop.phase === 'floating'), 0));
  const quality = useSettingsStore((s) => s.settings.graphics.quality);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const update = (patch: Partial<OceanPreviewControls>) => {
    const tuneWeather = Object.keys(patch).some((key) => !['playing', 'hour', 'lightExposure', 'sunHeading', 'season'].includes(key));
    onChange({ ...state, preset: tuneWeather ? 'custom' : preset, controls: { ...controls, ...patch } });
  };
  const applyPreset = (id: PresetId) => {
    if (id === 'custom') { onChange({ ...state, preset: id }); return; }
    const choice: Partial<OceanPreviewControls> = id === 'auto'
      ? { sea: 'auto', sky: 'auto', precipitation: null, fog: null }
      : MARINE_PRESETS[id];
    onChange({ ...state, preset: id, controls: { ...DEFAULT_OCEAN_DEBUG.controls, hour: controls.hour, playing: controls.playing, season: controls.season, ...choice } });
  };
  const sea = typeof controls.sea === 'number' ? controls.sea : 1;
  const sky = typeof controls.sky === 'number' ? controls.sky : 1;
  const hour = controls.hour ?? 15.4;

  return (
    <div className="studio-ocean">
      <p className="studio-ocean-note">{t("直接调整当前画面，不修改房间设置或存档。")}</p>
      <section className="studio-section">
        <div className="studio-ocean-pair">
          <div className="dx-select-field">
            <label htmlFor="ocean-preset">{t("天气预设")}</label>
            <DxSelect id="ocean-preset" label={t("天气预设")} value={preset}
              options={options(PRESETS)} onChange={applyPreset} />
          </div>
          <div className="dx-select-field">
            <label htmlFor="ocean-quality">{t("画质")}</label>
            <DxSelect<typeof quality> id="ocean-quality" label={t("画质")} value={quality}
              onChange={(value) => updateGraphics({ quality: value })} options={[
                { value: 'low', label: t("流畅") },
                { value: 'medium', label: t("标准") },
                { value: 'high', label: t("高画质") },
                { value: 'ultra', label: t("极致") },
              ]} />
          </div>
        </div>
        <div className="studio-ocean-actions">
          <button type="button" className="studio-chip" aria-pressed={controls.hour === null}
            onClick={() => update({ hour: controls.hour === null ? hour : null })}>{t("自动昼夜")}</button>
          <button type="button" className="studio-chip" onClick={() => update({ playing: !controls.playing })}>
            {controls.playing ? t("暂停演变") : t("继续演变")}
          </button>
        </div>
      </section>
      <details className="studio-weather-section" open>
        <summary>{t("海浪与洋流")}</summary>
        <div className="studio-section">
          <Dial label={t("海浪强度")} value={sea} min={0} max={3} step={.01}
            reading={controls.sea === 'auto' ? t("自动") : t(rangeLabel(SEAS, sea))}
            onChange={(sea) => update({ sea })} />
          <Dial label={t("风浪方向偏移")} value={controls.waveDirection ?? 0} min={-180} max={180} step={1}
            reading={`${controls.waveDirection ?? 0}°`} onChange={(waveDirection) => update({ waveDirection })} />
          <Dial label={t("波浪推进速度")} value={controls.waveSpeed ?? 1} min={.25} max={2} step={.05}
            reading={`${(controls.waveSpeed ?? 1).toFixed(2)}×`} onChange={(waveSpeed) => update({ waveSpeed })} />
          <Dial label={t("表层流速")} value={controls.currentSpeed ?? 0} min={0} max={2} step={.05}
            reading={controls.currentSpeed == null ? t("自动") : `${controls.currentSpeed.toFixed(2)} m/s`}
            onChange={(currentSpeed) => update({ currentSpeed })} />
          <Dial label={t("洋流方向")} value={controls.currentDirection ?? 0} min={0} max={360} step={1}
            reading={`${controls.currentDirection ?? 0}°`} onChange={(currentDirection) => update({ currentDirection })} />
          <p className="studio-ocean-note">{t("洋流调试只改变水面表现，不推动船或物品。")}</p>
        </div>
      </details>
      <details className="studio-weather-section">
        <summary>{t("云层与降雨")}</summary>
        <div className="studio-section">
          <div className="studio-ocean-pair">
            <div className="dx-select-field">
              <label htmlFor="ocean-cloud-form">{t("云型")}</label>
              <DxSelect id="ocean-cloud-form" label={t("云型")} value={controls.cloudForm ?? 'auto'}
                options={options(CLOUD_LABELS)} onChange={(cloudForm) => update({ cloudForm })} />
            </div>
            <div className="dx-select-field">
              <label htmlFor="ocean-precipitation">{t("降雨")}</label>
              <DxSelect id="ocean-precipitation" label={t("降雨")} value={String(controls.precipitation ?? 'auto')}
                onChange={(value) => value === '0.64' ? applyPreset('thunder') : update({ precipitation: value === 'auto' ? null : +value })}
                options={[
                  { value: 'auto', label: t("跟随天气") },
                  ...[0, .24, .52, .76, 1].map((rate, i) => ({ value: String(rate), label: t(RAIN_LABELS[i]!) })),
                  { value: '0.64', label: t("雷阵雨") },
                  { value: '0.89', label: t("风暴雨") },
                ]} />
            </div>
          </div>
          <Dial label={t("云量")} value={sky} min={0} max={3} step={.01}
            reading={controls.sky === 'auto' ? t("自动") : t(rangeLabel(SKIES, sky))}
            onChange={(sky) => update({ sky })} />
          {([
            ['cloudBase', '低云云底'], ['cloudDepth', '低云厚度'],
            ['cloudMid', '中云高度'], ['cloudHigh', '高云高度'],
          ] as const).map(([key, label]) => (
            <Dial key={key} label={t(label)} value={controls[key] ?? 1} min={.5} max={1.65} step={.05}
              reading={`${(controls[key] ?? 1).toFixed(2)}×`} onChange={(v) => update({ [key]: v })} />
          ))}
          <Dial label={t("海面风速")} value={controls.wind ?? 3} min={0} max={15} step={.1}
            reading={controls.wind == null ? t("自动") : `${controls.wind.toFixed(1)} m/s`} onChange={(wind) => update({ wind })} />
          <Dial label={t("海面风吹向")} value={controls.windHeading ?? 0} min={-180} max={180} step={5}
            reading={controls.windHeading == null ? t("自动") : `${controls.windHeading}°`}
            onChange={(windHeading) => update({ windHeading })} />
          {(controls.wind != null || controls.windHeading != null) &&
            <button type="button" className="studio-chip" onClick={() => update({ wind: null, windHeading: null })}>
              {t("跟随分区风场")}
            </button>}
        </div>
      </details>
      <details className="studio-weather-section">
        <summary>{t("时间、光照与海雾")}</summary>
        <div className="studio-section">
          <div className="dx-select-field">
            <label htmlFor="ocean-season">{t('季节预览')}</label>
            <DxSelect<OceanSeason | 'auto'> id="ocean-season" label={t('季节预览')} value={controls.season ?? 'auto'}
              options={options(SEASONS)} onChange={(season) => update({ season })} />
          </div>
          <Dial label={t("时刻")} scroll value={hour} min={0} max={24} step={.05}
            reading={controls.hour === null ? t("昼夜循环") : clockLabel(hour)} onChange={(hour) => update({ hour })} />
          <Dial label={t("日月方位偏移")} value={controls.sunHeading ?? 0} min={-180} max={180} step={1}
            reading={`${controls.sunHeading ?? 0}°`} onChange={(sunHeading) => update({ sunHeading })} />
          <Dial label={t("直射光强度")} value={controls.lightExposure ?? 1} min={0} max={1.8} step={.05}
            reading={`${(controls.lightExposure ?? 1).toFixed(2)}×`} onChange={(lightExposure) => update({ lightExposure })} />
          <div className="dx-select-field">
            <label htmlFor="ocean-fog">{t("海雾")}</label>
            <DxSelect id="ocean-fog" label={t("海雾")} value={String(controls.fog ?? 'auto')}
              onChange={(value) => update({ fog: value === 'auto' ? null : +value })}
              options={options({ auto: '跟随天气', 0: '无雾', .42: '薄雾', .92: '浓雾' })} />
          </div>
        </div>
      </details>
      <section className="studio-section">
        <span className="studio-section-title">{t("漂浮物刷新预览")}</span>
        <div className="studio-ocean-actions">
          <button type="button" className="studio-chip" aria-pressed={spawn.enabled}
            onClick={() => onChange({ ...state, spawn: { ...spawn, enabled: !spawn.enabled, flight: false } })}>
            {t("高亮刷新区域")}
          </button>
          <button type="button" className="studio-chip" aria-pressed={spawn.flight}
            onClick={() => onChange({ ...state, closeup: false, spawn: { ...spawn, enabled: true, flight: !spawn.flight } })}>
            {t("第一人称飞行")}
          </button>
        </div>
        {spawn.enabled && <>
          <Dial label={t("预览范围")} value={spawn.radius} min={100} max={FLOTSAM_SPAWN_CONFIG.previewMaxRadius} step={5}
            reading={`${spawn.radius} m`} onChange={radius => onChange({ ...state, spawn: { ...spawn, radius } })} />
          <p className="studio-ocean-note">
            <span style={{ color: '#f6c460' }}>●</span> {t("黄色：普通刷新受限")}<br />
            <span style={{ color: '#6edf91' }}>●</span> {t("绿色：无人观察满 5 秒后可补充")}<br />
            {t("极少数物品可从水下浮起，黄区也可能出现。")}
          </p>
          <p className="studio-ocean-note">{t("船边 {0} 米 · 玩家身边 {1} 米 · 可见 {2} 米",
            FLOTSAM_SPAWN_CONFIG.shipSafeRadius, FLOTSAM_SPAWN_CONFIG.playerSafeRadius, FLOTSAM_SPAWN_CONFIG.visibleRadius)}</p>
          <p className="studio-ocean-note">{t("每个 {0} 米水域格最多 {1} 个 · 全房间 {2}",
            FLOTSAM_SPAWN_CONFIG.cellSize, FLOTSAM_SPAWN_CONFIG.cellCap,
            roomCount === null ? String(FLOTSAM_SPAWN_CONFIG.roomCap) : `${roomCount}/${FLOTSAM_SPAWN_CONFIG.roomCap}`)}</p>
          <p className="studio-ocean-note">{t("飞行镜头按虚拟玩家计算，只预览，不改变服务器规则。")}</p>
          {spawn.flight && <p className="studio-ocean-note">{t("鼠标移到海面。WASD 移动，Q / E 降升，按住右键转向。")}</p>}
        </>}
      </section>
      <section className="studio-section">
        <span className="studio-section-title">{t("水线与落水")}</span>
        <div className="studio-ocean-actions">
          <button type="button" className="studio-chip" aria-pressed={state.closeup}
            onClick={() => onChange({ ...state, closeup: !state.closeup, spawn: { ...spawn, flight: false } })}>{t("近看水线")}</button>
          <button type="button" className="studio-chip" aria-pressed={state.probe}
            onClick={() => onChange({ ...state, probe: !state.probe })}>{t("折射标尺")}</button>
        </div>
        <div className="studio-ocean-pair studio-ocean-drop">
          <div className="dx-select-field">
            <label htmlFor="ocean-material">{t("测试掉落物")}</label>
            <DxSelect id="ocean-material" label={t("测试掉落物")} value={item} onChange={setItem} options={choices} />
          </div>
          <button type="button" className="studio-chip" onClick={() => onChange({
            ...state, controls: { ...controls, playing: true },
            drop: { id: (state.drop?.id ?? 0) + 1, spec: choice.kind === 'resource' ? { ...choice, count } : choice },
          })}>{t("投放")}</button>
        </div>
        {resource && <label className="studio-ocean-range">
          <span>{t("数量")} <output>{count} · {t(count < RESOURCE_PARCEL_MIN ? "散放" : "装箱")}</output></span>
          <input aria-label={t("数量")} type="range" min={1} max={RESOURCE_STACK_LIMIT} value={count}
            onChange={(e) => setCount(e.currentTarget.valueAsNumber)} />
        </label>}
        <p className="studio-ocean-note">{t("仅用于演示，投放物保留约一分钟。")}</p>
      </section>
    </div>
  );
}
