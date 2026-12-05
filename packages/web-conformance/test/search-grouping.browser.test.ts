// @vitest-environment node
import {
  bundlePageScript,
  expectGroupRebinding,
  readState,
  recordEvents,
  setOwnerProps,
} from './fixtures/search-menu-browser';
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
        import * as base from './packages/prototypes/base/src/autocomplete';
        import * as shadcn from './packages/prototypes/shadcn/src/autocomplete';
        import * as brutalist from './packages/prototypes/brutalist/src/autocomplete';
        const all = { base, shadcn, brutalist };
        const {
          autocompleteRoot, autocompleteInput, autocompleteTextarea, autocompleteContent, autocompleteItem,
          autocompleteEmpty, autocompleteGroup, autocompleteLabel, autocompleteSeparator,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          autocompleteRoot, autocompleteInput, autocompleteTextarea, autocompleteContent, autocompleteItem,
          autocompleteEmpty, autocompleteGroup, autocompleteLabel, autocompleteSeparator,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label) => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          if (label !== undefined) element.textContent = label;
          return element;
        };
        const item = (value, textValue, options = {}) =>
          part(autocompleteItem, { value, textValue, ...options }, textValue);
        const group = (testid, labelText, ...children) => {
          const element = part(autocompleteGroup);
          element.dataset.testid = testid;
          element.append(part(autocompleteLabel, {}, labelText), ...children);
          return element;
        };

        // Grouping root: authored mixed order with a disabled item and a decorative separator.
        const menu = part(autocompleteRoot, { defaultOpen: true });
        menu.dataset.testid = 'menu-root';
        const menuContent = part(autocompleteContent);
        menuContent.dataset.testid = 'menu-content';
        const separator = part(autocompleteSeparator);
        separator.dataset.testid = 'menu-separator';
        separator.append(document.createElement('button'));
        const empty = part(autocompleteEmpty, {}, 'No match');
        empty.dataset.testid = 'menu-empty';
        const nestedRoot = part(autocompleteRoot, { defaultOpen: true });
        const nestedContent = part(autocompleteContent);
        nestedContent.append(part(autocompleteLabel, {}, 'Nested Orphan'), item('nested', 'Nested Only'));
        nestedRoot.append(part(autocompleteInput, { a11yLabel: 'Nested food' }), nestedContent);
        menuContent.append(
          item('before', 'Featured'),
          group('fruits', 'Fruits',
            item('apple', 'Apple'),
            item('apricot', 'Apricot', { disabled: true }),
          ),
          separator,
          group('veggies', 'Vegetables', item('carrot', 'Carrot'), nestedRoot),
          item('after', 'Other'),
          empty,
        );
        menu.append(part(autocompleteInput, { a11yLabel: 'Pick food' }), menuContent);

        // Completion root: closed until real typing, inline preview in 'both' mode.
        const framework = part(autocompleteRoot, { completionMode: 'both' });
        framework.dataset.testid = 'framework-root';
        const frameworkContent = part(autocompleteContent);
        frameworkContent.dataset.testid = 'framework-content';
        frameworkContent.append(
          item('alpha', 'Alpha Framework', { completionText: 'Alpha' }),
          item('alpine', 'Alpine JS', { completionText: 'Alpine' }),
          item('beta', 'Beta', { completionText: 'Beta' }),
        );
        framework.append(part(autocompleteInput, { a11yLabel: 'Framework' }), frameworkContent);

        const messageRoot = (id, target, a11yLabel) => {
          const root = part(autocompleteRoot, {
            completionMode: 'both', completionTarget: 'token', completionDelimiter: ' ', completionPrefix: '@',
          });
          root.dataset.testid = id + '-root';
          const content = part(autocompleteContent);
          content.dataset.testid = id + '-content';
          content.append(
            item('alice', 'Alice Chen', { completionText: '@alice' }),
            item('bob', 'Bob Wu', { completionText: '@bob' }),
          );
          root.append(part(target, { a11yLabel }), content);
          return root;
        };
        document.body.append(menu, framework,
          messageRoot('message', autocompleteInput, 'Message'),
          messageRoot('note', autocompleteTextarea, 'Multiline note'),
        );
  `);
  scriptB = await bundlePageScript(`

        import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
        import * as base from './packages/prototypes/base/src/combobox';
        import * as shadcn from './packages/prototypes/shadcn/src/combobox';
        import * as brutalist from './packages/prototypes/brutalist/src/combobox';

        const all = { base, shadcn, brutalist };
        const {
          comboboxRoot, comboboxInput, comboboxContent, comboboxItem, comboboxEmpty,
          comboboxGroup, comboboxLabel, comboboxSeparator, comboboxChips, comboboxChip,
          comboboxChipRemove,
        } = all[document.documentElement.dataset.family];

        for (const prototype of [
          comboboxRoot, comboboxInput, comboboxContent, comboboxItem, comboboxEmpty,
          comboboxGroup, comboboxLabel, comboboxSeparator, comboboxChips, comboboxChip,
          comboboxChipRemove,
        ]) AdaptToWebComponent(prototype);

        const part = (prototype, props = {}, label) => {
          const element = document.createElement(prototype.name);
          setElementProps(element, props);
          if (label !== undefined) element.textContent = label;
          return element;
        };
        const item = (value, textValue) => part(comboboxItem, { value, textValue }, textValue);
        const group = (testid, labelText, ...children) => {
          const element = part(comboboxGroup);
          element.dataset.testid = testid;
          element.append(part(comboboxLabel, {}, labelText), ...children);
          return element;
        };

        // Grouping root with a nested Combobox root that must not leak its label or items outward.
        const framework = part(comboboxRoot, { multiple: false, defaultOpen: true });
        framework.dataset.testid = 'framework-root';
        const frameworkContent = part(comboboxContent);
        frameworkContent.dataset.testid = 'framework-content';
        const nestedRoot = part(comboboxRoot, { defaultOpen: true });
        nestedRoot.dataset.testid = 'nested-root';
        const nestedContent = part(comboboxContent);
        nestedContent.append(part(comboboxLabel, {}, 'Nested Orphan'), item('nested', 'Nested Only'));
        nestedRoot.append(part(comboboxInput, { a11yLabel: 'Nested' }), nestedContent);
        const separator = part(comboboxSeparator);
        separator.dataset.testid = 'framework-separator';
        separator.append(document.createElement('span'));
        const empty = part(comboboxEmpty, {}, 'No match');
        empty.dataset.testid = 'framework-empty';
        frameworkContent.append(
          group('frontend', 'Frontend', item('react', 'React'), item('vue', 'Vue')),
          item('go', 'Go'), separator,
          group('backend', 'Backend', item('rust', 'Rust'), nestedRoot),
          empty,
        );
        framework.append(part(comboboxInput, { a11yLabel: 'Pick framework' }), frameworkContent);

        // Multi-value root with authored chips.
        const fruits = part(comboboxRoot, {
          multiple: true,
          defaultValues: ['apple'],
          defaultOpen: true,
        });
        fruits.dataset.testid = 'fruits-root';
        const events = [];
        fruits.addEventListener('valuesChange', (event) => {
          events.push(event.detail);
          fruits.dataset.events = JSON.stringify(events);
        });
        const chips = part(comboboxChips, { a11yLabel: 'Selected fruits' });
        chips.dataset.testid = 'fruits-chips';
        const chip = (value, label) => {
          const element = part(comboboxChip, { value }, label);
          element.append(part(comboboxChipRemove, { a11yLabel: 'Remove ' + label }));
          return element;
        };
        chips.append(chip('apple', 'Apple'), chip('banana', 'Banana'));
        const fruitsContent = part(comboboxContent);
        fruitsContent.dataset.testid = 'fruits-content';
        fruitsContent.append(item('apple', 'Apple'), item('banana', 'Banana'), item('cherry', 'Cherry'));
        fruits.append(chips, part(comboboxInput, { a11yLabel: 'Select fruits' }), fruitsContent);

        document.body.append(framework, fruits);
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

