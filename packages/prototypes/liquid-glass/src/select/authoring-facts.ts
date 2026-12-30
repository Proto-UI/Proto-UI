import { defineHook, delay, type DefHandle, type DelayTask } from '@proto.ui/core';
import type { Definition, ReadHandle } from '@proto.ui/core/authoring';

/**
 * The Base select, autocomplete, combobox, command, date-picker and calendar hooks still
 * hand out Core state handles. An Authoring prototype cannot read those handles, so the
 * rules and subscriptions that depend on them are declared by one Core hook on the same
 * instance, next to the Authoring declarations.
 */
export const useBaseVisual = defineHook<any, any, {}, (def: DefHandle<any, any>) => void>({
  name: 'liquid-glass-command-base-visual',
  setup: (def, paint) => paint(def),
});

/**
 * Base keeps writing its own state; the view samples it when Base finishes an update and
 * publishes the change to an Authoring state the renderer can track.
 */
export function baseFact<T extends boolean | string | number>(
  def: Definition,
  name: string,
  source: {
    get(): T;
    watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
  },
  defer = false
): ReadHandle<T> {
  const value = def.state.define<T>(name, { initialize: () => source.get() });
  const sync = def.action(`sync${name}`, (run) => run.set(value, source.get()));
  let task: DelayTask | null = null;
  const off = source.watch((run, event) => {
    if (event.type !== 'next') return;
    if (!defer) return run.update();
    // Base closes or re-enters synchronously; redraw one task later like the 0.3 view.
    task?.cancel();
    task = delay(0, () => {
      task = null;
      run.update();
    });
  });
  if (!defer) def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(
    def.action(`cancel${name}`, () => {
      task?.cancel();
      task = null;
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action(`release${name}`, () => {
      task?.cancel();
      task = null;
      off();
    })
  );
  return value;
}
