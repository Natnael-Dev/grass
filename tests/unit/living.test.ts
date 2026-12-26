import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENTRIES, ENTRY_COUNT, Journal } from '../../src/play/journal';
import { Player, type Intent } from '../../src/player/player';
import { Atmosphere } from '../../src/world/moods';
import { createWorldUniforms } from '../../src/world/material';
import { plantBeds } from '../../src/world/flora';
import {
  BENCH,
  BRIDGE,
  bareAt,
  buildField,
  distanceToPath,
  heightAt,
  placeTrees,
  POND,
  shoreDistance,
  SWING,
  walkHeight,
} from '../../src/world/landscape';
import { SPECIES } from '../../src/world/species';

const still: Intent = { forward: 0, strafe: 0, run: false, crouch: false };
const field = buildField(512);
const trees = placeTrees();

describe('pond', () => {
  it('is deep in the middle, with dry banks and no trees in it', () => {
    expect(heightAt(POND.x, POND.z)).toBeLessThan(POND.level - 0.7);
    for (let a = 0; a < 6.28; a += 0.1) {
      for (let r = 0; r < 24; r += 0.5) {
        const x = POND.x + Math.cos(a) * r;
        const z = POND.z + Math.sin(a) * r;
        if (shoreDistance(x, z) > 1.2) expect(heightAt(x, z)).toBeGreaterThan(POND.level);
      }
    }
    for (const t of trees) expect(shoreDistance(t.x, t.z)).toBeGreaterThan(0.8);
  });

  it('carries the path across on the bridge', () => {
    expect(distanceToPath(BRIDGE.x, BRIDGE.z)).toBeLessThan(0.1);
    expect(heightAt(BRIDGE.x, BRIDGE.z)).toBeLessThan(POND.level);
    expect(walkHeight(BRIDGE.x, BRIDGE.z)).toBeGreaterThan(POND.level + 0.5);
    for (const s of [-3, 3]) {
      const [x, z] = [BRIDGE.x + BRIDGE.dx * s * 0.99, BRIDGE.z + BRIDGE.dz * s * 0.99];
      expect(Math.abs(walkHeight(x, z) - heightAt(x, z))).toBeLessThan(0.45);
    }
  });

  it('keeps walkers out of deep water from every side, without trapping them', () => {
    for (let a = 0; a < 6.28; a += 0.4) {
      const p = new Player([]);
      const x = POND.x + Math.cos(a) * 17;
      const z = POND.z + Math.sin(a) * 13;
      p.place(x, z, Math.atan2(x - POND.x, z - POND.z), 0);
      for (let i = 0; i < 500; i++) {
        p.update(1 / 30, { ...still, forward: 1, run: true });
        expect(walkHeight(p.x, p.z)).toBeGreaterThan(POND.level - 0.45);
      }
      const from = [p.x, p.z] as const;
      p.turn(Math.PI, 0);
      for (let i = 0; i < 60; i++) p.update(1 / 30, { ...still, forward: 1 });
      expect(Math.hypot(p.x - from[0], p.z - from[1])).toBeGreaterThan(1.5);
    }
  });
});

describe('Player at rest', () => {
  it('lies down, looks up, and gets up by walking', () => {
    const p = new Player([]);
    p.place(0, 0, 0, 0);
    p.lying = true;
    for (let i = 0; i < 120; i++) p.update(1 / 30, still);
    expect(p.eyeY - heightAt(p.x, p.z)).toBeLessThan(0.3);
    expect(p.pitch).toBeGreaterThan(0.5);
    p.update(1 / 30, { ...still, forward: 1 });
    expect(p.lying).toBe(false);
  });

  it('walks around obstacles', () => {
    const p = new Player([], [{ x: 0, z: -3, r: 0.4 }]);
    p.place(0.03, 0, 0, 0);
    for (let i = 0; i < 200; i++) {
      p.update(1 / 60, { ...still, forward: 1 });
      expect(Math.hypot(p.x, p.z + 3)).toBeGreaterThan(0.55);
    }
  });
});

