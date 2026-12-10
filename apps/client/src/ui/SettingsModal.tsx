import { prepareRoomForReload } from '../net/room-client.js';
import { showLoadingScreen } from './loading-screen.js';
import { formatTimestamp } from './format.js';
import { LightingSettings } from './LightingSettings.js';
import { MenuPage } from './MenuPage.js';
import { DxMenuTabs } from './kit/MenuTabs.js';
import { DxSelect } from './kit/Select.js';
import { getLanguage, setLanguage, t } from '../i18n/language.js';
import { useEffect, useMemo, useState } from 'react';
import {
  APP_VERSION,
  GRAPHICS_BRIGHTNESS,
  GRAPHICS_RENDER_SCALE,
  KEY_ACTION_META,
  PROTOCOL_VERSION,
  WORLD_SCHEMA_VERSION,
  formatKeyCode,
  type GraphicsQuality,
  type KeyAction,
  type KeyBindingGroup,
} from '@drift/shared';
import { reloadClientForUpdate, verifyClientVersion } from '../net/version.js';
import { useAppStore } from '../stores/app-store.js';
import { useSettingsStore } from '../stores/settings-store.js';
import { RefreshIcon } from './icons.js';

type SettingsTab = 'controls' | 'keybindings' | 'graphics' | 'interface' | 'version';

const GROUP_LABELS: Record<KeyBindingGroup, string> = {
  movement: '移动与游泳',
  actions: '互动与物品操作',
  building: '建造与调整',
  hotbar: '物品栏快捷槽',
};

const GROUP_ORDER: KeyBindingGroup[] = ['movement', 'actions', 'building', 'hotbar'];

interface SettingsModalProps {
  onClose: () => void;
  onOpenDeveloper: () => void;
}

