import { afterEach, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { collectProtoStyleTokens } from '../../../cli/src/services/prototype-style-tokens';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import path from 'node:path';
import * as base from '../src/form';
import * as shadcn from '../../shadcn/src/form';
import * as brutalist from '../../brutalist/src/form';
import * as bootstrap from '../../duostrap/src/form';
import * as liquid from '../../liquid-glass/src/form';
import * as shadcnCheckbox from '../../shadcn/src/checkbox-group';
import * as brutalistCheckbox from '../../brutalist/src/checkbox-group';
import * as bootstrapCheckbox from '../../duostrap/src/checkbox-group';
import * as liquidCheckbox from '../../liquid-glass/src/checkbox-group';
const groups = { base, shadcn, brutalist, 'duostrap': bootstrap, 'liquid-glass': liquid };
for (const group of Object.values(groups))
  for (const proto of Object.values(group))
    if (typeof proto === 'object' && proto && 'setup' in proto) AdaptToWebComponent(proto as any);
const flush = async () => {
  for (let i = 0; i < 35; i++) await Promise.resolve();
};
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
});
for (const family of Object.keys(groups))
  it(`${family} Form actions keep one activation owner, real focus and disabled policy`, async () => {
    const form = document.createElement(family + '-form-root') as any;
    const submit = document.createElement(family + '-form-submit') as any,
      reset = document.createElement(family + '-form-reset') as any;
    submit.textContent = 'Submit';
    reset.textContent = 'Reset';
    form.append(submit, reset);
    document.body.append(form);
    await flush();
    let submissions = 0,
      resets = 0;
    form.addEventListener('submit', () => submissions++);
    form.addEventListener('reset', () => resets++);
    submit.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    submit.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0 })
    );
    await flush();
    expect(submit.getExposes().hovered.get()).toBe(true);
    expect(submit.getExposes().pressed.get()).toBe(true);
    submit.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0 }));
    submit.click();
    await flush();
    expect(submissions).toBe(1);
    expect(submit.getExposes().pressed.get()).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    reset.getExposes().focusSelf({ reason: 'keyboard' });
    await flush();
    expect(reset.getExposes().focused.get()).toBe(true);
    expect(reset.getExposes().focusVisible.get()).toBe(true);
    reset.dispatchEvent(
      new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    );
    reset.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', bubbles: true }));
    await flush();
    expect(resets).toBe(1);
    setElementProps(form, { disabled: true });
    await flush();
    expect(submit.getExposes().hovered.get()).toBe(false);
    expect(submit.getExposes().pressed.get()).toBe(false);
    expect(reset.getAttribute('aria-disabled')).toBe('true');
    submit.click();
    reset.click();
    await flush();
    expect(submissions).toBe(1);
    expect(resets).toBe(1);
    setElementProps(reset, { disabled: true });
    setElementProps(form, { disabled: false });
    await flush();
    expect(submit.getExposes().disabled.get()).toBe(false);
    expect(reset.getExposes().disabled.get()).toBe(true);
    submit.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, button: 0 })
    );
    submit.remove();
    await flush();
    form.append(submit);
    await flush();
    expect(submit.getExposes().pressed.get()).toBe(false);
    for (const action of [submit, reset]) {
      const proto = (groups as any)[family][action === submit ? 'formSubmit' : 'formReset'];
      expect((proto as any).__asHooks?.filter((x: any) => x.name === 'as-button') ?? []).toEqual(
        []
      );
    }
  });
