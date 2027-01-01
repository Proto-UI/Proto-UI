import {
  asControlLabel,
  delay,
  type ActionHandle,
  type Definition,
  type DerivedHandle,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_LABEL_PAIR } from './authoring';
import {
  setupFieldControl,
  setupFieldPolicy,
  type FieldControlBinding,
  type FieldPolicy,
} from './control-setup';

/** The facts of a control whose every edit is a finished choice. */
export interface ChoiceFacts {
  /** Choices that the owner may still answer. Zero again once they are settled or withdrawn. */
  proposals: StateHandle<number>;
  /** The value differs from the one before the first of them. */
  moved: DerivedHandle<boolean>;
  /** What the Field is told. A finished choice, if the part names nothing else. */
  reason?: StateHandle<'input' | 'change' | 'compositionend'>;
}

/**
 * Tells the Field of a choice after the owner had its turn to answer. Choices of one turn are
 * one report, and a choice that the owner refused is none.
 */
export function reportChoices(def: Definition, field: FieldControlBinding, facts: ChoiceFacts) {
  const given = facts.reason;
  const reason =
    typeof given === 'undefined'
      ? def.derive<'input' | 'change' | 'compositionend'>('choiceReason', () => 'change')
      : given;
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
    facts.proposals,
    def.action('waitForOwner', (run) => {
      if (run.get(facts.proposals) === 0) run.cancel(settle);
      else run.start(settle);
    })
  );
  def.observe(
    settled,
    def.action('reportChoice', (run) => {
      if (run.get(facts.proposals) === 0) return;
      const moved = run.get(facts.moved);
      run.set(facts.proposals, 0);
      if (moved) field.notify(run, run.get(reason));
    })
  );
}

/** A part that is on or off, as a Field needs to know it. */
export interface CheckedFieldFacts {
  checked: StateHandle<boolean>;
  initialChecked: StateHandle<boolean>;
  focused: Focusable['focused'];
  proposals: StateHandle<number>;
  proposedFrom: StateHandle<boolean>;
  activate: ActionHandle<[], void>;
  resetValue: ActionHandle<[], boolean>;
}

/** Makes a part that is on or off the control of the Field around it. */
export function setupCheckedFieldControl<Part extends CheckedFieldFacts>(
  def: Definition,
  setup: (policy: FieldPolicy) => Part
) {
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const policy = setupFieldPolicy(def, props);
  const part = setup(policy);
  const field = setupFieldControl<boolean>(
    def,
    {
      value: part.checked,
      initialValue: part.initialChecked,
      focused: part.focused,
      composing: def.derive<boolean>('checkedComposing', () => false),
      disabled: props.disabled,
      readOnly: props.readOnly,
      required: props.required,
      reset: part.resetValue,
    },
    policy
  );
  reportChoices(def, field, {
    proposals: part.proposals,
    moved: def.derive<boolean>(
      'checkedMoved',
      (read) => read.get(part.checked) !== read.get(part.proposedFrom)
    ),
  });
  def.observe(
    part.focused,
    def.action('reportCheckedBlur', (run) => {
      if (!run.get(part.focused)) field.notify(run, 'blur');
    })
  );
  asControlLabel().target(part.activate, FIELD_LABEL_PAIR);
  return { ...part, field };
}
