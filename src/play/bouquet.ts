import {
  DoubleSide,
  Euler,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import { Shape } from '../core/shape';
import { worldMaterial, type WorldUniforms } from '../world/material';
import fragmentShader from '../world/shaders/solid.frag.glsl?raw';
import vertexShader from '../world/shaders/solid.vert.glsl?raw';
import { SPECIES } from '../world/species';

const MOST = 12;

/** The flowers in the visitor's hand, at the lower edge of the view. */
export class Bouquet {
  readonly mesh: Mesh;
  private readonly picked: number[] = [];
  private readonly shapes = new Map<number, Shape>();
  private readonly hold = new Matrix4();

  constructor(shared: WorldUniforms) {
    this.mesh = new Mesh(
      new Shape().build(),
      worldMaterial(shared, { vertexShader, fragmentShader, side: DoubleSide }),
    );
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  get count(): number {
    return this.picked.length;
  }

  add(species: number): void {
    if (this.picked.length === MOST) this.picked.shift();
    this.picked.push(species);
    this.rebuild();
  }

  clear(): void {
    this.picked.length = 0;
    this.rebuild();
  }

  update(camera: PerspectiveCamera, sway: number): void {
    if (!this.mesh.visible) return;
    this.hold.makeRotationFromEuler(new Euler(-0.32 + sway * 0.4, 0.4, -0.16 + sway));
    this.hold.setPosition(0.27 * Math.min(1, camera.aspect * 0.8), -0.62, -0.62);
    this.mesh.matrix.multiplyMatrices(camera.matrixWorld, this.hold);
    this.mesh.matrixWorldNeedsUpdate = true;
  }

  private rebuild(): void {
    const all = new Shape();
    this.picked.forEach((species, i) => {
      let shape = this.shapes.get(species);
      if (!shape) this.shapes.set(species, (shape = SPECIES[species]!.shape()));
      const out = Math.sqrt(i / MOST) * 0.3;
      const a = i * 2.39996;
      const lean = new Quaternion().setFromEuler(
        new Euler(Math.cos(a) * out, a, Math.sin(a) * out),
      );
      const size = (0.46 - 0.012 * (i % 4)) / SPECIES[species]!.height;
      const lift = -0.04 * (i % 3);
      all.add(
        shape,
        new Matrix4().compose(
          new Vector3(0, lift, 0),
          lean,
          new Vector3().setScalar(Math.min(size, 1.2)),
        ),
      );
    });
    this.mesh.geometry.dispose();
    this.mesh.geometry = all.build();
    this.mesh.visible = this.picked.length > 0;
  }
}
