import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Window } from 'happy-dom';
import { definePrototype } from '@proto.ui/core';
import {
  requestContext,
  type ContextRequestEvent,
  type ElementContext,
} from '@proto.ui/compiler/support/elements';
import { BrutalistCardRoot } from '../../generated/compiled/wc/brutalist-card-root';
import { ShadcnCardRoot } from '../../generated/compiled/wc/shadcn-card-root';
import { ShadcnStyleScope } from '../../generated/compiled/wc/shadcn-style-scope';
import * as drawer from '@proto.ui/prototypes-shadcn/drawer';
import shadcnButton from '@proto.ui/prototypes-shadcn/button';
import { styleScope } from '@proto.ui/prototypes-shadcn/style-scope';
import minusIcon from '../../../../../packages/prototypes/lucide/src/icons/minus';
import plusIcon from '../../../../../packages/prototypes/lucide/src/icons/plus';
import drawerDemo from '../../content/docs/demo-shadcn-drawer.demo';
import drawerScrollDemo from '../../content/docs/demo-shadcn-drawer-scroll.demo';
import drawerSnapDemo from '../../content/docs/demo-shadcn-drawer-snap.demo';
import { renderDemo } from './demo-renderer';
import { loadPrototypes } from './prototype-modules';
import { registerPrototype } from './registry';
import type { DemoRenderResult, DemoRuntimeApi, DemoSetupContext } from './demo-types';

const prototypeId = 'test-demo-expose-events';
registerPrototype(
  prototypeId,
  definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: prototypeId,
    setup(def) {
      let current: any;
      def.expose.event('valueChange');
      def.expose.event('click');
      def.expose.event('uRLChange');
      def.lifecycle.onCreated((run) => {
        current = run;
      });
      def.expose.method('send', (key: string, payload: unknown) =>
        current.expose.emit(key, payload)
      );
      // Compare before the Adapter projects returned callable records into
      // callback scope; the original authored function identities are the oracle.
      def.expose.method('rawMatches', (expected: Record<string, unknown>) => {
        const raw = current.props.getRaw();
        return Object.entries(expected).every(([key, value]) => Object.is(raw[key], value));
      });
    },
  })
);

