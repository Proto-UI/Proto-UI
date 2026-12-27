import { describe, expect, it } from 'vitest';
import type { ContextKey as HostKey, PropsBaseType } from '@proto.ui/types';
import type { DefHandle, Prototype, RunHandle } from '../src';
import {
  bindAuthoring,
  definePrototype,
  InputRejection,
  type AuthoringHost,
} from '../src/authoring';

type RawProps = Record<string, unknown>;

/**
 * Host-boundary harness for installOwner/installLifecycle. Raw and resolved props follow
 * props-kernel semantics: own undefined normalizes to null unless normalizeUndefined is false,
 * and resolved values use default/prevValid/canonical-null fallback.
 */
function mountHarness(options: {
  proto: Prototype;
  host?: AuthoringHost;
  initialRaw?: RawProps;
  normalizeUndefined?: boolean;
}) {
  const { proto, host, normalizeUndefined = true } = options;
  const lifecycle = {
    created: [] as Array<(run: RunHandle<PropsBaseType>) => void>,
    mounted: [] as Array<(run: RunHandle<PropsBaseType>) => void>,
    unmounted: [] as Array<(run: RunHandle<PropsBaseType>) => void>,
    beforeDispose: [] as Array<(run: RunHandle<PropsBaseType>) => void>,
  };
  const rawWatchers: Array<
    (run: RunHandle<PropsBaseType>, raw: Readonly<Record<string, unknown>>) => void
  > = [];
  const declaredSpecs: Record<string, Record<string, unknown>> = {};
  const contextValues = new Map<HostKey, { value: unknown }>();
  const exposedMethods = new Map<string, (...args: never[]) => unknown>();
  const prevValid: Record<string, unknown> = {};
  let rawProps: RawProps = {};
  let resolvedProps: RawProps = {};
  let updateCount = 0;

  const normalizeRaw = (input: RawProps): RawProps => {
    if (!normalizeUndefined) return input;
    const out: RawProps = {};
    for (const key of Object.keys(input)) {
      out[key] = input[key] === undefined ? null : input[key];
    }
    return out;
  };

  const computeResolved = (raw: RawProps): RawProps => {
    const out: RawProps = {};
    for (const [name, spec] of Object.entries(declaredSpecs)) {
      const present = Object.hasOwn(raw, name);
      const value = raw[name];
      const fallback = 'default' in spec ? spec.default : undefined;
      const type = spec.type;
      const validNonEmpty =
        value !== null &&
        value !== undefined &&
        (type === 'boolean'
          ? typeof value === 'boolean'
          : type === 'string'
            ? typeof value === 'string'
            : type === 'number'
              ? typeof value === 'number' && !Number.isNaN(value)
              : type === 'enum'
                ? typeof value === 'string' &&
                  Array.isArray(spec.options) &&
                  (spec.options as readonly string[]).includes(value)
                : Array.isArray(value));
      if (!present) {
        delete prevValid[name];
        out[name] = fallback !== undefined ? fallback : null;
      } else if (value === null || value === undefined || !validNonEmpty) {
        out[name] = Object.hasOwn(prevValid, name)
          ? prevValid[name]
          : fallback !== undefined
            ? fallback
            : null;
      } else {
        prevValid[name] = value;
        out[name] = value;
      }
    }
    return out;
  };

  const run = {
    props: {
      getRaw: () => rawProps,
      get: () => resolvedProps,
      isProvided: (key: string) => Object.hasOwn(rawProps, key),
    },
    update: () => {
      updateCount += 1;
    },
    expose: {
      emit: () => undefined,
    },
    context: {
      read: () => ({}),
      tryRead: () => null,
      tryReadAncestor: (key: HostKey) => contextValues.get(key) ?? null,
      update: () => undefined,
      tryUpdate: () => false,
    },
    meta: {
      get: () => undefined,
    },
  } as unknown as RunHandle<PropsBaseType>;

  const def = {
    props: {
      define: (specMap: Record<string, Record<string, unknown>>) => {
        Object.assign(declaredSpecs, specMap);
      },
      setDefaults: () => undefined,
      watch: () => () => undefined,
      watchAll: () => () => undefined,
      watchRaw: () => () => undefined,
      watchRawAll: (
        cb: (r: RunHandle<PropsBaseType>, raw: Readonly<Record<string, unknown>>) => void
      ) => {
        rawWatchers.push(cb);
        return () => undefined;
      },
    },
    expose: {
      value: () => undefined,
      method: (name: string, fn: (...args: never[]) => unknown) => {
        exposedMethods.set(name, fn);
      },
      state: () => undefined,
      event: () => undefined,
    },
    event: {
      on: () => ({}),
      onGlobal: () => ({}),
    },
    context: {
      provide: () => undefined,
      trySubscribeAncestor: () => () => undefined,
    },
    lifecycle: {
      onCreated: (cb: (r: RunHandle<PropsBaseType>) => void) => lifecycle.created.push(cb),
      onMounted: (cb: (r: RunHandle<PropsBaseType>) => void) => lifecycle.mounted.push(cb),
      onUpdated: () => undefined,
      onUnmounted: (cb: (r: RunHandle<PropsBaseType>) => void) => lifecycle.unmounted.push(cb),
      onBeforeDispose: (cb: (r: RunHandle<PropsBaseType>) => void) =>
        lifecycle.beforeDispose.push(cb),
    },
  } as unknown as DefHandle<PropsBaseType>;

  const bound = host === undefined ? proto : bindAuthoring(proto, host);
  const renderFn = bound.setup(def) as unknown as (r: unknown) => unknown;
  // Runtime hydrates props (applyRaw) after setup has registered prop specs.
  rawProps = normalizeRaw(options.initialRaw ?? {});
  resolvedProps = computeResolved(rawProps);

  return {
    mount() {
      for (const cb of lifecycle.created) cb(run);
      for (const cb of lifecycle.mounted) cb(run);
    },
    render() {
      renderFn({
        el: (tag: string, props: unknown, children: unknown) => ({ tag, props, children }),
        slot: () => ({ slot: true }),
      });
    },
    setProps(next: RawProps) {
      rawProps = normalizeRaw(next);
      resolvedProps = computeResolved(rawProps);
      for (const cb of rawWatchers) cb(run, rawProps);
    },
    setRawSnapshot(next: RawProps) {
      rawProps = next;
    },
    setResolvedSnapshot(next: RawProps) {
      resolvedProps = next;
    },
    dispose() {
      for (const cb of lifecycle.unmounted) cb(run);
      for (const cb of lifecycle.beforeDispose) cb(run);
    },
    call(name: string) {
      const fn = exposedMethods.get(name);
      if (!fn) throw new Error(`missing exposed method ${name}`);
      return fn();
    },
    get updateCount() {
      return updateCount;
    },
  };
}

