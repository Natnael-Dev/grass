import { noise2 } from '../core/noise';
import { mulberry32 } from '../core/random';
import { lerp, smoothstep } from '../core/math';

/** The visitor can walk anywhere inside this radius (metres). */
export const WALK_RADIUS = 115;
/** Half-size of the square covered by the ground mesh. */
export const WORLD_HALF = 330;
/** Half-size of the square covered by the baked field texture. */
export const FIELD_HALF = 170;

const SUN_ELEVATION = (15 * Math.PI) / 180;
const SUN_AZIMUTH = (-118 * Math.PI) / 180;
/** Unit vector toward the sun. The whole look depends on it staying low. */
export const SUN: readonly [number, number, number] = [
  Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  Math.sin(SUN_ELEVATION),
  Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
];

/** Still water in the natural hollow west of the big trees; a narrow arm reaches under the path. */
export const POND = { x: -3, z: -32, rx: 11, rz: 6.6, level: -4.15 } as const;
const ARM = { x0: -11, x1: -23, z: -31, half: 1.35 } as const;

/** Rough signed distance to the shoreline in metres, negative on the water side. */
export function shoreDistance(x: number, z: number): number {
  const px = (x - POND.x) / POND.rx;
  const pz = (z - POND.z) / POND.rz;
  const k = Math.hypot(px, pz);
  const basin = k < 1e-3 ? -POND.rz : ((k - 1) * k) / Math.hypot(px / POND.rx, pz / POND.rz);
  const ax = Math.min(ARM.x0, Math.max(ARM.x1, x));
  const arm = Math.hypot(x - ax, z - ARM.z) - ARM.half;
  return Math.min(basin, arm) + noise2(x / 2.6, z / 2.6, 21) * 0.7;
}

/** Ground height: the open meadow, hollowed out where the pond lies. */
export function heightAt(x: number, z: number): number {
  const land = meadowHeight(x, z);
  if (Math.abs(x - POND.x) > 34 || Math.abs(z - POND.z) > 20) return land;
  const d = shoreDistance(x, z);
  const bank = POND.level + lerp(-0.95, 0.38, smoothstep(-2.6, 0.7, d)) + Math.max(0, d) * 0.05;
  // Keep the surroundings above the water line, so that it cannot show up as stray puddles.
  const dry = land + Math.max(0, POND.level + 0.4 - land) * smoothstep(13, 9, d);
  return lerp(bank, dry, smoothstep(0.8, 11, d));
}

/** Gentle knolls where you walk, a ring of wooded mounds around them. */
function meadowHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const knolls =
    noise2(x / 58, z / 58, 1) * 11 +
    noise2(x / 24, z / 24, 2) * 2.1 +
    noise2(x / 9, z / 9, 5) * 0.3;
  const ring = smoothstep(105, 235, r);
  if (ring === 0) return knolls;
  const mounds = 15 + noise2(x / 74, z / 74, 3) * 17 + Math.abs(noise2(x / 33, z / 33, 4)) * 9;
  return knolls * lerp(1, 0.5, ring) + ring * mounds;
}

/** Closed footpath loop, used for dirt, for the opening stroll and for keeping trees clear. */
const PATH_POINTS: readonly (readonly [number, number])[] = [
  [0, 30],
  [-7, 14],
  [-5, -4],
  [-17, -20],
  [-22, -42],
  [-46, -56],
  [-70, -38],
  [-72, -8],
  [-56, 16],
  [-62, 44],
  [-38, 66],
  [-8, 74],
  [24, 62],
  [52, 68],
  [74, 42],
  [66, 12],
  [78, -20],
  [54, -48],
  [26, -44],
  [14, -20],
  [24, 6],
  [16, 28],
];

export interface PathPoint {
  x: number;
  z: number;
}

