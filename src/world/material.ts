import {
  DataTexture,
  GLSL3,
  HalfFloatType,
  DataUtils,
  DepthTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Texture,
  Vector3,
  Vector4,
  type IUniform,
  type ShaderMaterialParameters,
} from 'three';
import common from './shaders/common.glsl?raw';
import { FIELD_HALF, SUN, type Field } from './landscape';
import { NOISE_SIZE } from './survey';

/** Uniform objects shared by reference across every world material. */
export interface WorldUniforms {
  [name: string]: IUniform;
  uField: IUniform<Texture>;
  uNoise: IUniform<Texture>;
  uShadow: IUniform<Texture>;
  uShadowMatrix: IUniform<Matrix4>;
  uSun: IUniform<Vector3>;
  uTime: IUniform<number>;
  uWind: IUniform<number>;
  uSunLight: IUniform<Vector3>;
  uSkyLight: IUniform<Vector3>;
  uHazeFar: IUniform<Vector4>;
  uHazeSun: IUniform<Vector4>;
  uWet: IUniform<number>;
}

/** Hands over the baked ground and the noise that every material reads. */
export function fillWorldUniforms(
  shared: WorldUniforms,
  field: Field,
  grain: Uint8Array<ArrayBuffer>,
): void {
  const half = new Uint16Array(field.data.length);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(field.data[i]!);
  const fieldTexture = new DataTexture(half, field.size, field.size, RGBAFormat, HalfFloatType);
  fieldTexture.minFilter = fieldTexture.magFilter = LinearFilter;
  fieldTexture.needsUpdate = true;

  const noise = new DataTexture(grain, NOISE_SIZE, NOISE_SIZE, RGBAFormat);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;

  shared.uField.value = fieldTexture;
  shared.uNoise.value = noise;
}

/** Enough to compile materials with; `fillWorldUniforms` must follow before anything is drawn. */
export function createWorldUniforms(): WorldUniforms {
  // Something valid to bind while the real shadow map is being drawn.
  const noShadow = new DepthTexture(1, 1);
  noShadow.needsUpdate = true;

  return {
    uField: { value: new Texture() },
    uNoise: { value: new Texture() },
    uShadow: { value: noShadow },
    uShadowMatrix: { value: new Matrix4() },
    uSun: { value: new Vector3(...SUN) },
    uTime: { value: 0 },
    uWind: { value: 1 },
    uSunLight: { value: new Vector3() },
    uSkyLight: { value: new Vector3() },
    uHazeFar: { value: new Vector4() },
    uHazeSun: { value: new Vector4() },
    uWet: { value: 0 },
  };
}

const expand = (source: string): string => source.replace('#include <grass_common>', common);

export function worldMaterial(
  shared: WorldUniforms,
  options: ShaderMaterialParameters & { vertexShader: string; fragmentShader: string },
): ShaderMaterial {
  const material = new ShaderMaterial({
    ...options,
    glslVersion: GLSL3,
    vertexShader: expand(options.vertexShader),
    fragmentShader: expand(options.fragmentShader),
    defines: { FIELD_HALF: FIELD_HALF.toFixed(1), COVERAGE: 0, ...options.defines },
  });
  material.uniforms = { ...shared, ...options.uniforms };
  return material;
}
