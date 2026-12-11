import { useLayoutEffect, useRef } from 'react';
import { HOOK_CHARGE_MS, useThrowMeter } from './throw-meter-store.js';
import { THROW_CHARGE_MS } from './throw-charge.js';

export function AimReticle() {
  const hookStartedAt = useThrowMeter(s => s.hookStartedAt);
  const throwStartedAt = useThrowMeter(s => s.throwStartedAt);
  const progress = useRef<SVGCircleElement>(null);
  const start = hookStartedAt ?? throwStartedAt;
  const duration = hookStartedAt === null ? THROW_CHARGE_MS : HOOK_CHARGE_MS;

  useLayoutEffect(() => {
    const circle = progress.current;
    if (!circle || start === null) return;
    let frame = 0;
    const update = (now: number) => {
      const ratio = Math.max(0, Math.min(1, (now - start) / duration));
      circle.style.strokeDashoffset = String(100 * (1 - ratio));
      if (ratio < 1) frame = requestAnimationFrame(update);
    };
    update(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [start, duration]);

  return <svg className={start === null ? "hud-reticle" : "hud-reticle is-charging"} viewBox="0 0 24 24" aria-hidden="true">
    <circle className="hud-reticle-track" cx="12" cy="12" r="9" />
    {start !== null && <circle ref={progress} className="hud-reticle-fill" cx="12" cy="12" r="9"
      pathLength="100" strokeDasharray="100" strokeDashoffset="100" transform="rotate(-90 12 12)" />}
  </svg>;
}
