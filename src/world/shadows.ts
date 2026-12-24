import {
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  NearestFilter,
  OrthographicCamera,
  RedFormat,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { SUN } from './landscape';

const RADIUS = 150;

/**
 * Renders the whole meadow once from the sun. The sun and the trees never move, so this single map
 * gives every tree a sharp shadow tens of metres long at no per-frame cost.
 */
export function bakeShadows(
  renderer: WebGLRenderer,
  scene: Scene,
  size: number,
): { target: WebGLRenderTarget; matrix: Matrix4 } {
  const half = RADIUS * SUN[1] + 26; // ground is strongly foreshortened from a low sun
  const camera = new OrthographicCamera(-RADIUS, RADIUS, half, -half, 1, RADIUS * 2 + 160);
  camera.position.set(...SUN).multiplyScalar(RADIUS + 80);
  camera.lookAt(new Vector3(0, 4, 0));
  camera.updateMatrixWorld();

  const width = Math.min(size, renderer.capabilities.maxTextureSize);
  const depth = new DepthTexture(width, width / 2, UnsignedIntType);
  depth.compareFunction = LessEqualCompare;
  depth.minFilter = depth.magFilter = LinearFilter;
  const target = new WebGLRenderTarget(width, width / 2, {
    format: RedFormat,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    depthTexture: depth,
  });
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);

  const matrix = new Matrix4()
    .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
    .multiply(camera.projectionMatrix)
    .multiply(camera.matrixWorldInverse);
  return { target, matrix };
}
