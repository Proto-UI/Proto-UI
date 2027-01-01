import { createContextKey, tw, type Definition } from '@proto.ui/core/authoring';

/** The Root says to its editor and slots whether the code is shown as invalid. */
export const INPUT_OTP_INVALID = createContextKey<boolean>('shadcn-input-otp-invalid');

/** What the code editors add to the paint of the Input. */
export function setupCodeInputVisual(def: Definition) {
  const motion = def.meta.preference('preference.reducedMotion');
  def.rule({ when: () => true, style: tw('block flex-1 mr-2 tabular-nums') });
  def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
}