describe.each(families)('%s Autocomplete', (family) => {
  const browserTest = browserTestFor(family, () => scriptA);

  // T-BASE-AUTOCOMPLETE-0001-CASE-GROUPING.
  browserTest(
    'names groups locally, hides empty groups on filter, and keeps Separator decorative',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Pick food' });
      const fruits = page.getByTestId('fruits');
      const veggies = page.getByTestId('veggies');
      const fruitLabel = fruits.getByText('Fruits', { exact: true });
      const veggieLabel = veggies.getByText('Vegetables', { exact: true });
      const separator = page.getByTestId('menu-separator');
      const empty = page.getByTestId('menu-empty');

      expect(await fruits.getAttribute('role')).toBe('group');
      expect(await veggies.getAttribute('role')).toBe('group');
      const fruitLabelId = await fruitLabel.getAttribute('id');
      const veggieLabelId = await veggieLabel.getAttribute('id');
      expect(fruitLabelId).toBeTruthy();
      expect(veggieLabelId).toBeTruthy();
      expect(fruitLabelId).not.toBe(veggieLabelId);
      expect(await fruits.getAttribute('aria-labelledby')).toBe(fruitLabelId);
      expect(await veggies.getAttribute('aria-labelledby')).toBe(veggieLabelId);
      expect(await fruits.getAttribute('aria-hidden')).toBe('false');

      expect(await separator.getAttribute('aria-hidden')).toBe('true');
      expect(await separator.getAttribute('role')).toBeNull();
      expect(await separator.evaluate((node) => node.childNodes.length)).toBe(0);
      for (const passive of [fruits, fruitLabel, separator])
        expect(await passive.getAttribute('tabindex')).toBeNull();
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });

      // Keyboard navigation keeps authored mixed order and skips the disabled item.
      const ids: string[] = [];
      for (const name of ['Featured', 'Apple', 'Carrot', 'Other'])
        ids.push((await page.getByRole('option', { name, exact: true }).getAttribute('id'))!);
      await editor.focus();
      for (const id of ids) {
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => activeDescendant(editor), { timeout: 5_000 }).toBe(id);
      }

      await replaceText(page, editor, 'car');
      await expect.poll(() => fruits.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('true');
      expect(await veggies.getAttribute('aria-hidden')).toBe('false');
      await page
        .getByRole('option', { name: 'Carrot', exact: true })
        .waitFor({ state: 'visible', timeout: 5_000 });
      await page
        .getByRole('option', { name: 'Apple', exact: true })
        .waitFor({ state: 'hidden', timeout: 5_000 });
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });

      await replaceText(page, editor, 'Nested Only');
      await expect.poll(() => veggies.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('true');
      expect(await fruits.getAttribute('aria-hidden')).toBe('true');
      await empty.waitFor({ state: 'visible', timeout: 5_000 });

      await replaceText(page, editor, '');
      await expect.poll(() => fruits.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('false');
      expect(await veggies.getAttribute('aria-hidden')).toBe('false');
      expect(await fruits.getAttribute('aria-labelledby')).toBe(fruitLabelId);
      expect(await veggies.getAttribute('aria-labelledby')).toBe(veggieLabelId);
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });
      await expectGroupRebinding(veggies, fruits, 'Vegetables', 'Fruits', 'Carrot');
    },
    120_000
  );

  // T-BASE-AUTOCOMPLETE-0001-CASE-COMPLETION-TARGETS.
  browserTest(
    'previews completions by keyboard, restores the query on Escape, and completes a token',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Framework' });
      const content = page.getByTestId('framework-content');
      const option = (name: string) => page.getByRole('option', { name, exact: true });

      expect(await editor.getAttribute('aria-autocomplete')).toBe('both');
      await content.waitFor({ state: 'hidden', timeout: 5_000 });

      await replaceText(page, editor, 'alp');
      await content.waitFor({ state: 'visible', timeout: 5_000 });
      await option('Alpha Framework').waitFor({ state: 'visible', timeout: 5_000 });
      await option('Alpine JS').waitFor({ state: 'visible', timeout: 5_000 });
      await option('Beta').waitFor({ state: 'hidden', timeout: 5_000 });

      // ArrowDown previews the completion without changing the filter query.
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => editor.inputValue(), { timeout: 5_000 }).toBe('Alpha');
      await option('Alpha Framework').waitFor({ state: 'visible', timeout: 5_000 });
      await option('Alpine JS').waitFor({ state: 'visible', timeout: 5_000 });
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => editor.inputValue(), { timeout: 5_000 }).toBe('Alpine');

      // Pointer hover highlights its item and shows the raw query again; it must not
      // preview the hovered completion in the editor.
      await option('Alpha Framework').hover();
      expect(await activeDescendant(editor)).toBe(
        await option('Alpha Framework').getAttribute('id')
      );
      await expect.poll(() => editor.inputValue(), { timeout: 5_000 }).toBe('alp');
      await option('Alpha Framework').waitFor({ state: 'visible', timeout: 5_000 });
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => editor.inputValue(), { timeout: 5_000 }).toBe('Alpine');

      await page.keyboard.press('Escape');
      await content.waitFor({ state: 'hidden', timeout: 5_000 });
      expect(await editor.inputValue()).toBe('alp');

      // Token target: plain text stays closed, an '@al' token opens and is replaced in place.
      const message = page.getByRole('combobox', { name: 'Message' });
      const messageContent = page.getByTestId('message-content');
      const alice = messageContent.getByRole('option', { name: 'Alice Chen', exact: true });
      const bob = messageContent.getByRole('option', { name: 'Bob Wu', exact: true });
      await replaceText(page, message, 'Hello world');
      await messageContent.waitFor({ state: 'hidden', timeout: 5_000 });
      await replaceText(page, message, 'Hello @al');
      await messageContent.waitFor({ state: 'visible', timeout: 5_000 });
      await alice.waitFor({ state: 'visible', timeout: 5_000 });
      await bob.waitFor({ state: 'hidden', timeout: 5_000 });
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => message.inputValue(), { timeout: 5_000 }).toBe('Hello @alice');
      await page.keyboard.press('Escape');
      await messageContent.waitFor({ state: 'hidden', timeout: 5_000 });
      expect(await message.inputValue()).toBe('Hello @al');
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => message.inputValue(), { timeout: 5_000 }).toBe('Hello @alice');
      await page.keyboard.press('Enter');
      expect(await message.inputValue()).toBe('Hello @alice');
    },
    120_000
  );

  browserTest(
    'projects completion modes and preserves owner control of inline inputValue',
    async ({ page }) => {
      const root = page.getByTestId('framework-root');
      const editor = page.getByRole('combobox', { name: 'Framework' });
      const option = page.getByRole('option', { name: 'Alpha Framework', exact: true });
      const changes = await recordEvents(root, 'valueChange');
      await setOwnerProps(root, { completionMode: 'inline' });
      await editor.fill('alp');
      const inputChanges = await recordEvents(root, 'inputValueChange');
      await editor.press('ArrowDown');
      expect(await editor.inputValue()).toBe('Alpha');
      await editor.press('Escape');
      expect(await editor.inputValue()).toBe('alp');
      await setOwnerProps(root, { completionMode: 'inline', inputValue: 'alp' });
      expect(await editor.getAttribute('aria-autocomplete')).toBe('inline');
      await editor.press('ArrowDown');
      expect(await activeDescendant(editor)).toBe(await option.getAttribute('id'));
      expect(await readState(root, 'completionPreview')).toBe('Alpha');
      expect(await editor.inputValue()).toBe('alp');
      expect(await inputChanges()).toEqual([]);
      await editor.press('Enter');
      expect(await changes()).toEqual([
        {
          value: 'Alpha',
          textValue: 'Alpha Framework',
          completionText: 'Alpha',
          reason: 'keyboard',
        },
      ]);
      expect(await editor.inputValue()).toBe('alp');
      await setOwnerProps(root, { inputValue: 'Alpha' });
      expect(await editor.inputValue()).toBe('Alpha');
      for (const mode of ['list', 'none']) {
        await setOwnerProps(root, { completionMode: mode });
        await editor.fill('alp');
        expect(await editor.getAttribute('aria-autocomplete')).toBe(mode);
        await editor.press('ArrowDown');
        expect(await activeDescendant(editor)).toBe(await option.getAttribute('id'));
        expect(await editor.inputValue()).toBe('alp');
        await editor.press('Escape');
      }
    }
  );

  browserTest(
    'preserves a composing token between surrounding words until the IME commits',
    async ({ page }) => {
      const root = page.getByTestId('message-root');
      const editor = page.getByRole('combobox', { name: 'Message' });
      const alice = page.getByTestId('message-content').getByRole('option', { name: 'Alice Chen' });
      const changes = await recordEvents(root, 'valueChange');
      await editor.fill('Hello @ team');
      await editor.evaluate((node: HTMLInputElement) => node.setSelectionRange(7, 7));
      await page.keyboard.type('a');
      await alice.waitFor();
      const inputChanges = await recordEvents(root, 'inputValueChange');
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Input.imeSetComposition', {
          text: 'l',
          selectionStart: 1,
          selectionEnd: 1,
        });
        expect(await inputChanges()).toContainEqual({ value: 'Hello @al team', composing: true });
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        expect(await editor.inputValue()).toBe('Hello @al team');
        expect(await activeDescendant(editor)).toBeNull();
        expect(await readState(root, 'inputValue')).toBe('Hello @a team');
        expect(await changes()).toEqual([]);
        await cdp.send('Input.insertText', { text: 'l' });
      } finally {
        await cdp.detach();
      }
      expect(await inputChanges()).toContainEqual({ value: 'Hello @al team', composing: false });
      expect(await readState(root, 'inputValue')).toBe('Hello @al team');
      await page.keyboard.press('ArrowDown');
      expect(await editor.inputValue()).toBe('Hello @alice team');
      await page.keyboard.press('Enter');
      expect(await changes()).toEqual([
        {
          value: 'Hello @alice team',
          textValue: 'Alice Chen',
          completionText: '@alice',
          reason: 'keyboard',
        },
      ]);
    }
  );

  browserTest(
    'edits native textarea lines and commits only the active mention',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Multiline note' });
      const content = page.getByTestId('note-content');
      expect(await editor.evaluate((node) => node instanceof HTMLTextAreaElement)).toBe(true);
      await editor.fill('First line');
      await editor.press('Enter');
      await page.keyboard.type('last');
      await editor.press('ArrowUp');
      expect(
        await editor.evaluate((node: HTMLTextAreaElement) => node.selectionStart)
      ).toBeLessThan('First line\n'.length);
      await editor.press('ArrowDown');
      expect(
        await editor.evaluate((node: HTMLTextAreaElement) => node.selectionStart)
      ).toBeGreaterThanOrEqual('First line\n'.length);
      await content.waitFor({ state: 'hidden' });
      expect(await editor.inputValue()).toBe('First line\nlast');
      await editor.press('Home');
      await page.keyboard.type(' ');
      await editor.press('Home');
      await page.keyboard.type('@al');
      await content.getByRole('option', { name: 'Alice Chen' }).waitFor();
      expect(await activeDescendant(editor)).toBeNull();
      await editor.press('Enter');
      expect(await editor.inputValue()).toBe('First line\n@al\n last');
      await editor.press('Backspace');
      await content.getByRole('option', { name: 'Alice Chen' }).waitFor();
      await editor.press('ArrowDown');
      expect(await editor.inputValue()).toBe('First line\n@alice last');
      await editor.press('Enter');
      await content.waitFor({ state: 'hidden' });
      expect(await editor.inputValue()).toBe('First line\n@alice last');
      expect(await readState(page.getByTestId('note-root'), 'value')).toBe(
        'First line\n@alice last'
      );
    }
  );

  if (family !== 'base')
    browserTest(
      'projects its own family surface tokens on the popup content',
      async ({ page }) => {
        const styles =
          (await page.getByTestId('menu-content').getAttribute('data-pui-style')) ?? '';
        expect(styles.split(/\s+/)).toContain(family === 'shadcn' ? 'shadow-md' : 'border-2');
      },
      60_000
    );
});

