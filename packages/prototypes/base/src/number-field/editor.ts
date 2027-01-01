import {
  asAccessible,
  asFocusable,
  type Definition,
  type DerivedHandle,
  type KeyFacts,
  type TextEditFacts,
} from '@proto.ui/core/authoring';
import { NUMBER_FIELD_FAMILY } from './authoring';
import { NUMBER_FIELD_AUTHORING_CONTEXT } from './authoring-context';

/** Home and End belong to the text where the field has no such bound. */
function movesNumber(key: string, hasMin: boolean, hasMax: boolean): boolean {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    (key === 'Home' && hasMin) ||
    (key === 'End' && hasMax)
  );
}

/**
 * The text field of a number. It shows the draft of the root, and passes on what is typed and
 * which keys step. In a Field, the Field names it.
 */
export function setupNumberFieldEditor(def: Definition, required?: DerivedHandle<boolean>) {
  const inField = typeof required !== 'undefined';
  def.anatomy.claim(NUMBER_FIELD_FAMILY, { role: 'input' });
  const context = def.context.consume(NUMBER_FIELD_AUTHORING_CONTEXT);
  const value = def.derive<number>('value', (read) => read.get(context).readout);
  const empty = def.derive<boolean>('empty', (read) => read.get(context).value === null);
  const disabled = def.derive<boolean>('disabled', (read) => read.get(context).disabled);
  const readOnly = def.derive<boolean>('readOnly', (read) => read.get(context).readOnly);
  const needed = def.derive<boolean>('required', (read) => read.get(context).required);
  // States, because a key is judged before the action runs.
  const canStep = def.state.define<boolean>('canStep', { initialize: () => false });
  const hasMin = def.state.define<boolean>('hasMin', { initialize: () => false });
  const hasMax = def.state.define<boolean>('hasMax', { initialize: () => false });
  const syncKeys = def.action('syncKeys', (run) => {
    const root = run.get(context);
    run.set(canStep, !root.disabled && !root.readOnly);
    run.set(hasMin, root.min !== null);
    run.set(hasMax, root.max !== null);
  });
  def.observe([context], syncKeys);
  def.lifecycle.onCreated(syncKeys);
  const composing = def.state.define<boolean>('composing', { initialize: () => false });
  /** The root ended the composition that the host still runs. What it gives is not taken. */
  const abandoned = def.state.define<boolean>('abandoned', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled });
  def.expose.state('value', value);
  def.expose.state('empty', empty);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('required', needed);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.method('focusSelf', focus.focusSelf);
  def.expose.method(
    'getValue',
    def.action<[], number | null>('getValue', (run) => run.get(context).value),
    { disposed: null }
  );

  const accessible = asAccessible();
  accessible.role('spinbutton');
  accessible.name(def.derive<string>('numberLabel', (read) => read.get(context).label));
  accessible.state('valueNow', value, {
    when: def.derive<boolean>('filled', (read) => read.get(context).value !== null),
  });
  accessible.state(
    'valueMin',
    def.derive<number>('valueMin', (read) => read.get(context).min ?? 0),
    { when: hasMin }
  );
  accessible.state(
    'valueMax',
    def.derive<number>('valueMax', (read) => read.get(context).max ?? 0),
    { when: hasMax }
  );
  accessible.state(
    'valueText',
    def.derive<string>('valueText', (read) => read.get(context).formatted)
  );
  accessible.state('disabled', disabled);
  // A Field says the rest for its control.
  if (!inField) {
    accessible.state('readOnly', readOnly);
    accessible.state('required', needed);
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: NUMBER_FIELD_FAMILY, role: 'label', key: 'label' },
    });
  }

  const onEdit = def.action<[TextEditFacts], void>('onEdit', (run, facts) => {
    if (facts.type === 'compositionStart') run.set(abandoned, false);
    const left = run.get(abandoned);
    run.set(composing, facts.composing && !left);
    if (!facts.composing) run.set(abandoned, false);
    const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
    if (roots.length !== 1 || left) return;
    if (
      facts.type === 'input' ||
      facts.type === 'compositionStart' ||
      facts.type === 'compositionEnd'
    )
      roots.at(0).call('requestInput', facts.value, facts.composing);
  });
  def.native.textControl({
    lineMode: 'single',
    value: def.derive<string>('numberDraft', (read) => read.get(context).draft),
    disabled,
    readOnly,
    required: inField ? required : needed,
    name: def.derive<string>('numberName', (read) => read.get(context).name),
    inputMode: 'decimal',
    onEdit,
  });
  def.observe(
    def.derive<number>('numberRevision', (read) => read.get(context).editRevision),
    def.action('leaveComposition', (run) => {
      if (run.get(composing)) run.set(abandoned, true);
      run.set(composing, false);
    })
  );
  def.observe(
    focus.focused,
    def.action('commitOnBlur', (run) => {
      if (run.get(focus.focused)) return;
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
      if (roots.length === 1) roots.at(0).call('commitValue');
    })
  );
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('onKeyDown', (run, event) => {
      if (!run.get(focus.focused) || run.get(composing) || !run.get(canStep)) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key !== 'Enter' && !movesNumber(event.key, run.get(hasMin), run.get(hasMax)))
        return;
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
      if (roots.length !== 1) return;
      if (event.key === 'ArrowUp') roots.at(0).call('stepBy', event.shiftKey ? 10 : 1);
      else if (event.key === 'ArrowDown') roots.at(0).call('stepBy', event.shiftKey ? -10 : -1);
      else if (event.key === 'Home') roots.at(0).call('__toBound', false);
      else if (event.key === 'End') roots.at(0).call('__toBound', true);
      else roots.at(0).call('commitValue');
    }),
    {
      preventDefault: (read, event) =>
        read.get(focus.focused) &&
        !read.get(composing) &&
        read.get(canStep) &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        movesNumber(event.key, read.get(hasMin), read.get(hasMax)),
    }
  );
  def.lifecycle.onMounted(
    def.action('mountEditor', (run) => {
      run.set(composing, false);
      run.set(abandoned, false);
    })
  );
  def.expose.action(
    'resetValue',
    def.action<[], boolean>('resetNumber', (run) => {
      const roots = run.anatomy.order.partsOf(NUMBER_FIELD_FAMILY, 'root');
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
    empty,
    disabled,
    readOnly,
    required: needed,
    composing,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}
