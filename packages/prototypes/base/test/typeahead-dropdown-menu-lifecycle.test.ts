import { afterEach, describe, expect, it, vi } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { createRuntimeSession } from '@proto.ui/runtime';
import { CONTEXT_INSTANCE_TOKEN_CAP, CONTEXT_PARENT_CAP } from '@proto.ui/module-context';
import {
  ANATOMY_GET_PROTO_CAP,
  ANATOMY_INSTANCE_TOKEN_CAP,
  ANATOMY_PARENT_CAP,
} from '@proto.ui/module-anatomy';
import { EVENT_GLOBAL_TARGET_CAP, EVENT_ROOT_TARGET_CAP } from '@proto.ui/module-event';
import { EXPOSE_EVENT_SINK_CAP } from '@proto.ui/module-expose-event';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { useTypeaheadNavigation } from '../src/behaviors';
import * as dropdown from '../src/dropdown';
import { DROPDOWN_CONTEXT } from '../src/dropdown/shared';
import * as contextMenu from '../src/context-menu';

const prototypes = [
  dropdown.dropdownRoot,
  dropdown.dropdownTrigger,
  dropdown.dropdownContent,
  dropdown.dropdownItem,
  contextMenu.contextMenuRoot,
  contextMenu.contextMenuTrigger,
  contextMenu.contextMenuContent,
  contextMenu.contextMenuItem,
];

const owned = new Set<HTMLElement>();
const lives = new Map<string, { created: number; disposed: number }>();

