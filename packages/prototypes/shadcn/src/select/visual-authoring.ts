import { createContextKey, type Definition, type ReadHandle } from '@proto.ui/core/authoring';

export type SelectVisualContextValue = {
  phase: string;
  side: string;
  position: string;
};

/** Portable 0.4 projection of Select Content visual state for compiled leaves. */
export const SELECT_VISUAL_04 =
  createContextKey<SelectVisualContextValue>('shadcn-select-visual-04');

/** cn-select-group scroll margin and padding per pinned recipe. */
export const SELECT_GROUP_RECIPES = [
  ['vega', 'scroll-my-1 p-1'],
  ['nova', 'scroll-my-1 p-1'],
  ['maia', 'scroll-my-1 p-1'],
  ['lyra', 'scroll-my-1'],
  ['mira', 'scroll-my-1 p-1'],
  ['luma', 'scroll-my-1.5 p-1.5'],
  ['sera', 'scroll-my-1.5 p-1.5'],
  ['rhea', 'scroll-my-1.5 p-1'],
] as const;

/** cn-select-label padding and emphasis per pinned recipe. */
export const SELECT_LABEL_RECIPES = [
  ['vega', 'px-2 py-1.5 text-xs text-muted-foreground'],
  ['nova', 'px-1.5 py-1 text-xs text-muted-foreground'],
  ['maia', 'px-3 py-2.5 text-xs text-muted-foreground'],
  ['lyra', 'px-2 py-2 text-xs text-muted-foreground'],
  ['mira', 'px-2 py-1.5 text-xs text-muted-foreground'],
  ['luma', 'px-3 py-2.5 text-xs text-muted-foreground'],
  ['sera', 'px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground'],
  ['rhea', 'px-2 py-1 text-xs text-muted-foreground'],
] as const;

/** cn-select-separator spacing for translucent styles. */
export const SELECT_SEPARATOR_RECIPES = [
  ['vega', 'pointer-events-none mx-0 my-1 h-px bg-foreground/5'],
  ['nova', 'pointer-events-none mx-0 my-1 h-px bg-foreground/5'],
  ['maia', 'pointer-events-none mx-0 my-1 h-px bg-foreground/5'],
  ['lyra', 'pointer-events-none mx-0 h-px bg-foreground/5'],
  ['mira', 'pointer-events-none mx-0 my-1 h-px bg-foreground/5'],
  ['luma', 'pointer-events-none mx-0 my-1.5 h-px bg-foreground/5'],
  ['sera', 'pointer-events-none mx-0 my-1.5 h-px bg-foreground/5'],
  ['rhea', 'pointer-events-none mx-0 my-1 h-px bg-foreground/5'],
] as const;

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
