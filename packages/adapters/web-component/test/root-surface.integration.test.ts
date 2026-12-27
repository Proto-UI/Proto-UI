import { describe, expect, it, vi } from 'vitest';
import {
  definePrototype,
  asAccessible,
  asFocusable,
  asTrigger,
  tw,
} from '@proto.ui/core/authoring';
import { getActiveAsHookContext } from '@proto.ui/core/internal';
import type { ExposeStatePort, ExposeStateExternalHandle } from '@proto.ui/module-expose-state';
import type { ExposeStateWebPort } from '@proto.ui/module-expose-state-web';
import { renderProtoShadowSplitStyleArtifact } from '../../../cli/src/services/proto-style-css';
import { AdaptToWebComponent, setElementProps } from '../src';
import { isWebComponentPortaled } from '../src/portal-mount';

const split = {
  mode: 'open',
  presentation: 'split',
  styleArtifact: renderProtoShadowSplitStyleArtifact(['p-2']),
} as const;
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
let seq = 0;
describe('explicit WC Root Surface profiles', () => {
  it.each([false, true, split])(
    'native carrier clears stale authored editors without losing its physical identity (profile %#)',
    async (shadow) => {
      const proto = definePrototype({
        name: 'native-cleanup',
        rootSurface: {
          resolution: { kind: 'declared', tag: 'input' },
          layout: { kind: 'explicit', targets: {} },
        },
        setup(def) {
          def.native.textControl({ lineMode: 'single', defaultValue: 'initial' });
          return () => null;
        },
      });
      const Element = AdaptToWebComponent(proto, { registerAs: `native-cleanup-${++seq}`, shadow });
      const host = new Element();
      const stale = document.createElement('textarea');
      stale.value = 'stale';
      host.append(stale);
      document.body.append(host);
      try {
        await flush();
        const container = host.shadowRoot ?? host;
        const input = container.querySelector<HTMLInputElement>('input')!;
        expect(stale.isConnected).toBe(false);
        expect(host.querySelector('textarea')).toBeNull();
        expect(container.querySelectorAll('input')).toHaveLength(1);
        expect(input.value).toBe('initial');
        input.value = 'dirty';
        input.dispatchEvent(new InputEvent('input', { data: 'y' }));
        setElementProps(host, {});
        await flush();
        expect(container.querySelector('input')).toBe(input);
        expect(input.value).toBe('dirty');
        expect(input.getAttribute('part')).toBe('surface');
      } finally {
        host.remove();
        await flush();
      }
    }
  );
  it.each([false, true, split])(
    'inner carrier owns capabilities and caller slots (profile %#)',
    async (shadow) => {
      let statePort!: ExposeStatePort;
      let webPort!: ExposeStateWebPort;
      let carrier!: HTMLElement;
      const proto = definePrototype({
        name: 'inner-root',
        rootSurface: {
          resolution: { kind: 'declared', tag: 'section' },
          layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
        },
        setup(def) {
          const { ports } = getActiveAsHookContext('canonical state receipt test');
          statePort = ports['expose-state'] as ExposeStatePort;
          webPort = ports['expose-state-web'] as ExposeStateWebPort;
          const count = def.state.define<number>('count', { initialize: () => 0 });
          def.expose.state('count', count);
          const a11y = asAccessible();
          a11y.role('region');
          a11y.name('Surface');
          const focus = asFocusable();
          def.expose.method('focusSelf', focus.focusSelf);
          asTrigger();
          def.rule({ when: () => true, style: tw('p-2') });
          def.event.on(
            'press.commit',
            def.action('press', (run) => {
              run.set(count, run.get(count) + 1);
            })
          );
          return (r) => r.el('div', {}, [r.el('span', {}, ['template']), r.slot()]);
        },
      });
      const Element = AdaptToWebComponent(proto, { registerAs: `explicit-root-${++seq}`, shadow });
      const host = new Element();
      const caller = document.createElement('b');
      caller.textContent = 'caller';
      host.append(caller);
      document.body.append(host);
      try {
        await flush();
        const container = host.shadowRoot ?? host;
        carrier = container.querySelector('[part="surface"]') as HTMLElement;
        expect(carrier?.localName).toBe('section');
        expect(carrier.getAttribute('data-pui-root-layout')).toBe('block');
        expect(container.querySelectorAll('[part~="surface"]').length).toBe(1);
        expect(carrier.getAttribute('role')).toBe('region');
        expect(host.getAttribute('role')).toBeNull();
        expect(carrier.tabIndex).toBe(0);
        expect(host.hasAttribute('tabindex')).toBe(false);
        expect(carrier.firstElementChild?.localName).toBe('div');
        expect(carrier.querySelector('span')?.textContent).toBe('template');
        expect(carrier.getAttribute('data-pui-style')).toContain('p-2');
        expect(host.getAttribute('data-pui-style') ?? '').not.toContain('p-2');
        expect(carrier.style.getPropertyValue('--pui-count')).toBe('0');
        expect(host.style.getPropertyValue('--pui-count')).toBe('0');
        const countSource = statePort.get('count') as ExposeStateExternalHandle<unknown>;
        expect(webPort.isCurrentCssVarProjection?.(countSource, host, '--pui-count')).toBe(true);
        expect(webPort.isCurrentCssVarProjection?.(countSource, carrier, '--pui-count')).toBe(
          false
        );
        carrier.style.setProperty('--pui-count', '99');
        expect((host.getExposes() as any).count.get()).toBe(0);
        expect(host.style.getPropertyValue('--pui-count')).toBe('0');
        if (shadow) expect(carrier.querySelector('slot')?.assignedNodes()).toEqual([caller]);
        else expect(carrier.contains(caller)).toBe(true);
        (host.getExposes() as any).focusSelf();
        await flush();
        expect(host.shadowRoot?.activeElement ?? document.activeElement).toBe(carrier);
        host.click();
        await flush();
        expect((host.getExposes() as any).count.get()).toBe(0);
        carrier.click();
        await flush();
        expect((host.getExposes() as any).count.get()).toBe(1);
        expect(host.style.getPropertyValue('--pui-count')).toBe('1');
        expect(carrier.style.getPropertyValue('--pui-count')).toBe('1');
        expect(webPort.isCurrentCssVarProjection?.(countSource, host, '--pui-count')).toBe(true);
        expect(webPort.isCurrentCssVarProjection?.(countSource, carrier, '--pui-count')).toBe(
          false
        );
        expect(container.querySelector('[part="surface"]')).toBe(carrier);
      } finally {
        host.remove();
        await flush();
      }
      expect(caller.parentNode).toBe(host);
      expect(host.style.getPropertyValue('--pui-count')).toBe('');
      // Retirement restores the caller's mirror value; it never makes that value state.
      expect(carrier.style.getPropertyValue('--pui-count')).toBe('99');
      carrier.style.removeProperty('--pui-count');
      expect(carrier.style.getPropertyValue('--pui-count')).toBe('');
      expect(webPort.isActive()).toBe(false);
      document.body.append(host);
      await flush();
      expect((host.shadowRoot ?? host).querySelectorAll('[part~="surface"]').length).toBe(1);
      const remounted = (host.shadowRoot ?? host).querySelector<HTMLElement>('[part="surface"]')!;
      expect((host.getExposes() as any).count.get()).toBe(0);
      expect(host.style.getPropertyValue('--pui-count')).toBe('0');
      expect(remounted.style.getPropertyValue('--pui-count')).toBe('0');
      const currentSource = statePort.get('count') as ExposeStateExternalHandle<unknown>;
      expect(webPort.isCurrentCssVarProjection?.(currentSource, host, '--pui-count')).toBe(true);
      expect(webPort.isCurrentCssVarProjection?.(currentSource, remounted, '--pui-count')).toBe(
        false
      );
      host.remove();
      await flush();
      expect(host.style.getPropertyValue('--pui-count')).toBe('');
      expect(remounted.style.getPropertyValue('--pui-count')).toBe('');
    }
  );
  it.each([false, true])(
    'host resolution never creates an inner surface (shadow=%s)',
    async (shadow) => {
      const proto = definePrototype({
        name: 'host-root',
        rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
        setup: () => (r) => r.el('div', {}, ['child']),
      });
      const Element = AdaptToWebComponent(proto, { registerAs: `explicit-root-${++seq}`, shadow });
      const host = new Element();
      document.body.append(host);
      try {
        await flush();
        expect(host.getAttribute('data-pui-root-layout')).toBe('contents');
        expect((host.shadowRoot ?? host).querySelector('[part]')).toBeNull();
        expect((host.shadowRoot ?? host).firstElementChild?.localName).toBe('div');
      } finally {
        host.remove();
        await flush();
      }
    }
  );
  it('refines the same authored host contract only for the governed split profile', async () => {
    const proto = definePrototype({
      name: 'refined-host',
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      setup() {
        asAccessible().role('region');
        return (r) => r.slot();
      },
    });
    for (const shadow of [false, split]) {
      const Element = AdaptToWebComponent(proto, { registerAs: `refined-host-${++seq}`, shadow });
      const host = new Element(),
        caller = document.createElement('b');
      caller.textContent = 'caller';
      host.append(caller);
      document.body.append(host);
      try {
        await flush();
        const root = shadow
          ? host.shadowRoot!.querySelector<HTMLElement>('[part="surface"]')!
          : host;
        expect(root.getAttribute('role')).toBe('region');
        expect(root.getAttribute('data-pui-root-layout')).toBe('block');
        if (shadow) {
          expect(host.hasAttribute('role')).toBe(false);
          expect(root.querySelector('slot')!.assignedNodes()).toContain(caller);
        } else expect(host.querySelector('[part="surface"]')).toBeNull();
        expect(proto.rootSurface!.resolution.kind).toBe('host');
      } finally {
        host.remove();
        await flush();
      }
    }
  });
});

