import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';
import {
  DISCLOSURE_HELD,
  DISCLOSURE_ROW,
  DISCLOSURE_ROW_FINE,
  renderDisclosureArrow,
} from '../disclosure-row';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';

export default definePrototype({
  name: 'liquid-glass-collapsible-trigger',
  setup(def) {
    const { expanded, disabled, pressed, focusVisible } = asCollapsibleTrigger();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(DISCLOSURE_ROW) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(DISCLOSURE_ROW_FINE) });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled) && read.get(profile) !== 'fine',
      style: tw(DISCLOSURE_HELD),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED),
    });
    return (r) => {
      const fine = r.get(profile) === 'fine';
      const arrow = renderDisclosureArrow(r, { open: r.get(expanded), rtl: false, fine });
      return r.el('div', {}, fine ? [arrow, r.slot()] : [r.slot(), arrow]);
    };
  },
});
