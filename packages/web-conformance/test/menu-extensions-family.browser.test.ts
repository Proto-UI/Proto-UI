// @vitest-environment node
import { build } from 'esbuild';
import type { Browser, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from '../../../apps/www/test/helpers/browser-harness';
import { renderProtoStyleTokenCss } from '../../cli/src/services/proto-style-css';

type Family = 'base' | 'shadcn' | 'brutalist';
const families: Family[] = ['base', 'shadcn', 'brutalist'];
let browser: Browser;
let scriptA: string;
let scriptB: string;

const bundlePageScript = async (contents: string) => {
  const bundle = await build({
    absWorkingDir: process.cwd(),
    stdin: { contents, loader: 'ts', resolveDir: process.cwd() },
    bundle: true,
    write: false,
    platform: 'browser',
  });
  return bundle.outputFiles[0]!.text;
};

beforeAll(async () => {
  scriptA = await bundlePageScript(`

        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as base from './packages/prototypes/base/src/dropdown';
        import * as shadcn from './packages/prototypes/shadcn/src/dropdown';
        import * as brutalist from './packages/prototypes/brutalist/src/dropdown';
        const all = { base, shadcn, brutalist };
        const {
          dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem,
          dropdownCheckboxItem, dropdownRadioGroup, dropdownRadioItem,
          dropdownSub, dropdownSubTrigger, dropdownSubContent,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          dropdownRoot, dropdownTrigger, dropdownContent, dropdownItem,
          dropdownCheckboxItem, dropdownRadioGroup, dropdownRadioItem,
          dropdownSub, dropdownSubTrigger, dropdownSubContent,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label = '') => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          element.textContent = label;
          return element;
        };
        const submenu = (value, label, ...children) => {
          const sub = part(dropdownSub);
          const panel = part(dropdownSubContent);
          panel.dataset.testid = value + '-content';
          panel.append(...children);
          sub.append(part(dropdownSubTrigger, { value }, label), panel);
          return sub;
        };

        const share = part(dropdownRoot);
        const shareContent = part(dropdownContent);
        shareContent.dataset.testid = 'share-content';
        shareContent.append(
          submenu('export', 'Export',
            part(dropdownCheckboxItem, { value: 'embed', defaultChecked: false }, 'Embed Fonts'),
            submenu('more', 'More Formats', part(dropdownItem, { value: 'svg' }, 'SVG')),
          ),
          submenu('print', 'Print', part(dropdownItem, { value: 'pdf' }, 'PDF')),
          part(dropdownCheckboxItem, { value: 'wrap', indeterminate: true }, 'Word Wrap'),
        );
        share.append(part(dropdownTrigger, {}, 'Share'), shareContent);

        const view = part(dropdownRoot);
        const viewContent = part(dropdownContent);
        const theme = part(dropdownRadioGroup, { defaultValue: 'light', a11yLabel: 'Theme' });
        theme.append(
          part(dropdownRadioItem, { value: 'light' }, 'Light'),
          part(dropdownRadioItem, { value: 'dark' }, 'Dark'),
        );
        const density = part(dropdownRadioGroup, { value: 'compact', a11yLabel: 'Density' });
        density.append(
          part(dropdownRadioItem, { value: 'compact' }, 'Compact'),
          part(dropdownRadioItem, { value: 'comfortable' }, 'Comfortable'),
        );
        const requests = [];
        density.addEventListener('valueChange', (event) => {
          requests.push(event.detail);
          density.dataset.requests = JSON.stringify(requests);
        });
        density.addEventListener('acceptDensity', () => {
          setElementProps(density, { value: requests.at(-1).value, a11yLabel: 'Density' });
        });
        viewContent.append(theme, density);
        view.append(part(dropdownTrigger, {}, 'View'), viewContent);

        document.body.append(share, view);
  `);
  scriptB = await bundlePageScript(`
        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as base from './packages/prototypes/base/src/menubar';
        import * as shadcn from './packages/prototypes/shadcn/src/menubar';
        import * as brutalist from './packages/prototypes/brutalist/src/menubar';
        const all = { base, shadcn, brutalist };
        const {
          menubarRoot, menubarTrigger, menubarContent, menubarItem,
          menubarGroup, menubarLabel, menubarSeparator,
          menubarCheckboxItem, menubarRadioGroup, menubarRadioItem,
          menubarSub, menubarSubTrigger, menubarSubContent,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          menubarRoot, menubarTrigger, menubarContent, menubarItem,
          menubarGroup, menubarLabel, menubarSeparator,
          menubarCheckboxItem, menubarRadioGroup, menubarRadioItem,
          menubarSub, menubarSubTrigger, menubarSubContent,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label = '') => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          element.textContent = label;
          return element;
        };

        const menu = part(menubarRoot, { a11yLabel: 'Project commands' });
        const file = part(menubarTrigger, { value: 'file' }, 'File');
        const edit = part(menubarTrigger, { value: 'edit' }, 'Edit');
        const fileContent = part(menubarContent, { value: 'file' });
        fileContent.dataset.testid = 'file-content';
        const editContent = part(menubarContent, { value: 'edit' });

        const documentGroup = part(menubarGroup);
        const documentLabel = part(menubarLabel, {}, 'Document');
        const autosave = part(menubarCheckboxItem, { value: 'autosave', defaultChecked: true }, 'Auto Save');
        documentGroup.append(documentLabel, autosave);
        const duplicateGroup = part(menubarGroup);
        duplicateGroup.dataset.testid = 'duplicate-group';
        duplicateGroup.append(part(menubarLabel, {}, 'First'), part(menubarLabel, {}, 'Second'));
        const separator = part(menubarSeparator);

        const encodingGroup = part(menubarRadioGroup, { defaultValue: 'utf8', a11yLabel: 'Encoding' });
        const utf8 = part(menubarRadioItem, { value: 'utf8' }, 'UTF-8');
        const ascii = part(menubarRadioItem, { value: 'ascii' }, 'ASCII');
        encodingGroup.append(utf8, ascii);

        const unitsGroup = part(menubarRadioGroup, { defaultValue: 'metric', a11yLabel: 'Units' });
        const metric = part(menubarRadioItem, { value: 'metric' }, 'Metric');
        const imperial = part(menubarRadioItem, { value: 'imperial' }, 'Imperial');
        unitsGroup.append(metric, imperial);

        const recent = part(menubarSub, {});
        const recentTrigger = part(menubarSubTrigger, { value: 'recent' }, 'Open Recent');
        const recentContent = part(menubarSubContent, {});
        recentContent.dataset.testid = 'recent-content';
        recentContent.append(part(menubarItem, { value: 'doc-1' }, 'Doc 1'));
        recent.append(recentTrigger, recentContent);

        const share = part(menubarSub, {});
        const shareTrigger = part(menubarSubTrigger, { value: 'share' }, 'Share');
        const shareContent = part(menubarSubContent, {});
        shareContent.dataset.testid = 'share-content';
        shareContent.append(part(menubarItem, { value: 'link' }, 'Copy Link'));
        share.append(shareTrigger, shareContent);

        fileContent.append(
          recent, share, documentGroup, separator, duplicateGroup, encodingGroup, unitsGroup,
        );
        editContent.append(part(menubarItem, { value: 'undo' }, 'Undo'));
        menu.append(file, edit, fileContent, editContent);
        document.body.append(menu);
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
          content: renderProtoStyleTokenCss(['hidden', 'flex', 'flex-col', 'inline-flex']),
        });
        await page.addScriptTag({ content: script() });
        await use(page);
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    },
  });

const focused = (target: Locator) =>
  expect
    .poll(() => target.evaluateAll(([node]) => node === document.activeElement), { timeout: 5_000 })
    .toBe(true);

// TEMPORARY DIAGNOSTIC (swarm-c60): dump the live focus/expansion state when a
// focus expectation fails. Remove before the final commit.
const dumpFocus = async (page: Page, label: string) => {
  try {
    const dump = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const nodes = Array.from(document.querySelectorAll('*'));
      const describe = (node: Element) => ({
        tag: node.tagName.toLowerCase(),
        text: (node.textContent ?? '').slice(0, 18),
        role: node.getAttribute('role'),
        expandedAttr: node.getAttribute('aria-expanded'),
        exposedFocused: read(node, 'focused'),
        exposedExpanded: read(node, 'expanded'),
        exposedOpen: read(node, 'open'),
        isActive: node === active,
        connected: node.isConnected,
        rovingOwner: node
          .closest('[data-pui-focus-roving]')
          ?.tagName.toLowerCase() ?? null,
        isRovingMember: node.hasAttribute('data-pui-focus-roving-member'),
        tabIndex: (node as HTMLElement).tabIndex,
        hidden: (node as HTMLElement).hidden,
        display: getComputedStyle(node).display,
        parentTag: node.parentElement?.tagName.toLowerCase() ?? null,
      });
      function read(node: Element, key: string) {
        try {
          const exposes = (node as any).getExposes?.() ?? {};
          const value = exposes[key];
          return typeof value?.get === 'function' ? value.get() : undefined;
        } catch {
          return 'ERR';
        }
      }
      return {
        active: active
          ? {
              tag: active.tagName.toLowerCase(),
              text: (active.textContent ?? '').slice(0, 18),
              role: active.getAttribute('role'),
            }
          : null,
        nodes: nodes
          .filter((node) => typeof (node as any).getExposes === 'function')
          .map(describe),
      };
    });
    console.error(`[focus-diagnostic] ${label} ${JSON.stringify(dump)}`);
  } catch (error) {
    console.error(`[focus-diagnostic] ${label} failed: ${String(error)}`);
  }
};

const focusedAt = async (target: Locator, page: Page, label: string) => {
  try {
    await focused(target);
  } catch (error) {
    await dumpFocus(page, label);
    throw error;
  }
};

describe.each(families)('%s Dropdown extensions', (family) => {
  const browserTest = browserTestFor(family, () => scriptA);

  // T-BASE-DROPDOWN-EXTENSIONS-0001-CASE-SUBMENU and CASE-NATIVE-KEYBOARD-SUBMENU.
  // Outside press also exercises T-BASE-DROPDOWN-MENU-CONTENT-0001-CASE-DISMISS.
  browserTest(
    'toggles a submenu checkbox and closes nested menus at the appropriate level',
    async ({ page }) => {
      const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
      const share = page.getByRole('button', { name: 'Share' });
      const exports = item('Export');
      const more = item('More Formats');
      const print = item('Print');
      const checkbox = page.getByRole('menuitemcheckbox', { name: 'Embed Fonts' });
      const shareContent = page.getByTestId('share-content');
      const exportContent = page.getByTestId('export-content');
      const moreContent = page.getByTestId('more-content');
      const printContent = page.getByTestId('print-content');

      await share.focus();
      await page.keyboard.press('ArrowDown');
      await focused(exports);
      expect(await share.getAttribute('aria-expanded')).toBe('true');
      expect(await exports.getAttribute('aria-haspopup')).toBe('menu');
      expect(await exports.getAttribute('aria-expanded')).toBe('false');
      expect(
        await page.getByRole('menuitemcheckbox', { name: 'Word Wrap' }).getAttribute('aria-checked')
      ).toBe('mixed');

      await page.keyboard.press('ArrowRight');
      await focusedAt(checkbox, page, `dropdown ${family} first ArrowRight`);
      expect(await exports.getAttribute('aria-expanded')).toBe('true');
      expect(await exportContent.getAttribute('role')).toBe('menu');
      const exportId = await exportContent.getAttribute('id');
      expect(exportId).toBeTruthy();
      expect(await exports.getAttribute('aria-controls')).toBe(exportId);
      if (family !== 'base')
        expect((await exportContent.getAttribute('data-pui-style'))?.split(/\s+/)).toContain(
          family === 'shadcn' ? 'bg-popover' : 'border-2'
        );
      expect(await checkbox.getAttribute('aria-checked')).toBe('false');
      await page.keyboard.press('Space');
      await expect
        .poll(() => checkbox.getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('true');
      expect(await exports.getAttribute('aria-expanded')).toBe('true');
      expect(await share.getAttribute('aria-expanded')).toBe('true');

      await checkbox.click();
      await expect
        .poll(() => checkbox.getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('false');
      expect(await exports.getAttribute('aria-expanded')).toBe('true');
      expect(await share.getAttribute('aria-expanded')).toBe('true');
      await focused(checkbox);
      await page.keyboard.press('ArrowDown');
      await focused(more);
      await page.keyboard.press('ArrowRight');
      await focused(item('SVG'));
      expect(await more.getAttribute('aria-expanded')).toBe('true');
      expect(await exports.getAttribute('aria-expanded')).toBe('true');

      await page.keyboard.press('ArrowLeft');
      await focused(more);
      expect(await more.getAttribute('aria-expanded')).toBe('false');
      await moreContent.waitFor({ state: 'hidden', timeout: 5_000 });
      expect(await exports.getAttribute('aria-expanded')).toBe('true');
      await page.keyboard.press('Escape');
      await focused(exports);
      expect(await exports.getAttribute('aria-expanded')).toBe('false');
      expect(await share.getAttribute('aria-expanded')).toBe('true');

      await page.keyboard.press('ArrowRight');
      await focusedAt(checkbox, page, `dropdown ${family} reopen export submenu`);
      await print.hover();
      await expect.poll(() => print.getAttribute('aria-expanded'), { timeout: 5_000 }).toBe('true');
      expect(await exports.getAttribute('aria-expanded')).toBe('false');
      await exportContent.waitFor({ state: 'hidden', timeout: 5_000 });

      await printContent.waitFor({ state: 'visible', timeout: 5_000 });
      await page.mouse.move(5, 400);
      const outsideTag = await page.evaluate(() => document.elementFromPoint(5, 400)?.tagName);
      expect(['BODY', 'HTML']).toContain(outsideTag);
      await page.mouse.click(5, 400);
      await expect
        .poll(() => share.getAttribute('aria-expanded'), { timeout: 5_000 })
        .toBe('false');
      await shareContent.waitFor({ state: 'hidden', timeout: 5_000 });
      await printContent.waitFor({ state: 'hidden', timeout: 5_000 });
      expect(await share.getAttribute('aria-expanded')).toBe('false');

      // Reopen, hover Print, click outside, and immediately reopen via ArrowDown (#2224).
      await share.click();
      await shareContent.waitFor({ state: 'visible', timeout: 5_000 });
      await print.hover();
      await printContent.waitFor({ state: 'visible', timeout: 5_000 });
      await page.mouse.click(5, 400);
      await share.focus();
      await page.keyboard.press('ArrowDown');
      await focusedAt(exports, page, `dropdown ${family} reopen via ArrowDown`);
      await page.keyboard.press('Escape');
      await shareContent.waitFor({ state: 'hidden', timeout: 5_000 });
    },
    120_000
  );

  // T-BASE-DROPDOWN-EXTENSIONS-0001-CASE-CHECKBOX-RADIO and CASE-NATIVE-KEYBOARD-RADIO.
  browserTest(
    'isolates uncontrolled radio selection and waits for controlled owner acceptance',
    async ({ page }) => {
      const view = page.getByRole('button', { name: 'View' });
      const radio = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
      const light = radio('Light');
      const dark = radio('Dark');
      const compact = radio('Compact');
      const comfortable = radio('Comfortable');
      await view.focus();
      await page.keyboard.press('ArrowDown');
      await focused(light);
      expect(await light.getAttribute('aria-checked')).toBe('true');
      expect(await dark.getAttribute('aria-checked')).toBe('false');
      expect(await compact.getAttribute('aria-checked')).toBe('true');
      expect(await comfortable.getAttribute('aria-checked')).toBe('false');

      await page.keyboard.press('ArrowDown');
      await focused(dark);
      expect(await dark.getAttribute('aria-checked')).toBe('false');
      await page.keyboard.press('Space');
      await expect.poll(() => dark.getAttribute('aria-checked'), { timeout: 5_000 }).toBe('true');
      expect(await light.getAttribute('aria-checked')).toBe('false');
      expect(await compact.getAttribute('aria-checked')).toBe('true');
      expect(await comfortable.getAttribute('aria-checked')).toBe('false');
      expect(await view.getAttribute('aria-expanded')).toBe('true');

      const density = page.getByRole('group', { name: 'Density' });
      expect(await density.getAttribute('data-requests')).toBeNull();
      await page.keyboard.press('ArrowDown');
      await focused(compact);
      await page.keyboard.press('ArrowDown');
      await focused(comfortable);
      await page.keyboard.press('Space');
      const requests = JSON.stringify([{ value: 'comfortable', reason: 'keyboard' }]);
      await expect
        .poll(() => density.getAttribute('data-requests'), { timeout: 5_000 })
        .toBe(requests);
      expect(await compact.getAttribute('aria-checked')).toBe('true');
      expect(await comfortable.getAttribute('aria-checked')).toBe('false');

      await density.dispatchEvent('acceptDensity');
      await expect
        .poll(() => comfortable.getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('true');
      expect(await compact.getAttribute('aria-checked')).toBe('false');
      expect(await dark.getAttribute('aria-checked')).toBe('true');
      expect(await density.getAttribute('data-requests')).toBe(requests);
      expect(await view.getAttribute('aria-expanded')).toBe('true');
      await page.keyboard.press('Escape');
      await focused(view);
      expect(await view.getAttribute('aria-expanded')).toBe('false');
    },
    120_000
  );
});

describe.each(families)('%s Menubar extensions', (family) => {
  const browserTest = browserTestFor(family, () => scriptB);

  // T-BASE-MENUBAR-EXTENSIONS-0001-CASE-GROUPING-CHECKBOX-RADIO.
  browserTest(
    'names groups and keeps checkbox and radio commits within the open panel',
    async ({ page }) => {
      const file = page.getByRole('menuitem', { name: 'File', exact: true });
      await file.click();
      await expect.poll(() => file.getAttribute('aria-expanded'), { timeout: 5_000 }).toBe('true');

      const group = page.getByRole('group', { name: 'Document', exact: true });
      const label = group.getByText('Document', { exact: true });
      const labelId = await label.getAttribute('id');
      expect(labelId).toBeTruthy();
      expect(await group.getAttribute('aria-labelledby')).toBe(labelId);
      expect(await page.getByTestId('duplicate-group').getAttribute('aria-labelledby')).toBeNull();
      const separator = page.getByRole('separator');
      expect(await separator.getAttribute('aria-orientation')).toBe('horizontal');
      if (family !== 'base')
        expect((await separator.getAttribute('data-pui-style'))?.split(/\s+/)).toContain(
          family === 'shadcn' ? 'h-px' : 'h-0.5'
        );

      const checkbox = group.getByRole('menuitemcheckbox', { name: 'Auto Save' });
      expect(await checkbox.getAttribute('aria-checked')).toBe('true');
      await checkbox.focus();
      await focused(checkbox);
      await page.keyboard.press('Space');
      await expect
        .poll(() => checkbox.getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('false');
      expect(await file.getAttribute('aria-expanded')).toBe('true');

      const radio = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
      expect(await radio('UTF-8').getAttribute('aria-checked')).toBe('true');
      expect(await radio('ASCII').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Metric').getAttribute('aria-checked')).toBe('true');
      expect(await radio('Imperial').getAttribute('aria-checked')).toBe('false');
      await radio('UTF-8').focus();
      await focused(radio('UTF-8'));
      await page.keyboard.press('ArrowDown');
      await focused(radio('ASCII'));
      expect(await radio('ASCII').getAttribute('aria-checked')).toBe('false');
      await page.keyboard.press('Space');
      await expect
        .poll(() => radio('ASCII').getAttribute('aria-checked'), { timeout: 5_000 })
        .toBe('true');
      expect(await radio('UTF-8').getAttribute('aria-checked')).toBe('false');
      expect(await radio('Metric').getAttribute('aria-checked')).toBe('true');
      expect(await radio('Imperial').getAttribute('aria-checked')).toBe('false');
      expect(await file.getAttribute('aria-expanded')).toBe('true');
    },
    120_000
  );

  // T-BASE-MENUBAR-EXTENSIONS-0001-CASE-SUBMENU and CASE-NATIVE-KEYBOARD-SUBMENU.
  browserTest(
    'arbitrates horizontal keys between submenus and adjacent panels',
    async ({ page }) => {
      const item = (name: string) => page.getByRole('menuitem', { name, exact: true });
      const file = item('File');
      const edit = item('Edit');
      const recent = item('Open Recent');
      const share = item('Share');
      const fileContent = page.getByTestId('file-content');
      const submenu = page.getByTestId('recent-content');
      await file.focus();
      await page.keyboard.press('ArrowRight');
      await focused(edit);
      expect(await edit.getAttribute('aria-expanded')).toBe('false');
      await page.keyboard.press('ArrowLeft');
      await focused(file);
      await page.keyboard.press('ArrowDown');
      await focused(recent);
      expect(await recent.getAttribute('aria-haspopup')).toBe('menu');
      expect(await recent.getAttribute('aria-expanded')).toBe('false');

      for (const closeKey of ['ArrowLeft', 'Escape']) {
        await page.keyboard.press('ArrowRight');
        await focusedAt(item('Doc 1'), page, `menubar ${family} ArrowRight before ${closeKey}`);
        expect(await recent.getAttribute('aria-expanded')).toBe('true');
        expect(await submenu.getAttribute('role')).toBe('menu');
        const submenuId = await submenu.getAttribute('id');
        expect(submenuId).toBeTruthy();
        expect(await recent.getAttribute('aria-controls')).toBe(submenuId);
        expect(await file.getAttribute('aria-expanded')).toBe('true');
        expect(await edit.getAttribute('aria-expanded')).toBe('false');

        await page.keyboard.press(closeKey);
        await focused(recent);
        expect(await recent.getAttribute('aria-expanded')).toBe('false');
        await submenu.waitFor({ state: 'hidden', timeout: 5_000 });
        expect(await file.getAttribute('aria-expanded')).toBe('true');
        expect(await edit.getAttribute('aria-expanded')).toBe('false');
      }

      await page.keyboard.press('ArrowRight');
      await focused(item('Doc 1'));
      await share.hover();
      await expect.poll(() => share.getAttribute('aria-expanded'), { timeout: 5_000 }).toBe('true');
      expect(await recent.getAttribute('aria-expanded')).toBe('false');
      await submenu.waitFor({ state: 'hidden', timeout: 5_000 });
      await share.focus();
      await focused(share);
      await page.keyboard.press('ArrowRight');
      await focused(item('Copy Link'));
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => edit.getAttribute('aria-expanded'), { timeout: 5_000 }).toBe('true');
      expect(await file.getAttribute('aria-expanded')).toBe('false');
      await page.getByTestId('share-content').waitFor({ state: 'hidden', timeout: 5_000 });
      await page.mouse.move(5, 400);
      await edit.focus();
      await focused(edit);
      await page.keyboard.press('ArrowDown');
      await focused(item('Undo'));
      await page.keyboard.press('ArrowLeft');
      await focused(file);
      expect(await file.getAttribute('aria-expanded')).toBe('true');
      expect(await edit.getAttribute('aria-expanded')).toBe('false');
      expect(await share.getAttribute('aria-expanded')).toBe('false');
      await fileContent.waitFor({ state: 'visible', timeout: 5_000 });
      // A genuine outside press while a Submenu is open closes the panel and cascades.
      // ArrowDown from the focused Menubar trigger enters the first item (Open Recent);
      // a second ArrowDown moves to Share without double-stepping on the entry key.
      await page.keyboard.press('ArrowDown');
      await focused(recent);
      await page.keyboard.press('ArrowDown');
      await focused(share);
      await page.keyboard.press('ArrowRight');
      await focused(item('Copy Link'));
      expect(await share.getAttribute('aria-expanded')).toBe('true');
      expect(await recent.getAttribute('aria-expanded')).toBe('false');
      await page.mouse.click(5, 400);
      await expect.poll(() => file.getAttribute('aria-expanded'), { timeout: 5_000 }).toBe('false');
      await fileContent.waitFor({ state: 'hidden', timeout: 5_000 });
      await page.getByTestId('share-content').waitFor({ state: 'hidden', timeout: 5_000 });
    },
    120_000
  );
});
