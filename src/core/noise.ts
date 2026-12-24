import { mulberry32 } from './random';

const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Per seed: the cell last asked about, and the gradients at its four corners. */
interface Cell {
  ix: number;
  iy: number;
  period: number;
  g: Float64Array;
}
const cells: Cell[] = [];

function cellAt(ix: number, iy: number, seed: number, period: number): Float64Array {
  const cell = (cells[seed] ??= { ix: NaN, iy: 0, period: 0, g: new Float64Array(8) });
  if (cell.ix === ix && cell.iy === iy && cell.period === period) return cell.g;
  cell.ix = ix;
  cell.iy = iy;
  cell.period = period;
  const wrap = (v: number): number => (period ? ((v % period) + period) % period : v);
  for (let k = 0; k < 4; k++) {
    const a = (hash(wrap(ix + (k & 1)), wrap(iy + (k >> 1)), seed) / 4294967296) * Math.PI * 2;
    cell.g[k * 2] = Math.cos(a);
    cell.g[k * 2 + 1] = Math.sin(a);
  }
  return cell.g;
}

/** 2D gradient noise in about [-0.7, 0.7]. A period makes it tile. `seed` is a small integer. */
export function noise2(x: number, y: number, seed = 0, period = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  // Neighbouring points mostly share a cell, and the gradients are the expensive part.
  const g = cellAt(ix, iy, seed, period);
  const u = fade(fx);
  const a = g[0]! * fx + g[1]! * fy;
  const b = g[2]! * (fx - 1) + g[3]! * fy;
  const c = g[4]! * fx + g[5]! * (fy - 1);
  const d = g[6]! * (fx - 1) + g[7]! * (fy - 1);
  const top = a + (b - a) * u;
  return top + (c + (d - c) * u - top) * fade(fy);
}

/**
 * Tileable RGBA noise shared by every shader.
 * R: broad fbm, G: fine fbm, B: Worley distance (stones, clods), A: white-ish grain.
 */
export function buildNoiseTexture(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const rnd = mulberry32(11);
  const cells = 14;
  const points = Float32Array.from({ length: cells * cells * 2 }, rnd);
  const fbm = (u: number, v: number, freq: number, octaves: number, seed: number): number => {
    let sum = 0;
    let amp = 0.5;
    for (let o = 0, f = freq; o < octaves; o++, f *= 2, amp *= 0.5) {
      sum += noise2(u * f, v * f, seed + o, f) * amp;
    }
    return sum;
  };
  for (let j = 0, k = 0; j < size; j++) {
    for (let i = 0; i < size; i++, k += 4) {
      const u = i / size;
      const v = j / size;
      let near = 9;
      let second = 9;
      const cx = Math.floor(u * cells);
      const cy = Math.floor(v * cells);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const p = (((cy + dy + cells) % cells) * cells + ((cx + dx + cells) % cells)) * 2;
          const d = Math.hypot(
            cx + dx + points[p]! - u * cells,
            cy + dy + points[p + 1]! - v * cells,
          );
          if (d < near) {
            second = near;
            near = d;
          } else if (d < second) second = d;
        }
      }
      out[k] = 255 * Math.min(1, Math.max(0, 0.5 + fbm(u, v, 4, 5, 3) * 1.25));
      out[k + 1] = 255 * Math.min(1, Math.max(0, 0.5 + fbm(u, v, 16, 4, 31) * 1.25));
      out[k + 2] = 255 * Math.min(1, (second - near) * 1.6);
      out[k + 3] = 255 * rnd();
    }
  }
  return out;
}
