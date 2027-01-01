import type { ConsumedContext, Definition, Option } from '@proto.ui/core/authoring';
import type { OverlayDurations, OverlayTiming } from '../behaviors/overlay-presence';
import type { DrawerContextValue } from './authoring';

export type DrawerTiming = OverlayDurations | DraggedDurations;
/** The Drawer leaves in at most `draggedLeaveDuration` after a drag has closed it. */
type DraggedDurations = OverlayDurations & { draggedLeaveDuration: number };

export function drawerPresenceTiming(
  def: Definition,
  drawer: ConsumedContext<Option<DrawerContextValue>>,
  timing: DrawerTiming
): OverlayTiming {
  if (!('draggedLeaveDuration' in timing)) return timing;
  const hurries = def.derive<boolean>('leavesAfterDrag', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.requestReason === 'drag.dismiss';
  });
  return { ...timing, hurry: { when: hurries, leaveDuration: timing.draggedLeaveDuration } };
}
