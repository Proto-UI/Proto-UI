import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  tooltipContent,
  tooltipGroup,
  tooltipRoot,
  tooltipTrigger,
  type TooltipGroupProps,
  type TooltipRootProps,
} from '../src/tooltip';

const TooltipGroupElement = AdaptToWebComponent(tooltipGroup);
const TooltipRootElement = AdaptToWebComponent(tooltipRoot);
const TooltipTriggerElement = AdaptToWebComponent(tooltipTrigger);
const TooltipContentElement = AdaptToWebComponent(tooltipContent);

type OpenChangeRequest = { open: boolean; reason: string | null };

async function flushViewReconciliation(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flushViewReconciliation();
}

async function completeTransition(content: InstanceType<typeof TooltipContentElement>) {
  const state = content.getExposes().transitionState.get();
  if (state === 'entering') await advance(300);
  else if (state === 'leaving') await advance(200);
  await flushViewReconciliation();
}

function createTooltip(props: Partial<TooltipRootProps> = {}) {
  const root = new TooltipRootElement();
  const trigger = new TooltipTriggerElement();
  const content = new TooltipContentElement();
  setElementProps(root, props);
  root.append(trigger, content);
  document.body.appendChild(root);
  return { root, trigger, content };
}

function appendTooltip(parent: HTMLElement, props: Partial<TooltipRootProps> = {}) {
  const root = new TooltipRootElement();
  const trigger = new TooltipTriggerElement();
  const content = new TooltipContentElement();
  setElementProps(root, props);
  root.append(trigger, content);
  parent.appendChild(root);
  return { root, trigger, content };
}

function collectRequests(root: InstanceType<typeof TooltipRootElement>): OpenChangeRequest[] {
  const requests: OpenChangeRequest[] = [];
  root.addEventListener('openChange', (event) => {
    requests.push((event as CustomEvent<OpenChangeRequest>).detail);
  });
  return requests;
}

afterEach(async () => {
  document.body.replaceChildren();
  await flushViewReconciliation();
  vi.useRealTimers();
});

