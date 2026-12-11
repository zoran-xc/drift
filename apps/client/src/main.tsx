// Keep React, Three and networking out of the entry chunk.
import { localizeServerText } from './i18n/server-text.js';
import { syncDocumentLanguage, t } from './i18n/language.js';
import { reloadClientForUpdate, verifyClientVersion } from './net/version.js';
import { showLoadingScreen } from './ui/loading-screen.js';
import './styles/typography.css';
import './boot.css';

function waitForScene(): Promise<void> {
  return new Promise((resolve) => {
    const complete = () => {
      window.clearTimeout(timeout);
      window.removeEventListener('drift:scene-ready', complete);
      resolve();
    };
    const timeout = window.setTimeout(complete, 5000);
    window.addEventListener('drift:scene-ready', complete, { once: true });
  });
}

async function boot(): Promise<void> {
  syncDocumentLanguage();
  const url = new URL(window.location.href);
  const updating = url.searchParams.has('_v');
  const ui = showLoadingScreen(t(updating ? '正在加载更新…' : '正在启动…'));
  const report = await verifyClientVersion();

  async function launch() {
    try {
      ui.phase(t('正在加载游戏…'));
      const { mountGameApp } = await import('./bootstrap-app.js');
      const sceneReady = waitForScene();
      mountGameApp(report);
      await sceneReady;
      if (updating) {
        url.searchParams.delete('_v');
        window.history.replaceState(null, '', url);
      }
      ui.dismiss();
    } catch {
      ui.prompt(t('游戏未加载'), t('检查网络后重试。'), {
        label: t('重试'),
        run: () => reloadClientForUpdate(ui),
      });
    }
  }

  if (!report.check.compatible && report.server) {
    // One automatic attempt before any room is opened. A stale deploy never loops.
    if (!updating) {
      reloadClientForUpdate(ui);
      return;
    }
    ui.prompt(t('版本尚未就绪'), localizeServerText(report.check.reason ?? t('请稍后重试。')),
      { label: t('重试'), run: () => reloadClientForUpdate(ui) },
      { label: t('返回主菜单'), run: () => void launch() },
    );
    return;
  }

  await launch();
}

void boot();
