import {
  asControlLabel,
  defineAsHook,
  definePrototype,
  type Definition,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from '../field/authoring';
import { reportChoices } from '../field/choice-report';
import { projectFieldControl, setupFieldControl, setupFieldPolicy } from '../field/control-setup';
import { INPUT_OTP_AUTHORING_CONTEXT, type InputOtpContextData } from './authoring-context';
import { setupInputOtpEditor } from './editor';

/** The text field of a code as the control of the Field around it. */
function setupInputOtpControl(def: Definition) {
  const context = def.context.consume<InputOtpContextData>(INPUT_OTP_AUTHORING_CONTEXT);
  const own = {
    disabled: def.derive<boolean>('codeDisabled', (read) => read.get(context).controlDisabled),
    readOnly: def.derive<boolean>('codeReadOnly', (read) => read.get(context).controlReadOnly),
    required: def.derive<boolean>('codeRequired', () => false),
  };
  const policy = setupFieldPolicy(def, own);
  const editor = setupInputOtpEditor(def, policy.required);
  const field = setupFieldControl<string>(
    def,
    {
      value: editor.value,
      initialValue: def.derive<string>('codeInitial', (read) => read.get(context).initialValue),
      focused: editor.focused,
      composing: editor.composing,
      reset: editor.reset,
      submits: editor.submits,
      ...own,
    },
    policy
  );
  reportChoices(def, field, {
    proposals: editor.proposals,
    moved: def.derive<boolean>(
      'codeMoved',
      (read) => read.get(editor.value) !== read.get(editor.proposedFrom)
    ),
    reason: editor.reason,
  });
  def.observe(
    editor.composing,
    def.action('startComposing', (run) => {
      if (run.get(editor.composing)) field.notify(run, 'sync');
    })
  );
  def.observe(
    editor.focused,
    def.action('reportCodeBlur', (run) => {
      if (!run.get(editor.focused)) field.notify(run, 'blur');
    })
  );
  asControlLabel().target(
    def.action('focusCode', (run) => {
      if (!run.get(editor.disabled)) run.focusSelf({ reason: 'programmatic' });
    }),
    FIELD_LABEL_PAIR
  );
  return {
    disabled: editor.disabled,
    readOnly: editor.readOnly,
    focusVisible: editor.focusVisible,
    invalid: field.invalid,
    pending: field.pending,
    fieldRequired: field.required,
  };
}

export const asInputOtpControl = defineAsHook({
  name: 'as-input-otp-control',
  setup: setupInputOtpControl,
  projectHandle: (captured) => projectFieldControl(captured, 'as-field-control', () => null),
});

export default definePrototype({
  name: 'base-input-otp-control',
  setup() {
    asInputOtpControl();
    return (r) => r.nativeControl();
  },
});
