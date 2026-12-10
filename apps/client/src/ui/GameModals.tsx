import { t } from '../i18n/language.js';
import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  GAME_CONFIG,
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
import {
  CloseIcon,
  DownloadIcon,
  PlayIcon,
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

export function WorldsModal({ onClose }: ModalProps) {
  const token = useAppStore((s) => s.token);
  const worlds = useAppStore((s) => s.worlds);
  const connecting = useAppStore((s) => s.connecting);
  const setWorlds = useAppStore((s) => s.setWorlds);
  const setError = useAppStore((s) => s.setError);
  const setNotice = useAppStore((s) => s.setNotice);
  const setActiveModal = useAppStore((s) => s.setActiveModal);

  const [creatingMode, setCreatingMode] = useState(worlds.length === 0);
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
        name: worldName.trim() || t("漂流日记 #{0}", worlds.length + 1),
        worldSeed: parsedSeed,
        mode,
      });
      await saveWorld(snapshot);
      await refreshWorlds();
      setWorldName('');
      setSeedInput('');
      setCreatingMode(false);
      setNotice(t("已新建木筏世界「{0}」", snapshot.name));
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
      setNotice(t("已导入世界「{0}」", imported.name));
    } catch (err: unknown) {
      setError(formatError(err, t("导入存档失败")));
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <dialog
        open
        className="game-dialog game-dialog--wide"
        aria-labelledby="worlds-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">
          <div>
            <h2 id="worlds-modal-title" className="dialog-title">{t("选择漂流世界")}</h2>
            <p className="dialog-subtitle">{t('本机 IndexedDB 存档 · 第一阶段纯木筏底盘上限 {0} 格', GAME_CONFIG.MAX_RAFT_TILES)}</p>
          </div>
          <div className="dialog-header-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.drift.json,application/json"
              className="sr-only"
              onChange={(e) => void handleImport(e)}
            />
            <button
              type="button"
              className="game-btn game-btn--ghost game-btn--sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={14} />{t("导入存档")}</button>
            <button
              type="button"
              className="game-btn game-btn--primary game-btn--sm"
              onClick={() => setCreatingMode((v) => !v)}
            >
              <PlusIcon size={14} />
              {creatingMode ? t("返回列表") : t("新建世界")}
            </button>
            <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
              <CloseIcon size={18} />
            </button>
          </div>
        </div>

        <div className="dialog-body">
          {creatingMode ? (
            <form className="game-form" onSubmit={(e) => void handleCreateWorld(e)}>
              <label className="game-field">
                <span>{t("世界名称")}</span>
                <input
                  type="text"
                  className="game-input"
                  value={worldName}
                  onChange={(e) => setWorldName(e.target.value)}
                  placeholder={t("例如：南海第一艘木筏")}
                  maxLength={40}
                  autoFocus
                />
              </label>

              <div className="form-row-2">
                <label className="game-field">
                  <span>{t("海域种子（留空随机）")}</span>
                  <input
                    type="text"
                    className="game-input"
                    value={seedInput}
                    onChange={(e) => setSeedInput(e.target.value)}
                    placeholder={t("随机整数")}
                  />
                </label>

                <label className="game-field">
                  <span>{t("难度模式")}</span>
                  <select
                    className="game-input"
                    value={mode}
                    onChange={(e) =>
                      setMode(e.target.value === 'chill' ? 'chill' : 'standard')
                    }
                  >
                    <option value="standard">{t("标准生存")}</option>
                    <option value="chill">{t("轻松漂流")}</option>
                  </select>
                </label>
              </div>

              <div className="form-actions">
                <button
                  type="submit"
                  className="game-btn game-btn--primary"
                  disabled={busy}
                >
                  {busy ? t("正在生成初始 2×2 木筏...") : t("创建木筏世界")}
                </button>
              </div>
            </form>
          ) : worlds.length === 0 ? (
            <div className="empty-state">
              <p>{t("还没有本地木筏存档，点击右上角「新建世界」开始第一次漂流。")}</p>
            </div>
          ) : (
            <div className="world-save-list">
              {worlds.map((world) => {
                const tileCount = Object.keys(world.constructs[0]?.blocks ?? {}).length;
                return (
                  <div key={world.worldId} className="world-save-row">
                    <div className="world-save-meta">
                      <div className="world-save-title-line">
                        <strong>{world.name}</strong>
                        <span className="save-tag">
                          {world.mode === 'chill' ? t("轻松") : t("标准")}
                        </span>
                        <span className="save-tag save-tag--dim">{t('木筏 {0}/{1} 格', tileCount, GAME_CONFIG.MAX_RAFT_TILES)}</span>
                      </div>
                      <div className="world-save-sub">{t('种子 {0} · 上次保存 {1} · Schema v{2}', world.worldSeed, formatTimestamp(world.updatedAt), world.schemaVersion)}
                      </div>
                    </div>
                    <div className="world-save-actions">
                      <button
                        type="button"
                        className="game-btn game-btn--primary game-btn--sm"
                        disabled={connecting}
                        onClick={() => void handleHost(world)}
                      >
                        <PlayIcon size={13} />
                        {connecting ? t("启航中...") : t("开房游玩")}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={t("导出 {0}", world.name)}
                        title={t("导出 .drift.json")}
                        onClick={() => handleExport(world)}
                      >
                        <DownloadIcon size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        aria-label={t("删除 {0}", world.name)}
                        title={t("删除存档")}
                        onClick={() => void handleDelete(world)}
                      >
                        <TrashIcon size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}

export function JoinRoomModal({ onClose }: ModalProps) {
  const token = useAppStore((s) => s.token);
  const connecting = useAppStore((s) => s.connecting);
  const setActiveModal = useAppStore((s) => s.setActiveModal);

  const [code, setCode] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!token) {
      setActiveModal('auth');
      return;
    }
    await joinRoomByCode(token, code, useAvatarStore.getState().dna);
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <dialog
        open
        className="game-dialog game-dialog--narrow"
        aria-labelledby="join-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header">
          <div>
            <h2 id="join-modal-title" className="dialog-title">{t("加入好友木筏")}</h2>
            <p className="dialog-subtitle">{t("输入房主提供的 6 位房间码（需与房主版本一致）")}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="dialog-body">
          <form className="game-form" onSubmit={(e) => void handleSubmit(e)}>
            <label className="game-field">
              <span>{t("6 位房间码")}</span>
              <input
                type="text"
                className="game-input game-input--code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder={t("例如 A7K9P2")}
                maxLength={8}
                autoFocus
                required
              />
            </label>
            <button
              type="submit"
              className="game-btn game-btn--primary game-btn--block"
              disabled={connecting || code.trim().length < 4}
            >
              {connecting ? t("正在登船连接...") : t("登船加入")}
            </button>
          </form>
        </div>
      </dialog>
    </div>
  );
}
