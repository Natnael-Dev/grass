import { Frustum, Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { buildNoiseTexture, noise2 } from '../../src/core/noise';
import { AdaptiveLoad, pickTier } from '../../src/core/quality';
import { collectTiles, TileHeights } from '../../src/world/tiles';
import { warp } from '../../src/world/survey';
import { startSurveys } from '../../src/world/surveyor';
import { buildField, heightAt, WORLD_HALF } from '../../src/world/landscape';

describe('collectTiles', () => {
  const band = { tile: 4, near: 0, far: 14 };
  const all = (halfAngle: number, near = 0): [number, number][] => {
    const out = new Float32Array(400);
    const n = collectTiles({ ...band, near }, 3, -7, 0, -1, halfAngle, out);
    return Array.from({ length: n }, (_, i) => [out[i * 2]!, out[i * 2 + 1]!]);
  };
  const has = (tiles: [number, number][], x: number, z: number): boolean =>
    tiles.some(([tx, tz]) => x >= tx && x < tx + 4 && z >= tz && z < tz + 4);

  it('covers every visible point of the band exactly once', () => {
    const tiles = all(0.7);
    expect(new Set(tiles.map(String)).size).toBe(tiles.length);
    for (let i = 0; i < 500; i++) {
      const a = (i / 500 - 0.5) * 1.4;
      const r = (i * 7.77) % 14;
      expect(has(tiles, 3 + Math.sin(a) * r, -7 - Math.cos(a) * r)).toBe(true);
    }
  });

  it('drops what is behind the viewer and inside the near edge', () => {
    expect(all(0.7).length).toBeLessThan(all(Math.PI).length * 0.55);
    expect(has(all(0.7), 3, 5)).toBe(false);
    expect(has(all(Math.PI, 9), 3, -7)).toBe(false);
  });

  it('never writes past its buffer', () => {
    expect(collectTiles(band, 0, 0, 0, -1, Math.PI, new Float32Array(10))).toBe(5);
  });
});

describe('TileHeights', () => {
  const heights = new TileHeights(buildField(512), 8);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.05, 1000);
  const look = (yaw: number, pitch: number): { frustum: Frustum; tiles: string[] } => {
    camera.position.set(0.5, heightAt(0.5, 32) + 1.65, 32);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const out = new Float32Array(800);
    const n = collectTiles({ tile: 8, near: 0, far: 42 }, 0.5, 32, 0, -1, Math.PI, out);
    const kept = heights.cull(out, n, frustum);
    return {
      frustum,
      tiles: Array.from({ length: kept }, (_, i) => `${out[i * 2]},${out[i * 2 + 1]}`),
    };
  };

  it('keeps every tile with ground in the picture', () => {
    for (const [yaw, pitch] of [
      [0, 0],
      [2, -0.4],
      [4, -1.3],
      [5.5, 0.5],
    ] as const) {
      const { frustum, tiles } = look(yaw, pitch);
      const p = camera.position.clone();
      for (let i = 0; i < 3000; i++) {
        const a = i * 2.39996;
        const r = 41 * Math.sqrt(i / 3000);
        p.set(0.5 + Math.cos(a) * r, 0, 32 + Math.sin(a) * r);
        p.y = heightAt(p.x, p.z);
        if (!frustum.containsPoint(p)) continue;
        expect(tiles).toContain(`${Math.floor(p.x / 8) * 8},${Math.floor(p.z / 8) * 8}`);
      }
    }
  });

  it('keeps tiles beyond the baked field, as their height is unknown', () => {
    const tiles = new Float32Array([192, 0]);
    expect(heights.cull(tiles, 1, new Frustum())).toBe(1);
  });

  it('drops the far meadow when looking at the feet, and nearly all when looking up', () => {
    expect(look(0, -1.4).tiles.length).toBeLessThan(look(0, 0).tiles.length / 2);
    // Only what grows around the viewer's own feet is given the benefit of the doubt.
    expect(look(0, 1.5).tiles.length).toBeLessThanOrEqual(4);
  });
});

describe('AdaptiveLoad', () => {
  const feed = (load: AdaptiveLoad, fps: number, seconds: number): number => {
    let changes = 0;
    for (let i = 0; i < fps * seconds; i++) if (load.sample(1 / fps)) changes++;
    return changes;
  };

  it('leaves a smooth device alone and steps a slow one down to a floor', () => {
    const load = new AdaptiveLoad();
    expect(feed(load, 60, 30)).toBe(0);
    feed(load, 25, 60);
    expect(load.load.resolution).toBe(0.5);
    expect(load.load.density).toBeGreaterThan(0.3);
  });

  it('helps a device that is slower than four frames a second', () => {
    const load = new AdaptiveLoad();
    feed(load, 3, 20);
    expect(load.load.resolution).toBe(0.5);
  });

  it('recovers, and ignores stalls such as a hidden tab', () => {
    const load = new AdaptiveLoad();
    expect(load.sample(5)).toBe(false);
    feed(load, 30, 4);
    expect(load.load.resolution).toBeLessThan(1);
    feed(load, 60, 60);
    expect(load.load.resolution).toBe(1);
  });

  it('backs off instead of oscillating when the higher step is too slow', () => {
    const load = new AdaptiveLoad();
    let changes = 0;
    for (let s = 0; s < 240; s++) changes += feed(load, load.load.resolution === 1 ? 40 : 60, 1);
    expect(changes).toBeLessThan(14);
  });
});

it('picks a tier from the device', () => {
  expect(pickTier(false, 8, 8)).toBe('high');
  expect(pickTier(true, 8, 8)).toBe('medium');
  expect(pickTier(true, 4, 2)).toBe('low');
  expect(pickTier(true, 8, 4)).toBe('low'); // a budget phone, such as a Galaxy M12
  expect(pickTier(false, 4, 2)).toBe('low');
  expect(pickTier(false, 8, 4)).toBe('high');
});

it('builds noise that is deterministic, centred and tileable', () => {
  expect(noise2(1.3, 4.7, 2)).toBe(noise2(1.3, 4.7, 2));
  expect(noise2(0.25, 1.5, 0, 4)).toBeCloseTo(noise2(4.25, 5.5, 0, 4), 10);
  const texture = buildNoiseTexture(64);
  const mean = (c: number): number => {
    let sum = 0;
    for (let i = c; i < texture.length; i += 4) sum += texture[i]!;
    return sum / 4096;
  };
  expect(mean(0)).toBeGreaterThan(100);
  expect(mean(0)).toBeLessThan(156);
});

it('surveys the ground even where no worker will run', async () => {
  const survey = startSurveys(['mirror']); // Node has no Worker
  const { cells, positions, normals } = await survey('mirror');
  expect(positions).toHaveLength((cells + 1) ** 2 * 3);
  expect(normals.every(Number.isFinite)).toBe(true);
});

it('spaces the ground grid from edge to edge without folding', () => {
  expect(warp(1)).toBeCloseTo(WORLD_HALF);
  expect(warp(-1)).toBeCloseTo(-WORLD_HALF);
  for (let u = -1; u < 1; u += 0.01) expect(warp(u + 0.01)).toBeGreaterThan(warp(u));
});
