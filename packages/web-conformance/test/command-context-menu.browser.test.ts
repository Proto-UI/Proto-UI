// @vitest-environment node
import {
  bundlePageScript,
  expectGroupRebinding,
  readState,
  recordEvents,
  setOwnerProps,
} from './fixtures/search-menu-browser';
import type { WebComponentAdapterElement } from '@proto.ui/adapter-web-component';
import type { commandRoot } from '../../prototypes/base/src/command';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from '../../../apps/www/src/content/docs/zh-cn/browser-harness';
import { renderProtoStyleTokenCss } from '../../cli/src/services/proto-style-css';

type Family = 'base' | 'shadcn' | 'brutalist';
const families: Family[] = ['base', 'shadcn', 'brutalist'];
let browser: Browser;
let scriptA: string;
let scriptB: string;

beforeAll(async () => {
  scriptA = await bundlePageScript(`

        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as base from './packages/prototypes/base/src/command';
        import * as shadcn from './packages/prototypes/shadcn/src/command';
        import * as brutalist from './packages/prototypes/brutalist/src/command';
        const all = { base, shadcn, brutalist };
        const {
          commandRoot, commandInput, commandContent, commandItem, commandEmpty,
          commandGroup, commandLabel, commandSeparator,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          commandRoot, commandInput, commandContent, commandItem, commandEmpty,
          commandGroup, commandLabel, commandSeparator,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label) => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          if (label !== undefined) element.textContent = label;
          return element;
        };
        const item = (value, textValue, options = {}) =>
          part(commandItem, { value, textValue, ...options }, textValue);
        const group = (testid, labelText, ...children) => {
          const element = part(commandGroup);
          element.dataset.testid = testid;
          element.append(part(commandLabel, {}, labelText), ...children);
          return element;
        };

        // Grouping root: authored mixed order, a disabled item, and a nested root that must stay isolated.
        const menu = part(commandRoot, { defaultActiveValue: 'open' });
        menu.dataset.testid = 'menu-root';
        const menuContent = part(commandContent);
        menuContent.dataset.testid = 'menu-content';
        const nestedRoot = part(commandRoot);
        nestedRoot.dataset.testid = 'nested-root';
        const nestedContent = part(commandContent);
        nestedContent.append(part(commandLabel, {}, 'Nested Orphan'), item('nested-cmd', 'Nested Command'));
        nestedRoot.append(part(commandInput, { a11yLabel: 'Nested command' }), nestedContent);
        const separator = part(commandSeparator);
        separator.dataset.testid = 'menu-separator';
        separator.append(document.createElement('span'));
        const empty = part(commandEmpty, {}, 'No commands');
        empty.dataset.testid = 'menu-empty';
        menuContent.append(
          item('quick', 'Quick Action'),
          group('files', 'Files', item('open', 'Open File'), item('save', 'Save File', { disabled: true })),
          separator,
          group('navigation', 'Navigation', item('settings', 'Open Settings'), nestedRoot),
          empty,
        );
        menu.append(part(commandInput, { a11yLabel: 'Command search' }), menuContent);

        // Controlled root: the owner only commits requested moves when data-accept is set.
        const controlled = part(commandRoot, { activeValue: 'two' });
        controlled.dataset.testid = 'controlled-root';
        const requested = [];
        const executed = [];
        controlled.addEventListener('activeValueChange', (event) => {
          requested.push(event.detail);
          controlled.dataset.requested = JSON.stringify(requested);
          if (controlled.dataset.accept === 'true')
            setElementProps(controlled, { activeValue: event.detail.value });
        });
        controlled.addEventListener('execute', (event) => {
          executed.push(event.detail);
          controlled.dataset.executed = JSON.stringify(executed);
        });
        const controlledContent = part(commandContent);
        controlledContent.dataset.testid = 'controlled-content';
        controlledContent.append(
          item('one', 'One'),
          item('two', 'Two'),
          item('three', 'Three'),
          item('locked', 'Locked', { disabled: true }),
        );
        controlled.append(part(commandInput, { a11yLabel: 'Controlled command' }), controlledContent);

        document.body.append(menu, controlled);
  `);
  scriptB = await bundlePageScript(`

        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as base from './packages/prototypes/base/src/context-menu';
        import * as shadcn from './packages/prototypes/shadcn/src/context-menu';
        import * as brutalist from './packages/prototypes/brutalist/src/context-menu';

        const all = { base, shadcn, brutalist };
        const {
          contextMenuRoot, contextMenuTrigger, contextMenuContent, contextMenuItem,
          contextMenuGroup, contextMenuLabel, contextMenuSeparator, contextMenuCheckboxItem,
          contextMenuRadioGroup, contextMenuRadioItem, contextMenuSub, contextMenuSubTrigger,
          contextMenuSubContent,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          contextMenuRoot, contextMenuTrigger, contextMenuContent, contextMenuItem,
          contextMenuGroup, contextMenuLabel, contextMenuSeparator, contextMenuCheckboxItem,
          contextMenuRadioGroup, contextMenuRadioItem, contextMenuSub, contextMenuSubTrigger,
          contextMenuSubContent,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label) => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          if (label !== undefined) element.textContent = label;
          return element;
        };

        const root = part(contextMenuRoot);
        root.dataset.testid = 'menu-root';
        const trigger = part(contextMenuTrigger, {}, 'Canvas');
        trigger.dataset.testid = 'canvas';
        trigger.style.cssText = 'display:block;width:240px;height:140px;';
        const content = part(contextMenuContent);
        content.dataset.testid = 'menu-content';

        const layers = part(contextMenuGroup);
        layers.dataset.testid = 'layers';
        layers.append(
          part(contextMenuLabel, {}, 'Layers'),
          part(contextMenuCheckboxItem, { value: 'rulers', defaultChecked: false }, 'Show Rulers'),
        );
        const separator = part(contextMenuSeparator);
        separator.dataset.testid = 'menu-separator';

        const units = part(contextMenuRadioGroup, { defaultValue: 'px', a11yLabel: 'Units' });
        units.append(
          part(contextMenuRadioItem, { value: 'px' }, 'Pixels'),
          part(contextMenuRadioItem, { value: 'rem' }, 'REM'),
        );
        const grid = part(contextMenuRadioGroup, { value: 'md', a11yLabel: 'Grid' });
        grid.dataset.testid = 'grid';
        const requests = [];
        grid.addEventListener('valueChange', (event) => {
          requests.push(event.detail);
          grid.dataset.requests = JSON.stringify(requests);
          if (grid.dataset.accept === 'true')
            setElementProps(grid, { value: event.detail.value, a11yLabel: 'Grid' });
        });
        grid.append(
          part(contextMenuRadioItem, { value: 'sm' }, 'Compact'),
          part(contextMenuRadioItem, { value: 'md' }, 'Default'),
        );

        const submenu = (value, text, ...items) => {
          const sub = part(contextMenuSub);
          const subContent = part(contextMenuSubContent);
          subContent.dataset.testid = value + '-content';
          subContent.append(...items);
          sub.append(part(contextMenuSubTrigger, { value }, text), subContent);
          return sub;
        };
        const arrange = submenu('arrange', 'Arrange', part(contextMenuItem, { value: 'front' }, 'Bring to Front'));
        const snap = part(contextMenuCheckboxItem, { value: 'snap', checked: false }, 'Snap to Grid');
        const layout = submenu('layout', 'Layout', snap);
        content.append(layers, separator, units, grid, arrange, layout);
        root.append(trigger, content);
        document.body.append(root);
  `);
}, 480_000);

