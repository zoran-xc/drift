import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import type { BootVersionReport } from './net/version.js';
import { useAppStore } from './stores/app-store.js';
import './styles/game-ui.css';
import './styles/ui-v2.css';
import './styles/hud.css';
import './styles/menus.css';

export function mountGameApp(versionReport: BootVersionReport): void {
  useAppStore.getState().setVersionReport(versionReport);

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('找不到 #root 挂载节点');
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
