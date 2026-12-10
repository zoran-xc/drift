import { t } from '../i18n/language.js';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  createInitialWorldSnapshot,
  type WorldSnapshot,
} from '@drift/shared';
import { login, register, setStoredToken } from '../net/api.js';
import { createHostedRoom, joinRoomByCode } from '../net/room-client.js';
import {
  deleteWorld,
  exportWorldJson,
  importWorldJson,
  listWorlds,
  saveWorld,
} from '../storage/world-db.js';
import { useAppStore } from '../stores/app-store.js';
import { useAvatarStore } from '../stores/avatar-store.js';
import { formatError, formatTimestamp } from './format.js';
import { DxSelect } from './kit/Select.js';
import { MenuPage } from './MenuPage.js';
import {
  CloseIcon,
  PlayIcon,
  DownloadIcon,
  PlusIcon,
  TrashIcon,
  UploadIcon,
} from './icons.js';

interface ModalProps {
  onClose: () => void;
}

export function AuthModal({ onClose }: ModalProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const setAuth = useAppStore((s) => s.setAuth);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setNotice = useAppStore((s) => s.setNotice);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = username.trim();
    if (trimmed.length < 2 || trimmed.length > 24) {
      setLocalError(t("海员昵称需为 2~24 个字符"));
      return;
    }
    if (password.length < 6) {
      setLocalError(t("密码至少 6 位"));
      return;
    }

    setSubmitting(true);
    setLocalError(null);
    try {
      const result =
        mode === 'register'
          ? await register(trimmed, password)
          : await login(trimmed, password);
      setStoredToken(result.token);
      setAuth(result.token, result.user);
      const worlds = await listWorlds();
      setWorlds(worlds);
      setNotice(
        mode === 'register'
          ? t("欢迎登船，{0}", result.user.username)
          : t("欢迎回来，{0}", result.user.username),
      );
      onClose();
    } catch (err: unknown) {
      setLocalError(formatError(err, mode === 'register' ? t("注册失败") : t("登录失败")));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <dialog
        open
        className="game-dialog game-dialog--narrow"
        aria-labelledby="auth-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">
          <div>
            <h2 id="auth-modal-title" className="dialog-title">
              {mode === 'login' ? t("海员登录") : t("登记新海员")}
            </h2>
            <p className="dialog-subtitle">{t("账号用于联机身份识别，世界存档安全保存在本机浏览器")}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="dialog-body">
          <div className="segment-group segment-group--full">
            <button
              type="button"
              className={`segment-btn ${mode === 'login' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('login');
                setLocalError(null);
              }}
            >{t("已有账号登录")}</button>
            <button
              type="button"
              className={`segment-btn ${mode === 'register' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('register');
                setLocalError(null);
              }}
            >{t("注册新账号")}</button>
          </div>

          {localError && <div className="inline-error">{localError}</div>}

          <form className="game-form" onSubmit={(e) => void handleSubmit(e)}>
            <label className="game-field">
              <span>{t("海员昵称")}</span>
              <input
                type="text"
                className="game-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={t("2~24 位字符")}
                autoComplete="username"
                autoFocus
                required
              />
            </label>

            <label className="game-field">
              <span>{t("登录密码")}</span>
              <input
                type="password"
                className="game-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t("至少 6 位")}
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
              />
            </label>

            <button
              type="submit"
              className="game-btn game-btn--primary game-btn--block"
              disabled={submitting}
            >
              {submitting ? t("连接海事局...") : mode === 'login' ? t("登船") : t("登记并登船")}
            </button>
          </form>
        </div>
      </dialog>
    </div>
  );
}