export function SettingsModal({ onClose, onOpenDeveloper }: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>('controls');
  const [listeningAction, setListeningAction] = useState<KeyAction | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [checkingVersion, setCheckingVersion] = useState(false);

  const settings = useSettingsStore((s) => s.settings);
  const updateControls = useSettingsStore((s) => s.updateControls);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const updateAudio = useSettingsStore((s) => s.updateAudio);
  const setKeyBinding = useSettingsStore((s) => s.setKeyBinding);
  const resetKeyBindings = useSettingsStore((s) => s.resetKeyBindings);
  const resetAllSettings = useSettingsStore((s) => s.resetAllSettings);

  const inRoom = useAppStore((s) => s.inRoom);
  const connecting = useAppStore((s) => s.connecting);
  const versionReport = useAppStore((s) => s.versionReport);
  const setVersionReport = useAppStore((s) => s.setVersionReport);
  const setNotice = useAppStore((s) => s.setNotice);

  // 计算键位冲突集合
  const duplicatedCodes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const code of Object.values(settings.keyBindings)) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [code, count] of counts.entries()) {
      if (count > 1) dups.add(code);
    }
    return dups;
  }, [settings.keyBindings]);

  // 监听按键 / 鼠标键录入
  useEffect(() => {
    if (!listeningAction) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code === 'Escape') {
        setListeningAction(null);
        return;
      }
      setKeyBinding(listeningAction, event.code);
      setListeningAction(null);
    };

    const handleMouseDown = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.button === 0 || event.button === 1 || event.button === 2) {
        setKeyBinding(listeningAction, `Mouse${event.button}`);
        setListeningAction(null);
      }
    };

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('contextmenu', handleContextMenu, true);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('contextmenu', handleContextMenu, true);
    };
  }, [listeningAction, setKeyBinding]);

  async function handleManualVersionCheck(): Promise<void> {
    setCheckingVersion(true);
    try {
      const report = await verifyClientVersion();
      setVersionReport(report);
      if (report.check.needsUpdate) {
        setNotice(t("有可用更新"));
      } else if (report.offline) {
        setNotice(t("暂时无法连接版本服务器，稍后可重试"));
      } else {
        setNotice(t("当前已是最新版本 v{0}", APP_VERSION));
      }
    } finally {
      setCheckingVersion(false);
    }
  }

  function handleInstallUpdate(): void {
    if (installingUpdate || useAppStore.getState().connecting) return;
    setInstallingUpdate(true);
    const screen = showLoadingScreen(t('正在准备更新…'));
    const update = () => reloadClientForUpdate(screen);
    const stop = () => {
      screen.dismiss();
      setInstallingUpdate(false);
    };
    const prepare = async () => {
      screen.phase(t('正在准备更新…'));
      const result = await prepareRoomForReload();
      if (result.status !== 'failed') {
        update();
        return;
      }
      const retry = { label: t('重试'), run: () => void prepare() };
      const cancel = { label: t('取消'), run: stop };
      const fallback = result.recent && result.lastSavedAt !== null
        ? [{ label: t('使用最近存档并更新'), run: update }] : [];
      screen.prompt(t('最新进度未确认保存'), result.lastSavedAt === null
        ? t('没有可确认的本地存档。') : t('最近成功保存：{0}', formatTimestamp(result.lastSavedAt)),
        retry, ...fallback, cancel);
    };
    void prepare();
  }

  return (
    <MenuPage title={t("游戏设置")} onBack={onClose} wide navigation={
      <DxMenuTabs<SettingsTab> id="settings" label={t("设置分类")} value={tab} onChange={setTab}
        tabs={[
          { value: 'controls', label: t("操作") },
          { value: 'keybindings', label: <>{t("键位")}{duplicatedCodes.size > 0 &&
            <span className="tab-warn-dot" title={t("存在重复键位")} />}</> },
          { value: 'graphics', label: t("画面") },
          { value: 'interface', label: t("界面") },
          { value: 'version', label: t("版本") },
        ]} />
    }>
      <div className="dx-page-settings">
        <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-${tab}`} className="dialog-body settings-body">
          {tab === 'interface' && (
            <div className="settings-section">
              <div className="setting-row">
                <div className="setting-label"><label htmlFor="drift-language">{t("语言")}</label></div>
                <div className="setting-control">
                  <DxSelect id="drift-language" label={t("语言")} value={getLanguage()} onChange={setLanguage}
                    options={[
                      { value: 'zh-CN', label: '简体中文', lang: 'zh-CN' },
                      { value: 'en', label: 'English', lang: 'en' },
                    ]} />
                </div>
              </div>
            </div>
          )}
          {tab === 'controls' && (
            <div className="settings-section">
              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("鼠标灵敏度")}</span>
                  <small>{t("整体鼠标输入倍率")}</small>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("鼠标灵敏度")}
                    min={0.1}
                    max={3.0}
                    step={0.05}
                    value={settings.controls.mouseSensitivity}
                    onChange={(e) =>
                      updateControls({ mouseSensitivity: Number(e.target.value) })
                    }
                  />
                  <span className="setting-val">
                    {settings.controls.mouseSensitivity.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("光标灵敏度")}</span>
                  <small>{t("菜单与物品栏拖拽时的指针灵敏度")}</small>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("光标灵敏度")}
                    min={0.1}
                    max={3.0}
                    step={0.05}
                    value={settings.controls.cursorSensitivity}
                    onChange={(e) =>
                      updateControls({ cursorSensitivity: Number(e.target.value) })
                    }
                  />
                  <span className="setting-val">
                    {settings.controls.cursorSensitivity.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("视角灵敏度")}</span>
                  <small>{t("第一人称镜头转向速度")}</small>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("视角灵敏度")}
                    min={0.1}
                    max={3.0}
                    step={0.05}
                    value={settings.controls.lookSensitivity}
                    onChange={(e) =>
                      updateControls({ lookSensitivity: Number(e.target.value) })
                    }
                  />
                  <span className="setting-val">
                    {settings.controls.lookSensitivity.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="setting-divider" />

              <div className="setting-row">
                <div className="setting-label">
                  <span id="invert-hotbar-scroll-label">{t('反转快捷栏滚轮方向')}</span>
                  <small>{t('只反转游戏内快捷槽轮换，不改变 macOS 或网页滚动。')}</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="invert-hotbar-scroll-label"
                  aria-checked={settings.controls.invertHotbarScroll}
                  className={`toggle-btn ${settings.controls.invertHotbarScroll ? 'is-on' : ''}`}
                  onClick={() =>
                    updateControls({ invertHotbarScroll: !settings.controls.invertHotbarScroll })
                  }
                >
                  {settings.controls.invertHotbarScroll ? t("开启") : t("关闭")}
                </button>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span id="lock-horizon-label">{t("锁定视野水平")}</span>
                  <small>{t("默认开启。关闭后，镜头会随脚下甲板倾斜。")}</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-labelledby="lock-horizon-label"
                  aria-checked={settings.controls.lockHorizon}
                  className={`toggle-btn ${settings.controls.lockHorizon ? 'is-on' : ''}`}
                  onClick={() => updateControls({ lockHorizon: !settings.controls.lockHorizon })}
                >
                  {settings.controls.lockHorizon ? t("开启") : t("关闭")}
                </button>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("切换跑步")}</span>
                  <small>
                    {settings.controls.toggleSprint
                      ? t("单击一次切换加速奔跑状态")
                      : t("按住加速键保持奔跑（默认）")}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.controls.toggleSprint}
                  className={`toggle-btn ${settings.controls.toggleSprint ? 'is-on' : ''}`}
                  onClick={() =>
                    updateControls({ toggleSprint: !settings.controls.toggleSprint })
                  }
                >
                  {settings.controls.toggleSprint ? t("切换模式") : t("按住模式")}
                </button>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("切换下蹲 / 下潜")}</span>
                  <small>
                    {settings.controls.toggleCrouch
                      ? t("单击切换陆地下蹲或水中下潜")
                      : t("按住下蹲键下蹲或水中下潜（默认）")}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.controls.toggleCrouch}
                  className={`toggle-btn ${settings.controls.toggleCrouch ? 'is-on' : ''}`}
                  onClick={() =>
                    updateControls({ toggleCrouch: !settings.controls.toggleCrouch })
                  }
                >
                  {settings.controls.toggleCrouch ? t("切换模式") : t("按住模式")}
                </button>
              </div>
            </div>
          )}

          {tab === 'keybindings' && (
            <div className="keybind-list">
              <div className="keybind-toolbar">
                <span className="keybind-tip">{t("点击任意按键即可重新绑定（支持键盘与鼠标左/中/右键，按 ESC 取消）")}</span>
                <button
                  type="button"
                  className="game-btn game-btn--ghost game-btn--sm"
                  onClick={resetKeyBindings}
                >{t("恢复默认键位")}</button>
              </div>

              {GROUP_ORDER.map((group) => {
                const items = KEY_ACTION_META.filter((m) => m.group === group);
                return (
                  <div key={group} className="keybind-group">
                    <h3 className="keybind-group-title">{t(GROUP_LABELS[group])}</h3>
                    <div className="keybind-grid">
                      {items.map((item) => {
                        const code = settings.keyBindings[item.action];
                        const isListening = listeningAction === item.action;
                        const isConflict = duplicatedCodes.has(code);
                        return (
                          <div key={item.action} className="keybind-row">
                            <div className="keybind-label">
                              <span>{t(item.label)}</span>
                              {item.hint && <small>{t(item.hint)}</small>}
                            </div>
                            <button
                              type="button"
                              className={`key-cap ${isListening ? 'is-listening' : ''} ${
                                isConflict ? 'is-conflict' : ''
                              }`}
                              onClick={() =>
                                setListeningAction(isListening ? null : item.action)
                              }
                            >
                              {isListening ? t("请按键...") : t(formatKeyCode(code))}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'graphics' && (
            <div className="settings-section">
              <div className="setting-row">
                <div className="setting-label">
                  <label htmlFor="graphics-brightness">{t('画面亮度')}</label>
                  <small id="graphics-brightness-hint">{t('只调整游戏画面；高亮度可让夜间更清楚。')}</small>
                </div>
                <div className="setting-control">
                  <input
                    id="graphics-brightness"
                    type="range"
                    min={GRAPHICS_BRIGHTNESS.min}
                    max={GRAPHICS_BRIGHTNESS.max}
                    step={GRAPHICS_BRIGHTNESS.step}
                    value={settings.graphics.brightness}
                    aria-describedby="graphics-brightness-hint"
                    aria-valuetext={`${Math.round(settings.graphics.brightness * 100)}%`}
                    onChange={(event) => updateGraphics({ brightness: event.currentTarget.valueAsNumber })}
                  />
                  <span className="setting-val" aria-hidden="true">{Math.round(settings.graphics.brightness * 100)}%</span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("视野角度 (FOV)")}</span>
                  <small>{t("调整第一人称广角，减少海上晕动感")}</small>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("视野角度 (FOV)")}
                    min={55}
                    max={110}
                    step={1}
                    value={settings.graphics.fov}
                    onChange={(e) => updateGraphics({ fov: Number(e.target.value) })}
                  />
                  <span className="setting-val">{settings.graphics.fov}°</span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("整体画质")}</span>
                  <small>{t("影响海面细节、阴影和画面精度。")}</small>
                </div>
                <div className="setting-control">
                  <DxSelect<GraphicsQuality> label={t("整体画质")} value={settings.graphics.quality}
                    onChange={(quality) => updateGraphics({ quality })} options={[
                      { value: 'low', label: t("流畅") },
                      { value: 'medium', label: t("标准") },
                      { value: 'high', label: t("高画质") },
                    ]} />
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <label htmlFor="render-scale">{t('渲染比例')}</label>
                  <small>{t('调低比例可减轻显卡负担，界面文字不受影响。')}</small>
                </div>
                <div className="setting-control">
                  <input id="render-scale" type="range" min={GRAPHICS_RENDER_SCALE.min} max={GRAPHICS_RENDER_SCALE.max}
                    step={GRAPHICS_RENDER_SCALE.step} value={settings.graphics.renderScale}
                    aria-valuetext={`${Math.round(settings.graphics.renderScale * 100)}%`}
                    onChange={(event) => updateGraphics({ renderScale: event.currentTarget.valueAsNumber })} />
                  <span className="setting-val" aria-hidden="true">{Math.round(settings.graphics.renderScale * 100)}%</span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("显示帧率 (FPS)")}</span>
                  <small>{t("在屏幕右上角显示实时渲染帧率")}</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.graphics.showFps}
                  className={`toggle-btn ${settings.graphics.showFps ? 'is-on' : ''}`}
                  onClick={() =>
                    updateGraphics({ showFps: !settings.graphics.showFps })
                  }
                >
                  {settings.graphics.showFps ? t("开启") : t("关闭")}
                </button>
              </div>

              <LightingSettings graphics={settings.graphics} updateGraphics={updateGraphics} />

              <div className="setting-divider" />

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("主音量")}</span>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("主音量")}
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.audio.masterVolume}
                    onChange={(e) =>
                      updateAudio({ masterVolume: Number(e.target.value) })
                    }
                  />
                  <span className="setting-val">
                    {Math.round(settings.audio.masterVolume * 100)}%
                  </span>
                </div>
              </div>

              <div className="setting-row">
                <div className="setting-label">
                  <span>{t("海浪环境音")}</span>
                </div>
                <div className="setting-control">
                  <input
                    type="range"
                    aria-label={t("海浪环境音")}
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.audio.oceanVolume}
                    onChange={(e) =>
                      updateAudio({ oceanVolume: Number(e.target.value) })
                    }
                  />
                  <span className="setting-val">
                    {Math.round(settings.audio.oceanVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {tab === 'version' && (
            <div className="settings-section">
              <dl className="dx-version-list">
                <div><dt>{t("客户端版本")}</dt><dd>v{APP_VERSION}</dd></div>
                <div><dt>{t("联机协议版本")}</dt><dd>v{PROTOCOL_VERSION}</dd></div>
                <div><dt>{t("世界存档架构")}</dt><dd>v{WORLD_SCHEMA_VERSION}</dd></div>
                <div>
                  <dt>{t("服务端在线版本")}</dt>
                  <dd>{versionReport?.server
                    ? t("v{0} (协议 v{1})", versionReport.server.appVersion, versionReport.server.protocolVersion)
                    : t("未检测到")}</dd>
                </div>
              </dl>

              <p className="version-hint">{t(inRoom && versionReport?.check.needsUpdate ? "更新不会打断这局。手动安装前会先保护进度。" : "更新不会删除本地存档。")}</p>

              <div className="version-actions">
                <button
                  type="button"
                  className="game-btn game-btn--primary"
                  disabled={checkingVersion}
                  onClick={() => void handleManualVersionCheck()}
                >
                  <RefreshIcon size={15} />
                  {checkingVersion ? t("检查中...") : t("检查服务器新版本")}
                </button>
                {versionReport?.check.needsUpdate && (
                  <button type="button" className="game-btn game-btn--ghost" disabled={connecting || installingUpdate} onClick={handleInstallUpdate}>
                    {t("立即更新")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="dialog-footer">
          <button type="button" className="game-btn game-btn--ghost game-btn--sm" onClick={onOpenDeveloper}>{t("开发者调试")}</button>
          <button
            type="button"
            className="game-btn game-btn--ghost game-btn--sm"
            onClick={resetAllSettings}
          >{t("全部恢复默认")}</button>
        </div>
      </div>
    </MenuPage>
  );
}
