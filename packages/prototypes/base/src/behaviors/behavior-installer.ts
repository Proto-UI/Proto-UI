import { defineAsHook, type AsHook, type Definition } from '@proto.ui/core/authoring';

/** 首次调用的 setup 可以捕获当前实例的配置。实际行为由调用方直接安装，保留其子级捕获。 */
export function createBehaviorInstaller<T>(
  name: string,
  projectHandle?: (captured: { getState?(name: string): unknown }, installed: T) => T
) {
  const declarations = defineAsHook({
    name: `${name}Declarations`,
    setup() {
      return { hooks: new Map<string, AsHook<T>>() };
    },
  });
  return (setup: (def: Definition) => T) => {
    const { hooks } = declarations();
    if (!hooks.has(name)) hooks.set(name, defineAsHook({ name, setup, projectHandle }));
    return hooks.get(name)!();
  };
}
