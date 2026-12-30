import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldSelectTrigger,
  type FieldSelectTriggerProps,
  type FieldSelectTriggerExposes,
  type FieldSelectTriggerAsHookContract,
} from '@proto.ui/prototypes-base/field';
import { setupGlassCommand } from '../glass-command';
import { projectBase, useBaseVisual } from './base-projection';

export type LiquidGlassFieldSelectTriggerProps = FieldSelectTriggerProps;
export type LiquidGlassFieldSelectTriggerExposes = FieldSelectTriggerExposes;
export type LiquidGlassFieldSelectTriggerAsHookContract = FieldSelectTriggerAsHookContract;

/** Field semantics and ordinary Select share both the Base request owner and the visual projection. */
const prototype = definePrototype({
  name: 'liquid-glass-field-select-trigger',
  setup() {
    const trigger = asFieldSelectTrigger();
    const binding = trigger.getAsHookHandle?.('as-optional-field-control');
    if (!trigger.stateHandles || !binding?.state?.invalid)
      throw new Error('[liquid-glass-field-select-trigger] Required Base/Field facts are missing.');
    // The glass command and the Field invalid edge read the Base trigger's Core states.
    useBaseVisual((base) => {
      setupGlassCommand(base, trigger.stateHandles!);
      base.feedback.style.use(
        tw('min-w-0 max-w-full justify-between whitespace-normal text-start')
      );
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('border-2 border-destructive')),
      });
    });
    // The same view as setupSelectTriggerVisual: the slot, then the chevron.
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

export default projectBase<
  LiquidGlassFieldSelectTriggerProps,
  LiquidGlassFieldSelectTriggerExposes
>(prototype, asFieldSelectTrigger.modules);
