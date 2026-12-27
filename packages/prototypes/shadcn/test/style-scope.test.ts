import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContextKey, definePrototype, tw } from '@proto.ui/core';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  asTabsTrigger,
  type TabsTriggerProps,
  type TabsTriggerExposes,
} from '@proto.ui/prototypes-base/tabs';
import { tabsRoot, tabsList } from '../src/tabs';
import { fieldRoot, fieldLabel } from '../src/field';
import { fieldsetRoot, fieldsetLegend } from '../src/fieldset';
import { formRoot, formSubmit } from '../src/form';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { numberFieldRoot, numberFieldIncrement } from '../src/number-field';
import { inputShell, inputShellControl } from '../src/input-shell';
import { styleContains } from '../../test-utils/style';
import {
  SHADCN_STYLE_SCOPE,
  SHADCN_STYLE_IDS,
  normalizeShadcnStyle,
  styleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleProps,
} from '../src/style-scope';

// Test-only real Base Tabs consumer. Two source-bound radius declarations are
// transport canaries, not complete Nova/Rhea Tabs projections.
let contextNotifications = 0;
const canary = definePrototype<TabsTriggerProps & ShadcnStyleProps, TabsTriggerExposes>({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'shadcn-style-tabs-canary',
  setup(def) {
    asTabsTrigger();
    def.context.trySubscribe(SHADCN_STYLE_SCOPE, () => {
      contextNotifications++;
    });
    const style = setupShadcnStyleSelection(def, 'new-york-v4');
    for (const [id, radius] of [
      ['nova', 'rounded-md'],
      ['rhea', 'rounded-2xl'],
      ['new-york-v4', 'rounded-sm'],
    ] as const) {
      def.rule({
        when: (w) => w.state(style).eq(id),
        intent: (i) => i.feedback.style.use(tw(radius)),
      });
    }
  },
});
[
  styleScope,
  tabsRoot,
  tabsList,
  canary,
  fieldRoot,
  fieldLabel,
  fieldsetRoot,
  fieldsetLegend,
  formRoot,
  formSubmit,
  inputOtpRoot,
  inputOtpSlot,
  numberFieldRoot,
  numberFieldIncrement,
  inputShell,
  inputShellControl,
].forEach((p) => {
  if (!customElements.get(p.name)) AdaptToWebComponent(p as any);
});
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
const element = (name: string, props: Record<string, unknown> = {}) => {
  const el = document.createElement(name) as any;
  setElementProps(el, props);
  return el;
};
function tree(nested = false) {
  const scope = element('shadcn-style-scope', { styleProfile: 'nova' });
  const inner = element('shadcn-style-scope');
  const root = element('shadcn-tabs-root', { defaultValue: 'a', activationMode: 'manual' });
  const list = element('shadcn-tabs-list');
  const a = element(canary.name, { value: 'a' });
  const b = element(canary.name, { value: 'b' });
  list.append(a, b);
  root.append(list);
  if (nested) {
    inner.append(root);
    scope.append(inner);
  } else scope.append(root);
  document.body.append(scope);
  return { scope, inner, root, a, b };
}
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});

