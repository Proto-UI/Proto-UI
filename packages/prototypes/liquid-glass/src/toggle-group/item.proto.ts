import { definePrototype, tw, type ActionContext } from '@proto.ui/core/authoring';
import { asToggleGroupItem } from '@proto.ui/prototypes-base/toggle-group/item/proto';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import type {
  LiquidGlassToggleGroupItemExposes,
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupSize,
} from './types';
import { TOGGLE_GROUP_VISUAL_CONTEXT } from './visual';

const VARIANTS = ['regular', 'prominent'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;

const SIZE_TOKENS: Record<LiquidGlassToggleGroupSize, string> = {
  sm: 'px-2.5 py-1 text-xs',
  default: 'px-3.5 py-1.5 text-sm',
  lg: 'px-4 py-2 text-sm',
};

/** Borderless glass segments inside Root: never declares a second glass surface.
 * Horizontal capsules use `rounded-full`; vertical segments use concentric
 * `rounded-xl` (12px) inside the Root's `rounded-2xl` (16px) + `p-1` (4px) frame.
 */
export default definePrototype({
  name: 'liquid-glass-toggle-group-item',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, optional: true },
      size: { type: 'enum', options: SIZES, optional: true },
    });
    const { active, disabled, focusVisible } = asToggleGroupItem();
    const visual = def.context.consumeOptional(TOGGLE_GROUP_VISUAL_CONTEXT);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const hovered = def.state.define<boolean>('liquidGlassToggleGroupHovered', {
      initialize: () => false,
    });
    const axis = def.state.define<string>('liquidGlassToggleGroupAxis', {
      initialize: () => 'horizontal',
    });
    const resolvedVariant = def.state.define<string>('liquidGlassToggleGroupVariant', {
      initialize: () => 'regular',
    });
    const resolvedSize = def.state.define<string>('liquidGlassToggleGroupSize', {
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
            : 'regular'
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
    const syncVisual = def.action('syncVisual', (run) => applyVisual(run));
    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
    });
    const clearDisabledPointer = def.action('clearDisabledPointer', (run) => {
      if (run.get(disabled)) run.set(hovered, false);
    });

    def.observe([visual, props.variant, props.size], syncVisual);
    def.lifecycle.onCreated(syncVisual);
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
        'border border-transparent inline-flex min-w-0 items-center justify-center gap-1.5 font-medium whitespace-nowrap select-none cursor-pointer outline-none bg-transparent text-secondary-foreground transition-colors duration-150'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(axis) === 'horizontal',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) => read.get(axis) === 'vertical',
      style: tw('rounded-xl'),
    });
    for (let i = 0; i < SIZES.length; i++) {
      const size = SIZES[i]!;
      def.rule({
        when: (read) => read.get(resolvedSize) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }
    def.rule({
      when: (read) => read.get(hovered) && !read.get(active) && !read.get(disabled),
      style: tw('bg-muted/80 text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(active) && !read.get(disabled) && read.get(resolvedVariant) === 'regular',
      style: tw('bg-primary text-primary-foreground shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(active) &&
        !read.get(disabled) &&
        !read.get(focusVisible) &&
        read.get(resolvedVariant) === 'regular',
      style: tw('ring-1 ring-inset ring-foreground/15'),
    });
    def.rule({
      when: (read) =>
        read.get(active) && !read.get(disabled) && read.get(resolvedVariant) === 'prominent',
      style: tw('bg-primary text-primary-foreground shadow-md'),
    });
    def.rule({
      when: (read) =>
        read.get(active) &&
        !read.get(disabled) &&
        !read.get(focusVisible) &&
        read.get(resolvedVariant) === 'prominent',
      style: tw('ring-1 ring-inset ring-foreground/20'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED, 'bg-muted text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
