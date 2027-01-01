import {
  asAccessible,
  asFocusable,
  type Definition,
  type DerivedHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import { INPUT_OTP_FAMILY } from './authoring';
import { INPUT_OTP_AUTHORING_CONTEXT, type InputOtpContextData } from './authoring-context';

/**
 * The text field of a code. It shows the code of the root, and passes on what is typed or
 * selected. In a Field, `required` comes from there.
 */
export function setupInputOtpEditor(def: Definition, required?: DerivedHandle<boolean>) {
  const inField = typeof required !== 'undefined';
  def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'input' });
  const props = def.props.define({
    placeholder: { type: 'string', default: '', empty: 'fallback' },
  });
  const context = def.context.consume<InputOtpContextData>(INPUT_OTP_AUTHORING_CONTEXT);
  const value = def.derive<string>('otpValue', (read) => read.get(context).value);
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(context).disabled,
  });
  const readOnly = def.state.define<boolean>('readOnly', {
    initialize: (read) => read.get(context).readOnly,
  });
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  /** A reset ended the composition that the host still runs. What it gives is not taken. */
  const abandoned = def.state.define<boolean>('abandoned', { initialize: () => false });
  const proposals = def.state.define<number>('proposals', { initialize: () => 0 });
  const proposedFrom = def.state.define<string>('proposedFrom', { initialize: () => '' });
  const reason = def.state.define<'input' | 'change' | 'compositionend'>('editReason', {
    initialize: () => 'input',
  });
  const focus = asFocusable();
  focus.configure({ disabled });
  def.expose.state('disabled', disabled);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.method('focusSelf', focus.focusSelf);

  const accessible = asAccessible();
  accessible.role('textbox');
  accessible.name(def.derive<string>('otpLabel', (read) => read.get(context).label));
  accessible.state('disabled', disabled);
  // A Field says it for its control.
  if (!inField) accessible.state('readOnly', readOnly);

  const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
    const roots = run.anatomy.order.partsOf(INPUT_OTP_FAMILY, 'root');
    if (facts.type === 'compositionStart') {
      run.set(abandoned, false);
      run.set(proposals, 0);
    }
    const left = run.get(abandoned);
    run.set(composing, facts.composing && !left);
    if (!facts.composing) run.set(abandoned, false);
    if (roots.length !== 1 || left) return;
    if (facts.type === 'compositionEnd' || (facts.type === 'input' && !facts.composing)) {
      if (run.get(proposals) === 0) run.set(proposedFrom, run.get(value));
      run.set(reason, facts.type === 'input' ? 'input' : 'compositionend');
      run.set(proposals, run.get(proposals) + 1);
      roots.at(0).call('requestValue', facts.value);
    }
    const selection = facts.selection;
    if (selection.kind === 'some')
      roots
        .at(0)
        .call(
          '__selection',
          true,
          selection.value.start,
          selection.value.end,
          selection.value.direction,
          facts.value
        );
    else roots.at(0).call('__selection', false, 0, 0, 'none', facts.value);
  });
  def.native.textControl({
    lineMode: 'single',
    value,
    disabled,
    readOnly,
    required: inField ? required : false,
    placeholder: props.placeholder,
    name: def.derive<string>('otpName', (read) => read.get(context).name),
    autoComplete: 'one-time-code',
    inputMode: def.derive<'numeric' | 'text'>('otpInputMode', (read) =>
      read.get(context).pattern === 'numeric' ? 'numeric' : 'text'
    ),
    maxLength: def.derive<number>('otpMaxLength', (read) => read.get(context).length),
    onEdit,
  });
  def.observe(
    focus.focused,
    def.action('passFocus', (run) => {
      const roots = run.anatomy.order.partsOf(INPUT_OTP_FAMILY, 'root');
      if (roots.length === 1) roots.at(0).call('__focus', run.get(focus.focused));
    })
  );
  const syncPolicy = def.action('syncEditorPolicy', (run) => {
    const root = run.get(context);
    if (root.disabled !== run.get(disabled) || root.readOnly !== run.get(readOnly))
      run.set(proposals, 0);
    run.set(disabled, root.disabled);
    run.set(readOnly, root.readOnly);
  });
  def.observe([context], syncPolicy);
  def.lifecycle.onCreated(syncPolicy);
  def.observe(
    def.derive<number>('otpResets', (read) => read.get(context).resets),
    def.action('forgetEdits', (run) => {
      run.set(proposals, 0);
      if (run.get(composing)) run.set(abandoned, true);
      run.set(composing, false);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountEditor', (run) => {
      run.set(proposals, 0);
      run.set(composing, false);
      run.set(abandoned, false);
    })
  );
  def.expose.action(
    'resetValue',
    def.action<[], boolean>('resetCode', (run) => {
      const roots = run.anatomy.order.partsOf(INPUT_OTP_FAMILY, 'root');
      if (roots.length !== 1) return false;
      roots.at(0).call('resetValue');
      return true;
    })
  );
  def.expose.action(
    '__implicitSubmitEligible',
    def.action<[], boolean>(
      'implicitSubmitEligible',
      (run) => run.get(focus.focused) && !run.get(composing)
    )
  );
  return {
    value,
    disabled,
    readOnly,
    composing,
    proposals,
    proposedFrom,
    reason,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}
