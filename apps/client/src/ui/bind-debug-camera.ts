import type { DebugDragMode } from '../engine/debug-camera.js';
import type { DriftSceneManager } from '../engine/scene-manager.js';

function dragMode(event: PointerEvent, mac: boolean): DebugDragMode | null {
  if (event.pointerType !== 'mouse') return null;
  const { button, altKey: alt, ctrlKey: ctrl, metaKey: meta } = event;
  if (button === 1) return 'pan';
  if (button === 0) {
    if (alt && (mac ? meta : ctrl)) return 'pan';
    if (mac && ctrl && !meta) return 'dolly';
    if (alt && !ctrl && !meta) return 'orbit';
  }
  if (button === 2 && !meta) {
    if (alt || (mac && ctrl)) return 'dolly';
    if (!ctrl) return 'fly';
  }
  return null;
}

const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const FLY_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
const BUTTON_MASK = [1, 4, 2];
const SIDE_CONTROL = 'input, textarea, select, button, a[href], [contenteditable], [role="textbox"], [role="combobox"], [role="slider"]';

export function bindDebugCamera(view: HTMLElement, getManager: () => DriftSceneManager | null,
  flying = () => false): () => void {
  const mac = /Mac/i.test(navigator.platform);
  const events = new AbortController();
  const options = { signal: events.signal };
  let drag: { id: number; mode: DebugDragMode; button: number; x: number; y: number } | null = null;

  function release(): void {
    getManager()?.releaseDebugCameraKeys();
    const current = drag;
    drag = null;
    view.removeAttribute('data-camera-drag');
    if (current && view.hasPointerCapture(current.id)) view.releasePointerCapture(current.id);
  }

  const onPointerEnd = (e: PointerEvent) => { if (drag?.id === e.pointerId) release(); };
  view.addEventListener('pointerup', onPointerEnd, options);
  view.addEventListener('pointercancel', onPointerEnd, options);
  view.addEventListener('lostpointercapture', onPointerEnd, options);
  // pointerup fires only after the last mouse button is released.
  window.addEventListener('mouseup', (e) => { if (drag?.button === e.button) release(); }, options);
  window.addEventListener('blur', release, options);
  document.addEventListener('visibilitychange', release, options);
  document.addEventListener('focusin', (e) => { if (e.target !== view) release(); }, options);
  view.addEventListener('pointerleave', () => { if (!drag) release(); }, options);
  view.addEventListener('contextmenu', (e) => e.preventDefault(), options);

  view.addEventListener('pointerdown', (e) => {
    if (drag) return;
    const mode = dragMode(e, mac);
    if (!mode) return;
    e.preventDefault();
    view.focus({ preventScroll: true });
    getManager()?.releaseDebugCameraKeys();
    getManager()?.setDebugCameraKey('Shift', e.shiftKey);
    drag = { id: e.pointerId, button: e.button, x: e.clientX, y: e.clientY, mode };
    view.setPointerCapture(e.pointerId);
    view.dataset.cameraDrag = mode;
  }, options);

  view.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!(e.buttons & (BUTTON_MASK[drag.button] ?? 0))) { release(); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    getManager()?.dragDebugCamera(drag.mode, dx, dy, view.clientHeight, e.shiftKey);
  }, options);

  window.addEventListener('keydown', (e) => {
    if (!drag || e.code !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    release();
  }, { ...options, capture: true });
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        (!drag && !view.matches(':hover')) ||
        (e.target instanceof HTMLElement && e.target.closest(SIDE_CONTROL))) return;
    const manager = getManager();
    if (!manager) return;
    if (e.code === 'KeyF' && !e.shiftKey) {
      if (!e.repeat) manager.frameDebugCamera();
    } else if (e.key === 'Shift') {
      manager.setDebugCameraKey('Shift', e.shiftKey);
      return;
    } else if (ARROW_KEYS.includes(e.code) || ((drag?.mode === 'fly' || flying()) && FLY_KEYS.includes(e.code))) {
      manager.setDebugCameraKey('Shift', e.shiftKey);
      manager.setDebugCameraKey(e.code, true);
    } else return;
    e.preventDefault();
  }, options);
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') getManager()?.setDebugCameraKey('Shift', e.shiftKey);
    else getManager()?.setDebugCameraKey(e.code, false);
  }, options);

  view.addEventListener('wheel', (e) => {
    const delta = e.deltaY || (e.shiftKey ? e.deltaX : 0);
    if (e.ctrlKey || e.metaKey || !delta) return;
    e.preventDefault();
    const rect = view.getBoundingClientRect();
    getManager()?.scrollDebugCamera(
      delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.clientHeight : 1),
      drag?.mode === 'fly' || flying(),
      e.altKey ? 2 * (e.clientX - rect.left) / rect.width - 1 : 0,
      e.altKey ? 1 - 2 * (e.clientY - rect.top) / rect.height : 0,
    );
  }, { ...options, passive: false });

  return () => {
    events.abort();
    release();
  };
}
