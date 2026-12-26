import { buildNoiseTexture } from '../core/noise';
import { buildField, heightAt, WORLD_HALF, type Field } from './landscape';

// The slow sums behind the ground. No three.js in here: the worker would have to download it again.

export const NOISE_SIZE = 256;
const GROUND_CELLS = 280;
/** The copy that only appears in the pond's reflection. */
const MIRROR_CELLS = 84;

/** Maps a grid coordinate in [-1, 1] to metres: about 1 m cells in the middle, 5 m at the rim. */
export const warp = (u: number): number => WORLD_HALF * (0.42 * u + 0.58 * u * u * u);

/** Vertices of a square grid laid over the hills. */
export interface Surface {
  cells: number;
  positions: Float32Array;
  normals: Float32Array;
}

function buildSurface(cells: number): Surface {
  const side = cells + 1;
  const positions = new Float32Array(side * side * 3);
  const normals = new Float32Array(side * side * 3);
  for (let j = 0, k = 0; j < side; j++) {
    for (let i = 0; i < side; i++, k += 3) {
      const x = warp((i / cells) * 2 - 1);
      const z = warp((j / cells) * 2 - 1);
      const e = 0.6;
      const nx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e);
      const nz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e);
      const len = Math.hypot(nx, 1, nz);
      positions.set([x, heightAt(x, z), z], k);
      normals.set([nx / len, 1 / len, nz / len], k);
    }
  }
  return { cells, positions, normals };
}

export interface Survey {
  field: Field;
  ground: Surface;
  noise: Uint8Array<ArrayBuffer>;
  mirror: Surface;
}

export const SURVEYS: { readonly [K in keyof Survey]: () => Survey[K] } = {
  field: () => buildField(512),
  ground: () => buildSurface(GROUND_CELLS),
  noise: () => buildNoiseTexture(NOISE_SIZE),
  mirror: () => buildSurface(MIRROR_CELLS),
};
