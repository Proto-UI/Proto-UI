import {
  data,
  defineAsHook,
  definePrototype,
  equals,
  list,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type PlainValue,
  type Renderer,
} from '@proto.ui/core/authoring';
import { FIELDSET_CONTEXT } from '../fieldset/shared';
import { FORM_CONTEXT } from '../form/shared';
import { FIELD_CONTEXT, FIELD_FAMILY } from './authoring';
import type { FieldStatus, FieldValidationReason } from './types';

// Custom controls must consume the same typed channel as the Field root.
export { FIELD_CONTEXT };

type Request = { requestId: string; value: PlainValue; reason: FieldValidationReason };
/** What `FieldValiditySnapshot` says, with the flags as texts. */
type Validity = {
  status: FieldStatus;
  invalid: boolean;
  pending: boolean;
  dirty: boolean;
  touched: boolean;
  filled: boolean;
  focused: boolean;
  flags: readonly string[];
  errors: readonly string[];
};

/** The Root owns what is known about the value. The control alone owns the value. */
/** `entersForm` tells whether Enter in its control submits the Form around it. */
export function setupFieldRoot(def: Definition, entersForm = false) {
  def.anatomy.claim(FIELD_FAMILY, { role: 'root' });
  const length = { type: 'number', default: -1, empty: 'fallback' } as const;
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    required: { type: 'boolean', default: false, empty: 'fallback' },
    minLength: { ...length, constraints: { integer: true, min: -1 } },
    maxLength: { ...length, constraints: { integer: true, min: -1 } },
    invalid: { type: 'boolean', optional: true },
    errors: { type: 'string-list', default: [], empty: 'fallback' },
    defaultInvalid: { type: 'boolean', default: false, empty: 'fallback' },
    defaultErrors: { type: 'string-list', default: [], empty: 'fallback' },
    validationMode: {
      type: 'enum',
      options: ['onBlur', 'onChange', 'manual'],
      default: 'onBlur',
      empty: 'fallback',
    },
    externalValidation: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const fieldset = def.context.consumeOptional(FIELDSET_CONTEXT);
  const form = def.context.consumeOptional(FORM_CONTEXT);

  /** The control as the Root read it last. Without a registered control the id is empty. */
  const source = def.state.define<string>('controlId', { initialize: () => '' });
  const value = def.state.define<PlainValue>('controlValue', { initialize: () => data.of(null) });
  const dirty = def.state.define<boolean>('dirty', { initialize: () => false });
  const focused = def.state.define<boolean>('focused', { initialize: () => false });
  const composing = def.state.define<boolean>('controlComposing', { initialize: () => false });
  const ownDisabled = def.state.define<boolean>('controlDisabled', { initialize: () => false });
  const ownReadOnly = def.state.define<boolean>('controlReadOnly', { initialize: () => false });
  const ownRequired = def.state.define<boolean>('controlRequired', { initialize: () => false });
  /** The defaults stand until the first control has been there. */
  const known = def.state.define<boolean>('controlKnown', { initialize: () => false });

  const live = def.state.define<boolean>('fieldLive', { initialize: () => false });
  const touched = def.state.define<boolean>('touched', { initialize: () => false });
  const ownInvalid = def.state.define<boolean>('ownInvalid', {
    initialize: (read) => read.get(props.defaultInvalid),
  });
  const ownErrors = def.state.define<readonly string[]>('ownErrors', {
    initialize: (read) => read.get(props.defaultErrors),
  });
  const ownFlags = def.state.define<readonly string[]>('ownFlags', {
    initialize: (read) => (read.get(props.defaultInvalid) ? ['customError'] : []),
  });
  const ownStatus = def.state.define<FieldStatus>('ownStatus', {
    initialize: (read) => (read.get(props.defaultInvalid) ? 'invalid' : 'unvalidated'),
  });
  /** The request that the application may still answer. */
  const awaited = def.state.define<string>('awaitedRequest', { initialize: () => '' });
  const reason = def.state.define<FieldValidationReason>('requestReason', {
    initialize: () => 'manual',
  });
  const requests = def.state.define<number>('requests', { initialize: () => 0 });
  const results = def.state.define<number>('results', { initialize: () => 0 });
  /** The last request and result that went out. A newer one may come before the older is told. */
  const asked = def.state.define<string>('askedRequest', { initialize: () => '' });
  const told = def.state.define<number>('toldResult', { initialize: () => 0 });

  const controlled = def.derive<boolean>(
    'validityControlled',
    (read) => read.get(props.invalid).kind === 'present'
  );
  const invalid = def.derive<boolean>('invalid', (read) => {
    const owner = read.get(props.invalid);
    return owner.kind === 'present' ? owner.value : read.get(ownInvalid);
  });
  const errors = def.derive<readonly string[]>('errors', (read) =>
    read.get(controlled) ? read.get(props.errors) : read.get(ownErrors)
  );
  const flags = def.derive<readonly string[]>('flags', (read) =>
    read.get(controlled) ? (read.get(invalid) ? ['customError'] : []) : read.get(ownFlags)
  );
  const pending = def.derive<boolean>(
    'pending',
    (read) => read.get(source) !== '' && read.get(awaited) !== ''
  );
  const status = def.derive<FieldStatus>('status', (read) => {
    if (read.get(source) === '') return 'unvalidated';
    const now = read.get(controlled)
      ? read.get(invalid)
        ? 'invalid'
        : 'valid'
      : read.get(ownStatus);
    return now === 'valid' && read.get(pending) ? 'unvalidated' : now;
  });
  const filled = def.derive<boolean>('filled', (read) => !data.isEmpty(read.get(value)));
  const enters = def.state.define<number>('fieldEnters', { initialize: () => 0 });
  const disabled = def.derive<boolean>('disabled', (read) => {
    const group = read.get(fieldset);
    const around = read.get(form);
    return (
      read.get(props.disabled) ||
      read.get(ownDisabled) ||
      (group.kind === 'some' && group.value.disabled) ||
      (around.kind === 'some' && around.value.disabled)
    );
  });
  const readOnly = def.derive<boolean>(
    'readOnly',
    (read) => read.get(props.readOnly) || read.get(ownReadOnly)
  );
  const required = def.derive<boolean>(
    'required',
    (read) => read.get(props.required) || read.get(ownRequired)
  );
  const errorMessage = def.derive<string>('errorMessage', (read) => {
    const given = list.join(read.get(errors), ' ');
    if (given !== '') return given;
    const first = list.at(read.get(flags), 0, '');
    return first === 'valueMissing'
      ? 'This field is required.'
      : first === 'tooShort'
        ? 'The value is too short.'
        : first === 'tooLong'
          ? 'The value is too long.'
          : first === 'customError'
            ? 'Please correct this value.'
            : '';
  });
  def.expose.state('invalid', invalid);
  def.expose.state('pending', pending);
  def.expose.state('dirty', dirty);
  def.expose.state('touched', touched);
  def.expose.state('filled', filled);
  def.expose.state('focused', focused);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('required', required);
  const validationRequest = def.expose.event<Request>('validationRequest');
  const validityChange = def.expose.event<Validity>('validityChange');
  def.context.provide(FIELD_CONTEXT, (read) => ({
    status: read.get(status),
    invalid: read.get(invalid),
    pending: read.get(pending),
    dirty: read.get(dirty),
    touched: read.get(touched),
    filled: read.get(filled),
    focused: read.get(focused),
    flags: read.get(flags),
    errors: read.get(errors),
    errorMessage: read.get(errorMessage),
    disabled: read.get(disabled),
    readOnly: read.get(readOnly),
    required: read.get(required),
    minLength: read.get(props.minLength),
    maxLength: read.get(props.maxLength),
    submits: entersForm && read.get(form).kind === 'some',
  }));

  const forget = (run: ActionContext) => {
    run.set(ownInvalid, false);
    run.set(ownErrors, []);
    run.set(ownFlags, []);
    run.set(ownStatus, 'unvalidated');
    // A result that nobody heard yet is none any more.
    run.set(told, run.get(results));
  };
  const read = (run: ActionContext) => {
    const parts = run.anatomy.order.partsOf(FIELD_FAMILY, 'control');
    const before = run.get(value);
    if (parts.length !== 1 || !parts.at(0).get('__fieldActive')) {
      if (run.get(source) === '') return;
      run.set(source, '');
      run.set(value, data.of(null));
      run.set(dirty, false);
      run.set(focused, false);
      run.set(composing, false);
      run.set(ownDisabled, false);
      run.set(ownReadOnly, false);
      run.set(ownRequired, false);
      run.set(awaited, '');
      run.set(touched, false);
      forget(run);
      return;
    }
    const control = parts.at(0);
    const next = control.get('__fieldValue');
    const replaced = run.get(source) !== control.id();
    if (replaced || !equals(before, next)) {
      run.set(awaited, '');
      if (run.get(known)) forget(run);
      if (replaced) run.set(touched, false);
    }
    if (control.get('__fieldComposing') && !run.get(composing)) run.set(awaited, '');
    run.set(known, true);
    run.set(source, control.id());
    run.set(value, next);
    run.set(dirty, !equals(next, control.get('__fieldInitialValue')));
    run.set(focused, control.get('__fieldFocused'));
    run.set(composing, control.get('__fieldComposing'));
    run.set(ownDisabled, control.get('__fieldOwnDisabled'));
    run.set(ownReadOnly, control.get('__fieldOwnReadOnly'));
    run.set(ownRequired, control.get('__fieldOwnRequired'));
  };
  const canValidate = (run: ActionContext) =>
    run.get(live) && run.get(source) !== '' && !run.get(disabled) && !run.get(composing);
  const check = (run: ActionContext, why: FieldValidationReason) => {
    const now = run.get(value);
    const size = data.textLength(now);
    const short = size > 0 && run.get(props.minLength) >= 0 && size < run.get(props.minLength);
    const long = size > 0 && run.get(props.maxLength) >= 0 && size > run.get(props.maxLength);
    const missing = run.get(required) && data.isEmpty(now);
    const broken = missing || short || long;
    const asks = !broken && run.get(props.externalValidation);
    run.set(ownErrors, []);
    run.set(
      ownFlags,
      missing
        ? ['valueMissing']
        : short && long
          ? ['tooShort', 'tooLong']
          : short
            ? ['tooShort']
            : long
              ? ['tooLong']
              : []
    );
    run.set(ownInvalid, broken);
    // A value that the application still judges is not a valid one.
    run.set(ownStatus, broken ? 'invalid' : asks ? 'unvalidated' : 'valid');
    if (asks) {
      run.set(requests, run.get(requests) + 1);
      run.set(
        awaited,
        'field-' +
          run.anatomy.order.idOfSelf(FIELD_FAMILY) +
          '-' +
          text.fromNumber(run.get(requests))
      );
      run.set(reason, why);
    } else {
      run.set(awaited, '');
      run.set(results, run.get(results) + 1);
    }
  };
  // Who listens to these may act on the Field, so they wait until all parts know the change.
  def.observe(
    requests,
    def.action('askApplication', (run) => {
      if (run.get(awaited) === '' || run.get(awaited) === run.get(asked)) return;
      run.set(asked, run.get(awaited));
      run.emit(validationRequest, {
        requestId: run.get(awaited),
        value: run.get(value),
        reason: run.get(reason),
      });
    })
  );
  def.observe(
    results,
    def.action('tellResult', (run) => {
      if (run.get(awaited) !== '' || run.get(told) === run.get(results)) return;
      run.set(told, run.get(results));
      run.emit(validityChange, {
        status: run.get(ownStatus),
        invalid: run.get(ownInvalid),
        pending: false,
        dirty: run.get(dirty),
        touched: run.get(touched),
        filled: run.get(filled),
        focused: run.get(focused),
        flags: run.get(ownFlags),
        errors: run.get(ownErrors),
      });
    })
  );
  const sync = def.action('syncFieldControl', (run) => read(run));
  def.anatomy.subscribeParts(FIELD_FAMILY, 'control', sync);
  def.observe(
    required,
    def.action('requirementChanged', (run) => {
      run.set(awaited, '');
      forget(run);
    })
  );
  def.observe(
    [props.minLength, props.maxLength, props.externalValidation],
    def.action('constraintsChanged', (run) => {
      run.set(awaited, '');
      forget(run);
    })
  );
  def.observe(
    [disabled, readOnly, props.invalid, props.errors, props.validationMode],
    def.action('policyChanged', (run) => {
      run.set(awaited, '');
    })
  );

  const validate = (run: ActionContext, why: FieldValidationReason) => {
    // The control may not have told its last change yet.
    read(run);
    if (canValidate(run)) check(run, why);
  };
  const clear = (run: ActionContext) => {
    run.set(awaited, '');
    run.set(touched, false);
    forget(run);
  };
  def.expose.method(
    'validate',
    def.action<[why?: FieldValidationReason], string | null>('validate', (run, why = 'manual') => {
      validate(run, why);
      if (!canValidate(run)) return null;
      return run.get(awaited) === '' ? null : run.get(awaited);
    }),
    { disposed: null }
  );
  def.expose.method(
    'getValidity',
    def.action<[], Validity>('getValidity', (run) => ({
      status: run.get(status),
      invalid: run.get(invalid),
      pending: run.get(pending),
      dirty: run.get(dirty),
      touched: run.get(touched),
      filled: run.get(filled),
      focused: run.get(focused),
      flags: run.get(flags),
      errors: run.get(errors),
    }))
  );
  def.expose.method(
    'resolveValidation',
    def.action<
      [requestId: string, result: { invalid: boolean; errors?: readonly string[] }],
      boolean
    >('resolveValidation', (run, requestId, result) => {
      // A listener of the control may answer before the control has told what it just became.
      read(run);
      if (!canValidate(run) || requestId === '' || run.get(awaited) !== requestId) return false;
      run.set(awaited, '');
      run.set(ownInvalid, result.invalid);
      run.set(ownErrors, result.invalid ? (result.errors ?? []) : []);
      run.set(ownFlags, result.invalid ? ['customError'] : []);
      run.set(ownStatus, result.invalid ? 'invalid' : 'valid');
      run.set(results, run.get(results) + 1);
      return true;
    }),
    { disposed: false }
  );
  def.expose.method(
    'cancelValidation',
    def.action('cancelValidation', (run) => {
      run.set(awaited, '');
    })
  );
  def.expose.method('resetValidation', def.action('resetValidation', clear));
  def.expose.method(
    'focusControl',
    def.action<[], boolean>('focusControl', (run) => {
      if (!run.get(live) || run.get(source) === '' || run.get(disabled)) return false;
      run.anatomy.order.partsOf(FIELD_FAMILY, 'control').at(0).call('__focusControl');
      return true;
    }),
    { disposed: false }
  );
  def.expose.method(
    '__fieldNotify',
    def.action<[string], void>('fieldNotify', (run, why) => {
      read(run);
      if (run.get(source) === '' || run.get(disabled)) return;
      if (why === 'enter') run.set(enters, run.get(enters) + 1);
      if (why === 'blur') run.set(touched, true);
      if (!canValidate(run)) return;
      const mode = run.get(props.validationMode);
      if (why === 'blur' && mode === 'onBlur') check(run, 'blur');
      if ((why === 'input' || why === 'change' || why === 'compositionend') && mode === 'onChange')
        check(run, 'change');
    })
  );
  def.lifecycle.onMounted(
    def.action('mountField', (run) => {
      run.set(live, true);
    })
  );
  // The parts inside may be there before the Root, and have told it nothing yet.
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUnmounted(
    def.action('unmountField', (run) => {
      run.set(live, false);
      run.set(awaited, '');
    })
  );
  return {
    states: { invalid, pending, dirty, touched, filled, focused, disabled, readOnly, required },
    live,
    source,
    value,
    status,
    enters,
    validate,
    clear,
  };
}

export const asFieldRoot: AsHook<ReturnType<typeof setupFieldRoot>['states']> = defineAsHook({
  name: 'as-field-root',
  setup: (def) => setupFieldRoot(def).states,
  // A 0.3 skin draws the slot of the part itself.
  projectHandle: (captured) =>
    ({ ...captured, render: (renderer: Renderer) => renderer.slot() }) as never,
});

export default definePrototype({
  name: 'base-field-root',
  setup() {
    asFieldRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
