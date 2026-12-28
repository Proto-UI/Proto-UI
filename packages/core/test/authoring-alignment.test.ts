import { describe, expect, it, vi } from 'vitest';
import { createOverlaySurface } from '../../modules/overlay/src/authoring-surface';
import type {
  OverlayTargetAlignmentBinding,
  TargetAlignmentStatus,
  AnatomyPartView,
  DefHandle,
  Prototype,
  RunHandle,
} from '@proto.ui/core';
import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asFocusScope,
  asTrigger,
  createAnatomyFamily,
  definePrototype,
  equals,
  tw,
  type Definition,
  type DismissReason,
  type PointerFacts,
  type PartRequestResult,
} from '@proto.ui/core/authoring';
import { createRendererPrimitives } from '../src/spec/template';
import { enterActiveAsHookContext, exitActiveAsHookContext } from '../src/internal';

type LifecycleBag = {
  created: Array<(run: RunHandle<any>) => void>;
  mounted: Array<(run: RunHandle<any>) => void>;
  unmounted: Array<(run: RunHandle<any>) => void>;
  beforeDispose: Array<(run: RunHandle<any>) => void>;
};

/** The overlay module runs the layer; here only its handle is replaced. */
const overlayFacade = (overlay: object) => ({
  createLayer: (host: object) =>
    createOverlaySurface({
      ...host,
      overlay,
      port: {
        setViewActive: () => undefined,
        markPresenceBound: () => undefined,
        reconcileViewResourcesAfterCallback: () => undefined,
      },
    } as never),
});

function createTestHarness(options?: {
  rawProps?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  facades?: Record<string, unknown>;
  anatomyParts?: Record<string, readonly AnatomyPartView[]>;
  anatomySelfIndex?: number;
  emit?: (name: string) => void;
}) {
  const lifecycle: LifecycleBag = {
    created: [],
    mounted: [],
    unmounted: [],
    beforeDispose: [],
  };
  const exposes = new Map<string, unknown>();
  const events = new Map<string, Array<(run: RunHandle<any>, ev: unknown) => void>>();
  const globalEvents = new Map<string, Array<(run: RunHandle<any>, ev: unknown) => void>>();
  const claims: Array<{ family: unknown; decl: unknown }> = [];
  const partSubscribers = new Map<
    string,
    Array<(run: RunHandle<any>, parts: readonly AnatomyPartView[]) => void>
  >();
  const rules: Array<{ spec: unknown }> = [];
  const materialSlots: unknown[] = [];
  const presentChanges: boolean[] = [];
  let updates = 0;

  const states = new Map<string, { value: unknown; set: (v: unknown) => void }>();

  const def = {
    lifecycle: {
      onCreated: (cb: (run: RunHandle<any>) => void) => lifecycle.created.push(cb),
      onMounted: (cb: (run: RunHandle<any>) => void) => lifecycle.mounted.push(cb),
      onUpdated: () => undefined,
      onUnmounted: (cb: (run: RunHandle<any>) => void) => lifecycle.unmounted.push(cb),
      onBeforeDispose: (cb: (run: RunHandle<any>) => void) => lifecycle.beforeDispose.push(cb),
    },
    props: {
      define: () => undefined,
      setDefaults: () => undefined,
      watch: () => () => undefined,
      watchAll: () => () => undefined,
      watchRaw: () => () => undefined,
      watchRawAll: () => () => undefined,
    },
    state: {
      bool: (name: string, initial: boolean) => {
        const entry: { value: unknown; set: (next: unknown) => void } = {
          value: initial,
          set(next: unknown) {
            entry.value = next;
          },
        };
        states.set(name, entry);
        return {
          get: () => entry.value,
          set: (v: boolean) => entry.set(v),
          setDefault: () => undefined,
          watch: () => () => undefined,
        };
      },
      string: (name: string, initial: string) => {
        const entry: { value: unknown; set: (next: unknown) => void } = {
          value: initial,
          set(next: unknown) {
            entry.value = next;
          },
        };
        states.set(name, entry);
        return {
          get: () => entry.value,
          set: (v: string) => entry.set(v),
          setDefault: () => undefined,
          watch: () => () => undefined,
        };
      },
    },
    feedback: {
      material: {
        declare: (slot: unknown) => {
          materialSlots.push(slot);
          return () => undefined;
        },
        use: () => () => undefined,
      },
      style: {
        use: () => () => undefined,
      },
    },
    rule: (spec: unknown) => {
      rules.push({ spec });
      return { id: rules.length, dispose: () => undefined };
    },
    expose: Object.assign(() => undefined, {
      event: (key: string) => exposes.set(`event:${key}`, true),
      state: (key: string, handle: unknown) => exposes.set(key, handle),
      value: (key: string, val: unknown) => exposes.set(key, val),
      method: (key: string, fn: unknown) => exposes.set(key, fn),
    }),
    event: {
      on: (type: string, cb: (run: RunHandle<any>, ev: unknown) => void) => {
        const list = events.get(type) ?? [];
        list.push(cb);
        events.set(type, list);
        return {} as never;
      },
      off: () => undefined,
      onGlobal: (type: string, cb: (run: RunHandle<any>, ev: unknown) => void) => {
        const list = globalEvents.get(type) ?? [];
        list.push(cb);
        globalEvents.set(type, list);
        return {} as never;
      },
    },
    context: {
      provide: () => undefined,
      subscribe: () => () => undefined,
      trySubscribe: () => () => undefined,
      trySubscribeAncestor: () => () => undefined,
    },
    anatomy: {
      claim: (family: unknown, decl: unknown) => claims.push({ family, decl }),
      subscribeParts: (
        _family: unknown,
        role: string,
        cb: (run: RunHandle<any>, parts: readonly AnatomyPartView[]) => void
      ) => {
        const list = partSubscribers.get(role) ?? [];
        list.push(cb);
        partSubscribers.set(role, list);
        return () => {
          const idx = list.indexOf(cb);
          if (idx >= 0) list.splice(idx, 1);
        };
      },
    },
  } as unknown as DefHandle<any>;

  const run = {
    update: () => {
      updates += 1;
    },
    lifecycle: {
      setPresent: (present: boolean) => presentChanges.push(present),
      captureViewOperation: () => null,
    },
    meta: {
      get: (key: string) => options?.meta?.[key],
    },
    props: {
      get: () => options?.rawProps ?? {},
      getRaw: () => options?.rawProps ?? {},
      isProvided: (key: string) => Object.hasOwn(options?.rawProps ?? {}, key),
    },
    context: {
      read: () => ({}),
      tryRead: () => null,
      tryReadAncestor: () => null,
      update: () => undefined,
      tryUpdate: () => false,
    },
    expose: {
      emit: options?.emit ?? (() => undefined),
    },
    feedback: {
      presence: {},
      style: { patch: () => undefined, suppress: () => undefined, clearPatch: () => undefined },
    },
    anatomy: {
      has: () => false,
      parts: () => [],
      partsOf: (_family: unknown, role: string) => options?.anatomyParts?.[role] ?? [],
      descendantsOf: () => [],
      order: {
        version: () => 1,
        parts: () => [],
        partsOf: (_family: unknown, role: string) => options?.anatomyParts?.[role] ?? [],
        indexOfSelf: () => options?.anatomySelfIndex ?? 0,
        prevOfSelf: () => null,
        nextOfSelf: () => null,
      },
    },
  } as unknown as RunHandle<any>;

  function mount(proto: Prototype, confirm = true) {
    enterActiveAsHookContext({
      def,
      rt: {} as never,
      facades: options?.facades ?? {},
      ports: {},
    });
    let renderFn: ReturnType<Prototype['setup']>;
    try {
      renderFn = proto.setup(def);
    } finally {
      exitActiveAsHookContext();
    }
    for (const cb of lifecycle.created) cb(run);
    if (confirm) for (const cb of lifecycle.mounted) cb(run);
    const prims = createRendererPrimitives();
    return {
      render: () =>
        renderFn?.({
          ...prims,
          read: { props: run.props, context: run.context, anatomy: run.anatomy },
        }),
      unmount: () => lifecycle.unmounted.forEach((cb) => cb(run)),
      remount: () => lifecycle.mounted.forEach((cb) => cb(run)),
      dispose: () => {
        for (const cb of lifecycle.unmounted) cb(run);
        for (const cb of lifecycle.beforeDispose) cb(run);
      },
    };
  }

  return {
    mount,
    exposes,
    events,
    globalEvents,
    claims,
    partSubscribers,
    rules,
    states,
    materialSlots,
    presentChanges,
    run,
    get updates() {
      return updates;
    },
  };
}

