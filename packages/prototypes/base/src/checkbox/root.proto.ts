import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type ActionHandle,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type Focusable,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { CheckedFieldFacts } from '../field/choice-report';
import { CHECKBOX_CONTEXT, CHECKBOX_FAMILY } from './shared';

export interface CheckboxRootHookResult {
  readonly checked: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly required: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly indeterminate: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly resetValue: ActionHandle<[], boolean>;
}

/** What a Field adds: one policy for the control and the Field around it. */
type CheckboxPolicy = Record<'disabled' | 'readOnly' | 'required', DerivedHandle<boolean>>;

/** The caller names the label that `activate` answers to. */
export function setupCheckboxRoot(
  def: Definition,
  policy?: CheckboxPolicy
): CheckboxRootHookResult & CheckedFieldFacts {
  const inField = typeof policy !== 'undefined';
  def.anatomy.claim(CHECKBOX_FAMILY, { role: 'root' });
  asTrigger();
  const props = def.props.define({
    checked: { type: 'boolean', optional: true },
    defaultChecked: { type: 'boolean', default: false, empty: 'fallback' },
    indeterminate: { type: 'boolean', optional: true },
    defaultIndeterminate: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const own = inField
    ? null
    : def.props.define({
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        readOnly: { type: 'boolean', default: false, empty: 'fallback' },
        required: { type: 'boolean', default: false, empty: 'fallback' },
      });
  const isDisabled = inField ? policy.disabled : own!.disabled;
  const isReadOnly = inField ? policy.readOnly : own!.readOnly;
  const isRequired = inField ? policy.required : own!.required;
  const checked = def.state.define<boolean>('checked', {
    initialize: (read) => {
      const c = read.get(props.checked);
      return c.kind === 'present' ? c.value : read.get(props.defaultChecked);
    },
  });
  const indeterminate = def.state.define<boolean>('indeterminate', {
    initialize: (read) => {
      const i = read.get(props.indeterminate);
      return i.kind === 'present' ? i.value : read.get(props.defaultIndeterminate);
    },
  });
  const initialChecked = def.state.define<boolean>('initialChecked', {
    initialize: (read) => read.get(checked),
  });
  const initialIndeterminate = def.state.define<boolean>('initialIndeterminate', {
    initialize: (read) => read.get(indeterminate),
  });
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(isDisabled),
  });
  const readOnly = def.state.define<boolean>('readOnly', {
    initialize: (read) => read.get(isReadOnly),
  });
  const required = def.state.define<boolean>('required', {
    initialize: (read) => read.get(isRequired),
  });
  const live = def.state.define<boolean>('live', { initialize: () => false });
  const proposals = def.state.define<number>('proposals', { initialize: () => 0 });
  const proposedFrom = def.state.define<boolean>('proposedFrom', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focusable = asFocusable();
  focusable.configure({ disabled });
  const checkedA11y = def.derive<'true' | 'false' | 'mixed'>('checkedA11y', (read) =>
    read.get(indeterminate) ? 'mixed' : read.get(checked) ? 'true' : 'false'
  );
  const checkedChange = def.expose.event<{ checked: boolean; indeterminate: boolean }>(
    'checkedChange'
  );
  const indeterminateChange = def.expose.event<{ indeterminate: boolean }>('indeterminateChange');
  def.context.provide(CHECKBOX_CONTEXT, (read) => ({
    checked: read.get(checked),
    indeterminate: read.get(indeterminate),
    disabled: read.get(disabled),
  }));

  const syncProps = def.action('syncProps', (run) => {
    const c = run.get(props.checked),
      i = run.get(props.indeterminate);
    if (c.kind === 'present') run.set(checked, c.value);
    if (i.kind === 'present') run.set(indeterminate, i.value);
    const nextDisabled = run.get(isDisabled),
      nextReadOnly = run.get(isReadOnly);
    if (nextDisabled !== run.get(disabled) || nextReadOnly !== run.get(readOnly))
      run.set(proposals, 0);
    run.set(disabled, nextDisabled);
    run.set(readOnly, nextReadOnly);
    run.set(required, run.get(isRequired));
    if (nextDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
    if (nextReadOnly) run.set(pressed, false);
  });
  def.observe([props.checked, props.indeterminate, isDisabled, isReadOnly, isRequired], syncProps);
  def.lifecycle.onCreated(syncProps);
  def.lifecycle.onMounted(
    def.action('becomeLive', (run) => {
      run.set(live, true);
      run.set(proposals, 0);
    })
  );

  const toggle = (run: ActionContext) => {
    if (run.get(disabled) || run.get(readOnly)) return;
    const mixed = run.get(indeterminate),
      before = run.get(checked);
    if (mixed) {
      if (run.get(props.indeterminate).kind === 'omitted') run.set(indeterminate, false);
      run.emit(indeterminateChange, { indeterminate: false });
    }
    if (run.get(props.checked).kind === 'omitted') run.set(checked, !before);
    run.emit(checkedChange, {
      checked: !before,
      indeterminate: mixed ? false : run.get(indeterminate),
    });
    if (inField) {
      if (run.get(proposals) === 0) run.set(proposedFrom, before);
      run.set(proposals, run.get(proposals) + 1);
    }
  };
  const activate = def.action('activate', (run) => {
    run.set(pressed, false);
    toggle(run);
  });
  const resetValue = def.action('resetValue', (run) => {
    if (!run.get(live)) return false;
    run.set(pressed, false);
    run.set(proposals, 0);
    const c = run.get(props.checked).kind === 'present',
      i = run.get(props.indeterminate).kind === 'present';
    if (!c) run.set(checked, run.get(initialChecked));
    if (!i) run.set(indeterminate, run.get(initialIndeterminate));
    if (i) run.emit(indeterminateChange, { indeterminate: run.get(initialIndeterminate) });
    if (c)
      run.emit(checkedChange, {
        checked: run.get(initialChecked),
        indeterminate: run.get(initialIndeterminate),
      });
    return true;
  });

  const clearTransient = def.action('clearTransient', (run) => {
    run.set(live, false);
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clearTransient);
  const accessible = asAccessible();
  accessible.role('checkbox');
  accessible.nameFromContent();
  accessible.state('checked', checkedA11y);
  accessible.state('disabled', disabled);
  // A Field says these two for its control.
  if (!inField) {
    accessible.state('readOnly', readOnly);
    accessible.state('required', required);
  }
  accessible.action('activate', activate);
  const onPressCommit = def.action<[PressCommitFacts], void>('onPressCommit', (run, facts) => {
    run.set(pressed, false);
    if (facts.key !== 'Enter') toggle(run);
  });
  def.event.on('press.commit', onPressCommit);
  def.event.onGlobal(
    'key.down',
    def.action('onKeyDown', () => {}),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focusable.focused) && event.key === ' ',
    }
  );
  def.event.on(
    'pointer.enter',
    def.action('pointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  const leave = def.action('pointerLeave', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on('pointer.leave', leave);
  def.event.on('pointer.cancel', leave);
  def.event.on('press.cancel', leave);
  def.event.on(
    'pointer.down',
    def.action('pointerDown', (run) => {
      if (!run.get(disabled) && !run.get(readOnly)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('pointerUp', (run) => run.set(pressed, false))
  );
  def.expose.state('checked', checked);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('required', required);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('indeterminate', indeterminate);
  def.expose.state('focused', focusable.focused);
  def.expose.state('focusVisible', focusable.focusVisible);
  def.expose.method('focusSelf', focusable.focusSelf);
  def.expose.action('resetValue', resetValue);
  return {
    checked,
    disabled,
    readOnly,
    required,
    hovered,
    pressed,
    indeterminate,
    focused: focusable.focused,
    focusVisible: focusable.focusVisible,
    focusSelf: focusable.focusSelf,
    resetValue,
    initialChecked,
    proposals,
    proposedFrom,
    activate,
  };
}

export const asCheckboxRoot: AsHook<CheckboxRootHookResult> = defineAsHook<CheckboxRootHookResult>({
  name: 'as-checkbox-root',
  setup(def) {
    const box = setupCheckboxRoot(def);
    asControlLabel().target(box.activate);
    return box;
  },
});

const checkboxRoot = definePrototype({
  name: 'base-checkbox-root',
  setup() {
    asCheckboxRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default checkboxRoot;
