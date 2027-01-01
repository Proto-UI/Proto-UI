import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Definition,
  type KeyFacts,
  type PlainRecord,
  type Renderer,
} from '@proto.ui/core/authoring';
import { FORM_CONTEXT, FORM_FAMILY, formAnswer } from './shared';

/** Enter without a modifier, and not held down. */
const submitsOn = (event: KeyFacts) =>
  event.key === 'Enter' &&
  !event.repeat &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.shiftKey;

/** The Root asks by a number in its Context. Every Field answers with it, and then the Root goes on. */
function setupFormRoot(def: Definition) {
  def.anatomy.claim(FORM_FAMILY, { role: 'root' });
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    ariaLabel: { type: 'string', default: '', empty: 'fallback' },
  });
  const live = def.state.define<boolean>('formLive', { initialize: () => false });
  const disabled = def.derive<boolean>('disabled', (read) => read.get(props.disabled));
  const pending = def.state.define<boolean>('pending', { initialize: () => false });
  const submitted = def.state.define<boolean>('submitted', { initialize: () => false });
  const submission = def.state.define<number>('submission', { initialize: () => 0 });
  const resets = def.state.define<number>('resets', { initialize: () => 0 });
  const validationResets = def.state.define<number>('validationResets', { initialize: () => 0 });
  const clearing = def.state.define<boolean>('clearing', { initialize: () => false });
  /** How many Fields the submission began with. */
  const expected = def.state.define<number>('expectedFields', { initialize: () => 0 });
  /** The result of a submission. Whoever hears that it is no longer pending may still stop it. */
  const outcome = def.state.define<string>('outcome', { initialize: () => '' });
  const outcomes = def.state.define<number>('outcomes', { initialize: () => 0 });
  const enterSubmits = def.state.define<boolean>('enterSubmits', { initialize: () => false });
  def.expose.state('disabled', disabled);
  def.expose.state('pending', pending);
  def.expose.state('submitted', submitted);
  const submit = def.expose.event<{ values: PlainRecord; submissionId: number }>('submit');
  const invalid = def.expose.event<{ names: readonly string[] }>('invalid');
  const reset = def.expose.event<{}>('reset');
  const accessible = asAccessible();
  accessible.role('form');
  accessible.name(props.ariaLabel);
  accessible.state('busy', pending);
  accessible.state('disabled', disabled);
  def.context.provide(FORM_CONTEXT, (read) => ({
    disabled: read.get(disabled),
    pending: read.get(pending),
    submitted: read.get(submitted),
    submission: read.get(submission),
    resets: read.get(resets),
    validationResets: read.get(validationResets),
    clearing: read.get(clearing),
  }));

  const settle = def.action('settleForm', (run) => {
    const fields = run.anatomy.order.partsOf(FORM_FAMILY, 'field');
    const active = fields.where('__formActive', true);
    run.set(enterSubmits, active.where('__formSubmits', true).length > 0);
    if (
      run.get(clearing) &&
      fields.where('__formCleared', run.get(resets)).length === fields.length
    ) {
      run.set(clearing, false);
      run.emit(reset, {});
    }
    if (!run.get(pending)) return;
    if (fields.length !== run.get(expected)) {
      run.set(pending, false);
      return;
    }
    const valid = active.where('__formAnswer', formAnswer(run.get(submission), 'valid')).length;
    const refused = active.where('__formAnswer', formAnswer(run.get(submission), 'invalid')).length;
    if (valid + refused !== active.length) return;
    run.set(pending, false);
    run.set(outcome, refused > 0 ? 'invalid' : 'submit');
    run.set(outcomes, run.get(outcomes) + 1);
  });
  def.observe(
    outcomes,
    def.action('tellOutcome', (run) => {
      const result = run.get(outcome);
      if (result === '' || run.get(pending)) return;
      run.set(outcome, '');
      const active = run.anatomy.order.partsOf(FORM_FAMILY, 'field').where('__formActive', true);
      if (result === 'invalid') {
        const refused = active.where('__formAnswer', formAnswer(run.get(submission), 'invalid'));
        run.emit(invalid, { names: refused.values('__formName') });
        if (refused.length > 0) refused.at(0).call('focusControl');
        return;
      }
      // Whoever heard the last word may have changed a Field since.
      const good = active.where('__formAnswer', formAnswer(run.get(submission), 'valid'));
      if (good.length !== active.length) return;
      run.set(submitted, true);
      run.emit(submit, {
        values: active.where('__formListed', true).record('__formName', '__formValue'),
        submissionId: run.get(submission),
      });
    })
  );
  def.anatomy.subscribeParts(FORM_FAMILY, 'field', settle);
  // A Form without a Field has nobody to wait for.
  def.observe([submission, resets], settle);

  const begin = (run: ActionContext) => {
    run.set(submitted, false);
    run.set(pending, true);
    run.set(outcome, '');
    run.set(submission, run.get(submission) + 1);
    run.set(expected, run.anatomy.order.partsOf(FORM_FAMILY, 'field').length);
  };
  const withdraw = (run: ActionContext) => {
    run.set(pending, false);
    run.set(outcome, '');
  };
  const stop = def.action('stopSubmit', withdraw);
  def.expose.method(
    'requestSubmit',
    def.action<[], boolean>('requestSubmit', (run) => {
      if (!run.get(live) || run.get(disabled)) return false;
      begin(run);
      return true;
    }),
    { disposed: false }
  );
  def.expose.method('cancelSubmit', stop);
  def.expose.action('__fieldChanged', settle);
  def.expose.action('__fieldMoved', stop);
  def.expose.method(
    'getValues',
    def.action<[], PlainRecord>('getValues', (run) =>
      run.anatomy.order
        .partsOf(FORM_FAMILY, 'field')
        .where('__formActive', true)
        .where('__formListed', true)
        .record('__formName', '__formValue')
    )
  );
  def.expose.method(
    'resetValidation',
    def.action('resetFormValidation', (run) => {
      withdraw(run);
      run.set(submitted, false);
      run.set(validationResets, run.get(validationResets) + 1);
    })
  );
  def.expose.method(
    'requestReset',
    def.action<[], boolean>('requestReset', (run) => {
      if (!run.get(live)) return false;
      withdraw(run);
      run.set(submitted, false);
      run.set(clearing, true);
      run.set(resets, run.get(resets) + 1);
      return (
        run.anatomy.order.partsOf(FORM_FAMILY, 'field').where('__formControlled', false).length ===
        0
      );
    }),
    { disposed: false }
  );
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('submitOnEnter', (run, event) => {
      if (run.get(live) && run.get(enterSubmits) && submitsOn(event)) begin(run);
    }),
    {
      // A disabled Form disables its Fields, so none of them lets Enter submit.
      preventDefault: (read, event) => read.get(enterSubmits) && submitsOn(event),
    }
  );
  def.observe(
    disabled,
    def.action('disableForm', (run) => {
      if (run.get(disabled)) withdraw(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('mountForm', (run) => {
      run.set(live, true);
    })
  );
  def.lifecycle.onMounted(settle);
  def.lifecycle.onUnmounted(
    def.action('unmountForm', (run) => {
      run.set(live, false);
      withdraw(run);
      run.set(clearing, false);
    })
  );
  return { disabled, pending, submitted };
}

export const asFormRoot: AsHook<ReturnType<typeof setupFormRoot>> = defineAsHook({
  name: 'as-form-root',
  setup: setupFormRoot,
  // A 0.3 skin draws the slot of the part itself.
  projectHandle: (captured) =>
    ({ ...captured, render: (renderer: Renderer) => renderer.slot() }) as never,
});

export default definePrototype({
  name: 'base-form-root',
  setup() {
    asFormRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
