import { mulberry32 } from './random';

const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Per seed: the cells asked about lately, and the gradients at their four corners. */
interface Cells {
  /** ix, iy and period of the cell in every slot. */
  key: Int32Array;
  g: Float64Array;
}
const SLOTS = 16; // along each side
const cells: Cells[] = [];

/** Returns where in `g` the cell's gradients start. */
function cellAt({ key, g }: Cells, ix: number, iy: number, seed: number, period: number): number {
  const slot = (ix & (SLOTS - 1)) + (iy & (SLOTS - 1)) * SLOTS;
  const k = slot * 3;
  const at = slot * 8;
  if (key[k] === ix && key[k + 1] === iy && key[k + 2] === period) return at;
  key[k] = ix;
  key[k + 1] = iy;
  key[k + 2] = period;
  const wrap = (v: number): number => (period ? ((v % period) + period) % period : v);
  for (let c = 0; c < 4; c++) {
    const a = (hash(wrap(ix + (c & 1)), wrap(iy + (c >> 1)), seed) / 4294967296) * Math.PI * 2;
    g[at + c * 2] = Math.cos(a);
    g[at + c * 2 + 1] = Math.sin(a);
  }
  return at;
}

/** 2D gradient noise in about [-0.7, 0.7]. A period makes it tile. `seed` is a small integer. */
export function noise2(x: number, y: number, seed = 0, period = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  // Neighbouring points mostly share a cell, and the gradients are the expensive part.
  const near = (cells[seed] ??= {
    key: new Int32Array(SLOTS * SLOTS * 3).fill(-1), // no cell has a period of -1
    g: new Float64Array(SLOTS * SLOTS * 8),
  });
  const k = cellAt(near, ix, iy, seed, period);
  const { g } = near;
  const u = fade(fx);
  const a = g[k]! * fx + g[k + 1]! * fy;
  const b = g[k + 2]! * (fx - 1) + g[k + 3]! * fy;
  const c = g[k + 4]! * fx + g[k + 5]! * (fy - 1);
  const d = g[k + 6]! * (fx - 1) + g[k + 7]! * (fy - 1);
  const top = a + (b - a) * u;
  return top + (c + (d - c) * u - top) * fade(fy);
}

/**
 * Tileable RGBA noise shared by every shader.
 * R: broad fbm, G: fine fbm, B: Worley distance (stones, clods), A: white-ish grain.
 */
export function buildNoiseTexture(size: number): Uint8Array<ArrayBuffer> {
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
