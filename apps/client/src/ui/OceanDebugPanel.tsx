import { t } from '../i18n/language.js';
import { useState } from 'react';
import type { OceanPreviewControls } from '../engine/ocean-atmosphere.js';
import { FLOTSAM_VARIANTS, RESOURCE_PARCEL_MIN, RESOURCE_STACK_LIMIT, getItemDef,
  type FlotsamKind, type WaterImpactMaterial } from '@drift/shared';
import type { DemoResourceId, OceanDemoDrop } from '../engine/ocean-demo-drops.js';
import { DxSelect } from './kit/Select.js';
import { useSettingsStore } from '../stores/settings-store.js';

export interface OceanDebugState {
  controls: OceanPreviewControls;
  closeup: boolean;
  probe: boolean;
  drop: { id: number; spec: OceanDemoDrop } | null;
}

export const DEFAULT_OCEAN_DEBUG: OceanDebugState = {
  controls: { sea: 1, sky: 1, hour: 15.4, playing: true, precipitation: null, fog: null },
  closeup: false,
  probe: false,
  drop: null,
};

const SEAS = ['平静', '中浪', '大浪', '巨浪'];
const SKIES = ['晴空', '薄云', '层云', '乌云'];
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
  const { controls } = state;
  const [item, setItem] = useState('plank');
  const [count, setCount] = useState(1);
  const choices = dropChoices();
  const choice = (choices.find(entry => entry.value === item) ?? choices[0]!).choice;
  const resource = choice.kind === 'resource';
  const quality = useSettingsStore((s) => s.settings.graphics.quality);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const update = (patch: Partial<OceanPreviewControls>) => onChange({ ...state, controls: { ...controls, ...patch } });
  const sea = typeof controls.sea === 'number' ? controls.sea : 1;
  const sky = typeof controls.sky === 'number' ? controls.sky : 1;
  const hour = controls.hour ?? 15.4;

  return (
    <div className="studio-ocean">
      <p className="studio-ocean-note">{t("直接调整当前画面，不修改房间设置或存档。")}</p>
      <section className="studio-section">
        <span className="studio-section-title">{t("海面与天空")}</span>
        <label className="studio-ocean-range">
          <span>{t("海浪")} <output>{controls.sea === 'auto' ? t("自动") : t(rangeLabel(SEAS, sea))}</output></span>
          <input aria-label={t("海浪强度")} type="range" min={0} max={3} step={0.01} value={sea} onChange={(e) => update({ sea: e.currentTarget.valueAsNumber })} />
        </label>
        <label className="studio-ocean-range">
          <span>{t("云层")} <output>{controls.sky === 'auto' ? t("自动") : t(rangeLabel(SKIES, sky))}</output></span>
          <input aria-label={t("云层厚度")} type="range" min={0} max={3} step={0.01} value={sky} onChange={(e) => update({ sky: e.currentTarget.valueAsNumber })} />
        </label>
        <label className="studio-ocean-range">
          <span>{t("时间")} <output>{controls.hour === null ? t("昼夜循环") : clockLabel(hour)}</output></span>
          <input aria-label={t("时刻")} type="range" min={0} max={24} step={0.05} value={hour}
            onChange={(e) => update({ hour: e.currentTarget.valueAsNumber })}
            onWheel={(e) => {
              if (document.activeElement !== e.currentTarget || e.deltaY === 0) return;
              update({ hour: (hour + Math.sign(e.deltaY) * .25 + 24) % 24 });
            }} />
        </label>
        <div className="studio-ocean-actions">
          <button type="button" className="studio-chip" aria-pressed={controls.sea === 'auto' && controls.sky === 'auto'}
            onClick={() => update(controls.sea === 'auto' && controls.sky === 'auto' ? { sea, sky } : { sea: 'auto', sky: 'auto' })}>{t("自动海况")}</button>
          <button type="button" className="studio-chip" aria-pressed={controls.hour === null}
            onClick={() => update({ hour: controls.hour === null ? hour : null })}>{t("自动昼夜")}</button>
          <button type="button" className="studio-chip" onClick={() => update({ playing: !controls.playing })}>
            {controls.playing ? t("暂停演变") : t("继续演变")}
          </button>
        </div>
        <div className="studio-ocean-pair">
          <div className="dx-select-field">
            <label htmlFor="ocean-precipitation">{t("降雨")}</label>
            <DxSelect id="ocean-precipitation" label={t("降雨")} value={String(controls.precipitation ?? 'auto')}
              onChange={(value) => update({ precipitation: value === 'auto' ? null : +value })}
              options={[
                { value: 'auto', label: t("跟随天气") },
                { value: '0', label: t("无雨") },
                { value: '0.38', label: t("小雨") },
                { value: '0.86', label: t("风雨") },
              ]} />
          </div>
          <div className="dx-select-field">
            <label htmlFor="ocean-fog">{t("海雾")}</label>
            <DxSelect id="ocean-fog" label={t("海雾")} value={String(controls.fog ?? 'auto')}
              onChange={(value) => update({ fog: value === 'auto' ? null : +value })}
              options={[
                { value: 'auto', label: t("跟随天气") },
                { value: '0', label: t("无雾") },
                { value: '0.42', label: t("薄雾") },
                { value: '0.92', label: t("浓雾") },
              ]} />
          </div>
        </div>
        <div className="studio-ocean-pair">
          <div className="dx-select-field">
            <label htmlFor="ocean-quality">{t("画质")}</label>
            <DxSelect<typeof quality> id="ocean-quality" label={t("画质")} value={quality}
              onChange={(value) => updateGraphics({ quality: value })} options={[
                { value: 'low', label: t("流畅") },
                { value: 'medium', label: t("标准") },
                { value: 'high', label: t("高画质") },
              ]} />
          </div>
        </div>
      </section>
      <section className="studio-section">
        <span className="studio-section-title">{t("水线与落水")}</span>
        <div className="studio-ocean-actions">
          <button type="button" className="studio-chip" aria-pressed={state.closeup}
            onClick={() => onChange({ ...state, closeup: !state.closeup })}>{t("近看水线")}</button>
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
