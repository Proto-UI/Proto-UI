import { afterEach, describe, expect, it, vi } from 'vitest';
import { styleContains } from '../../test-utils/style';
import { afterTwoHostFrames } from '../../test-utils/host-rendering';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';
import { HOVER_CARD_FAMILY } from '../src/hover-card/shared';

AdaptToWebComponent(hoverCardRoot as any);
AdaptToWebComponent(hoverCardTrigger as any);
AdaptToWebComponent(hoverCardContent as any);

async function flushViewReconciliation(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flushViewReconciliation();
}

async function completeTransition(element: any): Promise<void> {
  const exposes = element.getExposes();
  const state = exposes.transitionState.get();
  if (state === 'entering') await advance(300);
  else if (state === 'leaving') await advance(200);
  await flushViewReconciliation();
  if (exposes.transitionState.get() === 'closed') {
    await afterTwoHostFrames();
    await flushViewReconciliation();
  }
}

function createHoverCard(props: Record<string, unknown> = {}) {
  const root = document.createElement('base-hover-card-root') as any;
  const trigger = document.createElement('base-hover-card-trigger') as any;
  const content = document.createElement('base-hover-card-content') as any;
  setElementProps(root, props);
  root.append(trigger, content);
  document.body.appendChild(root);
  return { root, trigger, content };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flushViewReconciliation();
  vi.useRealTimers();
});