describe('Player on a seat', () => {
  it('is no longer lying down', () => {
    const p = new Player([]);
    p.place(0, 0, 0, 0);
    p.lying = true;
    for (let i = 0; i < 200; i++) p.update(1 / 60, still);
    expect(p.lie).toBeGreaterThan(0.9);
    p.ride(BENCH.x, 2, BENCH.z);
    expect(p.lying).toBe(false);
    expect(p.lie).toBe(0);
  });
});

describe('flora', () => {
  const beds = plantBeds(field, trees);
  const each = (id: string, check: (x: number, z: number) => void): number => {
    const { data } = beds[SPECIES.findIndex((s) => s.id === id)]!;
    for (let i = 0; i < data.length; i += 4) check(data[i]!, data[i + 1]!);
    return data.length / 4;
  };

  it('is the same on every visit', () => {
    expect(plantBeds(field, trees)[0]!.data).toEqual(beds[0]!.data);
  });

  it('plants every kind, flowers on grass and lilies on water', () => {
    for (const s of SPECIES) {
      const count = each(s.id, (x, z) => {
        if ('bloom' in s) expect(bareAt(field, x, z)).toBeLessThanOrEqual(0.25);
        if (s.id === 'lily') expect(shoreDistance(x, z)).toBeLessThan(0);
      });
      expect(count, s.id).toBeGreaterThan(5);
    }
  });

  it('keeps models small enough to grow by the hundred', () => {
    for (const s of SPECIES) expect(s.shape().triangles, s.id).toBeLessThan(900);
  });
});

describe('places', () => {
  it('stand clear of trees and near the path', () => {
    for (const p of [BENCH, SWING]) {
      expect(distanceToPath(p.x, p.z)).toBeLessThan(6);
      for (const t of trees) expect(Math.hypot(t.x - p.x, t.z - p.z)).toBeGreaterThan(1.2);
    }
  });
});

describe('Atmosphere', () => {
  it('rains, dries, and leaves a rainbow behind by day only', () => {
    const shared = createWorldUniforms(field);
    for (const mood of ['golden', 'night'] as const) {
      const sky = new Atmosphere(shared);
      sky.setMood(mood);
      const run = (s: number): void => {
        for (let t = 0; t < s; t += 0.1) sky.update(0.1);
      };
      const bright = shared.uSunLight.value.x;
      sky.toggleRain();
      run(15);
      expect(sky.rain).toBe(1);
      expect(shared.uWet.value).toBe(1);
      expect(shared.uSunLight.value.x).toBeLessThan(bright * 0.4);
      sky.toggleRain();
      run(12);
      expect(sky.rainbow > 0.5).toBe(mood === 'golden');
      run(90);
      expect(sky.rainbow).toBeLessThan(0.05);
      expect(shared.uWet.value).toBe(0);
      expect(shared.uSunLight.value.x).toBeCloseTo(bright, 5);
    }
  });
});

describe('Atmosphere, changing its mind', () => {
  it('leaves no rainbow when the rain is called off at once', () => {
    const sky = new Atmosphere(createWorldUniforms(field));
    sky.toggleRain();
    sky.update(0.1);
    sky.toggleRain();
    for (let i = 0; i < 100; i++) sky.update(0.1);
    expect(sky.rainbow).toBe(0);
  });
});

describe('Journal', () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = (initial: string | null): Record<string, string | null> => {
    const data: Record<string, string | null> = { 'grass:journal': initial };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
    });
    return data;
  };

  it('tells about each discovery once and remembers it', () => {
    const data = store(null);
    const told: string[] = [];
    const journal = new Journal((e) => told.push(e.id));
    journal.note('poppy');
    journal.note('poppy');
    journal.note('nonsense');
    expect(told).toEqual(['poppy']);
    expect(data['grass:journal']).toBe('["poppy"]');
    expect(new Journal(() => undefined).found.has('poppy')).toBe(true);
  });

  it('survives damaged storage', () => {
    for (const bad of ['{', '5', '[1, "gone", null]']) {
      store(bad);
      expect(new Journal(() => undefined).found.size).toBe(0);
    }
  });

  it('covers every plant and has unique entries', () => {
    const ids = ENTRIES.flatMap((g) => g.entries.map((e) => e.id));
    expect(new Set(ids).size).toBe(ENTRY_COUNT);
    for (const s of SPECIES) if (s.id !== 'litter') expect(ids).toContain(s.id);
  });
});
