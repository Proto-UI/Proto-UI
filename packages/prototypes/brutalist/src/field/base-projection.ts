import { defineHook, type DefHandle, type Prototype, type RuleSpec } from '@proto.ui/core';
import type { StyleTokens } from '@proto.ui/core/authoring';

// 仅对仍依赖 Core 句柄的共享视觉函数及常驻动效使用。
export function defineBaseVisual<P extends object, E, Args extends unknown[]>(
  name: string,
  paint: (def: DefHandle<P, E>, ...args: Args) => void
) {
  const useVisual = defineHook<P, E, {}, Args>({
    name,
    setup: (def, args) => paint(def, ...args),
  });
  return (...args: Args) => useVisual(args);
}

// 0.3 的 Base hook 无法参与 Authoring 的模块探测。保留原对象，让 Adapter 仍能识别它。
export function projectBase<P extends object, E>(
  prototype: Prototype,
  modules?: Prototype['modules']
): Prototype<P, E> {
  if (modules?.length) prototype.modules = [...new Set([...(prototype.modules ?? []), ...modules])];
  return prototype as Prototype<P, E>;
}

// 旧 Base 返回借用的 State，不能交给 read.get。由原规则系统订阅，保留公开状态选择器。
type BaseStyle = { when: RuleSpec<{}>['when']; style: StyleTokens };
export const useBaseStyles = defineHook<{}, {}, {}, readonly (BaseStyle | undefined)[]>({
  name: 'brutalist-base-styles',
  setup(def, rules) {
    for (const rule of rules) {
      if (!rule) continue;
      const { when, style } = rule;
      def.rule({ when, intent: (intent) => intent.feedback.style.use(style) });
    }
  },
});
