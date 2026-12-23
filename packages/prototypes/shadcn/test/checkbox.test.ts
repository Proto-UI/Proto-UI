import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { styleContains } from '../../test-utils/style';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  checkboxIndicator,
  checkboxRoot,
  shadcnCheckboxIndicator,
  shadcnCheckboxRoot,
} from '../src/checkbox';
import type { ShadcnCheckboxRootProps } from '../src/checkbox';

type HasAsChild<Props> = 'asChild' extends keyof Props ? true : false;

AdaptToWebComponent(checkboxRoot as any);
AdaptToWebComponent(checkboxIndicator as any);

const ROOT_SURFACE_TOKENS = [
  'size-4',
  'shrink-0',
  'rounded-[4px]',
  'border',
  'border-input',
  'bg-transparent',
  'shadow-xs',
  'outline-none',
  'select-none',
];

const INDICATOR_SURFACE_TOKENS = [
  'flex',
  'size-3.5',
  'items-center',
  'justify-center',
  'transition-none',
];

const UNSCOPED_STATE_TOKENS = [
  'bg-primary',
  'border-primary',
  'text-primary-foreground',
  'border-ring',
  'ring-3',
  'cursor-not-allowed',
  'opacity-50',
  'bg-input/30',
];

const CHECK_PATH = 'm20 6-11 11-5-5';
const DASH_PATH = 'M5 12h14';

type ExposingElement = HTMLElement & { getExposes(): Record<string, any> };

