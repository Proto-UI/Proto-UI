import type { DefHandle } from '@proto.ui/core';
import { DRAWER_CONTEXT } from '@proto.ui/prototypes-base/drawer';
import type { ShadcnStyleProps } from '../style-scope';

// 在 Base 消费同一次 Root 更新前，为 Content 和 Mask 选择相同的离场时长。
export function setupDrawerLeaveDuration<Props extends ShadcnStyleProps, Exposes>(
  def: DefHandle<Props, Exposes>
) {
  const duration = def.state.numberDiscrete('drawerLeaveDuration', 500);
  def.context.subscribe(DRAWER_CONTEXT, (_run, next) => {
    duration.set(!next.open && next.requestReason === 'drag.dismiss' ? 380 : 500);
  });
  return duration;
}
