import {
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import type { Shape, Vec } from '../core/shape';
import { bee, bird, butterfly, deer, dragonfly, frog, grasshopper, rabbit } from './creatures';
import type { Flora } from './flora';
import {
  bareAt,
  heightAt,
  POND,
  shoreDistance,
  WALK_RADIUS,
  type Field,
  type TreeSpot,
} from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/solid.frag.glsl?raw';
import vertexShader from './shaders/solid.vert.glsl?raw';
import { SPECIES } from './species';

/** What animals notice about the visitor and the weather. */
export interface Senses {
  time: number;
  x: number;
  z: number;
  eyeY: number;
  yaw: number;
  speed: number;
  /** 0 standing, 1 low in the grass. */
  low: number;
  /** Seconds spent without moving. */
  still: number;
  gust: number;
  night: boolean;
  rain: number;
}

export type Cue = 'flush' | 'hop' | 'plop' | 'croak' | 'thump';
export interface Reports {
  /** Something was close enough to recognise. */
  seen(id: string): void;
  cue(cue: Cue, x: number, z: number): void;
  splash(x: number, z: number): void;
}

const matrix = new Matrix4();
const place = new Vector3();
const turn = new Quaternion();
const euler = new Euler(0, 0, 0, 'YXZ');
const size = new Vector3();
const TAU = Math.PI * 2;
const some = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const angleTo = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** One kind of animal: a single draw call with a joint pose per animal. */
class Herd {
  readonly mesh: InstancedMesh;
  private readonly pose: InstancedBufferAttribute;

  constructor(
    shared: WorldUniforms,
    shape: Shape,
    count: number,
    private readonly scale: number,
    tints?: readonly Vec[],
    /** How fine the coat is; leave out for smooth skins and shells. */
    fur?: number,
  ) {
    const geometry = shape.build();
    this.pose = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.pose.setUsage(DynamicDrawUsage);
    geometry.setAttribute('iPose', this.pose);
    if (tints) {
      const data = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) data.set(tints[i % tints.length]!, i * 3);
      geometry.setAttribute('iTint', new InstancedBufferAttribute(data, 3));
    }
    const material = worldMaterial(shared, {
      vertexShader,
      fragmentShader,
      side: DoubleSide,
      defines: {
        ANIMAL: 1,
        ...(tints ? { TINT: 1 } : {}),
        ...(fur ? { FUR: fur.toFixed(1), SHINE: '0.0' } : {}),
      },
    });
    this.mesh = new InstancedMesh(geometry, material, count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
  }

  put(
    i: number,
    x: number,
    y: number,
    z: number,
    heading: number,
    pitch: number,
    roll: number,
    scale: number,
    wing = 0,
    stride = 0,
    reach = 0,
    neck = 0,
  ): void {
    turn.setFromEuler(euler.set(pitch, heading, roll));
    matrix.compose(place.set(x, y, z), turn, size.setScalar(scale * this.scale));
    this.mesh.setMatrixAt(i, matrix);
    this.pose.setXYZW(i, wing, stride, reach, neck);
  }

  commit(visible: boolean): void {
    this.mesh.visible = visible;
    if (!visible) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.pose.needsUpdate = true;
  }
}

interface Flyer {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  tx: number;
  ty: number;
  tz: number;
  heading: number;
  resting: boolean;
  clock: number;
  phase: number;
}
const flyer = (): Flyer => ({
  x: 0,
  y: -99,
  z: 1e4,
  vx: 0,
  vy: 0,
  vz: 0,
  tx: 0,
  ty: 0,
  tz: 0,
  heading: some(0, TAU),
  resting: false,
  clock: 0,
  phase: some(0, 50),
});

interface Grazer {
  x: number;
  z: number;
  tx: number;
  tz: number;
  heading: number;
  speed: number;
  stride: number;
  neck: number;
  clock: number;
  alarm: number;
}

interface GrazerKind {
  herd: Herd;
  all: Grazer[];
  id: string;
  /** Distances at which a walking visitor is noticed, and is too close. */
  wary: number;
  flee: number;
  walk: number;
  run: number;
  step: number;
  neckDown: number;
}

const BUTTERFLIES = 18;
const FLOCK = 16;
const SOARING = 4;
const BEES = 12;
const DRAGONFLIES = 5;
const HOPPERS = 6;
const FROGS = 6;

export class Wildlife {
  readonly group = new Group();
  private readonly butterflies = Array.from({ length: BUTTERFLIES }, flyer);
  private readonly birds = Array.from({ length: FLOCK }, flyer);
  private readonly bees = Array.from({ length: BEES }, flyer);
  private readonly darters = Array.from({ length: DRAGONFLIES }, flyer);
  private readonly hoppers = Array.from({ length: HOPPERS }, flyer);
  private readonly frogs: {
    x: number;
    z: number;
    heading: number;
    jump: number;
    tx: number;
    tz: number;
    away: number;
  }[] = [];
  private readonly herds: Record<
    'butterfly' | 'bird' | 'bee' | 'dragonfly' | 'hopper' | 'frog',
    Herd
  >;
  private readonly grazers: GrazerKind[];
  private readonly flock = { x: 0, z: 0, state: 'gone' as 'gone' | 'down' | 'up', clock: 3 };
  private nextHop = 1;
  private nextCroak = 3;
  /** How loud nearby bees are, 0..1. */
  buzz = 0;

  constructor(
    shared: WorldUniforms,
    private readonly flora: Flora,
    private readonly field: Field,
    private readonly trees: readonly TreeSpot[],
    private readonly report: Reports,
  ) {
    this.herds = {
      butterfly: new Herd(shared, butterfly(), BUTTERFLIES, 1.35, [
        [0.72, 0.2, 0.02],
        [0.12, 0.26, 0.78],
        [0.72, 0.62, 0.07],
        [0.68, 0.68, 0.63],
      ]),
      bird: new Herd(shared, bird(), FLOCK + SOARING, 1, undefined, 16),
      bee: new Herd(shared, bee(), BEES, 1.5),
      dragonfly: new Herd(shared, dragonfly(), DRAGONFLIES, 1.4),
      hopper: new Herd(shared, grasshopper(), HOPPERS, 1.3),
      frog: new Herd(shared, frog(), FROGS, 1.35),
    };
    const graze = (spots: readonly (readonly [number, number])[]): Grazer[] =>
      spots.map(([x, z]) => ({
        x,
        z,
        tx: x,
        tz: z,
        heading: some(0, TAU),
        speed: 0,
        stride: some(0, 6),
        neck: 0,
        clock: some(1, 7),
        alarm: 0,
      }));
    this.grazers = [
      {
        herd: new Herd(shared, deer(), 3, 1, undefined, 2.6),
        all: graze([
          [-44, 4],
          [-47, 7],
          [-41, 9],
        ]),
        id: 'deer',
        wary: 34,
        flee: 20,
        walk: 0.7,
        run: 9,
        step: 2.6,
        neckDown: -1.5,
      },
      {
        herd: new Herd(shared, rabbit(), 5, 1.15, undefined, 9),
        all: graze([
          [7, 14],
          [9, 11],
          [-18, 4],
          [16, -30],
          [-44, -40],
        ]),
        id: 'rabbit',
        wary: 15,
        flee: 8,
        walk: 0.8,
        run: 6.5,
        step: 7,
        neckDown: -0.5,
      },
    ];
    while (this.frogs.length < FROGS) {
      const x = POND.x + some(-13, 12);
      const z = POND.z + some(-9, 9);
      const d = shoreDistance(x, z);
      if (d < 0.35 || d > 0.8) continue;
      // Downhill is where the water is.
      const gx = shoreDistance(x + 0.4, z) - shoreDistance(x - 0.4, z);
      const gz = shoreDistance(x, z + 0.4) - shoreDistance(x, z - 0.4);
      const g = Math.hypot(gx, gz) || 1;
      this.frogs.push({
        x,
        z,
        heading: Math.atan2(-gx, -gz),
        jump: 0,
        tx: x - (gx / g) * 1.6,
        tz: z - (gz / g) * 1.6,
        away: 0,
      });
    }
    for (const h of [...Object.values(this.herds), ...this.grazers.map((g) => g.herd)])
      this.group.add(h.mesh);
  }

  update(dt: number, s: Senses): void {
    const fair = !s.night && s.rain < 0.35;
    this.updateButterflies(dt, s, fair);
    this.updateBirds(dt, s);
    this.updateBees(dt, s, fair);
    this.updatePond(dt, s, fair);
    this.updateHoppers(dt, s);
    for (const g of this.grazers) this.updateGrazers(dt, s, g);
  }

  private updateButterflies(dt: number, s: Senses, fair: boolean): void {
    const herd = this.herds.butterfly;
    this.butterflies.forEach((b, i) => {
      const dx = b.x - s.x;
      const dz = b.z - s.z;
      const away = Math.hypot(dx, dz);
      if (away > 30) this.aim(b, s, true);
      b.clock -= dt;
      // Rushing at them scares them off. Someone lying still may be landed on.
      if (away < 2.2 && s.speed > 1.7 && (b.resting || b.clock > 0.4)) {
        b.resting = false;
        const k = 7 / Math.max(0.3, away);
        [b.tx, b.ty, b.tz] = [b.x + dx * k, b.y + 1.6, b.z + dz * k];
        b.vy = 1.4;
        b.clock = 0.4;
      }
      if (away < 3.2) this.report.seen('butterfly');
      const flap = b.phase + s.time * 52;
      if (b.resting) {
        const wing = 0.75 + 0.62 * Math.sin(s.time * 1.7 + b.phase);
        herd.put(i, b.x, b.y, b.z, b.heading, -0.12, 0, 1, wing);
        if (b.clock < 0) {
          b.resting = false;
          this.aim(b, s, false);
        }
        return;
      }
      const ex = b.tx - b.x;
      const ey = b.ty - b.y;
      const ez = b.tz - b.z;
      const left = Math.hypot(ex, ey, ez);
      if (left < 0.05) {
        b.resting = true;
        b.clock = some(3, 9);
        [b.x, b.y, b.z] = [b.tx, b.ty, b.tz];
        b.vx = b.vy = b.vz = 0;
        return;
      }
      // Erratic when travelling, careful when landing.
      const wild = smoothstep(0.25, 1.6, left);
      const pace = lerp(0.28, 1.5, wild) / left;
      const t = s.time + b.phase * 9;
      const ease = damp(lerp(7, 2.6, wild), dt);
      b.vx +=
        (ex * pace + wild * (Math.sin(t * 3.1) + Math.sin(t * 7.3) * 0.6) * 0.9 - b.vx) * ease;
      b.vy += (ey * pace + wild * (Math.sin(t * 5.3) * 0.9 + 0.35) - b.vy) * ease;
      b.vz +=
        (ez * pace + wild * (Math.cos(t * 2.7) + Math.cos(t * 6.1) * 0.6) * 0.9 - b.vz) * ease;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y = Math.max(b.y + b.vy * dt, heightAt(b.x, b.z) + 0.22);
      b.heading += angleTo(b.heading, Math.atan2(b.vx, b.vz)) * damp(6, dt);
      herd.put(
        i,
        b.x,
        b.y,
        b.z,
        b.heading,
        -0.35,
        Math.sin(t * 3.1) * 0.25,
        1,
        0.35 + 0.95 * Math.sin(flap),
      );
    });
    herd.commit(fair);
  }

  /** Chooses the next thing to visit: usually a flower, sometimes a very calm visitor. */
  private aim(b: Flyer, s: Senses, arrive: boolean): void {
    if (!arrive && s.still > 5 && s.low > 0.7 && Math.random() < 0.55) {
      const ahead = some(0.35, 0.8);
      const side = some(-0.3, 0.3);
      b.tx = s.x - Math.sin(s.yaw) * ahead + Math.cos(s.yaw) * side;
      b.tz = s.z - Math.cos(s.yaw) * ahead - Math.sin(s.yaw) * side;
      const f = this.flora.nearest(b.tx, b.tz, 0.5, (k) => 'bloom' in SPECIES[k]!);
      if (f) this.landOn(b, f);
      else b.ty = heightAt(b.tx, b.tz) + 0.38;
      return;
    }
    const f = this.flora.someBloom(s.x, s.z, arrive ? 20 : 11);
    if (f) this.landOn(b, f);
    else {
      b.tx = s.x + some(-9, 9);
      b.tz = s.z + some(-9, 9);
      b.ty = heightAt(b.tx, b.tz) + some(0.5, 1.5);
    }
    if (!arrive) return;
    const a = some(0, TAU);
    b.x = b.tx + Math.cos(a) * 2;
    b.z = b.tz + Math.sin(a) * 2;
    b.y = heightAt(b.x, b.z) + some(0.6, 1.6);
    b.resting = false;
  }

  private landOn(b: Flyer, f: { species: number; x: number; z: number; scale: number }): void {
    b.tx = f.x;
    b.tz = f.z;
    b.ty = heightAt(f.x, f.z) + SPECIES[f.species]!.height * f.scale + 0.012;
  }

  private updateBirds(dt: number, s: Senses): void {
    const herd = this.herds.bird;
    const { flock } = this;
    flock.clock -= dt;
    const away = Math.hypot(flock.x - s.x, flock.z - s.z);
    if (flock.state === 'gone' && flock.clock < 0 && s.rain < 0.35) {
      // Settle somewhere off to the side, where nobody is looking.
      const a = s.yaw + some(0.9, 1.6) * (Math.random() < 0.5 ? -1 : 1);
      const r = some(24, 38);
      const x = s.x - Math.sin(a) * r;
      const z = s.z - Math.cos(a) * r;
      flock.clock = 1;
      if (
        Math.hypot(x, z) < WALK_RADIUS &&
        bareAt(this.field, x, z) < 0.4 &&
        shoreDistance(x, z) > 3
      ) {
        Object.assign(flock, { x, z, state: 'down', clock: 60 });
        for (const b of this.birds) {
          b.x = x + some(-2.6, 2.6);
          b.z = z + some(-2.6, 2.6);
          b.y = heightAt(b.x, b.z) + 0.1;
          b.heading = some(0, TAU);
          b.resting = true;
        }
      }
    } else if (flock.state === 'down') {
      const startle = 5 + Math.min(6, s.speed * 1.5) * (1 - 0.6 * s.low);
      if (away < startle) {
        flock.state = 'up';
        flock.clock = 13;
        this.report.cue('flush', flock.x, flock.z);
        this.report.seen('flock');
        const from = Math.atan2(flock.x - s.x, flock.z - s.z);
        for (const b of this.birds) {
          b.clock = -some(0, 0.55);
          const a = from + some(-0.6, 0.6);
          b.tx = Math.sin(a) * some(6, 9);
          b.tz = Math.cos(a) * some(6, 9);
          b.ty = some(2.4, 4.2);
        }
      } else if (away > 60) flock.state = 'gone';
    } else if (flock.state === 'up' && flock.clock < 0) {
      flock.state = 'gone';
      flock.clock = some(14, 30);
    }
    this.birds.forEach((b, i) => {
      if (flock.state === 'gone') return herd.put(i, 0, -99, 0, 0, 0, 0, 0);
      if (flock.state === 'down') {
        const peck = Math.max(0, Math.sin(s.time * 3 + b.phase)) ** 6;
        return herd.put(i, b.x, b.y, b.z, b.heading, peck * 0.9, 0, 1, 1.35);
      }
      b.clock += dt;
      if (b.clock > 0) {
        const curl = Math.sin(b.clock * 0.5 + b.phase * 0.02) * 2.4;
        const ease = damp(3.4, dt);
        b.vx += (b.tx + curl - b.vx) * ease;
        b.vz += (b.tz - curl - b.vz) * ease;
        b.vy +=
          (b.ty * Math.exp(-b.clock * 0.16) + Math.sin(b.clock * 5 + b.phase) * 0.8 - b.vy) * ease;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.heading = Math.atan2(b.vx, b.vz);
        b.resting = false;
      }
      const climb = b.resting ? 0 : -Math.atan2(b.vy, Math.hypot(b.vx, b.vz));
      const beat = 0.15 + 1.05 * Math.sin(b.clock * 62 + b.phase);
      return herd.put(
        i,
        b.x,
        b.y,
        b.z,
        b.heading,
        climb * 0.7,
        0,
        b.resting ? 1 : 1 - smoothstep(9, 12, b.clock),
        b.resting ? 1.35 : beat,
      );
    });
    if (flock.state !== 'up') for (const b of this.birds) b.vx = b.vy = b.vz = 0;
    // Buzzards ride the warm air high above, beating their wings now and then.
    for (let i = 0; i < SOARING; i++) {
      const w = (s.time * 0.11) / (1 + i * 0.12) + i * 1.7;
      const r = 17 + i * 5;
      const x = 14 + Math.cos(w) * r + Math.sin(s.time * 0.013 + i) * 28;
      const z = -26 + Math.sin(w) * r;
      const flap =
        smoothstep(0.86, 1, Math.sin(s.time * 0.31 + i * 2.2)) * Math.sin(s.time * 11) * 0.45;
      herd.put(
        FLOCK + i,
        x,
        33 + i * 4 + Math.sin(s.time * 0.2 + i) * 2,
        z,
        -w,
        0,
        -0.32,
        s.night ? 0 : 6.4,
        0.14 + flap,
      );
    }
    herd.commit(true);
  }

  private updateBees(dt: number, s: Senses, fair: boolean): void {
    let loud = 0;
    this.bees.forEach((b, i) => {
      b.clock -= dt;
      const gone = Math.hypot(b.x - s.x, b.z - s.z) > 14;
      if (b.clock < 0 || gone) {
        const f = this.flora.someBloom(s.x, s.z, 7);
        b.clock = some(1.5, 5);
        if (f) {
          this.landOn(b, f);
          if (gone) [b.x, b.y, b.z] = [b.tx + 0.5, b.ty + 0.4, b.tz];
        } else if (gone) b.y = -99;
      }
      const t = s.time + b.phase * 7;
      const ease = damp(3, dt);
      const ox = b.x;
      const oz = b.z;
      b.x += (b.tx + Math.sin(t * 2.9) * 0.07 + Math.sin(t * 9) * 0.015 - b.x) * ease;
      b.z += (b.tz + Math.cos(t * 2.3) * 0.07 + Math.cos(t * 8) * 0.015 - b.z) * ease;
      if (b.y > -50) b.y += (b.ty + 0.035 + Math.sin(t * 3.7) * 0.03 - b.y) * ease;
      if (Math.hypot(b.x - ox, b.z - oz) > 1e-4)
        b.heading += angleTo(b.heading, Math.atan2(b.x - ox, b.z - oz)) * damp(5, dt);
      const near = Math.hypot(b.x - s.x, b.y - s.eyeY, b.z - s.z);
      loud += smoothstep(4, 0.4, near);
      if (near < 2.4 && fair) this.report.seen('bee');
      this.herds.bee.put(
        i,
        b.x,
        b.y,
        b.z,
        b.heading,
        -0.15,
        0,
        1,
        Math.sin(s.time * 190 + i) * 0.9,
      );
    });
    this.buzz = fair ? clamp(loud * 0.5, 0, 1) : 0;
    this.herds.bee.commit(fair);
  }

  private updatePond(dt: number, s: Senses, fair: boolean): void {
    const near = Math.hypot(POND.x - s.x, POND.z - s.z);
    this.nextCroak -= dt;
    if (near < 38 && this.nextCroak < 0) {
      this.nextCroak = some(1.5, s.night || s.rain > 0.3 ? 4 : 11);
      const f = this.frogs[Math.floor(Math.random() * FROGS)]!;
      if (f.away <= 0) this.report.cue('croak', f.x, f.z);
    }
    const awake = near < 45;
    if (awake) {
      this.darters.forEach((b, i) => {
        b.clock -= dt;
        if (b.clock < 0) {
          b.clock = some(0.7, 2.6);
          b.tx = POND.x + some(-9, 9);
          b.tz = POND.z + some(-5.5, 5.5);
          b.ty = POND.level + some(0.25, 1.1);
        }
        if (b.y < -50) [b.x, b.y, b.z] = [b.tx, b.ty, b.tz];
        const ex = b.tx - b.x;
        const ez = b.tz - b.z;
        const ease = damp(3.2, dt);
        b.x += ex * ease;
        b.z += ez * ease;
        b.y += (b.ty + Math.sin(s.time * 3 + i) * 0.03 - b.y) * ease;
        if (Math.hypot(ex, ez) > 0.2)
          b.heading += angleTo(b.heading, Math.atan2(ex, ez)) * damp(9, dt);
        if (fair && Math.hypot(b.x - s.x, b.z - s.z) < 5) this.report.seen('dragonfly');
        this.herds.dragonfly.put(
          i,
          b.x,
          b.y,
          b.z,
          b.heading,
          0,
          0,
          1,
          Math.sin(s.time * 120 + i * 2) * 0.42,
        );
      });
      this.frogs.forEach((f, i) => {
        const d = Math.hypot(f.x - s.x, f.z - s.z);
        if (f.away > 0) {
          f.away -= dt;
          if (f.away <= 0 && d < 7) f.away = 3;
          return this.herds.frog.put(i, 0, -99, 0, 0, 0, 0, 0);
        }
        if (f.jump === 0 && d < 3.4) {
          this.report.seen('frog');
          if (d < 1.3 + s.speed * 0.6) f.jump = 1e-4;
        }
        let [x, z] = [f.x, f.z];
        let y = heightAt(x, z);
        if (f.jump > 0) {
          f.jump += dt / 0.55;
          x = lerp(f.x, f.tx, f.jump);
          z = lerp(f.z, f.tz, f.jump);
          y = lerp(y, POND.level, f.jump) + Math.sin(Math.min(1, f.jump) * Math.PI) * 0.45;
          if (f.jump >= 1) {
            this.report.cue('plop', x, z);
            this.report.splash(x, z);
            f.jump = 0;
            f.away = some(20, 35);
            y = -99;
          }
        }
        return this.herds.frog.put(
          i,
          x,
          y,
          z,
          f.heading,
          f.jump ? lerp(-0.6, 0.6, f.jump) : 0,
          0,
          1,
        );
      });
    }
    this.herds.dragonfly.commit(awake && fair);
    this.herds.frog.commit(awake);
  }

  private updateHoppers(dt: number, s: Senses): void {
    this.nextHop -= dt * (s.speed > 0.5 ? 1 : 0);
    if (this.nextHop < 0 && s.rain < 0.35 && !s.night) {
      this.nextHop = some(0.9, 3.4);
      const b = this.hoppers.find((h) => h.clock <= 0);
      const a = s.yaw + some(-0.8, 0.8);
      const x = s.x - Math.sin(a) * 0.9;
      const z = s.z - Math.cos(a) * 0.9;
      if (b && bareAt(this.field, x, z) < 0.4) {
        const out = a + some(-0.7, 0.7);
        const v = some(1.6, 2.6);
        Object.assign(b, {
          x,
          z,
          y: heightAt(x, z) + 0.12,
          vx: -Math.sin(out) * v,
          vz: -Math.cos(out) * v,
          vy: some(2.1, 2.9),
          clock: 1.4,
        });
        b.heading = Math.atan2(b.vx, b.vz);
        this.report.cue('hop', x, z);
        this.report.seen('grasshopper');
      }
    }
    let any = false;
    this.hoppers.forEach((b, i) => {
      b.clock -= dt;
      if (b.clock <= 0) return this.herds.hopper.put(i, 0, -99, 0, 0, 0, 0, 0);
      any = true;
      const floor = heightAt(b.x, b.z) + 0.1;
      if (b.vy > 0 || b.y > floor) {
        b.vy -= 7.5 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
      }
      return this.herds.hopper.put(i, b.x, b.y, b.z, b.heading, -Math.atan2(b.vy, 2.2) * 0.8, 0, 1);
    });
    this.herds.hopper.commit(any);
  }

  private updateGrazers(dt: number, s: Senses, k: GrazerKind): void {
    let any = false;
    k.all.forEach((g, i) => {
      const dx = g.x - s.x;
      const dz = g.z - s.z;
      const away = Math.hypot(dx, dz);
      // Crouching and moving slowly is how to get close.
      const loud = (0.32 + 0.68 * smoothstep(0.3, 2.4, s.speed)) * (1 - 0.45 * s.low);
      if (away < k.flee * loud && g.alarm < 1) {
        g.alarm = some(4, 6);
        this.report.cue('thump', g.x, g.z);
        let best = -1;
        for (let n = 0; n < 9; n++) {
          const a = Math.atan2(dz, dx) + some(-1.1, 1.1);
          const r = k.flee * some(1.6, 2.6);
          const [x, z] = [g.x + Math.cos(a) * r, g.z + Math.sin(a) * r];
          const room = WALK_RADIUS + 8 - Math.hypot(x, z) + Math.min(12, shoreDistance(x, z) * 2);
          if (room > best) [best, g.tx, g.tz] = [room, x, z];
        }
      }
      if (away < k.flee * 1.5) this.report.seen(k.id);
      const alert = away < k.wary * loud;
      g.alarm = Math.max(0, g.alarm - dt);
      g.clock -= dt;
      if (g.clock < 0 && g.alarm === 0) {
        g.clock = some(4, 12);
        const a = some(0, TAU);
        const [x, z] = [g.x + Math.cos(a) * some(1, 5), g.z + Math.sin(a) * some(1, 5)];
        if (Math.hypot(x, z) < WALK_RADIUS && shoreDistance(x, z) > 2) [g.tx, g.tz] = [x, z];
      }
      const ex = g.tx - g.x;
      const ez = g.tz - g.z;
      const left = Math.hypot(ex, ez);
      const fleeing = g.alarm > 0;
      const want = left < 0.4 || (alert && !fleeing) ? 0 : fleeing ? k.run : k.walk;
      g.speed += (want - g.speed) * damp(fleeing ? 4 : 2.5, dt);
      let bearing = Math.atan2(ex, ez);
      if (want === 0) bearing = alert ? Math.atan2(-dx, -dz) + 0.5 : g.heading;
      g.heading += angleTo(g.heading, bearing) * damp(fleeing ? 5 : 1.6, dt);
      g.x += Math.sin(g.heading) * g.speed * dt;
      g.z += Math.cos(g.heading) * g.speed * dt;
      for (const t of this.trees) {
        const tx = g.x - t.x;
        const tz = g.z - t.z;
        const d = Math.hypot(tx, tz);
        if (d < 1 && d > 0.01) {
          g.x = t.x + tx / d;
          g.z = t.z + tz / d;
        }
      }
      if (away > 130) return k.herd.put(i, 0, -99, 0, 0, 0, 0, 0);
      any = true;
      g.stride += g.speed * dt * k.step * (fleeing ? 0.62 : 1);
      const grazing = !alert && g.speed < 0.25;
      g.neck +=
        ((grazing ? k.neckDown + 0.12 * Math.sin(s.time * 2 + i) : 0) - g.neck) *
        damp(grazing ? 1.3 : 6, dt);
      const gallop = smoothstep(1.5, 5, g.speed);
      const small = k.id === 'rabbit';
      const bound =
        Math.abs(Math.sin(g.stride * 0.5)) * (small ? 0.24 : 0.3) * gallop +
        (small && g.speed > 0.2 ? Math.abs(Math.sin(g.stride)) * 0.05 : 0);
      const e = 0.4;
      const rise =
        heightAt(g.x + Math.sin(g.heading) * e, g.z + Math.cos(g.heading) * e) -
        heightAt(g.x - Math.sin(g.heading) * e, g.z - Math.cos(g.heading) * e);
      const pitch = -Math.atan2(rise, 2 * e) + Math.cos(g.stride) * 0.16 * gallop;
      return k.herd.put(
        i,
        g.x,
        heightAt(g.x, g.z) + bound,
        g.z,
        g.heading,
        pitch,
        0,
        0.92 + (i % 3) * 0.08,
        0,
        g.stride,
        clamp(g.speed * 0.5, 0, 0.42 + 0.3 * gallop),
        g.neck,
      );
    });
    k.herd.commit(any);
  }
}
