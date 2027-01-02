import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { SHADCN_STYLE_TOKENS } from '../../../cli/src/generated/shadcn-style-tokens';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import { unwrapGeneratedTokenLayer } from '../../../../scripts/release/consumer-smoke-css.mjs';
import { toastRoot, toastViewport } from '../src/toast';

const Viewport = AdaptToWebComponent(toastViewport, { registerAs: 'toast-presence-viewport' });
const Root = AdaptToWebComponent(toastRoot, { registerAs: 'toast-presence-root' });
const owned: HTMLElement[] = [];
const flush = async () => {
  for (let index = 0; index < 12; index++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const stylesheet = document.createElement('style');
  // Happy DOM has no cascade layers and cannot parse unescaped literal brackets
  // inside quoted attribute values (`[data-pui-style~="data-[open]:..."]`).
  // Unwrap the single outer layer and escape literal brackets equivalently,
  // matching `scripts/release/consumer-smoke-css.mjs`, so every lowered state
  // selector (`[data-open]`, `[data-limited][data-open]`, etc.) evaluates.
  stylesheet.textContent = unwrapGeneratedTokenLayer(
    renderProtoStyleTokenCss(SHADCN_STYLE_TOKENS)
  ).replace(
    /\[data-pui-style~="((?:\\.|[^"\\])*)"\]/g,
    (_selector, value) => `[data-pui-style~="${value.replace(/\[/g, '\\[').replace(/\]/g, '\\]')}"]`
  );
  document.head.append(stylesheet);
  owned.push(stylesheet);
});

afterEach(async () => {
  for (const node of owned.splice(0).reverse()) node.remove();
  await flush();
  vi.useRealTimers();
});

