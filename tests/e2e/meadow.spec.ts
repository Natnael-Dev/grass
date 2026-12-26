import { expect, test, type Page } from '@playwright/test';

type State = ReturnType<NonNullable<Window['__grass']>['debug']['state']>;
const state = (page: Page): Promise<State> => page.evaluate(() => window.__grass!.debug.state());

async function open(page: Page, query = ''): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => {
    const { protocol, host } = new URL(r.url());
    if (protocol.startsWith('http') && host !== 'localhost:4173')
      problems.push(`external: ${host}`);
  });
  await page.goto(`/?debug&fixed&quality=low${query}`);
  await page.waitForFunction(() => window.__grass, null, { timeout: 30_000 });
  return problems;
}

test('grows a varied picture without errors or outside requests', async ({ page }) => {
  const problems = await open(page);
  await expect(page.locator('#fps')).toHaveText(/\d+ FPS/);
  const spread = await page.evaluate(() => {
    const { debug } = window.__grass!;
    debug.freeze(60);
    debug.pose(0.5, 32, 0.36, -0.03);
    const gl = debug.renderer.getContext();
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const row = (y: number): number => {
      const px = new Uint8Array(w * 4);
      gl.readPixels(0, Math.floor(h * y), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px.reduce((a, b) => a + b, 0) / px.length;
    };
    return { sky: row(0.8), grass: row(0.2), error: gl.getError() };
  });
  expect(spread.error).toBe(0);
  expect(spread.sky).toBeGreaterThan(spread.grass + 60);
  expect(spread.grass).toBeGreaterThan(65); // alpha alone would be 64
  expect(problems).toEqual([]);
});

test('strolls by itself, then hands over to the keyboard', async ({ page }) => {
  await open(page);
  const a = await state(page);
  expect(a.strolling).toBe(true);
  await expect(page.locator('#hint')).toHaveClass('shown');
  await expect.poll(async () => (await state(page)).z).toBeLessThan(a.z - 0.4);

  await page.keyboard.down('w');
  const b = await state(page);
  expect(b.strolling).toBe(false);
  await expect(page.locator('#hint')).not.toHaveClass('shown');
  await expect
    .poll(async () => {
      const s = await state(page);
      return Math.hypot(s.x - b.x, s.z - b.z);
    })
    .toBeGreaterThan(0.8);
  await page.keyboard.up('w');

  await page.keyboard.press('c');
  await expect.poll(async () => (await state(page)).crouch).toBeGreaterThan(0.9);
  await page.keyboard.press('f');
  await expect(page.locator('#fps')).toBeHidden();
});

test('stops walking after a Command shortcut swallows the key release', async ({ page }) => {
  await open(page);
  await page.keyboard.down('w');
  await expect
    .poll(() => page.evaluate(() => window.__grass!.debug.player.speed))
    .toBeGreaterThan(1);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'MetaLeft' })));
  await expect
    .poll(() => page.evaluate(() => window.__grass!.debug.player.speed))
    .toBeLessThan(0.1);
});

test('walks in silence where there is no audio', async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'AudioContext'));
  const problems = await open(page);
  await page.keyboard.press('w');
  await page.locator('#sound').click();
  await page.locator('#sound').click();
  expect(problems).toEqual([]);
});

test('looks by dragging and captures the mouse on click', async ({ page }) => {
  await open(page);
  const { yaw } = await state(page);
  await page.mouse.move(300, 130);
  await page.mouse.down();
  await page.mouse.move(100, 130, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).yaw).toBeLessThan(yaw - 0.3);
  expect((await state(page)).strolling).toBe(false);
  await page.mouse.click(300, 130);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('scene');
});

test('starts sound on a gesture and remembers mute', async ({ page }) => {
  await open(page);
  const button = page.getByRole('button', { name: 'Sound' });
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect((await state(page)).audio).toBe(false);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await state(page)).audio).toBe(true);
  await page.reload();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('m');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
});