async function flush(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function mount(props: Record<string, unknown> = {}): Promise<{
  root: ExposingElement;
  indicator: ExposingElement;
}> {
  const root = document.createElement('shadcn-checkbox-root') as ExposingElement;
  const indicator = document.createElement('shadcn-checkbox-indicator') as ExposingElement;
  setElementProps(root, props as any);
  root.appendChild(indicator);
  document.body.appendChild(root);
  await flush();
  return { root, indicator };
}

function glyphPaths(indicator: HTMLElement): string[] {
  return [...indicator.querySelectorAll('svg path')].map((path) => path.getAttribute('d') ?? '');
}

describe('prototypes/shadcn: checkbox', () => {
  it('exposes Root and Indicator through exact package entries', () => {
    // T-SHADCN-CHECKBOX-0001-CASE-EXPORTS
    expect(shadcnCheckboxRoot).toBe(checkboxRoot);
    expect(shadcnCheckboxIndicator).toBe(checkboxIndicator);
    expect(checkboxRoot.name).toBe('shadcn-checkbox-root');
    expect(checkboxIndicator.name).toBe('shadcn-checkbox-indicator');
  });

  it('omits asChild from the public props and keeps the Root as the owner', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-AS-CHILD-OMISSION
    expectTypeOf<HasAsChild<ShadcnCheckboxRootProps>>().toEqualTypeOf<false>();

    const root = document.createElement('shadcn-checkbox-root') as ExposingElement;
    const candidate = document.createElement('button');
    candidate.dataset.asChildCandidate = '';
    setElementProps(root, { asChild: true } as any);
    root.appendChild(candidate);
    document.body.appendChild(root);
    await flush();

    expect(root.isConnected).toBe(true);
    expect(root.contains(candidate)).toBe(true);
    expect(root.getAttribute('role')).toBe('checkbox');
    expect(candidate.hasAttribute('role')).toBe(false);

    root.remove();
  });

  it('projects the resting box and paints no glyph before any state', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-DEFAULT
    const { root, indicator } = await mount();

    for (const token of ROOT_SURFACE_TOKENS) {
      expect(styleContains(root, token), `${token} :: ${root.getAttribute('data-pui-style')}`).toBe(
        true
      );
    }
    for (const token of INDICATOR_SURFACE_TOKENS) {
      expect(
        styleContains(indicator, token),
        `${token} :: ${indicator.getAttribute('data-pui-style')}`
      ).toBe(true);
    }
    expect(root.getAttribute('aria-checked')).toBe('false');
    expect(root.hasAttribute('data-checked')).toBe(false);
    expect(glyphPaths(indicator)).toEqual([]);

    root.remove();
  });

  it('fills the box and paints the tick once activation checks it', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-CHECKED
    const { root, indicator } = await mount();

    root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(root.getExposes().checked.get()).toBe(true);
    expect(root.getAttribute('aria-checked')).toBe('true');
    expect(root.hasAttribute('data-checked')).toBe(true);
    expect(indicator.hasAttribute('data-checked')).toBe(true);
    expect(glyphPaths(indicator)).toEqual([CHECK_PATH]);
    // The checked presentation remains derived: it does not acquire a role,
    // writable value, focus/event surface, or second activation owner.
    expect(Object.keys(indicator.getExposes()).sort()).toEqual([
      'checked',
      'indeterminate',
      'isChecked',
      'isIndeterminate',
    ]);
    expect(indicator.hasAttribute('role')).toBe(false);
    expect(indicator.hasAttribute('aria-checked')).toBe(false);
    expect(root.getAttribute('role')).toBe('checkbox');
    // The Root already carries the role and the checked state, so the glyph
    // would only add an unnamed node to the accessibility tree.
    expect(indicator.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    root.remove();
  });

  it('fills the box and paints the dash while the value is mixed', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-INDETERMINATE
    const { root, indicator } = await mount({ defaultIndeterminate: true });

    expect(root.getExposes().indeterminate.get()).toBe(true);
    expect(root.getExposes().checked.get()).toBe(false);
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    expect(root.hasAttribute('data-indeterminate')).toBe(true);
    expect(indicator.getExposes().isIndeterminate()).toBe(true);
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);

    root.remove();
  });

  it('keeps the mixed glyph when checked and indeterminate are both true', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-MIXED-PRECEDENCE
    const { root, indicator } = await mount({
      defaultChecked: true,
      defaultIndeterminate: true,
    });

    expect(root.getExposes().checked.get()).toBe(true);
    expect(root.getExposes().indeterminate.get()).toBe(true);
    // Base resolves the accessible state to mixed, and the glyph follows it.
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);

    root.remove();
  });

  it('disabled checkbox keeps its mixed value and rejects activation and focus', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-DISABLED
    const { root, indicator } = await mount({ disabled: true, defaultIndeterminate: true });

    root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(root.getExposes().checked.get()).toBe(false);
    expect(root.getExposes().indeterminate.get()).toBe(true);
    expect(root.hasAttribute('data-disabled')).toBe(true);
    expect(root.getAttribute('aria-disabled')).toBe('true');
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);

    root.getExposes().focusSelf();
    await flush();
    expect(root.getExposes().focused.get()).toBe(false);

    root.remove();
  });

  it('applies the profile-qualified focus-visible ring onto the Root alone', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-FOCUS-VISIBLE
    const { root, indicator } = await mount();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const matchesSpy = vi.spyOn(root, 'matches').mockReturnValue(true);
    root.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await flush();

    expect(root.getExposes().focusVisible.get()).toBe(true);
    expect(root.hasAttribute('data-focus-visible')).toBe(true);
    expect(indicator.hasAttribute('data-focus-visible')).toBe(false);
    // The private style selection makes this a runtime Rule, not a lowered
    // data-[focus-visible] token. It must paint only while focus is visible.
    for (const token of ['border-ring', 'ring-ring/50', 'ring-3']) {
      expect(styleContains(root, token), token).toBe(true);
      expect(styleContains(indicator, token), token).toBe(false);
      expect(styleContains(root, `data-[focus-visible]:${token}`), token).toBe(false);
    }
    root.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    await flush();
    for (const token of ['border-ring', 'ring-ring/50', 'ring-3']) {
      expect(styleContains(root, token), `withdrawn ${token}`).toBe(false);
    }

    matchesSpy.mockRestore();
    root.remove();
  });

  it('lowers web-exposed state rules and leaves profile-qualified runtime paint absent at rest', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-WEB-STATE-EVIDENCE
    const { root } = await mount();

    for (const token of UNSCOPED_STATE_TOKENS) {
      expect(styleContains(root, token), `unscoped ${token}`).toBe(false);
    }
    expect(styleContains(root, 'dark:bg-input/30')).toBe(false);
    setElementProps(root, { checked: true });
    await flush();
    for (const token of ['bg-primary', 'text-primary-foreground', 'border-primary']) {
      expect(styleContains(root, token)).toBe(true);
    }
    expect(styleContains(root, 'opacity-50')).toBe(false);
    expect(styleContains(root, 'cursor-not-allowed')).toBe(false);
    setElementProps(root, { checked: false, indeterminate: true });
    await flush();
    for (const token of ['bg-primary', 'text-primary-foreground', 'border-primary']) {
      expect(styleContains(root, token)).toBe(true);
    }
    setElementProps(root, { checked: false, indeterminate: false, disabled: true });
    await flush();
    expect(styleContains(root, 'cursor-not-allowed')).toBe(true);
    expect(styleContains(root, 'opacity-50')).toBe(true);
    for (const token of ['bg-primary', 'text-primary-foreground', 'border-primary']) {
      expect(styleContains(root, token)).toBe(false);
    }
    setElementProps(root, { disabled: false });
    await flush();
    for (const token of UNSCOPED_STATE_TOKENS) {
      expect(styleContains(root, token), `withdrawn ${token}`).toBe(false);
    }
    root.remove();
  });

  it('applies the profile-qualified dark tint only to the unfilled box', async () => {
    const previousTheme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'dark';
    const { root } = await mount();
    try {
      // Style-qualified theme rules are runtime-applied bare tokens. Guarding
      // checked/mixed keeps the upstream primary fill from racing a dark tint.
      expect(styleContains(root, 'bg-input/30')).toBe(true);
      setElementProps(root, { checked: true });
      await flush();
      expect(styleContains(root, 'bg-input/30')).toBe(false);
      setElementProps(root, { checked: false, indeterminate: true });
      await flush();
      expect(styleContains(root, 'bg-input/30')).toBe(false);
      setElementProps(root, { indeterminate: false });
      await flush();
      expect(styleContains(root, 'bg-input/30')).toBe(true);
    } finally {
      root.remove();
      if (previousTheme === undefined) delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = previousTheme;
    }
  });

  it('keeps the Indicator derived, with no focus, event, or value ownership', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-NO-SECOND-OWNER
    const { root, indicator } = await mount();

    // Portable absence: the Indicator publishes no focus handle, no request to
    // move focus, and no way to write the value it derives.
    expect(Object.keys(indicator.getExposes()).sort()).toEqual([
      'checked',
      'indeterminate',
      'isChecked',
      'isIndeterminate',
    ]);
    // Accessibility control syntax stays with the Root.
    expect(indicator.hasAttribute('role')).toBe(false);
    expect(indicator.hasAttribute('aria-checked')).toBe(false);
    expect(root.getAttribute('role')).toBe('checkbox');

    // The Root gains no second value, event, or activation owner either.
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

    // Writing the derived names on the Indicator changes nothing: only the Root
    // context can move them.
    setElementProps(indicator, { checked: true, indeterminate: true } as any);
    await flush();
    expect(indicator.getExposes().isChecked()).toBe(false);
    expect(indicator.getExposes().isIndeterminate()).toBe(false);

    root.remove();
  });

  it('mounts exactly one glyph across repeated updates', async () => {
    // T-SHADCN-CHECKBOX-0001-CASE-GLYPH-IDENTITY
    const { root, indicator } = await mount();

    for (let index = 0; index < 3; index += 1) {
      root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(indicator.querySelectorAll('svg'), `checked round ${index}`).toHaveLength(1);
      expect(glyphPaths(indicator), `checked path round ${index}`).toEqual([CHECK_PATH]);

      root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flush();
      expect(indicator.querySelectorAll('svg'), `unchecked round ${index}`).toHaveLength(1);
      expect(glyphPaths(indicator), `unchecked path round ${index}`).toEqual([]);
    }

    // Switching glyphs must reuse the same element rather than stack a second.
    setElementProps(root, { indeterminate: true } as any);
    await flush();
    expect(glyphPaths(indicator)).toEqual([DASH_PATH]);

    root.remove();
  });
});
