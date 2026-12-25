import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asToggleGroupItem,
  TOGGLE_GROUP_FAMILY,
} from '@proto.ui/prototypes-base/toggle-group/item/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { TYPE_FOOTNOTE, TYPE_SUBHEAD } from '../type-scale';
import type {
  LiquidGlassToggleGroupItemExposes,
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupSize,
} from './types';
import { SEGMENTS_FAMILY, TOGGLE_GROUP_VISUAL_CONTEXT } from './visual';
export type { LiquidGlassToggleGroupItemExposes, LiquidGlassToggleGroupItemProps };

const VARIANTS = ['regular', 'prominent'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;
// Segments 24, 28 and 36 high in a track that adds 4.
const SIZE_TOKENS: Record<LiquidGlassToggleGroupSize, string> = {
  sm: `px-2.5 py-[3px] ${TYPE_FOOTNOTE}`,
  default: `px-3.5 py-[5px] ${TYPE_FOOTNOTE}`,
  lg: `px-4 py-2 ${TYPE_SUBHEAD}`,
};

/**
 * One segment. The indicator marks the selected one and lies under the labels. Without an indicator,
 * or with more than one selected item, each selected item paints itself.
 */
export default definePrototype({
  name: 'liquid-glass-toggle-group-item',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, optional: true },
      size: { type: 'enum', options: SIZES, optional: true },
    });
    const { active, disabled, focusVisible } = asToggleGroupItem();
    def.anatomy.claim(SEGMENTS_FAMILY, { role: 'item' });
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_CONTEXT);
    const contrast = def.meta.preference('preference.contrast');

    const hasIndicator = def.state.define<boolean>('hasIndicator', { initialize: () => false });
    def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'indicator', (run, parts) =>
      run.set(hasIndicator, parts.length > 0)
    );
    const marked = def.derive('marked', (read) => {
      const group = read.get(visual);
      return read.get(hasIndicator) && group.kind === 'some' && group.value.single;
    });
    const vertical = def.derive('vertical', (read) => {
      const group = read.get(visual);
      return group.kind === 'some' && group.value.orientation === 'vertical';
    });
    const prominent = def.derive('prominent', (read) => {
      const own = read.get(props.variant);
      const group = read.get(visual);
      if (own.kind === 'present') return own.value === 'prominent';
      return group.kind === 'some' && group.value.variant === 'prominent';
    });
    const size = def.derive('size', (read): LiquidGlassToggleGroupSize => {
      const own = read.get(props.size);
      const group = read.get(visual);
      if (own.kind === 'present') return own.value;
      return group.kind === 'some' ? group.value.size : 'default';
    });
    // The mark leaves the track only under a hand on the selected segment, not on another one.
    def.event.on(
      'pointer.down',
      def.action('holdMark', (run) => {
        if (!run.get(active) || run.get(disabled) || !run.get(marked)) return;
        const groups = run.anatomy.order.partsOf(SEGMENTS_FAMILY, 'root');
        if (groups.length > 0) groups.at(0).call('hold');
      })
    );

    def.rule({
      when: () => true,
      style: tw(
        'relative z-10 inline-flex box-border min-w-0 items-center justify-center gap-1.5 rounded-full bg-transparent font-medium text-foreground whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({ when: (read) => read.get(vertical), style: tw('rounded-[14px]') });
    for (let i = 0; i < SIZES.length; i++) {
      const option = SIZES[i]!;
      def.rule({ when: (read) => read.get(size) === option, style: tw(SIZE_TOKENS[option]) });
    }
    def.rule({ when: (read) => read.get(active), style: tw('font-semibold') });
    def.rule({
      when: (read) => read.get(active) && !read.get(marked) && !read.get(prominent),
      style: tw('bg-segmented-selected'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(marked) && read.get(prominent),
      style: tw('bg-primary'),
    });
    // The label is dark while the tinted mark is clear glass.
    def.rule({
      when: (read) => {
        const group = read.get(visual);
        const lifted = group.kind === 'some' && group.value.lifted;
        return read.get(active) && read.get(prominent) && !(read.get(marked) && lifted);
      },
      style: tw('text-primary-foreground'),
    });
    def.rule({
      when: (read) => read.get(active) && read.get(contrast) === 'more',
      style: tw('ring-1 ring-inset ring-foreground'),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED, 'text-disabled-foreground'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
