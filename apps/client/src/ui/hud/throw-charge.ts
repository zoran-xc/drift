import type { InventoryDropPayload, InventorySlot } from '@drift/shared';

export type ThrowLevel = NonNullable<InventoryDropPayload['chargeLevel']>;

export const THROW_CHARGE_MS = 720;
const thresholds = [0, 220, 460, THROW_CHARGE_MS] as const;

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

export function createThrowCharge(show: (startedAt: number | null) => void) {
  let hold: (ThrowSelection & { startedAt: number }) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel(): void {
    if (!hold) return;
    hold = null;
    clearTimeout(timer);
    show(null);
  }

  function matches(selection: ThrowSelection | null): boolean {
    if (!hold || !selection || hold.slot !== selection.slot) return false;
    const { item } = selection;
    return hold.item.itemId === item.itemId && hold.item.durability === item.durability;
  }

  return {
    isActive: () => hold !== null,
    start(selection: ThrowSelection, startedAt: number): void {
      if (hold) return;
      hold = { ...selection, startedAt };
      // A tap should not flash the meter.
      timer = setTimeout(() => show(startedAt), 150);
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
