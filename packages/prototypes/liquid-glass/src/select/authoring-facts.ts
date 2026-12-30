import type { Definition, ReadHandle } from '@proto.ui/core/authoring';

type LegacyFactSource<T> = {
  get(): T;
  watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
};

/**
 * Projects a still-legacy Base hook state into an authoring handle. Base keeps writing its own
 * state; the view samples it when Base finishes an update and publishes the change to 0.4 rules.
 */
export function baseFact<T extends boolean | string | number>(
  def: Definition,
  name: string,
  source: LegacyFactSource<T>,
  defer = false
): ReadHandle<T> {
  const value = def.state.define<T>(name, { initialize: () => source.get() });
  const sync = def.action(`sync${name}`, (run) => run.set(value, source.get()));
  let pending = false;
  const off = source.watch((run, event) => {
    if (event.type !== 'next' || pending) return;
    if (!defer) return run.update();
    // Let Base finish a synchronous close or re-entry before redrawing.
    pending = true;
    queueMicrotask(() => {
      if (!pending) return;
      pending = false;
      run.update();
    });
  });
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onUnmounted(
    def.action(`cancel${name}`, () => {
      pending = false;
    })
  );
  def.lifecycle.onBeforeDispose(
    def.action(`release${name}`, () => {
      pending = false;
      off();
    })
  );
  return value;
}
