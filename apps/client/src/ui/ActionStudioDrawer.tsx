import { t } from '../i18n/language.js';
import {
  BODY_PRESETS,
  ITEM_REGISTRY,
  SHIP_COMPASS_ITEM,
  SKIN_TONE_SWATCHES,
  type AvatarDNA,
  type AvatarGender,
  type BodyPresetId,
} from '@drift/shared';
import type { PreviewActionId, TerrainTestMode } from '../engine/player-animation.js';
import { sendDebugGiveItem, sendUpdateAvatarDNA } from '../net/room-client.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore, type StudioCameraPreset, type StudioGripAngle } from '../stores/avatar-store.js';
import { DxMenuTabs } from './kit/MenuTabs.js';
import { MenuPage } from './MenuPage.js';
import { OceanDebugPanel, type OceanDebugState } from './OceanDebugPanel.js';

export type DeveloperTab = 'ocean' | 'actions' | 'body';

interface ActionStudioDrawerProps {
  onClose: () => void;
  tab: DeveloperTab;
  onTabChange: (tab: DeveloperTab) => void;
  ocean: OceanDebugState;
  onOceanChange: (state: OceanDebugState) => void;
}

const ACTION_LIST: readonly { id: PreviewActionId; label: string }[] = [
  { id: 'idle', label: '站立待机 (Foot IK)' },
  { id: 'walk', label: '自然行走' },
  { id: 'jog', label: '轻快小跑' },
  { id: 'run', label: '全速冲刺' },
  { id: 'jump_cycle', label: '跳跃全循环' },
  { id: 'airborne', label: '滞空定格' },
  { id: 'crouch_idle', label: '下蹲待机' },
  { id: 'crouch_walk', label: '潜行蹲走' },
  { id: 'swim_idle', label: '水中踩水' },
  { id: 'swim_move', label: '自由泳划水' },
];

const TERRAIN_MODES: readonly { id: TerrainTestMode; label: string }[] = [
  { id: 'flat', label: '平地测试台' },
  { id: 'stairs', label: '上阶梯' },
  { id: 'stairs-down', label: '下阶梯' },
  { id: 'slope', label: '18° 上坡' },
  { id: 'slope-down', label: '18° 下坡' },
  { id: 'slope-diagonal-up', label: '斜向上坡' },
  { id: 'slope-diagonal-down', label: '斜向下坡' },
];

const CAMERA_PRESETS: readonly { id: StudioCameraPreset; label: string }[] = [
  { id: 'front', label: '正面' },
  { id: 'three_quarter', label: '3/4 侧' },
  { id: 'side', label: '纯侧面' },
  { id: 'back', label: '背面' },
];

const GRIP_ANGLES: readonly { id: StudioGripAngle; label: string }[] = [
  { id: 'palm', label: '手心' },
  { id: 'thumb', label: '拇指侧' },
  { id: 'back', label: '手背' },
  { id: 'fingers', label: '小指侧' },
];

const SPEEDS: readonly number[] = [0.25, 0.5, 1];

const HELD_ITEMS: readonly { id: string | null; label: string }[] = [
  { id: null, label: '空手' },
  ...Object.values(ITEM_REGISTRY).map(({ id, name }) => ({ id, label: name })),
];

const STATE_LABEL_MAP: Record<string, string> = {
  idle: 'IDLE · 站立',
  walk: 'WALK · 行走',
  jog: 'JOG · 小跑',
  run: 'RUN · 奔跑',
  jump_rise: 'JUMP_RISE · 起跳上升',
  jump_fall: 'JUMP_FALL · 滞空下落',
  land: 'LAND · 落地缓冲',
  crouch_idle: 'CROUCH_IDLE · 下蹲',
  crouch_walk: 'CROUCH_WALK · 潜行',
  swim_idle: 'SWIM_IDLE · 踩水',
  swim_move: 'SWIM_MOVE · 自由泳',
};