/** Catmull-Rom samples of the loop, evenly indexed by t in [0, 1). */
export function pathAt(t: number, out: PathPoint = { x: 0, z: 0 }): PathPoint {
  const n = PATH_POINTS.length;
  const s = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(s);
  const f = s - i;
  const p = (k: number): readonly [number, number] => PATH_POINTS[(i + k + n) % n]!;
  const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
  const spline = (k: 0 | 1): number =>
    0.5 *
    (2 * b[k] +
      (c[k] - a[k]) * f +
      (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f +
      (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f);
  out.x = spline(0);
  out.z = spline(1);
  return out;
}

const PATH_SAMPLES: readonly PathPoint[] = Array.from({ length: 1400 }, (_, i) => pathAt(i / 1400));
export const PATH_LENGTH = PATH_SAMPLES.reduce((sum, p, i) => {
  const q = PATH_SAMPLES[(i + 1) % PATH_SAMPLES.length]!;
  return sum + Math.hypot(q.x - p.x, q.z - p.z);
}, 0);

export function distanceToPath(x: number, z: number): number {
  let best = Infinity;
  for (const p of PATH_SAMPLES) best = Math.min(best, (p.x - x) ** 2 + (p.z - z) ** 2);
  return Math.sqrt(best);
}

/** The plank bridge: where the path meets the arm of the pond. */
export const BRIDGE = ((): { x: number; z: number; dx: number; dz: number } => {
  let k = 0;
  let best = Infinity;
  PATH_SAMPLES.forEach((p, i) => {
    const d = Math.abs(p.z - ARM.z) + (p.x < ARM.x1 || p.x > ARM.x0 ? 99 : 0);
    if (d < best) [best, k] = [d, i];
  });
  const [a, b] = [PATH_SAMPLES[k - 8]!, PATH_SAMPLES[k + 8]!];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const { x, z } = PATH_SAMPLES[k]!;
  return { x, z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
})();
export const BRIDGE_HALF = { length: 3, width: 0.85 } as const;

/** Height of the gently arched deck, `s` metres from the middle of the bridge. */
export const deckHeight = (s: number): number =>
  POND.level + 0.42 + 0.34 * (1 - (s / BRIDGE_HALF.length) ** 2);

/** What feet stand on: the ground, or the bridge over it. */
export function walkHeight(x: number, z: number): number {
  const ground = heightAt(x, z);
  const rx = x - BRIDGE.x;
  const rz = z - BRIDGE.z;
  const along = rx * BRIDGE.dx + rz * BRIDGE.dz;
  const across = rx * BRIDGE.dz - rz * BRIDGE.dx;
  if (Math.abs(along) > BRIDGE_HALF.length || Math.abs(across) > BRIDGE_HALF.width) return ground;
  return Math.max(ground, deckHeight(along));
}

export const BENCH = { x: 28.6, z: 9.2, yaw: 0.5, seat: 0.45 } as const;
/** The swing hangs from the first tree beside the path. */
export const SWING = { x: -8.55, z: 9.7, top: 3.62, rope: 3.0 } as const;

/** Earth worn bare by feet: under the swing and in front of the bench. */
const wornAt = (x: number, z: number): number =>
  Math.max(
    smoothstep(1.5, 0.7, Math.hypot((x - SWING.x) * 1.5, z - SWING.z)),
    smoothstep(1.6, 0.8, Math.hypot(x - BENCH.x + 0.35, z - BENCH.z + 0.6)),
  );

export interface Field {
  size: number;
  /** RGBA float per texel: height, normal x, normal z, bare earth 0..1. */
  data: Float32Array;
}

/** Bakes what the grass and audio need to know about the ground. */
export function buildField(size: number): Field {
  const data = new Float32Array(size * size * 4);
  const cell = (FIELD_HALF * 2) / size;
  const world = (i: number): number => (i + 0.5) * cell - FIELD_HALF;
  const pathDist = new Float32Array(size * size).fill(9);
  const reach = Math.ceil(2.6 / cell);
  for (const p of PATH_SAMPLES) {
    const ci = Math.floor((p.x + FIELD_HALF) / cell);
    const cj = Math.floor((p.z + FIELD_HALF) / cell);
    for (let j = cj - reach; j <= cj + reach; j++) {
      for (let i = ci - reach; i <= ci + reach; i++) {
        const k = j * size + i;
        const d = Math.hypot(world(i) - p.x, world(j) - p.z);
        if (d < pathDist[k]!) pathDist[k] = d;
      }
    }
  }
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) data[(j * size + i) * 4] = heightAt(world(i), world(j));
  }
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const k = j * size + i;
      const h = (a: number, b: number): number =>
        data[(Math.min(size - 1, Math.max(0, b)) * size + Math.min(size - 1, Math.max(0, a))) * 4]!;
      const nx = (h(i - 1, j) - h(i + 1, j)) / (2 * cell);
      const nz = (h(i, j - 1) - h(i, j + 1)) / (2 * cell);
      const len = Math.hypot(nx, 1, nz);
      const x = world(i);
      const z = world(j);
      const ragged = noise2(x / 1.7, z / 1.7, 8) * 0.5;
      const path = 1 - smoothstep(0.45, 1.15, pathDist[k]! + ragged);
      const patch = smoothstep(0.42, 0.52, noise2(x / 5.5, z / 5.5, 9)) * 0.7;
      data[k * 4 + 1] = nx / len;
      data[k * 4 + 2] = nz / len;
      const wet = smoothstep(0.22, 0.02, data[k * 4]! - POND.level);
      const mud = wet && shoreDistance(x, z) < 1 ? wet : 0;
      data[k * 4 + 3] = Math.max(path, patch, mud, wornAt(x, z));
    }
  }
  return { size, data };
}

