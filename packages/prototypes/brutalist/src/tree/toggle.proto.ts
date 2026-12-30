import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import { BRUTALIST_FOCUS_TOKENS } from '../style';
import { treeArrow } from './arrow';

const ARROW =
  'pointer-events-none flex shrink-0 items-center transition-transform duration-150 motion-reduce:transition-none';

/** The arrow of a row. It lies on the start of its Item, whichever of the two comes first. */
export default definePrototype({
  name: 'brutalist-tree-toggle',
  setup(def) {
    const { expanded, disabled, focusVisible, rtl } = asTreeToggle();
    def.rule({
      when: () => true,
      style: tw(
        'relative z-10 order-first flex shrink-0 box-border w-7 -me-7 self-stretch items-center justify-center rounded-[3px] text-foreground cursor-pointer select-none outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-default') });
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el(
          'span',
          {
            style: !r.get(expanded)
              ? tw(ARROW, 'rotate-0')
              : r.get(rtl)
                ? tw(ARROW, '-rotate-90')
                : tw(ARROW, 'rotate-90'),
          },
          [treeArrow(r, r.get(rtl))]
        ),
      ]);
  },
});
