import { create } from 'zustand';
import { sanitizeAccountCharacter, type AvatarDNA } from '@drift/shared';
import { canUseLocalDevLogin, fetchAccountCharacter, putAccountCharacter } from '../net/api.js';

const LOCAL_DEV_ID = 'drift-local-developer';
const localKey = (userId: string) => 'drift_account_character_v1:' + encodeURIComponent(userId);
export const isLocalCharacter = (userId: string) => userId === LOCAL_DEV_ID && canUseLocalDevLogin();

interface AccountCharacterState {
  userId: string | null;
  saved: AvatarDNA | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  load: (userId: string | null, token: string | null) => Promise<void>;
  save: (userId: string, token: string, draft: AvatarDNA) => Promise<boolean>;
}

let requestRevision = 0;
export const useAccountCharacterStore = create<AccountCharacterState>()((set, get) => ({
  userId: null, saved: null, status: 'idle',
  async load(userId, token) {
    const revision = ++requestRevision;
    set({ userId, saved: null, status: userId && token ? 'loading' : 'idle' });
    if (!userId || !token) return;
    try {
      let saved: AvatarDNA | null;
      if (isLocalCharacter(userId)) {
        const value = window.localStorage.getItem(localKey(userId));
        try { saved = value ? sanitizeAccountCharacter(JSON.parse(value)) : null; } catch { saved = null; }
      } else {
        saved = sanitizeAccountCharacter((await fetchAccountCharacter(token)).character);
      }
      if (revision === requestRevision) set({ saved, status: 'ready' });
    } catch {
      if (revision === requestRevision) set({ status: 'error' });
    }
  },
  async save(userId, token, draft) {
    if (get().userId !== userId || get().status !== 'ready') return false;
    const next = sanitizeAccountCharacter(draft);
    if (!next) return false;
    const revision = ++requestRevision;
    let saved = next;
    if (isLocalCharacter(userId)) {
      window.localStorage.setItem(localKey(userId), JSON.stringify(next));
    } else {
      const reply = sanitizeAccountCharacter((await putAccountCharacter(token, next)).character);
      if (!reply) return false;
      saved = reply;
    }
    if (revision !== requestRevision || get().userId !== userId) return false;
    set({ saved });
    return true;
  },
}));

export function readSavedCharacterFor(userId: string | null | undefined): AvatarDNA | undefined {
  const state = useAccountCharacterStore.getState();
  return state.userId === userId ? state.saved ?? undefined : undefined;
}
