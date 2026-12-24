import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type ShaderMaterial,
} from 'three';
import { mulberry32 } from '../core/random';
import { lerp } from '../core/math';
import { createLeafTexture } from './foliage';
import { heightAt, TREE_VARIANTS, type TreeSpot } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import barkFragment from './shaders/bark.frag.glsl?raw';
import leafFragment from './shaders/leaf.frag.glsl?raw';
import vertexShader from './shaders/tree.vert.glsl?raw';

const HEIGHT = 11.5;
const UP = new Vector3(0, 1, 0);

class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly leaf: number[] = [];
  private readonly axis: number[] = [];
  private readonly index: number[] = [];

  get count(): number {
    return this.position.length / 3;
  }

  vertex(p: Vector3, n: Vector3, u: number, v: number, phase: number, axis: number): void {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.leaf.push(n.x, n.y, n.z, phase);
    this.axis.push(axis);
  }

  triangles(...i: number[]): void {
    this.index.push(...i);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    const set = (name: string, data: number[], size: number): void => {
      g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    };
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('uv', this.uv, 2);
    set('aLeaf', this.leaf, 4);
    set('aAxis', this.axis, 1);
    g.setIndex(this.index);
    return g;
  }
}

function tube(
  out: Builder,
  points: readonly Vector3[],
  radii: readonly number[],
  sides: number,
): void {
  const start = out.count;
  const dir = new Vector3();
  const side = new Vector3();
  const front = new Vector3();
  const p = new Vector3();
  const n = new Vector3();
  let along = 0;
  points.forEach((c, i) => {
    dir
      .subVectors(points[Math.min(points.length - 1, i + 1)]!, points[Math.max(0, i - 1)]!)
      .normalize();
    side.set(0.31, 0.02, 0.95).cross(dir).normalize();
    front.crossVectors(dir, side);
    if (i) along += c.distanceTo(points[i - 1]!);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(front, Math.sin(a));
      p.copy(c).addScaledVector(n, radii[i]!);
      out.vertex(p, n, s / sides, along, 0, 0);
    }
    if (!i) return;
    const row = start + (i - 1) * (sides + 1);
    for (let s = 0; s < sides; s++) {
      const a = row + s;
      const b = a + sides + 1;
      out.triangles(a, a + 1, b, b, a + 1, b + 1);
    }
  });
}

/** A straight-stemmed tree with a tapering crown of leaf sprays. */
export function growTree(seed: number): { wood: BufferGeometry; leaves: BufferGeometry } {
  const rnd = mulberry32(seed);
  const wood = new Builder();
  const leaves = new Builder();
  const bow = (rnd() - 0.5) * 0.9;
  const spine = (f: number): Vector3 =>
    new Vector3(
      Math.sin(f * 2.4) * bow,
      f * HEIGHT,
      Math.sin(f * 3.1 + 1) * bow * 0.5 - bow * 0.42,
    );
  const trunk: Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= 13; i++) {
    const f = Math.pow(i / 13, 1.35);
    trunk.push(spine(f).setY(f * HEIGHT - (i ? 0 : 0.5)));
    radii.push(lerp(0.27, 0.03, Math.pow(f, 0.85)) + 0.2 * Math.exp(-f * 26));
  }
  tube(wood, trunk, radii, 12);

  const q = new Quaternion();
  const corner = new Vector3();
  const normal = new Vector3();
  const right = new Vector3();
  const card = (at: Vector3, dir: Vector3, size: number): void => {
    right.crossVectors(dir, UP).normalize();
    q.setFromAxisAngle(dir, (rnd() - 0.5) * 2.6);
    right.applyQuaternion(q);
    // Light the crown as a rounded mass rather than as flat cards.
    const phase = rnd();
    const axis = Math.hypot(at.x, at.z);
    const base = leaves.count;
    for (let i = 0; i < 4; i++) {
      const u = i & 1;
      const v = i >> 1;
      corner
        .copy(at)
        .addScaledVector(right, (u - 0.5) * size)
        .addScaledVector(dir, v * size);
      normal.set(corner.x, (corner.y - HEIGHT * 0.52) * 0.75, corner.z).normalize();
      normal.addScaledVector(UP, 0.25).normalize();
      leaves.vertex(corner, normal, u, v, phase, axis * (0.5 + v * 0.5));
    }
    leaves.triangles(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  };

  const branches = 46;
  for (let b = 0; b < branches; b++) {
    const f = lerp(0.27, 0.97, (b + rnd() * 0.6) / branches);
    const crown = (f - 0.27) / 0.7;
    const angle = b * 2.39996 + (rnd() - 0.5) * 0.7;
    const reach =
      (Math.sin(Math.pow(crown, 0.72) * Math.PI * 0.86 + 0.42) * 3.3 + 0.35) *
      (0.72 + rnd() * 0.45);
    const lift = lerp(0.12, 0.95, crown) + (rnd() - 0.5) * 0.3;
    const from = spine(f);
    const limb: Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const s = i / 4;
      limb.push(
        new Vector3(
          from.x + Math.cos(angle + s * 0.25) * reach * s,
          from.y + reach * (lift * s - 0.42 * s * s),
          from.z + Math.sin(angle + s * 0.25) * reach * s,
        ),
      );
    }
    const thick = 0.022 + reach * 0.013;
    tube(wood, limb, [thick, thick * 0.8, thick * 0.6, thick * 0.4, thick * 0.2], 4);
    const sprays = 3 + Math.round(reach * 2.6);
    for (let i = 0; i < sprays; i++) {
      const s = lerp(0.22, 1, Math.pow(i / (sprays - 1), 0.8));
      const k = Math.min(3, Math.floor(s * 4));
      const at = limb[k]!.clone().lerp(limb[k + 1]!, s * 4 - k);
      const swing = angle + (i === sprays - 1 ? 0 : (i % 2 ? 1 : -1) * (0.5 + rnd() * 1.0));
      const dir = new Vector3(Math.cos(swing), (rnd() - 0.7) * 1.3, Math.sin(swing)).normalize();
      card(at, dir, 0.95 + rnd() * 0.45);
      if (i % 2) card(at, dir.applyAxisAngle(UP, 1.1).normalize(), 0.8 + rnd() * 0.4);
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    card(spine(0.97), new Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize(), 1);
  }
  return { wood: wood.build(), leaves: leaves.build() };
}