describe('Shadcn Toast retained leaving presentation', () => {
  for (const controlled of [false, true]) {
    it(`${controlled ? 'controlled' : 'uncontrolled'}: leaves the open stack flow while remaining present for 500ms and can reopen`, async () => {
      const viewport = new Viewport();
      const root = new Root();
      const props = {
        duration: 0,
        leaveDuration: 500,
        ...(controlled ? { open: true } : {}),
      };
      setElementProps(root, props);
      root.textContent = 'Saved notification';
      viewport.append(root);
      document.body.append(viewport);
      owned.push(viewport);
      await flush();

      const api = root.getExposes();
      expect(api.open.get()).toBe(true);
      expect(api.transitionState.get()).toBe('entered');
      expect(getComputedStyle(root).position).toBe('absolute');
      expect(getComputedStyle(root).width).toBe('100%');
      expect(getComputedStyle(root).display).toBe('flex');
      expect(getComputedStyle(root).pointerEvents).toBe('auto');

      if (controlled) setElementProps(root, { ...props, open: false });
      else api.close();
      await flush();

      expect(api.open.get()).toBe(false);
      expect(api.stackIndex.get()).toBe(-1);
      expect(api.transitionState.get()).toBe('leaving');
      expect(api.isPresent.get()).toBe(true);
      // An outgoing view stays out of layout flow and hit testing while fading
      // out over its nonzero leave interval, never reserving the next anchor.
      expect(getComputedStyle(root).position).toBe('absolute');
      expect(getComputedStyle(root).zIndex).toBe('0');
      expect(getComputedStyle(root).pointerEvents).toBe('none');
      expect(getComputedStyle(root).width).toBe('100%');
      expect(getComputedStyle(root).display).toBe('flex');
      expect(getComputedStyle(root).opacity).toBe('0');

      await vi.advanceTimersByTimeAsync(499);
      expect(api.transitionState.get()).toBe('leaving');
      expect(api.isPresent.get()).toBe(true);
      expect(getComputedStyle(root).position).toBe('absolute');
      expect(getComputedStyle(root).zIndex).toBe('0');
      expect(getComputedStyle(root).pointerEvents).toBe('none');
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(api.transitionState.get()).toBe('closed');
      expect(api.isPresent.get()).toBe(false);
      expect(getComputedStyle(root).display).toBe('none');

      if (controlled) setElementProps(root, { ...props, open: true });
      else api.openToast();
      await flush();
      await vi.advanceTimersByTimeAsync(0);
      expect(api.open.get()).toBe(true);
      expect(api.transitionState.get()).toBe('entered');
      expect(api.stackIndex.get()).toBe(0);
      expect(getComputedStyle(root).position).toBe('absolute');
      expect(getComputedStyle(root).width).toBe('100%');
      expect(getComputedStyle(root).display).toBe('flex');
      expect(getComputedStyle(root).pointerEvents).toBe('auto');
    });
  }

  it('T-TOAST-STACK-0001-CASE-HOVER-STABILITY: switches viewport pointer-events only while expanded with open toasts and clears hover when stack empties', async () => {
    const viewport = new Viewport();
    const first = new Root();
    const second = new Root();
    setElementProps(viewport, { position: 'bottom-right', duration: 0 });
    setElementProps(first, { defaultOpen: false, duration: 0 });
    setElementProps(second, { defaultOpen: false, duration: 0 });
    first.textContent = 'First toast';
    second.textContent = 'Second toast';
    viewport.append(first, second);
    document.body.append(viewport);
    owned.push(viewport);
    await flush();

    const vp = viewport.getExposes();
    expect(vp.hasOpen.get()).toBe(false);
    expect(vp.expanded.get()).toBe(false);
    expect(getComputedStyle(viewport).pointerEvents).toBe('none');

    // Empty viewport must not enter hovered/expanded state on stray pointerenter.
    viewport.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(false);
    expect(getComputedStyle(viewport).pointerEvents).toBe('none');

    // Open two toasts: collapsed viewport stays click-through while cards receive hits.
    first.getExposes().openToast();
    second.getExposes().openToast();
    await flush();
    expect(vp.hasOpen.get()).toBe(true);
    expect(vp.expanded.get()).toBe(false);
    expect(getComputedStyle(viewport).pointerEvents).toBe('none');
    expect(getComputedStyle(second).pointerEvents).toBe('auto');

    // Hovering expands the stack and activates viewport pointer-events so inter-card gaps stay hovered.
    viewport.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    await flush();
    expect(vp.expanded.get()).toBe(true);
    expect(vp.paused.get()).toBe(true);
    expect(getComputedStyle(viewport).pointerEvents).toBe('auto');

    // Closing all toasts while hovered resets hover, expanded, and pointer-events-none.
    first.getExposes().close('programmatic');
    second.getExposes().close('programmatic');
    await flush();
    expect(vp.hasOpen.get()).toBe(false);
    expect(vp.expanded.get()).toBe(false);
    expect(vp.paused.get()).toBe(false);
    expect(getComputedStyle(viewport).pointerEvents).toBe('none');
  });

  it('re-renders the status SVG icon when type changes and uses text-current for richColors contrast', async () => {
    const viewport = new Viewport();
    const root = new Root();
    setElementProps(root, { type: 'loading', duration: 0 });
    root.textContent = 'Uploading...';
    viewport.append(root);
    document.body.append(viewport);
    owned.push(viewport);
    await flush();

    // Initial loading spinner icon
    expect(root.querySelector('svg path')?.getAttribute('d')).toBe('M21 12a9 9 0 1 1-6.219-8.56');

    // Update type: loading -> success
    setElementProps(root, { type: 'success', duration: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect(
      Array.from(root.querySelectorAll('svg path')).map((path) => path.getAttribute('d'))
    ).toEqual(['m9 12 2 2 4-4']);

    // Update type: success -> default removes icon
    setElementProps(root, { type: 'default', duration: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect(root.querySelector('svg')).toBeNull();

    // Error with richColors=false uses text-destructive; richColors=true switches to text-current
    setElementProps(root, { type: 'error', richColors: false, duration: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    const plainWrapper = root.querySelector('svg')?.parentElement;
    expect(plainWrapper?.getAttribute('data-pui-style')).toContain('text-destructive');
    expect(plainWrapper?.getAttribute('data-pui-style')).not.toContain('text-current');

    setElementProps(root, { type: 'error', richColors: true, duration: 0 });
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    const richWrapper = root.querySelector('svg')?.parentElement;
    expect(richWrapper?.getAttribute('data-pui-style')).toContain('text-current');
    expect(richWrapper?.getAttribute('data-pui-style')).not.toContain('text-destructive');
  });

  it('withdraws the old anchor when an open stack moves between all six placements', async () => {
    const viewport = new Viewport();
    const root = new Root();
    setElementProps(root, { defaultOpen: true, duration: 0 });
    viewport.append(root);
    document.body.append(viewport);
    owned.push(viewport);
    const anchors = ['top-6', 'bottom-6', 'left-6', 'right-6', 'left-1/2', '-translate-x-1/2'];
    const placements = [
      ['top-left', ['top-6', 'left-6']],
      ['top-center', ['top-6', 'left-1/2', '-translate-x-1/2']],
      ['top-right', ['top-6', 'right-6']],
      ['bottom-left', ['bottom-6', 'left-6']],
      ['bottom-center', ['bottom-6', 'left-1/2', '-translate-x-1/2']],
      ['bottom-right', ['bottom-6', 'right-6']],
    ] as const;
    for (const [position, expected] of placements) {
      setElementProps(viewport, { position, duration: 0 });
      await flush();
      const applied = new Set((viewport.getAttribute('data-pui-style') ?? '').split(/\s+/));
      expect(anchors.filter((token) => applied.has(token)).sort()).toEqual([...expected].sort());
      expect(root.getExposes().open.get()).toBe(true);
    }
  });

  it('uses unified transform-based stacking, soft-fade overflow, and live swipe rules across collapsed and expanded states', async () => {
    const viewport = new Viewport();
    setElementProps(viewport, { position: 'bottom-right', visibleToasts: 3, duration: 0 });
    const roots = Array.from({ length: 4 }, (_, index) => {
      const root = new Root();
      setElementProps(root, { defaultOpen: true, duration: 0 });
      root.textContent = `Toast ${index + 1}`;
      viewport.append(root);
      return root;
    });
    document.body.append(viewport);
    owned.push(viewport);
    await flush();

    const styleTokens = (el: HTMLElement) =>
      (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);
    const front = roots[3]!;
    const second = roots[2]!;
    const overflow = roots[0]!;

    expect(front.getExposes().stackIndex.get()).toBe(0);
    expect(second.getExposes().stackIndex.get()).toBe(1);
    expect(overflow.getExposes().limited.get()).toBe(true);

    // Bottom placement anchors at bottom-0 with origin-top so behind cards peel cleanly.
    expect(styleTokens(front)).toEqual(
      expect.arrayContaining([
        'absolute',
        'bottom-0',
        'origin-top',
        'translate-y-0',
        'scale-[1]',
        'transition-[transform,opacity,height,visibility]',
        'translate-x-[calc(var(--pui-swipe-offset)*1px)]',
      ])
    );
    expect(styleTokens(second)).toEqual(
      expect.arrayContaining([
        'translate-y-[calc(var(--pui-stack-index)*-14px)]',
        'scale-[calc(1_-_var(--pui-stack-index)*0.05)]',
        'opacity-[calc(1_-_var(--pui-stack-index)*0.08)]',
      ])
    );
    // Overflow stays in DOM with soft-fade + invisible (excluded from Tab order & paint).
    // 0.4 adds the applicable tokens to this instance rather than publishing 0.3 selectors.
    // Check both sides of the state change so an unconditional hiding rule cannot pass.
    for (const token of ['opacity-0', 'invisible', 'pointer-events-none']) {
      expect(styleTokens(overflow)).toContain(token);
      expect(styleTokens(front)).not.toContain(token);
    }
    expect(getComputedStyle(overflow).opacity).toBe('0');
    expect(getComputedStyle(overflow).visibility).toBe('hidden');
    expect(getComputedStyle(overflow).pointerEvents).toBe('none');
    expect(styleTokens(overflow)).not.toContain('hidden');
    expect(overflow.getAttribute('aria-hidden')).toBe('true');

    // Programmatic expand shifts behind cards to cumulative --pui-stack-offset and full scale.
    viewport.getExposes().setExpanded(true);
    await flush();
    expect(viewport.getExposes().expanded.get()).toBe(true);
    expect(styleTokens(second)).toEqual(
      expect.arrayContaining(['translate-y-[calc(var(--pui-stack-offset)*-1px)]', 'scale-[1]'])
    );

    // Switching to top placement mirrors anchor to top-0 origin-bottom.
    setElementProps(viewport, { position: 'top-right', visibleToasts: 3, duration: 0 });
    await flush();
    expect(styleTokens(front)).toEqual(expect.arrayContaining(['top-0', 'origin-bottom']));
    expect(styleTokens(second)).toContain('translate-y-[calc(var(--pui-stack-offset)*1px)]');
  });
});