describe('BF-1 minimal repros: Authoring Runtime alignment with 0.4 contract', () => {
  it('createAnatomyFamily, def.anatomy.claim/subscribeParts, and run.anatomy.order', () => {
    const family = createAnatomyFamily('tabs', {
      roles: {
        root: {},
        item: {
          states: { selected: 'boolean', label: 'string' },
          actions: { select: ['string'] },
          focusSelf: true,
        },
      },
    });
    const other = createAnatomyFamily('tabs', {
      roles: {
        root: {},
        item: {
          states: { selected: 'boolean', label: 'string' },
          actions: { select: ['string'] },
          focusSelf: true,
        },
      },
    });
    expect(equals(family, family)).toBe(true);
    expect(equals(family, other)).toBe(false);
    expect(equals({ ...family }, { ...family })).toBe(true);
    expect(() => createAnatomyFamily('', { roles: { root: {} } })).toThrow(TypeError);
    expect(() => createAnatomyFamily('bad', { roles: {} as never })).toThrow(TypeError);

    const trace: unknown[] = [];
    const makePart = (label: string, selected: boolean): AnatomyPartView => ({
      role: 'item',
      hasExpose: () => true,
      hasHook: () => false,
      getExpose(key) {
        if (key === 'selected') return { get: () => selected };
        if (key === 'label') return { get: () => label };
        if (key === 'select') return (next: string) => trace.push(['call', label, next]);
        if (key === 'focusSelf') return (opts?: unknown) => trace.push(['focus', label, opts]);
        return null;
      },
    });
    let idReads = 0;
    const parts = [
      makePart('alpha', false),
      {
        ...makePart('beta', true),
        get id() {
          idReads++;
          return 'beta-id';
        },
      },
    ];
    const harness = createTestHarness({
      anatomyParts: { item: parts },
      anatomySelfIndex: 1,
    });

    let cancelAfterSetup: (() => void) | undefined;
    const proto = definePrototype({
      name: 'anatomy-repro',
      setup(def) {
        def.anatomy.claim(family, { role: 'item' });
        const count = def.state.define<number>('count', { initialize: () => 0 });
        cancelAfterSetup = def.anatomy.subscribeParts(family, 'item', (run, ordered) => {
          run.set(count, ordered.length);
          trace.push(['sub', ordered.length, ordered.indexOfState('selected', true)]);
        });
        const inspect = def.action('inspect', (run) => {
          const ordered = run.anatomy.order.partsOf(family, 'item');
          const active = ordered.where('selected', true);
          const inState = ordered.whereIn('label', ['alpha', 'gamma']);
          const none = ordered.whereIn('label', []);
          const matching = active.whereIn('label', ['beta']);
          expect(matching.values('label')).toEqual(['beta']);
          expect(idReads).toBe(0);
          expect(matching.at(0).id()).toBe('beta-id');
          expect(matching.at(0)).toBe(matching.at(0));
          expect(ordered.indexOfId('beta-id')).toBe(1);
          trace.push([
            'order',
            ordered.length,
            ordered.indexOfState('selected', true),
            active.length,
            active.at(0).get('label'),
            inState.length,
            inState.at(0).get('label'),
            none.length,
            run.anatomy.order.indexOfSelf(family),
          ]);
          active.at(0).call('select', 'gamma');
          active.at(0).focusSelf({ reason: 'keyboard' });
          trace.push(['before-commit']);
        });
        def.expose.state('count', count);
        def.expose.action('inspect', inspect);
        return (r) => r.el('div');
      },
    });

    const mounted = harness.mount(proto);
    expect(harness.claims).toHaveLength(1);
    expect(() => cancelAfterSetup?.()).toThrow(/requires setup/);

    (harness.exposes.get('inspect') as () => void)();
    expect(trace).toEqual([
      ['order', 2, 1, 1, 'beta', 1, 'alpha', 0, 1],
      ['before-commit'],
      ['call', 'beta', 'gamma'],
      ['focus', 'beta', { reason: 'keyboard' }],
    ]);

    for (const cb of harness.partSubscribers.get('item') ?? []) cb(harness.run, parts);
    expect((harness.exposes.get('count') as { get(): number }).get()).toBe(2);
    expect(trace.at(-1)).toEqual(['sub', 2, 1]);
    mounted.dispose();
  });

  it('delivers mount once per confirmed view, never during creation or after disposal', () => {
    const trace: string[] = [];
    const harness = createTestHarness();
    const view = harness.mount(
      definePrototype({
        name: 'mount-order',
        setup(def) {
          def.lifecycle.onCreated(
            def.action('create', () => {
              trace.push('created');
            })
          );
          def.lifecycle.onMounted(
            def.action('mount', () => {
              trace.push('mounted');
            })
          );
          def.lifecycle.onUnmounted(
            def.action('end', () => {
              trace.push('end');
            })
          );
          return (r) => r.el('div');
        },
      }),
      false
    );
    expect(trace).toEqual(['created']);
    view.remount();
    view.remount();
    expect(trace).toEqual(['created', 'mounted']);
    view.unmount();
    view.remount();
    view.dispose();
    view.remount();
    expect(trace).toEqual(['created', 'mounted', 'end', 'mounted', 'end']);
  });

  it('delivers deferred focus after mount and discards the previous view’s observations', () => {
    const trace: string[] = [];
    let focusChanged!: (run: unknown, event: unknown) => void;
    const harness = createTestHarness({
      facades: {
        focus: {
          getFocusable: () => ({
            focused: {
              get: () => false,
              watch(callback: typeof focusChanged) {
                focusChanged = callback;
                return () => {};
              },
            },
            focusVisible: { get: () => false, watch: () => () => {} },
          }),
        },
      },
    });
    const view = harness.mount(
      definePrototype({
        name: 'mount-focus',
        setup(def) {
          const focus = asFocusable();
          def.observe(
            focus.focused,
            def.action('observeFocus', () => {
              trace.push('focus');
            })
          );
          def.lifecycle.onMounted(
            def.action('mount', () => {
              trace.push('mount');
            })
          );
          return (r) => r.el('button');
        },
      }),
      false
    );
    focusChanged(harness.run, { type: 'next', next: true });
    expect(trace).toEqual([]);
    view.remount();
    expect(trace).toEqual(['mount', 'focus']);
    view.unmount();
    focusChanged(harness.run, { type: 'next', next: false });
    view.unmount();
    view.remount();
    expect(trace).toEqual(['mount', 'focus', 'mount']);
    view.dispose();
  });

  it('drops remaining mount actions if the first event replaces the view', () => {
    const trace: string[] = [];
    let replace = true;
    const harness = createTestHarness({
      emit(name) {
        trace.push(name);
        if (replace) {
          replace = false;
          view.unmount();
          view.remount();
        }
      },
    });
    const view = harness.mount(
      definePrototype({
        name: 'mount-reentry',
        setup(def) {
          const start = def.expose.event<void>('start');
          def.lifecycle.onMounted(
            def.action('first', (run) => {
              run.emit(start, undefined);
            })
          );
          def.lifecycle.onMounted(
            def.action('second', () => {
              trace.push('second');
            })
          );
          return (r) => r.el('div');
        },
      }),
      false
    );
    view.remount();
    expect(trace).toEqual(['start', 'start', 'second']);
    view.dispose();
  });

  it.each(['stay', 'unmount', 'remount', 'dispose'] as const)(
    'checks the source view before each part delivery on %s',
    (mode) => {
      const family = createAnatomyFamily('delivery', {
        roles: { root: { actions: { record: ['string'] }, focusSelf: true }, item: {} },
      });
      const trace: string[] = [];
      let retire = () => {};
      const root: AnatomyPartView = {
        role: 'root',
        hasExpose: () => true,
        hasHook: () => false,
        getExpose(key) {
          if (key === 'record') return (v: string) => trace.push(v);
          if (key === 'focusSelf') return () => trace.push('focus');
          return null;
        },
      };
      const harness = createTestHarness({
        anatomyParts: { root: [root] },
        emit(name) {
          trace.push(name);
          if (name === 'detach') retire();
        },
      });
      const mounted = harness.mount(
        definePrototype({
          name: 'part-delivery',
          setup(def) {
            def.anatomy.claim(family, { role: 'item' });
            const detach = def.expose.event<void>('detach');
            const done = def.expose.event<void>('done');
            const count = def.state.define<number>('count', { initialize: () => 0 });
            def.observe(
              count,
              def.action('observe', (run) => {
                trace.push(`observed:${run.get(count)}`);
              })
            );
            def.lifecycle.onUnmounted(
              def.action('cleanup', (run) => {
                run.anatomy.order.partsOf(family, 'root').at(0).call('record', 'cleanup');
              })
            );
            def.expose.action(
              'go',
              def.action('go', (run) => {
                const part = run.anatomy.order.partsOf(family, 'root').at(0);
                run.set(count, run.get(count) + 1);
                part.call('record', 'before');
                run.emit(detach, undefined);
                part.call('record', 'after');
                part.focusSelf();
                run.emit(done, undefined);
              })
            );
            return (r) => r.el('div');
          },
        })
      );
      retire = () => {
        if (mode === 'dispose') mounted.dispose();
        if (mode === 'unmount' || mode === 'remount') mounted.unmount();
        if (mode === 'remount') mounted.remount();
      };
      const go = harness.exposes.get('go') as () => void;
      go();
      if (mode === 'dispose') {
        expect(trace).toEqual(['before', 'detach']);
        return;
      }
      if (mode === 'stay')
        expect(trace).toEqual(['before', 'detach', 'after', 'focus', 'done', 'observed:1']);
      else {
        expect(trace).toEqual(['before', 'detach', 'done', 'cleanup', 'observed:1']);
        if (mode === 'unmount') mounted.remount();
        retire = () => {};
        trace.length = 0;
        go();
        expect(trace).toEqual(['before', 'detach', 'after', 'focus', 'done', 'observed:2']);
      }
      mounted.dispose();
    }
  );

  it('uses the first exposed event when activation omits the explicit press route', () => {
    const routes: unknown[] = [];
    const harness = createTestHarness({
      facades: { a11y: { action: (_key: string, route: unknown) => routes.push(route) } },
    });
    const mounted = harness.mount(
      definePrototype({
        name: 'implicit-route',
        setup(def) {
          const accessible = asAccessible();
          def.expose.event<void>('first');
          def.expose.event<void>('second');
          accessible.action(
            'activate',
            def.action('activate', () => {})
          );
          return (r) => r.el('div');
        },
      })
    );
    expect(routes).toEqual([{ event: 'first' }]);
    mounted.dispose();
  });

  it('requires a local activation connection with the same handle and adds no listener', () => {
    const routes: unknown[] = [];
    const harness = createTestHarness({
      facades: { a11y: { action: (_key: string, route: unknown) => routes.push(route) } },
    });
    const mounted = harness.mount(
      definePrototype({
        name: 'local-route',
        setup(def) {
          const accessible = asAccessible();
          const activate = def.action('activate', () => {});
          const other = def.action('other', () => {});
          const route = { event: 'press.commit' } as const;
          expect(() => accessible.action('activate', activate, route)).toThrow(/matching local/);
          def.event.on('press.commit', activate);
          expect(() => accessible.action('activate', other, route)).toThrow(/matching local/);
          accessible.action('activate', activate, route);
          return (r) => r.el('div');
        },
      })
    );
    expect(routes).toEqual([{ event: 'press.commit' }]);
    expect(harness.events.get('press.commit')).toHaveLength(1);
    mounted.dispose();
  });

  it.each([true, false])(
    'scopes alignment to the current action and view (host support %s)',
    (supported) => {
      const family = createAnatomyFamily('geometry', { roles: { root: {}, part: {} } });
      const foreign = createAnatomyFamily('other', { roles: { root: {}, part: {} } });
      const row: AnatomyPartView = {
        role: 'part',
        hasExpose: () => false,
        hasHook: () => false,
        getExpose: () => null,
      };
      const bindings: (OverlayTargetAlignmentBinding | null)[] = [];
      const reports: TargetAlignmentStatus[] = [];
      const harness = createTestHarness({
        anatomyParts: { part: [row] },
        facades: {
          overlay: overlayFacade({
            configure: vi.fn(),
            updatePosition: vi.fn(),
            openOverlay: vi.fn(),
            close: vi.fn(),
            ...(supported && {
              registerTargetAlignment(binding: OverlayTargetAlignmentBinding | null) {
                bindings.push(binding);
                binding?.onAlignment({ status: 'pending-target', reason: 'missing-target' });
              },
            }),
          }),
        },
      });
      let retired: import('@proto.ui/core/authoring').PartView<{}>;
      const mounted = harness.mount(
        definePrototype({
          name: 'geometry-owner',
          setup(def) {
            def.anatomy.claim(family, { role: 'root' });
            def.anatomy.claim(foreign, { role: 'root' });
            def.view.overlay({ open: true, family });
            def.view.positioning({
              targetAlignment: def.action<[TargetAlignmentStatus], void>(
                'report',
                (run, status) => {
                  reports.push(status);
                  if (status.status === 'applied') run.targetAlignment(null);
                }
              ),
            });
            def.expose.action(
              'send',
              def.action('send', (run, mode: string) => {
                const parts = run.anatomy.order.partsOf(
                  mode === 'foreign' ? foreign : family,
                  'part'
                );
                const part = mode === 'retired' ? retired : parts.at(0);
                retired = part;
                const request = {
                  surface: mode === 'forged' ? { ...part } : part,
                  scrollport: part,
                  blockReference: part,
                  inlineReference: part,
                  blockTarget: part,
                  inlineTarget: part,
                  atStart: true,
                  atEnd: true,
                  constraints: {
                    boundary: 'layout-viewport' as const,
                    margin: 4,
                    minimumTargetSpanCount: 1,
                    inlineOverflow: 'preserve-start' as const,
                    expandOnScroll: true,
                  },
                  sizeMatch: { reference: part, targets: parts },
                };
                run.targetAlignment(request);
                request.constraints.margin = 42;
                if (mode === 'withdraw') run.targetAlignment(null);
                if (mode === 'abort') throw new Error('rollback');
              })
            );
            return (v) => v.el('div');
          },
        })
      );
      const send = harness.exposes.get('send') as (mode: string) => void;
      send('withdraw');
      expect(reports).toEqual([]);
      send('first');
      if (!supported) {
        expect(reports).toEqual([{ status: 'unavailable', reason: 'unsupported-host' }]);
        mounted.dispose();
        return;
      }
      expect(reports).toEqual([{ status: 'pending-target', reason: 'missing-target' }]);
      const first = bindings.at(-1)!;
      expect(first.constraints.margin).toBe(4);
      expect(first.sizeMatch?.targets[0]).toBe(row);
      for (const mode of ['retired', 'foreign', 'forged', 'abort'])
        expect(() => send(mode)).toThrow();
      expect(bindings.at(-1)).toBe(first);
      send('replace');
      const next = bindings.at(-1)!;
      first.onAlignment({ status: 'applied' });
      expect(reports).toHaveLength(2);
      next.onAlignment({ status: 'applied' });
      expect(bindings.at(-1)).toBeNull();
      next.onAlignment({ status: 'applied' });
      expect(reports).toHaveLength(3);
      send('renew');
      const prior = bindings.at(-1)!;
      mounted.unmount();
      send('detached');
      expect(bindings.at(-1)).toBeNull();
      prior.onAlignment({ status: 'applied' });
      mounted.remount();
      prior.onAlignment({ status: 'applied' });
      expect(reports).toHaveLength(4);
      send('fresh');
      bindings.at(-1)!.onAlignment({ status: 'applied' });
      expect(reports).toHaveLength(6);
      mounted.dispose();
    }
  );

  it('asFocusable and def.expose.method bridge focus facts, disabled sync, and focusSelf', () => {
    expect(() => asFocusable()).toThrow(/requires setup/);

    let focusedVal = false;
    let visibleVal = false;
    let focusedWatch: ((run: any, ev: any) => void) | undefined;
    const focusSelfCalls: unknown[] = [];
    const disabledCalls: boolean[] = [];

    const harness = createTestHarness({
      rawProps: { disabled: true },
      facades: {
        focus: {
          getFocusable: () => ({
            focused: {
              get: () => focusedVal,
              watch: (cb: any) => {
                focusedWatch = cb;
                return () => undefined;
              },
            },
            focusVisible: {
              get: () => visibleVal,
              watch: () => () => undefined,
            },
            focusSelf: (opts?: unknown) => focusSelfCalls.push(opts),
            setDisabled: (val: boolean) => disabledCalls.push(val),
          }),
        },
      },
    });

    const proto = definePrototype({
      name: 'focus-repro',
      setup(def) {
        const props = def.props.define({ disabled: { type: 'boolean', default: false } });
        const focus = asFocusable();
        const again = asFocusable();
        expect(again).toBe(focus);
        focus.configure({ disabled: props.disabled });
        def.expose.state('focused', focus.focused);
        def.expose.method('focusSelf', focus.focusSelf);
        expect(() => def.expose.method('other', focus.focusSelf)).toThrow(/already exposed/);
        expect(() => def.expose.method('bad', props.disabled as never)).toThrow(TypeError);
        return (r) => r.el('button', { tabIndex: 0, disabled: r.get(props.disabled) });
      },
    });

    const mounted = harness.mount(proto);
    expect(disabledCalls).toEqual([true]);
    expect((harness.exposes.get('focused') as { get(): boolean }).get()).toBe(false);
    (harness.exposes.get('focusSelf') as (opts?: unknown) => void)({ preventScroll: true });
    expect(focusSelfCalls).toEqual([{ preventScroll: true }]);

    focusedVal = true;
    focusedWatch?.(harness.run, { type: 'next', next: true, prev: false });
    expect((harness.exposes.get('focused') as { get(): boolean }).get()).toBe(true);
    mounted.dispose();
  });

  it('keeps static focus options separate from owned values until publication', () => {
    for (const controlled of [false, true]) {
      const entry = { configure: vi.fn(), setDisabled: vi.fn() };
      const roving = { configure: vi.fn(), setOrientation: vi.fn(), setLoop: vi.fn() };
      const harness = createTestHarness({
        facades: {
          focus: { getEntry: () => entry, getRoving: () => roving },
        },
      });
      const mounted = harness.mount(
        definePrototype({
          name: 'focus-options',
          setup(def) {
            const toggle = def.state.define<boolean>('toggle', { initialize: () => false });
            const orientation = def.state.define<'horizontal'>('orientation', {
              initialize: () => 'horizontal',
            });
            def.view.focusEntry({ strategy: 'self', disabled: controlled ? toggle : false });
            def.view.focusRoving({
              navigation: 'arrow',
              selectOnFocus: false,
              loop: controlled ? toggle : false,
              orientation: controlled ? orientation : 'horizontal',
            });
            return (r) => r.el('div');
          },
        })
      );
      expect(entry.configure.mock.calls).toEqual([[{ strategy: 'self', disabled: controlled }]]);
      expect(entry.setDisabled.mock.calls).toEqual([[false]]);
      expect(roving.configure.mock.calls).toEqual([
        [
          {
            navigation: 'arrow',
            selectOnFocus: false,
            ...(controlled ? {} : { loop: false, orientation: 'horizontal' }),
          },
        ],
      ]);
      expect(roving.setOrientation.mock.calls).toEqual(controlled ? [['horizontal']] : []);
      expect(roving.setLoop.mock.calls).toEqual(controlled ? [[false]] : []);
      mounted.dispose();
    }
  });

  it('标签配对只接受已声明的本族角色，并把同一配对交给模块', () => {
    const family = createAnatomyFamily('fields', { roles: { root: {}, label: {}, control: {} } });
    const pair = { family, labelRole: 'label', targetRole: 'control' } as const;
    const options = { naming: false, activation: true };
    const received: unknown[] = [];
    const harness = createTestHarness({
      facades: {
        'control-label': {
          label: (value: unknown) => {
            received.push(value);
            return { sync: () => {} };
          },
          target: (_action: unknown, value: unknown) => {
            received.push(value);
          },
        },
      },
    });
    const label = definePrototype({
      name: 'paired-label',
      setup(def) {
        const control = asControlLabel();
        expect(() => control.label(options, pair)).toThrow(/matching anatomy claim/);
        def.anatomy.claim(family, { role: 'label' });
        expect(() => control.label(options, { ...pair, targetRole: 'label' })).toThrow(
          /distinct roles/
        );
        expect(() => control.label(options, { ...pair, extra: true } as typeof pair)).toThrow(
          /distinct roles/
        );
        expect(() =>
          control.target(
            def.action('activate', () => {}),
            pair
          )
        ).toThrow(/matching anatomy claim/);
        control.label(options, pair);
        return (r) => r.el('div');
      },
    });
    const target = definePrototype({
      name: 'paired-control',
      setup(def) {
        def.anatomy.claim(family, { role: 'control' });
        asControlLabel().target(
          def.action('activate', () => {}),
          pair
        );
        return (r) => r.el('div');
      },
    });
    harness.mount(label).dispose();
    harness.mount(target).dispose();
    expect(received).toEqual([pair, pair]);
  });

  it('asAccessible, asTrigger, asControlLabel, and asFocusScope bridge cleanly to runtime facades', () => {
    expect(() => asAccessible()).toThrow(/requires setup/);
    expect(() => asTrigger()).toThrow(/requires setup/);
    expect(() => asControlLabel()).toThrow(/requires setup/);
    expect(() => asFocusScope({})).toThrow(/requires setup/);

    const calls: unknown[] = [];
    let labelTargetCallback: (() => void) | undefined;
    const harness = createTestHarness({
      rawProps: { keys: ['a', 'b'] },
      facades: {
        a11y: {
          role: (r: string) => calls.push(['a11y.role', r]),
          nameFromContent: () => calls.push(['a11y.nameFromContent']),
          name: (v: unknown) => calls.push(['a11y.name', typeof v]),
          state: (k: string) => calls.push(['a11y.state', k]),
          action: (k: string) => calls.push(['a11y.action', k]),
        },
        'as-trigger': {
          apply: () => calls.push(['trigger.apply']),
        },
        'control-label': {
          label: () => ({
            sync: (opts: unknown) => calls.push(['controlLabel.label.sync', opts]),
          }),
          target: (cb: () => void) => {
            labelTargetCallback = cb;
            calls.push(['controlLabel.target']);
          },
        },
        overlay: overlayFacade({}),
        focus: {
          getScope: () => ({
            configure: (cfg: unknown) => calls.push(['focusScope.configure', cfg]),
          }),
        },
      },
    });

    let activated = 0;
    const proto = definePrototype({
      name: 'traits-repro',
      setup(def) {
        const pressed = def.state.define<boolean>('pressed', { initialize: () => true });
        const activate = def.action('activate', () => {
          activated += 1;
        });
        const a11y = asAccessible();
        expect(asAccessible()).toBe(a11y);
        a11y.role('button');
        a11y.nameFromContent();
        a11y.state('pressed', pressed);
        a11y.action('activate', activate);
        asTrigger();
        asTrigger(); // idempotent
        const cl = asControlLabel();
        expect(asControlLabel()).toBe(cl);
        cl.label({ naming: true, activation: true });
        cl.target(activate);
        asFocusScope({ entry: 'first', restore: 'trigger', trap: true, loop: true });
        expect(() => def.view.focusScope({ trap: false })).toThrow(/duplicate capability/);
        return (r) => r.el('div');
      },
    });

    const mounted = harness.mount(proto);
    expect(calls).toContainEqual(['a11y.role', 'button']);
    expect(calls).toContainEqual(['a11y.nameFromContent']);
    expect(calls).toContainEqual(['a11y.state', 'pressed']);
    expect(calls).toContainEqual(['a11y.action', 'activate']);
    expect(calls.filter((c) => (c as string[])[0] === 'trigger.apply')).toHaveLength(1);
    expect(calls).toContainEqual(['controlLabel.label.sync', { naming: true, activation: true }]);
    expect(calls).toContainEqual([
      'focusScope.configure',
      { entry: 'first', restore: 'trigger', trap: true, loop: true },
    ]);
    labelTargetCallback?.();
    expect(activated).toBe(1);
    mounted.dispose();
  });

  it('def.meta.preference and def.rule (style + material) align with 0.4 contract', () => {
    const harness = createTestHarness({
      meta: {
        'preference.reducedMotion': 'reduce',
        'preference.contrast': 'invalid-host-value',
      },
    });

    const proto = definePrototype({
      name: 'meta-rule-repro',
      setup(def) {
        const motion = def.meta.preference('preference.reducedMotion');
        expect(def.meta.preference('preference.reducedMotion')).toBe(motion);
        const contrast = def.meta.preference('preference.contrast');
        expect(() => def.meta.preference('preference.bad' as never)).toThrow(TypeError);

        const initialMotion = def.state.define<string>('initialMotion', {
          initialize: (read) => read.get(motion),
        });
        def.expose.state('motion', motion);
        def.expose.state('contrast', contrast);
        def.expose.state('initialMotion', initialMotion);

        expect(() =>
          def.rule({
            when: () => true,
            material: { intent: 'adaptive-blur', tone: 'system' },
          })
        ).toThrow(/def\.view\.material/);

        def.view.material({ source: { kind: 'in-app-backdrop' } });
        def.rule({
          when: (read) => read.get(motion) === 'reduce',
          style: tw('motion-reduce', 'opacity-90'),
        });
        def.rule({
          when: (read) => read.get(motion) === 'no-preference',
          material: { intent: 'liquid-glass', variant: 'regular' },
        });
        return (r) => r.el('div', {}, [r.get(motion)]);
      },
    });

    const mounted = harness.mount(proto);
    expect((harness.exposes.get('motion') as { get(): string }).get()).toBe('reduce');
    expect((harness.exposes.get('contrast') as { get(): string }).get()).toBe('unknown');
    expect((harness.exposes.get('initialMotion') as { get(): string }).get()).toBe('reduce');
    expect(harness.materialSlots).toHaveLength(1);
    expect(harness.rules).toHaveLength(2);
    expect(harness.states.get('__authoring_rule_style_0')?.value).toBe(true);
    expect(harness.states.get('__authoring_rule_material_1')?.value).toBe(false);
    mounted.dispose();
  });

  it('焦点观察独立于关闭与层叠，忽略指针并在释放后停止交付', () => {
    const report = vi.fn();
    const observe = vi.fn(),
      off = vi.fn();
    let notify!: (event: { observation?: string }) => void;
    const boundary = {
      observe,
      subscribeOutside(callback: typeof notify) {
        notify = callback;
        return off;
      },
    };
    const proto = definePrototype({
      name: 'focus-observer',
      setup(def) {
        def.view.boundary({
          onFocusOutside: def.action('moved', () => {
            report();
          }),
        });
        return (r) => r.el('div', {}, []);
      },
    });
    expect(() => createTestHarness().mount(proto)).toThrow(/needs the boundary module/);
    const mounted = createTestHarness({
      facades: { boundary: { getBoundary: () => boundary } },
    }).mount(proto);
    expect(observe).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith('focus.move');
    notify({});
    notify({ observation: 'pointer.press' });
    expect(report).not.toHaveBeenCalled();
    notify({ observation: 'focus.move' });
    expect(report).toHaveBeenCalledTimes(1);
    mounted.unmount();
    notify({ observation: 'focus.move' });
    expect(report).toHaveBeenCalledTimes(1);
    mounted.remount();
    notify({ observation: 'focus.move' });
    expect(report).toHaveBeenCalledTimes(2);
    mounted.dispose();
    expect(off).toHaveBeenCalledTimes(1);
    notify({ observation: 'focus.move' });
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('refuses a layer where the host has no overlay module', () => {
    const layers: Record<string, (def: Definition) => void> = {
      overlay: (def) => def.view.overlay({ open: true }),
      positioning: (def) => def.view.positioning({ placement: 'bottom' }),
      boundary: (def) =>
        def.view.boundary({ onDismiss: def.action<[DismissReason], void>('dismiss', () => {}) }),
      focusScope: (def) => def.view.focusScope({ entry: 'first' }),
      presence: (def) => def.view.presence({ present: true, mode: 'immediate' }),
    };
    for (const [input, declare] of Object.entries(layers)) {
      const proto = definePrototype({
        name: 'no-overlay-module',
        setup(def) {
          declare(def);
          return (r) => r.slot();
        },
      });
      expect(() => createTestHarness().mount(proto)).toThrow(
        `view.${input} needs the overlay module`
      );
    }
  });

  it('def.view.* and def.native.* + renderer.nativeControl() + def.event facts/preventDefault + svg transform', () => {
    const overlayOpen = vi.fn();
    const overlayClose = vi.fn();
    let requestDismiss: ((reason: DismissReason) => void) | undefined;
    const dismissReasons: string[] = [];
    const pointerLog: unknown[] = [];

    const harness = createTestHarness({
      rawProps: { keys: ['a', 'b'] },
      facades: {
        overlay: overlayFacade({
          configure: () => undefined,
          updatePosition: () => undefined,
          setPortal: () => undefined,
          requestDismiss: (request: (reason: DismissReason) => void) => {
            requestDismiss = request;
          },
          openOverlay: overlayOpen,
          close: overlayClose,
        }),
      },
    });

    const proto = definePrototype({
      name: 'view-native-repro',
      setup(def) {
        const keys = def.props.define({ keys: { type: 'string-list' } }).keys;
        const open = def.state.define<boolean>('open', { initialize: () => true });
        const dismiss = def.action<[DismissReason], void>('dismiss', (_run, reason) => {
          dismissReasons.push(reason);
        });
        const onPointer = def.action<[PointerFacts], void>('onPointer', (_run, facts) =>
          pointerLog.push(facts)
        );
        const onAxis = def.action<[any], void>('onAxis', () => undefined);

        def.view.overlay({ open, portal: true });
        def.view.positioning({ placement: 'bottom', align: 'start', x: 10, y: 20 });
        def.view.boundary({ closeOnEscape: true, onDismiss: dismiss });
        def.view.geometry({ revision: 1 });
        def.view.axis({ mode: 'horizontal', onSample: onAxis });
        def.view.scroll({ mode: 'vertical' });
        def.view.window({ keys, itemExtent: 32 });
        def.view.presence({ present: open, mode: 'immediate' });

        const picker = def.native.filePicker({ accept: '.txt' });
        def.expose.method('reset', picker.reset);
        expect(() => def.native.imageView({ src: 'x.png' })).toThrow(/at most one native control/);

        def.event.on('pointer.down', onPointer, {
          preventDefault: (_read, facts) => facts.pointerType === 'mouse',
        });

        return (r) => r.nativeControl();
      },
    });

    const mounted = harness.mount(proto);
    expect(overlayOpen).toHaveBeenCalledWith('controlled.sync');
    expect(harness.presentChanges).toEqual([true]);
    expect(mounted.render()).toMatchObject({ type: 'input' });

    requestDismiss?.('escape');
    // An input that the prototype does not enable is not a request.
    requestDismiss?.('outside.press');
    expect(dismissReasons).toEqual(['escape']);

    const preventDefault = vi.fn();
    for (const cb of harness.events.get('pointer.down') ?? []) {
      cb(harness.run, { pointerType: 'mouse', buttons: 1, preventDefault });
    }
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(pointerLog).toEqual([{ pointerType: 'mouse', pointerButtons: 'active' }]);
    mounted.dispose();

    // Renderer nativeControl() must reject when no def.native.* was declared, and svg supports transform.
    const svgHarness = createTestHarness();
    const svgProto = definePrototype({
      name: 'svg-and-native-guard',
      setup() {
        return (r) =>
          r.svg.root(
            { viewBox: '0 0 24 24', transform: 'rotate(45)' },
            r.svg.path({ d: 'M0 0L10 10' })
          );
      },
    });
    const svgMounted = svgHarness.mount(svgProto);
    expect(svgMounted.render()).toMatchObject({
      kind: 'svg-node',
      tag: 'svg',
      props: { viewBox: '0 0 24 24', transform: 'rotate(45)' },
    });
    svgMounted.dispose();

    const noNativeHarness = createTestHarness();
    const noNativeProto = definePrototype({
      name: 'no-native-guard',
      setup() {
        return (r) => r.nativeControl();
      },
    });
    const noNativeMounted = noNativeHarness.mount(noNativeProto);
    expect(() => noNativeMounted.render()).toThrow(/requires a def\.native declaration/);
    noNativeMounted.dispose();
  });
});

it('部件请求区分 false、缺席和撤销，排队完成后仅向同代发起方回复一次', async () => {
  const family = createAnatomyFamily('replies', {
    roles: {
      root: { requests: { accept: { params: ['string'], result: 'boolean' } } },
      item: {},
    },
  });
  const trace: unknown[] = [];
  let target: unknown = (value: string) => {
    trace.push(value);
    return false;
  };
  const root: AnatomyPartView = {
    role: 'root',
    hasExpose: () => !!target,
    getExpose: () => target,
    hasHook: () => false,
  };
  let afterRequest = () => {};
  const h = createTestHarness({ anatomyParts: { root: [root] }, emit: () => afterRequest() });
  const view = h.mount(
    definePrototype({
      name: 'requesting-item',
      setup(def) {
        def.anatomy.claim(family, { role: 'item' });
        const sent = def.expose.event<void>('sent');
        const receive = def.action<[PartRequestResult<boolean>], void>('receive', (_, result) => {
          trace.push(result);
        });
        def.expose.action(
          'send',
          def.action('send', (run) => {
            const part = run.anatomy.order.partsOf(family, 'root').at(0);
            part.request('accept', receive, 'value');
            run.emit(sent, undefined);
            trace.push('staged');
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  const send = h.exposes.get('send') as () => void;
  send();
  expect(trace).toEqual(['staged', 'value', { kind: 'ok', value: false }]);
  afterRequest = () => {
    trace.push('sent');
    view.unmount();
    view.remount();
  };
  send();
  expect(trace.slice(3)).toEqual(['staged', 'value', 'sent']);
  afterRequest = () => {};
  target = null;
  send();
  expect(trace.at(-1)).toEqual({ kind: 'invalid' });
  target = () => ({ status: 'disposed' });
  send();
  expect(trace.at(-1)).toEqual({ kind: 'cancelled' });
  const pending = Promise.resolve({ status: 'committed', value: true });
  target = () => ({ status: 'queued', completion: pending });
  trace.length = 0;
  send();
  expect(trace).toEqual(['staged']);
  await pending;
  expect(trace).toEqual(['staged', { kind: 'ok', value: true }]);
  send();
  view.unmount();
  view.remount();
  await pending;
  expect(trace).toEqual(['staged', { kind: 'ok', value: true }, 'staged']);
  target = () => {
    view.unmount();
    view.remount();
    return true;
  };
  send();
  expect(trace.at(-1)).toBe('staged');
  view.dispose();
});

it('部件请求和单向调用在投递前拒绝孤立代理项，合法代理对原样送达', async () => {
  const family = createAnatomyFamily('unicode-parts', {
    roles: {
      root: {
        actions: { inspect: ['string'] },
        requests: { adopt: { params: ['string'], result: 'boolean' } },
      },
      item: {},
    },
  });
  const inspect = vi.fn();
  const adopt = vi.fn(() => true);
  const receive = vi.fn();
  const root: AnatomyPartView = {
    role: 'root',
    hasExpose: () => true,
    getExpose: (name) => (name === 'inspect' ? inspect : adopt),
    hasHook: () => false,
  };
  const h = createTestHarness({ anatomyParts: { root: [root] } });
  let text = '';
  const errors: unknown[] = [];
  const view = h.mount(
    definePrototype({
      name: 'unicode-item',
      setup(def) {
        def.anatomy.claim(family, { role: 'item' });
        const reply = def.action<[PartRequestResult<boolean>], void>('reply', (_, result) =>
          receive(result)
        );
        def.expose.action(
          'send',
          def.action('send', (run) => {
            const part = run.anatomy.order.partsOf(family, 'root').at(0);
            for (const send of [
              () => part.call('inspect', text),
              () => part.request('adopt', reply, text),
            ]) {
              try {
                send();
              } catch (error) {
                errors.push(error);
              }
            }
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  const send = h.exposes.get('send') as () => void;
  for (text of ['\uD800', '\uDC00', 'a\uD800b']) {
    send();
    await Promise.resolve();
    expect(adopt).not.toHaveBeenCalled();
    expect(inspect).not.toHaveBeenCalled();
    expect(receive).not.toHaveBeenCalled();
    expect(errors.splice(0)).toEqual([
      new TypeError('[Authoring] invalid Unicode'),
      new TypeError('[Authoring] invalid Unicode'),
    ]);
  }
  text = 'a\uD83D\uDE80b';
  send();
  expect(errors).toEqual([]);
  expect(inspect.mock.calls).toEqual([[text]]);
  expect(adopt.mock.calls).toEqual([[text]]);
  expect(receive.mock.calls).toEqual([[{ kind: 'ok', value: true }]]);
  view.dispose();
});

it('拒绝非标量请求和同名的请求与单向动作', () => {
  for (const request of [
    { params: [], result: 'object' },
    { params: ['object'], result: 'boolean' },
  ])
    expect(() =>
      createAnatomyFamily('invalid', { roles: { root: { requests: { save: request as never } } } })
    ).toThrow(TypeError);
  expect(() =>
    createAnatomyFamily('conflict', {
      roles: {
        root: { actions: { save: [] }, requests: { save: { params: [], result: 'boolean' } } },
      },
    })
  ).toThrow(TypeError);
});

it('目标排队后换代，旧请求仅回复撤销，不执行新视图的动作', async () => {
  const family = createAnatomyFamily('queued-target', {
    roles: { root: { requests: { accept: { params: [], result: 'boolean' } } }, item: {} },
  });
  const trace: unknown[] = [];
  let send: () => void;
  const target = createTestHarness({
    emit: () => {
      send();
      receiver.unmount();
      receiver.remount();
    },
  });
  const receiver = target.mount(
    definePrototype({
      name: 'request-target',
      setup(def) {
        def.anatomy.claim(family, { role: 'root' });
        const start = def.expose.event<void>('start');
        def.expose.action(
          'busy',
          def.action('busy', (run) => run.emit(start, undefined))
        );
        def.expose.action(
          'accept',
          def.action('accept', () => {
            trace.push('accept');
            return false;
          })
        );
        return (r) => r.el('div');
      },
    })
  );
  const caller = createTestHarness({
    anatomyParts: {
      root: [
        {
          role: 'root',
          hasExpose: (key) => target.exposes.has(key),
          getExpose: (key) => target.exposes.get(key),
          hasHook: () => false,
        },
      ],
    },
  });
  const source = caller.mount(
    definePrototype({
      name: 'request-source',
      setup(def) {
        def.anatomy.claim(family, { role: 'item' });
        const reply = def.action<[PartRequestResult<boolean>], void>('reply', (_, result) => {
          trace.push(result);
        });
        def.expose.action(
          'send',
          def.action('send', (run) =>
            run.anatomy.order.partsOf(family, 'root').at(0).request('accept', reply)
          )
        );
        return (r) => r.el('div');
      },
    })
  );
  send = caller.exposes.get('send') as () => void;
  (target.exposes.get('busy') as () => void)();
  await Promise.resolve();
  expect(trace).toEqual([{ kind: 'cancelled' }]);
  send();
  expect(trace).toEqual([{ kind: 'cancelled' }, 'accept', { kind: 'ok', value: false }]);
  receiver.dispose();
  source.dispose();
});
