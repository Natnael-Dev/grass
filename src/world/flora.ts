import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Vector2,
  Vector4,
  type BufferGeometry,
} from 'three';
import { noise2 } from '../core/noise';
import { mulberry32 } from '../core/random';
import { TRAIL_LENGTH, type Trail } from '../player/trail';
import {
  bareAt,
  distanceToPath,
  heightAt,
  POND,
  shoreDistance,
  type Field,
  type TreeSpot,
} from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import bloomFragment from './shaders/bloom.frag.glsl?raw';
import bloomVertex from './shaders/bloom.vert.glsl?raw';
import fragmentShader from './shaders/solid.frag.glsl?raw';
import vertexShader from './shaders/solid.vert.glsl?raw';
import { SPECIES, type Species, type SpeciesId } from './species';
import { collectTiles, type View } from './tiles';

const CELL = 8;
const HALF = 128;
const SIDE = (HALF * 2) / CELL;
const BLOOM_REACH = 62;
const STRIDE = 4;
const MOVE_SLACK = 0.45;
const TURN_SLACK = Math.cos(0.045);
const kinds: readonly Species[] = SPECIES;
const blooms = kinds.filter((k) => k.bloom);

export interface Plant {
  species: number;
  /** Offset of this plant in its species' data. */
  at: number;
  x: number;
  z: number;
  scale: number;
}

/** All plants of one kind, sorted by cell so that only nearby cells need looking at. */
interface Bed {
  data: Float32Array;
  /** First plant of every cell, plus one closing entry. */
  start: Uint32Array;
}

const cellOf = (x: number, z: number): number =>
  Math.floor((z + HALF) / CELL) * SIDE + Math.floor((x + HALF) / CELL);

function sortIntoCells(spots: readonly number[]): Bed {
  const count = spots.length / STRIDE;
  const start = new Uint32Array(SIDE * SIDE + 1);
  for (let i = 0; i < count; i++) start[cellOf(spots[i * STRIDE]!, spots[i * STRIDE + 1]!) + 1]!++;
  for (let i = 1; i < start.length; i++) start[i]! += start[i - 1]!;
  const next = start.slice();
  const data = new Float32Array(spots.length);
  for (let i = 0; i < count; i++) {
    const to = next[cellOf(spots[i * STRIDE]!, spots[i * STRIDE + 1]!)]!++;
    for (let k = 0; k < STRIDE; k++) data[to * STRIDE + k] = spots[i * STRIDE + k]!;
  }
  return { data, start };
}

/** Decides where everything grows. Deterministic, like the rest of the meadow. */
export function plantBeds(field: Field, trees: readonly TreeSpot[]): Bed[] {
  const rnd = mulberry32(515);
  const beds: Record<SpeciesId, number[]> = Object.fromEntries(
    SPECIES.map((s) => [s.id, []]),
  ) as unknown as Record<SpeciesId, number[]>;
  const put = (id: SpeciesId, x: number, z: number, low = 0.95, high = 1.45): void => {
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF - 0.01) {
      beds[id].push(x, z, low + rnd() * (high - low), rnd());
    }
  };
  /** Drifts: dense in the middle, thinning out, with bare gaps between them. */
  const drift = (id: SpeciesId, tries: number, seed: number, size: number, cut: number): void => {
    for (let i = 0; i < tries; i++) {
      const x = (rnd() * 2 - 1) * 120;
      const z = (rnd() * 2 - 1) * 120;
      if (noise2(x / size, z / size, seed) + (rnd() - 0.5) * 0.22 < cut) continue;
      if (bareAt(field, x, z) > 0.25) continue;
      put(id, x, z);
    }
  };
  drift('daisy', 66000, 41, 15, 0.16);
  drift('poppy', 36000, 42, 19, 0.18);
  drift('buttercup', 24000, 43, 13, 0.18);
  drift('cornflower', 30000, 44, 16, 0.18);
  drift('dandelion', 7000, 45, 12, 0.14);
  drift('clover', 22000, 46, 9, 0.16);
  drift('seedgrass', 26000, 47, 14, 0.16);
  // The opening view should already show what the meadow holds.
  for (let i = 0; i < 260; i++) {
    const a = rnd() * 6.283;
    const r = Math.sqrt(rnd()) * 5.5;
    const [id, cx, cz] = (
      [
        ['poppy', -7, 24],
        ['daisy', 0.5, 22],
        ['cornflower', -2, 14],
        ['buttercup', -10, 17],
      ] as const
    )[i % 4]!;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (bareAt(field, x, z) < 0.25) put(id, x, z);
  }
  for (const t of trees) {
    for (let i = 0; i < 34; i++) {
      const a = rnd() * 6.283;
      const near = 0.55 * t.scale;
      const r = near + rnd() * 4.5;
      const x = t.x + Math.cos(a) * r;
      const z = t.z + Math.sin(a) * r;
      if (heightAt(x, z) < POND.level + 0.2) continue;
      if (i < 6 && r > 1 && bareAt(field, x, z) < 0.4) put('fern', x, z, 0.8, 1.5);
      else if (i < 9)
        put('mushroom', t.x + Math.cos(a) * near * 1.35, t.z + Math.sin(a) * near * 1.35, 0.7, 1.4);
      else put('litter', x, z);
    }
  }
  for (let i = 0; i < 9000; i++) {
    const x = (rnd() * 2 - 1) * 90;
    const z = (rnd() * 2 - 1) * 90;
    if (bareAt(field, x, z) > 0.6 && rnd() < 0.35) put('litter', x, z);
  }
  for (let i = 0; i < 5200; i++) {
    const x = POND.x - 6 + (rnd() * 2 - 1) * 20;
    const z = POND.z + (rnd() * 2 - 1) * 10;
    const d = shoreDistance(x, z);
    const patch = noise2(x / 3.5, z / 3.5, 48);
    if (d > -0.9 && d < 0.35 && patch > 0.08 && distanceToPath(x, z) > 1.7) {
      if (rnd() < 0.55) put('reeds', x, z, 0.7, 1.15);
    } else if (d < -1.7 && patch > 0.24 && rnd() < 0.16) put('lily', x, z, 0.8, 1.2);
  }
  return SPECIES.map((s) => sortIntoCells(beds[s.id]));
}

