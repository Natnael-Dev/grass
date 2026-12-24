import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, Vector3 } from 'three';
import { clamp, damp } from '../core/math';
import { Shape, type Vec } from '../core/shape';
import { heightAt } from '../world/landscape';
import { worldMaterial, type WorldUniforms } from '../world/material';
import solidFragment from '../world/shaders/solid.frag.glsl?raw';
import solidVertex from '../world/shaders/solid.vert.glsl?raw';

const LENGTH = 24;
const WIND = Math.atan2(0.83, 0.56);

const stringVertex = /* glsl */ `
#include <grass_common>
uniform vec3 uHand;
uniform vec3 uKite;
uniform float uPixel;
out vec3 vColor;
void main() {
  float t = position.x;
  vec3 c = mix(uHand, uKite, t);
  c.y -= 4.0 * t * (1.0 - t) * 1.1;
  vec3 ray = c - cameraPosition;
  vec3 side = normalize(cross(uKite - uHand, ray) + 1e-4);
  vec3 p = c + side * position.y * max(0.0012, length(ray) * uPixel * 0.45);
  vColor = haze(vec3(0.5) * (SUN_LIGHT * 0.45 + SKY_LIGHT), c);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const stringFragment = /* glsl */ `
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`;

function kiteShape(): Shape {
  const s = new Shape();
  const red: Vec = [0.55, 0.035, 0.02];
  const sun: Vec = [0.75, 0.42, 0.03];
  const corner = (a: number): Vec =>
    (
      [
        [0, 0.62, 0],
        [0.48, 0.18, -0.09],
        [0, -0.75, 0],
        [-0.48, 0.18, -0.09],
      ] as const
    )[a % 4]!;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [corner(i), corner(i + 1)];
    s.paint(i % 2 ? sun : red, 0.85).surface(4, 4, (u, v) => {
      const belly = -0.07 * Math.sin(u * Math.PI) * v * (1 - v) * 4;
      return [
        (a[0] * (1 - u) + b[0] * u) * v,
        0.18 * (1 - v) + (a[1] * (1 - u) + b[1] * u) * v,
        (a[2] * (1 - u) + b[2] * u) * v + belly,
      ];
    });
  }
  s.paint([0.2, 0.14, 0.08]).tube(
    [
      [0, 0.62, 0.012],
      [0, -0.75, 0.012],
    ],
    () => 0.007,
    5,
  );
  s.tube(
    [
      [-0.48, 0.18, -0.08],
      [0, 0.18, 0.012],
      [0.48, 0.18, -0.08],
    ],
    () => 0.006,
    5,
  );
  const segments = 26;
  for (let i = 0; i < segments; i++) {
    const [y0, y1] = [i, i + 1].map((k) => -0.75 - (k / segments) * 3.4) as [number, number];
    for (const [from, to, y] of [[i, i + 1, y0]] as const) {
      // Two rows per piece, each with its own looseness, so that the ribbon can ripple.
      const row = (k: number, at: number): void => {
        s.attach((k / segments) * 2.2, 0, 0, 0).paint(i % 4 < 2 ? red : sun, 0.8);
        s.surface(1, 1, (u, v) => [(u - 0.5) * 0.055, at + (y1 - y0) * v * 0.5, 0]);
      };
      row(from + 0.25, y);
      row(to - 0.25, y + (y1 - y0) / 2);
    }
  }
  return s;
}

/** A kite on a line. It climbs on gusts, sinks in lulls and is always a little late. */
export class Kite {
  readonly group = new Group();
  flying = false;
  private readonly cloth: Mesh;
  private readonly at = new Vector3();
  private readonly want = new Vector3();
  private readonly hand = { value: new Vector3() };
  private readonly end = { value: new Vector3() };
  private readonly pixel = { value: 0.001 };
  private lift = 0;

  constructor(shared: WorldUniforms) {
    this.cloth = new Mesh(
      kiteShape().build(),
      worldMaterial(shared, {
        vertexShader: solidVertex,
        fragmentShader: solidFragment,
        side: DoubleSide,
        defines: { CLOTH: 1 },
      }),
    );
    this.cloth.scale.setScalar(1.6);
    const n = 28;
    const position = new Float32Array((n + 1) * 6);
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      position.set([i / n, -1, 0, i / n, 1, 0], i * 6);
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const line = new BufferGeometry();
    line.setAttribute('position', new BufferAttribute(position, 3));
    line.setIndex(index);
    const string = new Mesh(
      line,
      worldMaterial(shared, {
        vertexShader: stringVertex,
        fragmentShader: stringFragment,
        side: DoubleSide,
        uniforms: { uHand: this.hand, uKite: this.end, uPixel: this.pixel },
      }),
    );
    for (const m of [this.cloth, string]) {
      m.frustumCulled = false;
      m.renderOrder = 8;
      this.group.add(m);
    }
    this.group.visible = false;
  }

  toggle(): void {
    this.flying = !this.flying;
    if (this.flying && !this.group.visible) this.lift = 0;
  }

  update(
    dt: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    gust: number,
    time: number,
    pixel: number,
  ): void {
    this.lift = clamp(this.lift + (this.flying ? dt / 4 : -dt / 1.2), 0, 1);
    const fresh = !this.group.visible;
    this.group.visible = this.lift > 0;
    if (!this.group.visible) return;
    this.pixel.value = pixel;
    this.hand.value.set(
      x + Math.cos(yaw) * 0.24 - Math.sin(yaw) * 0.4,
      y - 0.42,
      z - Math.sin(yaw) * 0.24 - Math.cos(yaw) * 0.4,
    );
    const heading = WIND + Math.sin(time * 0.43) * 0.3 + Math.sin(time * 1.13) * 0.1;
    const rise = 0.5 + gust * 0.5 + Math.sin(time * 0.77) * 0.07;
    const line = 2 + (LENGTH - 2) * this.lift;
    this.want
      .set(Math.sin(heading) * Math.cos(rise), Math.sin(rise), Math.cos(heading) * Math.cos(rise))
      .multiplyScalar(line)
      .add(this.hand.value);
    if (fresh) this.at.copy(this.want);
    this.at.lerp(this.want, damp(1.3, dt));
    this.at.y = Math.max(this.at.y, heightAt(this.at.x, this.at.z) + 0.8);
    this.cloth.position.copy(this.at);
    this.cloth.lookAt(this.hand.value);
    this.cloth.rotateX(0.5);
    this.cloth.rotateZ(Math.sin(time * 1.13 + 0.6) * 0.3 + Math.sin(time * 2.9) * 0.08);
    this.cloth.updateMatrixWorld();
    this.end.value.copy(this.at);
  }
}
