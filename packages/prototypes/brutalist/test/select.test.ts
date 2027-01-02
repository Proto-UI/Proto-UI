import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebComponentAdapterElement } from '@proto.ui/adapter-web-component';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { styleContains } from '../../test-utils/style';
import { installRenderingOpportunities } from '../../test-utils/rendering-opportunities';
import {
  selectContent,
  selectItem,
  selectRoot,
  selectTrigger,
  selectValue,
  webRetainedSelectContent,
} from '../src/select';

type SelectRootElement = WebComponentAdapterElement<typeof selectRoot>;
type SelectTriggerElement = WebComponentAdapterElement<typeof selectTrigger> & {
  setProps(next: Record<string, unknown>): void;
};
type SelectValueElement = WebComponentAdapterElement<typeof selectValue>;
type SelectContentElement = WebComponentAdapterElement<typeof selectContent>;
type SelectItemElement = WebComponentAdapterElement<typeof selectItem>;

AdaptToWebComponent(selectRoot);
AdaptToWebComponent(selectTrigger);
AdaptToWebComponent(selectValue);
AdaptToWebComponent(selectContent);
AdaptToWebComponent(selectItem);

async function flush(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await flush();
}

function createSelect(options?: {
  root?: Record<string, unknown>;
  trigger?: Record<string, unknown>;
  value?: Record<string, unknown>;
  content?: Record<string, unknown>;
  contentElement?: WebComponentAdapterElement<typeof selectContent>;
  items?: Array<Record<string, unknown>>;
}) {
  const root = document.createElement(selectRoot.name) as SelectRootElement;
  const trigger = document.createElement(selectTrigger.name) as SelectTriggerElement;
  const value = document.createElement(selectValue.name) as SelectValueElement;
  const content =
    options?.contentElement ?? (document.createElement(selectContent.name) as SelectContentElement);
  const itemProps = options?.items ?? [
    { value: 'alpha', textValue: 'Alpha' },
    { value: 'beta', textValue: 'Beta' },
  ];
  const items = itemProps.map((props) => {
    const item = document.createElement(selectItem.name) as SelectItemElement;
    setElementProps(item, props);
    item.textContent = String(props.textValue ?? props.value ?? 'Option');
    content.appendChild(item);
    return item;
  });
  setElementProps(root, options?.root ?? {});
  setElementProps(trigger, options?.trigger ?? {});
  setElementProps(value, options?.value ?? {});
  setElementProps(
    content,
    options?.content ?? {
      side: 'right',
      align: 'start',
      avoidCollisions: false,
    }
  );
  trigger.appendChild(value);
  root.append(trigger, content);
  document.body.appendChild(root);
  return { root, trigger, value, content, items };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});

