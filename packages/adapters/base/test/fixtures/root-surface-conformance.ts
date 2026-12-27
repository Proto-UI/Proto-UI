import { expect, it } from 'vitest';
import {
  definePrototype,
  asAccessible,
  asFocusable,
  asTrigger,
  tw,
} from '@proto.ui/core/authoring';
import {
  definePrototype as legacyDefine,
  type Prototype,
  type RootSurfaceContract,
} from '@proto.ui/core';

type Mounted = {
  root(): HTMLElement;
  exposes(): any;
  update(props: Record<string, unknown>): Promise<void>;
  flush(fn?: () => void): Promise<void>;
  dispose(): Promise<void>;
};
const explicitLayout = {
  kind: 'explicit',
  targets: { react: 'block', vue3: 'block', vue2: 'block', 'web-components': 'block' },
} as const;
export function rootSurfaceConformance(
  target: string,
  mount: (proto: Prototype, options: any, props: Record<string, unknown>) => Promise<Mounted>
) {
  const carrier = (view: Mounted, surface: RootSurfaceContract) =>
    target === 'web-components' && surface.resolution.kind !== 'host'
      ? (view.root().querySelector('[part="surface"]') as HTMLElement)
      : view.root();
  it('explicit neutral roots preserve the node and the plain template wrapper; legacy unwrapping is isolated', async () => {
    for (const kind of ['host', 'materialized'] as const) {
      const surface = { resolution: { kind }, layout: { kind: 'neutral' } } as const;
      const proto = definePrototype({
        name: 'neutral-root',
        rootSurface: surface,
        setup: () => (r) => r.el('div', {}, [r.el('span', {}, ['child'])]),
      });
      const view = await mount(proto, {}, {});
      try {
        const root = carrier(view, surface);
        expect(root.getAttribute('data-pui-root-layout')).toBe('contents');
        expect(root.firstElementChild?.localName).toBe('div');
        expect(root.firstElementChild?.firstElementChild?.localName).toBe('span');
        expect(root.textContent).toBe('child');
        expect(view.root().querySelectorAll('[part="surface"]').length).toBe(
          target === 'web-components' && kind !== 'host' ? 1 : 0
        );
      } finally {
        await view.dispose();
      }
    }
    const legacy = await mount(
      definePrototype({
        name: 'legacy-root',
        setup: () => (r) => r.el('div', {}, [r.el('span', {}, ['child'])]),
      }),
      {},
      {}
    );
    try {
      expect(legacy.root().firstElementChild?.localName).toBe('span');
    } finally {
      await legacy.dispose();
    }
  });

  it.each(['host', 'materialized', 'declared'] as const)(
    'Root Surface %s solely owns focus, a11y, interaction and styles',
    async (kind) => {
      const surface: RootSurfaceContract = {
        resolution: kind === 'declared' ? { kind, tag: 'section' } : { kind },
        layout: explicitLayout,
      };
      const proto = definePrototype({
        name: `owned-root-${kind}`,
        rootSurface: surface,
        setup(def) {
          const count = def.state.define<number>('count', { initialize: () => 0 });
          def.expose.state('count', count);
          const a11y = asAccessible();
          a11y.role('region');
          a11y.name('Owner');
          const focus = asFocusable();
          def.expose.method('focusSelf', focus.focusSelf);
          asTrigger();
          def.event.on(
            'key.down',
            def.action('key', (run) => {
              run.set(count, run.get(count) + 1);
            })
          );
          def.event.on(
            'press.commit',
            def.action('press', (run) => {
              run.set(count, run.get(count) + 10);
            })
          );
          def.rule({ when: (read) => read.get(count) === 0, style: tw('p-2') });
          return (r) => r.el('div', { style: tw('template-local') }, [r.el('span', {}, ['child'])]);
        },
      });
      const view = await mount(proto, {}, {});
      try {
        await view.flush();
        const root = carrier(view, surface);
        const child = root.firstElementChild as HTMLElement;
        expect(root.localName).toBe(
          kind === 'declared'
            ? 'section'
            : target === 'web-components' && kind === 'host'
              ? view.root().localName
              : 'div'
        );
        expect(root.getAttribute('data-pui-root-layout')).toBe('block');
        expect(root.getAttribute('role')).toBe('region');
        expect(root.getAttribute('aria-label')).toBe('Owner');
        expect(root.tabIndex).toBe(0);
        expect(child.getAttribute('tabindex')).toBeNull();
        expect(child.getAttribute('role')).toBeNull();
        expect(
          child.className.includes('template-local') ||
            child.getAttribute('data-pui-style')?.includes('template-local')
        ).toBe(true);
        expect(root.className).not.toContain('template-local');
        expect(
          root.classList.contains('p-2') || root.getAttribute('data-pui-style')?.includes('p-2')
        ).toBe(true);
        await view.flush(() => view.exposes().focusSelf());
        expect(root.ownerDocument.activeElement).toBe(root);
        await view.flush(() =>
          child.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: false }))
        );
        expect(view.exposes().count.get()).toBe(0);
        await view.flush(() =>
          root.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
        );
        expect(view.exposes().count.get()).toBe(1);
        await view.flush(() => root.click());
        expect(view.exposes().count.get()).toBe(11);
        if (root !== view.root()) {
          expect(view.root().getAttribute('role')).toBeNull();
          expect(view.root().getAttribute('tabindex')).toBeNull();
          expect(view.root().classList.contains('p-2')).toBe(false);
          await view.flush(() => view.root().click());
          expect(view.exposes().count.get()).toBe(11);
        }
      } finally {
        await view.dispose();
      }
    }
  );

  it.each(['input', 'textarea'] as const)(
    'declared %s controls use the Root Surface and empty TemplateChildren',
    async (tag) => {
      const surface: RootSurfaceContract = {
        resolution: { kind: 'declared', tag },
        layout: { kind: 'explicit', targets: {} },
      };
      const proto = definePrototype({
        name: `declared-${tag}`,
        rootSurface: surface,
        setup(def) {
          const focus = asFocusable();
          def.expose.method('focusSelf', focus.focusSelf);
          def.native.textControl({
            lineMode: tag === 'input' ? 'single' : 'multiline',
            defaultValue: 'initial',
          });
          return () => null;
        },
      });
      const view = await mount(proto, {}, {});
      try {
        await view.flush();
        const root = carrier(view, surface) as HTMLInputElement;
        expect(root.localName).toBe(tag);
        expect(root.value).toBe('initial');
        expect(root.querySelector('input,textarea')).toBeNull();
        await view.flush(() => view.exposes().focusSelf());
        expect(root.ownerDocument.activeElement).toBe(root);
        if (target === 'web-components') expect(root.getAttribute('part')).toBe('surface');
      } finally {
        await view.dispose();
      }
    }
  );
  it('declared list-item carriers keep content-model layout on the root', async () => {
    const surface: RootSurfaceContract = {
      resolution: { kind: 'declared', tag: 'li' },
      contentModel: 'list-item',
      layout: { kind: 'explicit', targets: {} },
    };
    const proto = definePrototype({
      name: 'declared-list-item',
      rootSurface: surface,
      setup: () => (r) => r.el('span', {}, ['item']),
    });
    const view = await mount(proto, {}, {});
    try {
      const root = carrier(view, surface);
      expect(root.localName).toBe('li');
      expect(root.getAttribute('data-pui-root-layout')).toBe('list-item');
      expect(root.firstElementChild?.localName).toBe('span');
    } finally {
      await view.dispose();
    }
  });
  it('declared table and caption preserve native carriers and separate semantic ownership', async () => {
    const caption = definePrototype({
      name: 'declared-caption',
      rootSurface: {
        resolution: { kind: 'declared', tag: 'caption' },
        layout: { kind: 'explicit', targets: {} },
      },
      setup() {
        const a11y = asAccessible();
        a11y.role('caption');
        return (r) => r.el('span', {}, ['Table title']);
      },
    });
    const table = definePrototype({
      name: 'declared-table',
      rootSurface: {
        resolution: { kind: 'declared', tag: 'table' },
        layout: { kind: 'explicit', targets: {} },
      },
      setup() {
        const a11y = asAccessible();
        a11y.role('table');
        return (r) => r.child(caption, { key: 'caption', props: {} });
      },
    });
    const view = await mount(table, {}, {});
    try {
      await view.flush();
      const root = carrier(view, table.rootSurface!);
      expect(root.localName).toBe('table');
      expect(root.getAttribute('role')).toBe('table');
      const child = root.querySelector('caption')!;
      expect(child.getAttribute('role')).toBe('caption');
      expect(child.textContent).toBe('Table title');
      expect(child.querySelector('span')?.getAttribute('role')).toBeNull();
      expect(root.querySelectorAll('caption')).toHaveLength(1);
      if (target === 'web-components') expect(view.root().hasAttribute('role')).toBe(false);
    } finally {
      await view.dispose();
    }
  });
  it('normalizes explicit nested conditional children, numeric text and empty arrays', async () => {
    const surface = { resolution: { kind: 'host' }, layout: explicitLayout } as const;
    const proto = definePrototype({
      name: 'flat-children',
      rootSurface: surface,
      setup(def) {
        const props = def.props.define({
          visibleIcon: { type: 'boolean', default: true },
          amount: { type: 'number', default: 7 },
        });
        return (r) => [
          'start',
          [
            r.get(props.amount),
            r.get(props.visibleIcon)
              ? [
                  r.el('span', {}, ['shown']),
                  [r.svg.root({ viewBox: '0 0 1 1' }, [r.svg.path({ d: 'M0 0L1 1' })])],
                ]
              : [],
          ],
          null,
          'end',
        ];
      },
    });
    const view = await mount(proto, {}, {});
    try {
      const root = view.root();
      expect(root.textContent).toBe('start7shownend');
      expect(root.querySelectorAll('svg')).toHaveLength(1);
      await view.update({ visibleIcon: false, amount: 9 });
      expect(view.root()).toBe(root);
      expect(root.textContent).toBe('start9end');
      expect(root.querySelector('span,svg')).toBeNull();
      await view.update({ visibleIcon: true, amount: 11 });
      expect(root.textContent).toBe('start11shownend');
      expect(root.querySelectorAll('svg')).toHaveLength(1);
    } finally {
      await view.dispose();
    }
  });
  it.each(['host', 'declared'] as const)(
    'explicit %s carriers preserve one inner interaction owner for a continuous trigger group',
    async (kind) => {
      const surface: RootSurfaceContract = { resolution: { kind: 'host' }, layout: explicitLayout };
      const child = definePrototype({
        name: 'surface-child',
        rootSurface:
          kind === 'declared'
            ? { resolution: { kind: 'declared', tag: 'button' }, layout: explicitLayout }
            : surface,
        setup(def) {
          const count = def.state.define<number>('count', { initialize: () => 0 });
          asTrigger();
          asFocusable();
          asAccessible().role('button');
          def.event.on(
            'press.commit',
            def.action('press', (run) => {
              run.set(count, run.get(count) + 1);
            })
          );
          return (r) => r.el('span', {}, [String(r.get(count))]);
        },
      });
      const parent = definePrototype({
        name: 'surface-parent',
        rootSurface: surface,
        setup(def) {
          const count = def.state.define<number>('count', { initialize: () => 0 });
          def.expose.state('count', count);
          const focus = asFocusable();
          def.expose.method('focusSelf', focus.focusSelf);
          asTrigger();
          const a11y = asAccessible();
          a11y.role('button');
          a11y.name('parent');
          def.event.on(
            'press.commit',
            def.action('press', (run) => {
              run.set(count, run.get(count) + 1);
            })
          );
          return (r) => r.el('div', {}, [r.child(child, { key: 'child', props: {} })]);
        },
      });
      const view = await mount(parent, {}, {});
      try {
        await view.flush();
        const root = view.root();
        const childRoot = root.querySelector('[data-pui-root]') as HTMLElement;
        const inner =
          target === 'web-components' && kind === 'declared'
            ? (childRoot.querySelector('[part=surface]') as HTMLElement)
            : childRoot;
        expect(inner).not.toBeNull();
        expect(root.getAttribute('role')).toBeNull();
        expect(root.hasAttribute('tabindex')).toBe(false);
        expect(inner.getAttribute('role')).toBe('button');
        expect(inner.tabIndex).toBe(0);
        await view.flush(() => view.exposes().focusSelf());
        expect(document.activeElement).toBe(inner);
        await view.flush(() => inner.click());
        expect(inner.textContent).toBe('1');
        expect(view.exposes().count.get()).toBe(1);
        await view.flush(() => root.click());
        expect(inner.textContent).toBe('1');
        expect(view.exposes().count.get()).toBe(1);
      } finally {
        await view.dispose();
      }
    }
  );
  it('0.3 prototypes use the same explicit carrier without authoring-bridge shape folding', async () => {
    const surface: RootSurfaceContract = {
      resolution: { kind: 'declared', tag: 'section' },
      layout: explicitLayout,
    };
    const proto = legacyDefine({
      name: 'legacy-explicit-root',
      rootSurface: surface,
      setup(def) {
        def.feedback.style.use(tw('p-2'));
        return (r) => r.el('div', [r.el('span', 'child')]);
      },
    });
    const view = await mount(proto, {}, {});
    try {
      const root = carrier(view, surface);
      expect(root.localName).toBe('section');
      expect(root.firstElementChild?.localName).toBe('div');
      expect(root.getAttribute('data-pui-style') ?? root.className).toContain('p-2');
    } finally {
      await view.dispose();
    }
  });
  it('material/visual providers receive the resolved surface, not its template or WC shell', async () => {
    const surface: RootSurfaceContract = {
      resolution: { kind: 'materialized' },
      layout: explicitLayout,
    };
    const acquired: HTMLElement[] = [];
    const proto = definePrototype({
      name: 'material-owner',
      rootSurface: surface,
      setup(def) {
        def.view.material({ source: { kind: 'in-app-backdrop' } });
        def.rule({ when: () => true, style: tw('p-2') });
        return (r) => r.el('span', {}, ['child']);
      },
    });
    const view = await mount(
      proto,
      {
        createVisualSink: (target: HTMLElement) => {
          acquired.push(target);
          return { commit() {}, release() {} };
        },
      },
      {}
    );
    try {
      await view.flush();
      expect(acquired.length).toBeGreaterThan(0);
      expect(acquired.every((node) => node === carrier(view, surface))).toBe(true);
    } finally {
      await view.dispose();
    }
  });
}
