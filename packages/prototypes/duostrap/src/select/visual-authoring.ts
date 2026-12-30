import {
  defineHook,
  delay,
  type DelayTask,
  type StyleHandle,
  type WhenBuilder,
  type WhenExpr,
} from '@proto.ui/core';
import type { Definition, ReadHandle } from '@proto.ui/core/authoring';
import { setupButtonVisual } from '../button/visual';

type AnyProps = Record<string, unknown>;

/**
 * Base 的 0.3 hook 只把状态作为借用句柄交出，0.4 的渲染器无法从它们读取依赖。
 * 这里保留 Base 为唯一写入方，在视图更新时把当前值采样到 0.4 状态，
 * 让 `renderer.get` 获得可追踪的读取。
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

export interface DuostrapVisualRule {
  when: (w: WhenBuilder<AnyProps>) => WhenExpr<AnyProps>;
  style: StyleHandle;
}

/**
 * 状态条件样式仍然写成挂在 Base 借出句柄上的 0.3 规则：只有 `eq(state, literal)`
 * 形状的 0.3 规则会被 rule-expose-state-web 降成 `data-[…]` 选择器变体，
 * 0.4 的布尔谓词规则只会得到运行时才决定的普通类名。
 */
export const useVisualRules = defineHook<AnyProps, AnyProps, {}, readonly DuostrapVisualRule[]>({
  name: 'use-duostrap-visual-rules',
  mode: 'multiple',
  setup(def, rules) {
    for (const rule of rules)
      def.rule({ when: rule.when, intent: (i) => i.feedback.style.use(rule.style) });
  },
});

type ButtonVisualFacts = Parameters<typeof setupButtonVisual>[1];

/** The shared `.btn` paint, installed through the same 0.3 rule path it always used. */
export const useButtonVisual = defineHook<
  AnyProps,
  AnyProps,
  {},
  { state: ButtonVisualFacts; variant?: 'default' | 'primary' }
>({
  name: 'use-duostrap-button-visual',
  mode: 'multiple',
  setup(def, options) {
    setupButtonVisual(def, options.state, options.variant ?? 'default');
  },
});
