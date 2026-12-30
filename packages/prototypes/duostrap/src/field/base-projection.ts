import { defineHook, type DefHandle, type Prototype, type StyleHandle } from '@proto.ui/core';

export type BaseStyleHandle = StyleHandle;

// 0.3 的 Base hook 无法参与 Authoring 的模块探测。保留原对象，让 Adapter 仍能识别它。
export function projectBase<P extends object, E>(
  prototype: unknown,
  modules?: readonly unknown[]
): Prototype<P, E> {
  if (modules !== undefined && modules.length > 0) {
    const target = prototype as { modules?: readonly unknown[] };
    const merged: unknown[] = [];
    const existing = target.modules;
    if (existing !== undefined) {
      for (let i = 0; i < existing.length; i += 1) merged.push(existing[i]);
    }
    for (let i = 0; i < modules.length; i += 1) {
      const module = modules[i];
      let found = false;
      for (let j = 0; j < merged.length; j += 1) {
        if (merged[j] === module) {
          found = true;
          break;
        }
      }
      if (!found) merged.push(module);
    }
    Object.defineProperty(target, 'modules', {
      value: merged,
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  return prototype as Prototype<P, E>;
}

// 在调用点声明规则，CLI 才能同时追踪 Base 句柄和样式选择器。
export const useBaseVisual = defineHook<{}, {}, {}, (def: DefHandle<{}>) => void>({
  name: 'duostrap-base-visual',
  setup: (def, paint) => paint(def),
});
