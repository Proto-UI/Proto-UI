import { definePrototype, tw } from '@proto.ui/core';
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
export default definePrototype<DuostrapFieldSelectTriggerProps, DuostrapFieldSelectTriggerExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-field-select-trigger',
  modules: asFieldSelectTrigger.modules,
  setup(def) {
    const trigger = asFieldSelectTrigger();
    const binding = trigger.getAsHookHandle!('as-optional-field-control');
    if (!trigger.stateHandles || !binding)
      throw new Error('[duostrap-field-select-trigger] Missing Base/Field facts');
    // Keep this Rule beside its existing public Field binding so the family
    // source collector can retain the emitted invalid selector.
    def.rule({
      when: (w) => w.state(binding.state.invalid).eq(true),
      intent: (i) => i.feedback.style.use(tw(duostrapLightControlInvalidPaint)),
    });
    return setupSelectTriggerVisual(def, trigger.stateHandles);
  },
});
