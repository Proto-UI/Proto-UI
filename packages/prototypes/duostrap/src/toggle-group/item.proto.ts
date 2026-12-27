import { definePrototype, tw, type ActionContext } from '@proto.ui/core/authoring';
import {
  asToggleGroupItem,
  TOGGLE_GROUP_FAMILY,
} from '@proto.ui/prototypes-base/toggle-group/item/proto';
import type { DuostrapToggleGroupSize, DuostrapToggleGroupVariant } from './types';
import { TOGGLE_GROUP_VISUAL_AXIS } from './visual';

const VARIANTS: readonly DuostrapToggleGroupVariant[] = [
  'default',
  'primary',
  'warning',
  'danger',
  'success',
  'info',
  'inverse',
];
const SIZES: readonly DuostrapToggleGroupSize[] = ['default', 'large', 'small', 'mini'];

const SIZE_GEOMETRY: Record<
  DuostrapToggleGroupSize,
  {
    padding: string;
    hFirst: string;
    hLast: string;
    vFirst: string;
    vLast: string;
  }
> = {
  default: {
    padding: 'px-[12px] py-[4px] text-[14px]',
    hFirst: 'rounded-l-[4px]',
    hLast: 'rounded-r-[4px]',
    vFirst: 'rounded-t-[4px]',
    vLast: 'rounded-b-[4px]',
  },
  large: {
    padding: 'px-[19px] py-[11px] text-[17.5px]',
    hFirst: 'rounded-l-[6px]',
    hLast: 'rounded-r-[6px]',
    vFirst: 'rounded-t-[6px]',
    vLast: 'rounded-b-[6px]',
  },
  small: {
    padding: 'px-[10px] py-[2px] text-[11.9px]',
    hFirst: 'rounded-l-[3px]',
    hLast: 'rounded-r-[3px]',
    vFirst: 'rounded-t-[3px]',
    vLast: 'rounded-b-[3px]',
  },
  mini: {
    padding: 'px-[6px] py-[0px] text-[10.5px]',
    hFirst: 'rounded-l-[3px]',
    hLast: 'rounded-r-[3px]',
    vFirst: 'rounded-t-[3px]',
    vLast: 'rounded-b-[3px]',
  },
};

/** Finite Button paint recipes from ../button/paint.ts, written literally for static token extraction. */
const VARIANT_PAINT: Record<
  DuostrapToggleGroupVariant,
  {
    rest: string;
    interactive: string;
    activeRest: string;
    activeInteractive: string;
    disabled: string;
  }
