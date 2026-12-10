import type { DriftSceneManager } from '../engine/scene-manager.js';
import { useAppStore, type AppState } from '../stores/app-store.js';
import { useSettingsStore } from '../stores/settings-store.js';

type SceneInput = Pick<DriftSceneManager, 'setInputEnabled' | 'requestPointerLock' | 'exitPointerLock' | 'setOnPointerLockChange'>;

const alive = (s: AppState) => !s.players.some(player => player.userId === s.user?.id && player.life !== 'alive');
const canPlay = (s: AppState) => s.inRoom && !s.paused && !s.inventoryOpen && !s.chatOpen &&
  !s.roomRecovery && s.activeModal === 'none' && alive(s);
const foreground = () => !document.hidden && document.hasFocus();

export function requestGameplayPointerLock(scene: SceneInput): void {
  if (canPlay(useAppStore.getState()) && foreground()) scene.requestPointerLock();
}

/** Keep capture in the same gesture that dismisses the last blocking UI. */
export function bindGameplayInput(scene: SceneInput, viewport: HTMLElement): () => void {
  const store = useAppStore;
  let releasing = false;
  let recapture = false;
  let inputEnabled: boolean | undefined;
  const release = () => {
    if (!releasing && store.getState().pointerLocked) {
      releasing = true;
      scene.exitPointerLock();
    }
  };
  const capture = () => {
    if (releasing || !foreground() || !canPlay(store.getState())) return;
    viewport.focus({ preventScroll: true });
    requestGameplayPointerLock(scene);
  };
  const pauseOnLoss = () => {
    const s = store.getState();
    if (s.inRoom && !s.paused && s.isHost && s.players.length === 1 && alive(s)) s.setPaused(true);
  };
  const sync = (state: AppState, previous?: AppState) => {
    const allowed = canPlay(state);
    const interactive = allowed && foreground();
    const next = interactive && state.roomClock?.pausedAtMs == null;
    if (inputEnabled !== next) scene.setInputEnabled(inputEnabled = next);
    if (!interactive) {
      recapture = false;
      release();
    } else if (previous?.inRoom && !canPlay(previous)) {
      recapture = true;
      capture();
    }
  };
  scene.setOnPointerLockChange(locked => {
    const wasLocked = store.getState().pointerLocked;
    const expectedRelease = releasing;
    releasing = false;
    store.getState().setPointerLocked(locked);
    if (locked) {
      recapture = false;
    } else if (expectedRelease && recapture) {
      capture();
    } else if (wasLocked && !expectedRelease && canPlay(store.getState())) {
      pauseOnLoss();
      recapture = canPlay(store.getState());
    }
  });

  const onBlur = () => {
    sync(store.getState());
    pauseOnLoss();
  };
  const onFocus = () => {
    sync(store.getState());
    recapture = canPlay(store.getState()) && !store.getState().pointerLocked;
  };
  const onVisibility = () => {
    if (document.hidden) onBlur();
    else if (document.hasFocus()) onFocus();
  };
  const onKey = (event: KeyboardEvent) => {
    if (!recapture || !event.isTrusted || event.metaKey || event.ctrlKey || event.altKey) return;
    // Escape may not renew browser activation; the next movement key can capture without a click.
    const keys = useSettingsStore.getState().settings.keyBindings;
    if ([keys.moveForward, keys.moveBackward, keys.moveLeft, keys.moveRight,
      keys.jumpSwimUp, keys.crouchDive, keys.sprint].includes(event.code)) capture();
  };

  const unsub = store.subscribe(sync);
  sync(store.getState());
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('keydown', onKey, true);
  return () => {
    unsub();
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('keydown', onKey, true);
    scene.setOnPointerLockChange(() => {});
  };
}