const views: DemoRenderResult[] = [];
afterEach(async () => {
  for (const view of views.splice(0)) await view.destroy();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mount(
  setup?: (context: DemoSetupContext) => void | (() => void),
  host: HTMLElement = document.createElement('div')
) {
  if (!host.isConnected) document.body.append(host);
  let context!: DemoSetupContext;
  let element!: HTMLElement;
  const view = await renderDemo({
    runtime: 'wc',
    host,
    demo: {
      type: 'demo',
      root: { kind: 'proto', prototypeId, ref: 'subject' },
      setup(next) {
        context = next;
        element = next.refs.subject!;
        return setup?.(next);
      },
    },
  });
  views.push(view);
  return { ...context, view, element };
}

const send = (api: DemoRuntimeApi, payload: unknown, key = 'valueChange') =>
  api.call('subject', 'send', key, payload);
const dispatch = (el: HTMLElement, payload: unknown, type = 'valueChange') =>
  el.dispatchEvent(new CustomEvent(type, { detail: payload, bubbles: true, composed: true }));

describe('WC DemoRuntimeApi callback projection', () => {
  it('maps onX to payload callbacks while preserving the original raw props snapshot', async () => {
    const callback = vi.fn();
    const ordinary = vi.fn();
    const { api, element } = await mount(({ api }) =>
      api.setProps('subject', {
        onValueChange: callback,
        onwork: ordinary,
        compute: ordinary,
        label: 'retained',
      })
    );
    const payload = { value: 'first' };
    send(api, payload);
    expect(callback.mock.calls).toEqual([[payload]]);
    expect(callback.mock.calls[0]![0]).toBe(payload);
    expect(
      api.call('subject', 'rawMatches', {
        onValueChange: callback,
        onwork: ordinary,
        compute: ordinary,
        label: 'retained',
      })
    ).toBe(true);
    dispatch(element, payload, 'work');
    dispatch(element, payload, 'compute');
    expect(ordinary).not.toHaveBeenCalled();
  });

  it('replaces callbacks once, retains omitted keys, and removes nonfunction patches', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { api, element } = await mount(({ api }) =>
      api.setProps('subject', { onValueChange: first })
    );
    const add = vi.spyOn(element, 'addEventListener');
    const remove = vi.spyOn(element, 'removeEventListener');
    send(api, 1);
    api.setProps('subject', { onValueChange: second });
    api.setProps('subject', { unrelated: true });
    api.setSurfaceStyle?.('subject', { color: 'red' });
    send(api, 2);
    expect(first.mock.calls).toEqual([[1]]);
    expect(second.mock.calls).toEqual([[2]]);
    for (const clear of [undefined, null, false]) {
      api.setProps('subject', { onValueChange: clear });
      send(api, 'ignored');
    }
    expect(second).toHaveBeenCalledTimes(1);
    api.setProps('subject', { onValueChange: second });
    send(api, 3);
    expect(second).toHaveBeenCalledTimes(2);
    // Replacing a function only swaps the current callback; no duplicate listeners.
    expect(add.mock.calls.filter(([key]) => key === 'valueChange')).toHaveLength(1);
    expect(remove.mock.calls.filter(([key]) => key === 'valueChange')).toHaveLength(1);
  });

  it('ignores native input with the same name and preserves the established first-letter case rule', async () => {
    const click = vi.fn();
    const acronym = vi.fn();
    const { api, element } = await mount(({ api }) =>
      api.setProps('subject', { onClick: click, onURLChange: acronym })
    );
    element.click();
    expect(click).not.toHaveBeenCalled();
    send(api, { source: 'outward' }, 'click');
    expect(click.mock.calls).toEqual([[{ source: 'outward' }]]);
    send(api, 'case', 'uRLChange');
    expect(acronym.mock.calls).toEqual([['case']]);
    dispatch(element, 'wrong case', 'URLChange');
    expect(acronym).toHaveBeenCalledTimes(1);
  });

  it('ignores nested light/shadow composed signals even when a shadow target retargets to the owner', async () => {
    const callback = vi.fn();
    const { api, element } = await mount(({ api }) =>
      api.setProps('subject', { onValueChange: callback })
    );
    const light = document.createElement('span');
    element.append(light);
    const shadow = document.createElement('span');
    (element.shadowRoot ?? element.attachShadow({ mode: 'open' })).append(shadow);
    dispatch(light, 'light');
    dispatch(shadow, 'shadow');
    expect(callback).not.toHaveBeenCalled();
    send(api, 'owner');
    expect(callback.mock.calls).toEqual([['owner']]);
  });

  it('uses the CustomEvent brand instead of the current global constructor and excludes MouseEvents', async () => {
    const callback = vi.fn();
    const { element } = await mount(({ api }) =>
      api.setProps('subject', { onValueChange: callback })
    );
    // Use the test environment implementation: another loaded copy has incompatible event slots.
    const ownerWindow = element.ownerDocument.defaultView!;
    const EnvironmentWindow = ownerWindow.Window as unknown as typeof Window;
    const foreign = new EnvironmentWindow();
    // Happy DOM windows share event constructors. Replace the ambient constructor
    // to discriminate a global-instanceof check without claiming a real iframe run.
    const OriginalCustomEvent: new (
      type: string,
      eventInitDict?: CustomEventInit<unknown>
    ) => CustomEvent<unknown> = CustomEvent;
    vi.stubGlobal(
      'CustomEvent',
      class OtherCustomEvent extends OriginalCustomEvent {
        // Happy DOM lacks the native getter's WebIDL receiver validation.
        get detail() {
          if (!(this instanceof OriginalCustomEvent)) throw new TypeError('Illegal invocation');
          return super.detail;
        }
      }
    );
    const payload = { realm: 'other' };
    const event = new foreign.CustomEvent('valueChange', { detail: payload });
    // Model the browser's standard brand, absent in Happy DOM 15.
    Object.defineProperty(event, Symbol.toStringTag, { value: 'CustomEvent' });
    expect(foreign).not.toBe(element.ownerDocument.defaultView);
    expect(foreign.CustomEvent).toBe(OriginalCustomEvent);
    expect(foreign.CustomEvent).not.toBe(CustomEvent);
    expect(event instanceof CustomEvent).toBe(false);
    element.dispatchEvent(event as unknown as Event);
    element.dispatchEvent(new foreign.MouseEvent('valueChange', { detail: 1 }) as unknown as Event);
    const forged = new foreign.MouseEvent('valueChange', { detail: 2 });
    Object.defineProperty(forged, Symbol.toStringTag, { value: 'CustomEvent' });
    element.dispatchEvent(forged as unknown as Event);
    expect(callback.mock.calls).toEqual([[payload]]);
    await foreign.happyDOM.close();
  });

  it('keeps one listener across same-element synchronous detach/remount and callback self-replacement', async () => {
    const second = vi.fn();
    let api!: DemoRuntimeApi;
    const first = vi.fn(() => api.setProps('subject', { onValueChange: second }));
    const mounted = await mount(({ api: next }) => {
      api = next;
      api.setProps('subject', { onValueChange: first });
    });
    mounted.element.remove();
    mounted.host.append(mounted.element);
    send(api, 1);
    send(api, 2);
    expect(first.mock.calls).toEqual([[1]]);
    expect(second.mock.calls).toEqual([[2]]);
  });

  it('retires listeners and stale API before throwing teardown, and starts a fresh same-ref owner', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const failure = new Error('setup cleanup');
    const mounted = await mount(({ api, refs }) => {
      api.setProps('subject', { onValueChange: first });
      return () => {
        dispatch(refs.subject!, 'teardown');
        api.setProps('subject', { onValueChange: first });
        throw failure;
      };
    });
    const remove = vi.spyOn(mounted.element, 'removeEventListener');
    expect(() => mounted.view.destroy()).toThrow(failure);
    expect(mounted.element.isConnected).toBe(false);
    dispatch(mounted.element, 'old');
    mounted.api.setProps('subject', { onValueChange: first });
    expect(first).not.toHaveBeenCalled();
    expect(remove.mock.calls.filter(([key]) => key === 'valueChange')).toHaveLength(1);
    const next = await mount(
      ({ api }) => api.setProps('subject', { onValueChange: second }),
      mounted.host
    );
    send(next.api, 'new');
    mounted.view.destroy();
    send(next.api, 'still new');
    expect(second.mock.calls).toEqual([['new'], ['still new']]);
  });

  it('registers cleanup before setup can fail after moving an owner out of the host', async () => {
    const callback = vi.fn();
    const failure = new Error('setup failed');
    let retained!: HTMLElement;
    let stale!: DemoRuntimeApi;
    await expect(
      mount(({ api, refs }) => {
        retained = refs.subject!;
        stale = api;
        api.setProps('subject', { onValueChange: callback });
        document.body.append(retained);
        throw failure;
      })
    ).rejects.toThrow(failure);
    expect(retained.isConnected).toBe(false);
    dispatch(retained, 'old');
    stale.setProps('subject', { onValueChange: callback });
    expect(callback).not.toHaveBeenCalled();
  });

  it('cleans a setup that synchronously reenters the same host without disturbing its replacement', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const cleanup = vi.fn();
    let replacement!: ReturnType<typeof mount>;
    const old = await mount(({ api, host }) => {
      api.setProps('subject', { onValueChange: first });
      replacement = mount(({ api }) => api.setProps('subject', { onValueChange: second }), host);
      return cleanup;
    });
    const current = await replacement;
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(old.refs.subject).toBeUndefined();
    expect(old.element.isConnected).toBe(false);
    old.api.setProps('subject', { onValueChange: first });
    dispatch(old.element, 'retired');
    send(current.api, 'current');
    old.view.destroy();
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([['current']]);
    expect(current.element.isConnected).toBe(true);
  });

  it('revokes delivery immediately when the caller invalidates its current-generation predicate', async () => {
    let current = true;
    let api!: DemoRuntimeApi;
    let element!: HTMLElement;
    const callback = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({
      runtime: 'wc',
      host,
      isCurrent: () => current,
      demo: {
        type: 'demo',
        root: { kind: 'proto', prototypeId, ref: 'subject' },
        setup(context) {
          api = context.api;
          element = context.refs.subject!;
          api.setProps('subject', { onValueChange: callback });
        },
      },
    });
    views.push(view);
    send(api, 1);
    current = false;
    dispatch(element, 2);
    api.setProps('subject', { onValueChange: callback });
    expect(callback.mock.calls).toEqual([[1]]);
  });
});

