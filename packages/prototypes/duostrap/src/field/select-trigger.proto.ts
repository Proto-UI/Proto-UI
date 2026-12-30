import { projectBase, useBaseVisual, type BaseStyleHandle } from './base-projection';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldSelectTrigger,
  type FieldSelectTriggerAsHookContract,
  type FieldSelectTriggerExposes,
  type FieldSelectTriggerProps,
} from '@proto.ui/prototypes-base/field';
import type { DuostrapSelectTriggerProps } from '../select/types';
import { setupSelectTriggerVisual } from '../select/trigger-visual';
import { duostrapLightControlInvalidPaint } from '../input/visual';

export type DuostrapFieldSelectTriggerProps = FieldSelectTriggerProps & DuostrapSelectTriggerProps;
export type DuostrapFieldSelectTriggerExposes = FieldSelectTriggerExposes;
export type DuostrapFieldSelectTriggerAsHookContract = FieldSelectTriggerAsHookContract;

// The optional Field composition reuses the same Select request owner and the
// same-family button-dropdown paint; the Base Field binding alone owns
// invalid/pending and FIELD_LABEL_PAIR relationships.
const prototype = definePrototype({
  name: 'duostrap-field-select-trigger',
  setup() {
    const trigger = asFieldSelectTrigger();
    const state = trigger.stateHandles;
    const binding = trigger.getAsHookHandle!('as-optional-field-control');
    if (state === undefined || binding === undefined)
      throw new Error('[duostrap-field-select-trigger] Missing Base/Field facts');
    useBaseVisual((base) => {
      // Keep this Rule beside its existing public Field binding so the family
      // source collector can retain the emitted invalid selector.
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(duostrapLightControlInvalidPaint) as unknown as BaseStyleHandle),
      });
      setupSelectTriggerVisual(base, state);
    });
    return (renderer) =>
      renderer.el('div', {}, [
        renderer.slot(),
        renderer.el(
          'span',
          {
            style: tw(
              'pointer-events-none inline-flex w-[8px] h-[4px] shrink-0 items-center justify-center text-black'
            ),
          },
          [
            renderer.svg.root(
              {
                viewBox: '0 0 8 4',
                'aria-hidden': 'true',
                width: 8,
                height: 4,
                fill: 'currentColor',
              },
              renderer.svg.path({ d: 'M0 0h8L4 4z' })
            ),
          ]
        ),
      ]);
  },
});

export default projectBase<DuostrapFieldSelectTriggerProps, DuostrapFieldSelectTriggerExposes>(
  prototype,
  asFieldSelectTrigger.modules
);