describe('0.4 authoring mount-time InputRejection boundary', () => {
  it('delegates mount InputRejection to onInputRejection, initializes fallback state, and recovers on valid updates', () => {
    type View = {
      disabled: unknown;
      label: unknown;
      size: unknown;
      mirror: unknown;
      summary: unknown;
    };
    let view: View | undefined;
    const signals: unknown[] = [];
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-rejection-recovery',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
          label: { type: 'string', default: 'default-label' },
          size: { type: 'enum', options: ['sm', 'lg'], default: 'sm' },
        });
        const mirror = def.state.define('mirror', {
          initialize: (read) =>
            `${String(read.get(props.disabled))}:${String(read.get(props.label))}`,
        });
        const summary = def.derive(
          'summary',
          (read) => `${String(read.get(props.disabled))}:${String(read.get(props.label))}`
        );
        def.lifecycle.onCreated(
          def.action('created-check', (run) => {
            signals.push([run.get(props.disabled), run.get(mirror)]);
          })
        );
        def.expose.action(
          'readLabel',
          def.action('read-label', (run) => run.get(props.label))
        );
        return (r) => {
          view = {
            disabled: r.get(props.disabled),
            label: r.get(props.label),
            size: r.get(props.size),
            mirror: r.get(mirror),
            summary: r.get(summary),
          };
          return `${String(view.disabled)}|${String(view.label)}`;
        };
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { disabled: undefined, label: 'Files', size: 'sm' },
    });

    expect(() => h.mount()).not.toThrow();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);
    expect(rejections[0]!.code).toBe('invalid-host-value');
    expect(rejections[0]!.field).toBe('disabled');
    expect(rejections[0]!.message).toBe('[Authoring] disabled: expected boolean');

    // Initial fallback came from resolved defaults; valid host label was preserved.
    expect(() => h.render()).not.toThrow();
    expect(view).toEqual({
      disabled: false,
      label: 'Files',
      size: 'sm',
      mirror: 'false:Files',
      summary: 'false:Files',
    });
    // Lifecycle onCreated signals ran against a live instance with committed cells.
    expect(signals).toEqual([[false, 'false:Files']]);
    expect(h.call('readLabel')).toBe('Files');

    // Subsequent valid host props are admitted and trigger a host render update.
    const updatesBefore = h.updateCount;
    h.setProps({ disabled: true, label: 'Updated', size: 'lg' });
    h.render();
    expect(view).toEqual({
      disabled: true,
      label: 'Updated',
      size: 'lg',
      mirror: 'false:Files',
      summary: 'true:Updated',
    });
    expect(h.updateCount).toBeGreaterThan(updatesBefore);
    expect(rejections).toHaveLength(1);

    // Subsequent invalid host props still retain the last accepted snapshot.
    h.setProps({ disabled: 'not-boolean', label: 'Ignored', size: 'lg' });
    h.render();
    expect(view).toEqual({
      disabled: true,
      label: 'Updated',
      size: 'lg',
      mirror: 'false:Files',
      summary: 'true:Updated',
    });
    expect(rejections).toHaveLength(2);
    expect(rejections[1]).toBeInstanceOf(InputRejection);

    h.dispose();
    expect(h.call('readLabel')).toEqual({ status: 'disposed' });
  });

  it('gives rejected optional inputs omitted Presence and recovers defaults through snapshot and public paths', () => {
    type View = { count: unknown; note: unknown };
    let view: View | undefined;
    const observed: unknown[] = [];
    const createdReads: unknown[] = [];
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-rejection-presence-and-snapshot-fallback',
      setup(def) {
        const props = def.props.define({
          count: { type: 'number', default: 3 },
          note: { type: 'string', optional: true },
        });
        const mirror = def.state.define('mirror', {
          initialize: (read) => `${String(read.get(props.count))}:${read.get(props.note).kind}`,
        });
        def.expose.state('mirror', mirror);
        def.observe(
          props.count,
          def.action('count-changed', (run) => {
            observed.push(run.get(props.count));
          })
        );
        def.lifecycle.onCreated(
          def.action('created-check', (run) => {
            createdReads.push([run.get(props.count), run.get(mirror)]);
          })
        );
        def.expose.action(
          'readCount',
          def.action('read-count', (run) => run.get(props.count))
        );
        return (r) => {
          view = { count: r.get(props.count), note: r.get(props.note) };
          return String(r.get(mirror));
        };
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { count: 'bad-number', note: 42 },
    });

    expect(() => h.mount()).not.toThrow();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);
    expect(rejections[0]!.field).toBe('count');
    expect(rejections[0]!.message).toBe('[Authoring] count: expected number');

    expect(() => h.render()).not.toThrow();
    expect(view).toEqual({ count: 3, note: { kind: 'omitted' } });
    expect(createdReads).toEqual([[3, '3:omitted']]);
    expect(h.call('readCount')).toBe(3);

    h.setProps({ count: 7, note: 'ready' });
    h.render();
    expect(view).toEqual({ count: 7, note: { kind: 'present', value: 'ready' } });
    expect(h.call('readCount')).toBe(7);
    expect(observed).toContain(7);
    expect(rejections).toHaveLength(1);

    h.setProps({ count: 'still-bad', note: 'ignored' });
    h.render();
    expect(view).toEqual({ count: 7, note: { kind: 'present', value: 'ready' } });
    expect(rejections).toHaveLength(2);

    h.dispose();
    expect(h.call('readCount')).toEqual({ status: 'disposed' });
  });

  it('fails mount strictly with InputRejection when a no-default non-optional field has no typed fallback', () => {
    const stateReads: unknown[] = [];
    const createdReads: unknown[] = [];
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-unrecoverable-no-default-boolean',
      setup(def) {
        const props = def.props.define({
          flag: { type: 'boolean' },
          note: { type: 'string', optional: true },
        });
        def.state.define('mirror', {
          initialize: (read) => {
            const value = read.get(props.flag);
            stateReads.push(value);
            return value;
          },
        });
        def.observe(
          props.flag,
          def.action('flag-observer', () => undefined)
        );
        def.lifecycle.onCreated(
          def.action('created-read', (run) => {
            createdReads.push(run.get(props.flag));
          })
        );
        def.expose.action(
          'readFlag',
          def.action('read-flag', (run) => run.get(props.flag))
        );
        return (r) => String(r.get(props.flag));
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { flag: 'not-boolean', note: 42 },
    });

    let thrown: unknown;
    try {
      h.mount();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(InputRejection);
    expect((thrown as InputRejection).code).toBe('invalid-host-value');
    expect((thrown as InputRejection).field).toBe('flag');
    expect((thrown as InputRejection).message).toBe('[Authoring] flag: expected boolean');
    expect(rejections).toHaveLength(0);
    expect(stateReads).toHaveLength(0);
    expect(createdReads).toHaveLength(0);
    expect(h.call('readFlag')).toEqual({ status: 'disposed' });

    const numProto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-unrecoverable-no-default-constrained-number',
      setup(def) {
        const props = def.props.define({
          strictNum: { type: 'number', constraints: { min: 0, max: 10 } },
        });
        def.state.define('numMirror', {
          initialize: (read) => read.get(props.strictNum),
        });
        return (r) => String(r.get(props.strictNum));
      },
    });
    const numRejections: InputRejection[] = [];
    const numHarness = mountHarness({
      proto: numProto,
      host: { target: 'react', onInputRejection: (error) => numRejections.push(error) },
      initialRaw: { strictNum: -3 },
    });
    let numThrown: unknown;
    try {
      numHarness.mount();
    } catch (error) {
      numThrown = error;
    }
    expect(numThrown).toBeInstanceOf(InputRejection);
    expect((numThrown as InputRejection).field).toBe('strictNum');
    expect((numThrown as InputRejection).message).toBe('[Authoring] strictNum: must be >= 0');
    expect(numRejections).toHaveLength(0);
  });

  it('keeps strict InputRejection on invalid values when a callback recovers them, never accepting raw invalid data', () => {
    let renderedSize: unknown;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-rejection-strict-value-not-accepted',
      setup(def) {
        const props = def.props.define({
          size: { type: 'enum', options: ['sm', 'lg'], default: 'sm' },
        });
        return (r) => {
          renderedSize = r.get(props.size);
          return null;
        };
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { size: 'not-a-size' },
      normalizeUndefined: false,
    });

    h.mount();
    h.render();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);
    expect(rejections[0]!.field).toBe('size');
    expect(renderedSize).toBe('sm');
  });

  it('preserves strict InputRejection propagation at mount without a host rejection callback', () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-strict-without-callback',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        return (r) => String(r.get(props.disabled));
      },
    });

    // Host object present, callback omitted.
    const hostOnly = mountHarness({
      proto,
      host: { target: 'react' },
      initialRaw: { disabled: undefined },
    });
    expect(() => hostOnly.mount()).toThrow(InputRejection);

    // bindAuthoring omitted entirely (plain definePrototype).
    const unbound = mountHarness({
      proto,
      initialRaw: { disabled: 'bad' },
      normalizeUndefined: false,
    });
    try {
      unbound.mount();
      expect.unreachable('mount must throw InputRejection without onInputRejection');
    } catch (error) {
      expect(error).toBeInstanceOf(InputRejection);
      expect((error as InputRejection).code).toBe('invalid-host-value');
      expect((error as InputRejection).field).toBe('disabled');
    }
  });

  it('does not swallow non-InputRejection decoding errors, callback failures, or later onCreated failures', () => {
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-non-input-rejection-errors',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        return (r) => String(r.get(props.disabled));
      },
    });

    // 1) Non-InputRejection thrown while decoding raw inputs: propagates untouched.
    const decodeFailure = new Error('host getter exploded');
    const rawWithThrowingGetter: RawProps = {};
    Object.defineProperty(rawWithThrowingGetter, 'disabled', {
      enumerable: true,
      get() {
        throw decodeFailure;
      },
    });
    const decodeRejections: InputRejection[] = [];
    const decodeHost = mountHarness({
      proto,
      host: {
        target: 'react',
        onInputRejection: (error) => decodeRejections.push(error),
      },
      initialRaw: { disabled: true },
      normalizeUndefined: false,
    });
    decodeHost.setRawSnapshot(rawWithThrowingGetter);
    try {
      decodeHost.mount();
      expect.unreachable('decode failure must propagate');
    } catch (error) {
      expect(error).toBe(decodeFailure);
    }
    expect(decodeRejections).toHaveLength(0);

    // 2) Errors thrown by the host's onInputRejection handler itself propagate.
    const handlerFailure = new Error('host handler failed');
    const handlerHost = mountHarness({
      proto,
      host: {
        target: 'react',
        onInputRejection: () => {
          throw handlerFailure;
        },
      },
      initialRaw: { disabled: null },
    });
    try {
      handlerHost.mount();
      expect.unreachable('callback failure must propagate');
    } catch (error) {
      expect(error).toBe(handlerFailure);
    }

    // 3) Failures in later onCreated phases (state initializers) still propagate after
    // a mount InputRejection was already delegated to onInputRejection.
    const initializerFailure = new Error('state initializer failed');
    const throwingInitProto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-later-created-phase-error',
      setup(def) {
        const props = def.props.define({
          disabled: { type: 'boolean', default: false },
        });
        def.state.define('broken', {
          initialize: () => {
            throw initializerFailure;
          },
        });
        return (r) => String(r.get(props.disabled));
      },
    });
    const rejections: InputRejection[] = [];
    const laterPhaseHost = mountHarness({
      proto: throwingInitProto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { disabled: null },
    });
    try {
      laterPhaseHost.mount();
      expect.unreachable('initializer failure must propagate');
    } catch (error) {
      expect(error).toBe(initializerFailure);
    }
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);

    // 4) Non-InputRejection thrown while reading host resolved snapshot during mount
    // fallback preparation also propagates before any recovery callback fires.
    const resolvedFailure = new Error('resolved getter exploded');
    const twoFieldProto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-non-input-rejection-resolved-fallback',
      setup(def) {
        def.props.define({
          first: { type: 'boolean', default: false },
          second: { type: 'string', default: 'ok' },
        });
        return (r) => null;
      },
    });
    const resolvedRejections: InputRejection[] = [];
    const resolvedHost = mountHarness({
      proto: twoFieldProto,
      host: {
        target: 'react',
        onInputRejection: (error) => resolvedRejections.push(error),
      },
      initialRaw: { first: true, second: 'ok' },
      normalizeUndefined: false,
    });
    resolvedHost.setRawSnapshot({ first: 'not-boolean', second: 'valid' });
    const resolvedSnapshot: RawProps = { first: false };
    Object.defineProperty(resolvedSnapshot, 'second', {
      enumerable: true,
      get() {
        throw resolvedFailure;
      },
    });
    resolvedHost.setResolvedSnapshot(resolvedSnapshot);
    try {
      resolvedHost.mount();
      expect.unreachable('resolved decode failure must propagate');
    } catch (error) {
      expect(error).toBe(resolvedFailure);
    }
    expect(resolvedRejections).toHaveLength(0);
  });

  it('uses declared defaults when resolved retains constraint or text rejections, never bare null', () => {
    type View = {
      count: unknown;
      text: unknown;
      label: unknown;
    };
    let view: View | undefined;
    const createdCounts: unknown[] = [];
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-constrained-default-fallback',
      setup(def) {
        const props = def.props.define({
          count: { type: 'number', default: 5, constraints: { min: 0, max: 10 } },
          text: { type: 'string', default: 'ok' },
          label: { type: 'string', default: 'default-label' },
        });
        const countState = def.state.define('countState', {
          initialize: (read) => read.get(props.count),
        });
        def.observe(
          props.count,
          def.action('count-observer', () => undefined)
        );
        def.lifecycle.onCreated(
          def.action('read-created-count', (run) => {
            createdCounts.push(run.get(countState));
          })
        );
        def.expose.action(
          'readCount',
          def.action('read-count', (run) => run.get(props.count))
        );
        return (r) => {
          view = {
            count: r.get(props.count),
            text: r.get(props.text),
            label: r.get(props.label),
          };
          return String(r.get(countState));
        };
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { count: 999, text: '\ud800', label: 'Files' },
    });

    expect(() => h.mount()).not.toThrow();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);
    expect(rejections[0]!.code).toBe('invalid-host-value');
    expect(rejections[0]!.field).toBe('count');
    expect(rejections[0]!.message).toBe('[Authoring] count: must be <= 10');

    expect(() => h.render()).not.toThrow();
    expect(view).toEqual({
      count: 5,
      text: 'ok',
      label: 'Files',
    });
    expect(createdCounts).toEqual([5]);
    expect(h.call('readCount')).toBe(5);

    h.setProps({ count: 8, text: 'next', label: 'Updated' });
    h.render();
    expect(view).toEqual({ count: 8, text: 'next', label: 'Updated' });
    expect(h.call('readCount')).toBe(8);
    expect(rejections).toHaveLength(1);
  });

  it('gives constrained optional number and number-list rejections omitted Presence and keeps valid optional siblings', () => {
    type View = {
      n: unknown;
      nums: unknown;
      keep: unknown;
      nKind: unknown;
    };
    let view: View | undefined;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-optional-constrained-presence-fallback',
      setup(def) {
        const props = def.props.define({
          n: { type: 'number', optional: true, constraints: { min: 0 } },
          nums: { type: 'number-list', optional: true, constraints: { min: 0 } },
          keep: { type: 'string', optional: true },
        });
        const nKind = def.derive('n-kind', (read) => read.get(props.n).kind);
        return (r) => {
          view = {
            n: r.get(props.n),
            nums: r.get(props.nums),
            keep: r.get(props.keep),
            nKind: r.get(nKind),
          };
          return null;
        };
      },
    });

    const rejections: InputRejection[] = [];
    const h = mountHarness({
      proto,
      host: { target: 'react', onInputRejection: (error) => rejections.push(error) },
      initialRaw: { n: -5, nums: [-1], keep: 'live' },
    });

    expect(() => h.mount()).not.toThrow();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]).toBeInstanceOf(InputRejection);
    expect(rejections[0]!.field).toBe('n');
    expect(rejections[0]!.message).toBe('[Authoring] n: must be >= 0');

    expect(() => h.render()).not.toThrow();
    expect(view).toEqual({
      n: { kind: 'omitted' },
      nums: { kind: 'omitted' },
      keep: { kind: 'present', value: 'live' },
      nKind: 'omitted',
    });

    h.setProps({ n: 3, nums: [1, 2], keep: 'next' });
    h.render();
    expect(view).toEqual({
      n: { kind: 'present', value: 3 },
      nums: { kind: 'present', value: [1, 2] },
      keep: { kind: 'present', value: 'next' },
      nKind: 'present',
    });
    expect(rejections).toHaveLength(1);
  });

  it('keeps fixed-instance optional mode aligned with creation raw presence across mount fallback and updates', () => {
    let view: unknown;
    const proto = definePrototype({
      rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
      name: 'mount-fixed-instance-optional-fallback',
      setup(def) {
        const props = def.props.define({
          val: { type: 'string', optional: true, controlMode: 'fixed-instance' },
          count: { type: 'number', default: 1 },
        });
        const kindState = def.state.define('kindState', {
          initialize: (read) => read.get(props.val).kind,
        });
        def.expose.action(
          'readVal',
          def.action('read-val', (run) => run.get(props.val))
        );
        return (r) => {
          view = r.get(props.val);
          return `${r.get(props.val).kind}:${String(r.get(kindState))}`;
        };
      },
    });

    // 1) Present-at-creation invalid value cannot silently initialize into omitted mode.
    const presentRejections: InputRejection[] = [];
    const presentInvalid = mountHarness({
      proto,
      host: {
        target: 'react',
        onInputRejection: (error) => presentRejections.push(error),
      },
      initialRaw: { val: 123, count: 1 },
      normalizeUndefined: false,
    });
    let thrown: unknown;
    try {
      presentInvalid.mount();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(InputRejection);
    expect((thrown as InputRejection).field).toBe('val');
    expect((thrown as InputRejection).message).toBe('[Authoring] val: expected string');
    expect(presentRejections).toHaveLength(0);
    expect(presentInvalid.call('readVal')).toEqual({ status: 'disposed' });
    expect(view).toBeUndefined();

    // 2) A new instance with valid present creation value selects present mode and stays in it.
    const validRejections: InputRejection[] = [];
    const validPresent = mountHarness({
      proto,
      host: {
        target: 'react',
        onInputRejection: (error) => validRejections.push(error),
      },
      initialRaw: { val: 'now-present', count: 1 },
      normalizeUndefined: false,
    });
    validPresent.mount();
    validPresent.render();
    expect(validPresent.call('readVal')).toEqual({ kind: 'present', value: 'now-present' });
    validPresent.setProps({ val: 'next-present', count: 1 });
    expect(validPresent.call('readVal')).toEqual({ kind: 'present', value: 'next-present' });
    validPresent.setProps({ count: 1 });
    validPresent.render();
    expect(validRejections).toHaveLength(1);
    expect(validRejections[0]!.message).toBe(
      '[Authoring] val: changing control mode requires a new instance'
    );
    expect(validPresent.call('readVal')).toEqual({ kind: 'present', value: 'next-present' });
    expect(view).toEqual({ kind: 'present', value: 'next-present' });

    // 3) Omitted-at-creation fixed-instance field recovers omitted when a sibling rejects,
    // and later present values are still rejected as a creation mode change.
    const omittedRejections: InputRejection[] = [];
    const omittedRecovery = mountHarness({
      proto,
      host: {
        target: 'react',
        onInputRejection: (error) => omittedRejections.push(error),
      },
      initialRaw: { count: 'bad' },
      normalizeUndefined: false,
    });
    expect(() => omittedRecovery.mount()).not.toThrow();
    expect(omittedRejections).toHaveLength(1);
    expect(omittedRejections[0]!.field).toBe('count');
    expect(omittedRecovery.call('readVal')).toEqual({ kind: 'omitted' });
    omittedRecovery.setProps({ val: 'late-present', count: 1 });
    expect(omittedRejections).toHaveLength(2);
    expect(omittedRejections[1]!.field).toBe('val');
    expect(omittedRejections[1]!.message).toBe(
      '[Authoring] val: changing control mode requires a new instance'
    );
    expect(omittedRecovery.call('readVal')).toEqual({ kind: 'omitted' });
  });
});
