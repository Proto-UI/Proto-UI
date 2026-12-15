// @vitest-environment node
import { build } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../../apps/www/test/helpers/browser-harness';

declare global {
  interface Window {
    baseCommands: {
      setElementProps(element: Element, props: Record<string, unknown>): void;
      events: unknown[];
      spaces: boolean[];
    };
  }
}

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let script: string;

beforeAll(async () => {
  const bundle = await build({
    stdin: {
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import button from '@proto.ui/prototypes-base/button';
        import toggle from '@proto.ui/prototypes-base/toggle';
        import { tabsRoot, tabsList, tabsTrigger, tabsContent } from '@proto.ui/prototypes-base/tabs';
        import { dialogRoot, dialogTrigger, dialogContent, dialogClose } from '@proto.ui/prototypes-base/dialog';
        export { setElementProps };
        export const events = [];
        export const spaces = [];
        for (const el of document.querySelectorAll('[data-props]')) {
          setElementProps(el, JSON.parse(el.dataset.props));
        }
        for (const el of document.querySelectorAll('[data-signal]')) {
          el.addEventListener(el.dataset.signal, event => {
            if (event instanceof CustomEvent && event.target === el) {
              events.push([event.type, event.detail]);
            }
          });
        }
        for (const proto of [button, toggle, tabsRoot, tabsList, tabsTrigger, tabsContent,
          dialogRoot, dialogTrigger, dialogContent, dialogClose]) AdaptToWebComponent(proto);
        window.addEventListener('keydown', event => {
          if (event.key === ' ') queueMicrotask(() => spaces.push(event.defaultPrevented));
        });
      `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'browser',
    tsconfig: 'tsconfig.json',
    format: 'iife',
    globalName: 'baseCommands',
  });
  script = bundle.outputFiles[0].text;
  browser = await launchBrowser();
}, 30_000);

afterAll(async () => browser?.close());

async function exercise(
  markup: string,
  run: (page: Awaited<ReturnType<typeof browser.newPage>>) => Promise<void>
) {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  try {
    await page.setContent(markup);
    await page.addScriptTag({ content: script });
    await run(page);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}

it('routes Space once and retains the last accepted Toggle value through disable and withdrawal', async () => {
  await exercise(
    `
    <base-button data-signal="click">Apply</base-button>
    <base-toggle data-signal="activeChange" data-props='{"active":false,"defaultActive":true}'>Pin</base-toggle>
    <button id="outside">Outside</button>
  `,
    async (page) => {
      const apply = page.getByRole('button', { name: 'Apply' });
      const pin = page.getByRole('button', { name: 'Pin' });
      const update = (props: Record<string, boolean>) =>
        pin.evaluate((el, next) => window.baseCommands.setElementProps(el, next), props);
      const pressed = () => pin.getAttribute('aria-pressed');
      const events = () => page.evaluate(() => window.baseCommands.events);
      await apply.focus();
      await page.keyboard.press('Space');
      expect(await events()).toEqual([['click', null]]);
      await pin.focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('Enter');
      expect(await pressed()).toBe('false');
      expect(await events()).toEqual([
        ['click', null],
        ['activeChange', { active: true }],
        ['activeChange', { active: true }],
      ]);
      await update({ active: true, disabled: true });
      await expect.poll(pressed).toBe('true');
      await page.locator('#outside').focus();
      await pin.evaluate((el) => {
        (el as HTMLElement & { getExposes(): { focusSelf(): void } }).getExposes().focusSelf();
      });
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('outside');
      await page.keyboard.press('Space');
      await pin.click({ force: true });
      expect(await pressed()).toBe('true');
      expect(await events()).toHaveLength(3);
      expect(await page.evaluate(() => window.baseCommands.spaces)).toEqual([true, true, false]);
      await update({ defaultActive: false });
      expect(await pressed()).toBe('true');
      await pin.focus();
      await page.keyboard.press('Enter');
      await expect.poll(pressed).toBe('false');
      expect(await events()).toEqual([
        ['click', null],
        ['activeChange', { active: true }],
        ['activeChange', { active: true }],
        ['activeChange', { active: false }],
      ]);
    }
  );
}, 20_000);

it('roves past a disabled tab and waits for the owner before switching the current panel', async () => {
  await exercise(
    `
    <base-tabs-root data-props='{"value":"a","activationMode":"manual"}' data-signal="valueChange">
      <base-tabs-list>
        <base-tabs-trigger data-props='{"value":"a"}'>One</base-tabs-trigger>
        <base-tabs-trigger data-props='{"value":"b","disabled":true}'>Two</base-tabs-trigger>
        <base-tabs-trigger data-props='{"value":"c"}'>Three</base-tabs-trigger>
      </base-tabs-list>
      <base-tabs-content data-props='{"value":"a"}'>First panel</base-tabs-content>
      <base-tabs-content data-props='{"value":"c"}'>Third panel</base-tabs-content>
    </base-tabs-root>
  `,
    async (page) => {
      const one = page.getByRole('tab', { name: 'One' });
      const three = page.getByRole('tab', { name: 'Three' });
      const focused = () => three.evaluate((el) => el === document.activeElement);
      const panel = () => page.getByRole('tabpanel').innerText();
      await one.focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(focused).toBe(true);
      expect(await page.evaluate(() => window.baseCommands.events)).toEqual([]);
      await page.keyboard.press('Space');
      expect(await page.evaluate(() => window.baseCommands.spaces)).toEqual([true]);
      expect(await page.evaluate(() => window.baseCommands.events)).toEqual([
        ['valueChange', { value: 'c' }],
      ]);
      expect(await one.getAttribute('aria-selected')).toBe('true');
      expect(await three.getAttribute('aria-selected')).toBe('false');
      expect(await panel()).toBe('First panel');
      await page
        .locator('base-tabs-root')
        .evaluate((el) =>
          window.baseCommands.setElementProps(el, { value: 'c', activationMode: 'manual' })
        );
      await expect.poll(panel).toBe('Third panel');
      expect(await three.getAttribute('aria-selected')).toBe('true');
      expect(await focused()).toBe(true);
      expect(await page.evaluate(() => window.baseCommands.events)).toEqual([
        ['valueChange', { value: 'c' }],
      ]);
    }
  );
}, 20_000);

it('enters and restores Dialog focus only on accepted keyboard requests', async () => {
  await exercise(
    `
    <base-dialog-root data-signal="openChange" data-props='{"open":false}'>
      <base-dialog-trigger>Open</base-dialog-trigger>
      <base-dialog-content><base-dialog-close>Close</base-dialog-close></base-dialog-content>
    </base-dialog-root>
  `,
    async (page) => {
      const trigger = page.locator('base-dialog-trigger');
      const focused = () => page.evaluate(() => document.activeElement?.localName);
      const publish = (open: boolean) =>
        page
          .locator('base-dialog-root')
          .evaluate((el, next) => window.baseCommands.setElementProps(el, { open: next }), open);
      const openRequest = [
        'openChange',
        { open: true, reason: 'trigger.press', focusReason: 'keyboard' },
      ];
      await trigger.focus();
      await page.keyboard.press('Space');
      expect(await page.evaluate(() => window.baseCommands.spaces)).toEqual([true]);
      expect(await page.evaluate(() => window.baseCommands.events)).toEqual([openRequest]);
      expect(await focused()).toBe('base-dialog-trigger');
      expect(await trigger.getAttribute('aria-expanded')).toBe('false');
      await publish(true);
      await expect.poll(focused).toBe('base-dialog-close');
      await page.keyboard.press('Escape');
      const requests = [
        openRequest,
        ['openChange', { open: false, reason: 'escape', focusReason: 'keyboard' }],
      ];
      await expect.poll(() => page.evaluate(() => window.baseCommands.events)).toEqual(requests);
      expect(await trigger.getAttribute('aria-expanded')).toBe('true');
      await publish(false);
      await expect.poll(focused).toBe('base-dialog-trigger');
      expect(await trigger.getAttribute('aria-expanded')).toBe('false');
      expect(await page.evaluate(() => window.baseCommands.events)).toEqual(requests);
    }
  );
}, 20_000);
