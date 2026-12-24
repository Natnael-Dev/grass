import {
  AdditiveBlending,
  BufferAttribute,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  type IUniform,
} from 'three';
import { mulberry32 } from '../core/random';
import type { Atmosphere } from './moods';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/air.frag.glsl?raw';
import vertexShader from './shaders/air.vert.glsl?raw';

const SEEDS = 420;
const SEEDS_PER_HEAD = 46;

interface Cloud {
  mesh: Mesh;
  amount: IUniform<number>;
}

const quad = (): InstancedBufferGeometry => {
  const g = new InstancedBufferGeometry();
  g.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3),
  );
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
};

/** Pollen, drifting leaves, fireflies, rain and flying seeds. All motion happens in the shader. */
export class Air {
  readonly group = new Group();
  private readonly pollen: Cloud;
  private readonly leaves: Cloud;
  private readonly fireflies: Cloud;
  private readonly rain: Cloud;
  private readonly seeds: Mesh;
  private readonly from: InstancedBufferAttribute;
  private readonly drift: InstancedBufferAttribute;
  private readonly pixel = { value: 0.001 };
  private next = 0;
  private lastBurst = -99;

  constructor(private readonly shared: WorldUniforms) {
    this.pollen = this.cloud(420, 'POLLEN', [13, 7, 13], 0.25, true);
    this.leaves = this.cloud(34, 'LEAVES', [30, 11, 30], 0.7);
    this.fireflies = this.cloud(150, 'FIREFLIES', [46, 9, 46], 1.1, true);
    this.rain = this.cloud(1500, 'RAIN', [15, 11, 15], 0);
    const g = quad();
    this.from = new InstancedBufferAttribute(new Float32Array(SEEDS * 4).fill(-99), 4);
    this.drift = new InstancedBufferAttribute(new Float32Array(SEEDS * 4), 4);
    g.setAttribute('iFrom', this.from);
    g.setAttribute('iDrift', this.drift);
    g.instanceCount = SEEDS;
    this.seeds = this.add(g, { SEEDS: 1 }, { value: 1 }, false);
  }

  private cloud(
    count: number,
    kind: string,
    box: [number, number, number],
    wobble: number,
    glow = false,
  ): Cloud {
    const rnd = mulberry32(count);
    const g = quad();
    g.setAttribute(
      'iSeed',
      new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rnd), 4),
    );
    g.instanceCount = count;
    const amount = { value: 1 };
    const defines = {
      [kind]: 1,
      BOX: `vec3(${box.map((v) => v.toFixed(1)).join(', ')})`,
      MOTE_WOBBLE: wobble.toFixed(2),
    };
    return { mesh: this.add(g, defines, amount, glow), amount };
  }

  private add(
    g: InstancedBufferGeometry,
    defines: Record<string, string | number>,
    amount: IUniform<number>,
    glow: boolean,
  ): Mesh {
    const material = worldMaterial(this.shared, {
      vertexShader,
      fragmentShader,
      defines,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: { uAmount: amount, uPixel: this.pixel },
    });
    if (glow) material.blending = AdditiveBlending;
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    this.group.add(mesh);
    return mesh;
  }

  update(sky: Atmosphere, pixel: number): void {
    this.pixel.value = pixel;
    const night = sky.mood === 'night';
    const show = (c: Cloud, amount: number): void => {
      c.amount.value = amount;
      c.mesh.visible = amount > 0.01;
    };
    show(this.pollen, night ? 0 : 1 - sky.rain);
    show(this.leaves, 1 - sky.rain * 0.7);
    show(this.fireflies, night ? 1 - sky.rain : 0);
    show(this.rain, sky.rain);
    this.seeds.visible = this.shared.uTime.value - this.lastBurst < 17;
  }

  /** A dandelion lets go: the seeds rush outward, then sail off on the wind. */
  burst(x: number, y: number, z: number, vx: number, vz: number): void {
    this.lastBurst = this.shared.uTime.value;
    for (let i = 0; i < SEEDS_PER_HEAD; i++) {
      const up = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - up * up);
      const reach = 0.12 + Math.random() * 0.3;
      this.from.setXYZW(
        this.next,
        x + Math.cos(a) * r * 0.025,
        y + up * 0.025,
        z + Math.sin(a) * r * 0.025,
        this.lastBurst + Math.random() * 0.25,
      );
      this.drift.setXYZW(
        this.next,
        Math.cos(a) * r * reach + vx * 0.12,
        up * reach * 0.6 + 0.12,
        Math.sin(a) * r * reach + vz * 0.12,
        Math.random() * 40,
      );
      this.next = (this.next + 1) % SEEDS;
    }
    this.from.needsUpdate = this.drift.needsUpdate = true;
  }
}
