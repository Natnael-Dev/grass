import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from 'three';
import { heightAt, POND, WORLD_HALF } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/ground.frag.glsl?raw';
import vertexShader from './shaders/ground.vert.glsl?raw';

const CELLS = 280;
const CHUNKS = 5;
/** The copy that only appears in the pond's reflection. */
const MIRROR_CELLS = 84;

/** Maps a grid coordinate in [-1, 1] to metres: about 1 m cells in the middle, 5 m at the rim. */
export const warp = (u: number): number => WORLD_HALF * (0.42 * u + 0.58 * u * u * u);

export function createGround(shared: WorldUniforms, mirror = false): Group {
  const cells = mirror ? MIRROR_CELLS : CELLS;
  const side = cells + 1;
  const positions = new Float32Array(side * side * 3);
  const normals = new Float32Array(side * side * 3);
  for (let j = 0, k = 0; j < side; j++) {
    for (let i = 0; i < side; i++, k += 3) {
      const x = warp((i / cells) * 2 - 1);
      const z = warp((j / cells) * 2 - 1);
      const e = 0.6;
      const nx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e);
      const nz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e);
      const len = Math.hypot(nx, 1, nz);
      positions.set([x, heightAt(x, z), z], k);
      normals.set([nx / len, 1 / len, nz / len], k);
    }
  }
  const position = new BufferAttribute(positions, 3);
  const normal = new BufferAttribute(normals, 3);
  const material = worldMaterial(shared, {
    vertexShader,
    fragmentShader,
    defines: { POND_LEVEL: POND.level.toFixed(3), ...(mirror ? { MIRROR: 1 } : {}) },
  });
  const group = new Group();
  // One set of vertices, cut into pieces so that whatever lies behind the camera costs nothing.
  const chunks = mirror ? 1 : CHUNKS;
  const span = cells / chunks;
  for (let cj = 0; cj < chunks; cj++) {
    for (let ci = 0; ci < chunks; ci++) {
      let low = Infinity;
      let high = -Infinity;
      const index = new Uint32Array(span * span * 6);
      let k = 0;
      for (let j = cj * span; j < (cj + 1) * span; j++) {
        for (let i = ci * span; i < (ci + 1) * span; i++, k += 6) {
          const a = j * side + i;
          low = Math.min(low, positions[a * 3 + 1]!);
          high = Math.max(high, positions[a * 3 + 1]!);
          index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k);
        }
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', position);
      geometry.setAttribute('normal', normal);
      geometry.setIndex(new BufferAttribute(index, 1));
      const edge = (c: number): number => warp((c / chunks) * 2 - 1);
      geometry.boundingSphere = new Box3(
        new Vector3(edge(ci), low - 1, edge(cj)),
        new Vector3(edge(ci + 1), high + 1, edge(cj + 1)),
      ).getBoundingSphere(new Sphere());
      const mesh = new Mesh(geometry, material);
      mesh.renderOrder = 5; // after the grass and trees that hide most of it
      group.add(mesh);
    }
  }
  return group;
}
