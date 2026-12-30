import { defineHook, type DefHandle } from '@proto.ui/core';

export type { Prototype } from '@proto.ui/core';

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

// 在调用点声明规则，CLI 才能同时追踪 Base 句柄和样式选择器。
export const useBaseVisual = defineHook<{}, {}, {}, (def: DefHandle<{}>) => void>({
  name: 'brutalist-base-visual',
  setup: (def, paint) => paint(def),
});
