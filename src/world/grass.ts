import {
  BufferAttribute,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Vector2,
  Vector3,
  Vector4,
  DynamicDrawUsage,
  type PerspectiveCamera,
  type ShaderMaterial,
} from 'three';
import { mulberry32 } from '../core/random';
import { TRAIL_LENGTH, type Trail } from '../player/trail';
import { worldMaterial, type WorldUniforms } from './material';
import fragmentShader from './shaders/grass.frag.glsl?raw';
import vertexShader from './shaders/grass.vert.glsl?raw';
import { collectTiles, type Band } from './tiles';

interface BandSpec extends Band {
  /** Blades per square metre at full density. */
  blades: number;
  /** Segments along the blade; the last one ends in a point. */
  segments: number;
  width: number;
  capacity: number;
}

const BANDS: readonly BandSpec[] = [
  { tile: 4, near: 0, far: 13, blades: 210, segments: 5, width: 0.0085, capacity: 80 },
  { tile: 8, near: 13, far: 42, blades: 62, segments: 2, width: 0.017, capacity: 140 },
  { tile: 24, near: 42, far: 125, blades: 9, segments: 1, width: 0.05, capacity: 120 },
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
    geometry: InstancedBufferGeometry;
    material: ShaderMaterial;
    tiles: InstancedBufferAttribute;
  }[] = [];
  private readonly forward = new Vector3();
  private readonly pixel = { value: 0.001 };

  constructor(shared: WorldUniforms, trail: Trail, reach: number) {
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
      this.layers.push({ spec, band, geometry, material, tiles });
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

  update(camera: PerspectiveCamera, viewportHeight: number): void {
    const halfV = (camera.fov * Math.PI) / 360;
    this.pixel.value = (2 * Math.tan(halfV)) / viewportHeight;
    camera.getWorldDirection(this.forward);
    const flat = Math.hypot(this.forward.x, this.forward.z);
    // Looking steeply down or up opens the wedge until it covers everything around the feet.
    const tilt = Math.acos(Math.min(1, flat));
    const corner = Math.atan(Math.hypot(camera.aspect, 1) * Math.tan(halfV));
    const half = tilt + corner >= Math.PI / 2 ? Math.PI : Math.atan(Math.tan(corner) / flat) + 0.06;
    for (const { band, geometry, tiles } of this.layers) {
      geometry.instanceCount = collectTiles(
        band,
        camera.position.x,
        camera.position.z,
        this.forward.x / (flat || 1),
        this.forward.z / (flat || 1),
        half,
        tiles.array as Float32Array,
      );
      tiles.needsUpdate = true;
    }
  }
}
