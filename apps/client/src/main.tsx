import { localizeServerText } from './i18n/server-text.js';
/**
 * 浮木 (Drift) 极小首包 Boot Shell
 * 只包含版本校验与加载器，严禁静态引入 React / Three.js / Colyseus。
 * 校验版本一致后才按需动态加载游戏主包与 3D 引擎分包。
 */
import { APP_VERSION, PROTOCOL_VERSION } from '@drift/shared';
import { clearClientCachesAndReload, verifyClientVersion } from './net/version.js';
import './boot.css';
import { getLanguage, syncDocumentLanguage, t } from './i18n/language.js';

function createBootShell(): {
  root: HTMLElement;
  setProgress: (percent: number, text: string) => void;
  showUpdateRequired: (reason: string, serverVersion: string) => void;
  dismiss: () => void;
} {
  const shell = document.createElement('div');
  shell.className = 'boot-shell';
  shell.setAttribute('role', 'status');

  const brand = document.createElement('div');
  brand.className = 'boot-brand';

  const title = document.createElement('h1');
  title.className = 'boot-title';
  title.textContent = t("浮木");

  const sub = document.createElement('p');
  sub.className = 'boot-sub';
  sub.textContent = 'DRIFT';

  brand.append(title);
  if (getLanguage() === 'zh-CN') brand.append(sub);

  const footer = document.createElement('div');
  footer.className = 'boot-footer';

  const status = document.createElement('div');
  status.className = 'boot-status';
  status.textContent = t("正在校验游戏版本...");

  const track = document.createElement('div');
  track.className = 'boot-track';
  const bar = document.createElement('div');
  bar.className = 'boot-bar';
  track.append(bar);

  const version = document.createElement('div');
  version.className = 'boot-version';
  version.textContent = t("客户端 v{0} · 联机协议 v{1}", APP_VERSION, PROTOCOL_VERSION);

  footer.append(status, track, version);
  shell.append(brand, footer);
  document.body.append(shell);

  return {
    root: shell,
    setProgress(percent, text) {
      bar.style.width = `${Math.max(5, Math.min(100, percent))}%`;
      status.textContent = text;
    },
    showUpdateRequired(reason, serverVersion) {
      footer.replaceChildren();
      const box = document.createElement('div');
      box.className = 'boot-update-box';

      const heading = document.createElement('h2');
      heading.className = 'boot-update-title';
      heading.textContent = t("发现新版本 v{0}", serverVersion);

      const desc = document.createElement('p');
      desc.className = 'boot-update-desc';
      desc.textContent = t("{0}。为保证联机同步与本地存档版本一致，请立即拉取最新游戏包体。", reason);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'boot-update-btn';
      btn.textContent = t("立即更新并重载");
      btn.addEventListener('click', () => {
        btn.disabled = true;
        btn.textContent = t("正在清理旧缓存并拉取最新版...");
        void clearClientCachesAndReload();
      });

      box.append(heading, desc, btn);
      footer.append(box);
    },
    dismiss() {
      shell.classList.add('boot-shell--fade');
      window.setTimeout(() => shell.remove(), 240);
    },
  };
}

async function boot(): Promise<void> {
  syncDocumentLanguage();
  const bootUi = createBootShell();
  bootUi.setProgress(22, t("正在向服务器校验最新包体版本..."));

  const report = await verifyClientVersion();
  if (report.check.needsUpdate && report.server) {
    bootUi.showUpdateRequired(
      report.check.reason ? localizeServerText(report.check.reason) : t("服务端已发布新版本"),
      report.server.appVersion,
    );
    return;
  }

  bootUi.setProgress(58, t("版本一致，正在加载游戏界面与存档模块..."));
  const { mountGameApp } = await import('./bootstrap-app.js');

  bootUi.setProgress(92, t("正在初始化海洋世界..."));
  mountGameApp(report);
  bootUi.setProgress(100, t("就绪"));
  bootUi.dismiss();
}

void boot();
