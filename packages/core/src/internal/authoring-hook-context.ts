import type { AsHookRuntime, AsHookTraceEntry, PrototypeModuleDeclaration } from '../prototype';
import type { DefHandle } from '../handles';

export type ActiveAsHookContext = Readonly<{
  def: DefHandle<any, any>;
  rt: AsHookRuntime;
  facades: Record<string, unknown>;
  ports: Record<string, unknown>;
  /** Runtime callback scope, used by async task continuations that publish outside host callbacks. */
  invokeInCallbackScope?(fn: () => void): void;
}>;

// 探测期间仅读取静态模块，避免在没有宿主的情况下安装 hook。
export const hookModuleProbe: {
  current: { modules: Set<PrototypeModuleDeclaration>; stub: unknown } | undefined;
} = { current: undefined };

const activeAsHookContexts: ActiveAsHookContext[] = [];
const asHookRuntimeByDef = new WeakMap<object, AsHookRuntime>();
const asHookTraces = new WeakMap<object, AsHookTraceEntry[]>();

export function asHookTrace(proto: object): AsHookTraceEntry[] {
  let list = asHookTraces.get(proto);
  if (!list) {
    asHookTraces.set(proto, (list = []));
    if (!Object.hasOwn(proto, '__asHooks')) {
      try {
        Object.defineProperty(proto, '__asHooks', { get: () => Object.freeze(list!.slice()) });
      } catch {}
    }
  }
  return list;
}

export function enterActiveAsHookContext(ctx: ActiveAsHookContext): void {
  activeAsHookContexts.push(ctx);
}

export function exitActiveAsHookContext(): void {
  activeAsHookContexts.pop();
}

export function getActiveAsHookContext(name: string): ActiveAsHookContext {
  const ctx = activeAsHookContexts.at(-1);
  if (!ctx) {
    throw new Error(`[AsHook] no active setup context for ${name}.`);
  }
  return ctx;
}

export function tryGetActiveAsHookContext(): ActiveAsHookContext | undefined {
  return activeAsHookContexts.at(-1);
}

export function bindAsHookRuntime(def: object, runtime: AsHookRuntime): void {
  asHookRuntimeByDef.set(def, runtime);
}

export function getAsHookRuntime(def: object): AsHookRuntime | undefined {
  return asHookRuntimeByDef.get(def);
}
