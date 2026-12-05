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

// How a retained instance follows React DOM 19.2 and later, which needs nothing
// beyond React's own hooks. `support/react/earlier` exports the same names for
// the whole supported range.

export const useRetainedInputs = usePublishedInputs;

export function useRetainedHandle<Inputs, Handle>(
  _owner: InputLease<Inputs>,
  ref: Ref<Handle> | undefined,
  make: () => Handle,
  deps: DependencyList,
  view: ReactElement,
  _tasks?: boolean
): ReactElement {
  useImperativeHandle(ref, make, deps);
  return view;
}

export function useRetainedView<Inputs>(
  _owner: InputLease<Inputs>,
  view: ReactElement
): ReactElement {
  return view;
}

export function useTaskLifetime(dispose: () => void): void {
  useInsertionEffect(() => dispose, [dispose]);
}

export function useCreatedActions<Inputs>(owner: InputLease<Inputs>, created: () => void): void {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !owner.active()) return;
    ran.current = true;
    created();
  }, [owner, created]);
}
