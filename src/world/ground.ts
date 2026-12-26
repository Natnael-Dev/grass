import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Sphere,
  Vector3,
  type ShaderMaterial,
} from 'three';
import { POND } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import { warp, type Surface } from './survey';
import fragmentShader from './shaders/ground.frag.glsl?raw';
import vertexShader from './shaders/ground.vert.glsl?raw';

const CHUNKS = 5;

export const groundMaterial = (shared: WorldUniforms, mirror = false): ShaderMaterial =>
  worldMaterial(shared, {
    vertexShader,
    fragmentShader,
    defines: { POND_LEVEL: POND.level.toFixed(3), ...(mirror ? { MIRROR: 1 } : {}) },
  });

export function createGround(
  material: ShaderMaterial,
  { cells, positions, normals }: Surface,
  mirror = false,
): Group {
  const side = cells + 1;
  const position = new BufferAttribute(positions, 3);
  const normal = new BufferAttribute(normals, 3);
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