> = {
  default: {
    rest: 'bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x]',
    interactive: 'bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#e6e6e6_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  primary: {
    rest: 'bg-[#006dcc_linear-gradient(#08c,#04c)_0_0_repeat-x]',
    interactive: 'bg-[#04c_linear-gradient(#08c,#04c)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#04c_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#04c_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#04c_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  warning: {
    rest: 'bg-[#faa732_linear-gradient(#fbb450,#f89406)_0_0_repeat-x]',
    interactive: 'bg-[#f89406_linear-gradient(#fbb450,#f89406)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#f89406_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#f89406_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#f89406_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  danger: {
    rest: 'bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x]',
    interactive: 'bg-[#bd362f_linear-gradient(#ee5f5b,#bd362f)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#bd362f_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#bd362f_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#bd362f_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  success: {
    rest: 'bg-[#5bb75b_linear-gradient(#62c462,#51a351)_0_0_repeat-x]',
    interactive: 'bg-[#51a351_linear-gradient(#62c462,#51a351)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#51a351_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#51a351_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#51a351_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  info: {
    rest: 'bg-[#49afcd_linear-gradient(#5bc0de,#2f96b4)_0_0_repeat-x]',
    interactive: 'bg-[#2f96b4_linear-gradient(#5bc0de,#2f96b4)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#2f96b4_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#2f96b4_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#2f96b4_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
  inverse: {
    rest: 'bg-[#363636_linear-gradient(#444,#222)_0_0_repeat-x]',
    interactive: 'bg-[#222_linear-gradient(#444,#222)_0_-15px_repeat-x]',
    activeRest:
      'bg-[#222_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    activeInteractive:
      'bg-[#222_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]',
    disabled: 'bg-[#222_none_0_0_repeat-x] opacity-65 cursor-default shadow-none',
  },
};

/** Bootstrap v2.3.2 button-group item. Base owns selection, disabled and keyboard focus. */
const toggleGroupItem = definePrototype({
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
  name: 'duostrap-toggle-group-item',
  setup(def) {
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: ['default', 'primary', 'warning', 'danger', 'success', 'info', 'inverse'] as const,
        optional: true,
      },
      size: {
        type: 'enum',
        options: ['default', 'large', 'small', 'mini'] as const,
        optional: true,
      },
    });
    const { active, disabled, focused, focusVisible } = asToggleGroupItem();
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_AXIS);
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const hovered = def.state.define<boolean>('duostrapToggleGroupHovered', {
      initialize: () => false,
    });
    const first = def.state.define<boolean>('toggleGroupVisualFirst', { initialize: () => false });
    const last = def.state.define<boolean>('toggleGroupVisualLast', { initialize: () => false });
    const hasPrevious = def.state.define<boolean>('toggleGroupVisualPrevious', {
      initialize: () => false,
    });
    const axis = def.state.define<string>('toggleGroupVisualAxis', {
      initialize: () => 'horizontal',
    });
    const resolvedVariant = def.state.define<string>('duostrapToggleGroupVariant', {
      initialize: () => 'default',
    });
    const resolvedSize = def.state.define<string>('duostrapToggleGroupSize', {
      initialize: () => 'default',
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
      const parts = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
      syncOrder(run, parts.length);
    });
    const withdrawEdges = def.action('withdrawEdges', (run) => clearEdges(run));
    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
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
    def.event.on('press.cancel', clearPointer);
    def.observe(disabled, clearPointer);

    def.rule({
      when: () => true,
      style: tw(
        'relative inline-flex min-w-0 items-center justify-center rounded-none border font-normal leading-[20px] whitespace-nowrap select-none cursor-pointer transition-none'
      ),
    });
    def.rule({
      when: () => true,
      style: tw('shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'),
    });
    for (let i = 0; i < SIZES.length; i++) {
      const size = SIZES[i]!;
      const geom = SIZE_GEOMETRY[size];
      def.rule({
        when: (read) => read.get(resolvedSize) === size,
        style: tw(geom.padding),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedSize) === size && read.get(first) && read.get(axis) === 'horizontal',
        style: tw(geom.hFirst),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedSize) === size && read.get(last) && read.get(axis) === 'horizontal',
        style: tw(geom.hLast),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedSize) === size && read.get(first) && read.get(axis) === 'vertical',
        style: tw(geom.vFirst),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedSize) === size && read.get(last) && read.get(axis) === 'vertical',
        style: tw(geom.vLast),
      });
    }
    def.rule({
      when: (read) => read.get(hasPrevious) && read.get(axis) === 'horizontal',
      style: tw('ml-[-1px]'),
    });
    def.rule({
      when: (read) => read.get(hasPrevious) && read.get(axis) === 'vertical',
      style: tw('mt-[-1px]'),
    });
    def.rule({
      when: (read) => read.get(axis) === 'vertical',
      style: tw('max-w-full'),
    });
    def.rule({
      when: (read) => read.get(resolvedVariant) === 'default',
      style: tw(
        'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(resolvedVariant) !== 'default',
      style: tw(
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('transition-[background-position] duration-100 ease-linear'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    for (let i = 0; i < VARIANTS.length; i++) {
      const variant = VARIANTS[i]!;
      const paint = VARIANT_PAINT[variant];
      def.rule({
        when: (read) =>
          read.get(resolvedVariant) === variant &&
          !read.get(disabled) &&
          !read.get(active) &&
          !read.get(focused) &&
          !read.get(hovered),
        style: tw(paint.rest),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedVariant) === variant &&
          !read.get(disabled) &&
          !read.get(active) &&
          (read.get(focused) || read.get(hovered)),
        style: tw(paint.interactive),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedVariant) === variant &&
          !read.get(disabled) &&
          read.get(active) &&
          !read.get(focused) &&
          !read.get(hovered),
        style: tw(paint.activeRest),
      });
      def.rule({
        when: (read) =>
          read.get(resolvedVariant) === variant &&
          !read.get(disabled) &&
          read.get(active) &&
          (read.get(focused) || read.get(hovered)),
        style: tw(paint.activeInteractive),
      });
      def.rule({
        when: (read) => read.get(resolvedVariant) === variant && read.get(disabled),
        style: tw(paint.disabled),
      });
    }
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(active) || read.get(focused) || (read.get(hovered) && !read.get(disabled)),
      style: tw('z-[2]'),
    });
    return (r) => r.slot();
  },
});

export default toggleGroupItem;
