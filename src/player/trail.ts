import { Vector4 } from 'three';

export const TRAIL_LENGTH = 8;
const SPACING = 0.42;
const RECOVERY = 0.55;

/**
 * Where the visitor has pushed the grass aside. Slot 0 is the body; the rest are footprints that
 * spring back. Each point is (x, z, strength, radius) and is read directly by the grass shader.
 */
export class Trail {
  readonly points: Vector4[] = Array.from(
    { length: TRAIL_LENGTH },
    () => new Vector4(0, 0, 0, 0.8),
  );
  private next = 1;
  private lastX = Infinity;
  private lastZ = Infinity;

  update(x: number, z: number, crouch: number, dt: number): void {
    this.points[0]!.set(x, z, 0.75 + 0.1 * crouch, 0.85 - 0.15 * crouch);
    for (let i = 1; i < TRAIL_LENGTH; i++) {
      const p = this.points[i]!;
      p.z = Math.max(0, p.z - RECOVERY * dt);
    }
    if (Math.hypot(x - this.lastX, z - this.lastZ) < SPACING) return;
    this.points[this.next]!.set(x, z, 0.8, 0.6);
    this.next = this.next === TRAIL_LENGTH - 1 ? 1 : this.next + 1;
    this.lastX = x;
    this.lastZ = z;
  }
}
