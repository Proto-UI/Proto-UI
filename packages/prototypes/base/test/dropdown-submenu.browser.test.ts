// @vitest-environment node
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/src/content/docs/zh-cn/browser-harness';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let script: string;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import {
          dropdownRoot, dropdownTrigger, dropdownContent, dropdownCheckboxItem,
          dropdownSub, dropdownSubTrigger, dropdownSubContent,
          dropdownRadioGroup, dropdownRadioItem,
        } from './packages/prototypes/base/src/dropdown';
        // Apply owner inputs before custom element upgrade.
        if (document.getElementById('theme')) {
          setElementProps(document.getElementById('theme'), { defaultValue: 'light' });
          const density = document.getElementById('density');
          setElementProps(density, { value: 'compact' });
          density.addEventListener('valueChange', (event) => {
            density.dataset.requested = event.detail.value;
            density.dataset.requestCount = String(Number(density.dataset.requestCount ?? 0) + 1);
          });
          density.addEventListener('acceptDensity', () => {
            setElementProps(density, { value: density.dataset.requested });
          });
          for (const id of ['light', 'dark', 'compact', 'comfortable']) {
            setElementProps(document.getElementById(id), { value: id });
          }
        }
        for (const proto of [
          dropdownRoot, dropdownTrigger, dropdownContent, dropdownCheckboxItem,
          dropdownSub, dropdownSubTrigger, dropdownSubContent,
          dropdownRadioGroup, dropdownRadioItem,
        ]) AdaptToWebComponent(proto);
        const checkbox = document.getElementById('embed');
        if (checkbox) {
          setElementProps(checkbox, { value: 'embed', defaultChecked: false });
          setElementProps(document.getElementById('export'), { value: 'export' });
        }
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'browser',
    tsconfig: 'tsconfig.json',
  });
  script = bundle.outputFiles[0].text;
  browser = await launchBrowser();
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

it('opens a native Dropdown submenu and restores focus on ArrowLeft and Escape', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`
      <base-dropdown-root>
        <base-dropdown-trigger id="share">Share</base-dropdown-trigger>
        <base-dropdown-content>
          <base-dropdown-sub>
            <base-dropdown-sub-trigger id="export">Export</base-dropdown-sub-trigger>
            <base-dropdown-sub-content>
              <base-dropdown-checkbox-item id="embed">Embed Fonts</base-dropdown-checkbox-item>
            </base-dropdown-sub-content>
          </base-dropdown-sub>
        </base-dropdown-content>
      </base-dropdown-root>
    `);
    await page.addScriptTag({ content: script });
    const trigger = page.locator('#share');
    const subTrigger = page.locator('#export');
    const checkbox = page.getByRole('menuitemcheckbox', { name: 'Embed Fonts' });
    const activeId = () => page.evaluate(() => document.activeElement?.id);

    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true');
    await expect.poll(activeId).toBe('export');
    expect(await subTrigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(await subTrigger.getAttribute('aria-expanded')).toBe('false');

    await page.keyboard.press('ArrowRight');
    await expect.poll(() => subTrigger.getAttribute('aria-expanded')).toBe('true');
    await expect.poll(activeId).toBe('embed');
    const submenu = page.locator('base-dropdown-sub-content');
    expect(await submenu.getAttribute('role')).toBe('menu');
    const controlledId = await subTrigger.getAttribute('aria-controls');
    expect(controlledId).toBeTruthy();
    expect(await submenu.getAttribute('id')).toBe(controlledId);
    expect(await checkbox.getAttribute('aria-checked')).toBe('false');
    await page.keyboard.press('Space');
    await expect.poll(() => checkbox.getAttribute('aria-checked')).toBe('true');
    expect(await subTrigger.getAttribute('aria-expanded')).toBe('true');

    for (const key of ['ArrowLeft', 'Escape']) {
      await page.keyboard.press(key);
      await expect.poll(() => subTrigger.getAttribute('aria-expanded')).toBe('false');
      await expect.poll(activeId).toBe('export');
      expect(await trigger.getAttribute('aria-expanded')).toBe('true');
      if (key === 'ArrowLeft') {
        await page.keyboard.press('ArrowRight');
        await expect.poll(activeId).toBe('embed');
      }
    }
    await page.keyboard.press('Escape');
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
    await expect.poll(activeId).toBe('share');
  } finally {
    await page.close();
  }
}, 20_000);

