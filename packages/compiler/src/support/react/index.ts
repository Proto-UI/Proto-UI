/** React 19.2+ runtime support for published inputs, contexts, and input guards. */
import {
  createContext,
  useContext,
  useInsertionEffect as useIns,
  useLayoutEffect as useLay,
  useRef,
  useState,
  useSyncExternalStore as useStore,
  type Context,
  type DependencyList as Deps,
} from 'react';
import { PublishedInputs, type InputLease } from '../actions.ts';
import { MissingProviderError } from '../context.ts';
import { HostValueError, readText } from '../values.ts';

export * from '../values.ts';
export * from '../actions.ts';
export { checkTaskResult, observeNativeTask } from '@proto.ui/module-base/web/tasks';
export { MissingProviderError };

type Sub = (fn: () => void) => () => void;

// React insertion effects run before the owner's lease is released. Author
// teardown must finish there, but React cannot schedule renders in that phase.
let cleanupDepth = 0;
export function withDeferredReactRender<T>(cleanup: () => T): T {
  ++cleanupDepth;
  try {
    return cleanup();
  } finally {
    --cleanupDepth;
  }
}

export function useViewCleanup(bind: (root: null) => void) {
  useIns(
    () => () => {
      withDeferredReactRender(() => bind(null));
    },
    [bind]
  );
}

/** Only the render notification is deferred. The generated storage's live ref
 * is written before this function is invoked. A newer publication, or terminal
 * retirement of this owner, invalidates a deferred React render. */
export function useCleanupState<T>(initialize: () => T): readonly [T, (next: T) => void] {
  const [value, write] = useState(initialize);
  const generation = useRef({ revision: 0, active: true }).current;
  useIns(() => {
    generation.active = true;
    return () => {
      generation.active = false;
      ++generation.revision;
    };
  }, [generation]);
  return [
    value,
    (next) => {
      const revision = ++generation.revision;
      if (!cleanupDepth) write(next);
      else
        queueMicrotask(() => {
          if (generation.active && generation.revision === revision) write(next);
        });
    },
  ];
}

export function usePublishedInputs<I>(inputs: I, make = () => new PublishedInputs<I>()) {
  const [owner] = useState(make);
  useIns(() => owner.publish(inputs), [owner, inputs]);
  useIns(() => () => owner.release(), [owner]);
  return owner;
}

export const InputRejectionContext = /* @__PURE__ */ createContext<(err: HostValueError) => void>(
  (err) => console.error(err)
);

export function useFallbackInputs<I>(read: (prev?: I) => I): I {
  const committed = useRef<I | undefined>(undefined);
  const next = read(committed.current);
  useIns(() => {
    committed.current = next;
  }, [next]);
  return next;
}

/** Validate fixed-instance props and keep the last accepted snapshot. */
export function useFixedInputs<P, I>(
  props: P,
  read: (p: P, prev?: I) => I,
  check?: (a: I, b: I) => void
): I {
  const state = useRef<{ prev?: I; key?: string }>({}).current;
  const report = useContext(InputRejectionContext);
  let next: I, err: HostValueError | undefined;
  try {
    next = read(props, state.prev);
    if ('prev' in state && check) check(state.prev!, next);
  } catch (e) {
    if (!check || !(e instanceof HostValueError) || !('prev' in state)) throw e;
    err = e;
    next = state.prev!;
  }
  useIns(() => {
    state.prev = next;
  }, [next]);
  useLay(() => {
    const key = err && `${err.origin}\0${err.message}`;
    if (key !== state.key) {
      state.key = key;
      if (err) report(err);
    }
  }, [err, report]);
  return next;
}

/** Render against a speculative input without writing the retained instance. On
 * commit publish the corresponding local before any child layout can call it.
 * Only later action writes need to invalidate the rendered snapshot. */
export function useInputState<I, T>(
  inputs: I,
  initialize: () => T,
  select: (before: I, after: I, live: T) => T
) {
  const [cell] = useState(() => {
    let value = initialize(),
      notify: (() => void) | undefined;
    return {
      inputs,
      get current() {
        return value;
      },
      set current(next: T) {
        if (Object.is(value, next)) return;
        value = next;
        const current = notify;
        if (current && cleanupDepth)
          queueMicrotask(() => {
            if (notify === current) current();
          });
        else current?.();
      },
      subscribe(run: () => void) {
        notify = run;
        return () => {
          notify = undefined;
        };
      },
      publish(next: I, accepted: T) {
        this.inputs = next;
        value = accepted;
      },
    };
  });
  const read = () => select(cell.inputs, inputs, cell.current);
  const rendered = useStore(cell.subscribe, read, read);
  useIns(() => cell.publish(inputs, rendered), [cell, inputs, rendered]);
  return [cell, rendered, cell.current] as const;
}

/** Notify input observers once a render commits, before layout effects or the next microtask. */
export function useInputPublication<I>(inputs: I, onChange: (a: I, b: I) => void, deps: Deps) {
  const state = useRef<{ prev: I; flush?: () => void }>({ prev: inputs }).current;
  useIns(() => {
    const prev = state.prev;
    if ((state.prev = inputs) === prev) return;
    const prior = state.flush;
    const flush = () => {
      if (state.flush === flush) state.flush = undefined;
      let firstError: { value: unknown } | undefined;
      try {
        prior?.();
      } catch (error) {
        firstError = { value: error };
      }
      try {
        onChange(prev, inputs);
      } catch (error) {
        if (!firstError) throw error;
        queueMicrotask(() => {
          throw error;
        });
      }
      if (firstError) throw firstError.value;
    };
    state.flush = flush;
    queueMicrotask(() => {
      if (state.flush === flush) flush();
    });
  }, deps);
  useLay(() => {
    state.flush?.();
  }, deps);
}