it('only the governed split profile retains shell hit testing and portal placement', async () => {
  const { createWebComponentModules } = await import('../src/runtime/modules');
  const { createLogicalInstance } = await import('../src/platform/instance-tree');
  const { createHostSurfaceProjection } = await import('@proto.ui/adapter-base');
  const { HOST_ELEMENT_CAP } = await import('@proto.ui/core');
  const { OVERLAY_GLOBAL_MOUNT_CAP } = await import('@proto.ui/module-overlay');
  const proto = definePrototype({
    rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
    name: 'scope-mapping',
    setup: () => () => null,
  });
  for (const splitSurface of [false, true]) {
    const el = document.createElement('x-boundary');
    const rootSurface = document.createElement('section');
    el.append(rootSurface);
    const wiring = createWebComponentModules({
      el,
      rootSurface,
      splitSurface,
      surfaceProjection: createHostSurfaceProjection(el, rootSurface),
      instanceToken: createLogicalInstance(proto),
      router: { rootTarget: new EventTarget(), globalTarget: new EventTarget() },
      rawPropsSource: { get: () => ({}), subscribe: () => () => {} },
      effectsPort: { queueStyle: () => {}, requestFlush: () => {} },
      textControlTarget: null,
      imageViewTarget: null,
      getMeta: () => undefined,
      setExposes: () => {},
      runInCallbackScope: (fn) => fn(),
      isViewReady: () => true,
      isEntryAcquisitionReady: () => true,
      subscribeTargetReady: () => () => {},
      retryTargetReady: () => {},
    });
    const caps = (name: string) => new Map(wiring[name]!({} as never));
    expect(caps('hit-participation').get(HOST_ELEMENT_CAP)).toBe(splitSurface ? el : rootSurface);
    const overlay = caps('overlay');
    expect(overlay.get(HOST_ELEMENT_CAP)).toBe(splitSurface ? el : rootSurface);
    if (!splitSurface)
      expect(() =>
        (overlay.get(OVERLAY_GLOBAL_MOUNT_CAP) as { mount(target: HTMLElement): void }).mount(
          rootSurface
        )
      ).toThrow(/RootSurface.*governed Shadow split profile/);
  }
});

