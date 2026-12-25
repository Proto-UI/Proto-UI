import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as accordion from '../src/accordion';
import * as collapsible from '../src/collapsible';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const tokens = (el: Element) => (el.getAttribute('data-pui-style') ?? '').split(/\s+/);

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
  ])
    if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
  document.documentElement.dataset.controlProfile = 'coarse';
});
afterEach(async () => {
  delete document.documentElement.dataset.controlProfile;
  document.body.replaceChildren();
  await flush();
});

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
    expect(document.querySelector('[data-pui-glass],[data-pui-material]')).toBeNull();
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
  it('is one such row on each platform', async () => {
    const root = document.createElement('liquid-glass-collapsible-root') as any;
    const trigger = document.createElement('liquid-glass-collapsible-trigger') as any;
    const content = document.createElement('liquid-glass-collapsible-content') as any;
    trigger.append('Shipping');
    content.append('Three days');
    root.append(trigger, content);
    document.body.append(root);
    await flush();
    const arrow = () => trigger.querySelector('svg')!.parentElement!;
    expect(tokens(root)).toContain('rounded-[26px]');
    expect(tokens(trigger)).toContain('min-h-[52px]');
    expect(trigger.lastElementChild).toBe(arrow());
    expect(document.querySelector('[data-pui-glass],[data-pui-material]')).toBeNull();
    trigger.click();
    await flush();
    expect(tokens(arrow())).toContain('rotate-90');
    expect(arrow().querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    document.documentElement.dataset.controlProfile = 'fine';
    await flush();
    expect(trigger.firstElementChild).toBe(arrow());
    await expect.poll(() => tokens(root)).toContain('bg-transparent');
  });
});
