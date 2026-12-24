import { describe, expect, it } from 'vitest';
import { Player, type Intent } from '../../src/player/player';
import { Stroll } from '../../src/player/stroll';
import { Trail } from '../../src/player/trail';
import { distanceToPath, heightAt, TRUNK_RADIUS, WALK_RADIUS } from '../../src/world/landscape';

const still: Intent = { forward: 0, strafe: 0, run: false, crouch: false };
const walk = (player: Player, intent: Partial<Intent>, seconds: number, dt = 1 / 60): void => {
  for (let t = 0; t < seconds; t += dt) player.update(dt, { ...still, ...intent });
};

describe('Player', () => {
  it('walks the way it faces and follows the ground', () => {
    const p = new Player([]);
    p.place(0, 0, 0, 0);
    walk(p, { forward: 1 }, 3);
    expect(p.z).toBeLessThan(-5);
    expect(Math.abs(p.x)).toBeLessThan(0.01);
    expect(p.eyeY - heightAt(p.x, p.z)).toBeGreaterThan(1.4);
    expect(p.eyeY - heightAt(p.x, p.z)).toBeLessThan(1.85);
    expect(p.steps).toBeGreaterThan(5);
  });

  it('strafes right when facing north', () => {
    const p = new Player([]);
    p.place(0, 0, 0, 0);
    walk(p, { strafe: 1 }, 1);
    expect(p.x).toBeGreaterThan(1);
  });

  it('is no faster on diagonals, faster running and slower crouched', () => {
    const speed = (intent: Partial<Intent>): number => {
      const p = new Player([]);
      p.place(0, 0, 0, 0);
      walk(p, intent, 2);
      return p.speed;
    };
    const normal = speed({ forward: 1 });
    expect(speed({ forward: 1, strafe: 1 })).toBeCloseTo(normal, 3);
    expect(speed({ forward: 1, run: true })).toBeGreaterThan(normal * 1.8);
    expect(speed({ forward: 1, crouch: true })).toBeLessThan(normal * 0.6);
  });

  it('moves the same distance at 30 and 120 fps', () => {
    const run = (dt: number): number => {
      const p = new Player([]);
      p.place(0, 0, 0, 0);
      walk(p, { forward: 1 }, 2, dt);
      return p.z;
    };
    expect(run(1 / 30)).toBeCloseTo(run(1 / 120), 0);
  });

  it('cannot pass through a trunk or leave the meadow', () => {
    const tree = { x: 0, z: -3, scale: 1, turn: 0, variant: 0 };
    const p = new Player([tree]);
    p.place(0.05, 0, 0, 0);
    for (let i = 0; i < 400; i++) {
      p.update(1 / 60, { ...still, forward: 1, run: true });
      expect(Math.hypot(p.x - tree.x, p.z - tree.z)).toBeGreaterThan(TRUNK_RADIUS);
    }
    walk(p, { forward: 1, run: true }, 60, 1 / 30);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(WALK_RADIUS + 1e-6);
  });

  it('gets down into the grass and limits how far it can look up', () => {
    const p = new Player([]);
    walk(p, { crouch: true }, 2);
    expect(p.eyeY - heightAt(p.x, p.z)).toBeLessThan(0.55);
    p.turn(0, 99);
    expect(p.pitch).toBeLessThan(Math.PI / 2);
  });
});

describe('Stroll', () => {
  it('stays on the path for several minutes', () => {
    const p = new Player([]);
    p.place(0.5, 32, 0.36, 0);
    const stroll = new Stroll();
    let worst = 0;
    let travelled = 0;
    for (let i = 0; i < 30 * 240; i++) {
      const { x, z } = p;
      p.update(1 / 30, stroll.update(1 / 30, p));
      travelled += Math.hypot(p.x - x, p.z - z);
      worst = Math.max(worst, distanceToPath(p.x, p.z));
    }
    expect(travelled).toBeGreaterThan(200);
    expect(worst).toBeLessThan(3.2);
  });
});

describe('Trail', () => {
  it('drops footprints that spring back while the body keeps pressing', () => {
    const trail = new Trail();
    for (let i = 0; i < 10; i++) trail.update(i * 0.5, 0, 0, 1 / 60);
    const pressed = (): number => trail.points.filter((p) => p.z > 0).length;
    expect(pressed()).toBe(trail.points.length);
    for (let i = 0; i < 200; i++) trail.update(4.5, 0, 0, 1 / 60);
    expect(pressed()).toBe(1);
    expect(trail.points[0]!.x).toBe(4.5);
  });
});
