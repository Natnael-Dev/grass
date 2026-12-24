// Measures what can be measured without a real GPU: load time, main-thread work, draw calls,
// triangles and heap growth. Software rendering manages too few frames for a fair script time, so that
// part runs with every draw call kept but almost no triangles in it. Frame rate on real hardware is what the FPS pill in the app is for.
// Usage: npm run build && npm run perf
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const server = await preview({ preview: { port: 4188 } });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-precise-memory-info',
    '--js-flags=--expose-gc',
  ],
});
const rows = [];
for (const quality of ['low', 'medium', 'high']) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto(`http://localhost:4188/?debug&fixed&quality=${quality}`);
  await page.waitForFunction(() => window.__grass);
  const ready = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1500);
  await page.keyboard.down('w');
  const heap = () => page.evaluate(() => (globalThis.gc(), performance.memory.usedJSHeapSize));
  const before = await heap();
  await page.waitForTimeout(6000);
  const after = await heap();
  const s = await page.evaluate(() => window.__grass.debug.state());
  await page.evaluate(() => {
    const { debug } = window.__grass;
    debug.scene.traverse((o) => o.isMesh && o.geometry.setDrawRange(0, 3));
    debug.state().workLog.length = 0;
  });
  await page.waitForTimeout(6000);
  const log = await page.evaluate(() => window.__grass.debug.state().workLog);
  const work = log.slice(log.length >> 2).sort((a, b) => a - b); // skip the warm-up
  rows.push({
    quality,
    'ready ms': Math.round(ready),
    'draw calls': s.calls,
    'triangles k': Math.round(s.triangles / 1000),
    'JS ms median': +work[work.length >> 1].toFixed(2),
    'JS ms p95': +work[Math.floor(work.length * 0.95)].toFixed(2),
    'heap growth KB': Math.round((after - before) / 1024),
    frames: work.length,
  });
  await page.close();
}
console.table(rows);
await browser.close();
await new Promise((done) => server.httpServer.close(done));
process.exit(0);
