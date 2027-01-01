import { tw, type Definition, type StateHandle } from '@proto.ui/core/authoring';
import {
  setupOverlayPresence,
  type OverlayPresence,
  type OverlayTiming,
} from '../behaviors/overlay-presence';

/**
 * Keeps a menu panel while it leaves. A length of 0 still has its phase, so a click on a row that
 * closes the menu has its target until the end.
 */
export function menuPresence(
  def: Definition,
  open: StateHandle<boolean>,
  timing: OverlayTiming = { enterDuration: 0, leaveDuration: 0 }
): OverlayPresence {
  const { interrupt } = def.props.define({
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      default: 'reverse',
      empty: 'fallback',
    },
  });
  const presence = setupOverlayPresence(def, open, timing, interrupt, true);
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  return presence;
}
