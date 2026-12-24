import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, Vector3 } from 'three';

export type Vec = readonly [number, number, number];
type Paint = (u: number, v: number) => Vec;

/**
 * Grows small models from curved patches, so nothing has to be downloaded. Every vertex carries a
 * colour (with a translucency in the fourth channel) and a joint the shader can move it by.
 */
export class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly joint: number[] = [];
  private readonly index: number[] = [];
  private ink: Vec = [0.5, 0.5, 0.5];
  private glow = 0;
  private hinge: readonly [number, number, number, number] = [0, 0, 0, 0];

  get triangles(): number {
    return this.index.length / 3;
  }

  /** Colour of what follows. `glow` is how much sunlight passes through it. */
  paint(color: Vec, glow = 0): this {
    this.ink = color;
    this.glow = glow;
    return this;
  }

  /** Joint of what follows; its meaning belongs to the shader that draws it. */
  attach(x: number, y: number, z: number, kind: number): this {
    this.hinge = [x, y, z, kind];
    return this;
  }

  /** A grid bent through space by `f`, with normals taken from its slope. */
  surface(nu: number, nv: number, f: (u: number, v: number) => Vec, color?: Paint): this {
    const base = this.position.length / 3;
    const e = 1e-3;
    const du = new Vector3();
    const dv = new Vector3();
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        const p = f(u, v);
        // Step away from the edges so that poles still have a slope.
        const cu = Math.min(1 - 2 * e, Math.max(2 * e, u));
        const cv = Math.min(1 - 2 * e, Math.max(2 * e, v));
        du.set(...f(cu + e, cv)).sub(dv.set(...f(cu - e, cv)));
        const w = f(cu, cv - e);
        dv.set(...f(cu, cv + e));
        dv.set(dv.x - w[0], dv.y - w[1], dv.z - w[2]);
        du.cross(dv).normalize();
        this.vertex(p, [du.x, du.y, du.z], color?.(u, v) ?? this.ink);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        this.index.push(a, a + 1, a + nu + 1, a + nu + 1, a + 1, a + nu + 2);
      }
    }
    return this;
  }

  ball(c: Vec, r: Vec, nu = 10, nv = 7, color?: Paint): this {
    return this.surface(
      nu,
      nv,
      (u, v) => {
        const a = -u * Math.PI * 2;
        const b = (v - 0.5) * Math.PI;
        return [
          c[0] + Math.cos(b) * Math.cos(a) * r[0],
          c[1] + Math.sin(b) * r[1],
          c[2] + Math.cos(b) * Math.sin(a) * r[2],
        ];
      },
      color,
    );
  }

  /** A round tube through the points. The radius can change along the way. */
  tube(points: readonly Vec[], radius: (v: number) => number, sides = 5, color?: Paint): this {
    const n = points.length - 1;
    const dir = new Vector3();
    const side = new Vector3();
    const front = new Vector3();
    return this.surface(
      sides,
      n,
      (u, v) => {
        const s = Math.min(n - 1e-6, v * n);
        const k = Math.floor(s);
        const f = s - k;
        const [a, b] = [points[k]!, points[k + 1]!];
        dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
        side.set(0.93, 0.05, 0.36).cross(dir).normalize();
        front.crossVectors(dir, side);
        const r = radius(v);
        const c = Math.cos(u * Math.PI * 2) * r;
        const d = Math.sin(u * Math.PI * 2) * r;
        return [
          a[0] + (b[0] - a[0]) * f + side.x * c + front.x * d,
          a[1] + (b[1] - a[1]) * f + side.y * c + front.y * d,
          a[2] + (b[2] - a[2]) * f + side.z * c + front.z * d,
        ];
      },
      color,
    );
  }

  /** A smooth body through elliptical rings: [x, y, z, half width, half height]. */
  loft(
    rings: readonly (readonly [number, number, number, number, number])[],
    sides = 8,
    steps = rings.length * 2,
    color?: Paint,
  ): this {
    const n = rings.length - 1;
    const at = (v: number, k: 0 | 1 | 2 | 3 | 4): number => {
      const s = Math.min(n - 1e-6, Math.max(0, v * n));
      const i = Math.floor(s);
      const f = s - i;
      const [a, b, c, d] = [Math.max(0, i - 1), i, i + 1, Math.min(n, i + 2)].map(
        (j) => rings[j]![k],
      ) as [number, number, number, number];
      return (
        0.5 *
        (2 * b +
          (c - a) * f +
          (2 * a - 5 * b + 4 * c - d) * f * f +
          (3 * b - a - 3 * c + d) * f ** 3)
      );
    };
    return this.surface(
      sides,
      steps,
      (u, v) => {
        const dy = at(v + 0.02, 1) - at(v - 0.02, 1);
        const dz = at(v + 0.02, 2) - at(v - 0.02, 2);
        const len = Math.hypot(dy, dz) || 1;
        const w = Math.max(0, at(v, 3)) * Math.cos(u * Math.PI * 2);
        const h = Math.max(0, at(v, 4)) * Math.sin(u * Math.PI * 2);
        return [at(v, 0) + w, at(v, 1) + (h * dz) / len, at(v, 2) - (h * dy) / len];
      },
      color,
    );
  }

  box(c: Vec, half: Vec): this {
    for (let axis = 0; axis < 3; axis++) {
      for (const s of [-1, 1]) {
        const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
        this.surface(1, 1, (u, v) => {
          const p = [c[0], c[1], c[2]] as [number, number, number];
          p[axis]! += half[axis]! * s;
          p[a]! += half[a]! * (u * 2 - 1) * s;
          p[b]! += half[b]! * (v * 2 - 1);
          return p;
        });
      }
    }
    return this;
  }

  /** Adds a finished shape, moved by a matrix. */
  add(other: Shape, m: Matrix4): this {
    const base = this.position.length / 3;
    const p = new Vector3();
    const turn = new Matrix3().getNormalMatrix(m);
    for (let i = 0; i < other.position.length; i += 3) {
      p.fromArray(other.position, i).applyMatrix4(m);
      this.position.push(p.x, p.y, p.z);
      p.fromArray(other.normal, i).applyMatrix3(turn).normalize();
      this.normal.push(p.x, p.y, p.z);
    }
    for (const c of other.color) this.color.push(c);
    for (const j of other.joint) this.joint.push(j);
    for (const i of other.index) this.index.push(i + base);
    return this;
  }

  build(geometry = new BufferGeometry()): BufferGeometry {
    const set = (name: string, data: number[], size: number): void => {
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    };
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('aColor', this.color, 4);
    set('aJoint', this.joint, 4);
    geometry.setIndex(this.index);
    return geometry;
  }

  private vertex(p: Vec, n: Vec, c: Vec): void {
    this.position.push(...p);
    this.normal.push(...n);
    this.color.push(...c, this.glow);
    this.joint.push(...this.hinge);
  }
}