export class Trees {
  readonly group = new Group();
  private readonly casts: { mesh: InstancedMesh; shown: ShaderMaterial; depth: ShaderMaterial }[] =
    [];

  constructor(shared: WorldUniforms, spots: readonly TreeSpot[], multisampled: boolean) {
    const uniforms = { uLeaf: { value: createLeafTexture() } };
    const leafOptions = {
      vertexShader,
      fragmentShader: leafFragment,
      side: DoubleSide,
      uniforms,
    } as const;
    const leaf = worldMaterial(shared, {
      ...leafOptions,
      alphaToCoverage: multisampled,
      defines: { LEAF: 1, COVERAGE: multisampled ? 1 : 0 },
    });
    const leafDepth = worldMaterial(shared, {
      ...leafOptions,
      defines: { LEAF: 1, DEPTH_PASS: 1 },
    });
    const bark = worldMaterial(shared, { vertexShader, fragmentShader: barkFragment });
    const barkDepth = worldMaterial(shared, {
      vertexShader,
      fragmentShader: barkFragment,
      defines: { DEPTH_PASS: 1 },
    });
    const matrix = new Matrix4();
    const turn = new Quaternion();
    for (let variant = 0; variant < TREE_VARIANTS; variant++) {
      const own = spots.filter((s) => s.variant === variant);
      const { wood, leaves } = growTree(40 + variant);
      const add = (
        geometry: BufferGeometry,
        shown: ShaderMaterial,
        depth: ShaderMaterial,
      ): void => {
        const mesh = new InstancedMesh(geometry, shown, own.length);
        own.forEach((s, i) => {
          turn.setFromAxisAngle(UP, s.turn);
          matrix.compose(
            new Vector3(s.x, heightAt(s.x, s.z), s.z),
            turn,
            new Vector3(s.scale, s.scale, s.scale),
          );
          mesh.setMatrixAt(i, matrix);
        });
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.casts.push({ mesh, shown, depth });
      };
      add(wood, bark, barkDepth);
      add(leaves, leaf, leafDepth);
    }
  }

  setDepthPass(on: boolean): void {
    for (const c of this.casts) c.mesh.material = on ? c.depth : c.shown;
  }

  dispose(): void {
    for (const c of this.casts) {
      c.shown.dispose();
      c.depth.dispose();
      c.mesh.dispose();
    }
  }
}