describe('prototypes/base: tooltip', () => {
  it('delays pointer opening, reverses pending intent, and delays closing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = createTooltip({ openDelay: 100, closeDelay: 50 });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(99);
    expect(root.getExposes().open.get()).toBe(false);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(1);
    expect(root.getExposes().open.get()).toBe(false);

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(100);
    expect(root.getExposes().open.get()).toBe(true);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(49);
    expect(root.getExposes().open.get()).toBe(true);
    await advance(1);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('opens immediately from focus and keeps hoverable content open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({ openDelay: 500, closeDelay: 80 });
    await flushViewReconciliation();

    trigger.focus();
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);
    trigger.blur();
    content.dispatchEvent(new Event('pointerenter'));
    await advance(100);
    expect(root.getExposes().open.get()).toBe(true);
    content.dispatchEvent(new Event('pointerleave'));
    await advance(80);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('preserves controlled ownership and routes Escape as a close request', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({ open: false, openDelay: 0, closeDelay: 0 });
    const requests = collectRequests(root);
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(requests.at(-1)).toMatchObject({ open: true, reason: 'trigger.pointerenter' });

    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    await completeTransition(content);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await advance(0);

    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(requests.at(-1)).toMatchObject({ open: false, reason: 'escape' });

    // A repeated Escape while controlled owner still rejects keeps the overlay open.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().open.get()).toBe(true);
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(requests.filter((r) => r.reason === 'escape')).toHaveLength(2);
  });

  it('stays closed on controlled Escape when the owner synchronously accepts open: false', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, content } = createTooltip({ open: true, openDelay: 0, closeDelay: 0 });
    const requests: OpenChangeRequest[] = [];
    root.addEventListener('openChange', (event) => {
      const detail = (event as CustomEvent<OpenChangeRequest>).detail;
      requests.push(detail);
      if (!detail.open) {
        setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });
      }
    });
    await flushViewReconciliation();
    await completeTransition(content);
    expect(root.getExposes().open.get()).toBe(true);
    expect(content.getExposes().isPresent.get()).toBe(true);
    expect(content.getExposes().transitionState.get()).toBe('entered');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await advance(0);

    expect(requests).toEqual([expect.objectContaining({ open: false, reason: 'escape' })]);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().open.get()).toBe(false);
    expect(content.getExposes().transitionState.get()).toBe('leaving');

    await completeTransition(content);
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getExposes().isPresent.get()).toBe(false);
  });

  it('settles an initially open content closed when closed before first mount and re-enters on reopen', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = new TooltipRootElement();
    const trigger = new TooltipTriggerElement();
    const content = new TooltipContentElement();
    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    setElementProps(content, { appear: false, enterDuration: 40, leaveDuration: 40 });
    const events: string[] = [];
    for (const name of ['beforeEnter', 'afterEnter', 'beforeLeave', 'afterLeave']) {
      content.addEventListener(name, () => events.push(name));
    }
    root.append(trigger, content);
    document.body.appendChild(root);
    setElementProps(root, { open: false, openDelay: 0, closeDelay: 0 });

    await advance(1000);
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getExposes().isPresent.get()).toBe(false);

    events.length = 0;
    setElementProps(root, { open: true, openDelay: 0, closeDelay: 0 });
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(events).toEqual(['beforeEnter']);
    await advance(40);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(events).toEqual(['beforeEnter', 'afterEnter']);
  });

  it('projects data-transition-state values across entering, entered, leaving, and closed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { trigger, content } = createTooltip({ openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(content.getExposes().transitionState.get()).toBe('closed');

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('entering');
    expect(content.getAttribute('data-transition-state')).toBe('entering');

    await advance(300);
    expect(content.getExposes().transitionState.get()).toBe('entered');
    expect(content.getAttribute('data-transition-state')).toBe('entered');

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(content.getExposes().transitionState.get()).toBe('leaving');
    expect(content.getAttribute('data-transition-state')).toBe('leaving');

    await advance(200);
    expect(content.getExposes().transitionState.get()).toBe('closed');
    expect(content.getAttribute('data-transition-state')).toBe('closed');
  });

  it('retires hover on trigger replacement and starts a fresh delay for the new owner', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = createTooltip({ openDelay: 20, closeDelay: 10 });
    await flushViewReconciliation();
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(20);
    expect(root.getExposes().open.get()).toBe(true);

    const replacement = new TooltipTriggerElement();
    trigger.replaceWith(replacement);
    await flushViewReconciliation();
    await advance(10);
    expect(root.getExposes().open.get()).toBe(false);
    expect(replacement.getExposes().hovered.get()).toBe(false);

    replacement.dispatchEvent(new Event('pointerenter'));
    await advance(19);
    expect(root.getExposes().open.get()).toBe(false);
    await advance(1);
    expect(root.getExposes().open.get()).toBe(true);
    setElementProps(replacement, { disabled: true });
    await flushViewReconciliation();
    await advance(10);
    expect(replacement.getExposes().hovered.get()).toBe(false);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('releases content hover when a keyed content replacement appears', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = new TooltipRootElement();
    const trigger = new TooltipTriggerElement();
    const outgoing = new TooltipContentElement();
    setElementProps(root, { defaultOpen: true, openDelay: 0, closeDelay: 0 });
    root.append(trigger, outgoing);
    document.body.appendChild(root);
    await flushViewReconciliation();
    expect(root.getExposes().open.get()).toBe(true);

    outgoing.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);

    const incoming = new TooltipContentElement();
    outgoing.remove();
    root.append(incoming);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);

    expect(incoming.isConnected).toBe(true);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('syncs interactionVersion and cancels pending leave timers when Escape dismisses', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({
      open: true,
      openDelay: 0,
      closeDelay: 50,
    });
    const requests = collectRequests(root);
    await flushViewReconciliation();
    await completeTransition(content);

    // Start a pending close timer via pointerleave, then dismiss via Escape before closeDelay elapses.
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(20);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await advance(0);

    expect(root.getExposes().open.get()).toBe(true);
    expect(requests).toEqual([{ open: false, reason: 'escape' }]);

    // Advancing past the original closeDelay must not fire the stale pointerleave timer.
    await advance(50);
    expect(requests).toEqual([{ open: false, reason: 'escape' }]);

    // An unrelated prop update after controlled Escape rejection must not emit a phantom second Escape.
    setElementProps(root, { open: true, openDelay: 120, closeDelay: 50 });
    await advance(100);
    expect(requests).toEqual([{ open: false, reason: 'escape' }]);
  });

  it('projects tooltip semantics additively only while open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({ openDelay: 0, closeDelay: 0 });
    trigger.setAttribute('aria-describedby', 'host-help');
    await flushViewReconciliation();

    expect(trigger.getAttribute('aria-describedby')).toBe('host-help');
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(content.id).toMatch(/^pui-a11y-\d+$/);
    expect(content.getAttribute('role')).toBe('tooltip');
    expect(trigger.getAttribute('aria-describedby')).toBe(`host-help ${content.id}`);

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(trigger.getAttribute('aria-describedby')).toBe('host-help');
  });

  it('closes when disabled and ignores later trigger interaction', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger } = createTooltip({ defaultOpen: true, openDelay: 0, closeDelay: 0 });
    await flushViewReconciliation();
    expect(root.getExposes().open.get()).toBe(true);

    setElementProps(root, { defaultOpen: true, disabled: true, openDelay: 0, closeDelay: 0 });
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('clears content hover when disabled so re-enabling does not leave tooltip stuck open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({ openDelay: 0, closeDelay: 50 });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);

    // Move pointer from trigger onto content so contentHovered keeps the tooltip open.
    trigger.dispatchEvent(new Event('pointerleave'));
    content.dispatchEvent(new Event('pointerenter'));
    await advance(60);
    expect(root.getExposes().open.get()).toBe(true);

    // Disabling root closes the tooltip and must clear contentHovered without a pointerleave.
    setElementProps(root, { disabled: true, openDelay: 0, closeDelay: 50 });
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);

    // Re-enabling and later leaving trigger must close normally rather than staying stuck open.
    setElementProps(root, { disabled: false, openDelay: 0, closeDelay: 50 });
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(50);
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('ignores content pointerenter while disabled so re-enabling does not keep tooltip stuck open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    // Uncontrolled: disabled while leaving (content still present) must ignore content pointerenter.
    const { root, trigger, content } = createTooltip({
      defaultOpen: true,
      openDelay: 0,
      closeDelay: 50,
    });
    await flushViewReconciliation();
    await completeTransition(content);
    expect(root.getExposes().open.get()).toBe(true);

    setElementProps(root, { defaultOpen: true, disabled: true, openDelay: 0, closeDelay: 50 });
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().isPresent.get()).toBe(true);

    content.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);

    setElementProps(root, { defaultOpen: true, disabled: false, openDelay: 0, closeDelay: 50 });
    await advance(0);
    expect(root.getExposes().open.get()).toBe(false);

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(50);
    expect(root.getExposes().open.get()).toBe(false);

    // Controlled open while disabled must also ignore content pointerenter.
    const controlled = createTooltip({
      open: true,
      disabled: true,
      openDelay: 0,
      closeDelay: 0,
    });
    const requests = collectRequests(controlled.root);
    await flushViewReconciliation();
    requests.length = 0;

    controlled.content.dispatchEvent(new Event('pointerenter'));
    await advance(0);

    setElementProps(controlled.root, {
      open: true,
      disabled: false,
      openDelay: 0,
      closeDelay: 0,
    });
    await advance(0);

    controlled.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    controlled.trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(requests.at(-1)).toMatchObject({ open: false, reason: 'trigger.pointerleave' });
  });

  it('releases content hover when programmatic close detaches the retained content view', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { root, trigger, content } = createTooltip({ openDelay: 0, closeDelay: 50 });
    await flushViewReconciliation();

    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    await completeTransition(content);
    expect(root.getExposes().open.get()).toBe(true);

    content.dispatchEvent(new Event('pointerenter'));
    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(50);
    expect(root.getExposes().open.get()).toBe(true);

    // Programmatic close detaches Content's view (L1 unmount) without firing pointerleave.
    root.getExposes().close('programmatic');
    await advance(0);
    await completeTransition(content);
    await advance(50);
    expect(root.getExposes().open.get()).toBe(false);
    expect(content.getExposes().isPresent.get()).toBe(false);
    expect(content.hasAttribute('data-pui-view-detached')).toBe(true);

    // Reopening via Trigger and leaving Trigger must close normally without stale content hover.
    trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(root.getExposes().open.get()).toBe(true);

    trigger.dispatchEvent(new Event('pointerleave'));
    await advance(50);
    expect(root.getExposes().open.get()).toBe(false);
  });
});

