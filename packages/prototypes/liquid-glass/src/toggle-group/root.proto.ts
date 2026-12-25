import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
import type {
  LiquidGlassToggleGroupRootExposes,
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupSize,
  LiquidGlassToggleGroupVariant,
} from './types';
import { TOGGLE_GROUP_VISUAL_CONTEXT, type LiquidGlassToggleGroupVisualContext } from './visual';

export type { LiquidGlassToggleGroupRootProps };

const VARIANTS = ['regular', 'prominent'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;
const MATERIALS = ['auto', 'opaque'] as const;

/** Liquid Glass material belongs exclusively to Root so items never stack glass-on-glass. */
export default definePrototype({
  name: 'liquid-glass-toggle-group-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, empty: 'fallback', default: 'regular' },
      size: { type: 'enum', options: SIZES, empty: 'fallback', default: 'default' },
      material: { type: 'enum', options: MATERIALS, empty: 'fallback', default: 'auto' },
    });
    const { orientation, disabled } = asToggleGroupRoot();
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.context.provide(
      TOGGLE_GROUP_VISUAL_CONTEXT,
      (read): LiquidGlassToggleGroupVisualContext => {
        const rawVariant = read.get(props.variant);
        const rawSize = read.get(props.size);
        const variant: LiquidGlassToggleGroupVariant =
          rawVariant === 'prominent' ? 'prominent' : 'regular';
        const size: LiquidGlassToggleGroupSize =
          rawSize === 'sm' || rawSize === 'lg' ? rawSize : 'default';
        return {
          orientation: read.get(orientation),
          variant,
          size,
        };
      }
    );
    def.rule({
      when: () => true,
      style: tw(
        'rounded-full border border-border bg-secondary text-secondary-foreground shadow-md p-1 flex w-fit min-w-0 gap-1'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none' &&
        read.get(colorScheme) !== 'dark',
      style: tw('ring-1 ring-inset ring-foreground/15'),
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) === 'no-preference' &&
        read.get(forcedColors) === 'none' &&
        read.get(colorScheme) === 'dark',
      style: tw('ring-1 ring-inset ring-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('flex-col items-stretch rounded-2xl p-1'),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'regular' &&
        !read.get(disabled),
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.variant) === 'prominent' &&
        !read.get(disabled),
      material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