function formatSignedMeters(v: number): string {
  const clean = Math.abs(v) < 0.005 ? 0 : v;
  return `${clean >= 0 ? '+' : ''}${clean.toFixed(2)}m`;
}

export function ActionStudioDrawer({ onClose, tab, onTabChange, ocean, onOceanChange }: ActionStudioDrawerProps) {
  const inRoom = useAppStore((s) => s.inRoom);
  const canReceiveCompass = useAppStore((s) => import.meta.env.DEV && s.inRoom && s.user?.id === 'drift-local-developer'
    && !s.inventory.some(item => item?.itemId === SHIP_COMPASS_ITEM) && s.inventory.some(item => !item));

  const dna = useAvatarStore((s) => s.dna);
  const previewAction = useAvatarStore((s) => s.previewAction);
  const terrainMode = useAvatarStore((s) => s.terrainMode);
  const previewSpeed = useAvatarStore((s) => s.previewSpeed);
  const previewPaused = useAvatarStore((s) => s.previewPaused);
  const previewHeldItemId = useAvatarStore((s) => s.previewHeldItemId);
  const cameraPreset = useAvatarStore((s) => s.cameraPreset);
  const gripAngle = useAvatarStore((s) => s.gripAngle);
  const animDebug = useAvatarStore((s) => s.animDebug);

  const patchDNA = useAvatarStore((s) => s.patchDNA);
  const resetDNA = useAvatarStore((s) => s.resetDNA);
  const setPreviewAction = useAvatarStore((s) => s.setPreviewAction);
  const setTerrainMode = useAvatarStore((s) => s.setTerrainMode);
  const setPreviewSpeed = useAvatarStore((s) => s.setPreviewSpeed);
  const setPreviewPaused = useAvatarStore((s) => s.setPreviewPaused);
  const setPreviewHeldItemId = useAvatarStore((s) => s.setPreviewHeldItemId);
  const setCameraPreset = useAvatarStore((s) => s.setCameraPreset);
  const setGripAngle = useAvatarStore((s) => s.setGripAngle);
  const triggerSingleStep = useAvatarStore((s) => s.triggerSingleStep);

  function updateDNA(updater: (prev: AvatarDNA) => AvatarDNA): void {
    patchDNA(updater);
    if (inRoom) {
      sendUpdateAvatarDNA(useAvatarStore.getState().dna);
    }
  }

  function switchGender(gender: AvatarGender): void {
    updateDNA((prev) => ({ ...prev, gender }));
  }

  return (
    <MenuPage title={t("开发者调试")} onBack={onClose} navigation={
      <DxMenuTabs<DeveloperTab> id="developer" label={t("调试分类")} value={tab} onChange={onTabChange}
        tabs={[
          { value: 'ocean', label: t("海况") },
          { value: 'actions', label: t("动作") },
          { value: 'body', label: t("体型") },
        ]} />
    }>
      <div className="dx-page-studio">
        <p className="studio-camera-hint">
          <span>{t('Alt / Option + 左键拖动：绕拍')}</span>
          <span>{t('中键拖动：平移')}</span>
          <span>{t('滚轮或 Alt / Option + 右键拖动：拉近 / 拉远')}</span>
          <span>{t('按住右键：拖动观察，WASD / QE 飞行，滚轮调速')}</span>
          <span>{t('方向键移动，Shift 加速，F 对焦')}</span>
        </p>
        {/* 顶栏常驻：男女素体一键切换，随时比对肩宽、手臂与体态 */}
        {tab !== 'ocean' && <div className="studio-gender-bar">
          <button
            type="button"
            className={`studio-chip ${dna.gender === 'male' ? 'is-active' : ''}`}
            onClick={() => switchGender('male')}
          >{t("男性")}</button>
          <button
            type="button"
            className={`studio-chip ${dna.gender === 'female' ? 'is-active' : ''}`}
            onClick={() => switchGender('female')}
          >{t("女性")}</button>
        </div>}

        <div id="developer-panel" role="tabpanel" aria-labelledby={`developer-${tab}`} className="studio-body">
          {tab === 'ocean' ? <OceanDebugPanel state={ocean} onChange={onOceanChange} /> : tab === 'actions' ? (
            <>
              <div className="studio-telemetry">
                <div className="studio-telemetry-row">
                  <span>{t("当前状态")}</span>
                  <strong>{t(STATE_LABEL_MAP[animDebug.state] ?? animDebug.state)}</strong>
                </div>
                <div className="studio-telemetry-metrics">
                  <span>{t('左脚 {0}', animDebug.leftPlanted ? t('锁地') : t('悬空'))}{' '}
                    {formatSignedMeters(animDebug.leftFootHeight)}
                  </span>
                  <span>{t('右脚 {0}', animDebug.rightPlanted ? t('锁地') : t('悬空'))}{' '}
                    {formatSignedMeters(animDebug.rightFootHeight)}
                  </span>
                  <span>{t("位移")} {animDebug.travelZ.toFixed(1)}m</span>
                </div>
              </div>

              {/* 绝区零式阶梯/斜坡 Foot IK 地面测试台 */}
              <div className="studio-section">
                <span className="studio-section-title">{t("地形")}</span>
                <div className="studio-chip-grid studio-chip-grid--3">
                  {TERRAIN_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`studio-chip ${terrainMode === m.id ? 'is-active' : ''}`}
                      onClick={() => setTerrainMode(m.id)}
                    >
                      {t(m.label)}
                    </button>
                  ))}
                </div>
              </div>

              {/* 视角预设 */}
              <div className="studio-section">
                <span className="studio-section-title">{t("观察视角")}</span>
                <div className="studio-chip-grid studio-chip-grid--4">
                  {CAMERA_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`studio-chip ${!gripAngle && cameraPreset === preset.id ? 'is-active' : ''}`}
                      onClick={() => setCameraPreset(preset.id)}
                    >
                      {t(preset.label)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="studio-section">
                <span className="studio-section-title">{t("握持近看")}</span>
                <div className="studio-chip-grid studio-chip-grid--4">
                  {GRIP_ANGLES.map((angle) => (
                    <button key={angle.id} type="button"
                      className={`studio-chip ${gripAngle === angle.id ? 'is-active' : ''}`}
                      aria-pressed={gripAngle === angle.id}
                      onClick={() => setGripAngle(gripAngle === angle.id ? null : angle.id)}
                    >{t(angle.label)}</button>
                  ))}
                </div>
              </div>

              {/* 播放速度与逐帧步进 */}
              <div className="studio-section">
                <span className="studio-section-title">{t("播放")}</span>
                <div className="studio-playback-row">
                  <div className="segment-group">
                    {SPEEDS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        className={`segment-btn ${previewSpeed === spd ? 'is-active' : ''}`}
                        onClick={() => {
                          setPreviewSpeed(spd);
                          setPreviewPaused(false);
                        }}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={`studio-chip ${previewPaused ? 'is-active' : ''}`}
                    onClick={() => setPreviewPaused(!previewPaused)}
                  >
                    {previewPaused ? t("继续") : t("暂停")}
                  </button>
                  <button
                    type="button"
                    className="studio-chip"
                    onClick={triggerSingleStep}
                    title={t("暂停并向前步进 0.05 秒")}
                  >{t("+帧")}</button>
                </div>
              </div>

              {/* 全套动作状态切换 */}
              <div className="studio-section">
                <span className="studio-section-title">{t("动作")}</span>
                <div className="studio-action-list">
                  {ACTION_LIST.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`studio-action-btn ${previewAction === item.id ? 'is-active' : ''}`}
                      onClick={() => {
                        setPreviewAction(item.id);
                        setPreviewPaused(false);
                      }}
                    >
                      <strong>{t(item.label)}</strong>
                    </button>
                  ))}
                </div>
              </div>

              {/* 右手挂点道具 */}
              <div className="studio-section">
                <span className="studio-section-title">{t("手持物品")}</span>
                {canReceiveCompass && <button type="button" className="studio-chip"
                  onClick={() => sendDebugGiveItem(SHIP_COMPASS_ITEM, 1)}>{t('领取测试指南针')}</button>}
                <div className="studio-chip-grid studio-chip-grid--4">
                  {HELD_ITEMS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className={`studio-chip ${previewHeldItemId === item.id ? 'is-active' : ''}`}
                      onClick={() => setPreviewHeldItemId(item.id)}
                    >
                      {t(item.label)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="studio-section">
                <span className="studio-section-title">{t("体态比例预设")}</span>
                <div className="studio-chip-grid studio-chip-grid--2">
                  {(Object.keys(BODY_PRESETS) as BodyPresetId[]).map((presetId) => {
                    const preset = BODY_PRESETS[presetId];
                    return (
                      <button
                        key={presetId}
                        type="button"
                        className={`studio-chip ${dna.proportions.preset === presetId ? 'is-active' : ''}`}
                        onClick={() =>
                          updateDNA((prev) => ({
                            ...prev,
                            proportions: {
                              preset: presetId,
                              heightScale: preset.heightScale,
                              headScale: preset.headScale,
                              shoulderWidth: preset.shoulderWidth,
                              legRatio: preset.legRatio,
                            },
                          }))
                        }
                      >
                        {t(preset.label)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="studio-section">
                <span className="studio-section-title">{t("肩宽与身高微调")}</span>
                <label className="studio-slider-row">
                  <span>{t("肩宽比例 (")}{dna.proportions.shoulderWidth.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.86}
                    max={1.16}
                    step={0.01}
                    value={dna.proportions.shoulderWidth}
                    onChange={(e) =>
                      updateDNA((prev) => ({
                        ...prev,
                        proportions: { ...prev.proportions, shoulderWidth: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="studio-slider-row">
                  <span>{t("整体身高 (")}{dna.proportions.heightScale.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.9}
                    max={1.12}
                    step={0.01}
                    value={dna.proportions.heightScale}
                    onChange={(e) =>
                      updateDNA((prev) => ({
                        ...prev,
                        proportions: { ...prev.proportions, heightScale: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
                <label className="studio-slider-row">
                  <span>{t("头身比参考 (")}{dna.proportions.headScale.toFixed(2)}x)</span>
                  <input
                    type="range"
                    min={0.88}
                    max={1.12}
                    step={0.01}
                    value={dna.proportions.headScale}
                    onChange={(e) =>
                      updateDNA((prev) => ({
                        ...prev,
                        proportions: { ...prev.proportions, headScale: Number(e.target.value) },
                      }))
                    }
                  />
                </label>
              </div>

              <div className="studio-section">
                <span className="studio-section-title">{t("基础肤色")}</span>
                <div className="studio-swatch-row">
                  <span>{t("肤色")}</span>
                  <div className="studio-swatches">
                    {SKIN_TONE_SWATCHES.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        title={t(swatch.label)}
                        className={`studio-swatch ${dna.face.skinTone === swatch.hex ? 'is-active' : ''}`}
                        style={{ backgroundColor: swatch.hex }}
                        onClick={() =>
                          updateDNA((prev) => ({
                            ...prev,
                            face: { ...prev.face, skinTone: swatch.hex },
                          }))
                        }
                      />
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="game-btn game-btn--ghost game-btn--sm"
                onClick={() => {
                  resetDNA();
                  if (inRoom) sendUpdateAvatarDNA(useAvatarStore.getState().dna);
                }}
              >{t("恢复默认素体")}</button>
            </>
          )}
        </div>
      </div>
    </MenuPage>
  );
}
