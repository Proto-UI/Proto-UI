import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  renderProtoStyleTokenCss,
  renderProtoShadowStyleTokenCss,
} from '../../../cli/src/services/proto-style-css';
import { styleContains } from '../../test-utils/style';
import * as ShadcnPackage from '../src';
import * as tooltipFamily from '../src/tooltip';
import type {
  ShadcnTooltipContentProps,
  ShadcnTooltipGroupProps,
  ShadcnTooltipRootProps,
} from '../src/tooltip';

type HasUnsupportedRootApi =
  Extract<
    'asChild' | 'delayDuration' | 'disableHoverableContent',
    keyof ShadcnTooltipRootProps
  > extends never
    ? false
    : true;
type HasUnsupportedGroupApi =
  Extract<
    'asChild' | 'delayDuration' | 'disableHoverableContent',
    keyof ShadcnTooltipGroupProps
  > extends never
    ? false
    : true;
type HasUnsupportedContentApi =
  Extract<'asChild' | 'forceMount', keyof ShadcnTooltipContentProps> extends never ? false : true;

const { ShadcnTooltipContent, ShadcnTooltipGroup, ShadcnTooltipRoot, ShadcnTooltipTrigger } =
  tooltipFamily;
const TooltipGroupElement = AdaptToWebComponent(ShadcnTooltipGroup);
const TooltipRootElement = AdaptToWebComponent(ShadcnTooltipRoot);
const TooltipTriggerElement = AdaptToWebComponent(ShadcnTooltipTrigger);
const TooltipContentElement = AdaptToWebComponent(ShadcnTooltipContent);

async function flush(): Promise<void> {
  for (let index = 0; index < 4; index += 1) await Promise.resolve();
}

async function advance(milliseconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(milliseconds);
  await flush();
}

function appendTooltip(parent: HTMLElement, props: Record<string, unknown> = {}) {
  const root = new TooltipRootElement();
  const trigger = new TooltipTriggerElement();
  const content = new TooltipContentElement();
  setElementProps(root, props as any);
  root.append(trigger, content);
  parent.appendChild(root);
  return { root, trigger, content };
}

