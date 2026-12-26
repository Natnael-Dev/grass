import { expect, test, type Page } from '@playwright/test';

type App = NonNullable<Window['__grass']>;
type State = ReturnType<App['debug']['state']>;
const state = (page: Page): Promise<State> => page.evaluate(() => window.__grass!.debug.state());

async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto('/?debug&fixed&quality=low');
  await page.waitForFunction(() => window.__grass, null, { timeout: 30_000 });
  return problems;
}

test('picks a flower and puts it down again', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { debug } = window.__grass!;
    const p = debug.flora.nearest(-7, 24, 9, (k) => k === 0)!;
    debug.pose(p.x, p.z + 0.75, 0, -0.4);
  });
  await expect(page.locator('#prompt')).toContainText('Pick the');
  await page.keyboard.press('e');
  await expect.poll(async () => (await state(page)).flowers).toBe(1);
  await page.keyboard.press('q');
  await expect.poll(async () => (await state(page)).flowers).toBe(0);
});

test('blows the seeds off a dandelion', async ({ page }) => {
  await open(page);
  const [before, after] = await page.evaluate(() => {
    const { debug } = window.__grass!;
    const clock = (): ReturnType<typeof debug.flora.nearest> =>
      debug.flora.nearest(0, 0, 60, (k) => k === 4);
    const p = clock()!;
    debug.pose(p.x, p.z + 0.75, 0, -0.4);
    const seen = debug.flora.nearest(p.x, p.z, 0.1, (k) => k === 4);
    debug.act('use');
    return [seen !== null, debug.flora.nearest(p.x, p.z, 0.01, (k) => k === 4) === null];
  });
  expect(before).toBe(true);
  expect(after).toBe(true);
  expect((await state(page)).found).toContain('seeds');
});

test('swings, sits on the bench and lies down', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { debug } = window.__grass!;
    debug.pose(-8.4, 10.8, 0, 0);
    debug.act('use');
  });
  expect((await state(page)).seat).toBe('swing');
  const travel = await page.evaluate(() => {
    const { debug } = window.__grass!;
    const z: number[] = [];
    for (let i = 0; i < 12; i++) {
      debug.skip(0.3);
      z.push(debug.player.z);
    }
    return Math.max(...z) - Math.min(...z);
  });
  expect(travel).toBeGreaterThan(0.3);
  const last = await page.evaluate(() => {
    const { debug } = window.__grass!;
    debug.act('use');
    debug.pose(28, 8, 0, 0);
    debug.act('use');
    const { seat } = debug.state();
    debug.act('lie');
    debug.skip(3);
    return { seat, now: debug.state() };
  });
  expect(last.seat).toBe('bench');
  expect(last.now.seat).toBe(null);
  expect(last.now.lie).toBeGreaterThan(0.9);
});

test('changes the time of day, brings rain and flies the kite from the menu', async ({ page }) => {
  const problems = await open(page);
  const choose = async (name: RegExp): Promise<void> => {
    await page.getByRole('button', { name: 'Things to do' }).click();
    await page.locator('#menu').getByRole('button', { name }).click();
    await expect(page.locator('#menu')).toBeHidden();
  };
  await choose(/Time of day/);
  await expect(page.locator('#toast')).toHaveText('Misty morning');
  await expect.poll(async () => (await state(page)).mood, { timeout: 15_000 }).toBe('morning');
  await choose(/Rain/);
  await expect.poll(async () => (await state(page)).rain).toBeGreaterThan(0);
  await choose(/Fly a kite/);
  await expect.poll(async () => (await state(page)).found).toContain('kite');
  await page.evaluate(() => window.__grass!.debug.setMood('night'));
  await expect.poll(async () => (await state(page)).mood).toBe('night');
  expect(problems).toEqual([]);
});

test('fills the journal and keeps it for the next visit', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.__grass!.debug.act('kite'));
  await page.keyboard.press('j');
  const journal = page.getByRole('region', { name: 'Journal' });
  await expect(journal).toContainText('Flying a kite');
  await expect(journal.locator('li')).toHaveCount(28);
  await page.keyboard.press('Escape');
  await expect(journal).toBeHidden();
  await page.reload();
  await page.waitForFunction(() => window.__grass);
  expect((await state(page)).found).toContain('kite');
});

test('takes a photo and returns to the walk', async ({ page }) => {
  const problems = await open(page);
  await page.keyboard.press('p');
  await expect(page.locator('#camera')).toBeVisible();
  await expect(page.locator('#more')).toBeHidden();
  await page.getByLabel('Zoom').fill('0.5');
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save photo' }).click();
  expect((await saved).suggestedFilename()).toMatch(/^meadow-\d+\.png$/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#camera')).toBeHidden();
  await expect(page.locator('#more')).toBeVisible();
  expect(problems).toEqual([]);
});

test('animals notice the visitor', async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(() => {
    const { debug } = window.__grass!;
    debug.pose(-44, 22, 0, 0);
    debug.skip(4);
    return debug.state().found;
  });
  expect(seen).toContain('deer');
});

test('keeps the cursor and the arrow keys for the camera panel', async ({ page }) => {
  await open(page);
  await page.keyboard.press('p');
  await page.locator('canvas').click({ position: { x: 100, y: 100 } });
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  const zoom = page.getByLabel('Zoom');
  await zoom.fill('0.5');
  await zoom.press('ArrowRight');
  expect(Number(await zoom.inputValue())).toBeGreaterThan(0.5);
});

test('scrolls the journal with the arrow keys instead of walking', async ({ page }) => {
  await open(page);
  await page.keyboard.press('j');
  await expect(page.locator('#pages')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.locator('#pages').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('j');
  await expect(page.locator('#journal')).toBeHidden();
});

test('can still be muted when storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
  });
  await open(page);
  const sound = page.locator('#sound');
  const before = await sound.getAttribute('aria-pressed');
  await page.keyboard.press('m');
  await expect(sound).not.toHaveAttribute('aria-pressed', before ?? '');
});