for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'])
  it(`${family} Form recipes reach the actual collector and physical CSS`, async () => {
    const tokens = (await collectProtoStyleTokens(
      path.resolve('packages/prototypes/' + family + '/src/form')
    )) as string[];
    const css = renderProtoStyleTokenCss(tokens);
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    if (family === 'shadcn') {
      // Focus rings are style-gated runtime rules here, so the collector emits
      // their ring vocabulary unprefixed rather than a data-[focus-visible]
      // variant.
      expect(
        tokens.some((x) => /^ring-\d/.test(x)),
        tokens.join('\n')
      ).toBe(true);
    } else if (family === 'duostrap') {
      // Duostrap has no focus-ring recipes: the historical form surface
      // keeps its literal invalid/error text recipes instead.
      expect(tokens).toContain('data-[invalid]:text-destructive');
    } else {
      expect(
        tokens.some((x) => x.includes('focus-visible') && x.includes('ring-')),
        tokens.join('\n')
      ).toBe(true);
    }
    if (family === 'liquid-glass') {
      expect(tokens.some((x) => x.includes('disabled') && x.endsWith('bg-disabled-fill'))).toBe(
        true
      );
      expect(tokens.some((x) => x.includes('disabled') && x.includes('opacity-'))).toBe(false);
    } else if (family === 'shadcn') {
      // Parameterized action-visual recipes emit unprefixed runtime tokens for
      // unresolvable states, including the shared press translation.
      expect(tokens).toContain('translate-y-px');
      expect(tokens.some((x) => x.startsWith('opacity-'))).toBe(true);
    } else if (family === 'duostrap') {
      // The button paint behind setupButtonVisual is fully parameterized: the
      // collector resolves only the Field invalid rule emitted here. The
      // interactive recipes still exist at runtime (DOM evidence above).
      expect(tokens).toContain('data-[invalid]:text-destructive');
    } else {
      expect(tokens.some((x) => x.includes('disabled') && x.includes('opacity-'))).toBe(true);
      expect(
        tokens.some(
          (x) => x.includes('pressed') && (x.includes('shadow-') || x.includes('translate-'))
        )
      ).toBe(true);
      expect(tokens.some((x) => x.includes('hovered'))).toBe(true);
    }
    if (family === 'brutalist') {
      expect(tokens).toContain('rounded-base');
      expect(tokens).toContain('border-black');
      expect(tokens).toContain('font-medium');
      expect(tokens).toContain('shadow-[4px_4px_0_0_#000]');
      expect(css).toContain('4px 4px 0 0 #000');
      expect(css).toContain('--pui-font-sans');
    }
  }, 15_000);
for (const group of [shadcnCheckbox, brutalistCheckbox, bootstrapCheckbox, liquidCheckbox])
  for (const p of Object.values(group))
    if (typeof p === 'object' && p && 'setup' in p) AdaptToWebComponent(p as any);
