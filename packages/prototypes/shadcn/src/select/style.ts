import {
  SELECT_CONTEXT,
  type asSelectContent,
  type SelectContentProps,
} from '@proto.ui/prototypes-base/select';
import { defineHook, type DefHandle } from '@proto.ui/core';
import {
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from '../style-scope';
// P-SHADCN-SELECT-STYLE: every shared identifier is mapped for Select; the
// compatibility default remains new-york-v4 when nothing selects a profile.
export const SELECT_PROJECTED_STYLES = [
  'vega',
  'nova',
  'maia',
  'lyra',
  'mira',
  'luma',
  'sera',
  'rhea',
  'new-york-v4',
] as const satisfies readonly ShadcnStyleId[];
export function setupSelectStyle<Props extends ShadcnStyleProps, Exposes = Record<string, unknown>>(
  def: DefHandle<Props, Exposes>
) {
  return setupShadcnStyleSelection(def, 'new-york-v4', {
    supportedStyles: SELECT_PROJECTED_STYLES,
  });
}

// 在 Base 同步更新期间传播样式，保留后代的组合校验错误。
export const useSelectScope = defineHook<ShadcnStyleProps>({
  name: 'use-shadcn-select-scope',
  setup: setupShadcnStyleScope,
});

// Base 的默认值栈优先于属性声明。通过同一 Hook 会话覆盖定位策略并同步结束零时长退出。
export const useSelectContentPolicy = defineHook<
  SelectContentProps,
  {},
  {},
  ReturnType<typeof asSelectContent>
>({
  name: 'use-shadcn-select-content-policy',
  setup(def, select) {
    def.props.setDefaults({ position: 'item-aligned', align: 'center', sideOffset: 0 });
    let disposed = false;
    def.lifecycle.onBeforeDispose(() => {
      disposed = true;
    });
    def.context.subscribe(SELECT_CONTEXT, (run, next) => {
      if (next.open || disposed) return;
      if (
        !run.context.read(SELECT_CONTEXT).open &&
        select.asTransition.transitionState.get() === 'leaving'
      )
        select.asTransition.controls.complete();
    });
  },
});
