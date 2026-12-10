import { useAppStore } from '../stores/app-store.js';

export function resumeGameplay(): void {
  const state = useAppStore.getState();
  if (!state.inRoom || !state.paused) return;
  if (state.inventoryOpen) state.setInventoryOpen(false);
  if (state.chatOpen) state.setChatOpen(false);
  state.setPaused(false);
}
