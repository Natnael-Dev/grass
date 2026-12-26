import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Frustum,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type IUniform,
  type Object3D,
  type Scene,
  type TextureDataType,
  type WebGLRenderer,
} from 'three';
import { POND } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/water.frag.glsl?raw';
import vertexShader from './shaders/water.vert.glsl?raw';

const RINGS = 4;
const REACH = 60;
const EDGE = { x0: -27, x1: 10.5, z0: -41, z1: -23 } as const;

/** The pond. Trees, hills and sky are mirrored by drawing them once more at a small size. */
export class Water {
  readonly mesh: Mesh;
  private readonly target: WebGLRenderTarget;
  private readonly eye = new PerspectiveCamera();
  private readonly mirrored = { value: 0 };
  private readonly rings = Array.from({ length: RINGS }, () => new Vector4(0, 0, -99, 0));
  private readonly box = new Box3(
    new Vector3(EDGE.x0, POND.level - 0.1, EDGE.z0),
    new Vector3(EDGE.x1, POND.level + 0.1, EDGE.z1),
  );
  private readonly frustum = new Frustum();
  private readonly clip = new Matrix4();
  private next = 0;

  /** `scale` is the size of the mirror image relative to the screen; 0 turns it off. */
  constructor(
    private readonly shared: WorldUniforms,
    rain: IUniform<number>,
    private readonly scale: number,
    type: TextureDataType,
  ) {
    this.target = new WebGLRenderTarget(1, 1, { type });
    const { x0, x1, z0, z1 } = EDGE;
    const y = POND.level;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z1]), 3),
    );
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.mesh = new Mesh(
      geometry,
      worldMaterial(shared, {
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        defines: { RINGS },
        uniforms: {
          uMirror: { value: this.target.texture },
          uMirrored: this.mirrored,
          uRain: rain,
          uRings: { value: this.rings },
        },
      }),
    );
    this.mesh.frustumCulled = false;
  }

  resize(width: number, height: number): void {
    if (this.scale)
      this.target.setSize(Math.ceil(width * this.scale), Math.ceil(height * this.scale));
  }

  splash(x: number, z: number, strength = 1): void {
    this.rings[this.next]!.set(x, z, this.shared.uTime.value, strength);
    this.next = (this.next + 1) % RINGS;
  }

  /** Draws the mirror image if the pond is in sight. `seen` lists what shows up in it. */
  reflect(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    seen: ReadonlySet<Object3D>,
  ): void {
    this.frustum.setFromProjectionMatrix(
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    this.mesh.visible = this.frustum.intersectsBox(this.box);
    const near = this.box.distanceToPoint(camera.position) < REACH;
    this.mirrored.value = this.scale && near && camera.position.y > POND.level ? 1 : 0;
    if (!this.mesh.visible || !this.mirrored.value) return;

    const { eye } = this;
    eye.position.copy(camera.position);
    eye.position.y = 2 * POND.level - camera.position.y;
    eye.rotation.set(-camera.rotation.x, camera.rotation.y, 0, 'YXZ');
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);

    const shown = scene.children.map((c) => c.visible);
    scene.children.forEach((c) => (c.visible = seen.has(c)));
    renderer.setRenderTarget(this.target);
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    scene.children.forEach((c, i) => (c.visible = shown[i]!));
  }

  dispose(): void {
    this.target.dispose();
  }
}
