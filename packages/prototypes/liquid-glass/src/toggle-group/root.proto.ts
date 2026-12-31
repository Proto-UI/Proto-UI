import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
import { TOGGLE_GROUP_FAMILY } from '@proto.ui/prototypes-base/toggle-group/item/proto';
import type {
  LiquidGlassToggleGroupRootExposes,
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupSize,
  LiquidGlassToggleGroupVariant,
} from './types';
import {
  SEGMENTS_FAMILY,
  TOGGLE_GROUP_VISUAL_CONTEXT,
  type LiquidGlassToggleGroupVisualContext,
} from './visual';
export type { LiquidGlassToggleGroupRootExposes, LiquidGlassToggleGroupRootProps };

const VARIANTS = ['regular', 'prominent'] as const;
const SIZES = ['default', 'sm', 'lg'] as const;
const MATERIALS = ['auto', 'opaque'] as const;

/**
 * The segmented control of iOS 26: a flat track with segments of equal size, 32 high, the selected
 * part 2 from the edge. The track has no glass. The indicator turns to glass while it is held or
 * on its way.
 */
export default definePrototype({
  name: 'liquid-glass-toggle-group-root',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: VARIANTS, empty: 'fallback', default: 'regular' },
      size: { type: 'enum', options: SIZES, empty: 'fallback', default: 'default' },
      material: { type: 'enum', options: MATERIALS, empty: 'fallback', default: 'auto' },
    });
    const { direction, keepsSelectionByDefault, orientation, value } = asToggleGroupRoot();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');

    def.anatomy.claim(SEGMENTS_FAMILY, { role: 'root' });
    const single = def.state.define<boolean>('single', { initialize: () => false });
    const countSelected = def.action('countSelected', (run) => {
      const items = run.anatomy.order.partsOf(TOGGLE_GROUP_FAMILY, 'item');
      run.set(single, items.whereIn('value', run.get(value)).length === 1);
    });
    def.observe(value, countSelected);
    // A framework can attach the items first. The subscription reports only what follows.
    def.lifecycle.onCreated(countSelected);
    def.anatomy.subscribeParts(TOGGLE_GROUP_FAMILY, 'item', (run, items) =>
      run.set(single, items.whereIn('value', run.get(value)).length === 1)
    );

    // One segment of an iOS control is always selected.
    def.lifecycle.onCreated(
      def.action('keepSelection', (run) => run.set(keepsSelectionByDefault, true))
    );

    def.context.provide(
      TOGGLE_GROUP_VISUAL_CONTEXT,
      (read): LiquidGlassToggleGroupVisualContext => {
        const variant: LiquidGlassToggleGroupVariant = read.get(props.variant);
        const size: LiquidGlassToggleGroupSize = read.get(props.size);
        return {
          orientation: read.get(orientation),
          variant,
          size,
          material: read.get(props.material),
          single: read.get(single),
        };
      }
    );

    def.rule({
      when: () => true,
      style: tw(
        'relative isolate grid grid-flow-col auto-cols-fr w-fit min-w-0 rounded-full bg-segmented p-0.5 font-sans text-foreground'
      ),
    });
    // The mark counts from the first segment, so both take their side from the same prop.
    def.rule({ when: (read) => read.get(direction) === 'ltr', style: tw('direction-ltr') });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('grid-flow-row auto-rows-fr rounded-2xl'),
    });
    // In a window of macOS 26 the track is 24 high with small corners, and the mark fills it.
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('rounded-[6px] p-0'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('ring-1 ring-inset ring-foreground'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
