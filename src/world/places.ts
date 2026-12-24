import { DoubleSide, Group, Matrix4, Mesh, Vector3 } from 'three';
import { noise2 } from '../core/noise';
import { mulberry32 } from '../core/random';
import { Shape, type Vec } from '../core/shape';
import {
  bareAt,
  BENCH,
  BRIDGE,
  BRIDGE_HALF,
  deckHeight,
  distanceToPath,
  heightAt,
  pathAt,
  POND,
  shoreDistance,
  SWING,
  type Field,
  type TreeSpot,
} from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/solid.frag.glsl?raw';
import vertexShader from './shaders/solid.vert.glsl?raw';

/** Something round the visitor walks around rather than through. */
export interface Obstacle {
  x: number;
  z: number;
  r: number;
}

const WOOD: Vec = [0.115, 0.09, 0.066];
const PALE: Vec = [0.135, 0.115, 0.088];
const ROPE: Vec = [0.24, 0.18, 0.1];

function rock(s: Shape, x: number, z: number, r: number, seed: number): void {
  const y = heightAt(x, z) - r * 0.18;
  const flat = 0.55 + 0.25 * Math.sin(seed * 3);
  const n = r > 0.35 ? 18 : 10;
  const tone = 0.085 + 0.05 * Math.abs(Math.sin(seed * 7));
  s.paint([tone * 1.05, tone, tone * 0.9], 0.75).surface(n, n >> 1, (u, v) => {
    const a = -u * Math.PI * 2;
    const b = (v - 0.5) * Math.PI;
    const d: Vec = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
    const lump = noise2(d[0] * 1.3 + seed, d[1] * 1.3 + d[2] * 1.1, 30) * 0.75;
    const chip = noise2(d[0] * 3.4 - d[1] * 2, d[2] * 3.4 + seed, 31) * 0.28;
    const k = r * (1 + lump + chip);
    return [x + d[0] * k * 1.15, y + d[1] * k * flat, z + d[2] * k];
  });
}

function log(s: Shape, x: number, z: number, turn: number, length: number, r: number): Obstacle[] {
  const at = (k: number): Vec => {
    const px = x + Math.cos(turn) * length * (k - 0.5);
    const pz = z + Math.sin(turn) * length * (k - 0.5);
    return [px, heightAt(px, pz) + r * 0.72, pz];
  };
  const [a, b] = [at(0), at(1)];
  const line = [0, 0.25, 0.5, 0.75, 1].map(
    (k): Vec => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k],
  );
  s.paint([0.085, 0.052, 0.03], 1).tube(line, (v) => r * (1 - 0.14 * v), 11);
  for (const [c, k] of [
    [a, 1],
    [b, 0.86],
  ] as const) {
    s.paint(PALE, 0).surface(
      11,
      4,
      (u, v) => {
        const w = u * Math.PI * 2;
        const q = r * k * v;
        return [
          c[0] - Math.sin(turn) * Math.cos(w) * q,
          c[1] + Math.sin(w) * q,
          c[2] + Math.cos(turn) * Math.cos(w) * q,
        ];
      },
      (_, v) => {
        const g = 0.75 + 0.35 * Math.cos(v * 20);
        return [0.2 * g, 0.14 * g, 0.08 * g];
      },
    );
  }
  s.paint([0.08, 0.05, 0.03], 1).tube(
    [line[1]!, [line[1]![0] + 0.12, line[1]![1] + r * 1.9, line[1]![2] + 0.1]],
    (v) => r * 0.24 * (1 - v * 0.5),
    6,
  );
  return Array.from(
    { length: Math.ceil(length / 0.35) + 1 },
    (_, i, all = Math.ceil(length / 0.35)) => {
      const p = at(i / all);
      return { x: p[0], z: p[2], r };
    },
  );
}

