import type { Definition, StateHandle } from '@proto.ui/core/authoring';

type LegacyFactSource<T> = {
  get(): T;
  watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
};

/**
 * Publishes a still-legacy Base hook state into the authoring state declared at the call site.
 * Base keeps writing its own state; the view samples it when Base finishes an update and publishes
 * the change to 0.4 rules. The state is declared directly in setup so the style closure can read
 * the Base state name and lower the same state variants.
 */
export function bindBaseFact<T extends boolean | string | number>(
  def: Definition,
  name: string,
  value: StateHandle<T>,
  source: LegacyFactSource<T>,
  defer = false
): void {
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
}
