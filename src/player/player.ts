import { clamp, damp, lerp, smoothstep } from '../core/math';
import {
  POND,
  shoreDistance,
  TRUNK_RADIUS,
  WALK_RADIUS,
  walkHeight,
  type TreeSpot,
} from '../world/landscape';

export interface Intent {
  /** -1..1, positive is ahead. */
  forward: number;
  /** -1..1, positive is right. */
  strafe: number;
  run: boolean;
  crouch: boolean;
}

const WALK = 2.3;
const RUN = 4.9;
const CREEP = 1.15;
const STANDING_EYE = 1.62;
const CROUCHED_EYE = 0.36;
const LYING_EYE = 0.2;
const WADE = 0.28;
const MAX_PITCH = 1.35;
const STRIDE = 0.78;

/** A person walking on the terrain. Pure state and maths, no rendering. */
export class Player {
  x = 0;
  z = 30;
  yaw = 0;
  pitch = 0;
  /** 0 standing, 1 down in the grass. */
  crouch = 0;
  /** Wants to be flat on their back. Walking gets them up again. */
  lying = false;
  /** 0 up, 1 flat in the grass. */
  lie = 0;
  speed = 0;
  /** Eye position in the world, including crouch and head bob. */
  eyeY = 0;
  sway = 0;
  headBob = true;
  /** Count of footfalls so far. */
  steps = 0;
  private vx = 0;
  private vz = 0;
  private walked = 0;
  private ground: number;

  constructor(
    private readonly trees: readonly TreeSpot[],
    private readonly obstacles: readonly { x: number; z: number; r: number }[] = [],
  ) {
    this.ground = walkHeight(this.x, this.z);
    this.eyeY = this.ground + STANDING_EYE;
  }

  place(x: number, z: number, yaw: number, pitch: number, crouch = 0): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    this.crouch = crouch;
    this.vx = this.vz = this.speed = this.sway = 0;
    this.lying = false;
    this.lie = 0;
    this.ground = walkHeight(x, z);
    this.eyeY = this.ground + lerp(STANDING_EYE, CROUCHED_EYE, crouch);
  }

  turn(yaw: number, pitch: number): void {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, -MAX_PITCH, MAX_PITCH);
  }

  /** Carried by something else, such as a bench or a swing. */
  ride(x: number, eyeY: number, z: number): void {
    this.x = x;
    this.z = z;
    this.eyeY = eyeY;
    this.vx = this.vz = this.speed = this.sway = this.crouch = this.lie = 0;
    this.lying = false;
    this.ground = eyeY - STANDING_EYE;
  }

  update(dt: number, intent: Intent): void {
    if (this.lying && (intent.forward || intent.strafe)) this.lying = false;
    this.lie += ((this.lying ? 1 : 0) - this.lie) * damp(3.2, dt);
    // Settle with the sky in view, then leave the head free.
    if (this.lying && this.lie < 0.97) this.pitch += (0.85 - this.pitch) * damp(4.5, dt);
    this.crouch += ((intent.crouch ? 1 : 0) - this.crouch) * damp(5, dt);

    // Diagonals are no faster than straight lines.
    const scale = 1 / Math.max(1, Math.hypot(intent.forward, intent.strafe));
    const top = lerp(intent.run ? RUN : WALK, CREEP, this.crouch);
    const f = intent.forward * scale * top;
    const s = intent.strafe * scale * top;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const grip = damp(f || s ? 6 : 8, dt);
    this.vx += (-sin * f + cos * s - this.vx) * grip;
    this.vz += (-cos * f - sin * s - this.vz) * grip;

    const { x, z } = this;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.collide();
    this.keepDry(x, z);
    this.speed = Math.hypot(this.vx, this.vz);

    const before = Math.floor(this.walked / STRIDE);
    this.walked += this.speed * dt;
    this.steps += Math.floor(this.walked / STRIDE) - before;

    // Ease over bumps instead of tracking every centimetre.
    this.ground += (walkHeight(this.x, this.z) - this.ground) * damp(14, dt);
    const stride = (this.walked / STRIDE) * Math.PI;
    const effort = this.headBob ? smoothstep(0.2, 2, this.speed) : 0;
    this.sway = Math.cos(stride) * 0.018 * effort;
    this.eyeY =
      this.ground +
      lerp(lerp(STANDING_EYE, CROUCHED_EYE, this.crouch), LYING_EYE, this.lie) +
      (Math.abs(Math.sin(stride)) - 0.5) * 0.045 * effort;
  }

  /** Wading in up to the ankles is fine; deeper water turns the walker along the shore. */
  private keepDry(x: number, z: number): void {
    if (walkHeight(this.x, this.z) > POND.level - WADE) return;
    if (Math.abs(this.x - POND.x) > 34 || Math.abs(this.z - POND.z) > 20) return;
    const e = 0.3;
    const gx = shoreDistance(x + e, z) - shoreDistance(x - e, z);
    const gz = shoreDistance(x, z + e) - shoreDistance(x, z - e);
    const len = Math.hypot(gx, gz) || 1;
    this.x = x;
    this.z = z;
    this.slide(gx / len, gz / len);
  }

  private collide(): void {
    for (const o of this.obstacles) this.push(o.x, o.z, o.r + 0.2);
    for (const t of this.trees) this.push(t.x, t.z, TRUNK_RADIUS * t.scale + 0.22);
    const r = Math.hypot(this.x, this.z);
    if (r > WALK_RADIUS) {
      const nx = -this.x / r;
      const nz = -this.z / r;
      this.x = -nx * WALK_RADIUS;
      this.z = -nz * WALK_RADIUS;
      this.slide(nx, nz);
    }
  }

  private push(x: number, z: number, min: number): void {
    const dx = this.x - x;
    const dz = this.z - z;
    if (Math.abs(dx) >= min || Math.abs(dz) >= min) return;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    const nx = d > 1e-4 ? dx / d : 1;
    const nz = d > 1e-4 ? dz / d : 0;
    this.x = x + nx * min;
    this.z = z + nz * min;
    this.slide(nx, nz);
  }

  /** Removes the part of the velocity that points into a surface. */
  private slide(nx: number, nz: number): void {
    const into = Math.min(0, this.vx * nx + this.vz * nz);
    this.vx -= into * nx;
    this.vz -= into * nz;
  }
}
