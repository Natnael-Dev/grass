import { Box3, Vector3, type Frustum, type PerspectiveCamera } from 'three';
import { FIELD_HALF, type Field } from './landscape';

/** Tallest blade, which is also how far wind or a walker can lay one across its tile's edge. */
const BLADE = 1.2;

/** Knows how high and low the ground gets inside every tile, to cull against the real view. */
export class TileHeights {
  private readonly first: number;
  private readonly side: number;
  /** Lowest and highest ground of every tile. */
  private readonly range: Float32Array;
  private readonly box = new Box3();

  constructor(
    { size, data }: Field,
    private readonly tile: number,
  ) {
    this.first = Math.floor(-FIELD_HALF / tile);
    this.side = Math.ceil(FIELD_HALF / tile) - this.first;
    this.range = new Float32Array(this.side * this.side * 2);
    for (let k = 0; k < this.range.length; k += 2) {
      this.range[k] = Infinity;
      this.range[k + 1] = -Infinity;
    }
    const cell = (FIELD_HALF * 2) / size;
    const tileOf = (texel: number): number =>
      Math.min(
        this.side - 1,
        Math.max(0, Math.floor((texel * cell - FIELD_HALF) / tile) - this.first),
      );
    // Texels blend into each other, so each also counts for the tile next door.
    const from = Int32Array.from({ length: size }, (_, texel) => tileOf(texel - 0.5));
    const to = Int32Array.from({ length: size }, (_, texel) => tileOf(texel + 1.5));
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const y = data[(j * size + i) * 4]!;
        for (let tj = from[j]!; tj <= to[j]!; tj++) {
          for (let ti = from[i]!; ti <= to[i]!; ti++) {
            const k = (tj * this.side + ti) * 2;
            if (y < this.range[k]!) this.range[k] = y;
            if (y > this.range[k + 1]!) this.range[k + 1] = y;
          }
        }
      }
    }
  }

  /** Keeps only the tiles in sight, in place. Beyond the baked field, where heights are unknown, it keeps all. */
  cull(tiles: Float32Array, count: number, frustum: Frustum): number {
    const { tile, first, side, range, box } = this;
    let kept = 0;
    for (let n = 0; n < count; n++) {
      const x = tiles[n * 2]!;
      const z = tiles[n * 2 + 1]!;
      const i = Math.round(x / tile) - first;
      const j = Math.round(z / tile) - first;
      if (i >= 0 && j >= 0 && i < side && j < side) {
        const k = (j * side + i) * 2;
        box.min.set(x - BLADE, range[k]! - 0.1, z - BLADE);
        box.max.set(x + tile + BLADE, range[k + 1]! + BLADE, z + tile + BLADE);
        if (!frustum.intersectsBox(box)) continue;
      }
      tiles[kept * 2] = x;
      tiles[kept * 2 + 1] = z;
      kept++;
    }
    return kept;
  }
}

/** A band of grass tiles between two distances from the viewer. */
export interface Band {
  tile: number;
  near: number;
  far: number;
}

/**
 * Writes the min-corner of every tile that touches the band and lies in the view wedge.
 * Culling is 2D: a wedge from the eye, widened by the tile's own radius. Allocation free.
 */
export function collectTiles(
  band: Band,
  camX: number,
  camZ: number,
  forwardX: number,
  forwardZ: number,
  halfAngle: number,
  out: Float32Array,
): number {
  const { tile, near, far } = band;
  const pad = tile * Math.SQRT1_2;
  const cull = halfAngle < Math.PI / 2;
  const sin = Math.sin(halfAngle);
  const cos = Math.cos(halfAngle);
  const x0 = Math.floor((camX - far) / tile);
  const x1 = Math.floor((camX + far) / tile);
  const z0 = Math.floor((camZ - far) / tile);
  const z1 = Math.floor((camZ + far) / tile);
  const capacity = out.length / 2;
  let count = 0;
  for (let j = z0; j <= z1; j++) {
    for (let i = x0; i <= x1; i++) {
      const dx = (i + 0.5) * tile - camX;
      const dz = (j + 0.5) * tile - camZ;
      const dist = Math.hypot(dx, dz);
      if (dist > far + pad || dist < near - pad) continue;
      if (cull) {
        const along = dx * forwardX + dz * forwardZ;
        const across = Math.abs(dx * forwardZ - dz * forwardX);
        // Signed distance to the nearer edge of the wedge.
        if (across * cos - along * sin > pad) continue;
      }
      if (count === capacity) return count;
      out[count * 2] = i * tile;
      out[count * 2 + 1] = j * tile;
      count++;
    }
  }
  return count;
}

/** What the camera sees, flattened onto the ground, for culling tiles. */
export interface View {
  x: number;
  z: number;
  forwardX: number;
  forwardZ: number;
  half: number;
  /** World size of a pixel one metre away. */
  pixel: number;
}

const forward = new Vector3();

export function viewOf(camera: PerspectiveCamera, viewportHeight: number, out: View): View {
  const halfV = (camera.fov * Math.PI) / 360;
  camera.getWorldDirection(forward);
  const flat = Math.hypot(forward.x, forward.z);
  // Looking steeply down or up opens the wedge until it covers everything around the feet.
  const tilt = Math.acos(Math.min(1, flat));
  const corner = Math.atan(Math.hypot(camera.aspect, 1) * Math.tan(halfV));
  out.x = camera.position.x;
  out.z = camera.position.z;
  out.forwardX = forward.x / (flat || 1);
  out.forwardZ = forward.z / (flat || 1);
  out.half = tilt + corner >= Math.PI / 2 ? Math.PI : Math.atan(Math.tan(corner) / flat) + 0.06;
  out.pixel = (2 * Math.tan(halfV)) / viewportHeight;
  return out;
}
