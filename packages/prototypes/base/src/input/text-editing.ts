import {
  asAccessible,
  asFocusable,
  type ActionContext,
  type ActionHandle,
  type Definition,
  type DerivedHandle,
  type Focusable,
  type Option,
  type PropHandle,
  type StateHandle,
  type TextEditFacts,
} from '@proto.ui/core/authoring';

type Fact<T> = StateHandle<T> | PropHandle<T> | DerivedHandle<T>;

/** What decides whether the text may be changed, and how long it may be. */
export interface TextEditingPolicy {
  disabled: Fact<boolean>;
  readOnly: Fact<boolean>;
  required: Fact<boolean>;
  minLength: Fact<number>;
  maxLength: Fact<number>;
}

export interface TextEditing extends TextEditingFacts {
  props: ReturnType<typeof defineTextProps>;
  policy: TextEditingPolicy;
  onEdit: ActionHandle<[TextEditFacts], void>;
}

export interface TextEditingFacts {
  value: StateHandle<string>;
  initialValue: StateHandle<string>;
  controlled: StateHandle<boolean>;
  disabled: StateHandle<boolean>;
  readOnly: StateHandle<boolean>;
  composing: StateHandle<boolean>;
  /** In a Field only: counts what the host reports, and names the last report. */
  edits: StateHandle<number>;
  editKind: StateHandle<string>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
  focusSelf: Focusable['focusSelf'];
  blurSelf: Focusable['blurSelf'];
  /** In a Field only: back to the default. An owner is asked for its first value instead. */
  reset: ActionHandle<[], boolean>;
}

/** The props of every text control. What differs between one line and many stays with the part. */
function defineTextProps(def: Definition) {
  return def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    placeholder: { type: 'string', default: '', empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    autoComplete: { type: 'string', default: '', empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  });
}

/**
 * The value, the events and the focus of a text control. A Field passes its own policy; alone, the
 * control declares one. A controlled value only ever follows its owner.
 */