/** How bare the ground is at a point, 0 (deep grass) to 1 (earth). */
export function bareAt(field: Field, x: number, z: number): number {
  const cell = (FIELD_HALF * 2) / field.size;
  const i = Math.floor((x + FIELD_HALF) / cell);
  const j = Math.floor((z + FIELD_HALF) / cell);
  if (i < 0 || j < 0 || i >= field.size || j >= field.size) return 0;
  return field.data[(j * field.size + i) * 4 + 3]!;
}

export interface TreeSpot {
  x: number;
  z: number;
  scale: number;
  turn: number;
  variant: number;
}

/** Radius the walker cannot enter, per unit of tree scale. */
export const TRUNK_RADIUS = 0.42;
export const TREE_VARIANTS = 3;

export function placeTrees(): TreeSpot[] {
  const rnd = mulberry32(2024);
  // Framed by hand: the first trees the opening stroll meets.
  const spots: TreeSpot[] = [
    { x: -10.5, z: 9, scale: 1.05, turn: 0.4, variant: 0 },
    { x: -1.5, z: -9.5, scale: 1.0, turn: 2.1, variant: 1 },
    { x: -13, z: -12, scale: 0.62, turn: 3.9, variant: 2 },
    { x: -26, z: -28, scale: 1.12, turn: 5.2, variant: 0 },
    { x: -13, z: -38, scale: 0.95, turn: 1.2, variant: 1 },
    { x: -36, z: -12, scale: 0.8, turn: 0.2, variant: 2 },
  ];
  for (let tries = 0; tries < 6000 && spots.length < 46; tries++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 132;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (noise2(x / 45, z / 45, 12) < 0.02) continue; // groves, with open ground between them
    if (distanceToPath(x, z) < 2.4) continue;
    if (Math.abs(x - POND.x) < 26 && shoreDistance(x, z) < 2) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 8.5)) continue;
    spots.push({
      x,
      z,
      scale: 0.6 + rnd() * 0.65,
      turn: rnd() * Math.PI * 2,
      variant: Math.floor(rnd() * TREE_VARIANTS),
    });
  }
  return spots;
}
