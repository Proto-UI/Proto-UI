import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select/trigger/proto';
import type { LiquidGlassSelectTriggerProps, LiquidGlassSelectTriggerExposes } from './types';
import { SIZES, FINE_SIZES } from '../button-sizes';
import { moveAsButton } from '../held-button';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  GLASS_COMMAND,
  EDGE,
  FILL_REGULAR,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
} from '../overlay-surface';

const prototype = definePrototype({
  name: 'liquid-glass-select-trigger',
  setup(def) {
    const { disabled, pressed, focusVisible, covered } = asSelectTrigger();
    const profile = def.meta.preference('preference.controlProfile');
    const motion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        GLASS_COMMAND,
        SIZES.default,
        FILL_REGULAR,
        'shrink-0 min-w-0 max-w-full justify-between whitespace-normal text-start'
      ),
    });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(FINE_SIZES.default) });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED, FILL_DISABLED_GLASS),
    });
    def.rule({
      when: (read) =>
        read.get(covered) && (read.get(profile) === 'fine' || read.get(motion) !== 'no-preference'),
      style: tw('opacity-0'),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({ when: () => true, material: { intent: 'liquid-glass', variant: 'regular' } });
    moveAsButton(
      def,
      def.derive('held', (read) => read.get(pressed) && !read.get(disabled))
    );
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          [
            r.svg.root(
              {
                viewBox: '0 0 24 24',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              r.svg.path({ d: 'm7 15 5 5 5-5M7 9l5-5 5 5' })
            ),
          ]
        ),
      ]);
  },
});

export default prototype as Prototype<
  LiquidGlassSelectTriggerProps,
  LiquidGlassSelectTriggerExposes
>;
