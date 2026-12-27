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

const SIZE_TOKENS: Record<BrutalistToggleGroupSize, string> = {
  default: 'h-10 min-w-10 px-3 text-sm',
  sm: 'h-9 min-w-9 px-2.5 text-[0.8rem]',
  lg: 'h-11 min-w-11 px-4 text-sm',
};

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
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
        'relative rounded-base border-2 border-black bg-secondary-background text-foreground inline-flex min-w-0 items-center justify-center gap-1 font-heading font-bold whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    for (let i = 0; i < SIZES.length; i++) {
      const size = SIZES[i]!;
      def.rule({
        when: (read) => read.get(resolvedSize) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(resolvedVariant) === 'default' &&
        !read.get(joined) &&
        !read.get(active) &&
        !read.get(hovered),
      style: tw('border-transparent bg-secondary-background'),
    });
    def.rule({
      when: (read) =>
        read.get(resolvedVariant) === 'outline' && !read.get(active) && !read.get(hovered),
      style: tw('border-black bg-background'),
    });
    def.rule({
      when: (read) => read.get(joined),
      style: tw('rounded-none border-black'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(first) && read.get(axis) === 'horizontal',
      style: tw('rounded-l-[5px]'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(last) && read.get(axis) === 'horizontal',
      style: tw('rounded-r-[5px]'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(first) && read.get(axis) === 'vertical',
      style: tw('rounded-t-[5px]'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(last) && read.get(axis) === 'vertical',
      style: tw('rounded-b-[5px]'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(hasPrevious) && read.get(axis) === 'horizontal',
      style: tw('ml-[-2px]'),
    });
    def.rule({
      when: (read) => read.get(joined) && read.get(hasPrevious) && read.get(axis) === 'vertical',
      style: tw('mt-[-2px]'),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(active) && !read.get(disabled),
      style: tw('border-black bg-main/20 text-foreground z-10'),
    });
    def.rule({
      when: (read) => read.get(active),
      style: tw('border-black bg-main text-main-foreground shadow-[inset_0_0_0_2px_#000] z-10'),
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
    return (r) => r.slot();
  },
});
