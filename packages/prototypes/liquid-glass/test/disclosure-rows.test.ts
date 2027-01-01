import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import type { VisualFeedbackFrame } from '@proto.ui/module-feedback';
import * as accordion from '../src/accordion';
import * as collapsible from '../src/collapsible';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const tokens = (el: Element) => (el.getAttribute('data-pui-style') ?? '').split(/\s+/);

const materials = new WeakMap<HTMLElement, VisualFeedbackFrame['material']>();
function expectNoMaterial(...parts: HTMLElement[]) {
  for (const part of parts) expect(materials.get(part)).toEqual({ slot: null, candidates: [] });
}

beforeEach(() => {
  for (const proto of [
    accordion.accordionRoot,
    accordion.accordionItem,
    accordion.accordionHeading,
    accordion.accordionTrigger,
    accordion.accordionContent,
    collapsible.collapsibleRoot,
    collapsible.collapsibleTrigger,
    collapsible.collapsibleContent,
  ]) {
    if (customElements.get(proto.name)) continue;
    AdaptToWebComponent(proto as any, {
      createVisualSink: (host, effects) => ({
        commit(frame) {
          materials.set(host, frame.material);
          effects.queueStyle({ ...frame.style, tokens: [...frame.style.tokens] });
          effects.requestFlush();
        },
        release() {
          materials.delete(host);
        },
      }),
    });
  }
  document.documentElement.dataset.controlProfile = 'coarse';
});
afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  delete document.documentElement.dataset.controlProfile;
});

async function switchProfile(profile: 'coarse' | 'fine') {
  document.documentElement.dataset.controlProfile = profile;
  // happy-dom 在下一轮事件循环交付根属性的 MutationObserver 通知。
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flush();
}

async function mount(rootProps: Record<string, unknown> = {}, itemProps = {}) {
  const make = (role: string, props = {}, ...children: (Node | string)[]) => {
    const el = document.createElement(`liquid-glass-accordion-${role}`) as any;
    setElementProps(el, props);
    el.append(...children);
    return el;
  };
  const trigger = make('trigger', {}, 'Shipping');
  const content = make('content', { keepMounted: true }, 'Three days');
  const root = make(
    'root',
    rootProps,
    make('item', { value: 'a', ...itemProps }, make('heading', {}, trigger), content)
  );
  document.body.append(root);
  await flush();
  return { root, trigger, content, arrow: () => trigger.querySelector('svg')!.parentElement! };
}

describe('Liquid Glass Accordion rows', () => {
  it('is a card of 52px rows without glass, whose arrow turns down', async () => {
    const f = await mount();
    expect(tokens(f.root)).toContain('rounded-[26px]');
    expect(tokens(f.trigger)).toEqual(expect.arrayContaining(['min-h-[52px]', 'text-[1.0625rem]']));
    expectNoMaterial(f.root, f.trigger, f.content);
    expect(tokens(f.arrow())).toContain('rotate-0');
    f.trigger.dispatchEvent(new CustomEvent('pointer.down'));
    f.trigger.click();
    await flush();
    expect(tokens(f.arrow())).toContain('rotate-90');
    expect(tokens(f.content)).toEqual(expect.arrayContaining(['block', 'ps-9']));
  });

  it('mirrors the arrow from right to left', async () => {
    const f = await mount({ direction: 'rtl', openItems: ['a'] });
    expect(tokens(f.arrow())).toContain('-rotate-90');
    expect(tokens(f.root)).toContain('direction-rtl');
  });

  it('greys a disabled row and leaves the last open one focusable', async () => {
    const off = await mount({}, { disabled: true });
    expect(tokens(off.trigger)).toContain('text-muted-foreground');
    document.body.replaceChildren();
    const last = await mount({ openItems: ['a'], allowEmpty: false });
    expect(last.trigger.getAttribute('aria-disabled')).toBe('true');
    expect(tokens(last.trigger)).toContain('cursor-default');
    expect(tokens(last.trigger)).not.toContain('pointer-events-none');
  });

  it('has neither card nor lines on macOS and puts the arrow first', async () => {
    document.documentElement.dataset.controlProfile = 'fine';
    const f = await mount({ openItems: ['a'] });
    expect(tokens(f.root)).toEqual(expect.arrayContaining(['bg-transparent', 'rounded-none']));
    expect(tokens(f.trigger)).toEqual(
      expect.arrayContaining(['min-h-6', 'ps-0', 'text-[0.8125rem]'])
    );
    expect(f.trigger.firstElementChild).toBe(f.arrow());
    for (const el of document.querySelectorAll('[data-pui-style]'))
      expect(tokens(el)).not.toContain('border-t');
  });
});

describe('Liquid Glass Collapsible', () => {
  async function mountRow() {
    const root = document.createElement('liquid-glass-collapsible-root');
    const trigger = document.createElement('liquid-glass-collapsible-trigger');
    const content = document.createElement('liquid-glass-collapsible-content');
    trigger.append('Shipping');
    content.append('Three days');
    root.append(trigger, content);
    document.body.append(root);
    await flush();
    return { root, trigger, content, arrow: () => trigger.querySelector('svg')!.parentElement! };
  }

  it.each(['coarse', 'fine'])('keeps a held %s row free of material', async (profile) => {
    document.documentElement.dataset.controlProfile = profile;
    const { root, trigger } = await mountRow();
    expectNoMaterial(root, trigger);
    expect(tokens(trigger)).not.toContain('bg-fill');
    const pointer = { bubbles: true, isPrimary: true, pointerId: 1 };
    trigger.dispatchEvent(new PointerEvent('pointerdown', pointer));
    await flush();
    expect(tokens(trigger).includes('bg-fill')).toBe(profile === 'coarse');
    expectNoMaterial(root, trigger);
    trigger.dispatchEvent(new PointerEvent('pointercancel', pointer));
    await flush();
    expect(tokens(trigger)).not.toContain('bg-fill');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the row open while moving the arrow and changing the panel inset', async () => {
    const { root, trigger, content, arrow } = await mountRow();
    expect(tokens(root)).toContain('rounded-[26px]');
    expect(tokens(trigger)).toContain('min-h-[52px]');
    expect(tokens(arrow())).toEqual(expect.arrayContaining(['ms-auto', 'rotate-0']));
    trigger.click();
    await flush();
    expect(tokens(arrow())).toContain('rotate-90');
    expect(arrow().querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(tokens(content)).toEqual(expect.arrayContaining(['block', 'ps-9']));
    expect(tokens(content.firstElementChild!)).toContain('border-t');
    expectNoMaterial(root, trigger, content);

    await switchProfile('fine');
    expect(tokens(root)).toContain('bg-transparent');
    expect(tokens(trigger)).toContain('min-h-6');
    expect(tokens(arrow())).toEqual(expect.arrayContaining(['order-first', 'rotate-90']));
    expect(tokens(arrow())).not.toContain('ms-auto');
    expect(tokens(content)).toEqual(expect.arrayContaining(['block', 'ps-3']));
    expect(tokens(content.firstElementChild!)).toContain('hidden');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expectNoMaterial(root, trigger, content);

    await switchProfile('coarse');
    expect(tokens(arrow())).toContain('ms-auto');
    expect(tokens(arrow())).not.toContain('order-first');
    expect(tokens(content.firstElementChild!)).toContain('border-t');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});
