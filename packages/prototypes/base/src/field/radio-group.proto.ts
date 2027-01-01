import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  delay,
  type AsHook,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupRadioGroupRoot, type RadioGroupRootHookResult } from '../radio-group/root.proto';
import { FIELD_CONTEXT, FIELD_LABEL_PAIR } from './authoring';
import { setupFieldControl } from './control-setup';

/** A Radio Group that is the control of the Field around it. */
export const asFieldRadioGroup: AsHook<RadioGroupRootHookResult> =
  defineAsHook<RadioGroupRootHookResult>({
    name: 'as-field-radio-group',
    setup(def) {
      const context = def.context.consumeOptional(FIELD_CONTEXT);
      const props = def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const group = setupRadioGroupRoot(def, {
        disabled: def.derive<boolean>('radioFieldDisabled', (read) => {
          const field = read.get(context);
          return read.get(props.disabled) || (field.kind === 'some' && field.value.disabled);
        }),
        readOnly: def.derive<boolean>('radioFieldReadOnly', (read) => {
          const field = read.get(context);
          return read.get(props.readOnly) || (field.kind === 'some' && field.value.readOnly);
        }),
      });
      const field = setupFieldControl<string>(def, {
        value: group.value,
        initialValue: group.initialValue,
        focused: group.focused,
        composing: def.derive<boolean>('radioComposing', () => false),
        disabled: props.disabled,
        readOnly: props.readOnly,
        required: props.required,
      });
      // An owner may accept a choice after the event. The Field hears of it once.
      const settled = def.state.define<number>('proposalsSettled', { initialize: () => 0 });
      const settle = def.task<[], void>(
        'settleProposals',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          const waited = await task.await(delay, 0);
          if (waited.kind === 'ok') task.set(settled, task.get(settled) + 1);
        }
      );
      def.observe(
        group.proposals,
        def.action('waitForOwner', (run) => {
          if (run.get(group.proposals) === 0) run.cancel(settle);
          else run.start(settle);
        })
      );
      def.observe(
        settled,
        def.action('reportChoice', (run) => {
          if (run.get(group.proposals) === 0) return;
          run.set(group.proposals, 0);
          if (run.get(group.value) !== run.get(group.proposedFrom)) field.notify(run, 'change');
        })
      );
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
