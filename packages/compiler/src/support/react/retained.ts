import {
  useEffect,
  useImperativeHandle,
  useInsertionEffect,
  useRef,
  type DependencyList,
  type ReactElement,
  type Ref,
} from 'react';
import type { InputLease } from '../actions.ts';
import { usePublishedInputs } from './lifetime.ts';

/** How a retained instance follows React DOM. React DOM 19.2 and later need
 * nothing beyond React's own hooks. `supportEarlierReact` replaces these once,
 * before any component renders, for the earlier releases. */
export interface RetainedHooks {
  inputs<Inputs>(inputs: Inputs): InputLease<Inputs>;
  handle<Inputs, Handle>(
    owner: InputLease<Inputs>,
    ref: Ref<Handle> | undefined,
    make: () => Handle,
    deps: DependencyList,
    view: ReactElement,
    tasks?: boolean
  ): ReactElement;
  view<Inputs>(owner: InputLease<Inputs>, view: ReactElement): ReactElement;
  lifetime(dispose: () => void): void;
}

export let useRetainedInputs: RetainedHooks['inputs'] = usePublishedInputs;

export let useRetainedHandle: RetainedHooks['handle'] = (_owner, ref, make, deps, view) => {
  useImperativeHandle(ref, make, deps);
  return view;
};

export let useRetainedView: RetainedHooks['view'] = (_owner, view) => view;

export let useTaskLifetime: RetainedHooks['lifetime'] = (dispose) => {
  useInsertionEffect(() => dispose, [dispose]);
};

export function replaceRetainedHooks(
  inputs: RetainedHooks['inputs'],
  handle: RetainedHooks['handle'],
  view: RetainedHooks['view'],
  lifetime: RetainedHooks['lifetime']
): void {
  useRetainedInputs = inputs;
  useRetainedHandle = handle;
  useRetainedView = view;
  useTaskLifetime = lifetime;
}

export function useCreatedActions<Inputs>(owner: InputLease<Inputs>, created: () => void): void {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !owner.active()) return;
    ran.current = true;
    created();
  }, [owner, created]);
}
