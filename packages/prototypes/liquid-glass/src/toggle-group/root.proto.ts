import { definePrototype, delay, tw } from '@proto.ui/core/authoring';
import { asToggleGroupRoot } from '@proto.ui/prototypes-base/toggle-group/root/proto';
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
// How long the mark stays glass after a choice, so that it arrives as glass and turns white there.
const LINGER_MS = 170;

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
    const { orientation, disabled, value } = asToggleGroupRoot();
    const contrast = def.meta.preference('preference.contrast');

    const lifted = def.state.define<boolean>('lifted', { initialize: () => false });
    const letGo = def.task('letGo', { policy: 'latest', lifetime: 'view' }, async (task) => {
      await task.await(delay, LINGER_MS);
      task.set(lifted, false);
    });
    def.anatomy.claim(SEGMENTS_FAMILY, { role: 'root' });
    const hold = def.action('hold', (run) => {
      if (run.get(disabled)) return;
      run.cancel(letGo);
      run.set(lifted, true);
    });
    def.expose.action('hold', hold);
    const release = def.action('release', (run) => {
      if (run.get(lifted)) run.start(letGo);
    });
    // The hand may leave the group and still hold the mark.
    def.event.onGlobal('pointer.up', release);
    def.event.onGlobal('pointer.cancel', release);
    def.observe(
      value,
      def.action('rise', (run) => {
        run.set(lifted, !run.get(disabled));
        run.start(letGo);
      })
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
          single: read.get(value).length === 1,
          lifted: read.get(lifted),
        };
      }
    );

    def.rule({
      when: () => true,
      style: tw(
        'relative isolate grid grid-flow-col auto-cols-fr w-fit min-w-0 rounded-full bg-segmented p-0.5 font-sans text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('grid-flow-row auto-rows-fr rounded-2xl'),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('ring-1 ring-inset ring-foreground'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});
