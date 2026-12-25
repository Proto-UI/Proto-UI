import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import { dialogContent, dialogMask, dialogRoot, dialogTrigger } from '../src/dialog';
import { DIALOG_CONTEXT } from '../src/dialog/shared';
import { hoverCardContent, hoverCardRoot, hoverCardTrigger } from '../src/hover-card';

for (const proto of [
  dialogRoot,
  dialogTrigger,
  dialogMask,
  dialogContent,
  hoverCardRoot,
  hoverCardTrigger,
  hoverCardContent,
]) {
  AdaptToWebComponent(proto as any);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

afterEach(async () => {
  document.body.replaceChildren();
  await flush();
  vi.useRealTimers();
});

describe('Dialog and HoverCard reentrant open state', () => {
  it('dialogRoot does not resurrect open or duplicate openChange on reentrant close + prop update', async () => {
    const root = document.createElement('base-dialog-root') as any;
    const content = document.createElement('base-dialog-content') as any;
    root.append(content);
    document.body.appendChild(root);
    await flush();

    const events: Array<{ open: boolean; reason: string | null }> = [];
    root.addEventListener('openChange', (e: CustomEvent) => {
      events.push({ open: e.detail.open, reason: e.detail.reason });
      if (e.detail.open && events.length === 1) {
        root.getExposes().close('reentrant.close');
        setElementProps(root, { alert: true });
      }
    });

    root.getExposes().openDialog('test.open');
    await flush();

    expect(root.getExposes().open.get()).toBe(false);
    expect(events).toEqual([
      { open: true, reason: 'test.open' },
      { open: false, reason: 'reentrant.close' },
    ]);
  });

  it('dialogRoot clears stale openFocusReason/returnFocusReason on programmatic controlled prop changes', async () => {
    const root = document.createElement('base-dialog-root') as any;
    const trigger = document.createElement('base-dialog-trigger') as any;
    const content = document.createElement('base-dialog-content') as any;
    setElementProps(root, { open: false });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    // Open via keyboard trigger request, then apply controlled open: true.
    root.addEventListener('openChange', (e: CustomEvent) => {
      setElementProps(root, { open: e.detail.open });
    });
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    trigger.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    // Close via Escape keyboard dismissal.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(false);

    // Inspect DIALOG_CONTEXT via a lightweight subscriber probe on programmatic open/close.
    const seenReasons: Array<{ open: boolean; openFocus: unknown; returnFocus: unknown }> = [];
    const probeProto = {
      name: 'wave5-dialog-context-probe',
      setup(def: any) {
        def.context.subscribe(DIALOG_CONTEXT, (_run: any, next: any) => {
          seenReasons.push({
            open: next.open,
            openFocus: next.openFocusReason,
            returnFocus: next.returnFocusReason,
          });
        });
      },
    };
    AdaptToWebComponent(probeProto as any);
    const probe = document.createElement('wave5-dialog-context-probe');
    root.append(probe);
    await flush();

    // Programmatic controlled open & close without requestDialogOpen.
    setElementProps(root, { open: true });
    await flush();
    setElementProps(root, { open: false });
    await flush();

    const openStep = seenReasons.find((s) => s.open === true);
    const closeStep = [...seenReasons].reverse().find((s) => s.open === false);
    expect(openStep).toEqual({ open: true, openFocus: null, returnFocus: null });
    expect(closeStep).toEqual({ open: false, openFocus: null, returnFocus: null });
  });

  it('dialogMask does not preventDefault pointerdown while closed and syncs live DIALOG_CONTEXT.open on mount', async () => {
    const root = document.createElement('base-dialog-root') as any;
    const mask = document.createElement('base-dialog-mask') as any;
    root.append(mask);
    document.body.append(root);
    await flush();

    const closedDown = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    mask.dispatchEvent(closedDown);
    expect(closedDown.defaultPrevented).toBe(false);

    root.getExposes().openDialog('test.open');
    await flush();
    const openDown = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    mask.dispatchEvent(openDown);
    expect(openDown.defaultPrevented).toBe(true);

    // Verify onMounted reads live DIALOG_CONTEXT.open (not stale local open.get()) when mounted under an open root.
    const rootA = new EventTarget();
    const rootB = new EventTarget();
    const maskToken = new EventTarget();
    const protos = new Map<object, any>([
      [rootA, dialogRoot],
      [rootB, dialogRoot],
      [maskToken, dialogMask],
    ]);
    let parentToken: object = rootA;
    let maskExposes: any = {};
    const makeHost = (token: EventTarget, rawProps: Record<string, unknown>) => ({
      prototypeName: protos.get(token).name,
      getRawProps: () => rawProps,
      commit(_children: unknown, signal?: { done(): void }) {
        signal?.done();
      },
      schedule: (task: () => void) => task(),
      scheduleDelay(ms: number, task: () => void) {
        const id = setTimeout(task, ms);
        return { cancel: () => clearTimeout(id) };
      },
      onRuntimeReady(wiring: any) {
        const getParent = (inst: object) => (inst === maskToken ? parentToken : null);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => token],
          [EVENT_GLOBAL_TARGET_CAP, () => rootA],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, token],
          [CONTEXT_PARENT_CAP, getParent],
        ]);
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, token],
          [ANATOMY_PARENT_CAP, getParent],
          [ANATOMY_GET_PROTO_CAP, (inst: object) => protos.get(inst) ?? null],
        ]);
        if (token === maskToken) {
          wiring.attach('expose-state', [
            [EXPOSES_RECORD_SINK_CAP, (next: any) => (maskExposes = next)],
          ]);
        }
      },
    });
    const sessionA = createRuntimeSession(
      dialogRoot as any,
      makeHost(rootA, { defaultOpen: false })
    );
    const sessionB = createRuntimeSession(
      dialogRoot as any,
      makeHost(rootB, { defaultOpen: true })
    );
    const maskSession = createRuntimeSession(dialogMask as any, makeHost(maskToken, {}));
    try {
      // Mask created while parent is closed rootA (open === false), then mounted after reparenting to open rootB.
      parentToken = rootB;
      maskSession.mount();
      expect(maskExposes.isPresent.get()).toBe(true);
    } finally {
      await maskSession.dispose();
      await sessionB.dispose();
      await sessionA.dispose();
    }
  });

  it('hoverCardRoot does not resurrect open or duplicate openChange on reentrant close + prop update', async () => {
    const root = document.createElement('base-hover-card-root') as any;
    const trigger = document.createElement('base-hover-card-trigger') as any;
    const content = document.createElement('base-hover-card-content') as any;
    setElementProps(root, { openDelay: 0, closeDelay: 0 });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    const events: Array<{ open: boolean; reason: string | null }> = [];
    root.addEventListener('openChange', (e: CustomEvent) => {
      events.push({ open: e.detail.open, reason: e.detail.reason });
      if (e.detail.open && events.length === 1) {
        root.getExposes().close('reentrant.abort');
        setElementProps(root, { closeDelay: 500 });
      }
    });

    root.getExposes().openHoverCard('test.open');
    await flush();

    expect(root.getExposes().open.get()).toBe(false);
    expect(events).toEqual([
      { open: true, reason: 'test.open' },
      { open: false, reason: 'reentrant.abort' },
    ]);
  });

  it('hoverCardContent clears contentHovered on root disable and ignores pointerenter while disabled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement('base-hover-card-root') as any;
    const trigger = document.createElement('base-hover-card-trigger') as any;
    const content = document.createElement('base-hover-card-content') as any;
    setElementProps(root, { openDelay: 0, closeDelay: 20 });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    // Open via trigger hover, move onto content, leave trigger.
    trigger.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    await vi.advanceTimersByTimeAsync(10);
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    content.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    trigger.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    await flush();

    // Disable root while content is hovered, also attempt pointerenter while disabled, then re-enable.
    setElementProps(root, { openDelay: 0, closeDelay: 20, disabled: true });
    await flush();
    content.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    await flush();
    setElementProps(root, { openDelay: 0, closeDelay: 20, disabled: false });
    await flush();

    // Hover trigger then leave trigger: contentHovered must not keep the card stuck open.
    trigger.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    await flush();
    trigger.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    await vi.advanceTimersByTimeAsync(40);
    await flush();

    expect(root.getExposes().open.get()).toBe(false);
  });

  it('spurious pointerleave on disabled trigger does not restart an active closeDelay timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const root = document.createElement('base-hover-card-root') as any;
    const trigger = document.createElement('base-hover-card-trigger') as any;
    const content = document.createElement('base-hover-card-content') as any;
    setElementProps(root, { openDelay: 0, closeDelay: 200 });
    root.append(trigger, content);
    document.body.appendChild(root);
    await flush();

    const closeReasons: Array<string | null> = [];
    root.addEventListener('openChange', (e: CustomEvent) => {
      if (!e.detail.open) closeReasons.push(e.detail.reason);
    });

    root.getExposes().openHoverCard('manual');
    await flush();
    setElementProps(trigger, { disabled: true });
    await flush();

    // Hover and leave content at t=0 -> schedules close for t=200.
    content.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    content.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    await flush();

    // At t=150, pass pointer over disabled trigger (pointerenter ignored, pointerleave must also be ignored).
    await vi.advanceTimersByTimeAsync(150);
    trigger.dispatchEvent(new MouseEvent('pointerenter', { bubbles: false }));
    trigger.dispatchEvent(new MouseEvent('pointerleave', { bubbles: false }));
    await flush();

    // At t=200 (50ms later), original closeDelay must complete with content.pointerleave.
    await vi.advanceTimersByTimeAsync(50);
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
    expect(closeReasons).toEqual(['content.pointerleave']);
  });
});
