/**
 * What React 18.3, 19.0 and 19.1 need beyond React's own hooks. A component built
 * for the whole supported range calls `supportEarlierReact` once where its module
 * loads. A build for React 19.2 or later does not import this module.
 */
import {
  Fragment,
  createElement,
  useEffect,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  version,
  type ReactElement,
} from 'react';
import { createPortal, version as rendererVersion } from 'react-dom';
import { PublishedInputs, type InputLease } from '../actions.ts';
import { replaceInputOwner, useCommittedInputs } from './lifetime.ts';
import { replaceRetainedHooks } from './retained.ts';

function useEarlierReactInputs<Inputs, Owner extends PublishedInputs<Inputs>>(
  inputs: Inputs,
  create: () => Owner
): Owner {
  const owner = useCommittedInputs(inputs, create);
  // Earlier React DOM releases skip insertion cleanup when deleting an already
  // hidden Suspense tree (react/react#30954). Its passive cleanup still runs.
  // StrictMode replays that cleanup and then reconnects the same logical owner.
  useEffect(() => () => owner.release(), [owner]);
  useLayoutEffect(() => {
    if (!owner.active()) owner.publish(inputs);
  }, [owner, inputs]);
  return owner;
}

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

/** Make the support hooks follow the React and React DOM releases that load.
 * Each module built for the whole range calls it as it loads, before any
 * component renders, and a repeated call installs the same hooks again. */
export function supportEarlierReact(): void {
  if (/^(?:18\.|19\.[01]\.)/.test(version)) replaceInputOwner(useEarlierReactInputs);
  if (/^(?:18\.3|19\.[01])\./.test(rendererVersion))
    replaceRetainedHooks(
      (inputs) => useEarlierReactInputs(inputs, createEarlierInputs),
      (owner, ref, make, deps, view, tasks = false) => {
        const retained = useEarlierView(owner, tasks || ref != null, view);
        useImperativeHandle(retained.ready ? ref : null, make, deps);
        return retained.view;
      },
      (owner, view) => useEarlierView(owner, true, view).view,
      (dispose) => {
        const epoch = useRef(0);
        useInsertionEffect(() => dispose, [dispose]);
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
    );
}
