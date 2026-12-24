import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { mulberry32 } from '../core/random';

function canvas(width: number, height: number): CanvasRenderingContext2D {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  return el.getContext('2d', { willReadFrequently: true })!;
}

/** Fills transparent texels with a nearby colour so mipmapped edges never fringe. */
function finish(ctx: CanvasRenderingContext2D, fill: readonly [number, number, number]): Texture {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3]! < 24) image.data.set(fill, i);
  }
  const texture = new DataTexture(image.data, width, height, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** A spray of narrow leaflets in whorls, like the reference trees. Stem enters at v = 0. */
export function createLeafTexture(): Texture {
  const size = 512;
  const ctx = canvas(size, size);
  const rnd = mulberry32(5);
  const leaflet = (x: number, y: number, angle: number, length: number): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const w = length * (0.062 + rnd() * 0.025);
    const g = 84 + rnd() * 52;
    ctx.fillStyle = `rgb(${g * 0.62}, ${g}, ${g * 0.24})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(length * 0.25, -w * 1.3, length * 0.7, -w, length, 0);
    ctx.bezierCurveTo(length * 0.7, w, length * 0.25, w * 1.3, 0, 0);
    ctx.fill();
    ctx.restore();
  };
  const whorl = (x: number, y: number, angle: number, scale: number): void => {
    const n = 7 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1) - 0.5;
      const length = (1 - Math.abs(f) * 0.55) * 92 * scale * (0.85 + rnd() * 0.3);
      leaflet(x, y, angle + f * 3.3 + (rnd() - 0.5) * 0.2, length);
    }
  };
  ctx.lineCap = 'round';
  const twig = (x0: number, y0: number, x1: number, y1: number, w: number): void => {
    ctx.strokeStyle = 'rgb(66, 48, 26)';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2 + (rnd() - 0.5) * 24, (y0 + y1) / 2, x1, y1);
    ctx.stroke();
  };
  twig(256, 0, 256, 390, 6);
  for (let i = 0; i < 9; i++) {
    const dir = i % 2 ? 1 : -1;
    const y = 40 + i * 37;
    const reach = 70 + rnd() * 90;
    const x1 = 256 + dir * reach;
    const y1 = y + 34 + rnd() * 34;
    twig(256, y, x1, y1, 3.4);
    whorl(x1, y1, dir > 0 ? 0.42 : Math.PI - 0.42, 0.92);
    whorl(256 + dir * reach * 0.45, y + 20, dir > 0 ? 0.9 : Math.PI - 0.9, 0.66);
  }
  whorl(256, 392, Math.PI / 2, 1.12);
  return finish(ctx, [52, 92, 22]);
}

/** Four tree silhouettes for the far woods. Red carries crown shading, alpha the outline. */
export function createForestTexture(): Texture {
  const cell = 256;
  const ctx = canvas(cell * 4, cell);
  const rnd = mulberry32(77);
  for (let c = 0; c < 4; c++) {
    const cx = cell * (c + 0.5);
    const conifer = c < 2;
    ctx.fillStyle = 'rgb(40, 40, 40)';
    ctx.fillRect(cx - 5, 0, 10, 70);
    const layers = conifer ? 15 : 10;
    for (let l = 0; l < layers; l++) {
      const f = l / (layers - 1);
      const y = 34 + f * (conifer ? 196 : 158);
      const half = conifer
        ? 88 * Math.pow(1 - f, 0.8) + 8
        : 96 * Math.sqrt(Math.max(0.04, 1 - Math.pow(f * 1.5 - 0.5, 2) * 0.95));
      const tufts = 6 + Math.floor(half / 7);
      for (let i = 0; i < tufts; i++) {
        const x = cx + (rnd() * 2 - 1) * half * 0.88;
        const r = 9 + rnd() * 11;
        const tone = 60 + 110 * f + rnd() * 60;
        ctx.fillStyle = `rgb(${tone}, ${tone}, ${tone})`;
        ctx.beginPath();
        for (let k = 0; k < 9; k++) {
          const a = (k / 9) * Math.PI * 2 + rnd() * 0.4;
          const d = r * (k % 2 ? 0.55 : 1.15);
          ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.85);
        }
        ctx.fill();
      }
    }
  }
  return finish(ctx, [90, 90, 90]);
}

