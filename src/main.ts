import { createApp, type App } from './app';
import { capTier, lowerTier, rememberCeiling } from './core/fallback';
import { pickTier, TIERS, type TierName } from './core/quality';
import { Hud } from './ui/hud';
import './ui/style.css';

declare global {
  interface Window {
    __grass?: App;
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const query = new URLSearchParams(location.search);
  const touch = matchMedia('(pointer: coarse)').matches;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let app: App | null = null;
  const hud = new Hud(() => app?.toggleMute());

  // Probe on a spare canvas: a failed attempt would poison the real one.
  if (!document.createElement('canvas').getContext('webgl2')) {
    hud.fail(
      'This meadow needs WebGL 2, which this browser is not offering. If it worked before, close the browser fully and open it again.',
      false,
    );
    return;
  }

  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  const asked = query.get('quality');
  const name: TierName =
    asked && asked in TIERS
      ? (asked as TierName)
      : capTier(pickTier(touch, navigator.hardwareConcurrency || 4, memory));

  // A context that stays lost usually means this device cannot manage this tier.
  const lower = asked ? null : lowerTier(name);
  let retry = 0;
  canvas.addEventListener('webglcontextlost', () => {
    if (!lower) return;
    retry = window.setTimeout(() => {
      if (rememberCeiling(lower)) location.reload();
    }, 4000);
  });
  canvas.addEventListener('webglcontextrestored', () => clearTimeout(retry));

  try {
    app = await createApp(canvas, hud, {
      tier: TIERS[name],
      stroll: !calm,
      headBob: !calm,
      adaptive: !query.has('fixed'),
    });
  } catch (error) {
    console.error(error);
    hud.fail('The meadow could not be planted. Reloading may help.', true);
    return;
  }
  if (query.has('debug')) window.__grass = app;
  import.meta.hot?.dispose(() => app?.dispose());
  app.start();
  hud.ready(touch);
}

void main();
