import { definePrototype, tw, type ActionContext } from '@proto.ui/core/authoring';
import {
  asToggleGroupItem,
  TOGGLE_GROUP_FAMILY,
} from '@proto.ui/prototypes-base/toggle-group/item/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';
import {
  TOGGLE_COMMON,
  TOGGLE_PROFILE,
  TOGGLE_OUTLINE,
  TOGGLE_FOCUS,
  TOGGLE_SIZE,
} from '../toggle/profiles';
import { TOGGLE_GROUP_VISUAL_AXIS } from './visual';

const TOGGLE_SIZES = ['default', 'sm', 'lg'] as const;

// The modern .cn-toggle-group-item spacing=0 recipe overrides the size inset.
const JOINED_PADDING: Record<string, string> = {
  vega: 'px-2',
  nova: 'px-2',
  maia: 'px-3',
  lyra: 'px-2',
  mira: 'px-2',
  luma: 'px-3',
  sera: 'px-6',
  rhea: 'px-2',
};

const JOINED_ENDCAP_RADIUS: Record<
  ShadcnStyleId,
  { hFirst: string; hLast: string; vFirst: string; vLast: string }
> = {
  vega: {
    hFirst: 'rounded-l-md',
    hLast: 'rounded-r-md',
    vFirst: 'rounded-t-md',
    vLast: 'rounded-b-md',
  },
  mira: {
    hFirst: 'rounded-l-md',
    hLast: 'rounded-r-md',
    vFirst: 'rounded-t-md',
    vLast: 'rounded-b-md',
  },
  'new-york-v4': {
    hFirst: 'rounded-l-md',
    hLast: 'rounded-r-md',
    vFirst: 'rounded-t-md',
    vLast: 'rounded-b-md',
  },
  nova: {
    hFirst: 'rounded-l-lg',
    hLast: 'rounded-r-lg',
    vFirst: 'rounded-t-lg',
    vLast: 'rounded-b-lg',
  },
  rhea: {
    hFirst: 'rounded-l-[var(--pui-radius-2xl)]',
    hLast: 'rounded-r-[var(--pui-radius-2xl)]',
    vFirst: 'rounded-t-[var(--pui-radius-2xl)]',
    vLast: 'rounded-b-[var(--pui-radius-2xl)]',
  },
  luma: {
    hFirst: 'rounded-l-[var(--pui-radius-3xl)]',
    hLast: 'rounded-r-[var(--pui-radius-3xl)]',
    vFirst: 'rounded-t-[var(--pui-radius-3xl)]',
    vLast: 'rounded-b-[var(--pui-radius-3xl)]',
  },
  maia: {
    hFirst: 'rounded-l-[var(--pui-radius-3xl)]',
    hLast: 'rounded-r-[var(--pui-radius-3xl)]',
    vFirst: 'rounded-t-[var(--pui-radius-3xl)]',
    vLast: 'rounded-b-[var(--pui-radius-3xl)]',
  },
  lyra: { hFirst: '', hLast: '', vFirst: '', vLast: '' },
  sera: { hFirst: '', hLast: '', vFirst: '', vLast: '' },
};

