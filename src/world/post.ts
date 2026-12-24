import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { clamp, smoothstep } from '../core/math';
import { SUN } from './landscape';
import gradeFragment from './shaders/grade.frag.glsl?raw';
import radialFragment from './shaders/radial.frag.glsl?raw';
import vertexShader from './shaders/screen.vert.glsl?raw';
import shaftsFragment from './shaders/shafts.frag.glsl?raw';

const SHAFT_SCALE = 1 / 3;

/** Scene to HDR target, light shafts at a third of the size, then grade to the canvas. */
export class Post {
  /** 0 is black, 1 is fully visible. */
  fade = 0;
  private readonly scene: WebGLRenderTarget;
  private readonly shafts: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly quad: Mesh;
  private readonly camera = new Camera();
  private readonly sunUv = { value: new Vector2() };
  private readonly aspect = { value: 1 };
  private readonly mask: ShaderMaterial;
  private readonly radial: ShaderMaterial;
  private readonly grade: ShaderMaterial;
  private readonly sun = new Vector3();
  private readonly look = new Vector3();

  constructor(
    private readonly renderer: WebGLRenderer,
    samples: number,
  ) {
    const type = renderer.extensions.has('EXT_color_buffer_float')
      ? HalfFloatType
      : UnsignedByteType;
    this.scene = new WebGLRenderTarget(1, 1, { type, samples });
    const small = (): WebGLRenderTarget =>
      new WebGLRenderTarget(1, 1, {
        type,
        depthBuffer: false,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
      });
    this.shafts = [small(), small()];
    const pass = (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial => {
      const m = new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
      });
      m.uniforms = uniforms;
      return m;
    };
    this.mask = pass(shaftsFragment, {
      uScene: { value: this.scene.texture },
      uSunUv: this.sunUv,
      uAspect: this.aspect,
    });
    this.radial = pass(radialFragment, {
      uMask: { value: null },
      uSunUv: this.sunUv,
      uReach: { value: 0.3 },
    });
    this.grade = pass(gradeFragment, {
      uScene: { value: this.scene.texture },
      uShafts: { value: this.shafts[0].texture },
      uShaftPower: { value: 0 },
      uFade: { value: 0 },
      uAspect: this.aspect,
    });
    const triangle = new BufferGeometry();
    triangle.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    );
    this.quad = new Mesh(triangle, this.grade);
    this.quad.frustumCulled = false;
  }

  resize(width: number, height: number): void {
    this.scene.setSize(width, height);
    for (const t of this.shafts) {
      t.setSize(
        Math.max(1, Math.round(width * SHAFT_SCALE)),
        Math.max(1, Math.round(height * SHAFT_SCALE)),
      );
    }
    this.aspect.value = width / height;
  }

  render(world: Scene, camera: PerspectiveCamera): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.render(world, camera);

    this.sun.set(...SUN);
    const facing = camera.getWorldDirection(this.look).dot(this.sun);
    const power = smoothstep(0.1, 0.55, facing);
    this.grade.uniforms.uShaftPower!.value = power;
    this.grade.uniforms.uFade!.value = this.fade;
    if (power > 0) {
      this.sun.multiplyScalar(500).add(camera.position).project(camera);
      this.sunUv.value.set(
        clamp(this.sun.x, -4, 4) * 0.5 + 0.5,
        clamp(this.sun.y, -4, 4) * 0.5 + 0.5,
      );
      const [a, b] = this.shafts;
      this.pass(this.mask, a);
      this.blur(a, b, 0.09);
      this.blur(b, a, 0.75);
    }
    this.pass(this.grade, null);
  }

  private blur(from: WebGLRenderTarget, to: WebGLRenderTarget, reach: number): void {
    this.radial.uniforms.uMask!.value = from.texture;
    this.radial.uniforms.uReach!.value = reach;
    this.pass(this.radial, to);
  }

  private pass(material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.camera);
  }

  dispose(): void {
    this.scene.dispose();
    this.shafts.forEach((t) => t.dispose());
    this.quad.geometry.dispose();
    [this.mask, this.radial, this.grade].forEach((m) => m.dispose());
  }
}