describe('prototypes/brutalist: select', () => {
  it('projects five direct entries with inherited value and combobox ownership', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-1
    vi.useFakeTimers();
    const { root, trigger, value, content } = createSelect({
      root: { defaultValue: 'alpha' },
    });
    await settle();

    expect(selectRoot.name).toBe('brutalist-select-root');
    expect(selectTrigger.name).toBe('brutalist-select-trigger');
    expect(selectValue.name).toBe('brutalist-select-value');
    expect(selectContent.name).toBe('brutalist-select-content');
    expect(selectItem.name).toBe('brutalist-select-item');
    expect(root.getExposes().value.get()).toBe('alpha');
    expect(root.getExposes().textValue.get()).toBe('Alpha');
    expect(value.getExposes().displayValue.get()).toBe('Alpha');
    expect(value.textContent).toBe('Alpha');
    expect(trigger.getAttribute('role')).toBe('combobox');
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toMatch(/^pui-select-\d+-content$/);
    trigger.click();
    await settle();
    expect(content.id).toBe(trigger.getAttribute('aria-controls'));
  });

  it('keeps a controlled selection label current while initially closed and returns keyboard focus', async () => {
    vi.useFakeTimers();
    const { root, trigger, value, content, items } = createSelect({
      root: { value: 'alpha' },
      value: { placeholder: 'Pick one' },
    });
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(root.getExposes().textValue.get()).toBe('Alpha');
    expect(value.textContent).toBe('Alpha');

    // The selected label is not a string cached in the skin. Updates to the
    // controlled value and author-supplied text must be observed before opening.
    setElementProps(root, { value: 'beta' });
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(value.getExposes().displayValue.get()).toBe('Beta');
    expect(value.textContent).toBe('Beta');
    setElementProps(items[1], { value: 'beta', textValue: 'Beta renamed' });
    await settle();
    expect(root.getExposes().textValue.get()).toBe('Beta renamed');
    expect(value.textContent).toBe('Beta renamed');

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    await vi.advanceTimersByTimeAsync(160);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(content.getAttribute('role')).toBe('listbox');
    expect(items[1].getAttribute('aria-selected')).toBe('true');
    expect(items[1].querySelector('svg path[d="m20 6-11 11-5-5"]')).not.toBeNull();
    expect(document.activeElement).toBe(items[1]);
    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    await vi.advanceTimersByTimeAsync(110);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
    expect(value.textContent).toBe('Beta renamed');
  });

  it('registers default and explicitly retained Web content together without sharing ownership', async () => {
    vi.useFakeTimers();
    expect(selectContent.name).toBe('brutalist-select-content');
    expect(webRetainedSelectContent.name).toBe('brutalist-select-content-web-retained');
    const RetainedContent = AdaptToWebComponent(webRetainedSelectContent);
    const normal = createSelect({ root: { defaultValue: 'alpha' } });
    const retained = createSelect({
      root: { defaultValue: 'beta' },
      contentElement: new RetainedContent(),
    });
    await settle();
    expect(normal.content.localName).toBe('brutalist-select-content');
    expect(retained.content.localName).toBe('brutalist-select-content-web-retained');
    expect(normal.value.textContent).toBe('Alpha');
    expect(retained.value.textContent).toBe('Beta');
    expect(normal.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(retained.trigger.getAttribute('aria-expanded')).toBe('false');
    retained.trigger.click();
    await settle();
    expect(retained.trigger.getAttribute('aria-expanded')).toBe('true');
    expect(normal.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(retained.items[1].getAttribute('aria-selected')).toBe('true');
    retained.items[0].click();
    await settle();
    expect(retained.value.textContent).toBe('Alpha');
    expect(retained.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(normal.value.textContent).toBe('Alpha');
    normal.trigger.click();
    await settle();
    expect(normal.trigger.getAttribute('aria-expanded')).toBe('true');
    expect(retained.trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('maps Trigger sizes and restores default after prop removal', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-2
    const { trigger } = createSelect();
    await flush();
    expect(styleContains(trigger, 'h-10')).toBe(true);
    expect(styleContains(trigger, 'h-8')).toBe(false);

    trigger.setProps({ size: 'sm' });
    await flush();
    expect(styleContains(trigger, 'h-8')).toBe(true);
    expect(styleContains(trigger, 'h-10')).toBe(false);

    trigger.setProps({});
    await flush();
    expect(styleContains(trigger, 'h-10')).toBe(true);
    expect(styleContains(trigger, 'h-8')).toBe(false);
  });

  it('opts into elevated Trigger feedback and restores flat on prop removal while keeping Neo-Brutalist Content depth', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-8
    vi.useFakeTimers();
    const { root, trigger, content } = createSelect();
    await settle();
    const depth = 'shadow-[4px_4px_0_0_#000]';
    expect(styleContains(trigger, depth)).toBe(false);
    for (const token of [
      'translate-x-0.5',
      'translate-x-1',
      'shadow-[0_0_0_0_#000]',
      'hit-envelope-translate-1',
    ])
      expect(styleContains(trigger, token)).toBe(false);
    trigger.setProps({ appearance: 'elevated', size: 'sm' });
    await flush();
    expect(styleContains(trigger, depth)).toBe(true);
    expect(styleContains(trigger, 'h-8')).toBe(true);
    trigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().hovered.get()).toBe(true);
    for (const token of [
      'translate-x-0.5',
      'translate-y-0.5',
      'shadow-[2px_2px_0_0_#000]',
      'hit-envelope-translate-1',
    ]) {
      expect(styleContains(trigger, token)).toBe(true);
    }
    expect(styleContains(trigger, depth)).toBe(false);
    trigger.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    await flush();
    expect(styleContains(trigger, depth)).toBe(true);
    expect(styleContains(trigger, 'translate-x-0.5')).toBe(false);
    expect(styleContains(trigger, 'hit-envelope-translate-1')).toBe(false);
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().pressed.get()).toBe(true);
    for (const token of [
      'translate-x-1',
      'translate-y-1',
      'shadow-[0_0_0_0_#000]',
      'hit-envelope-translate-1',
    ]) {
      expect(styleContains(trigger, token)).toBe(true);
    }
    trigger.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    trigger.click();
    await settle();
    expect(root.getExposes().open.get()).toBe(true);
    expect(styleContains(content, depth)).toBe(true);
    expect(content.getAttribute('data-pui-style')).not.toContain('translate-x-1');
    trigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().hovered.get()).toBe(true);
    trigger.setProps({});
    await flush();
    expect(trigger.getExposes().hovered.get()).toBe(true);
    expect(styleContains(trigger, depth)).toBe(false);
    expect(styleContains(trigger, 'translate-x-1')).toBe(false);
    expect(styleContains(trigger, 'hit-envelope-translate-1')).toBe(false);
    expect(styleContains(trigger, 'translate-y-1')).toBe(false);
    trigger.setProps({ appearance: 'elevated', disabled: true });
    await settle();
    expect(trigger.getExposes().disabled.get()).toBe(true);
    expect(styleContains(trigger, 'pointer-events-none')).toBe(true);
    trigger.setProps({});
    await settle();
    expect(styleContains(trigger, depth)).toBe(false);
    expect(styleContains(trigger, 'h-10')).toBe(true);
    expect(trigger.getExposes().disabled.get()).toBe(false);
    expect(styleContains(trigger, 'opacity-50')).toBe(false);
    expect(styleContains(trigger, 'pointer-events-none')).toBe(false);
    expect(styleContains(trigger, 'translate-x-1')).toBe(false);
    expect(styleContains(trigger, 'hit-envelope-translate-1')).toBe(false);
    expect(styleContains(trigger, 'translate-y-1')).toBe(false);
    for (const token of [
      'translate-x-0.5',
      'translate-x-1',
      'shadow-[0_0_0_0_#000]',
      'hit-envelope-translate-1',
    ])
      expect(styleContains(trigger, token)).toBe(false);
  });

  it('renders inherited placeholder text, muted state, and trailing chevron', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-3
    const { trigger, value } = createSelect({
      value: { placeholder: 'Pick one' },
      items: [],
    });
    await flush();

    expect(trigger.getExposes().placeholder.get()).toBe(true);
    expect(trigger.hasAttribute('data-placeholder')).toBe(true);
    expect(styleContains(trigger, 'text-main-foreground')).toBe(true);
    expect(value.getExposes().displayValue.get()).toBe('Pick one');
    expect(value.textContent).toBe('Pick one');
    const chevron = trigger.querySelector('svg');
    expect(chevron?.parentElement?.getAttribute('data-pui-style') ?? '').not.toContain(
      'opacity-50'
    );
    expect(chevron?.parentElement?.className ?? '').not.toContain('opacity-50');
    expect(chevron?.getAttribute('width')).toBe('16');
    expect(chevron?.getAttribute('height')).toBe('16');
    expect(chevron?.querySelector('path')?.getAttribute('d')).toBe('m6 9 6 6 6-6');
  });

  it('activates Trigger interaction states while preserving square panel grammar', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-4
    vi.useFakeTimers();
    const { root, trigger } = createSelect();
    await flush();

    for (const token of [
      'rounded-base',
      'border-2',
      'border-black',
      'bg-main',
      'px-3',
      'py-2',
      'text-sm',
    ]) {
      expect(styleContains(trigger, token)).toBe(true);
    }

    trigger.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().hovered.get()).toBe(true);
    expect(styleContains(trigger, 'border-black')).toBe(true);
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().pressed.get()).toBe(true);
    expect(styleContains(trigger, 'border-black')).toBe(true);
    trigger.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));

    expect(styleContains(trigger, 'ring-2')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const matchesSpy = vi
      .spyOn(trigger, 'matches')
      .mockImplementation((selector: string) => selector === ':focus-visible');
    trigger.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await flush();
    expect(trigger.getExposes().focusVisible.get()).toBe(true);
    expect(styleContains(trigger, 'ring-2')).toBe(true);
    expect(styleContains(trigger, 'ring-offset-background')).toBe(true);

    trigger.setProps({ disabled: true });
    await flush();
    trigger.click();
    await settle();
    expect(trigger.getExposes().disabled.get()).toBe(true);
    expect(root.getExposes().open.get()).toBe(false);
    expect(styleContains(trigger, 'pointer-events-none')).toBe(true);
    expect(styleContains(trigger, 'opacity-50')).toBe(true);
  });

  it('renders inherited displayValue precedence and null for an empty display', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-5
    vi.useFakeTimers();
    const selected = createSelect({ root: { defaultValue: 'alpha' } });
    await settle();
    expect(selected.value.getExposes().displayValue.get()).toBe('Alpha');
    expect(selected.value.textContent).toBe('Alpha');
    selected.root.remove();
    await flush();

    const empty = createSelect({ items: [] });
    await flush();
    expect(empty.value.getExposes().displayValue.get()).toBe('');
    expect(empty.value.textContent).toBe('');
    expect(empty.value.childNodes).toHaveLength(0);
  });

  it('retains the anchored panel for 150ms enter and 100ms leave', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-6
    vi.useFakeTimers();
    const frame = installRenderingOpportunities();
    const lifecycle: Array<{ type: string; epoch?: number }> = [];
    // Keep the authored prototype intact; this fixture owns its diagnostic sink.
    const TracedContent = AdaptToWebComponent(selectContent, {
      registerAs: 'brutalist-select-conceal-content',
      diagnostics: {
        onLifecycleEvent(event) {
          if (
            event.type === 'mount.mounted' ||
            event.type === 'unmount.begin' ||
            event.type === 'unmount.done' ||
            event.type === 'instance.dispose.done'
          )
            lifecycle.push(event);
        },
      },
    });
    try {
      const { root, trigger, content, items } = createSelect({
        contentElement: new TracedContent(),
      });
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('closed');
      expect(content.getExposes().isPresent.get()).toBe(false);

      trigger.click();
      await settle();
      expect(root.getExposes().open.get()).toBe(true);
      expect(content.getExposes().transitionState.get()).toBe('entering');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(content.parentElement).toBe(document.body);
      expect(lifecycle).toEqual([{ type: 'mount.mounted', epoch: expect.any(Number) }]);
      const mounted = lifecycle.slice();
      const epoch = mounted[0]?.epoch;
      expect(content.style.position).toBe('fixed');
      expect(content.dataset.side).toBe('right');
      for (const token of [
        'w-[var(--proto-ui-anchor-width)]',
        'min-w-[var(--proto-ui-anchor-width)]',
        'p-1.5',
        'duration-150',
        'rounded-base',
        'border-2',
        'border-black',
        'bg-secondary-background',
        'shadow-[4px_4px_0_0_#000]',
        'text-foreground',
        'animate-in',
        'fade-in-0',
        'zoom-in-95',
        'slide-in-from-left-2',
      ]) {
        expect(styleContains(content, token)).toBe(true);
      }
      await vi.advanceTimersByTimeAsync(149);
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('entered');

      items[0]?.click();
      await settle();
      expect(root.getExposes().open.get()).toBe(false);
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      expect(styleContains(content, 'animate-out')).toBe(true);
      expect(styleContains(content, 'fade-out-0')).toBe(true);
      expect(styleContains(content, 'zoom-out-95')).toBe(true);
      await vi.advanceTimersByTimeAsync(99);
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('closed');
      // Keep the 150/100ms semantic clocks above. The marker follows the closed
      // intent now; the physical portal retains both conceal opportunities.
      expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
      expect(content.parentElement).toBe(document.body);
      expect(lifecycle).toEqual(mounted);
      expect(await frame()).toBeGreaterThan(0);
      expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
      expect(content.parentElement).toBe(document.body);
      expect(lifecycle).toEqual(mounted);
      expect(await frame()).toBeGreaterThan(0);
      expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
      expect(content.parentElement).toBe(root);
      expect([...content.querySelectorAll(selectItem.name)]).toEqual(items);
      expect(lifecycle).toEqual([
        ...mounted,
        { type: 'unmount.begin', epoch },
        { type: 'unmount.done', epoch },
      ]);
    } finally {
      frame.restore();
    }
  });

  it('applies the public popper/center defaults and preserves explicit zero gap and timings', async () => {
    vi.useFakeTimers();
    const bounds = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.tagName === selectTrigger.name.toUpperCase())
          return new DOMRect(100, 100, 140, 30);
        if (this.tagName === selectContent.name.toUpperCase()) return new DOMRect(0, 0, 140, 60);
        return new DOMRect(0, 0, 1024, 768);
      });
    try {
      const { root, trigger, content, items } = createSelect({
        root: { defaultValue: 'beta' },
        // Disable collision correction so requested default bottom/center is
        // directly observable in this mocked-layout fixture.
        content: { avoidCollisions: false },
      });
      await settle();
      trigger.click();
      await settle();
      expect(content.getExposes().placedBy.get()).toBe('popper');
      expect(content.dataset.side).toBe('bottom');
      expect(content.dataset.align).toBe('center');
      const defaultTop = Number.parseFloat(content.style.top);
      expect(defaultTop).toBe(134);
      expect(document.activeElement).toBe(items[1]);
      await vi.advanceTimersByTimeAsync(150);
      await flush();
      setElementProps(content, {
        sideOffset: 0,
        enterDuration: 0,
        leaveDuration: 0,
        avoidCollisions: false,
      });
      await settle();
      expect(Number.parseFloat(content.style.top)).toBe(defaultTop - 4);
      trigger.click();
      await settle();
      expect(root.getExposes().open.get()).toBe(false);
      expect(content.getExposes().transitionState.get()).toBe('closed');
      trigger.click();
      await settle();
      expect(root.getExposes().open.get()).toBe(true);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(document.activeElement).toBe(items[1]);
    } finally {
      bounds.mockRestore();
    }
  });

  it.each([undefined, 'reverse'])(
    'reverses an interrupted real open/close transition with interrupt=%s',
    async (interrupt) => {
      vi.useFakeTimers();
      const { root, content, items } = createSelect({
        root: { open: false, value: 'beta' },
        content: interrupt === undefined ? {} : { interrupt },
      });
      await settle();
      setElementProps(root, { open: true, value: 'beta' });
      await settle();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      await vi.advanceTimersByTimeAsync(50);
      setElementProps(root, { open: false, value: 'beta' });
      await settle();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      await vi.advanceTimersByTimeAsync(20);
      setElementProps(root, { open: true, value: 'beta' });
      await settle();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      await vi.advanceTimersByTimeAsync(150);
      await settle();
      expect(root.getExposes().open.get()).toBe(true);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(document.activeElement).toBe(items[1]);
    }
  );

  it('keeps selection check-only while active and focused items receive the accent pair', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-7
    vi.useFakeTimers();
    const { root, trigger, value, items } = createSelect({
      root: { defaultValue: 'alpha' },
    });
    await settle();
    const alpha = items[0];
    const beta = items[1];
    if (!alpha || !beta) throw new Error('Expected two Select items.');

    expect(alpha.getExposes().selected.get()).toBe(true);
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    expect(alpha.hasAttribute('data-selected')).toBe(true);
    expect(styleContains(alpha, 'data-[selected]:bg-main')).toBe(false);
    expect(styleContains(alpha, 'bg-main')).toBe(false);
    expect(styleContains(alpha, 'border-black')).toBe(false);
    expect(styleContains(alpha, 'data-[selected]:text-main-foreground')).toBe(false);
    expect(alpha.querySelector('svg')?.querySelector('path')?.getAttribute('d')).toBe(
      'm20 6-11 11-5-5'
    );
    expect(beta.querySelector('svg')).toBeNull();
    const glyph = alpha.querySelector('svg');
    const glyphFrame = glyph?.parentElement;
    expect(glyph?.getAttribute('width')).toBe('16');
    expect(glyph?.getAttribute('height')).toBe('16');
    if (!glyphFrame) throw new Error('Expected owned glyph frame.');
    for (const token of ['flex', 'size-4', 'shrink-0'])
      expect(styleContains(glyphFrame, token)).toBe(true);
    const indicator = glyphFrame.parentElement;
    expect(indicator).toBeTruthy();
    for (const token of ['absolute', 'right-2', 'size-3.5'])
      expect(styleContains(indicator!, token)).toBe(true);
    for (const token of ['rounded-sm', 'w-full', 'font-sans', 'text-sm', 'pl-2', 'pr-8']) {
      expect(styleContains(alpha, token)).toBe(true);
    }

    trigger.click();
    await settle();
    beta.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    await flush();
    // Entry only observes hover. P-BASE-SELECT-ITEM-MOUSE-FOCUS-HANDOFF
    // admits known mouse movement through the shared Focus owner.
    expect(beta.getExposes().hovered.get()).toBe(true);
    expect(beta.getExposes().active.get()).toBe(false);
    expect(document.activeElement).toBe(alpha);
    beta.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', buttons: 0 })
    );
    await flush();
    expect(document.activeElement).toBe(beta);
    expect(beta.getExposes().active.get()).toBe(true);
    expect(alpha.getExposes().selected.get()).toBe(true);
    await settle();
    expect(alpha.getExposes().active.get()).toBe(false);
    expect(beta.getExposes().focused.get()).toBe(true);
    expect(styleContains(alpha, 'bg-main')).toBe(false);
    expect(alpha.querySelector('svg')).not.toBeNull();
    expect(styleContains(beta, 'bg-main')).toBe(true);
    expect(styleContains(beta, 'text-main-foreground')).toBe(true);
    beta.click();
    await settle();
    expect(root.getExposes().value.get()).toBe('beta');
    expect(value.textContent).toBe('Beta');
    expect(alpha.getExposes().selected.get()).toBe(false);
    expect(beta.getExposes().selected.get()).toBe(true);
    expect(alpha.querySelector('svg')).toBeNull();
    expect(beta.querySelector('svg')?.querySelector('path')?.getAttribute('d')).toBe(
      'm20 6-11 11-5-5'
    );
  });

  it('withdraws enter motion after entering and does not replay it when reducedMotion returns to no-preference while entered', async () => {
    // T-BRUTALIST-SELECT-0001-CASE-6
    vi.useFakeTimers();
    let reduce = false;
    const listeners = new Map<string, Set<() => void>>();
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      get matches() {
        return query === '(prefers-reduced-motion: reduce)'
          ? reduce
          : query === '(prefers-reduced-motion: no-preference)'
            ? !reduce
            : false;
      },
      media: query,
      onchange: null,
      addEventListener(type: string, cb: EventListenerOrEventListenerObject | null) {
        if (type !== 'change' || typeof cb !== 'function') return;
        if (!listeners.has(query)) listeners.set(query, new Set());
        listeners.get(query)!.add(cb as () => void);
      },
      removeEventListener(type: string, cb: EventListenerOrEventListenerObject | null) {
        if (type !== 'change' || typeof cb !== 'function') return;
        listeners.get(query)?.delete(cb as () => void);
      },
      addListener() {},
      removeListener() {},
      dispatchEvent: () => true,
    }));
    const setReducedMotion = (next: boolean) => {
      reduce = next;
      for (const cbs of listeners.values()) {
        for (const cb of [...cbs]) cb();
      }
    };

    try {
      const { root, trigger, content } = createSelect();
      await settle();
      trigger.click();
      await settle();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      for (const tok of ['animate-in', 'fade-in-0', 'zoom-in-95', 'slide-in-from-left-2']) {
        expect(styleContains(content, tok)).toBe(true);
      }

      await vi.advanceTimersByTimeAsync(150);
      await flush();
      expect(root.getExposes().open.get()).toBe(true);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      for (const tok of ['animate-in', 'fade-in-0', 'zoom-in-95', 'slide-in-from-left-2']) {
        expect(styleContains(content, tok)).toBe(false);
      }

      setReducedMotion(true);
      await flush();
      expect(styleContains(content, 'animate-none')).toBe(true);

      // Returning to no-preference while entered must not re-arm pui-enter.
      setReducedMotion(false);
      await flush();
      expect(styleContains(content, 'animate-none')).toBe(false);
      for (const tok of ['animate-in', 'fade-in-0', 'zoom-in-95', 'slide-in-from-left-2']) {
        expect(styleContains(content, tok)).toBe(false);
      }
    } finally {
      document.body.replaceChildren();
      await flush();
      vi.restoreAllMocks();
    }
  });
});
