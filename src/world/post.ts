import {
  DepthTexture,
  UnsignedIntType,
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
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type TextureDataType,
  type WebGLRenderer,
} from 'three';
import { clamp, smoothstep } from '../core/math';
import focusFragment from './shaders/focus.frag.glsl?raw';
import gradeFragment from './shaders/grade.frag.glsl?raw';
import radialFragment from './shaders/radial.frag.glsl?raw';
import vertexShader from './shaders/screen.vert.glsl?raw';
import shaftsFragment from './shaders/shafts.frag.glsl?raw';

const SHAFT_SCALE = 1 / 3;

/** Half floats where they can be drawn to, bytes elsewhere. */
export const colorType = (renderer: WebGLRenderer): TextureDataType =>
  renderer.extensions.has('EXT_color_buffer_float') ? HalfFloatType : UnsignedByteType;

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
  private readonly focus: ShaderMaterial;
  private blurred: WebGLRenderTarget | null = null;
  private readonly sun = new Vector3();
  private readonly look = new Vector3();

  constructor(
    private readonly renderer: WebGLRenderer,
    samples: number,
    /** Direction of the sun and colour of its shafts; both change with the time of day. */
    private readonly toSun: Vector3,
    shaftTint: Vector3,
  ) {
    const type = colorType(renderer);
    // Only the camera's blur ever reads the depth, so do not pay for resolving it.
    this.scene = new WebGLRenderTarget(1, 1, { type, samples, resolveDepthBuffer: false });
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
      uExposure: { value: 1 },
      uSaturation: { value: 1 },
      uShaftTint: { value: shaftTint },
      uAspect: this.aspect,
    });
    this.focus = pass(focusFragment, {
      uScene: { value: this.scene.texture },
      uDepth: { value: null },
      uClip: { value: new Vector2() },
      uAspect: this.aspect,
      uLens: { value: 1 },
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
    this.blurred?.setSize(width, height);
    this.aspect.value = width / height;
  }

  /** Background blur needs a readable depth buffer, which only exists while photos are taken. */
  setLens(on: boolean): void {
    if (on === !!this.blurred) return;
    const { width, height } = this.scene;
    this.scene.dispose();
    this.scene.depthTexture?.dispose();
    this.scene.resolveDepthBuffer = on;
    this.scene.depthTexture = on ? new DepthTexture(width, height, UnsignedIntType) : null;
    this.blurred?.dispose();
    this.blurred = on
      ? new WebGLRenderTarget(width, height, { type: this.scene.texture.type, depthBuffer: false })
      : null;
    this.focus.uniforms.uDepth!.value = this.scene.depthTexture;
    this.grade.uniforms.uScene!.value = (this.blurred ?? this.scene).texture;
  }

  /** Hands part of the world's shaders to the driver, which compiles them while loading goes on. */
  submit(part: Object3D, world: Scene, camera: PerspectiveCamera): void {
    this.renderer.setRenderTarget(this.scene);
    this.renderer.compile(part, camera, world);
    this.renderer.setRenderTarget(null);
    this.renderer.getContext().flush();
  }

  /** Compiles the world and every pass for the targets they will really be drawn to. */
  async compile(world: Scene, camera: PerspectiveCamera): Promise<void> {
    const r = this.renderer;
    // A program belongs to its kind of target: compiled for the canvas, it would be thrown away.
    r.setRenderTarget(this.scene);
    const jobs: Promise<unknown>[] = [r.compileAsync(world, camera)];
    for (const material of [this.mask, this.radial]) {
      this.quad.material = material;
      jobs.push(r.compileAsync(this.quad, this.camera));
    }
    r.setRenderTarget(null);
    this.quad.material = this.grade;
    jobs.push(r.compileAsync(this.quad, this.camera));
    await Promise.all(jobs);
  }

  render(world: Scene, camera: PerspectiveCamera, exposure: number, saturation: number): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.render(world, camera);

    this.sun.copy(this.toSun);
    const facing = camera.getWorldDirection(this.look).dot(this.sun);
    const power = smoothstep(0.1, 0.55, facing);
    this.grade.uniforms.uShaftPower!.value = power;
    this.grade.uniforms.uFade!.value = this.fade;
    this.grade.uniforms.uExposure!.value = exposure;
    this.grade.uniforms.uSaturation!.value = saturation;
    if (this.blurred) {
      (this.focus.uniforms.uClip!.value as Vector2).set(camera.near, camera.far);
      // A longer lens throws the background further out of focus.
      this.focus.uniforms.uLens!.value = 32 / camera.fov;
      this.pass(this.focus, this.blurred);
    }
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
    this.setLens(false);
    this.scene.dispose();
    this.shafts.forEach((t) => t.dispose());
    this.quad.geometry.dispose();
    [this.mask, this.radial, this.grade, this.focus].forEach((m) => m.dispose());
  }
}