it.each([true, split])(
  'declared controls remain the single Shadow surface (profile %#)',
  async (shadow) => {
    const proto = definePrototype({
      name: 'explicit-shadow-editor',
      rootSurface: {
        resolution: { kind: 'declared', tag: 'input' },
        layout: { kind: 'explicit', targets: {} },
      },
      setup(def) {
        const a11y = asAccessible();
        a11y.name('Editor');
        const focus = asFocusable();
        def.expose.method('focusSelf', focus.focusSelf);
        def.native.textControl({ lineMode: 'single', defaultValue: 'initial' });
        return () => null;
      },
    });
    const Element = AdaptToWebComponent(proto, { registerAs: `explicit-root-${++seq}`, shadow });
    const host = new Element();
    document.body.append(host);
    try {
      await flush();
      const root = host.shadowRoot!.querySelector('[part="surface"]') as HTMLInputElement;
      expect(root.localName).toBe('input');
      expect(root.value).toBe('initial');
      expect(host.shadowRoot!.querySelectorAll('input')).toHaveLength(1);
      expect(root.getAttribute('aria-label')).toBe('Editor');
      expect(host.getAttribute('aria-label')).toBeNull();
      expect(host.hasAttribute('tabindex')).toBe(false);
      (host.getExposes() as any).focusSelf();
      await flush();
      expect(host.shadowRoot!.activeElement).toBe(root);
      host.update();
      await flush();
      expect(host.shadowRoot!.querySelector('[part="surface"]')).toBe(root);
      setElementProps(host, { surfaceStyle: { display: 'none', color: 'red' } });
      await flush();
      expect(root.getAttribute('data-pui-root-layout')).toBe('inline-block');
      expect(root.style.color).toBe('red');
      expect(host.style.color).toBe('');
    } finally {
      host.remove();
      await flush();
    }
  }
);

