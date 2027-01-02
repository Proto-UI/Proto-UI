/** Compatibility hooks for React 18.3-19.1 (omitted by --minimum-react 19.2). */
import {
  Fragment,
  createElement as h,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore as useStore,
  version,
  type ReactElement,
} from 'react';
import { createPortal, version as domVersion } from 'react-dom';
import { PublishedInputs, type InputLease } from '../actions.ts';
import * as base from './index.ts';
import * as ret from './retained.ts';

const oldReact = /^(?:18\.|19\.[01]\.)/.test(version);
const oldDom = /^(?:18\.3|19\.[01])\./.test(domVersion);
// ReactDOM 18 treats inert as an unknown attribute and discards a boolean.
// Its empty string is the actual HTML boolean attribute, including in SSR.
// ReactDOM 19 recognizes inert; keep its native boolean representation.
export const ownedDecorationInert = domVersion.startsWith('18.') ? '' : true;

const detached = /* @__PURE__ */ new WeakMap<Document, DocumentFragment>();
const yes = () => true,
  no = () => false,
  noop = () => () => {};
const detachedHost = () =>
  detached.get(document) ??
  detached.set(document, document.createDocumentFragment()).get(document)!;

function useEarlierInputs<I>(inputs: I, make?: () => PublishedInputs<I>) {
  const owner = base.usePublishedInputs(inputs, make);
  useEffect(() => () => owner.release(), [owner]);
  useLayoutEffect(() => {
    if (!owner.active()) owner.publish(inputs);
  }, [owner, inputs]);
  return owner;
}

class EarlierInputs<I> extends PublishedInputs<I> {
  marker?: Element;
  #sync() {
    if (this.marker?.parentNode === null) {
      this.marker = undefined;
      super.release();
    }
  }
  active() {
    this.#sync();
    return super.active();
  }
  read() {
    this.#sync();
    return super.read();
  }
  release() {
    super.release();
    this.#sync();
  }
}

function useMarker(lease: InputLease<unknown>, watch: boolean, view: ReactElement) {
  if (!(lease instanceof EarlierInputs))
    throw new TypeError(
      'Retained React handle requires a retained input lease from useRetainedInputs.'
    );
  const ok = useStore(noop, yes, no),
    attach = ok && (watch || lease.marker !== undefined);
  const portal = useMemo(
    () =>
      attach
        ? createPortal(
            h('span', {
              ref: (el: HTMLSpanElement | null) => {
                if (el) lease.marker = el;
              },
            }),
            detachedHost()
          )
        : null,
    [attach, lease]
  );
  return [ok, portal ? h(Fragment, null, view, portal) : view] as const;
}

export const usePublishedInputs = oldReact || oldDom ? useEarlierInputs : base.usePublishedInputs;
export const useProvidedContext: typeof base.useProvidedContext = oldReact
  ? (k, v, r) => base.useProvidedContext(k, v, r, usePublishedInputs(r))
  : base.useProvidedContext;
export const useRetainedInputs = oldDom
  ? <I>(i: I) => useEarlierInputs(i, () => new EarlierInputs<I>())
  : usePublishedInputs;
export const useRetainedHandle: typeof ret.useRetainedHandle = oldDom
  ? (lease, ref, create, deps, view, keep = false) => {
      const [ok, marked] = useMarker(lease, keep || ref != null, view);
      return ret.useRetainedHandle(lease, ok ? ref : null, create, deps, marked);
    }
  : ret.useRetainedHandle;
export const useRetainedView = oldDom
  ? (lease: InputLease<unknown>, view: ReactElement) => useMarker(lease, true, view)[1]
  : ret.useRetainedView;
export { useTaskLifetime, useUpdatedActions, useBeforeDisposeActions } from './retained.ts';
