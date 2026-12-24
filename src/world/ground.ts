import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { heightAt, WORLD_HALF } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/ground.frag.glsl?raw';
import vertexShader from './shaders/ground.vert.glsl?raw';

const CELLS = 280;

/** Maps a grid coordinate in [-1, 1] to metres: about 1 m cells in the middle, 5 m at the rim. */
export const warp = (u: number): number => WORLD_HALF * (0.42 * u + 0.58 * u * u * u);

export function createGround(shared: WorldUniforms): Mesh {
  const side = CELLS + 1;
  const positions = new Float32Array(side * side * 3);
  const normals = new Float32Array(side * side * 3);
  const index = new Uint32Array(CELLS * CELLS * 6);
  for (let j = 0, k = 0; j < side; j++) {
    for (let i = 0; i < side; i++, k += 3) {
      const x = warp((i / CELLS) * 2 - 1);
      const z = warp((j / CELLS) * 2 - 1);
      const e = 0.6;
      const nx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e);
      const nz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e);
      const len = Math.hypot(nx, 1, nz);
      positions.set([x, heightAt(x, z), z], k);
      normals.set([nx / len, 1 / len, nz / len], k);
    }
  }
  for (let j = 0, k = 0; j < CELLS; j++) {
    for (let i = 0; i < CELLS; i++, k += 6) {
      const a = j * side + i;
      index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  const mesh = new Mesh(geometry, worldMaterial(shared, { vertexShader, fragmentShader }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5; // after the grass and trees that hide most of it
  return mesh;
}
