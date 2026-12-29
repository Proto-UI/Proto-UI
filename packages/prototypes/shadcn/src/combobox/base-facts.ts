import type { Definition, ReadHandle } from '@proto.ui/core/authoring';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { SHADCN_STYLE_SCOPE } from '../style-scope/context';

// Base 的旧 hook 只提供借用句柄。保留唯一写入方，在视图更新时采样给规则和渲染器。
export function baseFact<T extends boolean | string | number>(
  def: Definition,
  name: string,
  source: {
    get(): T;
    watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
  }
): ReadHandle<T> {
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

// 与 StyleScope 一样，保留给 Field 等尚未迁移的后代读取的字段。
export function setupBaseStyleScope(def: Definition) {
  const scope = setupShadcnStyleScope04(def);
  def.context.provide(SHADCN_STYLE_SCOPE as never, (read) => {
    const style = read.get(scope);
    return style === 'inherit' ? {} : { style };
  });
  return scope;
}
