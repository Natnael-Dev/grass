import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
} from 'three';
import { noise2 } from '../core/noise';
import { mulberry32 } from '../core/random';
import { createForestTexture } from './foliage';
import { heightAt } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/forest.frag.glsl?raw';
import vertexShader from './shaders/forest.vert.glsl?raw';

/** The dark serrated tree line that crowns the surrounding hills. */
export function createForest(shared: WorldUniforms, multisampled: boolean): Mesh {
  const rnd = mulberry32(9);
  const spots: number[] = [];
  const looks: number[] = [];
  for (let i = 0; i < 15000 && spots.length < 2600 * 4; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 178 + rnd() * 90;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt(x, z);
    if (y < 14.5 + noise2(x / 30, z / 30, 14) * 7) continue; // trees keep to the high ground
    spots.push(x, y, z, 6.5 + rnd() * 5.5);
    looks.push(Math.floor(rnd() * 4), rnd());
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute('aSpot', new InstancedBufferAttribute(new Float32Array(spots), 4));
  geometry.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(looks), 2));
  geometry.instanceCount = spots.length / 4;
  const material = worldMaterial(shared, {
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    alphaToCoverage: multisampled,
    defines: { COVERAGE: multisampled ? 1 : 0 },
    uniforms: { uTrees: { value: createForestTexture() } },
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}