/** Posts and split rails that follow the path for a while. */
function fence(
  s: Shape,
  from: number,
  to: number,
  side: number,
  trees: readonly TreeSpot[],
): Obstacle[] {
  const posts: Vec[] = [];
  const out: Obstacle[] = [];
  const rnd = mulberry32(Math.round(from * 1000));
  for (let t = from; t < to; t += 0.0002) {
    const p = pathAt(t);
    const q = pathAt(t + 0.0005);
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const x = p.x - ((q.z - p.z) / len) * side;
    const z = p.z + ((q.x - p.x) / len) * side;
    const last = posts[posts.length - 1];
    if (last && Math.hypot(x - last[0], z - last[2]) < 2.3) continue;
    posts.push([x, heightAt(x, z), z]);
  }
  posts.forEach((p, i) => {
    if (trees.some((t) => Math.hypot(t.x - p[0], t.z - p[2]) < 1.2)) return;
    const tilt = (rnd() - 0.5) * 0.12;
    s.paint(WOOD).tube(
      [
        [p[0], p[1] - 0.3, p[2]],
        [p[0] + tilt, p[1] + 1.02, p[2] + tilt * 0.6],
      ],
      () => 0.062,
      6,
    );
    s.paint(PALE).ball([p[0] + tilt, p[1] + 1.02, p[2] + tilt * 0.6], [0.062, 0.025, 0.062], 6, 3);
    out.push({ x: p[0], z: p[2], r: 0.07 });
    const q = posts[i + 1];
    if (!q) return;
    for (const h of [0.42, 0.82]) {
      const sag = (rnd() - 0.5) * 0.09;
      s.paint(rnd() > 0.5 ? WOOD : PALE).tube(
        [
          [p[0], p[1] + h, p[2]],
          [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + h + sag * 0.5 - 0.02, (p[2] + q[2]) / 2],
          [q[0], q[1] + h + sag, q[2]],
        ],
        (v) => 0.036 + 0.008 * Math.sin(v * 9 + i),
        5,
      );
    }
    for (let k = 1; k < 7; k++)
      out.push({ x: p[0] + ((q[0] - p[0]) * k) / 7, z: p[2] + ((q[2] - p[2]) * k) / 7, r: 0.05 });
  });
  return out;
}

function bridge(s: Shape): void {
  const one = new Shape();
  const { length, width } = BRIDGE_HALF;
  const n = Math.floor((length * 2) / 0.172);
  const rnd = mulberry32(4);
  for (let i = 0; i < n; i++) {
    const at = -length + (i + 0.5) * ((length * 2) / n);
    const tone = 0.75 + rnd() * 0.5;
    one.paint([PALE[0] * tone, PALE[1] * tone, PALE[2] * tone]);
    one.box([(rnd() - 0.5) * 0.05, deckHeight(at) - 0.025, at], [width, 0.025, 0.078]);
  }
  for (const x of [-1, 1]) {
    const arc = (lift: number): Vec[] =>
      [-1, -0.6, -0.2, 0.2, 0.6, 1].map((k) => [
        x * (width - 0.05),
        deckHeight(k * length) + lift,
        k * length,
      ]);
    one.paint(WOOD).tube(arc(-0.13), () => 0.085, 6);
    one.tube(arc(0.92), () => 0.036, 6);
    one.tube(arc(0.5), () => 0.024, 5);
    for (const k of [-0.95, -0.32, 0.32, 0.95]) {
      const y = deckHeight(k * length);
      one.tube(
        [
          [x * (width - 0.05), y - 1.1, k * length],
          [x * (width - 0.05), y + 0.98, k * length],
        ],
        () => 0.045,
        6,
      );
    }
  }
  s.add(
    one,
    new Matrix4()
      .makeRotationY(Math.atan2(BRIDGE.dx, BRIDGE.dz))
      .setPosition(BRIDGE.x, 0, BRIDGE.z),
  );
}

function bench(s: Shape): void {
  const one = new Shape().paint(PALE);
  for (const z of [-0.16, 0, 0.16]) one.box([0, 0.43, z], [0.78, 0.02, 0.07]);
  for (const y of [0.66, 0.83]) one.box([0, y, 0.25 + (y - 0.43) * 0.22], [0.78, 0.065, 0.016]);
  one.paint(WOOD);
  for (const x of [-0.62, 0.62]) {
    one.box([x, 0.18, -0.16], [0.035, 0.24, 0.035]);
    one.tube(
      [
        [x, -0.08, 0.2],
        [x, 0.43, 0.22],
        [x, 0.93, 0.35],
      ],
      () => 0.035,
      5,
    );
    one.box([x, 0.39, 0.02], [0.03, 0.025, 0.2]);
  }
  s.add(
    one,
    new Matrix4()
      .makeRotationY(BENCH.yaw)
      .setPosition(BENCH.x, heightAt(BENCH.x, BENCH.z), BENCH.z),
  );
}

