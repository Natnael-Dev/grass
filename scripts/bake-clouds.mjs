// Ray-marches the cumulus layer once, offline, into public/clouds.webp.
// Top half of the image: how strongly the sun lights the cloud. Bottom half: coverage.
// u = azimuth, v = (elevation / 80deg)^0.6 so the horizon gets most of the texels.
// Usage: npm run bake:clouds
import fs from 'node:fs';
import { chromium } from '@playwright/test';

const WIDTH = 3072;
const HEIGHT = 768;
const QUALITY = 0.8;

function bakeInPage({ W, H, quality }) {
  let seed = 7;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Dome heights of individual clouds, seen from above, 40 km across.
  const M = 1024;
  const KM = 40;
  const map = new Float32Array(M * M);
  const puff = (cx, cz, r, h) => {
    const s = M / KM;
    const x0 = Math.floor((cx - r + KM / 2) * s);
    const x1 = Math.ceil((cx + r + KM / 2) * s);
    const z0 = Math.floor((cz - r + KM / 2) * s);
    const z1 = Math.ceil((cz + r + KM / 2) * s);
    for (let z = Math.max(0, z0); z < Math.min(M, z1); z++)
      for (let x = Math.max(0, x0); x < Math.min(M, x1); x++) {
        const d = Math.hypot(x / s - KM / 2 - cx, z / s - KM / 2 - cz) / r;
        if (d < 1) map[z * M + x] = Math.max(map[z * M + x], h * Math.sqrt(1 - d * d));
      }
  };
  const cloud = (cx, cz, size) => {
    const a = rnd() * Math.PI;
    const n = 7 + Math.floor(rnd() * 8);
    for (let i = 0; i < n; i++) {
      const along = (rnd() - 0.5) * 2;
      const off = (rnd() - 0.5) * 0.8;
      const core = 1 - Math.abs(along) * 0.6;
      puff(
        cx + (Math.cos(a) * along - Math.sin(a) * off) * size,
        cz + (Math.sin(a) * along + Math.cos(a) * off) * size,
        size * (0.28 + 0.34 * rnd()) * core,
        Math.min(1, size * (0.45 + 0.5 * rnd()) * core),
      );
    }
  };
  for (let i = 0; i < 210; i++) {
    const r = 1.6 + Math.pow(rnd(), 0.7) * 17;
    const a = rnd() * Math.PI * 2;
    cloud(Math.cos(a) * r, Math.sin(a) * r, 0.4 + 1.0 * rnd() * Math.min(1, 0.3 + r / 9));
  }

  // Tileable inverted Worley fbm.
  const N = 96;
  const vol = new Uint8Array(N * N * N);
  const cells = [6, 12, 24].map((c) => {
    const p = new Float32Array(c * c * c * 3);
    for (let i = 0; i < p.length; i++) p[i] = rnd();
    return { c, p };
  });
  const worley = ({ c, p }, x, y, z) => {
    const ix = Math.floor(x * c);
    const iy = Math.floor(y * c);
    const iz = Math.floor(z * c);
    let best = 9;
    for (let k = -1; k < 2; k++)
      for (let j = -1; j < 2; j++)
        for (let i = -1; i < 2; i++) {
          const o =
            (((iz + k + c) % c) * c * c + ((iy + j + c) % c) * c + ((ix + i + c) % c)) * 3;
          const dx = ix + i + p[o] - x * c;
          const dy = iy + j + p[o + 1] - y * c;
          const dz = iz + k + p[o + 2] - z * c;
          best = Math.min(best, dx * dx + dy * dy + dz * dz);
        }
    return 1 - Math.min(1, Math.sqrt(best));
  };
  for (let z = 0, o = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const w = cells.map((c) => worley(c, x / N, y / N, z / N));
        vol[o++] = 255 * (w[0] * 0.6 + w[1] * 0.27 + w[2] * 0.13);
      }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H * 2;
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(
    prog,
    shader(
      gl.VERTEX_SHADER,
      `#version 300 es
      void main(){ gl_Position = vec4(vec2((gl_VertexID<<1)&2, gl_VertexID&2)*2.-1., 0., 1.); }`,
    ),
  );
  gl.attachShader(
    prog,
    shader(
      gl.FRAGMENT_SHADER,
      `#version 300 es
      precision highp float; precision highp sampler3D;
      uniform sampler2D uMap; uniform sampler3D uVol; uniform vec2 uSize; out vec4 o;
      const float BASE = 1.15, THICK = 1.25;
      const vec3 SUN = normalize(vec3(-.42, .62, -.64));
      float density(vec3 p, bool fine){
        float h = (p.y - BASE) / THICK;
        if (h < 0. || h > 1.) return 0.;
        vec3 warp = vec3(texture(uVol, p * .31).r, 0., texture(uVol, p.zxy * .31 + .37).r) - .55;
        float m = texture(uMap, (p.xz + warp.xz * .75) / ${KM}. + .5).r;
        if (m <= .01) return 0.;
        float n = texture(uVol, p * .55).r;
        if (fine) n = n * .66 + texture(uVol, p * 1.7).r * .24 + texture(uVol, p * 4.3).r * .1;
        float d = m * 1.12 - h - (1. - n) * (.5 + .35 * h) * (.35 + m);
        return clamp(d * 5., 0., 1.) * smoothstep(0., .06, h);
      }
      void main(){
        bool cover = gl_FragCoord.y < uSize.y;
        vec2 uv = vec2(gl_FragCoord.x, mod(gl_FragCoord.y, uSize.y)) / uSize;
        float el = pow(uv.y, 1. / .6) * radians(80.);
        float az = uv.x * 6.2831853;
        vec3 rd = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
        float s = max(rd.y, .035);
        float t0 = BASE / s, t1 = min((BASE + THICK) / s, 30.);
        float trans = 1., lit = 0.;
        const int STEPS = 110;
        float dt = (t1 - t0) / float(STEPS);
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        for (int i = 0; i < STEPS; i++) {
          vec3 p = rd * (t0 + (float(i) + j) * dt); p.y = max(p.y, 0.);
          float d = density(p, true);
          if (d > .005) {
            float tau = 0.;
            for (int k = 1; k <= 6; k++) tau += density(p + SUN * .09 * float(k * k) * .45, false) * float(k) * .09;
            float h = (p.y - BASE) / THICK;
            float L = exp(-tau * 3.6) * .62 + exp(-tau * .8) * .38;
            L = L * (.55 + .45 * smoothstep(0., .35, h)) ;
            float a = 1. - exp(-d * dt * 26.);
            lit += trans * a * L; trans *= 1. - a;
            if (trans < .01) break;
          }
        }
        float cov = (1. - trans) * smoothstep(0., .02, el);
        o = vec4(vec3(cover ? cov : lit / max(1. - trans, .02)), 1.);
      }`,
    ),
  );
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.getExtension('OES_texture_float_linear');
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, M, M, 0, gl.RED, gl.FLOAT, map);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, N, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, vol);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.uniform1i(gl.getUniformLocation(prog, 'uMap'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'uVol'), 1);
  gl.uniform2f(gl.getUniformLocation(prog, 'uSize'), W, H);
  gl.viewport(0, 0, W, H * 2);
  gl.enable(gl.SCISSOR_TEST);
  for (let y = 0; y < H * 2; y += 128) {
    gl.scissor(0, y, W, 128);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();
  }
  return canvas.toDataURL('image/webp', quality);
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
const url = await page.evaluate(bakeInPage, { W: WIDTH, H: HEIGHT, quality: QUALITY });
await browser.close();
const bytes = Buffer.from(url.split(',')[1], 'base64');
fs.writeFileSync('public/clouds.webp', bytes);
console.log(`public/clouds.webp: ${(bytes.length / 1024).toFixed(0)} KB`);
