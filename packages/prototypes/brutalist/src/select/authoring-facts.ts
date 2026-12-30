import { defineHook, type DefHandle } from '@proto.ui/core';
import { tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { BRUTALIST_ACTION_MOTION_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

// 与 Base 公开状态一样，状态驱动的样式需要保留预设选择器。
const baseVisual = defineHook<{}, {}, {}, (def: DefHandle<{}>) => void>({
  name: 'brutalist-base-visual',
  setup: (def, paint) => paint(def),
});

export function useBaseVisual<P extends object = {}, E = {}>(
  paint: (def: DefHandle<P, E>) => void
): void {
  baseVisual(paint as (def: DefHandle<{}>) => void);
}

// Base 的旧 hook 只提供借用句柄。保留唯一写入方，在视图更新时采样给规则和渲染器。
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
  let pending = false;
  const off = source.watch((run, event) => {
    if (event.type !== 'next' || pending) return;
    if (!defer) return run.update();
    // 等待 Base 完成同步关闭或重入，避免中途重绘打断焦点交接。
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

/** Raised controls. Call it before the rules that carry the engage timing. */
export function setupBrutalistActionMotion04(def: Definition): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) !== 'no-preference',
    style: tw('transition-none'),
  });
}

/** Flat controls. Menu and list options stay immediate and do not use it. */
export function setupBrutalistFlatMotion04(def: Definition): void {
  const reducedMotion = def.meta.preference('preference.reducedMotion');
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
  });
}
