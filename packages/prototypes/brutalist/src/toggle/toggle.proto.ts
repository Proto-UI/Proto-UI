import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggle } from '@proto.ui/prototypes-base/toggle/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
} from '../style';

export type BrutalistToggleSize = 'default' | 'sm' | 'lg';
export type BrutalistToggleVariant = 'default' | 'outline';

const TOGGLE_VARIANTS = ['default', 'outline'] as const;
const TOGGLE_SIZES = ['default', 'sm', 'lg'] as const;

const TOGGLE_BASE_TOKENS =
  'group/brutalist-toggle rounded-base border-2 border-black bg-secondary-background text-foreground inline-flex shrink-0 items-center justify-center gap-2 font-heading font-bold whitespace-nowrap select-none cursor-pointer';

const SIZE_TOKENS: Record<BrutalistToggleSize, string> = {
  default: `${TOGGLE_BASE_TOKENS} h-10 min-w-10 px-3 text-sm`,
  sm: `${TOGGLE_BASE_TOKENS} h-9 min-w-9 px-2.5 text-[0.8rem]`,
  lg: `${TOGGLE_BASE_TOKENS} h-11 min-w-11 px-4 text-sm`,
};

const ACTIVE_FRAME_TOKENS = 'shadow-[inset_0_0_0_2px_#000]';
const ACTIVE_PRESSED_FRAME_TOKENS = 'shadow-[inset_0_0_0_2px_#000]';

const toggle = definePrototype({
  // P-BRUTALIST-TOGGLE-ENTRY
  name: 'brutalist-toggle',
  setup(def) {
    // P-BRUTALIST-TOGGLE-BASE-INHERITANCE
    const { active, disabled, hovered, focusVisible, pressed } = asToggle();

    // P-BRUTALIST-TOGGLE-SIZE-PROP, P-BRUTALIST-TOGGLE-DEFAULTS
    const props = def.props.define({
      variant: { type: 'enum', options: TOGGLE_VARIANTS, default: 'default', empty: 'fallback' },
      size: { type: 'enum', options: TOGGLE_SIZES, default: 'default', empty: 'fallback' },
    });

    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-BRUTALIST-TOGGLE-VISUAL-GRAMMAR
    def.rule({
      when: () => true,
      style: tw(TOGGLE_BASE_TOKENS),
    });

    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });

    for (let i = 0; i < TOGGLE_SIZES.length; i++) {
      const size = TOGGLE_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    def.rule({
      when: (read) => read.get(props.variant) === 'outline' && !read.get(active),
      style: tw('bg-transparent'),
    });

    // P-BRUTALIST-TOGGLE-PAIR-INVARIANT — active pair
    def.rule({
      when: (read) => read.get(active),
      style: tw('bg-main text-main-foreground'),
    });
    // P-BRUTALIST-TOGGLE-ACTIVE-SIGNAL — an inset frame persists independently of color.
    def.rule({
      when: (read) => read.get(active) && !read.get(pressed),
      style: tw(ACTIVE_FRAME_TOKENS),
    });
    // P-BRUTALIST-TOGGLE-INTERACTION — hover feedback (non-active)
    def.rule({
      when: (read) => read.get(hovered) && !read.get(active) && !read.get(pressed),
      style: tw('bg-muted text-foreground border-black'),
    });
    // P-BRUTALIST-TOGGLE-INTERACTION — press (non-active)
    def.rule({
      when: (read) => read.get(pressed) && !read.get(active),
      style: tw('bg-main text-main-foreground border-black'),
    });
    // Keep the active inset marker and paired fill while pressed; no outer elevation applies.
    def.rule({
      when: (read) => read.get(active) && read.get(pressed),
      style: tw('border-black', ACTIVE_PRESSED_FRAME_TOKENS),
    });
    // P-BRUTALIST-TOGGLE-INTERACTION — focus-visible
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    // P-BRUTALIST-TOGGLE-INTERACTION — disabled
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toggle;