const selectedValues = (page: Page, testid: string) =>
  page.getByTestId(testid).evaluate((node: any) => node.getExposes().getValues() as string[]);
const lastEvent = (page: Page, testid: string) =>
  page
    .getByTestId(testid)
    .evaluate((node) => JSON.parse((node as HTMLElement).dataset.events ?? '[]').at(-1));

describe.each(families)('%s Combobox', (family) => {
  const browserTest = browserTestFor(family, () => scriptB);

  // T-BASE-COMBOBOX-0001-CASE-GROUPING.
  browserTest(
    'names scoped groups, hides empty groups on filter, and isolates a nested root',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Pick framework' });
      const frontend = page.getByTestId('frontend');
      const backend = page.getByTestId('backend');
      const nested = page.getByTestId('nested-root');
      const separator = page.getByTestId('framework-separator');
      const empty = page.getByTestId('framework-empty');
      const frontendLabelId = await frontend
        .getByText('Frontend', { exact: true })
        .getAttribute('id');
      const backendLabelId = await backend.getByText('Backend', { exact: true }).getAttribute('id');

      expect(await frontend.getAttribute('role')).toBe('group');
      expect(await backend.getAttribute('role')).toBe('group');
      expect(frontendLabelId).toBeTruthy();
      expect(backendLabelId).toBeTruthy();
      expect(frontendLabelId).not.toBe(backendLabelId);
      expect(await frontend.getAttribute('aria-labelledby')).toBe(frontendLabelId);
      expect(await backend.getAttribute('aria-labelledby')).toBe(backendLabelId);
      expect(await nested.getAttribute('role')).toBeNull();
      expect(await nested.getAttribute('aria-labelledby')).toBeNull();
      expect(await separator.getAttribute('aria-hidden')).toBe('true');
      expect(await separator.getAttribute('role')).toBeNull();
      expect(await separator.evaluate((node) => node.childNodes.length)).toBe(0);
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });

      await replaceText(page, editor, 'rus');
      await expect
        .poll(() => frontend.getAttribute('aria-hidden'), { timeout: 5_000 })
        .toBe('true');
      expect(await backend.getAttribute('aria-hidden')).toBe('false');
      await page
        .getByRole('option', { name: 'Rust', exact: true })
        .waitFor({ state: 'visible', timeout: 5_000 });

      await replaceText(page, editor, 'Nested Only');
      await expect.poll(() => backend.getAttribute('aria-hidden'), { timeout: 5_000 }).toBe('true');
      expect(await frontend.getAttribute('aria-hidden')).toBe('true');
      await empty.waitFor({ state: 'visible', timeout: 5_000 });

      await replaceText(page, editor, '');
      await expect
        .poll(() => frontend.getAttribute('aria-hidden'), { timeout: 5_000 })
        .toBe('false');
      expect(await backend.getAttribute('aria-hidden')).toBe('false');
      expect(await backend.getAttribute('aria-labelledby')).toBe(backendLabelId);
      await empty.waitFor({ state: 'hidden', timeout: 5_000 });
      await expectGroupRebinding(backend, frontend, 'Backend', 'Frontend', 'Rust');
    },
    120_000
  );

  // T-BASE-COMBOBOX-0001-CASE-MULTI-VALUE.
  browserTest(
    'selects multiple values without closing, removes through chips and Backspace',
    async ({ page }) => {
      const editor = page.getByRole('combobox', { name: 'Select fruits' });
      const content = page.getByTestId('fruits-content');
      const option = (name: string) => content.getByRole('option', { name, exact: true });
      const chips = page.getByTestId('fruits-chips');

      expect(await content.getAttribute('aria-multiselectable')).toBe('true');
      expect(await chips.getAttribute('role')).toBe('list');
      expect(await chips.getByRole('listitem').count()).toBe(2);
      expect(await option('Apple').getAttribute('aria-selected')).toBe('true');
      expect(await option('Banana').getAttribute('aria-selected')).toBe('false');
      expect(await selectedValues(page, 'fruits-root')).toEqual(['apple']);

      // Keyboard selection adds Banana, clears the query, and keeps the popup open.
      // Type directly: Backspace on an empty query would remove the last selected value.
      await editor.focus();
      await page.keyboard.type('ban');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect
        .poll(() => option('Banana').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('true');
      // Apple was filtered out by 'ban'; its selection returns once the query clears.
      await expect
        .poll(() => option('Apple').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('true');
      expect(await editor.inputValue()).toBe('');
      await content.waitFor({ state: 'visible', timeout: 5_000 });
      expect(await editor.evaluate((node) => node === document.activeElement)).toBe(true);
      expect(await lastEvent(page, 'fruits-root')).toEqual({
        values: ['apple', 'banana'],
        value: 'banana',
        action: 'add',
        reason: 'keyboard',
      });

      // ChipRemove removes Apple and returns focus to the editor.
      // The authored chip has no intrinsic size on this unstyled page, so the
      // button is activated from the keyboard.
      await page.getByRole('button', { name: 'Remove Apple', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect
        .poll(() => option('Apple').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('false');
      expect(await editor.evaluate((node) => node === document.activeElement)).toBe(true);
      expect(await selectedValues(page, 'fruits-root')).toEqual(['banana']);
      expect(await lastEvent(page, 'fruits-root')).toEqual({
        values: ['banana'],
        value: 'apple',
        action: 'remove',
        reason: 'chip-remove',
      });

      // Pointer selection toggles Banana off and Cherry on.
      await option('Banana').click();
      await expect
        .poll(() => option('Banana').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('false');
      await option('Apple').click();
      await option('Cherry').click();
      await expect
        .poll(() => option('Cherry').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('true');
      expect(await selectedValues(page, 'fruits-root')).toEqual(['apple', 'cherry']);
      await content.waitFor({ state: 'visible', timeout: 5_000 });

      // Backspace on an empty query removes the last selected value; a non-empty query does not.
      await editor.focus();
      await page.keyboard.press('Backspace');
      await expect
        .poll(() => option('Cherry').getAttribute('aria-selected'), { timeout: 5_000 })
        .toBe('false');
      expect(await selectedValues(page, 'fruits-root')).toEqual(['apple']);
      expect(await lastEvent(page, 'fruits-root')).toEqual({
        values: ['apple'],
        value: 'cherry',
        action: 'remove',
        reason: 'backspace',
      });
      await page.keyboard.type('x');
      await page.keyboard.press('Backspace');
      expect(await editor.inputValue()).toBe('');
      expect(await selectedValues(page, 'fruits-root')).toEqual(['apple']);
    },
    120_000
  );

  browserTest(
    'projects controlled chip additions and removals only after the owner accepts',
    async ({ page }) => {
      const root = page.getByTestId('fruits-root');
      const content = page.getByTestId('fruits-content');
      const list = page.getByTestId('fruits-chips');
      const editor = page.getByRole('combobox', { name: 'Select fruits' });
      const update = (values: string[]) => setOwnerProps(root, { multiple: true, values });
      const selection = async (name: string) => ({
        chip: await list
          .getByRole('listitem')
          .filter({ hasText: name })
          .evaluate((node) => node.hasAttribute('data-selected')),
        option: await content.getByRole('option', { name }).getAttribute('aria-selected'),
      });
      const changes = await recordEvents(root, 'valuesChange');
      await update(['apple']);
      await content.getByRole('option', { name: 'Banana' }).click();
      expect(await changes()).toEqual([
        { values: ['apple', 'banana'], value: 'banana', action: 'add', reason: 'pointer' },
      ]);
      expect(await selection('Banana')).toEqual({ chip: false, option: 'false' });
      expect(await selection('Apple')).toEqual({ chip: true, option: 'true' });
      await update(['apple', 'banana']);
      expect(await selection('Banana')).toEqual({ chip: true, option: 'true' });

      await list.getByRole('button', { name: 'Remove Apple' }).press('Enter');
      const requests = await changes();
      expect(requests).toHaveLength(2);
      expect(requests[1]).toEqual({
        values: ['banana'],
        value: 'apple',
        action: 'remove',
        reason: 'chip-remove',
      });
      expect(await selection('Apple')).toEqual({ chip: true, option: 'true' });
      expect(await editor.evaluate((node) => node === document.activeElement)).toBe(true);
      await update(['banana']);
      expect(await selection('Apple')).toEqual({ chip: false, option: 'false' });
      expect(await selection('Banana')).toEqual({ chip: true, option: 'true' });
      await content.waitFor();
    }
  );

  browserTest(
    'preserves grouped and ungrouped order and closes after a single selection',
    async ({ page }) => {
      const root = page.getByTestId('framework-root');
      const content = page.getByTestId('framework-content');
      const editor = page.getByRole('combobox', { name: 'Pick framework' });
      expect(await content.getAttribute('aria-multiselectable')).toBeNull();
      for (const name of ['React', 'Vue', 'Go', 'Rust']) {
        const id = await content.getByRole('option', { name, exact: true }).getAttribute('id');
        expect(id).toBeTruthy();
        await editor.press('ArrowDown');
        expect(await activeDescendant(editor)).toBe(id);
      }
      await editor.press('Enter');
      expect(await readState(root, 'value')).toBe('rust');
      expect(await editor.inputValue()).toBe('Rust');
      expect(await editor.getAttribute('aria-expanded')).toBe('false');
      await content.waitFor({ state: 'hidden' });
    }
  );

  if (family !== 'base')
    browserTest(
      'projects its own family surface tokens on the popup content',
      async ({ page }) => {
        const styles =
          (await page.getByTestId('framework-content').getAttribute('data-pui-style')) ?? '';
        expect(styles.split(/\s+/)).toContain(family === 'shadcn' ? 'shadow-md' : 'border-2');
      },
      60_000
    );
});
