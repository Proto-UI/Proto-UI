import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupRadioGroupRoot, type RadioGroupRootHookResult } from '../radio-group/root.proto';
import { FIELD_LABEL_PAIR } from './authoring';
import { reportChoices } from './choice-report';
import { setupFieldControl, setupFieldPolicy } from './control-setup';

/** A Radio Group that is the control of the Field around it. */
export const asFieldRadioGroup: AsHook<RadioGroupRootHookResult> =
  defineAsHook<RadioGroupRootHookResult>({
    name: 'as-field-radio-group',
    setup(def) {
      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const policy = setupFieldPolicy(def, props);
      const group = setupRadioGroupRoot(def, policy);
      const field = setupFieldControl<string>(
        def,
        {
          value: group.value,
          // The group decides which of its items takes the focus.
          focus: group.focusSelf,
          reset: group.resetValue,
          initialValue: group.initialValue,
          focused: group.focused,
          composing: def.derive<boolean>('radioComposing', () => false),
          disabled: props.disabled,
          readOnly: props.readOnly,
          required: props.required,
        },
        policy
      );
      reportChoices(def, field, {
        proposals: group.proposals,
        moved: def.derive<boolean>(
          'radioMoved',
          (read) => read.get(group.value) !== read.get(group.proposedFrom)
        ),
      });
      def.observe(
        group.departures,
        def.action('reportDeparture', (run) => field.notify(run, 'blur'))
      );
      asControlLabel().target(group.focusSelf, FIELD_LABEL_PAIR);
      return group;
    },
    projectHandle(captured) {
      return {
        stateHandles: captured.stateHandles,
        getState: captured.getState,
        getMethod: captured.getMethod,
        getAsHookHandle: captured.getAsHookHandle,
        render: (renderer: Renderer) => renderer.slot(),
      } as unknown as RadioGroupRootHookResult;
    },
  });

export default definePrototype({
  name: 'base-field-radio-group',
  setup() {
    asFieldRadioGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
