import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  type Renderer,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from '../field/authoring';
import { projectFieldControl, setupFieldControl } from '../field/control-setup';
import { setupSliderThumb } from './thumb-setup';

/** The Thumb as the control of the Field around it. The Slider's Root keeps the value. */
export const asSliderFieldThumb = defineAsHook({
  name: 'as-slider-field-thumb',
  setup(def) {
    const { facts, context, focus, reset } = setupSliderThumb(def, true);
    const field = setupFieldControl<number>(def, {
      value: facts.value,
      initialValue: def.derive<number>('initialValue', (read) => read.get(context).initial),
      reset,
      focused: focus.focused,
      composing: def.derive<boolean>('thumbComposing', () => false),
      disabled: def.derive<boolean>('ownDisabled', (read) => read.get(context).controlDisabled),
      readOnly: def.derive<boolean>('ownReadOnly', (read) => read.get(context).controlReadOnly),
      required: def.derive<boolean>('ownRequired', () => false),
    });
    // The Root counts a change once its owner has accepted it.
    const changes = def.derive<number>('changes', (read) => read.get(context).changes);
    def.observe(
      changes,
      def.action('reportChange', (run) => {
        if (run.get(changes) > 0) field.notify(run, 'change');
      })
    );
    def.observe(
      focus.focused,
      def.action('reportBlur', (run) => {
        if (!run.get(focus.focused)) field.notify(run, 'blur');
      })
    );
    asControlLabel().target(
      def.action<[], void>('focusFromLabel', (run) => {
        if (!run.get(facts.disabled)) run.focusSelf({ reason: 'programmatic' });
      }),
      FIELD_LABEL_PAIR
    );
    return {
      ...facts,
      invalid: field.invalid,
      pending: field.pending,
      fieldRequired: field.required,
    };
  },
  projectHandle: (captured) =>
    projectFieldControl(captured, 'as-field-control', (renderer: Renderer) => renderer.slot()),
});

const sliderFieldThumb = definePrototype({
  name: 'base-slider-field-thumb',
  setup() {
    asSliderFieldThumb();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderFieldThumb;