interface Layer {
  geometry: InstancedBufferGeometry;
  spots: InstancedBufferAttribute;
  mesh: Mesh;
  reach: number;
}

function instanced(geometry: BufferGeometry, capacity: number): Omit<Layer, 'mesh' | 'reach'> {
  const g = geometry as InstancedBufferGeometry;
  const spots = new InstancedBufferAttribute(new Float32Array(capacity * STRIDE), STRIDE);
  spots.setUsage(DynamicDrawUsage);
  g.setAttribute('iSpot', spots);
  g.instanceCount = 0;
  return { geometry: g, spots };
}

/** Flowers, ferns, mushrooms, reeds: full models close by, dabs of colour across the field. */
export class Flora {
  readonly group = new Group();
  readonly beds: Bed[];
  private readonly near: Layer[] = [];
  private readonly far: Layer;
  private readonly kind: InstancedBufferAttribute;
  private readonly cells = new Float32Array(2 * 400);
  private readonly pixel = { value: 0.001 };
  private readonly last: View = { x: 1e9, z: 0, forwardX: 0, forwardZ: 0, half: 0, pixel: 0 };
  private stale = true;

  constructor(shared: WorldUniforms, field: Field, trees: readonly TreeSpot[], trail: Trail) {
    this.beds = plantBeds(field, trees);
    kinds.forEach((k) => {
      const parts = instanced(
        k.shape().build(new InstancedBufferGeometry()),
        k.reach > 20 ? 700 : 900,
      );
      const material = worldMaterial(shared, {
        vertexShader,
        fragmentShader,
        side: DoubleSide,
        defines: {
          PLANT: 1,
          TRAIL: TRAIL_LENGTH,
          PLANT_LEVEL: k.id === 'lily' ? POND.level.toFixed(3) : 'fieldAt(xz).x',
        },
        uniforms: {
          uReach: { value: new Vector2(k.reach, k.bloom ? 1 : 0) },
          uTrail: { value: trail.points },
        },
      });
      this.near.push({ ...parts, mesh: this.add(parts.geometry, material), reach: k.reach });
    });

    const g = new InstancedBufferGeometry();
    const dab = [0, 1, 1, -0.87, 0.5, 1, -0.87, -0.5, 1, 0, -1, 1, 0.87, -0.5, 1, 0.87, 0.5, 1];
    g.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([...dab, -1, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
    );
    g.setIndex([0, 1, 5, 1, 2, 4, 1, 4, 5, 2, 3, 4, 6, 7, 8]);
    const parts = instanced(g, 9000);
    this.kind = new InstancedBufferAttribute(new Float32Array(9000), 1);
    this.kind.setUsage(DynamicDrawUsage);
    g.setAttribute('iKind', this.kind);
    const material = worldMaterial(shared, {
      vertexShader: bloomVertex,
      fragmentShader: bloomFragment,
      side: DoubleSide,
      defines: { KINDS: blooms.length },
      uniforms: {
        uKinds: { value: blooms.map((k) => new Vector4(...k.bloom!, k.height)) },
        uHeads: { value: blooms.map((k) => new Vector4(k.reach, k.head * 1.15, 0, 0)) },
        uReach: { value: BLOOM_REACH },
        uPixel: this.pixel,
      },
    });
    this.far = { ...parts, mesh: this.add(g, material), reach: BLOOM_REACH };
  }

  private add(geometry: BufferGeometry, material: ReturnType<typeof worldMaterial>): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    return mesh;
  }

  update(view: View): void {
    this.pixel.value = view.pixel;
    // The selection has some slack, so it only needs renewing after a real move or turn.
    const { last } = this;
    const turned = view.forwardX * last.forwardX + view.forwardZ * last.forwardZ < TURN_SLACK;
    const moved = Math.hypot(view.x - last.x, view.z - last.z) > MOVE_SLACK;
    if (!this.stale && !turned && !moved && Math.abs(view.half - last.half) < 0.02) return;
    this.stale = false;
    Object.assign(last, view);
    this.choose({ ...view, half: Math.min(Math.PI, view.half + 0.08) });
  }

