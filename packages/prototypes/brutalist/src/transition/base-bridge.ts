import { defineAsHook, type Prototype } from '@proto.ui/core';
import type { Definition } from '@proto.ui/core/authoring';

// Authoring 的编译器声明只表示原型身份。公开 props 和 exposes 使用 Base 的泛型类型。
export type { Prototype };

// 通过 asHook 安装已有原型，保留其模块和渲染，不在作者代码里直接调用 setup。
export function asPart<Props extends object, Exposes>(
  part: Prototype<Props, Exposes>,
  name: string
) {
  return defineAsHook({ ...part, name });
}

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
