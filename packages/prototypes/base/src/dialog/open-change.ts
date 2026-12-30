import type { ActionContext, Definition } from '@proto.ui/core/authoring';
import type { DialogOpenFocusReason } from './shared';

type OpenChange = { open: boolean; reason: string; focusReason: DialogOpenFocusReason };

export function defineOpenChange(def: Definition) {
  const event = def.expose.event<OpenChange>('openChange');
  const pending: OpenChange[] = [];
  // Context 通知可在桥接 action 提交前同步重入。入队时保留请求顺序，
  // 等最外层更新完成后再把所有事件交给同一个 action 提交。
  return (run: ActionContext, change: OpenChange, publish: () => void) => {
    const first = pending.length;
    pending.push(change);
    try {
      publish();
      if (first === 0) {
        for (const request of pending) run.emit(event, request);
        pending.length = 0;
      }
    } catch (error) {
      pending.length = first;
      throw error;
    }
  };
}