it('preserves a falsy setup failure while completing every remaining cleanup step', async () => {
  let retained!: HTMLElement;
  const removed: string[] = [];
  let thrown = false;
  let actual: unknown;
  try {
    await mount(({ api, refs }) => {
      retained = refs.subject!;
      api.setProps('subject', { onValueChange: () => {}, onClick: () => {} });
      const remove = retained.removeEventListener.bind(retained);
      vi.spyOn(retained, 'removeEventListener').mockImplementation((...args) => {
        removed.push(args[0]);
        remove(...args);
        if (args[0] === 'valueChange') throw new Error('secondary cleanup failure');
      });
      document.body.append(retained);
      throw false;
    });
  } catch (error) {
    thrown = true;
    actual = error;
  }
  expect(thrown).toBe(true);
  expect(actual).toBe(false);
  expect(removed).toContain('valueChange');
  expect(removed).toContain('click');
  expect(retained.isConnected).toBe(false);
});

it('does not install callbacks or props after a caller getter replaces the host', async () => {
  const stale = vi.fn();
  const current = vi.fn();
  const old = await mount();
  let replacement!: ReturnType<typeof mount>;
  const add = vi.spyOn(old.element, 'addEventListener');
  old.api.setProps('subject', {
    get onValueChange() {
      replacement = mount(
        ({ api }) => api.setProps('subject', { onValueChange: current }),
        old.host
      );
      return stale;
    },
  });
  const next = await replacement;
  expect(add.mock.calls.filter(([key]) => key === 'valueChange')).toHaveLength(0);
  dispatch(old.element, 'stale');
  send(next.api, 'current');
  expect(stale).not.toHaveBeenCalled();
  expect(current.mock.calls).toEqual([['current']]);
});

