import { useInsertionEffect, useLayoutEffect, useRef, type DependencyList } from 'react';

/** 可见视图在 layout 阶段发布。隐藏的 Activity 在 mutation 阶段记录快照，由微任务在提交后接手。 */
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
