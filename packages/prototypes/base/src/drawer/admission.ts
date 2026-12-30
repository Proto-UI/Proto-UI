import { defineHook, type RunHandle } from '@proto.ui/core';
import { DRAWER_CONTEXT } from './shared';
import type { DrawerRootExposes, DrawerRootProps } from './types';

// 释放通知可同步接纳下一项。0.4 action 在重入时返回 queued，无法在调用栈内
// 交付数字租约。这里保留同步方法，所有开关和输入仍由 Root 的 action 处理。
export const useDrawerAdmission = defineHook<DrawerRootProps, DrawerRootExposes>({
  name: 'useDrawerAdmission',
  setup(def) {
    let current: RunHandle<DrawerRootProps> | undefined;
    let contentId: string | null = null;
    let generation = 0;
    def.lifecycle.onCreated((run) => {
      current = run;
    });
    def.lifecycle.onBeforeDispose(() => {
      current = undefined;
      contentId = null;
      generation++;
    });
    const publish = (admitted: boolean) => {
      current?.context.update(DRAWER_CONTEXT, (prev) => ({ ...prev, contentAdmitted: admitted }));
    };
    def.expose.method('__admitContent', (instanceId) => {
      if (current === undefined)
        throw new Error('[Drawer] Content admission requires a live Root.');
      if (contentId !== null && contentId !== instanceId)
        throw new Error('[Drawer] Only one live Content may be admitted by a Root.');
      if (contentId === instanceId) return generation;
      contentId = instanceId;
      const accepted = ++generation;
      try {
        publish(true);
      } catch (error) {
        if (contentId === instanceId && generation === accepted) {
          contentId = null;
          generation++;
          try {
            publish(false);
          } catch (rollbackError) {
            throw new AggregateError(
              [error, rollbackError],
              '[Drawer] Admission publication and rollback failed.'
            );
          }
        }
        throw error;
      }
      if (contentId !== instanceId || generation !== accepted)
        throw new Error('[Drawer] Content admission was interrupted.');
      return accepted;
    });
    def.expose.method('__releaseContent', (instanceId, lease) => {
      if (current === undefined || contentId !== instanceId || generation !== lease) return;
      contentId = null;
      generation++;
      publish(false);
    });
  },
});