export class Places {
  readonly group = new Group();
  readonly obstacles: Obstacle[] = [];
  /** Turns about its own top; the ride sets its matrix. */
  readonly swing: Mesh;

  constructor(shared: WorldUniforms, field: Field, trees: readonly TreeSpot[]) {
    const wood = new Shape();
    const mossy = new Shape();
    const rnd = mulberry32(71);

    this.obstacles.push(
      ...fence(wood, 0.9, 0.984, 1.7, trees),
      ...fence(wood, 0.088, 0.142, -1.8, trees),
      ...fence(wood, 0.36, 0.44, 1.8, trees),
    );
    bridge(wood);
    bench(wood);
    this.obstacles.push({ x: BENCH.x, z: BENCH.z, r: 0.42 });

    const base = heightAt(SWING.x, SWING.z);
    const tree = trees[0]!;
    const top = base + SWING.top;
    wood.paint([0.075, 0.042, 0.027]).tube(
      [
        [tree.x, top - 0.3, tree.z],
        [(tree.x + SWING.x) / 2, top - 0.08, (tree.z + SWING.z) / 2],
        [SWING.x, top + 0.05, SWING.z],
        [SWING.x + 0.75, top + 0.2, SWING.z + 0.3],
      ],
      (v) => 0.085 * (1 - v * 0.6),
      8,
    );

    for (let i = 0, tries = 0; i < 46 && tries < 4000; tries++) {
      const shore = i < 13;
      const x = shore ? POND.x + (rnd() * 2 - 1) * 14 : (rnd() * 2 - 1) * 105;
      const z = shore ? POND.z + (rnd() * 2 - 1) * 9 : (rnd() * 2 - 1) * 105;
      const d = shoreDistance(x, z);
      if (shore ? Math.abs(d) > 0.45 : d < 2) continue;
      if (distanceToPath(x, z) < 1.5 || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.1))
        continue;
      if (!shore && bareAt(field, x, z) > 0.8) continue;
      const r = 0.16 + rnd() ** 2 * (shore ? 0.42 : 0.75);
      rock(mossy, x, z, r, i + 1);
      if (r > 0.3) this.obstacles.push({ x, z, r });
      i++;
    }
    this.obstacles.push(
      ...log(mossy, -12.4, 17.5, 0.5, 2.7, 0.21),
      ...log(mossy, -29.5, -24.5, 2.2, 3.4, 0.27),
      ...log(mossy, 12, -31, 1.1, 2.6, 0.2),
      ...log(mossy, -37, 44, 0.2, 3.1, 0.25),
    );

    const solid = (defines: Record<string, string | number>): ReturnType<typeof worldMaterial> =>
      worldMaterial(shared, { vertexShader, fragmentShader, side: DoubleSide, defines });
    const woodMaterial = solid({ GRAIN: '1.7' });
    const add = (shape: Shape, material: typeof woodMaterial): Mesh => {
      const mesh = new Mesh(shape.build(), material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    add(wood, woodMaterial);
    add(mossy, solid({ GRAIN: '0.5', MOSS: 1 }));

    const seat = new Shape().paint(ROPE);
    for (const x of [-0.27, 0.27])
      seat.tube(
        [
          [x, 0.06, 0],
          [x, -SWING.rope, 0],
        ],
        () => 0.012,
        5,
      );
    seat.paint(PALE).box([0, -SWING.rope, 0], [0.33, 0.02, 0.125]);
    this.swing = add(seat, solid({}));
    this.swing.matrixAutoUpdate = false;
    this.pose(0);
  }

  /** Swings the seat to an angle in radians. */
  pose(angle: number): void {
    this.swing.matrix.makeRotationX(angle);
    this.swing.matrix.setPosition(SWING.x, heightAt(SWING.x, SWING.z) + SWING.top, SWING.z);
    this.swing.matrixWorldNeedsUpdate = true;
  }

  /** Where the seat is at an angle. */
  seatAt(angle: number, out: Vector3): Vector3 {
    const y = heightAt(SWING.x, SWING.z) + SWING.top;
    return out.set(
      SWING.x,
      y - Math.cos(angle) * SWING.rope,
      SWING.z - Math.sin(angle) * SWING.rope,
    );
  }
}
