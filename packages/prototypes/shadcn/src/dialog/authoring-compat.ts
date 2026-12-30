import { defineHook, type DefHandle } from '@proto.ui/core';

type AuthoringCompatRun = (def: DefHandle<any, any>) => void;

/**
 * 0.4 authoring owns the prototype, while legacy Base hooks and paint helpers
 * still register 0.3 rules so exposed-state `data-[state]:` lowering and rule
 * ordering stay identical. This bridge exposes the underlying DefHandle.
 */
export const useAuthoringCompat = defineHook<{}, {}, {}, AuthoringCompatRun>({
  name: 'shadcn-authoring-compat',
  mode: 'multiple',
  setup(def, run) {
    run(def as unknown as DefHandle<any, any>);
  },
});