test('stays inside its frame budget and leaks nothing while exploring', async ({ page }) => {
  await open(page, '&quality=high');
  const visit = (spots: number[][]): Promise<State[]> =>
    page.evaluate((list) => {
      const { debug } = window.__grass!;
      debug.freeze(60);
      return list.map(([x, z, yaw, pitch]) => {
        debug.pose(x!, z!, yaw!, pitch!);
        return debug.state();
      });
    }, spots);
  // Pieces are uploaded when first seen, so only a second identical tour must add nothing.
  const tour = [
    [0, 30, 0.4, 0],
    [0, 30, 3.5, 0],
    [-20, -30, 1.5, -1.3],
    [90, 40, 2, 0.1],
    [-9, -22, -0.6, -0.18],
    [-6, 14.5, 0.5, 0.02],
  ];
  const seen = await visit(tour);
  for (const s of seen) {
    expect(s.calls).toBeLessThanOrEqual(75);
    expect(s.triangles).toBeLessThanOrEqual(1_500_000);
  }
  const again = await visit(tour);
  expect(again.at(-1)!.geometries).toBe(seen.at(-1)!.geometries);
  expect(again.at(-1)!.textures).toBe(seen.at(-1)!.textures);
});

test('survives a lost graphics context', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const gl = window.__grass!.debug.renderer.getContext();
    const ext = gl.getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 600);
  });
  await expect(page.locator('#cover')).toHaveClass('failed');
  await expect(page.locator('#cover')).toHaveClass('gone', { timeout: 20_000 });
  const { z } = await state(page);
  await expect.poll(async () => (await state(page)).z).not.toBe(z);
});

test('cleans up after itself', async ({ page }) => {
  await open(page);
  const left = await page.evaluate(() => {
    const app = window.__grass!;
    app.dispose();
    return app.debug.state();
  });
  expect(left.geometries).toBe(0);
  expect(left.textures).toBeLessThanOrEqual(2); // three.js keeps shared fallbacks
});

test('explains itself without WebGL 2', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto('/');
  await expect(page.locator('#cover-text')).toContainText('WebGL 2');
  await expect(page.getByRole('button')).toHaveCount(0);
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('waits for the visitor instead of moving the camera', async ({ page }) => {
    await open(page);
    const a = await state(page);
    await page.waitForTimeout(800);
    const b = await state(page);
    expect([b.x, b.z, b.yaw]).toEqual([a.x, a.z, a.yaw]);
  });
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 560 } });
  test('walks with the left thumb, looks with the right, crouches on double-tap', async ({
    page,
  }) => {
    await open(page);
    await expect(page.locator('#hint')).toContainText('Left thumb');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, points: [number, number, number][]): Promise<unknown> =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
      });
    const a = await state(page);
    await touch('touchStart', [[1, 90, 420]]);
    await touch('touchMove', [[1, 90, 370]]);
    await expect(page.locator('#stick')).toHaveClass('shown');
    await expect
      .poll(async () => {
        const s = await state(page);
        return Math.hypot(s.x - a.x, s.z - a.z);
      })
      .toBeGreaterThan(0.6);
    const b = await state(page);
    await touch('touchStart', [
      [1, 90, 370],
      [2, 280, 300],
    ]);
    await touch('touchMove', [
      [1, 90, 370],
      [2, 220, 300],
    ]);
    await touch('touchMove', [
      [1, 90, 370],
      [2, 180, 300],
    ]);
    await touch('touchEnd', []);
    await expect(page.locator('#stick')).not.toHaveClass('shown');
    await expect.poll(async () => (await state(page)).yaw - b.yaw).toBeGreaterThan(0.2);
    // Sent together: awaiting each event would space the taps by whole software-rendered frames.
    await Promise.all([
      touch('touchStart', [[3, 280, 300]]),
      touch('touchEnd', []),
      touch('touchStart', [[4, 280, 300]]),
      touch('touchEnd', []),
    ]);
    await expect.poll(async () => (await state(page)).crouch).toBeGreaterThan(0.8);
  });
});

test('starts again at a lower quality when the graphics context stays lost', async ({ page }) => {
  // The starting tier depends on the machine, so pin what it reports: eight cores means high.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
  });
  await page.goto('/?debug&fixed');
  await page.waitForFunction(() => window.__grass, null, { timeout: 60_000 });
  const reloaded = page.waitForEvent('load', { timeout: 30_000 });
  await page.evaluate(() => {
    window.__grass!.debug.renderer.getContext().getExtension('WEBGL_lose_context')!.loseContext();
  });
  await reloaded;
  expect(await page.evaluate(() => localStorage.getItem('grass:ceiling'))).toMatch(/^medium@/);
});
