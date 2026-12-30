import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { projectBase, useBaseVisual, type BaseStyleHandle } from '../field/base-projection';
import { setupInputVisual, duostrapLightControlInvalidPaint } from '../input/visual';

const prototype = definePrototype({
  name: 'duostrap-number-field-control',
  setup() {
    const inherited = asNumberFieldControl();
    const binding = inherited.getAsHookHandle!('as-field-control');
    if (binding === undefined)
      throw new Error('[duostrap-number-field-control] Field binding required.');
    useBaseVisual((base) => {
      setupInputVisual(base, inherited.stateHandles!, binding.state.invalid);
      base.feedback.style.use(
        tw('mb-0 w-auto min-w-0 flex-1 tabular-nums') as unknown as BaseStyleHandle
      );
      // Keep this Rule beside its existing public Field binding so the family
      // source collector can retain the emitted invalid selector.
      base.rule({
        when: (w) => w.state(binding.state.invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw(duostrapLightControlInvalidPaint) as unknown as BaseStyleHandle),
      });
    });
    return () => null;
  },
});

export default projectBase<NumberFieldPartProps, NumberFieldControlExposes>(
  prototype,
  asNumberFieldControl.modules
);
