import { describe, expect, it } from 'vitest';
import {
  bareAt,
  buildField,
  distanceToPath,
  FIELD_HALF,
  heightAt,
  PATH_LENGTH,
  pathAt,
  placeTrees,
  SUN,
  WALK_RADIUS,
} from '../../src/world/landscape';

describe('landscape', () => {
  it('has a low unit-length sun', () => {
    expect(Math.hypot(...SUN)).toBeCloseTo(1, 6);
    expect(SUN[1]).toBeGreaterThan(0.15);
    expect(SUN[1]).toBeLessThan(0.4);
  });

  it('rises into hills around the walkable meadow', () => {
    const mean = (r: number): number => {
      let sum = 0;
      for (let i = 0; i < 64; i++) sum += heightAt(Math.cos(i / 10.2) * r, Math.sin(i / 10.2) * r);
      return sum / 64;
    };
    expect(mean(230)).toBeGreaterThan(mean(60) + 8);
  });

  it('never gets too steep to walk', () => {
    for (let i = 0; i < 4000; i++) {
      const a = i * 2.39996;
      const r = WALK_RADIUS * Math.sqrt(i / 4000);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const slope = Math.hypot(
        heightAt(x + 0.5, z) - heightAt(x - 0.5, z),
        heightAt(x, z + 0.5) - heightAt(x, z - 0.5),
      );
      expect(slope).toBeLessThan(0.8);
    }
  });

  it('closes the path loop inside the meadow', () => {
    const start = pathAt(0);
    const end = pathAt(1 - 1e-6);
    expect(Math.hypot(start.x - end.x, start.z - end.z)).toBeLessThan(0.01);
    expect(PATH_LENGTH).toBeGreaterThan(300);
    for (let i = 0; i < 200; i++) {
      const p = pathAt(i / 200);
      expect(Math.hypot(p.x, p.z)).toBeLessThan(WALK_RADIUS);
    }
  });

  it('keeps trees off the path and apart from each other', () => {
    const trees = placeTrees();
    expect(trees.length).toBeGreaterThan(30);
    expect(placeTrees()).toEqual(trees);
    trees.forEach((t, i) => {
      expect(distanceToPath(t.x, t.z)).toBeGreaterThan(1.4);
      for (const o of trees.slice(i + 1))
        expect(Math.hypot(t.x - o.x, t.z - o.z)).toBeGreaterThan(3.5);
    });
  });

  it('bakes heights and bare earth that agree with the source', () => {
    const field = buildField(256);
    const cell = (FIELD_HALF * 2) / 256;
    const at = (i: number, j: number): number => field.data[(j * 256 + i) * 4]!;
    expect(at(100, 140)).toBeCloseTo(
      heightAt(100.5 * cell - FIELD_HALF, 140.5 * cell - FIELD_HALF),
      4,
    );
    let onPath = 0;
    for (let i = 0; i < 100; i++) {
      const p = pathAt(i / 100);
      onPath += bareAt(field, p.x, p.z) / 100;
    }
    expect(onPath).toBeGreaterThan(0.6);
    expect(bareAt(field, 9999, 0)).toBe(0);
  });
});
