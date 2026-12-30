import { definePrototype, tw, type ActionContext } from '@proto.ui/core/authoring';
import {
  asToggleGroupItem,
  TOGGLE_GROUP_FAMILY,
} from '@proto.ui/prototypes-base/toggle-group/item/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
} from '../style';
import type {
  BrutalistToggleGroupItemExposes,
  BrutalistToggleGroupItemProps,
  BrutalistToggleGroupSize,
} from './types';
import { TOGGLE_GROUP_VISUAL_CONTEXT } from './visual';

const VARIANTS = ['default', 'outline'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;

type Look = 'bar' | 'tray' | 'keys';

/** With its frame, a group is as high as a Button: 40, 32 and 44 px. */
const SIZE_TOKENS: Record<Look, Record<BrutalistToggleGroupSize, string>> = {
  bar: {
    default: 'h-9 min-w-9 px-3 text-sm',
    sm: 'h-7 min-w-7 px-2.5 text-[0.8125rem]',
    lg: 'h-10 min-w-10 px-4 text-sm',
  },
  tray: {
    default: 'h-8 min-w-8 px-2.5 text-sm',
    sm: 'h-6 min-w-6 px-2 text-[0.8125rem]',
    lg: 'h-9 min-w-9 px-3.5 text-sm',
  },
  keys: {
    default: 'h-10 min-w-10 px-3 text-sm',
    sm: 'h-8 min-w-8 px-2.5 text-[0.8125rem]',
    lg: 'h-11 min-w-11 px-4 text-sm',
  },
};
const LOOK_TOKENS: Record<Look, string> = {
  bar: 'border-0 rounded-none bg-transparent',
  tray: 'border-2 border-transparent rounded-[3px] bg-transparent',
  keys: 'border-2 border-black rounded-base bg-secondary-background shadow-[2px_2px_0_0_#000]',
};
const LOOKS = ['bar', 'tray', 'keys'] as const;
const AXES = ['horizontal', 'vertical'] as const;
const START_TOKENS = { horizontal: 'rounded-l-[3px]', vertical: 'rounded-t-[3px]' } as const;
const END_TOKENS = { horizontal: 'rounded-r-[3px]', vertical: 'rounded-b-[3px]' } as const;
const LINE_TOKENS = {
  horizontal: 'border-l-2 border-black',
  vertical: 'border-t-2 border-black',
} as const;

export default definePrototype({
  name: 'brutalist-toggle-group-item',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, optional: true },
      size: { type: 'enum', options: SIZES, optional: true },
    });
    const { active, disabled, focused, focusVisible } = asToggleGroupItem();
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_CONTEXT);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const hovered = def.state.define<boolean>('brutalistToggleGroupHovered', {
      initialize: () => false,
    });
    const first = def.state.define<boolean>('brutalistToggleGroupFirst', {
      initialize: () => false,
    });
    const last = def.state.define<boolean>('brutalistToggleGroupLast', {
      initialize: () => false,
    });
    const hasPrevious = def.state.define<boolean>('brutalistToggleGroupPrevious', {
      initialize: () => false,
    });
    const axis = def.state.define<string>('brutalistToggleGroupAxis', {
      initialize: () => 'horizontal',
    });
    const resolvedVariant = def.state.define<string>('brutalistToggleGroupVariant', {
      initialize: () => 'default',
    });
    const resolvedSize = def.state.define<string>('brutalistToggleGroupSize', {
      initialize: () => 'default',
    });
    const joined = def.state.define<boolean>('brutalistToggleGroupJoined', {
      initialize: () => false,
    });

    const look = def.derive<Look>('brutalistToggleGroupLook', (read) =>
      read.get(joined) ? 'bar' : read.get(resolvedVariant) === 'outline' ? 'keys' : 'tray'
    );

    const applyVisual = (run: ActionContext) => {
      const consumed = run.get(visual);
      run.set(axis, consumed.kind === 'some' ? consumed.value.orientation : 'horizontal');
      const ownVariant = run.get(props.variant);
      run.set(
        resolvedVariant,
        ownVariant.kind === 'present'
          ? ownVariant.value
          : consumed.kind === 'some'
            ? consumed.value.variant
            : 'default'
      );
      const ownSize = run.get(props.size);
      run.set(
        resolvedSize,
        ownSize.kind === 'present'
          ? ownSize.value
          : consumed.kind === 'some'
            ? consumed.value.size
            : 'default'
      );
      run.set(joined, (consumed.kind === 'some' ? consumed.value.spacing : 1) === 0);
    };
    const clearEdges = (run: ActionContext) => {
      run.set(first, false);
      run.set(last, false);
      run.set(hasPrevious, false);
    };
    const syncOrder = (run: ActionContext, count: number) => {
      const index = run.anatomy.order.indexOfSelf(TOGGLE_GROUP_FAMILY);
      run.set(first, index === 0);
      run.set(last, index >= 0 && index === count - 1);
      run.set(hasPrevious, index > 0);
      applyVisual(run);
    };
    const syncVisual = def.action('syncVisual', (run) => {
      const consumed = run.get(visual);
      if (consumed.kind === 'some') {
        const parts = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
        syncOrder(run, parts.length);
        return;
      }
      applyVisual(run);
    });
    const withdrawEdges = def.action('withdrawEdges', (run) => clearEdges(run));
    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
    });
    const clearDisabledPointer = def.action('clearDisabledPointer', (run) => {
      if (run.get(disabled)) run.set(hovered, false);
    });

    def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', (run, parts) => {
      if (parts.length === 0) {
        clearEdges(run);
        applyVisual(run);
        return;
      }
      syncOrder(run, parts.length);
    });
    def.observe([visual, props.variant, props.size], syncVisual);
    def.lifecycle.onCreated(syncVisual);
    def.lifecycle.onUnmounted(withdrawEdges);
    def.lifecycle.onUnmounted(clearPointer);

    def.event.on(
      'pointer.enter',
      def.action('onPointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearPointer);
    def.event.on('pointer.cancel', clearPointer);
    def.observe(disabled, clearDisabledPointer);

    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex min-w-0 items-center justify-center gap-1.5 text-foreground font-sans font-medium whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    for (let i = 0; i < LOOKS.length; i++) {
      const kind = LOOKS[i]!;
      def.rule({
        when: (read) => read.get(look) === kind,
        style: tw(LOOK_TOKENS[kind]),
      });
      for (let j = 0; j < SIZES.length; j++) {
        const size = SIZES[j]!;
        def.rule({
          when: (read) => read.get(look) === kind && read.get(resolvedSize) === size,
          style: tw(SIZE_TOKENS[kind][size]),
        });
      }
    }
    // In a bar a line parts two choices, and the outer corners follow the inside of the frame.
    for (let i = 0; i < AXES.length; i++) {
      const side = AXES[i]!;
      def.rule({
        when: (read) => read.get(joined) && read.get(axis) === side && read.get(first),
        style: tw(START_TOKENS[side]),
      });
      def.rule({
        when: (read) => read.get(joined) && read.get(axis) === side && read.get(last),
        style: tw(END_TOKENS[side]),
      });
      def.rule({
        when: (read) => read.get(joined) && read.get(axis) === side && read.get(hasPrevious),
        style: tw(LINE_TOKENS[side]),
      });
    }
    def.rule({
      when: (read) => read.get(hovered) && !read.get(active) && !read.get(disabled),
      style: tw('bg-main/20'),
    });
    def.rule({
      when: (read) => read.get(active),
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (read) => read.get(active) && read.get(look) === 'tray',
      style: tw('border-black'),
    });
    def.rule({
      when: (read) => read.get(focused),
      style: tw('z-10'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS, 'z-10'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
