import { defineHook, type DefHandle, type Prototype } from '@proto.ui/core';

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

// 在调用点声明规则，CLI 才能同时追踪 Base 句柄和样式选择器。
export const useBaseVisual = defineHook<{}, {}, {}, (def: DefHandle<{}>) => void>({
  name: 'brutalist-base-visual',
  setup: (def, paint) => paint(def),
});