export function WorldsModal({ onClose, previewWorldId, onPreview }: ModalProps & {
  previewWorldId: string | null;
  onPreview: (worldId: string) => void;
}) {
  const token = useAppStore((s) => s.token);
  const worlds = useAppStore((s) => s.worlds);
  const connecting = useAppStore((s) => s.connecting);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setError = useAppStore((s) => s.setError);
  const setNotice = useAppStore((s) => s.setNotice);
  const setActiveModal = useAppStore((s) => s.setActiveModal);

  const [creatingMode, setCreatingMode] = useState(false);
  const [managedWorldId, setManagedWorldId] = useState<string | null>(null);
  const [worldName, setWorldName] = useState('');
  const [seedInput, setSeedInput] = useState('');
  const [mode, setMode] = useState<'standard' | 'chill'>('standard');
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function refreshWorlds(): Promise<void> {
    const list = await listWorlds();
    setWorlds(list);
  }

  async function handleCreateWorld(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmedSeed = seedInput.trim();
    let parsedSeed: number | undefined;
    if (trimmedSeed.length > 0) {
      const n = Number(trimmedSeed);
      if (!Number.isFinite(n) || !Number.isInteger(n)) {
        setError(t("世界种子必须是整数，留空将随机生成"));
        return;
      }
      parsedSeed = n;
    }

    setBusy(true);
    try {
      const snapshot = createInitialWorldSnapshot({
        name: worldName.trim() || t('世界 {0}', worlds.length + 1),
        worldSeed: parsedSeed,
        mode,
      });
      await saveWorld(snapshot);
      await refreshWorlds();
      setWorldName('');
      setSeedInput('');
      setCreatingMode(false);
      onPreview(snapshot.worldId);
      await handleHost(snapshot);
    } catch (err: unknown) {
      setError(formatError(err, t("创建世界失败")));
    } finally {
      setBusy(false);
    }
  }

  async function handleHost(snapshot: WorldSnapshot): Promise<void> {
    if (!token) {
      setActiveModal('auth');
      return;
    }
    await createHostedRoom(token, snapshot, useAvatarStore.getState().dna);
  }

  async function handleDelete(snapshot: WorldSnapshot): Promise<void> {
    if (!window.confirm(t("确定永久删除本地存档「{0}」吗？", snapshot.name))) {
      return;
    }
    await deleteWorld(snapshot.worldId);
    await refreshWorlds();
    setNotice(t("已删除「{0}」", snapshot.name));
  }

  function handleExport(snapshot: WorldSnapshot): void {
    const json = exportWorldJson(snapshot);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapshot.name.replace(/[\\/:*?"<>|]+/g, '_') || snapshot.worldId}.drift.json`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = await importWorldJson(text);
      await refreshWorlds();
      onPreview(imported.worldId);
      setNotice(t("已导入世界「{0}」", imported.name));
    } catch (err: unknown) {
      setError(formatError(err, t("导入存档失败")));
    }
  }

  return (
    <MenuPage title={creatingMode ? t('创建世界') : t('选择世界')} onBack={creatingMode ? () => setCreatingMode(false) : onClose}>
      {creatingMode ? (
        <form className="game-form" onSubmit={(event) => void handleCreateWorld(event)}>
          <label className="game-field">
            <span>{t('世界名称')}</span>
            <input className="game-input" value={worldName} maxLength={40} autoFocus
              onChange={(event) => setWorldName(event.target.value)} />
          </label>
          <details className="dx-world-advanced">
            <summary>{t('高级选项')}</summary>
            <label className="game-field">
              <span>{t('世界种子（可选）')}</span>
              <input className="game-input" value={seedInput} inputMode="numeric"
                onChange={(event) => setSeedInput(event.target.value)} />
            </label>
            <div className="game-field">
              <label htmlFor="world-difficulty">{t('难度')}</label>
              <DxSelect<'standard' | 'chill'> id="world-difficulty" label={t('难度')} value={mode} onChange={setMode}
                options={[
                  { value: 'standard', label: t('标准') },
                  { value: 'chill', label: t('轻松') },
                ]} />
            </div>
          </details>
          <button type="submit" className="game-btn game-btn--primary" disabled={busy || connecting}>
            {busy || connecting ? t('正在进入…') : t('创建并进入')}
          </button>
        </form>
      ) : (
        <>
          <div className="dx-world-toolbar">
            <button type="button" className="game-btn game-btn--primary game-btn--sm" disabled={connecting}
              onClick={() => setCreatingMode(true)}>
              <PlusIcon size={14} /> {t('创建世界')}
            </button>
            <input ref={fileInputRef} type="file" accept=".json,.drift.json,application/json"
              hidden onChange={(event) => void handleImport(event)} />
            <button type="button" className="game-btn dx-world-import" disabled={connecting}
              aria-label={t('导入存档')} title={t('导入存档')} onClick={() => fileInputRef.current?.click()}>
              <UploadIcon size={16} />
            </button>
          </div>
          {worlds.length === 0 ? <p className="dx-page-muted">{t('暂无存档')}</p> : (
            <ul className="dx-world-list">
              {worlds.map((world) => {
                const expanded = managedWorldId === world.worldId;
                const detailsId = `world-details-${world.worldId}`;
                return (
                <li key={world.worldId} className={`dx-world-card${expanded ? ' is-expanded' : ''}`}
                  onPointerEnter={() => onPreview(world.worldId)}
                  onFocus={() => onPreview(world.worldId)}>
                  <div className={`dx-world-row${previewWorldId === world.worldId ? ' is-previewed' : ''}`}>
                    <button type="button" className="dx-world-open" disabled={connecting} onClick={() => void handleHost(world)}>
                      <strong>{world.name}</strong>
                      <small>{formatTimestamp(world.updatedAt)}</small>
                    </button>
                    <button type="button" className="game-btn game-btn--ghost game-btn--sm"
                      aria-label={t('管理 {0}', world.name)} aria-controls={detailsId} aria-expanded={expanded}
                      disabled={connecting} onClick={() => {
                        onPreview(world.worldId);
                        setManagedWorldId(managedWorldId === world.worldId ? null : world.worldId);
                      }}>{t('管理')}</button>
                  </div>
                  <div className="dx-world-drawer" id={detailsId} inert={!expanded} aria-hidden={!expanded}>
                    <div className="dx-world-details">
                      <dl>
                        <div><dt>{t('创建于')}</dt><dd>{formatTimestamp(world.createdAt)}</dd></div>
                        <div><dt>{t('最近保存')}</dt><dd>{formatTimestamp(world.updatedAt)}</dd></div>
                        <div><dt>{t('难度')}</dt><dd>{world.mode === 'chill' ? t('轻松') : t('标准')}</dd></div>
                      </dl>
                      <div className="dx-world-actions">
                        <button type="button" className="game-btn game-btn--primary game-btn--sm" disabled={connecting}
                          onClick={() => void handleHost(world)}><PlayIcon size={14} /> {t('开始游戏')}</button>
                        <button type="button" className="game-btn game-btn--ghost game-btn--sm" disabled={connecting}
                          onClick={() => handleExport(world)}><DownloadIcon size={14} /> {t('导出')}</button>
                        <button type="button" className="game-btn game-btn--ghost game-btn--sm dx-world-delete"
                          disabled={connecting} onClick={() => void handleDelete(world)}><TrashIcon size={14} /> {t('删除')}</button>
                      </div>
                    </div>
                  </div>
                </li>
              );})}
            </ul>
          )}
        </>
      )}
    </MenuPage>
  );
}

export function JoinRoomModal({ onClose }: ModalProps) {
  const token = useAppStore((s) => s.token);
  const connecting = useAppStore((s) => s.connecting);
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const [code, setCode] = useState('');
  const canJoin = /^[A-Z0-9]{6}$/.test(code) && !connecting;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!canJoin) return;
    if (!token) {
      setActiveModal('auth');
      return;
    }
    await joinRoomByCode(token, code, useAvatarStore.getState().dna);
  }

  return (
    <MenuPage title={t('加入好友房间')} onBack={onClose}>
      <form className="game-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="game-field">
          <span>{t('房间码')}</span>
          <input className="game-input game-input--code" value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder="A7K9P2" autoComplete="off" spellCheck={false} autoFocus required />
        </label>
        <button type="submit" className="game-btn game-btn--primary" disabled={!canJoin}>
          {connecting ? t('正在加入…') : t('加入')}
        </button>
      </form>
    </MenuPage>
  );
}