describe('prototypes/base: hover-card', () => {
  it('declares the canonical Hover Card anatomy cardinalities', () => {
    expect(HOVER_CARD_FAMILY.decl.roles.root.cardinality).toEqual({ min: 1, max: 1 });
    expect(HOVER_CARD_FAMILY.decl.roles.trigger.cardinality).toEqual({ min: 0, max: 1 });
    expect(HOVER_CARD_FAMILY.decl.roles.content.cardinality).toEqual({ min: 0, max: 1 });
  });

  it('honors open/close delays and keeps the hover bridge open through Transition presence', async () => {
    // T-BASE-HOVER-CARD-0001-CASE-DELAYS
    // T-BASE-HOVER-CARD-CONTENT-0001-CASE-PRESENCE
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createHoverCard({ openDelay: 100, closeDelay: 200 });
    const requests: any[] = [];
    root.addEventListener('openChange', (event: Event) => {
      requests.push((event as CustomEvent).detail);
    });
    await flushViewReconciliation();

    expect(root.getExposes().open.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(99);
    expect(root.getExposes().open.get()).toBe(false);

    await advance(1);
    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(requests).toEqual([
      expect.objectContaining({ open: true, reason: 'trigger.pointerenter' }),
    ]);
    await completeTransition(content);

    content.dispatchEvent(new Event('pointerenter'));
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(250);
    expect(root.getExposes().open.get()).toBe(true);

    content.dispatchEvent(new Event('pointerleave'));
    await advance(199);
    expect(root.getExposes().open.get()).toBe(true);
    await advance(1);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);

    await completeTransition(content);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
  });

  it('cancels pending interaction intent when pointer returns before a delay completes', async () => {
    // T-BASE-HOVER-CARD-0001-CASE-DELAY-CANCELLATION
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = createHoverCard({ openDelay: 100, closeDelay: 100 });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(50);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(100);
    expect(root.getExposes().open.get()).toBe(false);

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(100);
    expect(root.getExposes().open.get()).toBe(true);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(50);
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(100);
    expect(root.getExposes().open.get()).toBe(true);
  });

  it('keeps scroll-like pointer boundary churn from materializing Content', async () => {
    // Performance invariant: passing several Hover Card triggers while scrolling
    // may produce short enter/leave pairs, but must not cross the delayed-open
    // boundary or attach an Overlay view.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createHoverCard({ openDelay: 150, closeDelay: 300 });
    const requests: unknown[] = [];
    root.addEventListener('openChange', (event: Event) => {
      requests.push((event as CustomEvent).detail);
    });
    await flushViewReconciliation();

    for (let index = 0; index < 100; index += 1) {
      trigger.dispatchEvent(new Event('pointerenter'));
      trigger.dispatchEvent(new Event('pointerleave'));
    }

    await advance(150);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(requests).toEqual([]);
  });

  it('controlled interactions and methods emit requests without replacing owner open', async () => {
    // T-BASE-HOVER-CARD-0001-CASE-CONTROLLED
    // T-BASE-HOVER-CARD-0001-CASE-METHODS
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createHoverCard({
      open: false,
      openDelay: 0,
      closeDelay: 0,
    });
    const requests: any[] = [];
    root.addEventListener('openChange', (event: Event) => {
      requests.push((event as CustomEvent).detail);
    });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(requests.at(-1)).toEqual(
      expect.objectContaining({ open: true, reason: 'trigger.pointerenter' })
    );

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');

    root.getExposes().close('root.method.close');
    expect(root.getExposes().open.get()).toBe(true);
    expect(requests.at(-1)).toEqual(
      expect.objectContaining({ open: false, reason: 'root.method.close' })
    );
  });

  it('opens from trigger focus, suppresses disabled interaction, and owns no button activation', async () => {
    // T-BASE-HOVER-CARD-TRIGGER-0001-CASE-INTERACTION
    // T-BASE-HOVER-CARD-TRIGGER-0001-CASE-INDEPENDENCE
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    const requests: Array<{ open: boolean; reason: string | null }> = [];
    root.addEventListener('openChange', (event: Event) => {
      requests.push((event as CustomEvent).detail);
    });
    await flushViewReconciliation();

    expect(trigger.getAttribute('role')).not.toBe('button');
    expect(trigger.getExposes()).not.toHaveProperty('pressed');
    expect(trigger.getExposes()).not.toHaveProperty('click');

    trigger.focus();
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);
    expect(requests.at(-1)).toEqual({ open: true, reason: 'trigger.focus' });

    trigger.blur();
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(requests.at(-1)).toEqual({ open: false, reason: 'trigger.blur' });

    setElementProps(trigger, { disabled: true });
    await flushViewReconciliation();
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(trigger.getExposes().disabled.get()).toBe(true);
  });

  it('queues wait targets in both directions until the active transition finishes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    setElementProps(content, { interrupt: 'wait', enterDuration: 300, leaveDuration: 200 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    await flushViewReconciliation();

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(100);
    root.getExposes().close('test.close');
    await flushViewReconciliation();
    expect(content.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(199);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);
    await advance(1);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(100);
    root.getExposes().openHoverCard('test.open');
    await flushViewReconciliation();
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(99);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    await advance(1);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'afterLeave',
      'beforeEnter',
    ]);

    await advance(300);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'afterLeave',
      'beforeEnter',
      'afterEnter',
    ]);
  });

  it('keeps only the latest pending wait direction', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    setElementProps(content, { interrupt: 'wait', enterDuration: 300, leaveDuration: 200 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    await flushViewReconciliation();

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    await advance(100);
    root.getExposes().close('test.close');
    await flushViewReconciliation();
    await advance(50);
    root.getExposes().openHoverCard('test.open');
    await flushViewReconciliation();
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(149);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    await advance(1);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter', 'afterEnter']);
    await advance(200);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual(['beforeEnter', 'afterEnter']);
  });

  it('completes an active transition phase before switching with interrupt="immediate"', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    setElementProps(content, { interrupt: 'immediate', enterDuration: 300, leaveDuration: 200 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    await flushViewReconciliation();

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(100);
    root.getExposes().close('test.close');
    await flushViewReconciliation();
    expect(content.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(100);
    root.getExposes().openHoverCard('test.open');
    await flushViewReconciliation();
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'afterLeave',
      'beforeEnter',
    ]);

    await advance(299);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    await advance(1);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'afterLeave',
      'beforeEnter',
      'afterEnter',
    ]);
  });

  it('schedules explicit zero-duration transitions through a 0ms delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({
      open: false,
      openDelay: 0,
      closeDelay: 0,
    });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    await flushViewReconciliation();

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter']);

    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual(['beforeEnter', 'afterEnter']);

    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(0);
    await afterTwoHostFrames();
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']);
  });

  it('completes transitions through a 0ms delay under reduced motion', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion: reduce'),
          media: query,
          onchange: null,
          addListener() {},
          removeListener() {},
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent: () => false,
        }) as MediaQueryList
    );
    try {
      const { root, content } = createHoverCard({
        open: false,
        openDelay: 0,
        closeDelay: 0,
      });
      setElementProps(content, { enterDuration: 750, leaveDuration: 1250 });
      const events: string[] = [];
      for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
        content.addEventListener(name, () => events.push(name));
      }
      await flushViewReconciliation();

      setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      expect(events).toEqual(['beforeEnter']);

      await advance(0);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(events).toEqual(['beforeEnter', 'afterEnter']);

      setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

      await advance(0);
      await afterTwoHostFrames();
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('closed');
      expect(content.getExposes().isPresent.get()).toBe(false);
      expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']);
    } finally {
      media.mockRestore();
    }
  });

  it('closes an initially open Content closed before mount and enters again after reopen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ open: true, openDelay: 0, closeDelay: 0 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    await advance(400);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);
    expect(events).toEqual([]);

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await advance(0);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter']);

    await advance(299);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    await advance(1);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter', 'afterEnter']);
  });

  it('projects transitionState phase values onto data-transition-state across the Web Component lifecycle', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('closed');

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getAttribute('data-transition-state')).toBe('entering');

    await advance(300);
    expect(content.getAttribute('data-transition-state')).toBe('entered');

    root.getExposes().close('test.close');
    await flushViewReconciliation();
    expect(content.getAttribute('data-transition-state')).toBe('leaving');

    await advance(200);
    await flushViewReconciliation();
    expect(content.getAttribute('data-transition-state')).toBe('closed');
  });

  it('cancels Content entry on unmount without completion and starts entry again on remount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
    setElementProps(content, { appear: true });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    await flushViewReconciliation();
    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(100);
    content.remove();
    await flushViewReconciliation();
    expect(events).toEqual(['beforeEnter']);

    root.append(content);
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter', 'beforeEnter']);

    await advance(300);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual(['beforeEnter', 'beforeEnter', 'afterEnter']);
  });

  it('discards a wait-queued reopen on unmount without completion and enters again on remount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const problem = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener('unhandledrejection', problem);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { root, content } = createHoverCard({ openDelay: 0, closeDelay: 0 });
      setElementProps(content, {
        appear: true,
        interrupt: 'wait',
        enterDuration: 300,
        leaveDuration: 200,
      });
      const events: string[] = [];
      for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
        content.addEventListener(name, () => events.push(name));
      }
      await flushViewReconciliation();
      root.getExposes().openHoverCard('test.open');
      await advance(0);
      await advance(300);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(events).toEqual(['beforeEnter', 'afterEnter']);

      root.getExposes().close('test.close');
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      root.getExposes().openHoverCard('test.open');
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('leaving');

      content.remove();
      await flushViewReconciliation();
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);
      expect([problem.mock.calls, errors.mock.calls]).toEqual([[], []]);

      root.append(content);
      await flushViewReconciliation();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave', 'beforeEnter']);
      await advance(300);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(events).toEqual([
        'beforeEnter',
        'afterEnter',
        'beforeLeave',
        'beforeEnter',
        'afterEnter',
      ]);
    } finally {
      window.removeEventListener('unhandledrejection', problem);
      errors.mockRestore();
    }
  });

  it('positions from side and alignment props through the anchored host while exposing Transition controls', async () => {
    // T-BASE-HOVER-CARD-CONTENT-0001-CASE-POSITION
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { trigger, content } = createHoverCard({ openDelay: 0 });
    setElementProps(content, { side: 'top', align: 'start', avoidCollisions: false });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    await flushViewReconciliation();
    expect(content.style.position).toBe('fixed');
    expect(content.dataset.side).toBe('top');
    expect(content.dataset.align).toBe('start');
    expect(content.style.left).toMatch(/px$/);
    expect(content.style.top).toMatch(/px$/);
    expect(styleContains(content, 'absolute')).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');
  });
});
