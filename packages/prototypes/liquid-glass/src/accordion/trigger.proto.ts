import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionTrigger } from '@proto.ui/prototypes-base/accordion';
import {
  DISCLOSURE_HELD,
  DISCLOSURE_ROW,
  DISCLOSURE_ROW_FINE,
  renderDisclosureArrow,
} from '../disclosure-row';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';

export default definePrototype({
  name: 'liquid-glass-accordion-trigger',
  setup(def) {
    const { expanded, disabled, collapseBlocked, pressed, focusVisible, rtl } =
      asAccordionTrigger();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(DISCLOSURE_ROW) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(DISCLOSURE_ROW_FINE) });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        !read.get(disabled) &&
        !read.get(collapseBlocked) &&
        read.get(profile) !== 'fine',
      style: tw(DISCLOSURE_HELD),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({ when: (read) => read.get(collapseBlocked), style: tw('cursor-default') });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED),
    });
    return (r) => {
      const fine = r.get(profile) === 'fine';
      const arrow = renderDisclosureArrow(r, { open: r.get(expanded), rtl: r.get(rtl), fine });
      return r.el('div', {}, fine ? [arrow, r.slot()] : [r.slot(), arrow]);
    };
  },
});
