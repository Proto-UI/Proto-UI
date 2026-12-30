import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asToggleGroupItem,
  TOGGLE_GROUP_FAMILY,
} from '@proto.ui/prototypes-base/toggle-group/item/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { TYPE_FINE_BODY, TYPE_FINE_SMALL, TYPE_FOOTNOTE, TYPE_SUBHEAD } from '../type-scale';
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
  sm: `min-h-6 px-2.5 py-[3px] ${TYPE_FOOTNOTE}`,
  default: `min-h-7 px-3.5 py-[5px] ${TYPE_FOOTNOTE}`,
  lg: `min-h-9 px-4 py-2 ${TYPE_SUBHEAD}`,
};
// 20, 24 and 28 in a window of macOS 26, where the track adds nothing.
const FINE_TOKENS: Record<LiquidGlassToggleGroupSize, string> = {
  sm: `min-h-5 px-2.5 py-[3px] ${TYPE_FINE_SMALL}`,
  default: `min-h-6 px-3 py-1 ${TYPE_FINE_BODY}`,
  lg: `min-h-7 px-3.5 py-1.5 ${TYPE_FINE_BODY}`,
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
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const colorScheme = def.meta.preference('preference.colorScheme');

    const hasIndicator = def.state.define<boolean>('hasIndicator', { initialize: () => false });
    const seek = def.action('seekIndicator', (run) =>
      run.set(
        hasIndicator,
        run.get(visual).kind === 'some' &&
          run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'indicator').length > 0
      )
    );
    def.lifecycle.onCreated(seek);
    def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'indicator', (run, marks) =>
      run.set(hasIndicator, marks.length > 0)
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
      if (read.get(profile) === 'fine') return true;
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
        const marks = run.anatomy.order.partsOf(SEGMENTS_FAMILY, 'indicator');
        if (marks.length > 0) marks.at(0).call('hold');
      })
    );

    def.rule({
      when: () => true,
      style: tw(
        'relative z-10 inline-flex box-border min-w-0 items-center justify-center gap-1.5 rounded-full bg-transparent font-normal text-foreground whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({ when: (read) => read.get(vertical), style: tw('rounded-[14px]') });
    for (let i = 0; i < SIZES.length; i++) {
      const option = SIZES[i]!;
      def.rule({ when: (read) => read.get(size) === option, style: tw(SIZE_TOKENS[option]) });
    }
    for (let i = 0; i < SIZES.length; i++) {
      const option = SIZES[i]!;
      def.rule({
        when: (read) => read.get(profile) === 'fine' && read.get(size) === option,
        style: tw(FINE_TOKENS[option], 'rounded-[6px]'),
      });
    }
    def.rule({ when: (read) => read.get(active), style: tw('font-medium') });
    def.rule({
      when: (read) => read.get(active) && !read.get(marked) && !read.get(prominent),
      style: tw('bg-segmented-selected'),
    });
    def.rule({
      when: (read) =>
        read.get(active) &&
        !read.get(marked) &&
        !read.get(prominent) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-segmented-mark/47'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(marked) && read.get(prominent),
      style: tw('bg-primary'),
    });
    def.rule({
      when: (read) => read.get(active) && read.get(prominent),
      style: tw('text-primary-foreground'),
    });
    def.rule({
      when: (read) => read.get(active) && read.get(contrast) === 'more',
      style: tw('ring-1 ring-inset ring-foreground'),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    def.rule({ when: (read) => read.get(disabled), style: tw(COMMAND_DISABLED) });
    // On the blue mark of the indicator the label stays light.
    def.rule({
      when: (read) =>
        read.get(disabled) && !(read.get(active) && read.get(marked) && read.get(prominent)),
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled) && read.get(active) && !read.get(marked),
      style: tw('bg-muted'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