  private choose(view: View): void {
    this.near.forEach((layer, k) => {
      this.show(layer, this.fill(layer, k, 0, view));
    });
    let count = 0;
    kinds.forEach((k, i) => {
      if (!k.bloom) return;
      const from = count;
      count = this.fill(this.far, i, count, view);
      (this.kind.array as Float32Array).fill(blooms.indexOf(k), from, count);
    });
    this.show(this.far, count);
    if (!count) return;
    this.kind.clearUpdateRanges();
    this.kind.addUpdateRange(0, count);
    this.kind.needsUpdate = true;
  }

  /** Copies the visible plants of one bed behind the first `count` instances. */
  private fill(layer: Layer, kind: number, count: number, view: View): number {
    const { data, start } = this.beds[kind]!;
    const out = layer.spots.array as Float32Array;
    const capacity = out.length / STRIDE;
    const far = layer.reach * 1.12 + MOVE_SLACK;
    // Dabs of colour start where the kind's full model ends.
    const near = layer === this.far ? kinds[kind]!.reach * 0.8 : 0;
    const edge = view.half < Math.PI / 2 ? Math.cos(view.half) : -1;
    const band = { tile: CELL, near: 0, far };
    const n = collectTiles(
      band,
      view.x,
      view.z,
      view.forwardX,
      view.forwardZ,
      view.half,
      this.cells,
    );
    for (let i = 0; i < n; i++) {
      const cx = Math.round((this.cells[i * 2]! + HALF) / CELL);
      const cz = Math.round((this.cells[i * 2 + 1]! + HALF) / CELL);
      if (cx < 0 || cz < 0 || cx >= SIDE || cz >= SIDE) continue;
      const a = start[cz * SIDE + cx]!;
      const b = start[cz * SIDE + cx + 1]!;
      for (let k = a; k < b && count < capacity; k++) {
        const from = k * STRIDE;
        const dx = data[from]! - view.x;
        const dz = data[from + 1]! - view.z;
        const d = Math.hypot(dx, dz);
        // The shader decides exactly; this only drops what cannot be seen anyway.
        if (d > far || d < near || data[from + 2] === 0) continue;
        if (d > 1.5 && dx * view.forwardX + dz * view.forwardZ < d * edge - 1) continue;
        const to = count++ * STRIDE;
        for (let c = 0; c < STRIDE; c++) out[to + c] = data[from + c]!;
      }
    }
    return count;
  }

  private show(layer: Layer, count: number): void {
    layer.geometry.instanceCount = count;
    layer.mesh.visible = count > 0;
    if (!count) return; // WebGL reads an empty range as "all of it"
    layer.spots.clearUpdateRanges();
    layer.spots.addUpdateRange(0, count * STRIDE);
    layer.spots.needsUpdate = true;
  }

  /** The closest standing plant within `radius`, optionally only some kinds. */
  nearest(x: number, z: number, radius: number, wanted?: (kind: number) => boolean): Plant | null {
    let best: Plant | null = null;
    let least = radius;
    const c0 = Math.max(0, Math.floor((x - radius + HALF) / CELL));
    const c1 = Math.min(SIDE - 1, Math.floor((x + radius + HALF) / CELL));
    const r0 = Math.max(0, Math.floor((z - radius + HALF) / CELL));
    const r1 = Math.min(SIDE - 1, Math.floor((z + radius + HALF) / CELL));
    this.beds.forEach(({ data, start }, species) => {
      if (wanted && !wanted(species)) return;
      for (let r = r0; r <= r1; r++) {
        for (let i = start[r * SIDE + c0]!; i < start[r * SIDE + c1 + 1]!; i++) {
          const at = i * STRIDE;
          const d = Math.hypot(data[at]! - x, data[at + 1]! - z);
          if (d >= least || data[at + 2]! <= 0) continue;
          least = d;
          best = { species, at, x: data[at]!, z: data[at + 1]!, scale: data[at + 2]! };
        }
      }
    });
    return best;
  }

  /** A random flower within reach of a point, for butterflies and bees. */
  someBloom(x: number, z: number, radius: number): Plant | null {
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * 6.283;
      const r = Math.sqrt(Math.random()) * radius;
      const found = this.nearest(
        x + Math.cos(a) * r,
        z + Math.sin(a) * r,
        3,
        (k) => !!kinds[k]!.bloom,
      );
      if (found) return found;
    }
    return null;
  }

  /** Seeds gone: only the bare stem of a dandelion stays. */
  blow(plant: Plant): void {
    this.beds[plant.species]!.data[plant.at + 2]! *= -1;
    this.stale = true;
  }

  pick(plant: Plant): void {
    this.beds[plant.species]!.data[plant.at + 2] = 0;
    this.stale = true;
  }
}
