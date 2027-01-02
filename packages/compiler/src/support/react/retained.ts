/** Retained handle, view, task-lifetime, and created-action hooks for React 19.2+. */
import {
  useEffect,
  useImperativeHandle,
  useInsertionEffect,
  useRef,
  type DependencyList as Deps,
  type ReactElement,
  type Ref,
} from 'react';
import type { InputLease } from '../actions.ts';
import { withDeferredReactRender } from './index.ts';

export { usePublishedInputs as useRetainedInputs } from './index.ts';
type Lease = InputLease<unknown>;

export const useRetainedHandle = <H>(
  _lease: Lease,
  ref: Ref<H> | undefined,
  create: () => H,
  deps: Deps,
  view: ReactElement,
  _keep?: boolean
) => (useImperativeHandle(ref, create, deps), view);
export const useRetainedView = (_lease: Lease, view: ReactElement) => view;
export const useTaskLifetime = (end: () => void) => useInsertionEffect(() => end, [end]);
export function useCreatedActions(lease: Lease, run: () => void) {
  const ran = useRef(false);
  useEffect(() => {
    if (!ran.current && lease.active()) {
      ran.current = true;
      run();
    }
  }, [lease, run]);
}
export function useUpdatedActions(lease: Lease, run: () => void) {
  const mounted = useRef(false);
  useEffect(() => {
    if (!lease.active()) return;
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    run();
  });
}
export function useBeforeDisposeActions(getLease: () => Lease, run: () => void) {
  const latest = useRef(run);
  latest.current = run;
  useInsertionEffect(
    () => () => {
      const live = getLease();
      if (live.active()) withDeferredReactRender(latest.current);
    },
    []
  );
}
