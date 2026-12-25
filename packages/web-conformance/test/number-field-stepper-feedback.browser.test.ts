// @vitest-environment node
import { build } from 'esbuild';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../apps/www/test/helpers/browser-harness';
import { BRUTALIST_THEME_CSS } from '../../cli/src/legacy/type';
import { collectProtoStyleTokens } from '../../cli/src/services/prototype-style-tokens';
import {
  renderPrefixedThemeCss,
  renderProtoStyleTokenCss,
} from '../../cli/src/services/proto-style-css';
import type { NumberFieldRootProps } from '../../prototypes/base/src/number-field';
import { renderThemeCss } from '../../prototypes/liquid-glass/src/theme';

declare global {
  interface Window {
    stepper: { changes: Array<number | null>; patch(props: NumberFieldRootProps): void };
  }
}

const THEMES = {
  brutalist: () => renderPrefixedThemeCss(BRUTALIST_THEME_CSS),
  'liquid-glass': renderThemeCss,
} as const;
type Family = keyof typeof THEMES;
let browser: Browser;
beforeAll(async () => {
  browser = await launchBrowser();
}, 30_000);
afterAll(async () => browser?.close());

async function mount(page: Page, family: Family) {
  const tokens = await collectProtoStyleTokens(`packages/prototypes/${family}/src/number-field`);
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import * as parts from './packages/prototypes/${family}/src/number-field';
        import { AdaptToWebComponent } from './packages/adapters/web-component/src/adapt';
        import { setElementProps } from './packages/adapters/web-component/src/props';
        const create = (part, text = '') => {
          const element = new (AdaptToWebComponent(part, { shadow: false }))();
          element.append(text);
          return element;
        };
        const root = create(parts.numberFieldRoot);
        const increment = create(parts.numberFieldIncrement, '+');
        const decrement = create(parts.numberFieldDecrement, '-');
        increment.id = 'increment';
        decrement.id = 'decrement';
        let props = { defaultValue: 20, step: 2 };
        window.stepper = {
          changes: [],
          patch(next) {
            props = { ...props, ...next };
            setElementProps(root, props);
          },
        };
        window.stepper.patch({});
        root.addEventListener('valueChange', (event) => {
          if (event instanceof CustomEvent) window.stepper.changes.push(event.detail.value);
        });
        root.append(
          create(parts.numberFieldLabel, 'Quantity'),
          decrement,
          create(parts.numberFieldInput),
          increment
        );
        document.querySelector('main').append(root);
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    tsconfig: 'tsconfig.json',
  });
  await page.setContent('<main style="padding:80px"></main>');
  await page.addStyleTag({
    content: `${THEMES[family]()}\n${renderProtoStyleTokenCss(tokens as string[])}`,
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  await expect.poll(() => page.locator('input').inputValue()).toBe('20');
}

async function background(target: Locator) {
  await target.evaluate(async (element) => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))
    );
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  return target.evaluate((element) => getComputedStyle(element).backgroundColor);
}

it.each([
  ['brutalist', 'increment', 22, 24],
  ['liquid-glass', 'decrement', 18, 16],
] as const)(
  '%s shows a held %s, steps once on release, and nothing when cancelled or disabled',
  async (family, part, stepped, proposed) => {
    const page = await browser.newPage({ colorScheme: 'light' });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    const changes = () => page.evaluate(() => window.stepper.changes);
    const patch = (props: NumberFieldRootProps) =>
      page.evaluate((next) => window.stepper.patch(next), props);
    try {
      await mount(page, family);
      const target = page.locator(`#${part}`);
      await target.hover();
      const resting = await background(target);
      await page.mouse.down();
      const held = await background(target);
      expect(held).not.toBe(resting);
      expect(await changes()).toEqual([]);
      await page.mouse.up();
      expect(await background(target)).toBe(resting);
      expect(await changes()).toEqual([stepped]);
      expect(await page.locator('input').inputValue()).toBe(String(stepped));

      // A pointer that leaves takes the press with it.
      await page.mouse.down();
      expect(await background(target)).toBe(held);
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await target.hover();
      expect(await background(target)).toBe(resting);
      expect(await changes()).toEqual([stepped]);

      await patch({ disabled: true });
      await page.mouse.down();
      expect(await background(target)).not.toBe(held);
      await page.mouse.up();
      expect(await changes()).toEqual([stepped]);

      // An owner that holds the value may refuse the step.
      await patch({ disabled: false, value: stepped });
      await target.click();
      expect(await changes()).toEqual([stepped, proposed]);
      expect(await page.locator('input').inputValue()).toBe(String(stepped));
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  },
  30_000
);
