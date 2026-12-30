import type { AsHook } from '@proto.ui/core/authoring';
import type { MaskBehavior } from './mask';

// C-AS-HOOK-0009-E/F：桥接安装会合并捕获结果。组合方只获得声明的子句柄，
// 同一实例重复调用仍返回同一引用。
export function projectHook<T extends object, H extends object>(
  hook: AsHook<T>,
  select: (capture: ReturnType<AsHook<T>>) => H
) {
  const handles = new WeakMap<object, H>();
  return Object.assign(
    (): H => {
      const capture = hook();
      const cached = handles.get(capture);
      if (cached) return cached;
      const handle = select(capture);
      handles.set(capture, handle);
      return handle;
    },
    { kind: hook.kind, definition: hook.definition, modules: hook.modules }
  );
}

export function projectMask(hook: AsHook<MaskBehavior>) {
  return projectHook(hook, (capture) => {
    const open = capture.getState?.('open');
    if (!open) throw new Error('[Mask] missing captured open state.');
    return { stateHandles: { open }, asTransition: capture.asTransition };
  });
}
