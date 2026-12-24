import type { TierName } from './quality';

/*
 * A safety net for devices we have never seen: if the graphics context dies and does not come
 * back, try again one quality tier lower, and remember that for a week.
 */
const KEY = 'grass:ceiling';
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const ORDER: readonly TierName[] = ['low', 'medium', 'high'];

export const lowerTier = (tier: TierName): TierName | null =>
  ORDER[ORDER.indexOf(tier) - 1] ?? null;

/** The tier to start with: what suits the device, unless it has already failed at that. */
export function capTier(picked: TierName, now = Date.now()): TierName {
  try {
    const [tier, at] = (localStorage.getItem(KEY) ?? '').split('@');
    const ceiling = ORDER.indexOf(tier as TierName);
    if (ceiling < 0 || now - Number(at) > KEEP_MS) return picked;
    return ORDER[Math.min(ceiling, ORDER.indexOf(picked))]!;
  } catch {
    return picked;
  }
}

/** False when it could not be stored, in which case reloading would only repeat the crash. */
export function rememberCeiling(tier: TierName, now = Date.now()): boolean {
  try {
    localStorage.setItem(KEY, `${tier}@${now}`);
    return true;
  } catch {
    return false;
  }
}
