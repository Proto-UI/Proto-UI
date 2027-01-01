import { asControlLabel, delay, type Definition } from '@proto.ui/core/authoring';
import type { TextEditing, TextEditingPolicy } from '../input/text-editing';
import { FIELD_LABEL_PAIR } from './authoring';
import { setupFieldControl, setupFieldPolicy } from './control-setup';

type TextFieldControl = ReturnType<typeof setupTextFieldControl>;

/** Skins read what the Field lends from the binding. The editor's own states are the part's. */
export function projectTextFieldControl(
  captured: {
    stateHandles?: Record<string, unknown>;
    getAsHookHandle?: (name: string) => unknown;
  },
  name: string
): TextFieldControl {
  const { invalid, pending, required, ...stateHandles } = captured.stateHandles!;
  const binding = {
    state: {
      ...stateHandles,
      invalid,
      pending,
      fieldDisabled: stateHandles.disabled,
      fieldReadOnly: stateHandles.readOnly,
      fieldRequired: required,
    },
  };
  return {
    ...captured,
    stateHandles,
    render: () => null,
    getAsHookHandle: (key: string) => (key === name ? binding : captured.getAsHookHandle?.(key)),
  } as unknown as TextFieldControl;
}

/** Makes a text editor the control of the Field around it. Alone it keeps its own policy. */
export function setupTextFieldControl(
  def: Definition,
  editor: (policy: TextEditingPolicy) => TextEditing
) {
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const policy = setupFieldPolicy(def, props);
  const editing = editor(policy);
  const field = setupFieldControl<string>(
    def,
    {
      value: editing.value,
      initialValue: editing.initialValue,
      focused: editing.focused,
      composing: editing.composing,
      disabled: props.disabled,
      readOnly: props.readOnly,
      required: props.required,
    },
    policy
  );
  def.expose.state('required', field.required);

  // An owner may take or refuse a text after the event. The Field reads the value it left.
  const reason = def.state.define<'input' | 'change' | 'compositionend'>('editReason', {
    initialize: () => 'input',
  });
  const answered = def.state.define<number>('editAnswered', { initialize: () => 0 });
  const awaitOwner = def.task<[], void>(
    'awaitTextOwner',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(answered, task.get(answered) + 1);
    }
  );
  def.observe(
    answered,
    def.action('reportAnswer', (run) => field.notify(run, run.get(reason)))
  );
  def.observe(
    editing.edits,
    def.action('reportEdit', (run) => {
      const kind = run.get(editing.editKind);
      const edited = kind === 'input' || kind === 'change' || kind === 'compositionEnd';
      if (!edited && kind !== 'reset' && kind !== 'compositionStart') return;
      run.cancel(awaitOwner);
      // A composition can end after the text was locked. That is no edit.
      if (!edited || run.get(field.disabled) || run.get(field.readOnly)) {
        field.notify(run, 'sync');
        return;
      }
      run.set(
        reason,
        kind === 'compositionEnd' ? 'compositionend' : kind === 'change' ? 'change' : 'input'
      );
      if (run.get(editing.controlled)) run.start(awaitOwner);
      else field.notify(run, run.get(reason));
    })
  );
  def.observe(
    [field.disabled, field.readOnly],
    def.action('forgetEdit', (run) => run.cancel(awaitOwner))
  );
  def.observe(
    editing.focused,
    def.action('reportBlur', (run) => {
      if (!run.get(editing.focused)) field.notify(run, 'blur');
    })
  );
  asControlLabel().target(
    def.action('focusTextControl', (run) => {
      if (!run.get(editing.disabled)) run.focusSelf({ reason: 'programmatic' });
    }),
    FIELD_LABEL_PAIR
  );
  return { ...editing, invalid: field.invalid, pending: field.pending, required: field.required };
}