for (const proto of prototypes) {
  AdaptToWebComponent(proto as any, {
    diagnostics: {
      onLifecycleEvent(event) {
        const count = lives.get(proto.name) ?? { created: 0, disposed: 0 };
        if (event.type === 'instance.created') count.created++;
        if (event.type === 'instance.dispose.done') count.disposed++;
        lives.set(proto.name, count);
      },
    },
  });
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

const exposes = (el: HTMLElement) => (el as any).getExposes();

function track<T extends HTMLElement>(el: T): T {
  owned.add(el);
  return el;
}

afterEach(async () => {
  vi.useRealTimers();
  for (const el of owned) el.remove();
  await expect.poll(() => [...lives.values()].every((x) => x.created === x.disposed)).toBe(true);
  owned.clear();
});

describe('Typeahead, Dropdown, and ContextMenu lifecycle', () => {
  it('useTypeaheadNavigation preserves current match on multi-char prefix, ignores leading space, resets on fallback, and cancels timer on dispose', async () => {
    vi.useFakeTimers();
    const entries = ['Apricot', 'Apple', 'Avocado', 'New File', 'New Folder'];
    let current = 4; // 'New Folder'
    const matched: string[] = [];
    let cancelCalls = 0;

    const proto = definePrototype({
      name: 'x-wave8-typeahead-probe',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        useTypeaheadNavigation({
          resetAfter: 400,
          isEnabled: () => true,
          getEntries: () => entries,
          getCurrentIndex: () => current,
          getText: (entry) => entry,
          onMatch: (_run, entry) => {
            current = entries.indexOf(entry);
            matched.push(entry);
          },
        });
      },
    });

    const hostEl = document.createElement('div');
    const session = createRuntimeSession(proto, {
      prototypeName: proto.name,
      getRawProps: () => ({}),
      schedule: (task) => queueMicrotask(task),
      scheduleDelay: (ms, task) => {
        const id = setTimeout(task, ms);
        return {
          cancel: () => {
            cancelCalls++;
            clearTimeout(id);
          },
        };
      },
      commit: (_children, signal) => signal?.done(),
      onRuntimeReady: (wiring) => {
        wiring.attach('event', [
          [EVENT_ROOT_TARGET_CAP, () => hostEl],
          [EVENT_GLOBAL_TARGET_CAP, () => window],
        ]);
      },
    });

    await session.mount();

    const dispatchKey = (key: string) => {
      const ev = Object.assign(new Event('key.down'), {
        key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      });
      window.dispatchEvent(ev);
    };

    // Leading space with empty buffer must be ignored and must not poison the next key.
    dispatchKey(' ');
    expect(current).toBe(4);
    expect(matched).toEqual([]);

    // Typing 'a' -> 'Apricot' (0). Typing 'p' ('ap') must keep 'Apricot' instead of skipping to 'Apple'.
    dispatchKey('a');
    expect(entries[current]).toBe('Apricot');
    dispatchKey('p');
    expect(entries[current]).toBe('Apricot');
    // Typing 'p' ('app') refines to 'Apple' (1).
    dispatchKey('p');
    expect(entries[current]).toBe('Apple');

    // Reset buffer, then test repeated single-char fallback resetting buffer to 'a':
    // Starting on 'Apple' (1): 'a' -> 'Avocado' (2), 'a' -> fallback 'a' -> 'Apricot' (0) with buffer='a',
    // then 'p' -> 'ap' matches 'Apricot' (0), 'p' -> 'app' matches 'Apple' (1).
    vi.advanceTimersByTime(450);
    dispatchKey('a');
    expect(entries[current]).toBe('Avocado');
    dispatchKey('a');
    expect(entries[current]).toBe('Apricot');
    dispatchKey('p');
    expect(entries[current]).toBe('Apricot');
    dispatchKey('p');
    expect(entries[current]).toBe('Apple');

    // Space inside an active multi-char buffer is preserved ('new fo' -> 'New Folder').
    vi.advanceTimersByTime(450);
    for (const key of ['n', 'e', 'w', ' ', 'f', 'o']) {
      dispatchKey(key);
    }
    expect(entries[current]).toBe('New Folder');

    const beforeDisposeCancels = cancelCalls;
    await session.dispose();
    expect(cancelCalls).toBeGreaterThan(beforeDisposeCancels);
  });

  it('Dropdown Item ignores legacy pointer.enter so touch/drag/hover-enter never causes double-active highlights', async () => {
    const root = track(document.createElement(dropdown.dropdownRoot.name));
    const trigger = track(document.createElement(dropdown.dropdownTrigger.name));
    const content = track(document.createElement(dropdown.dropdownContent.name));
    const alpha = track(document.createElement(dropdown.dropdownItem.name));
    const beta = track(document.createElement(dropdown.dropdownItem.name));
    setElementProps(root, { defaultOpen: true });
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(alpha, { value: 'alpha', textValue: 'Alpha' });
    setElementProps(beta, { value: 'beta', textValue: 'Beta' });
    alpha.textContent = 'Alpha';
    beta.textContent = 'Beta';
    content.append(alpha, beta);
    root.append(trigger, content);
    document.body.append(root);
    await flush();

    expect(document.activeElement).toBe(alpha);
    expect(exposes(alpha).active.get()).toBe(true);
    expect(exposes(beta).active.get()).toBe(false);

    // Regression: legacy pointer.enter previously marked beta active without moving focus
    // (even on touch/pen or dragged mouse), causing both alpha and beta to be active simultaneously.
    for (const init of [
      { pointerType: 'touch', buttons: 0 },
      { pointerType: 'pen', buttons: 0 },
      { pointerType: 'mouse', buttons: 1 },
      { pointerType: 'mouse', buttons: 0 },
    ]) {
      beta.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false, ...init }));
    }
    await flush();
    expect(document.activeElement).toBe(alpha);
    expect(exposes(alpha).active.get()).toBe(true);
    expect(exposes(beta).active.get()).toBe(false);

    // Confirmed mouse pointermove hands off focus cleanly without double active.
    beta.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', buttons: 0 })
    );
    await flush();
    expect(document.activeElement).toBe(beta);
    expect(exposes(alpha).active.get()).toBe(false);
    expect(exposes(beta).active.get()).toBe(true);
  });

  it('Dropdown and ContextMenu Item select listeners that detach the item or root do not throw ANATOMY_CLAIM_INVALID', async () => {
    const errors: unknown[] = [];
    const onError = (ev: ErrorEvent) => {
      errors.push(ev.error);
      ev.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      // Dropdown: select listener synchronously removes the item.
      const dRoot = track(document.createElement(dropdown.dropdownRoot.name));
      const dTrigger = track(document.createElement(dropdown.dropdownTrigger.name));
      const dContent = track(document.createElement(dropdown.dropdownContent.name));
      const dItem = track(document.createElement(dropdown.dropdownItem.name));
      setElementProps(dRoot, { defaultOpen: true });
      setElementProps(dContent, { enterDuration: 0, leaveDuration: 0 });
      setElementProps(dItem, { value: 'remove-me' });
      dItem.textContent = 'Remove';
      let dSelected = 0;
      dItem.addEventListener('select', () => {
        dSelected++;
        dItem.remove();
      });
      dContent.append(dItem);
      dRoot.append(dTrigger, dContent);

      // ContextMenu: select listener synchronously removes the item.
      const cRoot = track(document.createElement(contextMenu.contextMenuRoot.name));
      const cTrigger = track(document.createElement(contextMenu.contextMenuTrigger.name));
      const cContent = track(document.createElement(contextMenu.contextMenuContent.name));
      const cItem = track(document.createElement(contextMenu.contextMenuItem.name));
      setElementProps(cRoot, { defaultOpen: true });
      setElementProps(cContent, { enterDuration: 0, leaveDuration: 0 });
      setElementProps(cItem, { value: 'remove-me' });
      cItem.textContent = 'Remove';
      let cSelected = 0;
      cItem.addEventListener('select', () => {
        cSelected++;
        cItem.remove();
      });
      cContent.append(cItem);
      cRoot.append(cTrigger, cContent);

      document.body.append(dRoot, cRoot);
      await flush();

      expect(() => dItem.click()).not.toThrow();
      expect(() => cItem.click()).not.toThrow();
      await flush();

      expect(dSelected).toBe(1);
      expect(cSelected).toBe(1);
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('Dropdown Root submitRequest does not emit openChange after synchronous unmount during open.set', async () => {
    const protos = new Map<symbol, any>();
    const rootToken = Symbol('dropdown-root');
    const obsToken = Symbol('dropdown-observer');
    protos.set(rootToken, dropdown.dropdownRoot);

    const openChanges: unknown[] = [];
    let unmounted = false;
    let rootSession!: ReturnType<typeof createRuntimeSession<any>>;

    const observer = definePrototype({
      name: 'x-wave8-dropdown-unmount-observer',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        def.context.subscribe(DROPDOWN_CONTEXT, (_run, next) => {
          if (next.open && !unmounted) {
            unmounted = true;
            void rootSession.unmount();
          }
        });
      },
    });
    protos.set(obsToken, observer);

    const parents = new Map<symbol, symbol | null>([
      [rootToken, null],
      [obsToken, rootToken],
    ]);
    const hostEl = document.createElement('div');
    const makeNode = (token: symbol, proto: any) =>
      createRuntimeSession(proto, {
        prototypeName: proto.name,
        getRawProps: () => ({ defaultOpen: false }),
        schedule: (task) => queueMicrotask(task),
        commit: (_children, signal) => signal?.done(),
        onRuntimeReady: (wiring) => {
          wiring.attach('event', [
            [EVENT_ROOT_TARGET_CAP, () => hostEl],
            [EVENT_GLOBAL_TARGET_CAP, () => window],
          ]);
          wiring.attach('expose-event', [
            [
              EXPOSE_EVENT_SINK_CAP,
              {
                emit: (key: string, payload: unknown) => {
                  if (key === 'openChange') openChanges.push(payload);
                },
              },
            ],
          ]);
          wiring.attach('context', [
            [CONTEXT_INSTANCE_TOKEN_CAP, token],
            [CONTEXT_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
          ]);
          wiring.attach('anatomy', [
            [ANATOMY_INSTANCE_TOKEN_CAP, token],
            [ANATOMY_PARENT_CAP, (instance: unknown) => parents.get(instance as symbol) ?? null],
            [ANATOMY_GET_PROTO_CAP, (instance: unknown) => protos.get(instance as symbol) ?? null],
          ]);
        },
      });

    rootSession = makeNode(rootToken, dropdown.dropdownRoot);
    const obsSession = makeNode(obsToken, observer);
    try {
      await rootSession.mount();
      await obsSession.mount();

      const exposePort = rootSession.caps.getPort<any>('expose');

      rootSession.invokeInCallbackScope(() => {
        exposePort.getAll().requestOpen({
          open: true,
          reason: 'test.reentrant-unmount',
          focusReason: 'programmatic',
        });
      });
      await flush();

      expect(unmounted).toBe(true);
      expect(openChanges).toEqual([]);
    } finally {
      await obsSession.dispose();
      await rootSession.dispose();
    }
  });

  it('Dropdown and ContextMenu triggers and items resync on reparent and tolerate CONTEXT_DISCONNECTED', async () => {
    const dRootEnabled = track(document.createElement(dropdown.dropdownRoot.name));
    const dRootDisabled = track(document.createElement(dropdown.dropdownRoot.name));
    const dTrigger = track(document.createElement(dropdown.dropdownTrigger.name));
    const dContent = track(document.createElement(dropdown.dropdownContent.name));
    const dItem = track(document.createElement(dropdown.dropdownItem.name));
    setElementProps(dRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(dRootDisabled, { defaultOpen: true, disabled: true });
    setElementProps(dContent, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(dItem, { value: 'one' });
    dContent.append(dItem);
    dRootEnabled.append(dTrigger, dContent);

    const cRootEnabled = track(document.createElement(contextMenu.contextMenuRoot.name));
    const cRootDisabled = track(document.createElement(contextMenu.contextMenuRoot.name));
    const cTrigger = track(document.createElement(contextMenu.contextMenuTrigger.name));
    const cContent = track(document.createElement(contextMenu.contextMenuContent.name));
    const cItem = track(document.createElement(contextMenu.contextMenuItem.name));
    setElementProps(cRootEnabled, { defaultOpen: false, disabled: false });
    setElementProps(cRootDisabled, { defaultOpen: true, disabled: true });
    setElementProps(cContent, { enterDuration: 0, leaveDuration: 0 });
    setElementProps(cItem, { value: 'one' });
    cContent.append(cItem);
    cRootEnabled.append(cTrigger, cContent);

    document.body.append(dRootEnabled, dRootDisabled, cRootEnabled, cRootDisabled);
    await flush();

    const oldDControls = dTrigger.getAttribute('aria-controls');
    const oldCControls = cTrigger.getAttribute('aria-controls');
    expect(dTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('false');
    expect(cTrigger.getAttribute('aria-disabled')).toBe('false');
    expect(cTrigger.getAttribute('aria-expanded')).toBe('false');

    // Reparent triggers into disabled open roots without modifying root props.
    dRootDisabled.append(dTrigger);
    cRootDisabled.append(cTrigger);
    await flush();

    expect(dTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(dTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(dTrigger.getAttribute('aria-controls')).not.toBe(oldDControls);

    expect(cTrigger.getAttribute('aria-disabled')).toBe('true');
    expect(cTrigger.getAttribute('aria-expanded')).toBe('true');
    expect(cTrigger.getAttribute('aria-controls')).not.toBe(oldCControls);

    // Synchronously detach before microtask disposal -> prop updates / clicks / pointermove must not throw.
    for (const el of [dTrigger, dItem, cTrigger, cItem]) {
      el.remove();
      expect(() => setElementProps(el, { disabled: true })).not.toThrow();
      expect(() => setElementProps(el, { disabled: false })).not.toThrow();
      expect(() => el.click()).not.toThrow();
      expect(() =>
        el.dispatchEvent(
          new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', buttons: 0 })
        )
      ).not.toThrow();
    }
    await flush();
  });
});
