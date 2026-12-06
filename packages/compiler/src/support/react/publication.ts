import { useInsertionEffect, useLayoutEffect, useRef, type DependencyList } from 'react';

/** Visible views publish in the layout phase; hidden Activity trees record a snapshot in mutation and finish via microtask after commit. */
export function useInputPublication<Inputs>(
  inputs: Inputs,
  changed: (before: Inputs, after: Inputs) => void,
  dependencies: DependencyList
): void {
  const previous = useRef(inputs);
  const pending = useRef<(() => void) | undefined>(undefined);
  useInsertionEffect(() => {
    const before = previous.current;
    previous.current = inputs;
    if (before === inputs) return;
    const earlier = pending.current;
    let delivered = false;
    const publish = () => {
      if (delivered) return;
      delivered = true;
      earlier?.();
      if (pending.current === publish) pending.current = undefined;
      changed(before, inputs);
    };
    pending.current = publish;
    queueMicrotask(publish);
  }, dependencies);
  useLayoutEffect(() => {
    pending.current?.();
  }, dependencies);
}
