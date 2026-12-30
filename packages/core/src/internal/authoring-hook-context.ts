import type { AsHookRuntime, AsHookTraceEntry, PrototypeModuleDeclaration } from '../prototype';
import type { DefHandle } from '../handles';

// 发现模块时只读取 Hook 的静态声明，不运行依赖宿主的 setup。
type ModuleProbe = { declarations: Set<PrototypeModuleDeclaration>; stub: unknown };
export let activeModuleProbe: ModuleProbe | undefined;
export function setModuleProbe(probe: ModuleProbe | undefined) {
  activeModuleProbe = probe;
}

export type ActiveAsHookContext = Readonly<{
  def: DefHandle<any, any>;
  rt: AsHookRuntime;
  facades: Record<string, unknown>;
  ports: Record<string, unknown>;
  /** Runtime callback scope, used by async task continuations that publish outside host callbacks. */
  invokeInCallbackScope?(fn: () => void): void;
}>;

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