export function setupTextEditing(
  def: Definition,
  proposesReset: boolean,
  given?: TextEditingPolicy
): TextEditing {
  const inField = typeof given !== 'undefined';
  const props = defineTextProps(def);
  const own = inField
    ? null
    : def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
        minLength: { type: 'number', default: -1, empty: 'fallback' },
        maxLength: { type: 'number', default: -1, empty: 'fallback' },
        labelledBy: { type: 'string', default: '', empty: 'fallback' },
        describedBy: { type: 'string', default: '', empty: 'fallback' },
      });
  const policy: TextEditingPolicy = inField ? given : own!;
  const controlledMode = def.state.define<boolean>('__authoring_controlledMode', {
    initialize: (read) => read.get(props.value).kind === 'present',
  });
  const value = def.state.define<string>('value', {
    initialize: (read) => {
      const controlled = read.get(props.value);
      return controlled.kind === 'present' ? controlled.value : read.get(props.defaultValue);
    },
  });
  const initialValue = def.state.define<string>('__authoring_initialValue', {
    initialize: (read) => read.get(value),
  });
  const edits = def.state.define<number>('edits', { initialize: () => 0 });
  const editKind = def.state.define<string>('editKind', { initialize: () => '' });
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(policy.disabled),
  });
  const readOnly = def.state.define<boolean>('readOnly', {
    initialize: (read) => read.get(policy.readOnly),
  });
  const composing = def.state.define<boolean>('composing', {
    initialize: () => false,
  });

  const focusable = asFocusable();
  focusable.configure({ disabled });

  const accessible = asAccessible();
  accessible.role('textbox');
  accessible.name(props.ariaLabel);
  accessible.state('disabled', disabled);
  // A Field gives its control the other facts and the relations.
  if (!inField) {
    accessible.state('readOnly', readOnly);
    accessible.relation('labelledBy', { target: own!.labelledBy });
    accessible.relation('describedBy', { target: own!.describedBy });
  }

  const valueChange = def.expose.event<{
    value: string;
    composing: boolean;
    data: Option<string>;
    inputType: Option<string>;
  }>('valueChange');
  const change = def.expose.event<{ value: string }>('change');
  const compositionStart = def.expose.event<{ value: string; data: Option<string> }>(
    'compositionStart'
  );
  const compositionUpdate = def.expose.event<{ value: string; data: Option<string> }>(
    'compositionUpdate'
  );
  const compositionEnd = def.expose.event<{ value: string; data: Option<string> }>(
    'compositionEnd'
  );

  const proposeStart = (run: ActionContext) =>
    run.emit(valueChange, {
      value: run.get(initialValue),
      composing: false,
      data: { kind: 'none' },
      inputType: { kind: 'none' },
    });
  /** A reset ended the composition that the host still runs. What it gives is not taken. */
  const abandoned = def.state.define<boolean>('abandoned', { initialize: () => false });
  const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
    if (facts.type === 'compositionStart') run.set(abandoned, false);
    const left = run.get(abandoned);
    if (!facts.composing) run.set(abandoned, false);
    if (left) return;
    run.set(composing, facts.composing);
    if (inField) {
      run.set(editKind, facts.type);
      run.set(edits, run.get(edits) + 1);
    }
    if (facts.type === 'reset') {
      run.set(value, facts.value);
      // A reset is a new start, so a Field compares later edits with this value.
      if (!run.get(controlledMode)) run.set(initialValue, facts.value);
      else if (proposesReset) proposeStart(run);
      return;
    }
    // A composition may end after the text was locked. Its candidate is then not taken.
    if (!run.get(controlledMode) && !run.get(disabled) && !run.get(readOnly)) {
      run.set(value, facts.value);
    }
    if (facts.type === 'input') {
      run.emit(valueChange, {
        value: facts.value,
        composing: facts.composing,
        data: facts.data,
        inputType: facts.inputType,
      });
    }
    if (facts.type === 'change') {
      run.emit(change, { value: facts.value });
    }
    if (facts.type === 'compositionStart') {
      run.emit(compositionStart, { value: facts.value, data: facts.data });
    }
    if (facts.type === 'compositionUpdate') {
      run.emit(compositionUpdate, { value: facts.value, data: facts.data });
    }
    if (facts.type === 'compositionEnd') {
      run.emit(compositionEnd, { value: facts.value, data: facts.data });
    }
  });

  const syncProps = def.action('syncProps', (run) => {
    if (run.get(controlledMode)) {
      const controlled = run.get(props.value);
      if (controlled.kind === 'present') {
        run.set(value, controlled.value);
      }
    }
    run.set(disabled, run.get(policy.disabled));
    run.set(readOnly, run.get(policy.readOnly));
  });
  const retireComposition = def.action('retireComposition', (run) => {
    run.set(composing, false);
    run.set(abandoned, false);
  });
  const reset = def.action<[], boolean>('resetText', (run) => {
    const owned = run.get(controlledMode);
    if (run.get(composing)) run.set(abandoned, true);
    run.set(composing, false);
    run.set(editKind, 'reset');
    run.set(edits, run.get(edits) + 1);
    if (owned) proposeStart(run);
    else {
      const next = run.get(props.defaultValue);
      run.set(value, next);
      // A reset is a new start, so a Field compares later edits with this value.
      run.set(initialValue, next);
    }
    return !owned;
  });

  def.observe([props.value, policy.disabled, policy.readOnly], syncProps);
  def.lifecycle.onCreated(syncProps);
  def.lifecycle.onUnmounted(retireComposition);

  def.expose.state('value', value);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('composing', composing);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.method('focusSelf', focusable.focusSelf);
  def.expose.method('blurSelf', focusable.blurSelf);
  return {
    props,
    policy,
    value,
    initialValue,
    controlled: controlledMode,
    disabled,
    readOnly,
    composing,
    edits,
    editKind,
    focused: focusable.focused,
    focusVisible: focusable.focusVisible,
    focusSelf: focusable.focusSelf,
    blurSelf: focusable.blurSelf,
    onEdit,
    reset,
  };
}