for (const family of ['shadcn', 'brutalist', 'duostrap', 'liquid-glass'])
  it(`${family} Checkbox Group has passive checked/mixed glyphs and unchanged controlled ownership`, async () => {
    const root = document.createElement(family + '-checkbox-group-root') as any;
    const a = document.createElement(family + '-checkbox-group-item') as any,
      b = document.createElement(family + '-checkbox-group-item') as any,
      all = document.createElement(family + '-checkbox-group-all') as any;
    setElementProps(root, { value: ['a'] });
    setElementProps(a, { value: 'a' });
    setElementProps(b, { value: 'b' });
    a.textContent = 'Email';
    b.textContent = 'SMS';
    all.textContent = 'All';
    root.append(all, a, b);
    document.body.append(root);
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await flush();
    const svg = (el: any) => el.shadowRoot?.querySelector('svg') ?? el.querySelector('svg');
    const glyph = (el: any) => svg(el)?.querySelector('path')?.getAttribute('d') ?? null;
    const glyphPaint = (el: any) => {
      // An unchecked indicator keeps its painted box while it has no SVG glyph.
      const boxes = (el.shadowRoot ?? el).querySelectorAll(
        'span[data-pui-style~="pointer-events-none"][data-pui-style~="size-4"]'
      );
      expect(boxes).toHaveLength(1);
      return (boxes[0].getAttribute('data-pui-style') ?? '').split(/\s+/);
    };
    if (family === 'liquid-glass') {
      expect(glyphPaint(a)).toEqual(
        expect.arrayContaining(['bg-primary', 'text-primary-foreground'])
      );
      expect(glyphPaint(all)).toEqual(
        expect.arrayContaining(['bg-primary', 'text-primary-foreground'])
      );
      expect(glyphPaint(b)).toEqual(expect.arrayContaining(['bg-slider-track', 'text-foreground']));
    }
    const checkedPath =
      family === 'duostrap'
        ? 'M5 12L10 17L19 7'
        : family === 'liquid-glass'
          ? 'M3.8 8.7 6.7 11.9 12 4.6'
          : 'm20 6-11 11-5-5';
    expect(glyph(a)).toBe(checkedPath);
    expect(glyph(b)).toBe(null);
    const mixedPath =
      family === 'duostrap' ? 'M5 12H19' : family === 'liquid-glass' ? 'M6 8h4' : 'M5 12h14';
    expect(glyph(all)).toBe(mixedPath);
    expect(svg(a).getAttribute('aria-hidden')).toBe('true');
    expect(svg(a).getAttribute('tabindex')).toBe(null);
    expect(svg(a).getAttribute('role')).toBe(null);
    // Liquid's public HIG glyph now uses its 16-unit viewport and 2px stroke.
    if (family === 'liquid-glass') expect(svg(a).getAttribute('viewBox')).toBe('0 0 16 16');
    expect(svg(a).getAttribute('width')).toBe('16');
    expect(svg(a).getAttribute('height')).toBe('16');
    expect(svg(a).getAttribute('stroke-width')).toBe(family === 'brutalist' ? '3' : '2');
    let proposals = 0;
    root.addEventListener('valueChange', () => proposals++);
    b.click();
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(proposals).toBe(1);
    expect(glyph(b)).toBe(null);
    expect(root.getExposes().getValue()).toEqual(['a']);
    if (family === 'liquid-glass') expect(glyphPaint(b)).toContain('bg-slider-track');
    setElementProps(root, { value: ['a', 'b'] });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await flush();
    expect(glyph(all)).toBe(glyph(a));
    expect(all.getAttribute('aria-checked')).toBe('true');
    if (family === 'liquid-glass') {
      for (const control of [a, b, all]) {
        expect(glyphPaint(control)).toEqual(
          expect.arrayContaining(['bg-primary', 'text-primary-foreground'])
        );
        expect(glyphPaint(control)).not.toContain('bg-slider-track');
      }
    }
    setElementProps(root, { value: [], disabled: true });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await flush();
    expect(glyph(a)).toBe(null);
    expect(glyph(all)).toBe(null);
    if (family === 'liquid-glass') {
      for (const control of [a, b, all]) {
        expect(glyphPaint(control)).toEqual(
          expect.arrayContaining(['bg-slider-track', 'text-foreground'])
        );
        expect(control.getAttribute('aria-disabled')).toBe('true');
        expect(control.getAttribute('data-pui-style').split(/\s+/)).toEqual(
          expect.arrayContaining([
            'data-[disabled]:opacity-40',
            'data-[disabled]:cursor-not-allowed',
          ])
        );
        expect(glyphPaint(control)).not.toContain('bg-primary');
      }
    }
    a.click();
    expect(proposals).toBe(1);
    const tokens = (await collectProtoStyleTokens(
      path.resolve('packages/prototypes/' + family + '/src/checkbox-group')
    )) as string[];
    const css = renderProtoStyleTokenCss(tokens);
    expect(css).not.toContain('Unsupported Proto UI style tokens');
    // Disabled stays a rule-lowered Web state in every family. Focus-visible
    // lowers everywhere except shadcn, whose glyph-paint focus rules are gated
    // on the parameter state and emit unprefixed runtime tokens instead
    // (forced-colors-focus-outline proven below). Checked and mixed paint is
    // renderer-driven through watched-state glyph updates in every family;
    // the collector emits unprefixed indicator tokens rather than checked/mixed
    // variants. Controlled acceptance, refusal and disabled DOM paint are checked above.
    expect(
      tokens.some((x) => x.includes('data-[disabled]:')),
      tokens.join('\n')
    ).toBe(true);
    if (family === 'shadcn') {
      expect(tokens).toContain('forced-colors-focus-outline');
    } else {
      expect(
        tokens.some((x) => x.includes('data-[focus-visible]:')),
        tokens.join('\n')
      ).toBe(true);
    }
    if (family === 'liquid-glass') {
      expect(tokens).toEqual(
        expect.arrayContaining([
          'rounded-[5px]',
          'bg-primary',
          'text-primary-foreground',
          'bg-slider-track',
          'data-[disabled]:opacity-40',
        ])
      );
    }
  });
