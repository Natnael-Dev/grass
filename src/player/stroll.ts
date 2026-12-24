import { damp } from '../core/math';
import { PATH_LENGTH, pathAt, type PathPoint } from '../world/landscape';
import type { Intent, Player } from './player';

const LOOK_AHEAD = 5;

/** Walks the footpath by itself until the visitor takes over. */
export class Stroll {
  private t = LOOK_AHEAD / PATH_LENGTH;
  private time = 0;
  private readonly target: PathPoint = { x: 0, z: 0 };
  private readonly intent: Intent = { forward: 0.62, strafe: 0, run: false, crouch: false };

  update(dt: number, player: Player): Intent {
    this.time += dt;
    pathAt(this.t, this.target);
    let dx = this.target.x - player.x;
    let dz = this.target.z - player.z;
    for (let i = 0; i < 40 && Math.hypot(dx, dz) < LOOK_AHEAD; i++) {
      this.t += 0.1 / PATH_LENGTH;
      pathAt(this.t, this.target);
      dx = this.target.x - player.x;
      dz = this.target.z - player.z;
    }
    const wander = Math.sin(this.time * 0.23) * 0.16 + Math.sin(this.time * 0.11 + 1) * 0.1;
    const off = Math.atan2(-dx, -dz) + wander - player.yaw;
    const yaw = Math.atan2(Math.sin(off), Math.cos(off)) * damp(0.9, dt);
    const pitch = (-0.03 + Math.sin(this.time * 0.17) * 0.05 - player.pitch) * damp(0.8, dt);
    player.turn(yaw, pitch);
    return this.intent;
  }
}