it('retains the original caller Text as the first payload through explicit view updates', async () => {
  const proto = definePrototype({
    name: 'first-text-payload',
    rootSurface: {
      resolution: { kind: 'host' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
    },
    setup(def) {
      const p = def.props.define({ label: { type: 'string', default: 'initial' } });
      const a11y = asAccessible();
      a11y.name(p.label);
      return (r) => r.el('span', {}, [r.slot()]);
    },
  });
  const Element = AdaptToWebComponent(proto, { registerAs: `first-text-${++seq}` });
  const host = new Element(),
    payload = document.createTextNode('Original caller');
  host.append(payload);
  document.body.append(host);
  try {
    await flush();
    for (const label of ['next', 'final']) {
      setElementProps(host, { label });
      await flush();
      expect(host.querySelector('span')!.firstChild).toBe(payload);
      expect(payload.data).toBe('Original caller');
      expect(host.getAttribute('aria-label')).toBe(label);
    }
  } finally {
    host.remove();
    await flush();
  }
});

it('keeps an explicit host alive when a slotted caller fails its own initial setup', async () => {
  const Host = AdaptToWebComponent(
    definePrototype({
      name: 'host-child-failure',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup(def) {
        const alive = def.state.define('alive', { initialize: () => true });
        def.expose.state('alive', alive);
        return (r) => r.slot();
      },
    }),
    { registerAs: `host-child-failure-${++seq}` }
  );
  const failure = new Error('caller setup failure');
  const Caller = AdaptToWebComponent(
    definePrototype({
      name: 'failing-caller',
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      setup() {
        throw failure;
      },
    }),
    { registerAs: `failing-caller-${++seq}` }
  );
  const host = new Host(),
    caller = new Caller();
  host.append(caller);
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    errors.push(event.error);
    event.preventDefault();
  };
  window.addEventListener('error', onError);
  try {
    try {
      document.body.append(host);
    } catch (error) {
      errors.push(error);
    }
    await flush();
    expect(errors).toContain(failure);
    expect((host.getExposes() as any).alive.get()).toBe(true);
    expect(host.firstChild).toBe(caller);
    expect(host.getAttribute('data-pui-root-layout')).toBe('contents');
  } finally {
    window.removeEventListener('error', onError);
    host.remove();
    await flush();
  }
});

