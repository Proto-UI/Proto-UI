import { defineHook, delay, type DefHandle, type DelayTask } from '@proto.ui/core';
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

// Base 的 0.3 hook 只把状态作为借用句柄交出，0.4 的渲染器无法从它们读取依赖。
// 这里保留 Base 为唯一写入方，在视图更新时把当前值采样到 0.4 状态，
// 让 `renderer.get` 获得可追踪的读取。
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
    // Base 在同一轮里同步关闭或重入；像 0.3 视图那样延后一个宏任务再重绘。
    task?.cancel();
    task = delay(0, () => {
      task = null;
      run.update();
    });
  });
  // 延后重绘的事实不在挂载时采样：它和 0.3 视图一样，等 Base 的选中事件延后一拍才换值。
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
