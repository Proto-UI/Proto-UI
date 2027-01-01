import {
  data,
  defineAsHook,
  definePrototype,
  equals,
  type ActionContext,
  type AsHook,
  type Definition,
  type PlainValue,
  type Renderer,
} from '@proto.ui/core/authoring';
import { FIELD_FAMILY } from '../field/authoring';
import { setupFieldRoot } from '../field/root.proto';
import { FORM_CONTEXT, FORM_FAMILY, formAnswer } from './shared';

/** A Field that also answers the Form around it. */
function setupFormField(def: Definition) {
  const field = setupFieldRoot(def, true);
  def.anatomy.claim(FORM_FAMILY, { role: 'field' });
  const props = def.props.define({ name: { type: 'string', default: '', empty: 'fallback' } });
  const form = def.context.consumeOptional(FORM_CONTEXT);
  const answered = def.state.define<number>('formAnswered', { initialize: () => 0 });
  const cleared = def.state.define<number>('formCleared', { initialize: () => 0 });
  /** What the answer was about. Another value, name or policy takes it back. */
  const givenValue = def.state.define<PlainValue>('givenValue', {
    initialize: () => data.of(null),
  });
  const givenName = def.state.define<string>('givenName', { initialize: () => '' });
  const givenDisabled = def.state.define<boolean>('givenDisabled', { initialize: () => false });
  /** Another Field of the Form has its name. Neither value can go under it. */
  const clashes = def.state.define<boolean>('nameClashes', { initialize: () => false });

  const { disabled, invalid, pending } = field.states;
  const controlled = def.derive<boolean>('controlled', (read) => read.get(field.source) !== '');
  const name = def.derive<string>('formName', (read) => read.get(props.name));
  const active = def.derive<boolean>('formActive', (read) => !read.get(disabled));
  const listed = def.derive<boolean>(
    'formListed',
    (read) => read.get(controlled) && read.get(props.name) !== ''
  );
  const answer = def.derive<string>('formAnswer', (read) =>
    formAnswer(
      read.get(answered),
      read.get(pending)
        ? ''
        : read.get(field.status) === 'valid' && !read.get(invalid) && !read.get(clashes)
          ? 'valid'
          : 'invalid'
    )
  );
  def.expose.state('__formName', name);
  def.expose.state('__formValue', field.value);
  def.expose.state('__formActive', active);
  def.expose.state('__formControlled', controlled);
  def.expose.state('__formListed', listed);
  def.expose.state('__formAnswer', answer);
  def.expose.state('__formCleared', cleared);

  def.observe(
    [active, answer, cleared],
    def.action('tellForm', (run) => {
      if (run.anatomy.order.indexOfSelf(FORM_FAMILY) < 0) return;
      run.anatomy.order.partsOf(FORM_FAMILY, 'root').at(0).call('__fieldChanged');
    })
  );
  def.observe(
    field.enters,
    def.action('enterForm', (run) => {
      if (run.get(field.enters) === 0 || run.anatomy.order.indexOfSelf(FORM_FAMILY) < 0) return;
      run.anatomy.order.partsOf(FORM_FAMILY, 'root').at(0).call('requestSubmit');
    })
  );
  const interrupt = (run: ActionContext) => {
    if (run.anatomy.order.indexOfSelf(FORM_FAMILY) < 0) return;
    run.anatomy.order.partsOf(FORM_FAMILY, 'root').at(0).call('__fieldMoved');
  };
  def.observe(
    def.derive<number>('formSubmission', (read) => {
      const around = read.get(form);
      return around.kind === 'some' && around.value.pending ? around.value.submission : 0;
    }),
    def.action('answerSubmission', (run) => {
      const around = run.get(form);
      if (around.kind === 'none' || !around.value.pending || !run.get(field.live)) return;
      if (run.anatomy.order.indexOfSelf(FORM_FAMILY) < 0) return;
      field.validate(run, 'manual');
      const name = run.get(props.name);
      run.set(
        clashes,
        name !== '' &&
          run.anatomy.order
            .partsOf(FORM_FAMILY, 'field')
            .where('__formActive', true)
            .where('__formListed', true)
            .where('__formName', name).length > 1
      );
      run.set(givenValue, run.get(field.value));
      run.set(givenName, name);
      run.set(givenDisabled, run.get(disabled));
      run.set(answered, around.value.submission);
    })
  );
  def.observe(
    [field.value, props.name, disabled],
    def.action('withdrawAnswer', (run) => {
      const around = run.get(form);
      if (around.kind === 'none' || !around.value.pending) return;
      if (run.get(answered) !== around.value.submission) return;
      if (
        !equals(run.get(field.value), run.get(givenValue)) ||
        run.get(props.name) !== run.get(givenName) ||
        run.get(disabled) !== run.get(givenDisabled)
      )
        interrupt(run);
    })
  );
  def.observe(
    def.derive<number>('formResets', (read) => {
      const around = read.get(form);
      return around.kind === 'some' ? around.value.resets : 0;
    }),
    def.action('resetField', (run) => {
      const around = run.get(form);
      if (around.kind === 'none') return;
      if (around.value.clearing && run.get(field.live) && run.get(field.source) !== '') {
        run.anatomy.order.partsOf(FIELD_FAMILY, 'control').at(0).call('__resetControl');
        field.clear(run);
      }
      run.set(cleared, around.value.resets);
    })
  );
  def.observe(
    def.derive<number>('formValidationResets', (read) => {
      const around = read.get(form);
      return around.kind === 'some' ? around.value.validationResets : 0;
    }),
    def.action('forgetValidity', (run) => {
      if (run.get(field.live)) field.clear(run);
    })
  );
  def.lifecycle.onMounted(
    def.action('joinForm', (run) => {
      const around = run.get(form);
      if (around.kind === 'none') return;
      run.set(cleared, around.value.resets);
      // A submission goes on only with the Fields that it began with.
      if (around.value.pending) interrupt(run);
    })
  );
  return field.states;
}

export const asFormField: AsHook<ReturnType<typeof setupFormField>> = defineAsHook({
  name: 'as-form-field',
  setup: setupFormField,
  // A 0.3 skin draws the slot of the part itself.
  projectHandle: (captured) =>
    ({ ...captured, render: (renderer: Renderer) => renderer.slot() }) as never,
});

export default definePrototype({
  name: 'base-form-field',
  setup() {
    asFormField();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