/** Upstream ToggleGroupItem reuses toggleVariants; only that paint is shared.
 * asToggleGroupItem remains the sole Base hook, not asToggle or asButton.
 * Variant, size, and spacing flow from Root visual context (with item overrides).
 * Joined zero-spacing edge radii and collapsed seams use existing logical anatomy order.
 */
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
  name: 'shadcn-toggle-group-item',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: ['default', 'outline'] as const, optional: true },
      size: { type: 'enum', options: ['default', 'sm', 'lg'] as const, optional: true },
    });
    const { active, disabled, focused, focusVisible } = asToggleGroupItem();
    const style = setupShadcnStyleSelection04(def, 'nova');
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_AXIS);
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const first = def.state.define<boolean>('toggleGroupVisualFirst', {
      initialize: () => false,
    });
    const last = def.state.define<boolean>('toggleGroupVisualLast', {
      initialize: () => false,
    });
    const hasPrevious = def.state.define<boolean>('toggleGroupVisualPrevious', {
      initialize: () => false,
    });
    const axis = def.state.define<string>('toggleGroupVisualAxis', {
      initialize: () => 'horizontal',
    });
    const resolvedVariant = def.state.define<string>('toggleGroupVisualVariant', {
      initialize: () => 'default',
    });
    const resolvedSize = def.state.define<string>('toggleGroupVisualSize', {
      initialize: () => 'default',
    });
    const joined = def.state.define<boolean>('toggleGroupVisualJoined', {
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
      const spacing =
        consumed.kind === 'some'
          ? consumed.value.spacing
          : run.get(style) === 'new-york-v4'
            ? 0
            : 2;
      run.set(joined, spacing === 0);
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

    def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', (run, parts) => {
      if (parts.length === 0) {
        clearEdges(run);
        applyVisual(run);
        return;
      }
      syncOrder(run, parts.length);
    });
    def.observe([visual, props.variant, props.size, style], syncVisual);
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
      style: tw(TOGGLE_COMMON),
    });
    def.rule({
      when: () => true,
      style: tw('relative shrink-0 bg-transparent cursor-pointer'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(
          profile === 'new-york-v4'
            ? 'w-auto min-w-0 shrink-0 rounded-none shadow-none gap-2 text-sm font-medium transition-[color,box-shadow]'
            : TOGGLE_PROFILE[profile]
        ),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(resolvedVariant) === 'outline',
        style: tw(TOGGLE_OUTLINE[profile]),
      });
      if (profile !== 'luma' && profile !== 'rhea' && profile !== 'sera') {
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(resolvedVariant) === 'outline' &&
            !read.get(active) &&
            read.get(colorScheme) === 'dark',
          style: tw('bg-input/30 border-input'),
        });
      }
      for (let j = 0; j < TOGGLE_SIZES.length; j++) {
        const size = TOGGLE_SIZES[j]!;
        def.rule({
          when: (read) => read.get(style) === profile && read.get(resolvedSize) === size,
          // Keep the finite size recipes visible to source token collection.
          style: tw(
            profile === 'new-york-v4' && size === 'default'
              ? 'h-9 px-3'
              : profile === 'nova' && size === 'sm'
                ? 'h-7 min-w-7 rounded-[min(var(--pui-radius-md),12px)] px-2.5 text-[0.8rem]'
                : profile === 'mira' && size === 'sm'
                  ? 'h-6 min-w-6 rounded-[min(var(--pui-radius-md),8px)] px-2 text-[0.625rem]'
                  : TOGGLE_SIZE[`${profile}-${size}`]
          ),
        });
      }
      def.rule({
        when: (read) => read.get(style) === profile && read.get(active),
        style: tw(
          profile === 'new-york-v4'
            ? 'bg-accent text-accent-foreground'
            : 'bg-muted text-foreground'
        ),
      });
      if (profile === 'new-york-v4') {
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(resolvedVariant) === 'default' &&
            read.get(hovered) &&
            !read.get(disabled) &&
            !read.get(active),
          style: tw('bg-muted text-muted-foreground'),
        });
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(resolvedVariant) === 'outline' &&
            read.get(hovered) &&
            !read.get(disabled) &&
            !read.get(active),
          style: tw('bg-accent text-accent-foreground'),
        });
      } else {
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(hovered) &&
            !read.get(disabled) &&
            !read.get(active),
          style: tw('bg-muted/70 text-foreground'),
        });
      }
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(TOGGLE_FOCUS[profile]),
      });
      if (profile !== 'new-york-v4') {
        def.rule({
          when: (read) => read.get(style) === profile && read.get(joined),
          style: tw(JOINED_PADDING[profile]),
        });
      }
      const endcaps = JOINED_ENDCAP_RADIUS[profile];
      if (endcaps.hFirst !== '') {
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(joined) &&
            read.get(first) &&
            read.get(axis) === 'horizontal',
          style: tw(endcaps.hFirst),
        });
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(joined) &&
            read.get(last) &&
            read.get(axis) === 'horizontal',
          style: tw(endcaps.hLast),
        });
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(joined) &&
            read.get(first) &&
            read.get(axis) === 'vertical',
          style: tw(endcaps.vFirst),
        });
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(joined) &&
            read.get(last) &&
            read.get(axis) === 'vertical',
          style: tw(endcaps.vLast),
        });
      }
    }
    def.rule({
      when: (read) => read.get(joined),
      style: tw('rounded-none shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(joined) &&
        read.get(resolvedVariant) === 'outline' &&
        read.get(hasPrevious) &&
        read.get(axis) === 'horizontal',
      style: tw('-ml-px'),
    });
    def.rule({
      when: (read) =>
        read.get(joined) &&
        read.get(resolvedVariant) === 'outline' &&
        read.get(hasPrevious) &&
        read.get(axis) === 'vertical',
      style: tw('-mt-px'),
    });
    def.rule({
      when: (read) =>
        read.get(joined) && (read.get(active) || (read.get(hovered) && !read.get(disabled))),
      style: tw('z-10'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('z-10 forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(focused),
      style: tw('z-10'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    return (r) => r.slot();
  },
});

export default toggleGroupItem;
