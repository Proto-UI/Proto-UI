import { afterEach, describe, expect, it, vi } from 'vitest';
import { styleContains } from '../../test-utils/style';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';

AdaptToWebComponent(hoverCardRoot as any);
AdaptToWebComponent(hoverCardTrigger as any);
AdaptToWebComponent(hoverCardContent as any);

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function advance(milliseconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(milliseconds);
  await flush();
}

function createInterruptCard(interrupt: 'wait' | 'immediate') {
  const root = document.createElement('shadcn-hover-card-root') as any;
  const trigger = document.createElement('shadcn-hover-card-trigger') as any;
  const content = document.createElement('shadcn-hover-card-content') as any;
  setElementProps(root, { openDelay: 0, closeDelay: 0 });
  setElementProps(content, { interrupt, enterDuration: 300, leaveDuration: 200 });
  const events: string[] = [];
  for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
    content.addEventListener(name, () => events.push(name));
  }
  root.append(trigger, content);
  document.body.appendChild(root);
  return { root, content, events };
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});

describe('prototypes/shadcn: hover-card', () => {
  it('keeps every Hover Card anatomy part as a named direct entry', () => {
    expect(hoverCardRoot.name).toBe('shadcn-hover-card-root');
    expect(hoverCardTrigger.name).toBe('shadcn-hover-card-trigger');
    expect(hoverCardContent.name).toBe('shadcn-hover-card-content');
  });

  it('matches the shadcn composition, content styling, API defaults, and transition behavior', async () => {
    vi.useFakeTimers();
    const root = document.createElement('shadcn-hover-card-root') as any;
    const trigger = document.createElement('shadcn-hover-card-trigger') as any;
    const content = document.createElement('shadcn-hover-card-content') as any;
    setElementProps(root, { openDelay: 0, closeDelay: 0 });
    setElementProps(content, { side: 'right', align: 'start', avoidCollisions: false });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    expect(styleContains(trigger, 'underline-offset-4')).toBe(true);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);

    trigger.dispatchEvent(new Event('pointerenter'));
    await vi.advanceTimersByTimeAsync(0);
    await flush();

    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(styleContains(content, 'w-64')).toBe(true);
    expect(styleContains(content, 'rounded-md')).toBe(true);
    expect(styleContains(content, 'border-border')).toBe(true);
    expect(styleContains(content, 'bg-popover')).toBe(true);
    expect(styleContains(content, 'shadow-md')).toBe(true);
    expect(styleContains(content, 'transition-none')).toBe(true);
    expect(styleContains(content, 'duration-200')).toBe(true);
    expect(styleContains(content, 'animate-in')).toBe(true);
    expect(styleContains(content, 'fade-in-0')).toBe(true);
    expect(styleContains(content, 'zoom-in-95')).toBe(true);
    expect(styleContains(content, 'slide-in-from-left-2')).toBe(true);
    expect(content.style.position).toBe('fixed');
    expect(content.dataset.side).toBe('right');
    expect(content.dataset.align).toBe('start');
    expect(content.style.left).toMatch(/px$/);
    expect(content.style.top).toMatch(/px$/);

    content.dispatchEvent(new Event('pointerenter'));
    trigger.dispatchEvent(new Event('pointerleave'));
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    content.dispatchEvent(new Event('pointerleave'));
    await vi.advanceTimersByTimeAsync(0);
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(styleContains(content, 'animate-out')).toBe(true);
    expect(styleContains(content, 'fade-out-0')).toBe(true);
    expect(styleContains(content, 'zoom-out-95')).toBe(true);
  });

  it('schedules explicit zero-duration transitions through a 0ms delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement('shadcn-hover-card-root') as any;
    const trigger = document.createElement('shadcn-hover-card-trigger') as any;
    const content = document.createElement('shadcn-hover-card-content') as any;
    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
      content.addEventListener(name, () => events.push(name));
    }
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter']);

    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual(['beforeEnter', 'afterEnter']);

    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getExposes().isPresent.get()).toBe(false);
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
      const root = document.createElement('shadcn-hover-card-root') as any;
      const trigger = document.createElement('shadcn-hover-card-trigger') as any;
      const content = document.createElement('shadcn-hover-card-content') as any;
      setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
      const events: string[] = [];
      for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave'] as const) {
        content.addEventListener(name, () => events.push(name));
      }
      root.append(trigger, content);
      document.body.appendChild(root);
      await flush();

      setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('entering');
      expect(events).toEqual(['beforeEnter']);

      await advance(0);
      expect(content.getExposes().transitionState.get()).toBe('entered');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(events).toEqual(['beforeEnter', 'afterEnter']);

      setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
      await flush();
      expect(content.getExposes().transitionState.get()).toBe('leaving');
      expect(content.getExposes().isPresent.get()).toBe(true);
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

      await advance(0);
      expect(content.getExposes().transitionState.get()).toBe('closed');
      expect(content.getExposes().isPresent.get()).toBe(false);
      expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']);
    } finally {
      media.mockRestore();
    }
  });

  it('preserves wait interruption through the shared Content setup', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content, events } = createInterruptCard('wait');
    await flush();

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(100);
    root.getExposes().close('test.close');
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(200);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(100);
    root.getExposes().openHoverCard('test.open');
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    await advance(100);
    expect(content.getExposes().transitionState.get()).toBe('entering');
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

  it('preserves immediate interruption through the shared Content setup', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content, events } = createInterruptCard('immediate');
    await flush();

    root.getExposes().openHoverCard('test.open');
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);

    await advance(100);
    root.getExposes().close('test.close');
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(events).toEqual(['beforeEnter', 'afterEnter', 'beforeLeave']);

    await advance(100);
    root.getExposes().openHoverCard('test.open');
    await flush();
    expect(content.getExposes().transitionState.get()).toBe('entering');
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
});