describe('draft shared Shadcn style scope', () => {
  it('keeps canonical membership, legacy alias and reference identity distinct', () => {
    expect(SHADCN_STYLE_IDS).toHaveLength(9);
    expect(normalizeShadcnStyle('new-york')).toBe('new-york-v4');
    expect(normalizeShadcnStyle('inherit')).toBeNull();
    expect(() => normalizeShadcnStyle('future')).toThrow('Unknown style');
    expect(createContextKey('shadcn-style-scope')).not.toBe(SHADCN_STYLE_SCOPE);
  });
  it('withdraws old paint while keeping actual Tabs value, handles, focus and nodes', async () => {
    const { scope, root, a, b } = tree();
    await flush();
    b.click();
    await flush();
    b.focus();
    await flush();
    const value = root.getExposes().value;
    const selected = b.getExposes().selected;
    let valueSignals = 0;
    const off = value.subscribe(() => {
      valueSignals++;
    });
    expect(value.get()).toBe('b');
    expect(styleContains(b, 'rounded-md')).toBe(true);
    setElementProps(scope, { styleProfile: 'rhea' });
    await flush();
    expect(styleContains(b, 'rounded-2xl')).toBe(true);
    expect(styleContains(b, 'rounded-md')).toBe(false);
    expect(root.getExposes().value).toBe(value);
    expect(b.getExposes().selected).toBe(selected);
    expect(value.get()).toBe('b');
    expect(selected.get()).toBe(true);
    expect(document.activeElement).toBe(b);
    expect(root.contains(a)).toBe(true);
    expect(root.contains(b)).toBe(true);
    setElementProps(scope, { styleProfile: 'nova' });
    await flush();
    expect(styleContains(b, 'rounded-md')).toBe(true);
    expect(styleContains(b, 'rounded-2xl')).toBe(false);
    expect(value.get()).toBe('b');
    expect(document.activeElement).toBe(b);
    expect(valueSignals).toBe(0);
    value.unsubscribe(off);
  });
  it('uses explicit choice before nearest scope and lets inherit resume live updates', async () => {
    const { scope, inner, a, b } = tree(true);
    await flush();
    setElementProps(inner, { styleProfile: 'rhea' });
    setElementProps(a, { value: 'a', styleProfile: 'new-york' });
    await flush();
    expect(styleContains(a, 'rounded-sm')).toBe(true);
    expect(styleContains(b, 'rounded-2xl')).toBe(true);
    setElementProps(scope, { styleProfile: 'new-york-v4' });
    await flush();
    expect(styleContains(b, 'rounded-2xl')).toBe(true);
    setElementProps(a, { value: 'a', styleProfile: 'inherit' });
    await flush();
    expect(styleContains(a, 'rounded-2xl')).toBe(true);
    setElementProps(inner, { styleProfile: 'inherit' });
    await flush();
    expect(styleContains(a, 'rounded-sm')).toBe(true);
    expect(styleContains(b, 'rounded-sm')).toBe(true);
  });
  it('preserves leaf compatibility when an inherited scope has no concrete choice', async () => {
    const { scope, a } = tree(true);
    setElementProps(scope, { styleProfile: 'inherit' });
    await flush();
    expect(styleContains(a, 'rounded-sm')).toBe(true);
    expect(styleContains(a, 'rounded-md')).toBe(false);
  });
  it('binds membership and bounded radius evidence to the prerequisite source manifest', () => {
    const source = resolve(process.cwd(), 'internal/fixtures/shadcn-style-source');
    const manifest = JSON.parse(readFileSync(resolve(source, 'manifest.json'), 'utf8'));
    expect(SHADCN_STYLE_IDS).toEqual([...manifest.styles, manifest.legacy.id]);
    expect(manifest.revision).toBe('3d98900e9b73c45f035f8109e9d41ba6a51685e7');
    for (const [style, token] of [
      ['nova', 'rounded-md'],
      ['rhea', 'rounded-2xl'],
    ]) {
      const css = readFileSync(
        resolve(source, `upstream/apps/v4/registry/styles/style-${style}.css`),
        'utf8'
      );
      expect(css.match(/\.cn-tabs-trigger \{([^}]+)\}/)?.[1].split(/\s+/)).toContain(token);
    }
  });
  it('removes Context callbacks on terminal adapter disposal', async () => {
    const { scope, root } = tree();
    await flush();
    root.remove();
    await flush();
    const before = contextNotifications;
    setElementProps(scope, { styleProfile: 'rhea' });
    await flush();
    expect(contextNotifications).toBe(before);
  });

  it('propagates styleProfile from composite roots to their child parts', async () => {
    const field = element(fieldRoot.name, { styleProfile: 'sera' });
    const fLabel = element(fieldLabel.name);
    fLabel.textContent = 'Email';
    field.append(fLabel);

    const fieldset = element(fieldsetRoot.name, { styleProfile: 'sera' });
    const legend = element(fieldsetLegend.name);
    legend.textContent = 'Account';
    fieldset.append(legend);

    const form = element(formRoot.name, { styleProfile: 'sera' });
    const submit = element(formSubmit.name);
    submit.textContent = 'Save';
    form.append(submit);

    const otp = element(inputOtpRoot.name, { styleProfile: 'sera', length: 4 });
    const slot = element(inputOtpSlot.name, { index: 0 });
    otp.append(slot);

    const num = element(numberFieldRoot.name, { styleProfile: 'sera', defaultValue: 1 });
    const inc = element(numberFieldIncrement.name);
    inc.textContent = '+';
    num.append(inc);

    const shell = element(inputShell.name, { styleProfile: 'sera' });
    const shellControl = element(inputShellControl.name);
    shell.append(shellControl);

    document.body.append(field, fieldset, form, otp, num, shell);
    for (let i = 0; i < 12; i++) await Promise.resolve();

    expect(styleContains(fLabel, 'uppercase')).toBe(true);
    expect(styleContains(legend, 'mb-3')).toBe(true);
    expect(styleContains(submit, 'h-10')).toBe(true);
    expect(styleContains(slot, 'size-10')).toBe(true);
    expect(styleContains(inc, 'size-10')).toBe(true);
    const shellInput = shellControl.querySelector('input')!;
    expect(styleContains(shellInput, 'h-10')).toBe(true);

    // Reactive updates from the composite root propagate cleanly to descendants.
    setElementProps(field, { styleProfile: 'mira' });
    setElementProps(fieldset, { styleProfile: 'mira' });
    setElementProps(form, { styleProfile: 'mira' });
    setElementProps(otp, { styleProfile: 'mira', length: 4 });
    setElementProps(num, { styleProfile: 'mira', defaultValue: 1 });
    setElementProps(shell, { styleProfile: 'mira' });
    for (let i = 0; i < 12; i++) await Promise.resolve();

    expect(styleContains(fLabel, 'uppercase')).toBe(false);
    expect(styleContains(fLabel, 'leading-relaxed')).toBe(true);
    expect(styleContains(legend, 'mb-2')).toBe(true);
    expect(styleContains(submit, 'h-7')).toBe(true);
    expect(styleContains(slot, 'size-7')).toBe(true);
    expect(styleContains(inc, 'size-7')).toBe(true);
    expect(styleContains(shellInput, 'h-7')).toBe(true);
  });
});
