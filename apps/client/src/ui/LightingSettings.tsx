import {
  LIGHTING_FEATURES, resolveLighting,
  type GraphicsSettings, type LightingFeature,
} from '@drift/shared';
import { t } from '../i18n/language.js';
import { DxSelect } from './kit/Select.js';

const LABELS: Record<LightingFeature, readonly [string, string]> = {
  indirect: ['间接光照', '让看得见的表面反射光；需要标准或高画质。'],
  solarGlare: ['太阳眩光', '直视未被挡住的太阳时出现。'],
  cloudShadows: ['云影', '云层经过时，海面和物体的直射光随之变化。'],
  raftShadows: ['船体与建筑阴影', '船板、墙壁和地形挡住光线。'],
  entityShadows: ['角色与物品阴影', '角色和可移动物体投下的阴影。'],
  placedLights: ['摆放光源', '灯具照亮周围，高画质为最近的灯具计算阴影。'],
};

type Choice = 'auto' | 'on' | 'off';

export function LightingSettings({ graphics, updateGraphics }: {
  graphics: GraphicsSettings;
  updateGraphics: (patch: Partial<GraphicsSettings>) => void;
}) {
  const defaults = resolveLighting(graphics.quality);
  const active = resolveLighting(graphics.quality, graphics.lighting);
  return (
    <details className="setting-lighting">
      <summary>{t('光照与阴影')}</summary>
      {LIGHTING_FEATURES.map((key) => {
        const id = `graphics-lighting-${key}`;
        const [label, description] = LABELS[key];
        const override = graphics.lighting[key];
        const locked = graphics.quality === 'low' && (key === 'indirect' || key === 'raftShadows' || key === 'entityShadows');
        return (
          <div className="setting-row" key={key}>
            <div className="setting-label">
              <label htmlFor={locked ? undefined : id}>{t(label)}</label>
              <small>{t(description)}</small>
            </div>
            <div className="setting-control">
              {locked ? <span className="setting-val">{t('当前不可用')}</span> : (
                <DxSelect<Choice> id={id} label={t(label)}
                  value={override === undefined ? 'auto' : active[key] ? 'on' : 'off'}
                  options={[
                    { value: 'auto', label: t('随画质（{0}）', t(defaults[key] ? '开启' : '关闭')) },
                    { value: 'on', label: t('开启') },
                    { value: 'off', label: t('关闭') },
                  ]}
                  onChange={(choice) => {
                    const lighting = { ...graphics.lighting };
                    if (choice === 'auto') delete lighting[key];
                    else lighting[key] = choice === 'on';
                    updateGraphics({ lighting });
                  }} />
              )}
            </div>
          </div>
        );
      })}
    </details>
  );
}