function exportedPrototypeName(value: unknown): string | null {
  if (!value || typeof value !== 'object' || !('name' in value)) return null;
  return typeof value.name === 'string' ? value.name : null;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('prototypes/shadcn: tooltip', () => {
  it('exports only Group, Root, Trigger, and Content through family and package entries', () => {
    expect(
      Object.fromEntries(
        Object.entries(tooltipFamily).map(([name, value]) => [name, exportedPrototypeName(value)])
      )
    ).toEqual({
      ShadcnTooltipContent: 'shadcn-tooltip-content',
      ShadcnTooltipGroup: 'shadcn-tooltip-group',
      ShadcnTooltipRoot: 'shadcn-tooltip-root',
      ShadcnTooltipTrigger: 'shadcn-tooltip-trigger',
      shadcnTooltipContent: 'shadcn-tooltip-content',
      shadcnTooltipGroup: 'shadcn-tooltip-group',
      shadcnTooltipRoot: 'shadcn-tooltip-root',
      shadcnTooltipTrigger: 'shadcn-tooltip-trigger',
    });
    expect(
      Object.fromEntries(
        Object.entries(ShadcnPackage)
          .filter(([name]) => name.toLowerCase().includes('tooltip'))
          .map(([name, value]) => [name, exportedPrototypeName(value)])
      )
    ).toEqual({
      ShadcnTooltipContent: 'shadcn-tooltip-content',
      ShadcnTooltipGroup: 'shadcn-tooltip-group',
      ShadcnTooltipRoot: 'shadcn-tooltip-root',
      ShadcnTooltipTrigger: 'shadcn-tooltip-trigger',
      shadcnTooltipContent: 'shadcn-tooltip-content',
      shadcnTooltipGroup: 'shadcn-tooltip-group',
      shadcnTooltipRoot: 'shadcn-tooltip-root',
      shadcnTooltipTrigger: 'shadcn-tooltip-trigger',
    });
    expect(Object.keys(tooltipFamily).some((name) => /arrow|portal/i.test(name))).toBe(false);
    expectTypeOf<HasUnsupportedRootApi>().toEqualTypeOf<false>();
    expectTypeOf<HasUnsupportedGroupApi>().toEqualTypeOf<false>();
    expectTypeOf<HasUnsupportedContentApi>().toEqualTypeOf<false>();
  });

  it('projects the governed Group, Trigger, and opened Content surfaces', async () => {
    const group = new TooltipGroupElement();
    const { trigger, content } = appendTooltip(group, { defaultOpen: true });
    document.body.append(group);
    await flush();

    for (const token of ['inline-flex']) expect(styleContains(group, token), token).toBe(true);
    for (const token of ['inline-flex', 'cursor-pointer', 'outline-none']) {
      expect(styleContains(trigger, token), token).toBe(true);
    }
    const surface = [
      'z-50',
      'inline-flex',
      'w-fit',
      'max-w-80',
      'items-center',
      'gap-1.5',
      'rounded-md',
      'bg-foreground',
      'px-3',
      'py-1.5',
      'text-xs',
      'text-background',
    ];
    for (const token of surface) expect(styleContains(content, token), token).toBe(true);
    // Entry paint is gated on open and preference.reducedMotion so reduced motion
    // removes animate-in/animate-out instead of competing with animate-none.
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.hasAttribute('data-open')).toBe(true);
    for (const token of ['animate-in', 'fade-in-0', 'zoom-in-95', 'slide-in-from-bottom-2']) {
      expect(styleContains(content, token), token).toBe(true);
    }
    for (const token of [
      'overflow-hidden',
      'border',
      'bg-popover',
      'text-popover-foreground',
      'shadow-md',
      'max-w-xs',
    ]) {
      expect(styleContains(content, token), token).toBe(false);
    }
    // Feed actual opened renderer output through both existing physical CSS paths.
    const emitted = (content.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
    for (const render of [renderProtoStyleTokenCss, renderProtoShadowStyleTokenCss]) {
      const css = render(emitted);
      expect(css).not.toContain('Unsupported Proto UI style tokens');
      for (const declaration of [
        'z-index: 50;',
        'display: inline-flex;',
        'width: fit-content;',
        'max-width: 20rem;',
        'align-items: center;',
        'gap: 0.375rem;',
        'background-color: var(--pui-foreground);',
        'color: var(--pui-background);',
        'padding-inline: 0.75rem;',
        'padding-block: 0.375rem;',
        'font-size: 0.75rem;',
      ])
        expect(css, declaration).toContain(declaration);
      expect(css).not.toContain('overflow: hidden;');
      expect(css).not.toContain('border-width: 1px;');
      expect(css).not.toContain('background-color: var(--pui-popover);');
      expect(css).not.toContain('box-shadow:');
    }
    expect(content.getAttribute('role')).toBe('tooltip');
    expect(content.hasAttribute('tabindex')).toBe(false);
  });

  it('derives hover, focus-visible, and press paint without adding activation ownership', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = appendTooltip(document.body, { openDelay: 0, closeDelay: 0 });
    await flush();

    expect(trigger.getAttribute('role')).toBeNull();
    expect(Object.keys(trigger.getExposes()).sort()).toEqual([
      'disabled',
      'focusSelf',
      'focusVisible',
      'focused',
      'hovered',
    ]);

    expect(styleContains(trigger, 'opacity-70')).toBe(false);
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);
    expect(styleContains(trigger, 'opacity-70')).toBe(true);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(styleContains(trigger, 'opacity-70')).toBe(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const matchesSpy = vi.spyOn(trigger, 'matches').mockReturnValue(true);
    trigger.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await advance(0);
    expect(trigger.getExposes().focusVisible.get()).toBe(true);
    const focusTokens = ['ring-2', 'ring-ring', 'ring-offset-2', 'ring-offset-background'];
    for (const token of focusTokens) {
      expect(styleContains(trigger, token), token).toBe(true);
    }
    trigger.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
    await advance(0);
    for (const token of focusTokens) {
      expect(styleContains(trigger, token), `withdrawn ${token}`).toBe(false);
    }
    matchesSpy.mockRestore();

    for (const event of ['pointerup', 'pointercancel', 'pointerleave']) {
      trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await advance(0);
      expect(styleContains(trigger, 'scale-[0.98]')).toBe(true);
      trigger.dispatchEvent(new PointerEvent(event, { bubbles: true }));
      await advance(0);
      expect(styleContains(trigger, 'scale-[0.98]')).toBe(false);
    }

    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await advance(0);
    expect(styleContains(trigger, 'scale-[0.98]')).toBe(true);
    setElementProps(root, { disabled: true, openDelay: 0, closeDelay: 0 } as any);
    await advance(0);
    expect(styleContains(trigger, 'cursor-not-allowed')).toBe(true);
    expect(styleContains(trigger, 'opacity-50')).toBe(true);
    expect(styleContains(trigger, 'scale-[0.98]')).toBe(false);
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await advance(0);
    expect(styleContains(trigger, 'scale-[0.98]')).toBe(false);
    setElementProps(root, { disabled: false, openDelay: 0, closeDelay: 0 } as any);
    await advance(0);
    expect(styleContains(trigger, 'cursor-not-allowed')).toBe(false);
    expect(styleContains(trigger, 'opacity-50')).toBe(false);
    expect(styleContains(trigger, 'scale-[0.98]')).toBe(false);
  });

  it('keeps Base 700/100/300ms defaults, warm sibling handoff, and disposal safety', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const group = new TooltipGroupElement();
    const first = appendTooltip(group);
    const second = appendTooltip(group);
    document.body.append(group);
    await flush();

    first.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    expect(first.root.getExposes().open.get()).toBe(false);
    await advance(1);
    expect(first.root.getExposes().open.get()).toBe(true);

    first.trigger.dispatchEvent(new Event('pointerleave'));
    await advance(99);
    expect(first.root.getExposes().open.get()).toBe(true);
    await advance(1);
    expect(first.root.getExposes().open.get()).toBe(false);
    expect(first.content.getExposes().open.get()).toBe(false);
    expect(first.content.hasAttribute('data-open')).toBe(false);
    expect(first.content.getExposes().transitionState.get()).toBe('leaving');
    for (const token of ['animate-out', 'fade-out-0', 'zoom-out-95']) {
      expect(styleContains(first.content, token), token).toBe(true);
    }

    second.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(second.root.getExposes().open.get()).toBe(true);
    expect(first.root.getExposes().open.get()).toBe(false);
    expect(second.content.getExposes().open.get()).toBe(true);
    expect(second.content.hasAttribute('data-open')).toBe(true);
    expect(second.content.getExposes().transitionState.get()).toBe('entering');
    for (const token of ['animate-in', 'fade-in-0', 'zoom-in-95', 'slide-in-from-bottom-2']) {
      expect(styleContains(second.content, token), token).toBe(true);
    }

    second.trigger.dispatchEvent(new Event('pointerleave'));
    await advance(100);
    expect(second.root.getExposes().open.get()).toBe(false);
    await advance(300);

    first.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(699);
    expect(first.root.getExposes().open.get()).toBe(false);
    first.root.remove();
    await flush();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('publishes describedBy only while same-domain Content exists and keeps Content supplementary', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = new TooltipRootElement();
    const trigger = new TooltipTriggerElement();
    setElementProps(root, { openDelay: 0, closeDelay: 0 } as any);
    root.append(trigger);
    document.body.append(root);
    await flush();

    trigger.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    await advance(0);
    expect(trigger.hasAttribute('aria-describedby')).toBe(false);

    const content = new TooltipContentElement();
    content.append(document.createTextNode('Supplementary description'));
    root.append(content);
    await advance(0);
    expect(trigger.getAttribute('aria-describedby')).toBe(content.id);
    expect(root.contains(content)).toBe(false);
    expect(document.body.contains(content)).toBe(true);
    expect(content.getAttribute('role')).toBe('tooltip');
    expect(content.hasAttribute('tabindex')).toBe(false);
    expect(content.querySelector('a,button,input,select,textarea,[tabindex]')).toBeNull();

    content.remove();
    await advance(0);
    expect(trigger.hasAttribute('aria-describedby')).toBe(false);
  });
});
