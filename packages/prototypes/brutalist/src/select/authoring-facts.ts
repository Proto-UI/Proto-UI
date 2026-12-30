import { defineHook, type DefHandle } from '@proto.ui/core';
import { tw, type Definition } from '@proto.ui/core/authoring';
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

// Base 的旧 hook 只提供借用状态句柄。0.4 渲染直接读取句柄，并在状态变化后
// 合并到下一个微任务重绘，等 Base 完成同一轮状态同步再渲染。
export function watchBaseValue<T>(
  def: Definition,
  source: {
    get(): T;
    watch(listener: (run: { update(): void }, event: { type: string }) => void): () => void;
  }
): () => T {
  let disposed = false;
  let scheduled = false;
  const off = source.watch((run, event) => {
    if (event.type !== 'next' || disposed || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!disposed) run.update();
    });
  });
  def.lifecycle.onBeforeDispose(
    def.action('releaseBaseValue', () => {
      disposed = true;
      off();
    })
  );
  return () => source.get();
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
