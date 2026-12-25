import { tw, type DefHandle } from '@proto.ui/core';

/**
 * What a part changes for a pointer, after macOS 26. Its base style is the touch form, which also
 * stands where the profile is unknown. Call this after the base style and before state rules.
 */
export function pointerForm(def: DefHandle<any, any>, style: string) {
  def.rule({
    when: (w) => w.meta('preference.controlProfile').eq('fine'),
    intent: (i) => i.feedback.style.use(tw(style)),
  });
}
