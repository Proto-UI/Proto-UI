import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import { OUTLINE_ARROW, OUTLINE_ARROW_FINE, disclosureArrow } from '../disclosure-row';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';

const ARROW = 'pointer-events-none flex shrink-0 items-center transition-transform duration-200';

/** The arrow of a row. It lies on the end of its Item, or on the start of it on macOS. */
export default definePrototype({
  name: 'liquid-glass-tree-toggle',
  setup(def) {
    const { expanded, disabled, focusVisible, rtl } = asTreeToggle();
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({ when: () => true, style: tw(OUTLINE_ARROW) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(OUTLINE_ARROW_FINE) });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('text-muted-foreground', COMMAND_DISABLED),
    });
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el(
          'span',
          {
            style: !r.get(expanded)
              ? tw(ARROW, 'motion-reduce:transition-none', 'rotate-0')
              : r.get(rtl)
                ? tw(ARROW, 'motion-reduce:transition-none', '-rotate-90')
                : tw(ARROW, 'motion-reduce:transition-none', 'rotate-90'),
          },
          [disclosureArrow(r, r.get(profile) === 'fine', r.get(rtl))]
        ),
      ]);
  },
});
