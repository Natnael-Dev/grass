import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toast } from '../../src/ui/toast';

const element = () => {
  const shown = new Set<string>();
  return {
    shown,
    textContent: '' as string | null,
    classList: {
      add: (name: string) => void shown.add(name),
      remove: (name: string) => void shown.delete(name),
    },
  };
};

describe('toast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets a journal note wait behind the current message', () => {
    const el = element();
    const toast = new Toast(el);
    toast.say('Misty morning');
    toast.note('Clover');
    expect(el.textContent).toBe('Misty morning');
    vi.advanceTimersByTime(3600);
    expect(el.textContent).toBe('Clover');
    vi.advanceTimersByTime(3600);
    expect(el.shown.has('shown')).toBe(false);
  });

  it('answers the visitor at once', () => {
    const el = element();
    const toast = new Toast(el);
    toast.note('Clover');
    toast.say('Rain is coming');
    expect(el.textContent).toBe('Rain is coming');
  });
});
