import {
  defineAsHook,
  definePrototype,
  text,
  type ActionContext,
  type AsHook,
  type Definition,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupFieldPolicy } from '../field/control-setup';
import { INPUT_OTP_FAMILY } from './authoring';
import {
  INPUT_OTP_AUTHORING_CONTEXT,
  type InputOtpContextData,
  type InputOtpSelectionDirection,
} from './authoring-context';

const DIGITS = '0123456789';
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The root owns the code. The editor only proposes one, and the slots only draw it. */
function setupInputOtpRoot(def: Definition) {
  def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'root' });
  const props = def.props.define({
    value: { type: 'string', optional: true },
    defaultValue: { type: 'string', default: '', empty: 'fallback' },
    length: {
      type: 'number',
      default: 6,
      empty: 'fallback',
      constraints: { integer: true, min: 1, max: 32 },
    },
    pattern: {
      type: 'enum',
      options: ['numeric', 'alphanumeric'],
      default: 'numeric',
      empty: 'fallback',
    },
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    readOnly: { type: 'boolean', default: false, empty: 'fallback' },
    name: { type: 'string', default: '', empty: 'fallback' },
    ariaLabel: { type: 'string', default: 'One-time code', empty: 'fallback' },
  });
  const policy = setupFieldPolicy(def, {
    disabled: props.disabled,
    readOnly: props.readOnly,
    required: def.derive<boolean>('otpRequired', () => false),
  });
  const value = def.state.define<string>('value', { initialize: () => '' });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const readOnly = def.state.define<boolean>('readOnly', { initialize: () => false });
  const focused = def.state.define<boolean>('focused', { initialize: () => false });
  const complete = def.derive<boolean>(
    'complete',
    (read) => text.utf16Length(read.get(value)) === read.get(props.length)
  );
  /** False after the view has gone. A root that has no view yet already takes a code. */
  const live = def.state.define<boolean>('otpLive', { initialize: () => true });
  const initialValue = def.state.define<string>('initialValue', { initialize: () => '' });
  const resets = def.state.define<number>('resets', { initialize: () => 0 });
  /** A complete code that the owner has not accepted yet, and the last one that was announced. */
  const awaited = def.state.define<string>('awaitedCode', { initialize: () => '' });
  const announced = def.state.define<string>('announcedCode', { initialize: () => '' });
  const hasSelection = def.state.define<boolean>('hasSelection', { initialize: () => false });
  const selectionStart = def.state.define<number>('selectionStart', { initialize: () => 0 });
  const selectionEnd = def.state.define<number>('selectionEnd', { initialize: () => 0 });
  const selectionDirection = def.state.define<InputOtpSelectionDirection>('selectionDirection', {
    initialize: () => 'none',
  });
  def.expose.state('value', value);
  def.expose.state('complete', complete);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focused);
  const valueChange = def.expose.event<{ value: string }>('valueChange');
  const completed = def.expose.event<{ value: string }>('completed');
  def.context.provide(
    INPUT_OTP_AUTHORING_CONTEXT,
    (read): InputOtpContextData => ({
      value: read.get(value),
      initialValue: read.get(initialValue),
      resets: read.get(resets),
      length: read.get(props.length),
      disabled: read.get(disabled),
      readOnly: read.get(readOnly),
      controlDisabled: read.get(props.disabled),
      controlReadOnly: read.get(props.readOnly),
      complete: read.get(complete),
      pattern: read.get(props.pattern),
      name: read.get(props.name),
      label: read.get(props.ariaLabel),
      focused: read.get(focused),
      hasSelection: read.get(hasSelection),
      selectionStart: read.get(selectionStart),
      selectionEnd: read.get(selectionEnd),
      selectionDirection: read.get(selectionDirection),
    })
  );

  const normalize = (run: ActionContext, code: string) =>
    text.sliceUtf16(
      text.keep(code, run.get(props.pattern) === 'numeric' ? DIGITS : DIGITS + LETTERS),
      0,
      run.get(props.length)
    );
  const isFull = (run: ActionContext, code: string) =>
    text.utf16Length(code) === run.get(props.length);
  const forgetSelection = (run: ActionContext) => {
    run.set(hasSelection, false);
    run.set(selectionStart, 0);
    run.set(selectionEnd, 0);
    run.set(selectionDirection, 'none');
  };
  const canTake = (run: ActionContext, next: string) =>
    run.get(live) && !run.get(disabled) && !run.get(readOnly) && next !== run.get(value);
  const propose = (run: ActionContext, next: string) => {
    const full = isFull(run, next);
    if (run.get(props.value).kind === 'present') {
      run.set(awaited, full ? next : '');
      run.emit(valueChange, { value: next });
      return;
    }
    run.set(awaited, '');
    run.set(value, next);
    run.emit(valueChange, { value: next });
    if (full && run.get(announced) !== next) run.emit(completed, { value: next });
    run.set(announced, full ? next : '');
  };
  const follow = def.action('followOwner', (run) => {
    const owner = run.get(props.value);
    const before = run.get(value);
    const next = normalize(run, owner.kind === 'present' ? owner.value : before);
    run.set(value, next);
    if (!isFull(run, next)) run.set(announced, '');
    const expected = run.get(awaited);
    if (expected === '') return;
    if (owner.kind !== 'present' || (next !== expected && next !== before)) {
      run.set(awaited, '');
      return;
    }
    if (next !== expected) return;
    run.set(awaited, '');
    if (run.get(announced) === next) return;
    run.set(announced, next);
    run.emit(completed, { value: next });
  });
  const syncPolicy = def.action('syncOtpPolicy', (run) => {
    run.set(disabled, run.get(policy.disabled));
    run.set(readOnly, run.get(policy.readOnly));
  });

  def.expose.action(
    'requestValue',
    def.action<[string], boolean>('requestValue', (run, code) => {
      const next = normalize(run, code);
      if (!canTake(run, next)) return false;
      propose(run, next);
      return true;
    })
  );
  def.expose.action(
    'clear',
    def.action<[], boolean>('clear', (run) => {
      if (!canTake(run, '')) return false;
      propose(run, '');
      return true;
    })
  );
  def.expose.action(
    'focusInput',
    def.action<[], boolean>('focusInput', (run) => {
      if (!run.get(live) || run.get(disabled)) return false;
      const editors = run.anatomy.order.partsOf(INPUT_OTP_FAMILY, 'input');
      if (editors.length !== 1) return false;
      editors.at(0).focusSelf();
      return true;
    })
  );
  def.expose.action(
    'resetValue',
    def.action<[], boolean>('resetValue', (run) => {
      if (!run.get(live)) return false;
      const controlled = run.get(props.value).kind === 'present';
      const next = normalize(run, run.get(initialValue));
      forgetSelection(run);
      run.set(awaited, '');
      run.set(resets, run.get(resets) + 1);
      if (!controlled) {
        run.set(value, next);
        run.set(announced, isFull(run, next) ? run.get(announced) : '');
      } else run.emit(valueChange, { value: next });
      return true;
    })
  );
  def.expose.action(
    '__focus',
    def.action<[boolean], void>('otpFocus', (run, next) => {
      run.set(focused, next);
    })
  );
  def.expose.action(
    '__selection',
    def.action<[boolean, number, number, string, string], void>(
      'otpSelection',
      (run, known, start, end, direction, editorValue) => {
        // A selection of a text that is not the code yet says nothing about the slots.
        if (!known || editorValue !== run.get(value)) {
          forgetSelection(run);
          return;
        }
        run.set(hasSelection, true);
        run.set(selectionStart, start);
        run.set(selectionEnd, end);
        run.set(
          selectionDirection,
          direction === 'forward' ? 'forward' : direction === 'backward' ? 'backward' : 'none'
        );
      }
    )
  );

  def.observe([props.value, props.length, props.pattern], follow);
  def.observe([policy.disabled, policy.readOnly], syncPolicy);
  def.anatomy.subscribeParts(
    INPUT_OTP_FAMILY,
    'input',
    def.action('editorLeft', (run) => {
      if (run.anatomy.order.partsOf(INPUT_OTP_FAMILY, 'input').length === 1) return;
      forgetSelection(run);
      run.set(focused, false);
    })
  );
  def.lifecycle.onCreated(
    def.action('initOtp', (run) => {
      const owner = run.get(props.value);
      const first = normalize(
        run,
        owner.kind === 'present' ? owner.value : run.get(props.defaultValue)
      );
      run.set(value, first);
      run.set(initialValue, first);
      run.set(disabled, run.get(policy.disabled));
      run.set(readOnly, run.get(policy.readOnly));
    })
  );
  def.lifecycle.onMounted(
    def.action('mountOtp', (run) => {
      run.set(live, true);
      run.set(awaited, '');
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountOtp', (run) => {
      run.set(live, false);
      forgetSelection(run);
      run.set(focused, false);
    })
  );
  return { value, complete, disabled, readOnly, focused, invalid: policy.invalid };
}

export const asInputOtpRoot: AsHook<ReturnType<typeof setupInputOtpRoot>> = defineAsHook({
  name: 'as-input-otp-root',
  setup: setupInputOtpRoot,
  projectHandle: (captured) =>
    ({ ...captured, render: (renderer: Renderer) => renderer.slot() }) as never,
});

export default definePrototype({
  name: 'base-input-otp-root',
  setup() {
    asInputOtpRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
