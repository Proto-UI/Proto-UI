/**
 * The version-dependent React support for the whole supported range, from React
 * 18.3. React DOM 18.3, 19.0 and 19.1 can skip insertion cleanup when they delete
 * an already hidden Suspense tree (react/react#30954), so a retained instance
 * needs more than React's own hooks there. Each export picks its form once, as
 * the module loads. A build for React 19.2 or later imports the plain forms from
 * `support/react/retained` and the support index instead, and leaves this out.
 */
import {
  Fragment,
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  version,
  type ReactElement,
} from 'react';
import { createPortal, version as rendererVersion } from 'react-dom';
import { PublishedInputs, type InputLease } from '../actions.ts';
import { useProvidedContext as provideContext } from './context.ts';
import {
  createInputs,
  useCommittedInputs,
  usePublishedInputs as useCurrentInputs,
} from './lifetime.ts';
import {
  useRetainedHandle as useCurrentHandle,
  useRetainedView as useCurrentView,
  useTaskLifetime as useCurrentTaskLifetime,
} from './retained.ts';

const earlierReact = /^(?:18\.|19\.[01]\.)/.test(version);
const earlierDOM = /^(?:18\.3|19\.[01])\./.test(rendererVersion);

function useEarlierReactInputs<Inputs, Owner extends PublishedInputs<Inputs>>(
  inputs: Inputs,
  create: () => Owner
): Owner {
  const owner = useCommittedInputs(inputs, create);
  // Earlier React DOM releases skip insertion cleanup when deleting an already
  // hidden Suspense tree. Its passive cleanup still runs. StrictMode replays
  // that cleanup and then reconnects the same logical owner.
  useEffect(() => () => owner.release(), [owner]);
  useLayoutEffect(() => {
    if (!owner.active()) owner.publish(inputs);
  }, [owner, inputs]);
  return owner;
}

export const usePublishedInputs: typeof useCurrentInputs = earlierReact
  ? (inputs) => useEarlierReactInputs(inputs, createInputs)
  : useCurrentInputs;

export const useProvidedContext: typeof provideContext = earlierReact
  ? (key, value, read) => provideContext(key, value, read, usePublishedInputs(read))
  : provideContext;

// Older React DOM still removes each portal's host children in the mutation
// phase, independently of the visible subtree's physical location.
let containers: WeakMap<Document, DocumentFragment> | undefined;

function detachedContainer(): DocumentFragment {
  containers ??= new WeakMap();
  let container = containers.get(document);
  if (!container) {
    container = document.createDocumentFragment();
    containers.set(document, container);
  }
  return container;
}

class EarlierHostInputs<Inputs> extends PublishedInputs<Inputs> {
  #marker: Element | undefined;

  // Hiding clears refs without deleting host nodes. Keep the committed marker
  // across ref disconnect/reconnect and StrictMode's effect replay.
  rememberMarker(node: Element | null): void {
    if (node) this.#marker = node;
  }
  get hasMarker(): boolean {
    return this.#marker !== undefined;
  }

  #withdrawIfRemoved(): void {
    if (this.#marker?.parentNode === null) this.release();
  }

  override active(): boolean {
    this.#withdrawIfRemoved();
    return super.active();
  }

  override read(): Inputs {
    this.#withdrawIfRemoved();
    return super.read();
  }

  override release(): void {
    super.release();
    if (this.#marker?.parentNode === null) this.#marker = undefined;
  }
}

function createEarlierInputs<Inputs>() {
  return new EarlierHostInputs<Inputs>();
}

function clientSnapshot(): boolean {
  return true;
}
function serverSnapshot(): boolean {
  return false;
}
function unsubscribe() {}
function subscribeToHydration() {
  return unsubscribe;
}

function useEarlierView<Inputs>(
  owner: InputLease<Inputs>,
  observe: boolean,
  view: ReactElement
): { ready: boolean; view: ReactElement } {
  if (!(owner instanceof EarlierHostInputs))
    throw new TypeError('The retained React DOM handle requires its own input lease.');
  // The server (even with a global document) and initial hydration produce the
  // authored markup. First expose a hydrated ref in the commit that can protect
  // it. Ordinary client roots use the client snapshot on their very first render.
  const ready = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const needsMarker = ready && (observe || owner.hasMarker);
  const portal = useMemo(
    () =>
      needsMarker
        ? createPortal(
            createElement('span', {
              ref: (node: HTMLSpanElement | null) => owner.rememberMarker(node),
            }),
            detachedContainer()
          )
        : null,
    [needsMarker, owner]
  );
  return { ready, view: portal ? createElement(Fragment, null, view, portal) : view };
}

export const useRetainedInputs: typeof useCurrentInputs = earlierDOM
  ? (inputs) => useEarlierReactInputs(inputs, createEarlierInputs)
  : usePublishedInputs;

export const useRetainedHandle: typeof useCurrentHandle = earlierDOM
  ? (owner, ref, make, deps, view, tasks = false) => {
      const retained = useEarlierView(owner, tasks || ref != null, view);
      return useCurrentHandle(owner, retained.ready ? ref : null, make, deps, retained.view);
    }
  : useCurrentHandle;

export const useRetainedView: typeof useCurrentView = earlierDOM
  ? (owner, view) => useEarlierView(owner, true, view).view
  : useCurrentView;

export const useTaskLifetime: typeof useCurrentTaskLifetime = earlierDOM
  ? (dispose) => {
      const epoch = useRef(0);
      useCurrentTaskLifetime(dispose);
      useEffect(() => {
        const current = ++epoch.current;
        // Older DOM renderers can omit hidden-tree insertion cleanup. A replay
        // in development reconnects the same lifetime before this microtask.
        return () => {
          queueMicrotask(() => {
            if (epoch.current === current) dispose();
          });
        };
      }, [dispose]);
    }
  : useCurrentTaskLifetime;
