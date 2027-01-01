import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  text,
  type Definition,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from '../field/authoring';
import { reportChoices } from '../field/choice-report';
import { projectFieldControl, setupFieldControl, setupFieldPolicy } from '../field/control-setup';
import { NUMBER_FIELD_AUTHORING_CONTEXT } from './authoring-context';
import { setupNumberFieldEditor } from './editor';

/** The text field of a number as the control of the Field around it. */
function setupNumberFieldControl(def: Definition) {
  const context = def.context.consume(NUMBER_FIELD_AUTHORING_CONTEXT);
  const own = {
    disabled: def.derive<boolean>('ownDisabled', (read) => read.get(context).controlDisabled),
    readOnly: def.derive<boolean>('ownReadOnly', (read) => read.get(context).controlReadOnly),
    required: def.derive<boolean>('ownRequired', (read) => read.get(context).controlRequired),
  };
  const policy = setupFieldPolicy(def, own);
  const editor = setupNumberFieldEditor(def, policy.required);
  const amount = def.derive<number | null>('numberValue', (read) => read.get(context).value);
  const field = setupFieldControl<number | null>(
    def,
    {
      value: amount,
      initialValue: def.derive<number | null>(
        'numberInitial',
        (read) => read.get(context).initialValue
      ),
      focused: editor.focused,
      composing: editor.composing,
      reset: editor.reset,
      submits: editor.submits,
      ...own,
    },
    policy
  );
  // A request counts as a choice, wherever it came from: typing, a step button or a drag.
  const proposals = def.state.define<number>('proposals', { initialize: () => 0 });
  const seen = def.state.define<number>('seenRequests', {
    initialize: (read) => read.get(context).requests,
  });
  const settled = def.state.define<string>('settledNumber', { initialize: () => '' });
  const written = def.derive<string>('writtenNumber', (read) =>
    read.get(context).value === null ? '' : text.fromNumber(read.get(context).readout)
  );
  reportChoices(def, field, {
    proposals,
    moved: def.derive<boolean>('numberMoved', (read) => read.get(written) !== read.get(settled)),
  });
  const syncRequests = def.action('syncRequests', (run) => {
    const root = run.get(context);
    if (root.requests !== run.get(seen)) run.set(proposals, run.get(proposals) + 1);
    else if (run.get(proposals) === 0) run.set(settled, run.get(written));
    run.set(seen, root.requests);
  });
  def.observe([context], syncRequests);
  def.observe(
    proposals,
    def.action('settleNumber', (run) => {
      if (run.get(proposals) === 0) run.set(settled, run.get(written));
    })
  );
  const withdraw = def.action('withdrawRequests', (run) => {
    run.set(seen, run.get(context).requests);
    run.set(proposals, 0);
    run.set(settled, run.get(written));
  });
  def.observe(
    def.derive<number>('withdrawnAt', (read) => read.get(context).editRevision),
    withdraw
  );
  def.lifecycle.onCreated(withdraw);
  def.observe(
    editor.composing,
    def.action('startComposing', (run) => {
      if (run.get(editor.composing)) field.notify(run, 'sync');
    })
  );
  def.observe(
    editor.focused,
    def.action('reportNumberBlur', (run) => {
      if (!run.get(editor.focused)) field.notify(run, 'blur');
    })
  );
  asControlLabel().target(
    def.action('focusNumber', (run) => {
      if (!run.get(editor.disabled)) run.focusSelf({ reason: 'programmatic' });
    }),
    FIELD_LABEL_PAIR
  );
  return {
    value: editor.value,
    empty: editor.empty,
    disabled: editor.disabled,
    readOnly: editor.readOnly,
    focused: editor.focused,
    focusVisible: editor.focusVisible,
    invalid: field.invalid,
    pending: field.pending,
    fieldRequired: field.required,
    required: editor.required,
  };
}

export const asNumberFieldControl = defineAsHook({
  name: 'as-number-field-control',
  setup: setupNumberFieldControl,
  projectHandle: (captured) => projectFieldControl(captured, 'as-field-control', () => null),
});

export default definePrototype({
  name: 'base-number-field-control',
  setup() {
    asNumberFieldControl();
    return (r) => r.nativeControl();
  },
});