it('removes an acquisition that finishes after synchronous listener-registration reentry', async () => {
  const old = await mount();
  const stale = vi.fn();
  const current = vi.fn();
  let replacement!: ReturnType<typeof mount>;
  const add = old.element.addEventListener.bind(old.element);
  const remove = vi.spyOn(old.element, 'removeEventListener');
  vi.spyOn(old.element, 'addEventListener').mockImplementationOnce((...args) => {
    replacement = mount(({ api }) => api.setProps('subject', { onValueChange: current }), old.host);
    add(...args);
  });
  old.api.setProps('subject', { onValueChange: stale });
  const next = await replacement;
  expect(remove.mock.calls.filter(([key]) => key === 'valueChange')).toHaveLength(2);
  dispatch(old.element, 'stale');
  send(next.api, 'current');
  expect(stale).not.toHaveBeenCalled();
  expect(current.mock.calls).toEqual([['current']]);
});

it('stops old tree construction when a connected prototype replaces the host', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  let replacement!: ReturnType<typeof mount>;
  const laterSetup = vi.fn();
  const current = vi.fn();
  registerPrototype(
    'test-demo-reentry-first',
    definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'test-demo-reentry-first',
      setup(def) {
        def.lifecycle.onCreated(() => {
          replacement = mount(
            ({ api }) => api.setProps('subject', { onValueChange: current }),
            host
          );
        });
      },
    })
  );
  registerPrototype(
    'test-demo-reentry-later',
    definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'test-demo-reentry-later',
      setup: laterSetup,
    })
  );
  const setup = vi.fn();
  const old = await renderDemo({
    runtime: 'wc',
    host,
    demo: {
      type: 'demo',
      root: {
        kind: 'box',
        children: [
          { kind: 'proto', prototypeId: 'test-demo-reentry-first' },
          { kind: 'proto', prototypeId: 'test-demo-reentry-later' },
        ],
      },
      setup,
    },
  });
  views.push(old);
  const next = await replacement;
  expect(laterSetup).not.toHaveBeenCalled();
  expect(setup).not.toHaveBeenCalled();
  expect(host.children).toHaveLength(1);
  send(next.api, 'current');
  expect(current.mock.calls).toEqual([['current']]);
});

