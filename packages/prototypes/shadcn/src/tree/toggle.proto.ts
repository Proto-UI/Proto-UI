import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeToggle } from '@proto.ui/prototypes-base/tree';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { treeArrow } from './arrow';

const ARROW =
  'pointer-events-none flex shrink-0 items-center transition-transform duration-150 motion-reduce:transition-none';

const RADIUS = [
  ['vega', 'rounded-md'],
  ['nova', 'rounded-md'],
  ['maia', 'rounded-full'],
  ['lyra', 'rounded-none'],
  ['mira', 'rounded-md'],
  ['luma', 'rounded-full'],
  ['sera', 'rounded-none'],
  ['rhea', 'rounded-full'],
  ['new-york-v4', 'rounded-md'],
] as const;
const FOCUS = [
  ['vega', 'ring-3 ring-ring/50'],
  ['nova', 'ring-3 ring-ring/50'],
  ['maia', 'ring-3 ring-ring/50'],
  ['lyra', 'ring-1 ring-ring/50'],
  ['mira', 'ring-2 ring-ring/30'],
  ['luma', 'ring-3 ring-ring/30'],
  ['sera', 'ring-2 ring-ring/30'],
  ['rhea', 'ring-3 ring-ring/30'],
  ['new-york-v4', 'ring-3 ring-ring/50'],
] as const;

/** The arrow of a row. It lies on the start of its Item, whichever of the two comes first. */
export default definePrototype({
  name: 'shadcn-tree-toggle',
  setup(def) {
    const { expanded, disabled, hovered, focusVisible, rtl } = asTreeToggle();
    def.rule({
      when: () => true,
      style: tw(
        'relative z-10 order-first flex shrink-0 box-border w-7 -me-7 self-stretch items-center justify-center text-muted-foreground cursor-pointer select-none outline-none transition-colors'
      ),
    });
    const style = setupShadcnProfilePaint04(def, RADIUS, 'nova');
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('text-foreground'),
    });
    for (let i = 0; i < FOCUS.length; i++) {
      const profile = FOCUS[i]![0];
      const tokens = FOCUS[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50 cursor-default'),
    });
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