it('retains one declared split Root capability owner through overlay portal relocation', async () => {
  const tokens = ['p-2', 'translate-y-px'];
  const listeners = new Set<() => void>();
  let setups = 0;
  let presses = 0;
  const proto = definePrototype({
    name: 'split-root-portal',
    rootSurface: {
      resolution: { kind: 'declared', tag: 'section' },
      layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
    },
    setup(def) {
      setups++;
      const props = def.props.define({ portal: { type: 'boolean', default: false } });
      def.view.overlay({ open: true, portal: props.portal });
      const a11y = asAccessible();
      a11y.role('dialog');
      a11y.name('Portaled Root');
      const focus = asFocusable();
      def.expose.method('focusSelf', focus.focusSelf);
      asTrigger();
      def.rule({ when: () => true, style: tw('p-2 translate-y-px') });
      def.event.on(
        'press.commit',
        def.action('press', () => {
          presses++;
        })
      );
      return (r) => r.slot();
    },
  });
  const Element = AdaptToWebComponent(proto, {
    registerAs: `split-root-portal-${++seq}`,
    shadow: {
      ...split,
      styleArtifact: renderProtoShadowSplitStyleArtifact(tokens),
      colorSchemeSource: {
        get: () => 'light',
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    },
  });
  const origin = document.createElement('article');
  const host = new Element();
  const caller = document.createElement('b');
  caller.textContent = 'caller';
  const after = document.createElement('span');
  host.append(caller);
  origin.append(host, after);
  document.body.append(origin);
  try {
    await flush();
    const shadow = host.shadowRoot!;
    const carrier = shadow.querySelector<HTMLElement>('[part="surface"]')!;
    const artifact = shadow.querySelector('style[data-pui-shadow-stylesheet]');
    const layout = shadow.querySelector('style[data-pui-root-layout-rule]');
    expect(artifact).not.toBeNull();
    expect(layout).not.toBeNull();
    expect(artifact).not.toBe(layout);
    expect(listeners.size).toBe(1);
    // Authoring discovery also visits setup; relocation must not create another owner.
    const mountedSetups = setups;
    const assertOwner = async (portal: boolean) => {
      await vi.waitFor(() => {
        expect(host.parentNode).toBe(portal ? document.body : origin);
        expect(host.hasAttribute('data-pui-portal-preparing')).toBe(false);
        expect(host.hasAttribute('data-pui-view-revealing')).toBe(false);
      });
      expect(isWebComponentPortaled(host)).toBe(portal);
      expect(setups).toBe(mountedSetups);
      expect(shadow.querySelectorAll('[part~="surface"]')).toHaveLength(1);
      expect(shadow.querySelector('[part~="surface"]')).toBe(carrier);
      expect(carrier.parentNode).toBe(shadow);
      expect(carrier.localName).toBe('section');
      expect(carrier.getAttribute('data-pui-root-layout')).toBe('block');
      expect(carrier.getAttribute('role')).toBe('dialog');
      expect(carrier.getAttribute('aria-label')).toBe('Portaled Root');
      expect(carrier.tabIndex).toBe(0);
      expect(carrier.getAttribute('data-pui-style')).toBe('p-2');
      expect(host.hasAttribute('part')).toBe(false);
      expect(host.hasAttribute('role')).toBe(false);
      expect(host.hasAttribute('aria-label')).toBe(false);
      expect(host.hasAttribute('tabindex')).toBe(false);
      expect(host.hasAttribute('data-pui-style')).toBe(false);
      // The shell keeps governed whole-Root geometry projection, not paint ownership.
      expect(host.getAttribute('data-pui-split-root-style')?.split(' ')).toEqual(tokens);
      expect(shadow.querySelectorAll('style')).toHaveLength(2);
      expect(shadow.querySelector('style[data-pui-shadow-stylesheet]')).toBe(artifact);
      expect(shadow.querySelector('style[data-pui-root-layout-rule]')).toBe(layout);
      expect(carrier.querySelector('slot')!.assignedNodes()).toEqual([caller]);
      expect(caller.parentNode).toBe(host);
      (host.getExposes() as { focusSelf(): void }).focusSelf();
      await flush();
      expect(shadow.activeElement).toBe(carrier);
      const before = presses;
      host.click();
      await flush();
      expect(presses).toBe(before);
      carrier.click();
      await flush();
      expect(presses).toBe(before + 1);
    };
    await assertOwner(false);
    for (const portal of [true, false]) {
      setElementProps(host, { portal });
      await flush();
      await assertOwner(portal);
    }
    expect([...origin.children]).toEqual([host, after]);
    // Terminal removal while portaled must not restore or revive the retired owner.
    setElementProps(host, { portal: true });
    await flush();
    await assertOwner(true);
    host.remove();
    await flush();
    expect(isWebComponentPortaled(host)).toBe(false);
    expect(host.parentNode).toBeNull();
    expect([...origin.childNodes]).toEqual([after]);
    expect(shadow.childNodes).toHaveLength(0);
    expect(shadow.querySelectorAll('style')).toHaveLength(0);
    expect(carrier.isConnected).toBe(false);
    expect(listeners.size).toBe(0);
    const before = presses;
    carrier.click();
    await flush();
    expect(presses).toBe(before);
  } finally {
    host.remove();
    origin.remove();
    await flush();
  }
});