it.each(['brutalist', 'shadcn'] as const)(
  'WC %s Card has a single live density provider and releases disconnected content',
  async (family) => {
    const host = document.createElement('div');
    document.body.append(host);
    let density: ElementContext<string> | undefined;
    host.addEventListener(
      'context-request',
      (event) => {
        const request = event as ContextRequestEvent<string>;
        if (request.context.debugName.includes('card-density')) density = request.context;
      },
      { capture: true }
    );
    let ctx!: DemoSetupContext;
    const card = {
      kind: 'proto' as const,
      prototypeId: `${family}-card-root`,
      ref: 'card',
      children: [{ kind: 'proto' as const, prototypeId: `${family}-card-content`, ref: 'content' }],
    };
    const rendered = await renderDemo({
      host,
      runtime: 'wc',
      demo: {
        type: 'demo',
        root:
          family === 'shadcn'
            ? {
                kind: 'proto',
                prototypeId: 'shadcn-style-scope',
                ref: 'scope',
                props: { styleProfile: 'rhea' },
                children: [card],
              }
            : card,
        setup(context) {
          ctx = context;
        },
      },
    });
    views.push(rendered);
    const root = ctx.refs.card!;
    const content = ctx.refs.content!;
    expect(root).toBeInstanceOf(family === 'brutalist' ? BrutalistCardRoot : ShadcnCardRoot);
    if (family === 'shadcn') expect(ctx.refs.scope).toBeInstanceOf(ShadcnStyleScope);
    const regular = family === 'brutalist' ? 'px-6' : 'px-5';
    await vi.waitFor(() => expect(content.classList.contains(regular)).toBe(true));
    // Request the product's own key. Two same-target responders can both
    // deliver an initial value even when one stopped DOM propagation.
    expect(density).toBeDefined();
    const sizes: string[] = [];
    const unsubscribe = requestContext(content, density!, (read) => sizes.push(read()));
    expect(sizes).toEqual(['default']);
    ctx.api.setProps('card', { size: 'sm' });
    await vi.waitFor(() => expect(content.classList.contains('px-4')).toBe(true));
    expect(sizes).toEqual(['default', 'sm']);
    unsubscribe!();
    content.remove();
    await vi.waitFor(() => expect(content.classList.contains('px-4')).toBe(false));
    ctx.api.setProps('card', { size: 'default' });
    await Promise.resolve();
    expect(sizes).toEqual(['default', 'sm']);
    expect(content.classList.contains(regular)).toBe(false);
    root.append(content);
    await vi.waitFor(() => expect(content.classList.contains(regular)).toBe(true));
    if (family === 'shadcn') {
      ctx.api.setProps('scope', { styleProfile: 'luma' });
      await vi.waitFor(() => expect(content.classList.contains('px-6')).toBe(true));
    }
    await rendered.destroy();
    expect(content.isConnected).toBe(false);
    expect(root.isConnected).toBe(false);
  }
);

