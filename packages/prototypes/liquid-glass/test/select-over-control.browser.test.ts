// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

/** A list with a column for the tick, in a control whose text starts 12 px in. */
const SOURCE = `
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as parts from './select';
const seen = new Set();
for (const part of Object.values(parts))
  if (part?.setup && !seen.has(part.name)) { seen.add(part.name); AdaptToWebComponent(part); }
const el = (name, props = {}, ...kids) => {
  const node = document.createElement('liquid-glass-select-' + name);
  setElementProps(node, props);
  node.append(...kids);
  return node;
};
window.show = (value, named) => document.body.append(
  el('root', { defaultValue: value },
    el('trigger', {}, el('value')),
    el('content', {}, el('surface', {}, el('viewport', {}, ...['One', 'Two', 'Three'].map((label) =>
      el('item', { value: label, textValue: label }, named ? el('item-text', {}, label) : label)))))));
`;

it('puts the chosen row on the control with a mouse, and falls back where the parts do not allow it', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: SOURCE,
      resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    target: 'es2022',
  });
  const browser = await launchBrowser();
  try {
    const open = async (touch: boolean, named: boolean) => {
      const context = await browser.newContext({ hasTouch: touch, isMobile: touch });
      const page = await context.newPage();
      await page.setContent(`<!doctype html><style>
        body { margin: 0; font: 13px/16px sans-serif }
        liquid-glass-select-root { position: absolute; left: 100px; top: 300px }
        liquid-glass-select-trigger { display: flex; box-sizing: border-box; width: 60px; height: 24px; padding: 4px 12px }
        liquid-glass-select-surface { display: flex; flex-direction: column; width: max-content }
        liquid-glass-select-item { display: flex; box-sizing: border-box; height: 24px; padding: 4px 60px 4px 18px }
        .opacity-0, [data-pui-style~='opacity-0'] { opacity: 0 }
      </style>`);
      await page.addScriptTag({ content: outputFiles[0]!.text });
      await page.evaluate((named) => (window as any).show('Two', named), named);
      await page.waitForTimeout(100);
      const trigger = page.locator('liquid-glass-select-trigger');
      await expect.poll(() => trigger.getAttribute('role')).toBe('combobox');
      expect(await trigger.getAttribute('aria-expanded')).toBe('false');
      // The opening control keeps both its slotted value and the decorative chevron.
      expect(await trigger.locator('liquid-glass-select-value').count()).toBe(1);
      expect(await trigger.locator('svg[aria-hidden="true"] path').getAttribute('d')).toBe(
        'm7 15 5 5 5-5M7 9l5-5 5 5'
      );
      await trigger.click();
      await page.waitForTimeout(900);
      const seen = await page.evaluate(() => {
        const of = (name: string) => document.querySelector<any>(`liquid-glass-select-${name}`)!;
        const row = [...document.querySelectorAll('liquid-glass-select-item')][1]!;
        const [control, value, list, chosen] = [of('trigger'), of('value'), of('surface'), row].map(
          (node) => node.getBoundingClientRect()
        );
        const text = (
          row.querySelector('liquid-glass-select-item-text') ?? row
        ).getBoundingClientRect();
        const { placedBy, alignmentDiagnostic, open } = of('content').getExposes();
        return {
          placedBy: placedBy.get(),
          problem: alignmentDiagnostic.get(),
          open: open.get(),
          covered: of('trigger').getExposes().covered.get(),
          row: chosen.top - control.top,
          text: text.left - value.left,
          wider: list.width > control.width,
          visible: getComputedStyle(of('surface')).visibility,
        };
      });
      expect(await trigger.getAttribute('aria-expanded')).toBe('true');
      if (!touch && named && process.env.PROTO_UI_SELECT_SCREENSHOT)
        await page.screenshot({
          path: process.env.PROTO_UI_SELECT_SCREENSHOT,
          clip: { x: 60, y: 225, width: 245, height: 180 },
        });
      if (!touch && named) {
        const rows = page.locator('liquid-glass-select-item');
        const marks = rows.locator('svg[aria-hidden="true"] path[d="m2.7 8.5 3.5 4 5.9-9"]');
        await expect.poll(() => marks.count()).toBe(1);
        const before = await rows.nth(1).locator('liquid-glass-select-item-text').elementHandle();
        expect(await rows.nth(1).getAttribute('aria-selected')).toBe('true');
        expect(await rows.nth(1).locator('svg path').count()).toBe(1);
        // A new selection moves the single visible mark without replacing the slotted label.
        await rows.nth(2).click();
        await expect.poll(() => rows.nth(2).getAttribute('aria-selected')).toBe('true');
        await expect.poll(() => rows.nth(2).locator('svg path').count()).toBe(1);
        expect(await rows.nth(1).locator('svg path').count()).toBe(0);
        expect(await marks.count()).toBe(1);
        expect(
          await rows
            .nth(1)
            .locator('liquid-glass-select-item-text')
            .evaluate((label, original) => label === original, before)
        ).toBe(true);
      }
      await context.close();
      return seen;
    };
    const shown = { problem: '', open: true, covered: true, visible: 'visible' };
    // The list is wider than the control. Its rows keep their size.
    expect(await open(false, true)).toEqual({
      ...shown,
      placedBy: 'item-aligned',
      row: 0,
      text: 0,
      wider: true,
    });
    expect(await open(false, false)).toMatchObject({ ...shown, placedBy: 'popper' });
    expect(await open(true, true)).toMatchObject({ ...shown, placedBy: 'popper' });
  } finally {
    await browser.close();
  }
}, 90_000);
