import {
  asAccessible,
  type ActionContext,
  type Definition,
  type DerivedHandle,
  type PropHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';

type Fact<T> = StateHandle<T> | PropHandle<T> | DerivedHandle<T>;

/** What a control says about itself. The Field's own policy is not part of it. */
export interface FieldControlFacts<T> {
  /** The value that the owner has accepted. An edit that still waits for its answer is not one. */
  value: Fact<T>;
  /** The value that `dirty` compares with. */
  initialValue: Fact<T>;
  focused: Fact<boolean>;
  composing: Fact<boolean>;
  disabled: Fact<boolean>;
  readOnly: Fact<boolean>;
  required: Fact<boolean>;
}

export interface FieldControlBinding {
  /** The control's policy together with that of the Field around it, if there is one. */
  disabled: DerivedHandle<boolean>;
  readOnly: DerivedHandle<boolean>;
  required: DerivedHandle<boolean>;
  invalid: DerivedHandle<boolean>;
  pending: DerivedHandle<boolean>;
  /** Names an event that a Field validates on. Every other change of a fact reaches it by itself. */
  notify(run: ActionContext, reason: 'input' | 'change' | 'blur' | 'compositionend'): void;
}

/**
 * Connects a part with the Field around it. Without a Field the part keeps its own policy.
 * The part owns its value; the Field reads the facts and never writes them.
 */
export function setupFieldControl<T>(
  def: Definition,
  facts: FieldControlFacts<T>
): FieldControlBinding {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
  const context = def.context.consumeOptional(FIELD_CONTEXT);
  const mounted = def.state.define<boolean>('fieldActive', { initialize: () => false });
  const disabled = def.derive<boolean>('fieldDisabled', (read) => {
    const field = read.get(context);
    return read.get(facts.disabled) || (field.kind === 'some' && field.value.disabled);
  });
  const readOnly = def.derive<boolean>('fieldReadOnly', (read) => {
    const field = read.get(context);
    return read.get(facts.readOnly) || (field.kind === 'some' && field.value.readOnly);
  });
  const required = def.derive<boolean>('fieldRequired', (read) => {
    const field = read.get(context);
    return read.get(facts.required) || (field.kind === 'some' && field.value.required);
  });
  const invalid = def.derive<boolean>('invalid', (read) => {
    const field = read.get(context);
    return field.kind === 'some' && field.value.invalid;
  });
  const pending = def.derive<boolean>('pending', (read) => {
    const field = read.get(context);
    return field.kind === 'some' && field.value.pending;
  });
  const errorKey = def.derive<string>('fieldErrorKey', (read) =>
    read.get(invalid) ? 'error' : ''
  );
  def.expose.state('fieldDisabled', disabled);
  def.expose.state('fieldReadOnly', readOnly);
  def.expose.state('fieldRequired', required);
  def.expose.state('invalid', invalid);
  def.expose.state('pending', pending);
  def.expose.value('__fieldLease', {});
  // The values stand apart, because their type is the part's own.
  def.expose.state('__fieldValue', facts.value);
  def.expose.state('__fieldInitialValue', facts.initialValue);
  def.expose.state(
    '__fieldSnapshot',
    def.derive('fieldSnapshot', (read) => ({
      focused: read.get(facts.focused),
      composing: read.get(facts.composing),
      disabled: read.get(facts.disabled),
      readOnly: read.get(facts.readOnly),
      required: read.get(facts.required),
      active: read.get(mounted),
    }))
  );

  const accessible = asAccessible();
  accessible.part(FIELD_FAMILY, { key: 'control' });
  // The part itself says that it is disabled, with or without a Field.
  accessible.state('readOnly', readOnly);
  accessible.state('required', required);
  accessible.state('invalid', invalid);
  accessible.state('busy', pending);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'label', key: 'label' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'description', key: 'description' },
  });
  accessible.relation('errorMessage', {
    target: { kind: 'part', family: FIELD_FAMILY, role: 'error', key: errorKey },
  });

  const report = (run: ActionContext, reason: string) => {
    if (!run.get(mounted) || run.get(context).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
    if (roots.length === 1) roots.at(0).call('__fieldNotify', reason);
  };
  const sync = def.action('syncField', (run) => report(run, 'sync'));
  def.observe(
    [
      facts.value,
      facts.initialValue,
      facts.focused,
      facts.disabled,
      facts.readOnly,
      facts.required,
    ],
    sync
  );
  def.observe(facts.composing, sync);
  def.lifecycle.onMounted(
    def.action('mountFieldControl', (run) => {
      run.set(mounted, true);
      report(run, 'sync');
    })
  );
  // The Field hears from its own list of parts that the control is gone.
  def.lifecycle.onUnmounted(
    def.action('unmountFieldControl', (run) => {
      run.set(mounted, false);
    })
  );
  return { disabled, readOnly, required, invalid, pending, notify: report };
}
