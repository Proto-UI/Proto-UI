import {
  asAccessible,
  data,
  type ActionContext,
  type ActionHandle,
  type Definition,
  type DerivedHandle,
  type Focusable,
  type KeyFacts,
  type PlainValue,
  type PropHandle,
  type Renderer,
  type StateHandle,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';

/** Enter without a modifier, and not held down. */
const submitsOn = (event: KeyFacts) =>
  event.key === 'Enter' &&
  !event.repeat &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.shiftKey;

type Fact<T> = StateHandle<T> | PropHandle<T> | DerivedHandle<T>;

/** What a control says about itself. The Field's own policy is not part of it. */
export interface FieldControlFacts<T> {
  /** The value that the owner has accepted. An edit that still waits for its answer is not one. */
  value: Fact<T>;
  /** The value that `dirty` compares with. */
  initialValue: Fact<T>;
  focused: Fact<boolean> | Focusable['focused'];
  composing: Fact<boolean>;
  disabled: Fact<boolean>;
  readOnly: Fact<boolean>;
  required: Fact<boolean>;
  /** How the part takes the focus when it does not hold it itself, as a group does. */
  focus?: ActionHandle<[], void>;
  /** Back to the value that it started with. An owner is asked for it instead. */
  reset: ActionHandle<[], boolean>;
  /** Whether Enter in it submits the Form. Without one it never does. */
  submits?: Fact<boolean>;
}

/** The control's policy together with that of the Field around it, if there is one. */
export interface FieldPolicy {
  disabled: DerivedHandle<boolean>;
  readOnly: DerivedHandle<boolean>;
  required: DerivedHandle<boolean>;
  minLength: DerivedHandle<number>;
  maxLength: DerivedHandle<number>;
  invalid: DerivedHandle<boolean>;
}

export interface FieldControlBinding extends FieldPolicy {
  pending: DerivedHandle<boolean>;
  /** Names an event that a Field validates on. Every other change of a fact reaches it by itself. */
  notify(run: ActionContext, reason: 'sync' | 'input' | 'change' | 'blur' | 'compositionend'): void;
}

/** For a part that needs the policy before it can name its facts. Pass the result on. */
export function setupFieldPolicy(
  def: Definition,
  own: Pick<FieldControlFacts<unknown>, 'disabled' | 'readOnly' | 'required'>
): FieldPolicy {
  const context = def.context.consumeOptional(FIELD_CONTEXT);
  const disabled = def.derive<boolean>('fieldDisabled', (read) => {
    const field = read.get(context);
    return read.get(own.disabled) || (field.kind === 'some' && field.value.disabled);
  });
  const readOnly = def.derive<boolean>('fieldReadOnly', (read) => {
    const field = read.get(context);
    return read.get(own.readOnly) || (field.kind === 'some' && field.value.readOnly);
  });
  const required = def.derive<boolean>('fieldRequired', (read) => {
    const field = read.get(context);
    return read.get(own.required) || (field.kind === 'some' && field.value.required);
  });
  const minLength = def.derive<number>('fieldMinLength', (read) => {
    const field = read.get(context);
    return field.kind === 'some' ? field.value.minLength : -1;
  });
  const maxLength = def.derive<number>('fieldMaxLength', (read) => {
    const field = read.get(context);
    return field.kind === 'some' ? field.value.maxLength : -1;
  });
  const invalid = def.derive<boolean>('invalid', (read) => {
    const field = read.get(context);
    return field.kind === 'some' && field.value.invalid;
  });
  return { disabled, readOnly, required, invalid, minLength, maxLength };
}

/**
 * Connects a part with the Field around it. Without a Field the part keeps its own policy.
 * The part owns its value; the Field reads the facts and never writes them.
 */
export function setupFieldControl<T extends PlainValue>(
  def: Definition,
  facts: FieldControlFacts<T>,
  given?: FieldPolicy
): FieldControlBinding {
  def.anatomy.claim(FIELD_FAMILY, { role: 'control' });
  const context = def.context.consumeOptional(FIELD_CONTEXT);
  const mounted = def.state.define<boolean>('fieldActive', { initialize: () => false });
  const policy = typeof given === 'undefined' ? setupFieldPolicy(def, facts) : given;
  const pending = def.derive<boolean>('pending', (read) => {
    const field = read.get(context);
    return field.kind === 'some' && field.value.pending;
  });
  const errorKey = def.derive<string>('fieldErrorKey', (read) =>
    read.get(policy.invalid) ? 'error' : ''
  );
  def.expose.state('fieldDisabled', policy.disabled);
  def.expose.state('fieldReadOnly', policy.readOnly);
  def.expose.state('fieldRequired', policy.required);
  def.expose.state('invalid', policy.invalid);
  def.expose.state('pending', pending);
  // What the part says of itself, without what the Field asks of it.
  def.expose.state('__fieldActive', mounted);
  def.expose.state(
    '__fieldValue',
    def.derive<PlainValue>('fieldValue', (read) => data.of(read.get(facts.value)))
  );
  def.expose.state(
    '__fieldInitialValue',
    def.derive<PlainValue>('fieldInitialValue', (read) => data.of(read.get(facts.initialValue)))
  );
  // Copies, because a State that has a public name already must not get a second one: a skin's
  // selector is made from its name.
  const own = (name: string, fact: FieldControlFacts<T>['focused']) =>
    def.derive<boolean>(name, (read) => read.get(fact));
  def.expose.state('__fieldFocused', own('ownFocused', facts.focused));
  def.expose.state('__fieldComposing', own('ownComposing', facts.composing));
  def.expose.state('__fieldOwnDisabled', own('ownDisabledFact', facts.disabled));
  def.expose.state('__fieldOwnReadOnly', own('ownReadOnlyFact', facts.readOnly));
  def.expose.state('__fieldOwnRequired', own('ownRequiredFact', facts.required));
  def.expose.action('__resetControl', facts.reset);
  def.expose.action(
    '__focusControl',
    facts.focus ??
      def.action('focusControl', (run) => {
        run.focusSelf();
      })
  );

  const accessible = asAccessible();
  accessible.part(FIELD_FAMILY, { key: 'control' });
  // The part itself says that it is disabled, with or without a Field.
  accessible.state('readOnly', policy.readOnly);
  accessible.state('required', policy.required);
  accessible.state('invalid', policy.invalid);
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
    // A focused control that leaves the tree loses its place before its focus.
    if (run.anatomy.order.indexOfSelf(FIELD_FAMILY) < 0) return;
    const roots = run.anatomy.order.partsOf(FIELD_FAMILY, 'root');
    if (roots.length === 1) roots.at(0).call('__fieldNotify', reason);
  };
  const sync = def.action('syncField', (run) => report(run, 'sync'));
  const submits = facts.submits;
  if (typeof submits !== 'undefined') {
    // The editor has the focus, so Enter reaches it on every host.
    const takesEnter = def.state.define<boolean>('takesEnter', { initialize: () => false });
    const wanted = def.derive<boolean>('enterWanted', (read) => {
      const field = read.get(context);
      return read.get(submits) && field.kind === 'some' && field.value.submits;
    });
    const follow = def.action('followEnter', (run) => {
      run.set(takesEnter, run.get(wanted));
    });
    def.observe(wanted, follow);
    def.lifecycle.onMounted(follow);
    def.event.on(
      'key.down',
      def.action<[KeyFacts], void>('submitOnEnter', (run, event) => {
        if (run.get(takesEnter) && submitsOn(event)) report(run, 'enter');
      }),
      { preventDefault: (read, event) => read.get(takesEnter) && submitsOn(event) }
    );
  }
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
  return {
    disabled: policy.disabled,
    readOnly: policy.readOnly,
    required: policy.required,
    minLength: policy.minLength,
    maxLength: policy.maxLength,
    invalid: policy.invalid,
    pending,
    notify: report,
  };
}

/** 0.3 skins read what the Field lends from a binding. The other states are the part's own. */
export function projectFieldControl<
  Captured extends {
    stateHandles?: Record<string, unknown>;
    getAsHookHandle?: (name: string) => unknown;
  },
>(captured: Captured, name: string, render: (renderer: Renderer) => TemplateNode | null) {
  const { invalid, pending, fieldRequired, required, ...own } = captured.stateHandles!;
  // A choice has a requirement of its own. A text only borrows the one of its Field.
  const stateHandles = typeof fieldRequired === 'undefined' ? { ...own, required } : own;
  const binding = {
    state: {
      ...stateHandles,
      invalid,
      pending,
      fieldDisabled: stateHandles.disabled,
      fieldReadOnly: stateHandles.readOnly,
      fieldRequired: fieldRequired ?? required,
    },
  };
  return {
    ...captured,
    stateHandles,
    render,
    getAsHookHandle: (key: string) => (key === name ? binding : captured.getAsHookHandle?.(key)),
  } as never;
}
