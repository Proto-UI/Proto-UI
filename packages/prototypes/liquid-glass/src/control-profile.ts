import { tw, type DefHandle, type WhenBuilder, type WhenExpr } from '@proto.ui/core';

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

/** The glass of a menu while `shown` holds: frosted with a mouse, as on macOS, and regular on touch. */
export function menuGlass(def: DefHandle<any, any>, shown: (w: WhenBuilder<any>) => WhenExpr<any>) {
  def.rule({
    when: (w) => w.all(shown(w), w.not(w.meta('preference.controlProfile').eq('fine'))),
    intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
  });
  def.rule({
    when: (w) => w.all(shown(w), w.meta('preference.controlProfile').eq('fine')),
    intent: (i) => i.feedback.material.use({ intent: 'liquid-glass', variant: 'frosted' }),
  });
}