it('isolates native Dropdown radio groups and waits for controlled owner acceptance', async () => {
  const page = await browser.newPage();
  try {
    await page.setContent(`
      <base-dropdown-root>
        <base-dropdown-trigger id="view">View</base-dropdown-trigger>
        <base-dropdown-content>
          <base-dropdown-radio-group id="theme">
            <base-dropdown-radio-item id="light">Light</base-dropdown-radio-item>
            <base-dropdown-radio-item id="dark">Dark</base-dropdown-radio-item>
          </base-dropdown-radio-group>
          <base-dropdown-radio-group id="density">
            <base-dropdown-radio-item id="compact">Compact</base-dropdown-radio-item>
            <base-dropdown-radio-item id="comfortable">Comfortable</base-dropdown-radio-item>
          </base-dropdown-radio-group>
        </base-dropdown-content>
      </base-dropdown-root>
    `);
    await page.addScriptTag({ content: script });
    const trigger = page.locator('#view');
    const light = page.getByRole('menuitemradio', { name: 'Light' });
    const dark = page.getByRole('menuitemradio', { name: 'Dark' });
    const compact = page.getByRole('menuitemradio', { name: 'Compact' });
    const comfortable = page.getByRole('menuitemradio', { name: 'Comfortable' });
    const activeId = () => page.evaluate(() => document.activeElement?.id);

    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(activeId).toBe('light');
    expect(await light.getAttribute('aria-checked')).toBe('true');
    expect(await dark.getAttribute('aria-checked')).toBe('false');
    expect(await compact.getAttribute('aria-checked')).toBe('true');
    expect(await comfortable.getAttribute('aria-checked')).toBe('false');

    await page.keyboard.press('ArrowDown');
    await expect.poll(activeId).toBe('dark');
    expect(await dark.getAttribute('aria-checked')).toBe('false');
    await page.keyboard.press('Space');
    await expect.poll(() => dark.getAttribute('aria-checked')).toBe('true');
    expect(await light.getAttribute('aria-checked')).toBe('false');
    expect(await compact.getAttribute('aria-checked')).toBe('true');
    expect(await comfortable.getAttribute('aria-checked')).toBe('false');
    expect(await trigger.getAttribute('aria-expanded')).toBe('true');

    const density = page.locator('#density');
    expect(await density.getAttribute('data-request-count')).toBeNull();
    await page.keyboard.press('ArrowDown');
    await expect.poll(activeId).toBe('compact');
    await page.keyboard.press('ArrowDown');
    await expect.poll(activeId).toBe('comfortable');
    await page.keyboard.press('Space');
    await expect.poll(() => density.getAttribute('data-requested')).toBe('comfortable');
    expect(await density.getAttribute('data-request-count')).toBe('1');
    expect(await compact.getAttribute('aria-checked')).toBe('true');
    expect(await comfortable.getAttribute('aria-checked')).toBe('false');

    await density.dispatchEvent('acceptDensity');
    await expect.poll(() => comfortable.getAttribute('aria-checked')).toBe('true');
    expect(await compact.getAttribute('aria-checked')).toBe('false');
    expect(await dark.getAttribute('aria-checked')).toBe('true');
    expect(await density.getAttribute('data-request-count')).toBe('1');
    expect(await trigger.getAttribute('aria-expanded')).toBe('true');

    await page.keyboard.press('Escape');
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('false');
    await expect.poll(activeId).toBe('view');
  } finally {
    await page.close();
  }
}, 20_000);
