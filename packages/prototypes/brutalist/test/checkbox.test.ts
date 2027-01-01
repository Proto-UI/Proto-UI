import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { styleContains } from '../../test-utils/style';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import {
  BrutalistCheckboxIndicator,
  BrutalistCheckboxRoot,
  brutalistCheckboxIndicator,
  brutalistCheckboxRoot,
} from '../src/checkbox';
import * as BrutalistPackage from '../src';
import { contextMenuCheckboxItem } from '../src/context-menu';
import { dropdownCheckboxItem } from '../src/dropdown';
import { menubarCheckboxItem } from '../src/menubar';
import * as CheckboxEntry from '../src/checkbox';
import * as CheckboxGroupEntry from '../src/checkbox-group';
import type { BrutalistCheckboxRootProps } from '../src/checkbox';

type HasUnsupportedRootApi =
  Extract<
    'variant' | 'size' | 'onCheckedChange' | 'name' | 'value' | 'form',
    keyof BrutalistCheckboxRootProps
  > extends never
    ? false
    : true;

type ExposingElement = HTMLElement & { getExposes(): Record<string, any> };

const ROOT_SURFACE_TOKENS = [
  'flex',
  'h-5',
  'w-5',
  'shrink-0',
  'items-center',
  'justify-center',
  'rounded-none',
  'border-2',
  'border-border',
  'outline-none',
  'bg-transparent',
  'text-foreground',
  'select-none',
  'transition-none',
];
const INDICATOR_SURFACE_TOKENS = [
  'flex',
  'size-4',
  'items-center',
  'justify-center',
  'text-main-foreground',
  'transition-none',
];
const CHECK_PATH = 'm20 6-11 11-5-5';
const DASH_PATH = 'M5 12h14';

AdaptToWebComponent(BrutalistCheckboxRoot as any);
AdaptToWebComponent(BrutalistCheckboxIndicator as any);

async function settle(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

async function mount(props: Record<string, unknown> = {}, content?: Node) {
  const root = document.createElement(BrutalistCheckboxRoot.name) as ExposingElement;
  const indicator = document.createElement(BrutalistCheckboxIndicator.name) as ExposingElement;
  setElementProps(root, props as any);
  if (content) indicator.appendChild(content);
  root.appendChild(indicator);
  document.body.appendChild(root);
  await settle();
  return { root, indicator };
}

function glyphPaths(indicator: HTMLElement): string[] {
  return [...indicator.querySelectorAll('svg path')].map((path) => path.getAttribute('d') ?? '');
}

function prototypeName(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('name' in value)) return null;
  return typeof value.name === 'string' ? value.name : null;
}

// CheckboxGroup is a separately governed composition, not an extra Checkbox
// anatomy part. FieldCheckbox is likewise governed by P-BASE-FIELD-CHOICES.
// Keep the package-wide set exact instead of excluding Group/Field or
// selecting only already-known keys, which could hide new accidental exports.
const EXPECTED_CHECKBOX_EXPORTS = {
  BrutalistCheckboxIndicator: 'brutalist-checkbox-indicator',
  BrutalistCheckboxRoot: 'brutalist-checkbox-root',
  brutalistCheckboxIndicator: 'brutalist-checkbox-indicator',
  brutalistCheckboxRoot: 'brutalist-checkbox-root',
  brutalistFieldCheckbox: 'brutalist-field-checkbox',
  checkboxGroupAll: 'brutalist-checkbox-group-all',
  checkboxGroupItem: 'brutalist-checkbox-group-item',
  checkboxGroupRoot: 'brutalist-checkbox-group-root',
  contextMenuCheckboxItem: 'brutalist-context-menu-checkbox-item',
  dropdownCheckboxItem: 'brutalist-dropdown-checkbox-item',
  fieldCheckbox: 'brutalist-field-checkbox',
  menubarCheckboxItem: 'brutalist-menubar-checkbox-item',
};

