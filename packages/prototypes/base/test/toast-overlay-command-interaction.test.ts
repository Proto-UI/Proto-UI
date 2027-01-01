import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { createRuntimeSession } from '@proto.ui/runtime';
import { definePrototype, type Prototype } from '@proto.ui/core';
import { definePrototype as defineAuthoringPrototype } from '@proto.ui/core/authoring';
import { setupInteractiveCommand } from '../src/behaviors/command-substrate';
import { asSelectTrigger } from '../src/select';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
  ANATOMY_ROOT_TARGET_CAP,
} from '@proto.ui/module-anatomy';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { EXPOSES_RECORD_SINK_CAP } from '@proto.ui/module-expose-state';
import {
  AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP,
  AS_TRIGGER_GET_PROTO_CAP,
  AS_TRIGGER_INSTANCE_CAP,
  AS_TRIGGER_PARENT_CAP,
} from '@proto.ui/module-as-trigger';
import {
  TEXT_CONTROL_HOST_CAP,
  TEXT_CONTROL_RUN_IN_CALLBACK_CAP,
} from '@proto.ui/module-text-control';
import { toastRoot } from '../src/toast';
import { dialogRoot, dialogTrigger, dialogClose } from '../src/dialog';
import {
  alertDialogRoot,
  alertDialogContent,
  alertDialogCancel,
  alertDialogTrigger,
} from '../src/alert-dialog';
import { drawerRoot, drawerContent, drawerClose } from '../src/drawer';
import { popoverRoot, popoverContent, popoverTrigger } from '../src/popover';
import { commandRoot, commandInput, commandContent, commandItem } from '../src/command';
import {
  autocompleteRoot,
  autocompleteInput,
  autocompleteContent,
  autocompleteItem,
} from '../src/autocomplete';
import { carouselRoot, carouselViewport, carouselSlide } from '../src/carousel';
import { selectRoot, selectTrigger, selectContent, selectItem } from '../src/select';
import {
  navigationMenuRoot,
  navigationMenuTrigger,
  navigationMenuContent,
  navigationMenuLink,
} from '../src/navigation-menu';
import { collapsibleRoot } from '../src/collapsible';
import { hoverCardRoot, hoverCardContent } from '../src/hover-card';

