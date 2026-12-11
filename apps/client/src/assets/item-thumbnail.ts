const MODELED_ITEMS: ReadonlySet<string> = new Set([
  'tool_plastic_hook', 'plank', 'plastic', 'tool_hammer', 'palm_leaf', 'rope',
  'plastic_cup', 'plastic_cup_salt', 'plastic_cup_fresh', 'simple_purifier', 'simple_grill', 'cooked_potato', 'cooked_beet',
  'scrap', 'nail', 'stone', 'raw_potato', 'raw_beet', 'cloth',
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
  return requestThumbnail(itemId, false);
}

export function requestBuildThumbnail(id: string): Promise<string | null> {
  return requestThumbnail(`build:${id}`, true);
}

function requestThumbnail(itemId: string, build: boolean): Promise<string | null> {
  if (completed.has(itemId)) return Promise.resolve(completed.get(itemId) ?? null);
  const inFlight = pending.get(itemId);
  if (inFlight) return inFlight;

  const render = queue.then(async () => {
    try {
      const engine = await import('../engine/item-thumbnail-renderer.js');
      if (!build) await idle();
      else await new Promise<void>(resolve => setTimeout(resolve, 0));
      return build ? engine.renderBuildThumbnail(itemId.slice(6)) : engine.renderItemThumbnail(itemId);
    } catch {
      // Do not manufacture 2D item art when WebGL is unavailable.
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
