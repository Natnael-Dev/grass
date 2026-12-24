import {
  BackSide,
  GLSL3,
  LinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
} from 'three';
import type { SkyUniforms } from './moods';
import type { WorldUniforms } from './material';
import fragmentShader from './shaders/sky.frag.glsl?raw';
import vertexShader from './shaders/sky.vert.glsl?raw';

export async function createSky(shared: WorldUniforms, light: SkyUniforms): Promise<Mesh> {
  const clouds = await new TextureLoader().loadAsync(`${import.meta.env.BASE_URL}clouds.webp`);
  clouds.wrapS = RepeatWrapping;
  clouds.minFilter = clouds.magFilter = LinearFilter;
  clouds.generateMipmaps = false;
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader,
    fragmentShader,
    side: BackSide,
    depthWrite: false,
  });
  material.uniforms = {
    uClouds: { value: clouds },
    uSun: shared.uSun,
    uTime: shared.uTime,
    ...light,
  };
  const mesh = new Mesh(new SphereGeometry(10, 24, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10; // last, so it only fills what nothing else covered
  return mesh;
}