function checkboxExports(entry: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(entry)
      .filter(
        ([name, value]) =>
          name.toLowerCase().includes('checkbox') ||
          prototypeName(value)?.startsWith('brutalist-checkbox-')
      )
      .map(([name, value]) => [name, prototypeName(value)])
  );
}

afterEach(async () => {
  document.body.replaceChildren();
  await settle();
});

describe('prototypes/brutalist: checkbox', () => {
  it('exports exactly the admitted Root and Indicator values through family and package entries', () => {
    expect(brutalistCheckboxRoot).toBe(BrutalistCheckboxRoot);
    expect(brutalistCheckboxIndicator).toBe(BrutalistCheckboxIndicator);
    expect(BrutalistCheckboxRoot.name).toBe('brutalist-checkbox-root');
    expect(BrutalistCheckboxIndicator.name).toBe('brutalist-checkbox-indicator');
    expect(checkboxExports(BrutalistPackage)).toEqual(EXPECTED_CHECKBOX_EXPORTS);
    // Menu compositions belong to their menu entries, not this standalone anatomy.
    expect(BrutalistPackage.contextMenuCheckboxItem).toBe(contextMenuCheckboxItem);
    expect(BrutalistPackage.dropdownCheckboxItem).toBe(dropdownCheckboxItem);
    expect(BrutalistPackage.menubarCheckboxItem).toBe(menubarCheckboxItem);
    expect(Object.keys(CheckboxEntry).sort()).toEqual([
      'BrutalistCheckboxIndicator',
      'BrutalistCheckboxRoot',
      'brutalistCheckboxIndicator',
      'brutalistCheckboxRoot',
    ]);
    expect(Object.keys(CheckboxGroupEntry).sort()).toEqual([
      'checkboxGroupAll',
      'checkboxGroupItem',
      'checkboxGroupRoot',
    ]);
    const packageValues = new Map(Object.entries(BrutalistPackage));
    for (const [name, value] of Object.entries({ ...CheckboxEntry, ...CheckboxGroupEntry })) {
      expect(packageValues.get(name)).toBe(value);
    }
    expectTypeOf<HasUnsupportedRootApi>().toEqualTypeOf<false>();
  });

  it.each([
    ['unexpectedCheckboxExport', { name: 'brutalist-checkbox-extra' }],
    ['checkboxGroupExtra', { name: 'brutalist-checkbox-group-extra' }],
    ['unexpectedAlias', BrutalistCheckboxRoot],
  ])('rejects an unexpected package export %s', (name, value) => {
    const observed = checkboxExports({ ...BrutalistPackage, [name]: value });
    expect(observed).toHaveProperty(name);
    expect(observed).not.toEqual(EXPECTED_CHECKBOX_EXPORTS);
  });

  it('projects the square resting surface and preserves mixed precedence', async () => {
    const { root, indicator } = await mount();

    for (const token of ROOT_SURFACE_TOKENS) {
      expect(styleContains(root, token), token).toBe(true);
    }
    expect(styleContains(root, 'border-black')).toBe(false);
    for (const token of INDICATOR_SURFACE_TOKENS) {
      expect(styleContains(indicator, token), token).toBe(true);
    }
    expect(root.getAttribute('aria-checked')).toBe('false');
    expect(glyphPaths(indicator)).toEqual([]);

    expect(styleContains(root, 'bg-main')).toBe(false);
    expect(styleContains(root, 'text-main-foreground')).toBe(false);
    setElementProps(root, { checked: true } as any);
    await settle();
    expect(styleContains(root, 'bg-main')).toBe(true);
    expect(styleContains(root, 'text-main-foreground')).toBe(true);
    expect(styleContains(root, 'border-background')).toBe(false);
    expect(root.getAttribute('aria-checked')).toBe('true');
    expect(glyphPaths(indicator)).toEqual([CHECK_PATH]);

    setElementProps(root, { checked: true, indeterminate: true } as any);
    await settle();
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    expect(styleContains(root, 'bg-main')).toBe(true);
    expect(styleContains(root, 'text-main-foreground')).toBe(true);
    expect(styleContains(root, 'border-border')).toBe(true);
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);
  });

  it('keeps the controlled glyph and caller slot until the owner accepts a change', async () => {
    const content = document.createElement('span');
    const { root, indicator } = await mount({ checked: false, indeterminate: true }, content);
    const requests: unknown[] = [];
    root.addEventListener('checkedChange', (event) => requests.push((event as CustomEvent).detail));

    root.click();
    await settle();
    expect(requests).toEqual([{ checked: true, indeterminate: false }]);
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);
    expect(indicator.contains(content)).toBe(true);

    setElementProps(root, { checked: true, indeterminate: false });
    await settle();
    expect(root.getAttribute('aria-checked')).toBe('true');
    expect(glyphPaths(indicator)).toEqual([CHECK_PATH]);
    expect(indicator.contains(content)).toBe(true);

    setElementProps(root, { checked: true, indeterminate: true });
    setElementProps(root, { checked: false, indeterminate: false });
    await settle();
    expect(root.getAttribute('aria-checked')).toBe('false');
    expect(indicator.querySelectorAll('svg')).toHaveLength(1);
    expect(glyphPaths(indicator)).toEqual([]);
    expect(indicator.contains(content)).toBe(true);
    expect(requests).toEqual([{ checked: true, indeterminate: false }]);
  });

  it('uses inherited press, focus-visible, and disabled facts for presentation only', async () => {
    const { root, indicator } = await mount();

    root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await settle();
    expect(root.getExposes().pressed.get()).toBe(true);
    expect(styleContains(root, 'shadow-none')).toBe(false);

    root.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const matchesSpy = vi.spyOn(root, 'matches').mockReturnValue(true);
    root.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await settle();
    expect(root.getExposes().focusVisible.get()).toBe(true);
    expect(styleContains(root, 'ring-2')).toBe(true);
    expect(indicator.hasAttribute('data-focus-visible')).toBe(false);
    matchesSpy.mockRestore();

    setElementProps(root, { disabled: true, checked: false, indeterminate: true } as any);
    await settle();
    root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settle();
    expect(root.getExposes().checked.get()).toBe(false);
    expect(root.getAttribute('aria-disabled')).toBe('true');
    expect(styleContains(root, 'opacity-50')).toBe(true);
    expect(styleContains(root, 'pointer-events-none')).toBe(true);
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);
  });

  it('keeps Indicator derived and reuses one accessibility-hidden glyph', async () => {
    const { root, indicator } = await mount();

    expect(Object.keys(indicator.getExposes()).sort()).toEqual([
      'checked',
      'indeterminate',
      'isChecked',
      'isIndeterminate',
    ]);
    expect(Object.keys(root.getExposes()).sort()).toEqual([
      'checked',
      'disabled',
      'focusSelf',
      'focusVisible',
      'focused',
      'hovered',
      'indeterminate',
      'pressed',
      // P-BASE-FIELD-CHOICES-POLICY/RESET also govern the ordinary Root.
      'readOnly',
      'required',
      'resetValue',
    ]);
    // P-BASE-CHECKBOX-REQUIRED belongs to the same Root, never the Indicator.
    expect(root.getExposes().required.get()).toBe(false);
    expect(indicator.hasAttribute('role')).toBe(false);
    expect(indicator.hasAttribute('aria-checked')).toBe(false);
    expect(root.getAttribute('role')).toBe('checkbox');

    for (let index = 0; index < 3; index += 1) {
      root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
      expect(indicator.querySelectorAll('svg')).toHaveLength(1);
      expect(glyphPaths(indicator)).toEqual([CHECK_PATH]);
      expect(indicator.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await settle();
      expect(indicator.querySelectorAll('svg')).toHaveLength(1);
      expect(glyphPaths(indicator)).toEqual([]);
    }

    setElementProps(indicator, { checked: true, indeterminate: true } as any);
    await settle();
    expect(indicator.getExposes().isChecked()).toBe(false);
    expect(indicator.getExposes().isIndeterminate()).toBe(false);
  });

  it('emits source-aligned colors and glyph CSS while preserving the existing 20px framed hit box', async () => {
    // 16px source geometry remains blocked until a governed hit envelope exists.
    const { root, indicator } = await mount({ checked: true });
    expect(styleContains(root, 'h-5')).toBe(true);
    expect(styleContains(root, 'w-5')).toBe(true);
    expect(styleContains(root, 'size-4')).toBe(false);
    expect(styleContains(root, 'bg-main')).toBe(true);
    for (const old of ['outline-2', 'border-main-foreground']) {
      expect(styleContains(root, old), old).toBe(false);
    }
    const svg = indicator.querySelector('svg');
    expect(svg?.getAttribute('stroke-width')).toBe('2');
    expect(svg?.getAttribute('stroke-linecap')).toBe('round');
    expect(svg?.getAttribute('stroke-linejoin')).toBe('round');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    const tokens = [root, indicator].flatMap((el) =>
      (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean)
    );
    const css = renderProtoStyleTokenCss(tokens);
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    expect(css).toContain('border-width: 2px;');
    expect(css).toContain('border-color: var(--pui-border);');
  });

  it('centers the 16px glyph in the 20px framed box and keeps theme-driven ring variables', async () => {
    const { root, indicator } = await mount({ checked: true });
    const readTokens = (element: Element) =>
      (element.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
    const rootTokens = readTokens(root);
    const indicatorTokens = readTokens(indicator);
    const rootCss = renderProtoStyleTokenCss(rootTokens);
    const indicatorCss = renderProtoStyleTokenCss(indicatorTokens);

    expect(rootCss).not.toContain('Unsupported Proto UI style tokens');
    expect(indicatorCss).not.toContain('Unsupported Proto UI style tokens');
    // `[data-pui-style]` is border-box, so the 20px root keeps a 16px content
    // box inside its 2px border on every side. The 16px indicator fills that
    // content box and the root centers it on both axes.
    for (const declaration of [
      'box-sizing: border-box;',
      'display: flex;',
      'align-items: center;',
      'justify-content: center;',
      'width: 1.25rem;',
      'height: 1.25rem;',
      'border-width: 2px;',
      'border-style: solid;',
      'border-color: var(--pui-border);',
    ]) {
      expect(rootCss, declaration).toContain(declaration);
    }
    for (const declaration of [
      'display: flex;',
      'align-items: center;',
      'justify-content: center;',
      'width: 1rem;',
      'height: 1rem;',
      'color: var(--pui-main-foreground);',
      'opacity: 1;',
    ]) {
      expect(indicatorCss, declaration).toContain(declaration);
    }
    // No inset padding may shrink the glyph below the 16px content box.
    expect(rootTokens.filter((token) => /^p[xytblrse]?-/.test(token))).toEqual([]);
    expect(indicatorTokens.filter((token) => /^p[xytblrse]?-/.test(token))).toEqual([]);
    expect(rootCss).toContain('background-color: var(--pui-main);');

    const svg = indicator.querySelector('svg');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg?.getAttribute('width')).toBe('100%');
    expect(svg?.getAttribute('height')).toBe('100%');
    expect(svg?.getAttribute('fill')).toBe('none');
    expect(svg?.getAttribute('stroke')).toBe('currentColor');
    expect(glyphPaths(indicator)).toEqual([CHECK_PATH]);

    const matchesSpy = vi.spyOn(root, 'matches').mockReturnValue(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    root.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await settle();
    expect(root.getExposes().focusVisible.get()).toBe(true);
    const focusTokens = readTokens(root);
    expect(focusTokens).toContain('ring-ring');
    expect(focusTokens).toContain('ring-offset-background');
    expect(focusTokens).not.toContain('ring-black');
    const focusCss = renderProtoStyleTokenCss(focusTokens);
    expect(focusCss).toContain('--pui-ring-color: var(--pui-ring);');
    expect(focusCss).toContain('--pui-ring-offset-color: var(--pui-background);');
    matchesSpy.mockRestore();
  });
});
