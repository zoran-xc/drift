import { useEffect } from 'react';
import {
  canUseLocalDevLogin,
  clearStoredToken,
  fetchMe,
  getStoredToken,
  HttpError,
  loginLocalDev,
  setStoredToken,
} from './net/api.js';
import { useAppStore } from './stores/app-store.js';

const FOREGROUND_RETRY_MS = 30_000;
const ACTIVE_RENEW_MS = 15 * 60_000;

export function useAuthSession(): void {
  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let lastAttempt = 0;
    let rejectedInRoom: string | null = null;
    let localBootstrapPending = canUseLocalDevLogin() && !getStoredToken();

    async function sync(reason: 'startup' | 'online' | 'foreground' | 'interval' | 'left-room') {
      const current = useAppStore.getState();
      const saved = getStoredToken();
      const candidate = saved ?? current.token;
      const initialLocalLogin = localBootstrapPending && !current.user;
      const interval = current.user ? ACTIVE_RENEW_MS : FOREGROUND_RETRY_MS;
      if (disposed || inFlight || (!candidate && !initialLocalLogin)) return;
      if (candidate && rejectedInRoom === candidate && current.inRoom) return;
      if (reason === 'foreground' && Date.now() - lastAttempt < FOREGROUND_RETRY_MS) return;
      if (reason === 'interval' && (Date.now() - lastAttempt < interval ||
        (!current.inRoom && document.visibilityState !== 'visible'))) return;

      inFlight = true;
      lastAttempt = Date.now();
      if (!current.user) current.setAuthLoading(true);
      let expectedStored = saved;
      let expectedInMemory = current.token;
      const sameSession = () => !disposed && getStoredToken() === expectedStored &&
        useAppStore.getState().token === expectedInMemory;
      try {
        if (candidate) {
          try {
            const { user, token } = await fetchMe(candidate);
            if (sameSession()) {
              const next = token ?? candidate;
              if (next !== saved) setStoredToken(next);
              rejectedInRoom = null;
              localBootstrapPending = false;
              useAppStore.getState().setAuth(next, user);
            }
            return;
          } catch (error) {
            if (!sameSession() || !(error instanceof HttpError) || error.status !== 401) return;
            const state = useAppStore.getState();
            if (state.inRoom) {
              // An expired HTTP credential must not tear down a live room or discard progress.
              rejectedInRoom = candidate;
              return;
            }
            clearStoredToken();
            state.setAuth(null, null);
            expectedStored = expectedInMemory = null;
          }
        }
        if (canUseLocalDevLogin()) {
          const { token, user } = await loginLocalDev();
          if (sameSession()) {
            setStoredToken(token);
            rejectedInRoom = null;
            localBootstrapPending = false;
            useAppStore.getState().setAuth(token, user);
          }
        }
      } catch {
        // Networking failures never clear an existing session.
      } finally {
        inFlight = false;
        if (!disposed) useAppStore.getState().setAuthLoading(false);
      }
    }

    const foreground = () => { if (document.visibilityState === 'visible') void sync('foreground'); };
    const online = () => void sync('online');
    const stopListening = useAppStore.subscribe((state, previous) => {
      if (state.user) localBootstrapPending = false;
      if (previous.inRoom && !state.inRoom && rejectedInRoom) void sync('left-room');
    });
    const timer = window.setInterval(() => void sync('interval'), FOREGROUND_RETRY_MS);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', foreground);
    window.addEventListener('focus', foreground);
    void sync('startup');
    return () => {
      disposed = true;
      stopListening();
      window.clearInterval(timer);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', foreground);
      window.removeEventListener('focus', foreground);
    };
  }, []);
}
