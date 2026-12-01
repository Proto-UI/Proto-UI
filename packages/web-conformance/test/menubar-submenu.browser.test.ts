// @vitest-environment node
import { build } from 'esbuild';
import type { Locator } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launchBrowser } from '../../../apps/www/src/content/docs/zh-cn/browser-harness';
import { renderProtoStyleTokenCss } from '../../cli/src/services/proto-style-css';

let browser: Awaited<ReturnType<typeof launchBrowser>>;
let script: string;

beforeAll(async () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const bundle = await build({
    absWorkingDir: root,
    stdin: {
      contents: `
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import {
          menubarRoot, menubarTrigger, menubarContent, menubarItem,
          menubarSub, menubarSubTrigger, menubarSubContent,
        } from './packages/prototypes/base/src/menubar';

        for (const prototype of [
          menubarRoot, menubarTrigger, menubarContent, menubarItem,
          menubarSub, menubarSubTrigger, menubarSubContent,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props, label = '') => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          element.textContent = label;
          return element;
        };
        const menu = part(menubarRoot, { a11yLabel: 'Project commands' });
        const file = part(menubarTrigger, { value: 'file' }, 'File');
        const edit = part(menubarTrigger, { value: 'edit' }, 'Edit');
        const fileContent = part(menubarContent, { value: 'file' });
        const editContent = part(menubarContent, { value: 'edit' });
        const recent = part(menubarSub, {});
        const recentContent = part(menubarSubContent, {});
        recentContent.append(part(menubarItem, { value: 'doc-1' }, 'Doc 1'));
        recent.append(part(menubarSubTrigger, { value: 'recent' }, 'Open Recent'), recentContent);
        fileContent.append(recent, part(menubarItem, { value: 'new' }, 'New document'));
        editContent.append(part(menubarItem, { value: 'undo' }, 'Undo'));
        menu.append(file, edit, fileContent, editContent);
        document.body.append(menu);
      `,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'browser',
  });
  script = bundle.outputFiles[0]!.text;
  browser = await launchBrowser();
}, 30_000);

afterAll(async () => {
  await browser?.close();
});

const focused = (target: Locator) => target.evaluate((node) => node === document.activeElement);

// Web Component keyboard evidence for T-BASE-MENUBAR-EXTENSIONS-0001-CASE-SUBMENU.
it.each([
  ['ArrowLeft', 'parent item'],
  ['Escape', 'parent item'],
  [null, 'submenu leaf'],
] as const)(
  'arbitrates native submenu keys (%s) before switching panels from a %s',
  async (closeKey, exitFrom) => {
    const page = await browser.newPage();
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    try {
      await page.addStyleTag({ content: renderProtoStyleTokenCss(['hidden']) });
      await page.addScriptTag({ content: script });
      const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
      const file = item('File');
      const edit = item('Edit');
      const recent = item('Open Recent');
      const submenu = page.locator('base-menubar-sub-content');

      await file.focus();
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => focused(recent)).toBe(true);

      await page.keyboard.press('ArrowRight');
      await expect.poll(() => recent.getAttribute('aria-expanded')).toBe('true');
      await expect.poll(() => focused(item('Doc 1'))).toBe(true);
      expect(await file.getAttribute('aria-expanded')).toBe('true');
      expect(await edit.getAttribute('aria-expanded')).toBe('false');
      expect(await submenu.isVisible()).toBe(true);

      if (closeKey) {
        await page.keyboard.press(closeKey);
        await expect.poll(() => recent.getAttribute('aria-expanded')).toBe('false');
        await expect.poll(() => focused(recent)).toBe(true);
        await expect.poll(() => submenu.isVisible()).toBe(false);
        expect(await file.getAttribute('aria-expanded')).toBe('true');
        expect(await edit.getAttribute('aria-expanded')).toBe('false');

        await page.keyboard.press('ArrowDown');
        await expect.poll(() => focused(item('New document'))).toBe(true);
      }
      await page.keyboard.press('ArrowRight');
      if (exitFrom === 'parent item') await expect.poll(() => focused(edit)).toBe(true);
      await expect.poll(() => edit.getAttribute('aria-expanded')).toBe('true');
      expect(await file.getAttribute('aria-expanded')).toBe('false');
      await expect.poll(() => submenu.isVisible()).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  },
  20_000
);
