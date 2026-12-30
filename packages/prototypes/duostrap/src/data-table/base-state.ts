import type { Definition } from '@proto.ui/core/authoring';

// 旧 Base hook 返回的借用句柄不能直接传给 read.get。视图只读快照，写入权留给 Base。
export function baseState<T extends boolean | string | number>(
  def: Definition,
  name: string,
  source: {
    get(): T;
    watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
  }
) {
  const value = def.state.define<T>(name, { initialize: () => source.get() });
  const sync = def.action(`sync${name}`, (run) => run.set(value, source.get()));
  const off = source.watch((run, event) => {
    if (event.type === 'next') run.update();
  });
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  def.lifecycle.onBeforeDispose(def.action(`release${name}`, () => off()));
  return value;
}
