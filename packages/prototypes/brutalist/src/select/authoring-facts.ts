import { defineHook, delay, tw as baseTw, type DefHandle, type DelayTask } from '@proto.ui/core';
import { text, tw, type Definition, type ReadHandle } from '@proto.ui/core/authoring';
import { BRUTALIST_ACTION_MOTION_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

// 与 Base 公开状态一样，状态驱动的样式需要保留预设选择器。
// 在调用点声明规则，CLI 才能同时追踪 Base 句柄和样式选择器。
export const useBaseVisual = defineHook<
  Record<string, any>,
  Record<string, any>,
  {},
  (def: DefHandle<Record<string, any>, Record<string, any>>, tw: typeof baseTw) => void
>({
  name: 'brutalist-base-visual',
  setup: (def, paint) => paint(def, baseTw),
});

export function missingBaseState(part: string): never {
  throw new Error(`[brutalist-${part}] Required inherited state is unavailable.`);
}

// Base 以 YYYY-MM-DD 提供有效日期。保留个位日期不补零的展示规则。
export function dayLabel(date: string): string {
  return text.sliceUtf16(date, text.sliceUtf16(date, 8, 9) === '0' ? 9 : 8, 10);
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