const CH = /* @__PURE__ */ Symbol();
const SN = /* @__PURE__ */ Symbol();

export interface ContextValue<T, Id extends symbol = symbol> {
  [CH]: Id;
  [SN]: () => T;
  getSnapshot: () => T;
  subscribe?: Sub;
}
type CV<T, Id extends symbol = symbol> = ContextValue<T, Id>;

export type NativeContext<T, Id extends symbol> = Context<CV<T, Id> | null> & {
  [CH]: Id;
  debugName: string;
  same: (a: T, b: T) => boolean;
  createProvider: (init: T) => CV<T, Id> & { subscribe: Sub; publish: (next: T) => void };
};

export function createTextContext<Id extends symbol>(id: Id, name: string) {
  return createNativeContext(
    id,
    name,
    (v) => readText(v, `Context ${JSON.stringify(name)}`),
    (a, b) => a === b
  );
}

export function createNativeContext<T, Id extends symbol>(
  id: Id,
  debugName: string,
  check: (val: unknown) => T,
  same: (a: T, b: T) => boolean
): NativeContext<T, Id> {
  return Object.assign(createContext<CV<T, Id> | null>(null), {
    displayName: debugName,
    [CH]: id,
    debugName,
    same,
    createProvider(init: T) {
      let cur = check(init);
      const ls = new Set<() => void>(),
        snap = () => cur;
      return {
        [CH]: id,
        [SN]: snap,
        getSnapshot: snap,
        subscribe: (fn: () => void) => {
          const entry = () => fn();
          ls.add(entry);
          return () => void ls.delete(entry);
        },
        publish(cand: T) {
          const next = check(cand);
          if (same(cur, next)) return;
          cur = next;
          const errs: unknown[] = [];
          for (const entry of [...ls])
            if (ls.has(entry))
              try {
                entry();
              } catch (e) {
                errs.push(e);
              }
          if (errs.length)
            throw errs.length === 1
              ? errs[0]
              : new AggregateError(errs, 'Context subscribers failed.');
        },
      };
    },
  });
}

const OPTION_NONE = /* @__PURE__ */ Object.freeze({ kind: 'none' as const });

export type OptionalContextSource<T> = {
  readonly [SN]: () => { readonly kind: 'none' } | { readonly kind: 'some'; readonly value: T };
  readonly getSnapshot: () =>
    | { readonly kind: 'none' }
    | { readonly kind: 'some'; readonly value: T };
  readonly subscribe?: Sub;
};

export function useRequiredContext<T, Id extends symbol>(
  key: NativeContext<T, Id>,
  origin: string
): CV<T, Id> {
  const src = useContext(key);
  if (src?.[CH] !== key[CH]) throw new MissingProviderError(key, origin);
  return src;
}

export function useOptionalContext<T, Id extends symbol>(
  key: NativeContext<T, Id>
): OptionalContextSource<T> {
  const src = useContext(key);
  const matched = src?.[CH] === key[CH] ? src : undefined;
  const held = useRef<{ src: typeof matched; wrapper: OptionalContextSource<T> } | null>(null);
  if (!held.current || held.current.src !== matched) {
    let snap: { readonly kind: 'some'; readonly value: T } | undefined;
    const wrap = (value: T) => Object.freeze({ kind: 'some' as const, value });
    const none = () => OPTION_NONE;
    held.current = {
      src: matched,
      wrapper: matched
        ? {
            [SN]: () => {
              const value = matched[SN]();
              return snap && key.same(snap.value, value) ? snap : (snap = wrap(value));
            },
            getSnapshot: () => wrap(matched.getSnapshot()),
            subscribe: matched.subscribe,
          }
        : { [SN]: none, getSnapshot: none },
    };
  }
  return held.current.wrapper;
}

/** Subscribe to a context source and swap subscriptions synchronously during insertion effects. */
export function useContextSnapshot<T>(src: {
  readonly [SN]: () => T;
  readonly subscribe?: Sub;
}): T {
  const [bridge] = useState(() => {
    let sub: Sub | undefined, cb: (() => void) | undefined, off: (() => void) | undefined;
    return {
      swap: (next?: Sub) => {
        off?.();
        sub = next;
        off = cb && next?.(cb);
      },
      subscribe: (fn: () => void) => {
        cb = fn;
        off = sub?.(fn);
        return () => {
          off?.();
          off = cb = undefined;
        };
      },
    };
  });
  useIns(() => (bridge.swap(src.subscribe), () => bridge.swap()), [bridge, src]);
  return useStore(bridge.subscribe, src[SN], src[SN]);
}

export function useProvidedContext<T, Id extends symbol>(
  key: NativeContext<T, Id>,
  val: T,
  read: () => T,
  lease: InputLease<() => T> = usePublishedInputs(read)
): CV<T, Id> {
  const held = useRef<CV<T, Id> | null>(null),
    prev = held.current;
  const cur =
    prev?.[CH] === key[CH] && key.same(prev[SN](), val)
      ? prev
      : {
          [CH]: key[CH],
          [SN]: () => val,
          getSnapshot: () =>
            !lease.active() && held.current ? held.current[SN]() : lease.read()(),
        };
  useIns(() => {
    held.current = cur;
  }, [cur]);
  return cur;
}
