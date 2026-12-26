import {
  BufferAttribute,
  DoubleSide,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Vector2,
  Vector4,
  DynamicDrawUsage,
  type PerspectiveCamera,
  type ShaderMaterial,
} from 'three';
import { mulberry32 } from '../core/random';
import { TRAIL_LENGTH, type Trail } from '../player/trail';
import type { Field } from './landscape';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/grass.frag.glsl?raw';
import vertexShader from './shaders/grass.vert.glsl?raw';
import { collectTiles, TileHeights, type Band, type View } from './tiles';

interface BandSpec extends Band {
  /** Blades per square metre at full density. */
  blades: number;
  /** Segments along the blade; the last one ends in a point. */
  segments: number;
  width: number;
  capacity: number;
}

const BANDS: readonly BandSpec[] = [
  { tile: 4, near: 0, far: 11.5, blades: 180, segments: 4, width: 0.0091, capacity: 80 },
  { tile: 8, near: 11.5, far: 42, blades: 50, segments: 2, width: 0.0192, capacity: 140 },
  { tile: 24, near: 42, far: 125, blades: 8, segments: 1, width: 0.055, capacity: 120 },
];

export const verticesPerBlade = (segments: number): number => segments * 2 + 1;
export const trianglesPerBlade = (segments: number): number => segments * 2 - 1;

/** One tile of blades, baked into plain vertex data and repeated by instancing. */
function createTileGeometry(spec: BandSpec, seed: number): InstancedBufferGeometry {
  const count = Math.round(spec.tile * spec.tile * spec.blades);
  const perBlade = verticesPerBlade(spec.segments);
  const vertices = count * perBlade;
  const root = new Uint16Array(vertices * 2);
  const rand = new Uint16Array(vertices * 4);
  const shape = new Float32Array(vertices * 2);
  const index = new Uint32Array(count * trianglesPerBlade(spec.segments) * 3);
  const random = mulberry32(seed);
  const u16 = (): number => Math.floor(random() * 65535);
  let v = 0;
  let k = 0;
  for (let b = 0; b < count; b++) {
    const r = [u16(), u16(), u16(), u16(), u16(), u16()] as const;
    const first = v;
    for (let s = 0; s < perBlade; s++, v++) {
      root.set([r[0], r[1]], v * 2);
      rand.set([r[2], r[3], r[4], r[5]], v * 4);
      const t = (s >> 1) / spec.segments;
      shape.set([t, s === perBlade - 1 ? 0 : (s & 1) * 2 - 1], v * 2);
    }
    for (let s = 0; s < spec.segments; s++) {
      const a = first + s * 2;
      if (s === spec.segments - 1) {
        index.set([a, a + 1, a + 2], k);
        k += 3;
      } else {
        index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], k);
        k += 6;
      }
    }
  }
  const geometry = new InstancedBufferGeometry();
  // Unused by the shader, but three.js expects a position attribute to exist.
  geometry.setAttribute('position', new BufferAttribute(new Uint8Array(vertices * 3), 3));
  geometry.setAttribute('aRoot', new BufferAttribute(root, 2, true));
  geometry.setAttribute('aRand', new BufferAttribute(rand, 4, true));
  geometry.setAttribute('aShape', new BufferAttribute(shape, 2));
  const tiles = new InstancedBufferAttribute(new Float32Array(spec.capacity * 2), 2);
  tiles.setUsage(DynamicDrawUsage);
  geometry.setAttribute('aTile', tiles);
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.instanceCount = 0;
  return geometry;
}

export class Grass {
  readonly group = new Group();
  private readonly layers: {
    spec: BandSpec;
    band: Band;
    heights: TileHeights;
    mesh: Mesh;
    geometry: InstancedBufferGeometry;
    material: ShaderMaterial;
    tiles: InstancedBufferAttribute;
  }[] = [];
  private readonly pixel = { value: 0.001 };
  private readonly frustum = new Frustum();
  private readonly clip = new Matrix4();

  constructor(shared: WorldUniforms, field: Field, trail: Trail, reach: number) {
    BANDS.forEach((spec, i) => {
      const band: Band = { tile: spec.tile, near: spec.near * reach, far: spec.far * reach };
      const geometry = createTileGeometry(spec, 100 + i);
      const material = worldMaterial(shared, {
        vertexShader,
        fragmentShader,
        side: DoubleSide,
        defines: { TRAIL: TRAIL_LENGTH },
        uniforms: {
          uBand: { value: new Vector2(band.near, band.far) },
          uBlade: { value: new Vector4(spec.tile, spec.width, 1, i === 0 ? 1 : 0) },
          uPixel: this.pixel,
          uTrail: { value: trail.points },
        },
      });
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = i;
      this.group.add(mesh);
      const tiles = geometry.getAttribute('aTile') as InstancedBufferAttribute;
      const heights = new TileHeights(field, spec.tile);
      this.layers.push({ spec, band, heights, mesh, geometry, material, tiles });
    });
  }

  /** Draws only a share of every tile's blades and widens the rest to keep the cover. */
  setDensity(density: number): void {
    for (const { spec, geometry, material } of this.layers) {
      const blades = Math.round(spec.tile * spec.tile * spec.blades * density);
      geometry.setDrawRange(0, blades * trianglesPerBlade(spec.segments) * 3);
      (material.uniforms.uBlade!.value as Vector4).z = Math.pow(density, -0.7);
    }
  }

  update(view: View, camera: PerspectiveCamera): void {
    this.pixel.value = view.pixel;
    this.frustum.setFromProjectionMatrix(
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const { band, heights, mesh, geometry, tiles } of this.layers) {
      const out = tiles.array as Float32Array;
      const around = collectTiles(
        band,
        view.x,
        view.z,
        view.forwardX,
        view.forwardZ,
        view.half,
        out,
      );
      const count = heights.cull(out, around, this.frustum);
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      tiles.needsUpdate = true;
    }
  }
}