describe('prototypes/base: tooltip group', () => {
  it('warms sibling tooltips, coordinates one active owner, then restores delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const group = new TooltipGroupElement();
    setElementProps(group, {
      openDelay: 100,
      closeDelay: 0,
      skipDelay: 50,
    } satisfies TooltipGroupProps);
    document.body.appendChild(group);
    const first = appendTooltip(group);
    const second = appendTooltip(group);
    await flushViewReconciliation();

    first.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(100);
    expect(first.root.getExposes().open.get()).toBe(true);

    second.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(second.root.getExposes().open.get()).toBe(true);
    expect(first.root.getExposes().open.get()).toBe(false);
    expect(first.content.getExposes().transitionState.get()).toBe('closed');
    expect(first.content.getExposes().isPresent.get()).toBe(false);

    second.trigger.dispatchEvent(new Event('pointerleave'));
    await advance(0);
    expect(second.root.getExposes().open.get()).toBe(false);
    expect(second.content.getExposes().transitionState.get()).toBe('leaving');
    expect(second.content.getExposes().isPresent.get()).toBe(true);
    await advance(50);

    first.trigger.dispatchEvent(new Event('pointerleave'));
    first.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(99);
    expect(first.root.getExposes().open.get()).toBe(false);
    await advance(1);
    expect(first.root.getExposes().open.get()).toBe(true);
    expect(second.content.getExposes().transitionState.get()).toBe('closed');
    expect(second.content.getExposes().isPresent.get()).toBe(false);
  });

  it('restores cold delay after the active root is removed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const group = new TooltipGroupElement();
    setElementProps(group, { openDelay: 100, closeDelay: 0, skipDelay: 50 });
    document.body.appendChild(group);
    const first = appendTooltip(group);
    const second = appendTooltip(group);
    await flushViewReconciliation();
    first.root.getExposes().openTooltip();
    await advance(0);
    expect(first.root.getExposes().open.get()).toBe(true);
    first.root.remove();
    await advance(0);
    second.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);
    expect(second.root.getExposes().open.get()).toBe(false);
    await advance(99);
    expect(second.root.getExposes().open.get()).toBe(false);
    await advance(1);
    expect(second.root.getExposes().open.get()).toBe(true);
  });

  it('requests the previous controlled owner to close without mutating it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const group = new TooltipGroupElement();
    setElementProps(group, { openDelay: 0, closeDelay: 0, skipDelay: 50 });
    document.body.appendChild(group);
    const first = appendTooltip(group, { open: true });
    const second = appendTooltip(group);
    const requests = collectRequests(first.root);
    await flushViewReconciliation();

    second.trigger.dispatchEvent(new Event('pointerenter'));
    await advance(0);

    expect(second.root.getExposes().open.get()).toBe(true);
    expect(first.root.getExposes().open.get()).toBe(true);
    expect(requests.at(-1)).toMatchObject({ open: false, reason: 'group.other-open' });
  });
});