beforeAll(async () => {
  browser = await launchBrowser();
}, 180_000);

afterAll(async () => {
  await browser?.close();
}, 180_000);

const browserTestFor = (family: Family, script: () => string) =>
  it.extend<{ page: Page }>({
    page: async ({}, use) => {
      const page = await browser.newPage();
      const errors: Error[] = [];
      page.setDefaultTimeout(10_000);
      page.on('pageerror', (error) => errors.push(error));
      try {
        await page.setContent(`<html data-family="${family}"></html>`);
        await page.addStyleTag({
          content: renderProtoStyleTokenCss(['hidden', 'flex', 'inline-flex']),
        });
        await page.addScriptTag({ content: script() });
        await use(page);
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    },
  });

const activeDescendant = (editor: Locator) => editor.getAttribute('aria-activedescendant');
const replaceText = async (page: Page, editor: Locator, text: string) => {
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  if (text) await page.keyboard.type(text);
};
const setActiveValue = (root: Locator, value: string) =>
  root.evaluate(
    (node, next) =>
      (node as WebComponentAdapterElement<typeof commandRoot>)
        .getExposes()
        .setActiveValue(next, 'shortcut'),
    value
  );

const lastRecord = (root: Locator, key: 'requested' | 'executed') =>
  root.evaluate(
    (node, name) => JSON.parse((node as HTMLElement).dataset[name] ?? '[]').at(-1),
    key
  );

describe.each(families)('%s Command', (family) => {
  const browserTest = browserTestFor(family, () => scriptA);

  // T-BASE-COMMAND-0001-CASE-GROUPING.
  browserTest(
    'names scoped groups, keeps authored order over disabled and decorative parts, and hides empty groups',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Command search' });
      const files = page.getByTestId('files');
      const navigation = page.getByTestId('navigation');
      const nested = page.getByTestId('nested-root');
      const separator = page.getByTestId('menu-separator');
      const empty = page.getByTestId('menu-empty');
      const filesLabelId = await files.getByText('Files', { exact: true }).getAttribute('id');
      const navigationLabelId = await navigation
        .getByText('Navigation', { exact: true })
        .getAttribute('id');
      const option = (name: string) => page.getByRole('option', { name, exact: true });

      expect(await files.getAttribute('role')).toBe('group');
      expect(await navigation.getAttribute('role')).toBe('group');
      expect(filesLabelId).toBeTruthy();
      expect(navigationLabelId).toBeTruthy();
      expect(await files.getAttribute('aria-labelledby')).toBe(filesLabelId);
      expect(await navigation.getAttribute('aria-labelledby')).toBe(navigationLabelId);
      expect(await nested.getAttribute('role')).toBeNull();
      expect(await nested.getAttribute('aria-labelledby')).toBeNull();
      expect(await separator.getAttribute('aria-hidden')).toBe('true');
      expect(await separator.evaluate((node) => node.childNodes.length)).toBe(0);
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });

      const quickId = await option('Quick Action').getAttribute('id');
      const openId = await option('Open File').getAttribute('id');
      const settingsId = await option('Open Settings').getAttribute('id');
      await editor.press('Home');
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(quickId);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(openId);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(settingsId);

      await replaceText(page, editor, 'settings');
      await expect.poll(() => files.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('true');
      expect(await navigation.getAttribute('aria-hidden')).toBe('false');
      expect(await activeDescendant(editor)).toBe(settingsId);

      await replaceText(page, editor, 'Nested Command');
      await expect
        .poll(() => navigation.getAttribute('aria-hidden'), { timeout: 5_000 })
        .toBe('true');
      await empty.waitFor({ state: 'visible', timeout: 5_000 });
      expect(await activeDescendant(editor)).toBeNull();

      await replaceText(page, editor, '');
      await expect.poll(() => files.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('false');
      expect(await navigation.getAttribute('aria-hidden')).toBe('false');
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });
      await expectGroupRebinding(navigation, files, 'Navigation', 'Files', 'Open Settings');
    },
    120_000
  );

  // T-BASE-COMMAND-0001-CASE-CONTROLLED-ACTIVE.
  browserTest(
    'starts at defaultActiveValue and reports programmatic, keyboard and pointer moves',
    async ({ page }) => {
      const root = page.getByTestId('menu-root');
      const editor = page.getByRole('combobox', { name: 'Command search' });
      const expectActive = async (name: string) => {
        const option = page.getByRole('option', { name, exact: true, selected: true });
        expect(await activeDescendant(editor)).toBe(await option.getAttribute('id'));
      };
      const changes = await recordEvents(root, 'activeValueChange');
      await expectActive('Open File');
      expect(await setActiveValue(root, 'settings')).toBe(true);
      await expectActive('Open Settings');
      expect(await setActiveValue(root, 'save')).toBe(false);
      await editor.press('Home');
      await expectActive('Quick Action');
      await page.getByRole('option', { name: 'Open File' }).hover();
      await expectActive('Open File');
      expect(await changes()).toEqual([
        { value: 'settings', reason: 'shortcut' },
        { value: 'quick', reason: 'keyboard' },
        { value: 'open', reason: 'pointer' },
      ]);
    }
  );

  browserTest(
    'keeps the owner-controlled active item until the owner commits, then activates and executes',
    async ({ page }) => {
      const root = page.getByTestId('controlled-root');
      const editor = page.getByRole('combobox', { name: 'Controlled command' });
      const content = page.getByTestId('controlled-content');
      const option = (name: string) => content.getByRole('option', { name, exact: true });
      const oneId = await option('One').getAttribute('id');
      const twoId = await option('Two').getAttribute('id');
      const threeId = await option('Three').getAttribute('id');
      await page.addStyleTag({
        content: `
        [data-testid="controlled-content"] { display: block; height: 40px; overflow-y: auto; }
        [data-testid="controlled-content"] [role="option"] { display: block; height: 20px; }
      `,
      });
      const scrollTop = () => content.evaluate((node) => node.scrollTop);
      const threeInView = () =>
        option('Three').evaluate((node) => {
          const list = node.closest('[role="listbox"]')!.getBoundingClientRect();
          const item = node.getBoundingClientRect();
          return item.top >= list.top && item.bottom <= list.bottom;
        });
      expect(await threeInView()).toBe(false);
      expect(await scrollTop()).toBe(0);
      await editor.focus();
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(twoId);

      // Owner refuses: the request is emitted, the active item does not move.
      await page.keyboard.press('ArrowDown');
      await expect
        .poll(() => lastRecord(root, 'requested'), { timeout: 5_000 })
        .toEqual({
          value: 'three',
          reason: 'keyboard',
        });
      expect(await activeDescendant(editor)).toBe(twoId);
      expect(await setActiveValue(root, 'three')).toBe(true);
      expect(await lastRecord(root, 'requested')).toEqual({ value: 'three', reason: 'shortcut' });
      expect(await activeDescendant(editor)).toBe(twoId);
      expect(await threeInView()).toBe(false);
      expect(await scrollTop()).toBe(0);
      await option('One').hover();
      await expect
        .poll(() => lastRecord(root, 'requested'), { timeout: 5_000 })
        .toEqual({
          value: 'one',
          reason: 'pointer',
        });
      expect(await activeDescendant(editor)).toBe(twoId);

      // Owner commits: the move is applied and Enter executes the active item.
      await root.evaluate((node) => {
        (node as HTMLElement).dataset.accept = 'true';
      });
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(threeId);
      await expect.poll(threeInView).toBe(true);
      await page.keyboard.press('Enter');
      await expect
        .poll(() => lastRecord(root, 'executed'), { timeout: 5_000 })
        .toEqual({
          value: 'three',
          textValue: 'Three',
          reason: 'keyboard',
        });

      // Pointer activation executes the clicked item.
      await option('One').click();
      await expect
        .poll(() => lastRecord(root, 'executed'), { timeout: 5_000 })
        .toEqual({
          value: 'one',
          textValue: 'One',
          reason: 'pointer',
        });
      await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(oneId);

      const expectCleared = async () => {
        expect(await readState(root, 'activeValue')).toBe('');
        expect(await activeDescendant(editor)).toBeNull();
        expect(
          await content.getByRole('option', { selected: true, includeHidden: true }).count()
        ).toBe(0);
      };
      await replaceText(page, editor, 'two');
      await expectCleared();
      await replaceText(page, editor, '');
      expect(await activeDescendant(editor)).toBe(oneId);
      for (const invalid of ['', 'locked']) {
        await setOwnerProps(root, { activeValue: invalid });
        await expectCleared();
        await setOwnerProps(root, { activeValue: 'two' });
        expect(await activeDescendant(editor)).toBe(twoId);
      }
    },
    120_000
  );

  if (family !== 'base')
    browserTest(
      'projects its own family surface tokens on the list content',
      async ({ page }) => {
        const styles =
          (await page.getByTestId('menu-content').getAttribute('data-pui-style')) ?? '';
        expect(styles.split(/\s+/)).toContain(
          family === 'shadcn' ? 'overflow-y-auto' : 'max-h-[18.75rem]'
        );
      },
      60_000
    );
});