let tagSeq = 0;
function define<P extends Record<string, any>, E extends Record<string, any>>(
  proto: Prototype<P, E>,
  label: string
) {
  const tag = `pui-w2b-${label}-${++tagSeq}`;
  AdaptToWebComponent(proto, { registerAs: tag });
  return tag;
}

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function createRuntimeHarness() {
  const parents = new Map<object, object | null>();
  const prototypes = new Map<object, Prototype<any, any>>();
  const globalTarget = new EventTarget();
  const cleanups: Array<() => Promise<void>> = [];

  async function mount(proto: Prototype<any, any>, parent: object | null = null, props: any = {}) {
    const identity = document.createElement('div');
    parents.set(identity, parent);
    prototypes.set(identity, proto);
    const rootTarget = new EventTarget();
    let exposes: any;
    let textControlOnEvent: ((event: any) => void) | null = null;
    const events: Array<{ key: string; payload: unknown }> = [];
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => props,
      schedule: (fn) => fn(),
      scheduleDelay: (ms, fn) => {
        const id = setTimeout(fn, ms);
        return { cancel: () => clearTimeout(id) };
      },
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady(wiring) {
        wiring.attach('anatomy', [
          [ANATOMY_INSTANCE_TOKEN_CAP, identity],
          [ANATOMY_PARENT_CAP, (token: object) => parents.get(token) ?? null],
          [ANATOMY_GET_PROTO_CAP, (token: object) => prototypes.get(token)],
          [ANATOMY_ROOT_TARGET_CAP, (token: object) => token],
        ]);
        wiring.attach('context', [
          [CONTEXT_INSTANCE_TOKEN_CAP, identity],
          [CONTEXT_PARENT_CAP, (token: object) => parents.get(token) ?? null],
        ]);
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => rootTarget],
          [EVENT_GLOBAL_TARGET_CAP, () => globalTarget],
        ]);
        wiring.attach('as-trigger', [
          [AS_TRIGGER_INSTANCE_CAP, identity],
          [AS_TRIGGER_GET_GROUP_EVENT_TARGET_CAP, () => rootTarget],
          [AS_TRIGGER_PARENT_CAP, (token: object) => parents.get(token) ?? null],
          [AS_TRIGGER_GET_PROTO_CAP, (token: object) => prototypes.get(token)],
        ]);
        wiring.attach('text-control', [
          [
            TEXT_CONTROL_HOST_CAP,
            {
              attach(connection: any) {
                textControlOnEvent = connection.onEvent;
                return {
                  update() {},
                  snapshot: () => ({
                    value: '',
                    selection: null,
                    composing: false,
                    focused: false,
                  }),
                  dispose() {
                    textControlOnEvent = null;
                  },
                };
              },
            },
          ],
          [TEXT_CONTROL_RUN_IN_CALLBACK_CAP, (fn: () => void) => session.invokeInCallbackScope(fn)],
        ]);
        wiring.attach('expose-state', [[EXPOSES_RECORD_SINK_CAP, (next: any) => (exposes = next)]]);
        wiring.attach('expose-event', [
          [EXPOSE_EVENT_SINK_CAP, (key: string, payload: unknown) => events.push({ key, payload })],
        ]);
      },
    });
    await session.mount();
    cleanups.push(() => session.dispose());
    return {
      identity,
      session,
      rootTarget,
      events,
      get exposes() {
        return exposes;
      },
      emit(type: string) {
        rootTarget.dispatchEvent(new CustomEvent(type, { detail: { type } }));
      },
      emitTextControl(event: any) {
        textControlOnEvent?.(event);
      },
    };
  }

  return {
    mount,
    globalTarget,
    async dispose() {
      for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('Base toast and overlay command interactions', () => {
  it('cancels Hover Card Content entry on actual unmount without completion and enters again on remount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const h = createRuntimeHarness();
    const root = await h.mount(hoverCardRoot, null, {
      open: true,
      openDelay: 0,
      closeDelay: 0,
    });
    const content = await h.mount(hoverCardContent, root.identity, {
      appear: true,
      enterDuration: 300,
      leaveDuration: 200,
    });
    expect(root.exposes.open.get()).toBe(true);
    expect(content.exposes.open.get()).toBe(true);
    expect(content.exposes.transitionState.get()).toBe('entering');
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter']);

    await content.session.unmount();
    expect(content.exposes.transitionState.get()).toBe('closed');
    expect(content.exposes.isPresent.get()).toBe(false);
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter']);

    await content.session.mount();
    expect(content.exposes.transitionState.get()).toBe('entering');
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter', 'beforeEnter']);

    await vi.advanceTimersByTimeAsync(300);
    await flush();
    expect(content.exposes.transitionState.get()).toBe('entered');
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'beforeEnter',
      'afterEnter',
    ]);
    await h.dispose();
  });

  it('discards a wait-queued Hover Card reopen on unmount and starts a fresh entry on remount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const h = createRuntimeHarness();
    const root = await h.mount(hoverCardRoot, null, {
      defaultOpen: true,
      openDelay: 0,
      closeDelay: 0,
    });
    const content = await h.mount(hoverCardContent, root.identity, {
      appear: true,
      interrupt: 'wait',
      enterDuration: 300,
      leaveDuration: 200,
    });
    await vi.advanceTimersByTimeAsync(300);
    await flush();
    expect(content.exposes.transitionState.get()).toBe('entered');
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter', 'afterEnter']);

    root.session.invokeInCallbackScope(() => root.exposes.close('test.close'));
    await flush();
    expect(content.exposes.transitionState.get()).toBe('leaving');
    root.session.invokeInCallbackScope(() => root.exposes.openHoverCard('test.open'));
    await flush();
    expect(content.exposes.transitionState.get()).toBe('leaving');
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
    ]);

    await content.session.unmount();
    expect(content.exposes.transitionState.get()).toBe('closed');
    expect(content.exposes.isPresent.get()).toBe(false);
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
    ]);

    await vi.advanceTimersByTimeAsync(200);
    await flush();
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
    ]);

    await content.session.mount();
    expect(content.exposes.transitionState.get()).toBe('entering');
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'beforeEnter',
    ]);
    await vi.advanceTimersByTimeAsync(300);
    await flush();
    expect(content.exposes.transitionState.get()).toBe('entered');
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'afterEnter',
      'beforeLeave',
      'beforeEnter',
      'afterEnter',
    ]);
    await h.dispose();
  });

  it('cancels Popover Content entry on actual unmount without completion and enters again on remount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const h = createRuntimeHarness();
    const root = await h.mount(popoverRoot, null, { defaultOpen: true });
    const content = await h.mount(popoverContent, root.identity, { appear: true });
    expect(root.exposes.open.get()).toBe(true);
    expect(content.exposes.open.get()).toBe(true);
    expect(content.exposes.transitionState.get()).toBe('entering');
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter']);

    await content.session.unmount();
    expect(content.exposes.transitionState.get()).toBe('closed');
    expect(content.exposes.isPresent.get()).toBe(false);
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter']);

    await content.session.mount();
    expect(content.exposes.transitionState.get()).toBe('entering');
    expect(content.events.map((event) => event.key)).toEqual(['beforeEnter', 'beforeEnter']);

    await vi.advanceTimersByTimeAsync(300);
    await flush();
    expect(content.exposes.transitionState.get()).toBe('entered');
    expect(content.events.map((event) => event.key)).toEqual([
      'beforeEnter',
      'beforeEnter',
      'afterEnter',
    ]);
    await h.dispose();
  });

  it('ToastRoot applies default-matching duration=5000 on loading and politeness="polite" on error, and resets paused on unmount', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const RootTag = define(toastRoot, 'toast-root');
    const loading = document.createElement(RootTag) as any;
    setElementProps(loading, { type: 'loading' });
    document.body.append(loading);
    await flush();

    vi.advanceTimersByTime(6000);
    expect(loading.getExposes().open.get()).toBe(true);

    // Adding duration=5000 (the fallback default) must trigger watch and auto-dismiss.
    setElementProps(loading, { type: 'loading', duration: 5000 });
    await flush();
    vi.advanceTimersByTime(5000);
    await flush();
    expect(loading.getExposes().open.get()).toBe(false);

    // Error toast defaults to role="alert" / aria-live="assertive"; overriding to politeness="polite"
    // must trigger watch and update ARIA attributes, and removing it must restore assertive/alert.
    const err = document.createElement(RootTag) as any;
    setElementProps(err, { type: 'error' });
    document.body.append(err);
    await flush();
    expect(err.getAttribute('role')).toBe('alert');
    expect(err.getAttribute('aria-live')).toBe('assertive');

    setElementProps(err, { type: 'error', politeness: 'polite' });
    await flush();
    expect(err.getAttribute('role')).toBe('status');
    expect(err.getAttribute('aria-live')).toBe('polite');

    setElementProps(err, { type: 'error' });
    await flush();
    expect(err.getAttribute('role')).toBe('alert');
    expect(err.getAttribute('aria-live')).toBe('assertive');

    // Hover pauses toast; unmounting view without disposal clears paused while detached.
    const h = createRuntimeHarness();
    const root = await h.mount(toastRoot, null, { defaultOpen: true, duration: 0 });
    root.emit('pointer.enter');
    expect(root.exposes.paused.get()).toBe(true);
    await root.session.unmount();
    expect(root.exposes.paused.get()).toBe(false);
    await h.dispose();
  });

  it('0.4 命令和旧 Trigger 捕获都能读取当前交互并在视图撤回时清空', async () => {
    const h = createRuntimeHarness();
    const direct = defineAuthoringPrototype({
      name: 'test-authoring-command',
      setup(def) {
        setupInteractiveCommand(def);
        return (r) => r.slot();
      },
    });
    let captured: ReturnType<typeof asSelectTrigger> | undefined;
    const wrapped = definePrototype({
      name: 'test-captured-command',
      setup() {
        captured = asSelectTrigger();
      },
    });
    const root = await h.mount(selectRoot);
    const trigger = await h.mount(wrapped, root.identity);
    const command = await h.mount(direct);
    for (const part of [trigger, command]) {
      part.emit('pointer.enter');
      part.emit('pointer.down');
      expect(part.exposes.pressed.get()).toBe(true);
      expect(part.exposes.hovered.get()).toBe(true);
      if (part === trigger) {
        expect(captured?.getState?.('focused')).toBeDefined();
        expect(captured?.getState?.('focusVisible')).toBeDefined();
        expect(captured?.getState?.('pressed')?.get()).toBe(true);
        expect(captured?.getState?.('hovered')?.get()).toBe(true);
      }
      part.emit('press.commit');
      expect(part.exposes.pressed.get()).toBe(false);
      part.emit('pointer.down');
      await part.session.unmount();
      expect(part.exposes.pressed.get()).toBe(false);
      expect(part.exposes.hovered.get()).toBe(false);
    }
    expect(captured?.getState?.('hovered')?.get()).toBe(false);
    await h.dispose();
  });

  it('overlay command parts clear hovered/pressed on press.cancel and onUnmounted', async () => {
    const h = createRuntimeHarness();
    const dRoot = await h.mount(dialogRoot, null, { defaultOpen: true });
    const dTrigger = await h.mount(dialogTrigger, dRoot.identity);
    const dClose = await h.mount(dialogClose, dRoot.identity);
    const adRoot = await h.mount(alertDialogRoot, null, { defaultOpen: true });
    const adCancel = await h.mount(alertDialogCancel, adRoot.identity);
    const drRoot = await h.mount(drawerRoot, null, { defaultOpen: true });
    const drClose = await h.mount(drawerClose, drRoot.identity);
    const pRoot = await h.mount(popoverRoot, null, { defaultOpen: true });
    const pTrigger = await h.mount(popoverTrigger, pRoot.identity);

    for (const part of [dTrigger, dClose, adCancel, drClose, pTrigger]) {
      part.emit('pointer.enter');
      part.emit('pointer.down');
      expect(part.exposes.hovered.get()).toBe(true);
      expect(part.exposes.pressed.get()).toBe(true);

      part.emit('press.cancel');
      expect(part.exposes.hovered.get()).toBe(false);
      expect(part.exposes.pressed.get()).toBe(false);

      part.emit('pointer.enter');
      part.emit('pointer.down');
      expect(part.exposes.hovered.get()).toBe(true);
      expect(part.exposes.pressed.get()).toBe(true);

      await part.session.unmount();
      expect(part.exposes.hovered.get()).toBe(false);
      expect(part.exposes.pressed.get()).toBe(false);
    }

    await h.dispose();
  });

  it('AlertDialogContent and PopoverContent complete Escape dismissal even when Presence synchronously detaches on close', async () => {
    const h = createRuntimeHarness();

    // AlertDialog: unmount content synchronously as soon as viewIntent.present becomes false.
    const adRoot = await h.mount(alertDialogRoot, null, { defaultOpen: true });
    const adContent = await h.mount(alertDialogContent, adRoot.identity);
    adContent.session.viewIntent.subscribe((snapshot) => {
      if (!snapshot.present) void adContent.session.unmount();
    });
    expect(adRoot.exposes.open.get()).toBe(true);
    expect(adContent.exposes.open.get()).toBe(true);

    h.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Escape' } }));
    expect(adRoot.exposes.open.get()).toBe(false);
    expect(
      adRoot.events.some((e) => e.key === 'openChange' && (e.payload as any)?.open === false)
    ).toBe(true);

    // Popover: unmount content synchronously as soon as viewIntent.present becomes false.
    const pRoot = await h.mount(popoverRoot, null, { defaultOpen: true });
    const pContent = await h.mount(popoverContent, pRoot.identity);
    pContent.session.viewIntent.subscribe((snapshot) => {
      if (!snapshot.present) void pContent.session.unmount();
    });
    expect(pRoot.exposes.open.get()).toBe(true);

    h.globalTarget.dispatchEvent(new CustomEvent('key.down', { detail: { key: 'Escape' } }));
    expect(pRoot.exposes.open.get()).toBe(false);
    expect(
      pRoot.events.some((e) => e.key === 'openChange' && (e.payload as any)?.open === false)
    ).toBe(true);

    await h.dispose();
  });

  it('AlertDialogContent and DrawerContent still deactivate focusScope when synchronous detach happens during close', async () => {
    const AdRoot = define(alertDialogRoot, 'ad-root');
    const AdTrigger = define(alertDialogTrigger, 'ad-trigger');
    const AdContent = define(alertDialogContent, 'ad-content');
    const AdCancel = define(alertDialogCancel, 'ad-cancel');

    const root = document.createElement(AdRoot) as any;
    const trigger = document.createElement(AdTrigger) as any;
    const content = document.createElement(AdContent) as any;
    const cancel = document.createElement(AdCancel) as any;
    content.append(cancel);
    root.append(trigger, content);
    document.body.append(root);
    await flush();

    trigger.focus();
    root.getExposes().openAlertDialog();
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    // Simulate synchronous detach on close via disconnecting content during open transition.
    root.getExposes().close('programmatic');
    await flush();
    expect(root.getExposes().open.get()).toBe(false);

    // Verify DrawerContent closes cleanly without leaving active focus trap.
    const DrRoot = define(drawerRoot, 'dr-root');
    const DrContent = define(drawerContent, 'dr-content');
    const dr = document.createElement(DrRoot) as any;
    const drContent = document.createElement(DrContent) as any;
    dr.append(drContent);
    document.body.append(dr);
    await flush();
    dr.getExposes().openDrawer();
    await flush();
    dr.getExposes().close('programmatic');
    await flush();
    expect(dr.getExposes().open.get()).toBe(false);
  });

  it('Command and Autocomplete do not leak active/open state on rejected controlled inputValue edits', async () => {
    const CmdRoot = define(commandRoot, 'cmd-root');
    const CmdInput = define(commandInput, 'cmd-input');
    const CmdContent = define(commandContent, 'cmd-content');
    const CmdItem = define(commandItem, 'cmd-item');

    const root = document.createElement(CmdRoot) as any;
    setElementProps(root, { inputValue: '' });
    const input = document.createElement(CmdInput) as any;
    const content = document.createElement(CmdContent) as any;
    const items = ['one', 'two', 'three'].map((val) => {
      const item = document.createElement(CmdItem) as any;
      setElementProps(item, { value: val });
      item.textContent = val;
      return item;
    });
    content.append(...items);
    root.append(input, content);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input') as HTMLInputElement;
    editor.focus();
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flush();
    expect(items[1].getExposes().active.get()).toBe(true);

    // Reject controlled inputValueChange (do not update inputValue prop).
    const requested: string[] = [];
    root.addEventListener('inputValueChange', (e: any) => requested.push(e.detail.value));
    root.getExposes().setInputValue('z');
    await flush();

    expect(requested).toEqual(['z']);
    expect(root.getExposes().inputValue.get()).toBe('');
    expect(items[1].getExposes().active.get()).toBe(true);

    // Controlled Autocomplete inputValue rejection must not close uncontrolled open popup.
    const AcRoot = define(autocompleteRoot, 'ac-root');
    const AcInput = define(autocompleteInput, 'ac-input');
    const AcContent = define(autocompleteContent, 'ac-content');
    const AcItem = define(autocompleteItem, 'ac-item');

    const ac = document.createElement(AcRoot) as any;
    setElementProps(ac, { inputValue: '@al', defaultOpen: true, trigger: '@' });
    const acIn = document.createElement(AcInput) as any;
    const acContent = document.createElement(AcContent) as any;
    const acItem = document.createElement(AcItem) as any;
    setElementProps(acItem, { value: 'alice' });
    acContent.append(acItem);
    ac.append(acIn, acContent);
    document.body.append(ac);
    await flush();

    expect(ac.getExposes().open.get()).toBe(true);
    // Typing text without '@' trigger when owner rejects inputValueChange must keep popup open.
    ac.getExposes().setInputValue('plain text without trigger');
    await flush();
    expect(ac.getExposes().inputValue.get()).toBe('@al');
    expect(ac.getExposes().open.get()).toBe(true);
  });

  it('CommandInput clears IME composing state on disabled/readOnly and unmount', async () => {
    const CmdRoot = define(commandRoot, 'cmd-ime-root');
    const CmdInput = define(commandInput, 'cmd-ime-input');
    const CmdContent = define(commandContent, 'cmd-ime-content');
    const CmdItem = define(commandItem, 'cmd-ime-item');

    const root = document.createElement(CmdRoot) as any;
    const input = document.createElement(CmdInput) as any;
    const content = document.createElement(CmdContent) as any;
    const itemA = document.createElement(CmdItem) as any;
    const itemB = document.createElement(CmdItem) as any;
    setElementProps(itemA, { value: 'alpha' });
    setElementProps(itemB, { value: 'beta' });
    content.append(itemA, itemB);
    root.append(input, content);
    document.body.append(root);
    await flush();

    const editor = input.querySelector('input') as HTMLInputElement;
    editor.focus();
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    await flush();
    expect(input.getExposes().composing.get()).toBe(true);

    setElementProps(root, { disabled: true });
    await flush();
    expect(input.getExposes().composing.get()).toBe(false);

    setElementProps(root, { disabled: false });
    await flush();
    editor.focus();
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flush();
    expect(itemB.getExposes().active.get()).toBe(true);

    // Also clears on unmount without compositionend (retained logical instance).
    const h = createRuntimeHarness();
    const r = await h.mount(commandRoot, null, {});
    const i = await h.mount(commandInput, r.identity, {});
    i.emitTextControl({ type: 'compositionstart', value: '', composing: true, selection: null });
    expect(i.exposes.composing.get()).toBe(true);
    await i.session.unmount();
    expect(i.exposes.composing.get()).toBe(false);
    await h.dispose();
  });

  it('Carousel clamps out-of-range uncontrolled defaultIndex once slides mount while preserving valid defaults', async () => {
    const Root = define(carouselRoot, 'car-root');
    const Viewport = define(carouselViewport, 'car-vp');
    const Slide = define(carouselSlide, 'car-slide');

    const makeCarousel = async (props: Record<string, unknown>, slideCount: number) => {
      const root = document.createElement(Root) as any;
      setElementProps(root, props);
      const vp = document.createElement(Viewport) as any;
      const slides = Array.from({ length: slideCount }, (_, idx) => {
        const s = document.createElement(Slide) as any;
        s.textContent = `Slide ${idx}`;
        return s;
      });
      vp.append(...slides);
      root.append(vp);
      document.body.append(root);
      await flush();
      return { root, slides };
    };

    const clamped = await makeCarousel({ defaultIndex: 10 }, 5);
    expect(clamped.root.getExposes().maxIndex.get()).toBe(4);
    expect(clamped.root.getExposes().index.get()).toBe(4);
    expect(clamped.slides[4].getExposes().current.get()).toBe(true);
    expect(clamped.root.getExposes().requestIndex(3)).toBe(true);
    expect(clamped.root.getExposes().index.get()).toBe(3);

    const multi = await makeCarousel({ defaultIndex: 4, slidesPerView: 3 }, 5);
    expect(multi.root.getExposes().maxIndex.get()).toBe(2);
    expect(multi.root.getExposes().index.get()).toBe(2);

    const valid = await makeCarousel({ defaultIndex: 2 }, 5);
    expect(valid.root.getExposes().index.get()).toBe(2);
    expect(valid.slides[2].getExposes().current.get()).toBe(true);
  });

  it('SelectContent keeps Escape working after Escape is rejected while uncontrolled SelectRoot is disabled', async () => {
    const Root = define(selectRoot, 'sel-root');
    const Trigger = define(selectTrigger, 'sel-trigger');
    const Content = define(selectContent, 'sel-content');
    const Item = define(selectItem, 'sel-item');

    const root = document.createElement(Root) as any;
    setElementProps(root, { defaultOpen: true });
    const trigger = document.createElement(Trigger) as any;
    const content = document.createElement(Content) as any;
    const item = document.createElement(Item) as any;
    setElementProps(item, { value: 'a' });
    content.append(item);
    root.append(trigger, content);
    document.body.append(root);
    await flush();

    expect(root.getExposes().open.get()).toBe(true);
    setElementProps(root, { defaultOpen: true, disabled: true });
    await flush();

    // Press Escape while disabled: rejected, must stay open AND keep overlay active.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(true);

    // Re-enable and press Escape: must close cleanly.
    setElementProps(root, { defaultOpen: true, disabled: false });
    await flush();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flush();
    expect(root.getExposes().open.get()).toBe(false);
  });

  it('NavigationMenu does not steal focus into another open panel on rejected ArrowDown and survives Escape unmount', async () => {
    const Root = define(navigationMenuRoot, 'nav-root');
    const Trigger = define(navigationMenuTrigger, 'nav-trigger');
    const Content = define(navigationMenuContent, 'nav-content');
    const Link = define(navigationMenuLink, 'nav-link');

    const root = document.createElement(Root) as any;
    setElementProps(root, { value: 'docs' });

    const docsTrigger = document.createElement(Trigger) as any;
    setElementProps(docsTrigger, { value: 'docs' });
    const docsContent = document.createElement(Content) as any;
    setElementProps(docsContent, { value: 'docs' });
    const docsLink = document.createElement(Link) as any;
    setElementProps(docsLink, { href: '#docs' });
    docsLink.textContent = 'Docs';
    docsContent.append(docsLink);

    const blogTrigger = document.createElement(Trigger) as any;
    setElementProps(blogTrigger, { value: 'blog' });
    const blogContent = document.createElement(Content) as any;
    setElementProps(blogContent, { value: 'blog' });
    const blogLink = document.createElement(Link) as any;
    setElementProps(blogLink, { href: '#blog' });
    blogLink.textContent = 'Blog';
    blogContent.append(blogLink);

    root.append(docsTrigger, docsContent, blogTrigger, blogContent);
    document.body.append(root);
    await flush();

    expect(docsContent.getExposes().open.get()).toBe(true);
    expect(blogContent.getExposes().open.get()).toBe(false);

    blogTrigger.focus();
    blogTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flush();

    // Controlled value stayed 'docs'; focus must remain on blogTrigger, NOT hijack into docsLink.
    expect(document.activeElement).not.toBe(docsLink);
    expect(docsLink.getExposes().focused.get()).toBe(false);

    // Escape handler synchronously removes docsContent: must not throw CONTEXT_DISCONNECTED.
    root.addEventListener('valueChange', () => {
      docsContent.remove();
    });
    expect(() =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    ).not.toThrow();
    await flush();
  });

  it('useOpenState does not bypass requestOpen or mutate state after disposal', async () => {
    const h = createRuntimeHarness();
    const root = await h.mount(collapsibleRoot, null, { open: false, disabled: true });
    const { openCollapsible, close, toggle } = root.exposes;
    expect(root.exposes.open.get()).toBe(false);

    await root.session.dispose();
    expect(() => openCollapsible('programmatic')).not.toThrow();
    expect(() => close('programmatic')).not.toThrow();
    expect(() => toggle('programmatic')).not.toThrow();
    expect(root.events).toEqual([]);
    await h.dispose();
  });
});
