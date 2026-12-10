import type { InventoryDropPayload, InventorySlot } from '@drift/shared';

export type ThrowLevel = NonNullable<InventoryDropPayload['chargeLevel']>;

const thresholds = [0, 220, 460, 720] as const;

export function getThrowLevel(elapsedMs: number): ThrowLevel {
  if (elapsedMs >= thresholds[3]) return 4;
  if (elapsedMs >= thresholds[2]) return 3;
  if (elapsedMs >= thresholds[1]) return 2;
  return 1;
}

interface ThrowSelection {
  slot: number;
  item: InventorySlot;
}

export function createThrowCharge(show: (level: ThrowLevel | null) => void) {
  let hold: (ThrowSelection & { startedAt: number }) | null = null;
  let timers: ReturnType<typeof setTimeout>[] = [];

  function cancel(): void {
    if (!hold) return;
    hold = null;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    show(null);
  }

  function matches(selection: ThrowSelection | null): boolean {
    if (!hold || !selection || hold.slot !== selection.slot) return false;
    const { item } = selection;
    return hold.item.itemId === item.itemId && hold.item.durability === item.durability &&
      hold.item.compassTarget === item.compassTarget;
  }

  return {
    isActive: () => hold !== null,
    start(selection: ThrowSelection, startedAt: number): void {
      if (hold) return;
      hold = { ...selection, startedAt };
      // A tap should not flash the meter.
      timers = [150, ...thresholds.slice(1)].map((delay) =>
        setTimeout(() => show(getThrowLevel(performance.now() - startedAt)), delay));
    },
    update(selection: ThrowSelection | null): void {
      if (!matches(selection)) cancel();
    },
    release(selection: ThrowSelection | null, releasedAt: number) {
      const result = hold && matches(selection)
        ? { slot: hold.slot, level: getThrowLevel(releasedAt - hold.startedAt) }
        : null;
      cancel();
      return result;
    },
    cancel,
  };
}