const focused = (target: Locator) =>
  expect
    .poll(() => target.evaluateAll(([node]) => node === document.activeElement), { timeout: 5_000 })
    .toBe(true);

describe.each(families)('%s Context Menu', (family) => {
  const browserTest = browserTestFor(family, () => scriptB);

  // T-BASE-CONTEXT-MENU-EXTENSIONS-0001-CASE-GROUPING-CHECKBOX-RADIO and CASE-SUBMENU.
  browserTest(
    'opens on a real context press, commits checks and radios in place, and closes with its Submenu',
    async ({ page }) => {
      const canvas = page.getByTestId('canvas');
      const content = page.getByTestId('menu-content');
      const layers = page.getByTestId('layers');
      const separator = page.getByTestId('menu-separator');
      const rulers = page.getByRole('menuitemcheckbox', { name: 'Show Rulers', exact: true });
      const radio = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
      const arrange = page.getByRole('menuitem', { name: 'Arrange', exact: true });
      const front = page.getByRole('menuitem', { name: 'Bring to Front', exact: true });
      const subContent = page.getByTestId('arrange-content');
      const grid = page.getByTestId('grid');

      await content.waitFor({ state: 'hidden', timeout: 5_000 });
      await canvas.click({ button: 'right' });
      await content.waitFor({ state: 'visible', timeout: 5_000 });

      const labelId = await layers.getByText('Layers', { exact: true }).getAttribute('id');
      expect(await layers.getAttribute('role')).toBe('group');
      expect(labelId).toBeTruthy();
      expect(await layers.getAttribute('aria-labelledby')).toBe(labelId);
      await layers.getByText('Layers', { exact: true }).evaluate((label) => {
        const duplicate = document.createElement(label.localName);
        duplicate.textContent = 'Other layers';
        label.after(duplicate);
      });
      await expect.poll(() => layers.getAttribute('aria-labelledby')).toBeNull();
      await layers.getByText('Other layers', { exact: true }).evaluate((label) => label.remove());
      await expect.poll(() => layers.getAttribute('aria-labelledby')).toBe(labelId);
      expect(await separator.getAttribute('role')).toBe('separator');
      expect(await rulers.getAttribute('aria-checked')).toBe('false');
      expect(await radio('Pixels').getAttribute('aria-checked')).toBe('true');
      expect(await radio('REM').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Compact').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Default').getAttribute('aria-checked')).toBe('true');

      // Space toggles the checkbox without closing the menu.
      await rulers.focus();
      await focused(rulers);
      await page.keyboard.press('Space');
      await expect.poll(() => rulers.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('true');
      await content.waitFor({ state: 'visible', timeout: 5_000 });

      // Uncontrolled radio selection stays inside its own group.
      await page.keyboard.press('ArrowDown');
      await focused(radio('Pixels'));
      await page.keyboard.press('ArrowDown');
      await focused(radio('REM'));
      expect(await radio('REM').getAttribute('aria-checked')).toBe('false');
      await page.keyboard.press('Space');
      await expect
        .poll(() => radio('REM').getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('true');
      expect(await radio('Pixels').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Default').getAttribute('aria-checked')).toBe('true');
      await content.waitFor({ state: 'visible', timeout: 5_000 });

      // Controlled radio group waits for the owner to accept.
      await page.keyboard.press('ArrowDown');
      await focused(radio('Compact'));
      await page.keyboard.press('Space');
      await expect
        .poll(() => grid.getAttribute('data-requests'), { timeout: 5_000 })
        .toBe(JSON.stringify([{ value: 'sm', reason: 'keyboard' }]));
      expect(await radio('Compact').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Default').getAttribute('aria-checked')).toBe('true');
      await grid.evaluate((node) => {
        (node as HTMLElement).dataset.accept = 'true';
      });
      // The owner now accepts: the same request commits on the next press.
      await page.keyboard.press('Space');
      await expect
        .poll(() => grid.getAttribute('data-requests'), { timeout: 5_000 })
        .toBe(
          JSON.stringify([
            { value: 'sm', reason: 'keyboard' },
            { value: 'sm', reason: 'keyboard' },
          ])
        );
      await expect
        .poll(() => radio('Compact').getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('true');
      expect(await radio('Default').getAttribute('aria-checked')).toBe('false');

      // Submenu opens with ArrowRight, closes only itself with ArrowLeft, and a
      // genuine outside press then closes the root and cascades to the Submenu.
      await page.keyboard.press('ArrowDown');
      await focused(radio('Default'));
      await page.keyboard.press('ArrowDown');
      await focused(arrange);
      expect(await arrange.getAttribute('aria-haspopup')).toBe('menu');
      expect(await arrange.getAttribute('aria-expanded')).toBe('false');
      await page.keyboard.press('ArrowRight');
      await focused(front);
      expect(await arrange.getAttribute('aria-expanded')).toBe('true');
      expect(await subContent.getAttribute('role')).toBe('menu');
      expect(await arrange.getAttribute('aria-controls')).toBe(await subContent.getAttribute('id'));
      await page.keyboard.press('ArrowLeft');
      await focused(arrange);
      expect(await arrange.getAttribute('aria-expanded')).toBe('false');
      await subContent.waitFor({ state: 'hidden', timeout: 5_000 });
      await content.waitFor({ state: 'visible', timeout: 5_000 });

      await page.keyboard.press('ArrowRight');
      await focused(front);
      const box = await content.boundingBox();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height + 120);
      await content.waitFor({ state: 'hidden', timeout: 5_000 });
      await subContent.waitFor({ state: 'hidden', timeout: 5_000 });
    },
    120_000
  );

  browserTest(
    'excludes sibling submenus, retains inside clicks, and restores focus on Escape',
    async ({ page }) => {
      const content = page.getByTestId('menu-content');
      const arrange = page.getByRole('menuitem', { name: 'Arrange', exact: true });
      const layout = page.getByRole('menuitem', { name: 'Layout', exact: true });
      const first = page.getByTestId('arrange-content');
      const second = page.getByTestId('layout-content');
      const snap = second.getByRole('menuitemcheckbox', { name: 'Snap to Grid' });
      await page.getByTestId('canvas').click({ button: 'right' });
      await arrange.press('Enter');
      await first.getByRole('menuitem', { name: 'Bring to Front' }).waitFor();
      expect(await arrange.getAttribute('aria-expanded')).toBe('true');
      await second.waitFor({ state: 'hidden' });
      await layout.hover();
      await snap.waitFor();
      await first.waitFor({ state: 'hidden' });
      expect(await arrange.getAttribute('aria-expanded')).toBe('false');
      expect(await layout.getAttribute('aria-expanded')).toBe('true');
      const requests = await recordEvents(snap, 'checkedChange');
      await snap.click();
      expect(await requests()).toEqual([{ checked: true, value: 'snap', reason: 'pointer' }]);
      expect(await snap.getAttribute('aria-checked')).toBe('false');
      await setOwnerProps(snap, { checked: true, value: 'snap' });
      expect(await snap.getAttribute('aria-checked')).toBe('true');
      await second.waitFor();
      await content.waitFor();

      await snap.press('Escape');
      await focused(layout);
      expect(await layout.getAttribute('aria-expanded')).toBe('false');
      await second.waitFor({ state: 'hidden' });
      await content.waitFor();
      const rulers = content.getByRole('menuitemcheckbox', { name: 'Show Rulers' });
      await rulers.click();
      expect(await rulers.getAttribute('aria-checked')).toBe('true');
      await content.waitFor();
    }
  );

  if (family !== 'base')
    browserTest(
      'projects its own family surface tokens on the popup content',
      async ({ page }) => {
        await page.getByTestId('canvas').click({ button: 'right' });
        await page.getByTestId('menu-content').waitFor({ state: 'visible', timeout: 5_000 });
        const styles =
          (await page.getByTestId('menu-content').getAttribute('data-pui-style')) ?? '';
        expect(styles.split(/\s+/)).toContain(family === 'shadcn' ? 'bg-popover' : 'border-2');
      },
      60_000
    );
});
