import { afterEach, describe, expect, it, vi } from 'vitest';
import { capTier, lowerTier, rememberCeiling } from '../../src/core/fallback';

const storage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

describe('fallback after a lost context', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('steps down one tier at a time and stops at the lowest', () => {
    expect(lowerTier('high')).toBe('medium');
    expect(lowerTier('medium')).toBe('low');
    expect(lowerTier('low')).toBe(null);
  });

  it('keeps the ceiling for a week, and never raises a weaker device', () => {
    vi.stubGlobal('localStorage', storage());
    expect(rememberCeiling('medium', 1000)).toBe(true);
    expect(capTier('high', 2000)).toBe('medium');
    expect(capTier('low', 2000)).toBe('low');
    expect(capTier('high', 1000 + 8 * 24 * 60 * 60 * 1000)).toBe('high');
  });

  it('does without storage', () => {
    expect(rememberCeiling('low')).toBe(false);
    expect(capTier('high')).toBe('high');
  });
});
