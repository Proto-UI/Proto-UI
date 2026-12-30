import type { ActionContext, Definition } from '@proto.ui/core/authoring';
import type { DialogOpenFocusReason } from './shared';

type OpenChange = { open: boolean; reason: string; focusReason: DialogOpenFocusReason };

export function defineOpenChange(def: Definition) {
  const event = def.expose.event<OpenChange>('openChange');
  // 桥接 action 的 Context 通知可同步重入。按请求顺序登记事件，
  // 等最外层更新完成后再交给同一个 action 提交。
  let pending: ((owner: ActionContext) => void) | undefined;
  return (run: ActionContext, change: OpenChange, publish: () => void) => {
    const previous = pending;
    pending = (owner) => {
      previous?.(owner);
      owner.emit(event, change);
    };
    try {
      publish();
      if (previous === undefined) {
        pending(run);
        pending = undefined;
      }
    } catch (error) {
      pending = previous;
      throw error;
    }
  };
}
