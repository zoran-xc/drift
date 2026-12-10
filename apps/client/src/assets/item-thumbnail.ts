const MODELED_ITEMS: ReadonlySet<string> = new Set([
  'plank', 'plastic', 'tool_hammer', 'tool_compass', 'palm_leaf', 'foundation_block', 'pillar_block', 'crate_block', 'debug_wand', 'deck_lantern_item', 'gear_sailor_hood', 'gear_deck_goggles',
]);

export function hasItemThumbnailModel(itemId: string): boolean {
  return MODELED_ITEMS.has(itemId);
}

const completed = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();
let queue: Promise<unknown> = Promise.resolve();

export function getCachedItemThumbnail(itemId: string): string | null | undefined {
  return completed.get(itemId);
}

function idle(): Promise<void> {
  return new Promise(resolve => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(() => resolve(), { timeout: 300 });
    else setTimeout(resolve, 0);
  });
}

/** Share both pending work and the resulting image across all equipped, bag and crafting views. */
export function requestItemThumbnail(itemId: string): Promise<string | null> {
  if (!hasItemThumbnailModel(itemId)) return Promise.resolve(null);
  if (completed.has(itemId)) return Promise.resolve(completed.get(itemId) ?? null);
  const inFlight = pending.get(itemId);
  if (inFlight) return inFlight;

  const render = queue.then(async () => {
    try {
      const engine = await import('../engine/item-thumbnail-renderer.js');
      await idle();
      return engine.renderItemThumbnail(itemId);
    } catch {
      // A device without a spare WebGL context can still display the existing item fallback.
      return null;
    }
  }).then(src => {
    completed.set(itemId, src);
    pending.delete(itemId);
    return src;
  });
  queue = render;
  pending.set(itemId, render);
  return render;
}