it.each([true, false])('嵌套的 Card 和 Input 继承同一主题，含 Adapter Field=%s', async (mixed) => {
  if (mixed) await loadPrototypes(['shadcn-style-scope', 'shadcn-card-root', 'shadcn-field-root']);
  const host = document.createElement('div');
  document.body.append(host);
  let ctx!: DemoSetupContext;
  const view = await renderDemo({
    runtime: 'wc',
    host,
    demo: {
      type: 'demo',
      root: {
        kind: 'proto',
        prototypeId: 'shadcn-style-scope',
        ref: 'outer',
        props: { styleProfile: 'rhea' },
        children: [
          {
            kind: 'proto',
            prototypeId: 'shadcn-style-scope',
            ref: 'inner',
            children: [
              {
                kind: 'proto',
                prototypeId: 'shadcn-card-root',
                ref: 'card',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'shadcn-card-content',
                    ref: 'content',
                    children: [
                      { kind: 'proto', prototypeId: 'shadcn-input-root', ref: 'input' },
                      ...(mixed
                        ? [{ kind: 'proto' as const, prototypeId: 'shadcn-field-root' }]
                        : []),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      setup(context) {
        ctx = context;
      },
    },
  });
  views.push(view);
  const content = ctx.refs.content!;
  expect(ctx.refs.card instanceof ShadcnCardRoot).toBe(!mixed);
  const input = ctx.refs.input!;
  const editor = input.querySelector('input');
  expect(editor).toBeTruthy();
  await vi.waitFor(() => expect(content.classList.contains('px-5')).toBe(true));
  ctx.api.setProps('outer', { styleProfile: 'luma' });
  await vi.waitFor(() => expect(content.classList.contains('px-6')).toBe(true));
  ctx.api.setProps('inner', { styleProfile: 'rhea' });
  await vi.waitFor(() => expect(content.classList.contains('px-5')).toBe(true));
  ctx.api.setProps('card', { size: 'sm' });
  await vi.waitFor(() => expect(content.classList.contains('px-4')).toBe(true));
  expect(ctx.refs.input).toBe(input);
  expect(input.querySelector('input')).toBe(editor);
  expect(input.isConnected).toBe(true);
});

it.each([drawerDemo, drawerScrollDemo, drawerSnapDemo])(
  'public Drawer demo %# retains one physical surface and Root open/close signals',
  async (demo) => {
    vi.stubGlobal('CSS', { supports: () => true });
    const commands = await import('../../content/docs/drawer-command-buttons.shared');
    for (const command of Object.values(commands)) registerPrototype(command.name, command);
    registerPrototype(styleScope.name, styleScope);
    registerPrototype(shadcnButton.name, shadcnButton);
    registerPrototype(minusIcon.name, minusIcon);
    registerPrototype(plusIcon.name, plusIcon);
    for (const value of Object.values(drawer)) {
      if (value && typeof value === 'object' && 'name' in value)
        registerPrototype(value.name, value as any);
    }
    const host = document.createElement('div');
    document.body.append(host);
    const view = await renderDemo({ host, runtime: 'wc', demo });
    views.push(view);
    const root = host.querySelector('wc-shadcn-drawer-root')!;
    const events: unknown[] = [];
    root.addEventListener('openChange', (event) => events.push((event as CustomEvent).detail));
    const triggerOwner = host.querySelector<HTMLElement>('[data-demo-ref="trigger"]')!;
    const trigger = host.querySelector<HTMLElement>('[data-demo-ref="trigger-action"]')!;
    // Drawer requests and Button activation share one explicit carrier;
    // the ref anchor is an authored neutral box, not a second command owner.
    expect(triggerOwner.hasAttribute('role')).toBe(false);
    expect(triggerOwner.tabIndex).toBeLessThan(0);
    expect(trigger.getAttribute('role')).toBe('button');
    expect(trigger.tabIndex).toBe(0);
    trigger.click();
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(events).toMatchObject([{ open: true }]);
    expect(
      (root as HTMLElement & { getExposes(): { open: { get(): boolean } } }).getExposes().open.get()
    ).toBe(true);
    expect(host.querySelector('[data-demo-ref="trigger-action"]')).toBe(trigger);
    await expect
      .poll(
        () => document.querySelector<HTMLElement>('[data-demo-ref="close-action"]')?.isConnected
      )
      .toBe(true);
    document.querySelector<HTMLElement>('[data-demo-ref="close-action"]')!.click();
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(events).toMatchObject([{ open: true }, { open: false }]);
    expect(
      (root as HTMLElement & { getExposes(): { open: { get(): boolean } } }).getExposes().open.get()
    ).toBe(false);
    expect(host.querySelector('[data-demo-ref="trigger-action"]')).toBe(trigger);
  }
);
