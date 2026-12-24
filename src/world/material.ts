import {
  DataTexture,
  GLSL3,
  HalfFloatType,
  DataUtils,
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  Vector4,
  type IUniform,
  type ShaderMaterialParameters,
  type Texture,
} from 'three';
import { buildNoiseTexture } from '../core/noise';
import common from './shaders/common.glsl?raw';
import { FIELD_HALF, SUN, type Field } from './landscape';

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

export function createWorldUniforms(field: Field): WorldUniforms {
  const half = new Uint16Array(field.data.length);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(field.data[i]!);
  const fieldTexture = new DataTexture(half, field.size, field.size, RGBAFormat, HalfFloatType);
  fieldTexture.minFilter = fieldTexture.magFilter = LinearFilter;
  fieldTexture.needsUpdate = true;

  const noise = new DataTexture(buildNoiseTexture(256), 256, 256, RGBAFormat);
  noise.wrapS = noise.wrapT = RepeatWrapping;
  noise.magFilter = LinearFilter;
  noise.minFilter = LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.anisotropy = 4;
  noise.needsUpdate = true;

  // Something valid to bind while the real shadow map is being drawn.
  const noShadow = new DepthTexture(1, 1);
  noShadow.compareFunction = LessEqualCompare;
  noShadow.needsUpdate = true;

  return {
    uField: { value: fieldTexture },
    uNoise: { value: noise },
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
