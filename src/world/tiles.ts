import { Vector3, type PerspectiveCamera } from 'three';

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
