import { tw, type DefHandle, type State } from '@proto.ui/core';
import { POPUP_CLOSE_TOKENS, POPUP_OPEN_TOKENS, POPUP_SIDE_TOKENS } from './popup-paint';

// Pure paint shared with concrete authors that add their own public conditions.
// No hook, timer, state subscription or borrowed-state mutation is introduced.

export { POPUP_CLOSE_TOKENS, POPUP_OPEN_TOKENS, POPUP_SIDE_TOKENS };

export const POPUP_OPEN_MOTION = tw(POPUP_OPEN_TOKENS);
export const POPUP_CLOSE_MOTION = tw(POPUP_CLOSE_TOKENS);
export const POPUP_SIDE_MOTION = [
  ['top', tw(POPUP_SIDE_TOKENS.top)],
  ['bottom', tw(POPUP_SIDE_TOKENS.bottom)],
  ['left', tw(POPUP_SIDE_TOKENS.left)],
  ['right', tw(POPUP_SIDE_TOKENS.right)],
] as const;

/** Finite common popup CSS recipes at shadcn-ui/ui 3d98900e9b73.
 * Borrows the caller's actual open State. Installs no hook, timer, Transition,
 * positioning or focus owner, and never mutates the borrowed State.
 * Duration stays in the profile recipe and inherited Transition policy.
 * Requested-side paint is not proof of collision-resolved side/origin parity.
 */
export function setupPopupMotion(
  def: DefHandle<{ side?: 'top' | 'right' | 'bottom' | 'left' }>,
  open: State<boolean>
) {
  def.rule({
    when: (w) =>
      w.all(w.state(open).eq(true), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
    intent: (i) => i.feedback.style.use(POPUP_OPEN_MOTION),
  });
  def.rule({
    when: (w) =>
      w.all(w.state(open).eq(false), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
    intent: (i) => i.feedback.style.use(POPUP_CLOSE_MOTION),
  });
  for (const [side, animation] of POPUP_SIDE_MOTION) {
    def.rule({
      when: (w) =>
        w.all(w.prop('side').eq(side), w.not(w.meta('preference.reducedMotion').eq('reduce'))),
      intent: (i) => i.feedback.style.use(animation),
    });
  }
}
