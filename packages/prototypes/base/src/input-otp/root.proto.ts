import { FIELD_CONTEXT } from '../field/shared';
import {
  defineAsHook,
  definePrototype,
  type DefHandle,
  type RunHandle,
  type RendererHandle,
  type TextControlSelection,
  canonicalizeTextControlSelection,
} from '@proto.ui/core';
import { INPUT_OTP_CONTEXT, INPUT_OTP_FAMILY, normalizeOtp } from './shared';
import type { InputOtpRootProps, InputOtpRootExposes, InputOtpRootAsHookContract } from './types';
function setup(def: DefHandle<InputOtpRootProps, InputOtpRootExposes>) {
  def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'root' });
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    defaultValue: { type: 'string', empty: 'fallback' },
    length: {
      type: 'number',
      empty: 'fallback',
      validator: (v) => Number.isInteger(v) && v >= 1 && v <= 32,
    },
    pattern: { type: 'enum', empty: 'fallback', options: ['numeric', 'alphanumeric'] },
    disabled: { type: 'boolean', empty: 'fallback' },
    readOnly: { type: 'boolean', empty: 'fallback' },
    name: { type: 'string', empty: 'fallback' },
    ariaLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultValue: '',
    length: 6,
    pattern: 'numeric',
    disabled: false,
    readOnly: false,
    name: '',
    ariaLabel: 'One-time code',
  });
  const value = def.state.string('value', ''),
    complete = def.state.bool('complete', false),
    disabled = def.state.bool('disabled', false),
    readOnly = def.state.bool('readOnly', false),
    focused = def.state.bool('focused', false);
  def.expose.state('value', value);
  def.expose.state('complete', complete);
  def.expose.state('disabled', disabled);
  def.expose.state('readOnly', readOnly);
  def.expose.state('focused', focused);
  def.expose.event('valueChange', { payload: 'json' });
  def.expose.event('completed', { payload: 'json' });
  def.context.provide(INPUT_OTP_CONTEXT, {
    value: '',
    length: 6,
    disabled: false,
    readOnly: false,
    controlDisabled: false,
    controlReadOnly: false,
    complete: false,
    pattern: 'numeric',
    name: '',
    label: 'One-time code',
    focused: false,
    selection: null,
    hasSelection: false,
    selectionStart: 0,
    selectionEnd: 0,
    selectionDirection: 'none' as const,
  });
  let run: RunHandle<InputOtpRootProps> | null = null,
    lastComplete = '';
  let pendingCompleteValue: string | null = null;
  let viewEpoch = 0;
  let selection: TextControlSelection | null = null;
  const normalize = (text: string) =>
    normalizeOtp(text, run?.props.get().length ?? 6, run?.props.get().pattern ?? 'numeric');
  const publish = () => {
    if (!run) return;
    const current = run,
      epoch = viewEpoch;
    const p = run.props.get();
    disabled.set(
      !!p.disabled || !!run.context.tryRead(FIELD_CONTEXT)?.disabled,
      'reason: OTP policy'
    );
    if (run !== current || viewEpoch !== epoch) return;
    readOnly.set(
      !!p.readOnly || !!run.context.tryRead(FIELD_CONTEXT)?.readOnly,
      'reason: OTP policy'
    );
    if (run !== current || viewEpoch !== epoch) return;
    complete.set(value.get().length === (p.length ?? 6), 'reason: OTP completion');
    if (run !== current || viewEpoch !== epoch) return;
    if (!complete.get()) lastComplete = '';
    run.context.update(INPUT_OTP_CONTEXT, {
      value: value.get(),
      length: p.length ?? 6,
      disabled: disabled.get(),
      readOnly: readOnly.get(),
      controlDisabled: !!p.disabled,
      controlReadOnly: !!p.readOnly,
      complete: complete.get(),
      pattern: p.pattern ?? 'numeric',
      name: p.name ?? '',
      label: p.ariaLabel ?? 'One-time code',
      focused: focused.get(),
      selection,
      hasSelection: selection !== null,
      selectionStart: selection?.start ?? 0,
      selectionEnd: selection?.end ?? 0,
      selectionDirection: selection?.direction ?? 'none',
    });
  };
  const request = (next: string) => {
    if (!run || disabled.get() || readOnly.get() || typeof next !== 'string') return false;
    next = normalize(next);
    if (next === value.get()) {
      publish();
      return false;
    }
    const current = run,
      epoch = viewEpoch;
    const controlled = run.props.isProvided('value');
    const maxLength = run.props.get().length ?? 6;
    if (controlled) {
      pendingCompleteValue = next.length === maxLength ? next : null;
    } else {
      pendingCompleteValue = null;
      value.set(next, 'reason: OTP accepted input');
    }
    if (run !== current || viewEpoch !== epoch) return true;
    publish();
    if (run !== current || viewEpoch !== epoch) return true;
    run.expose.emit('valueChange', { value: next });
    if (run !== current || viewEpoch !== epoch) return true;
    if (complete.get() && value.get() === next && lastComplete !== next) {
      lastComplete = next;
      pendingCompleteValue = null;
      run.expose.emit('completed', { value: next });
    }
    return true;
  };
  def.expose.method('requestValue', request);
  def.expose.method('clear', () => request(''));
  def.expose.method('__focus', (next) => {
    if (!run) return;
    if (!next) selection = null;
    focused.set(!!next, 'reason: OTP editor focus');
    publish();
  });
  def.expose.method('__selection', (next, editorValue) => {
    if (!run) return;
    const observed =
      editorValue === value.get()
        ? canonicalizeTextControlSelection(next, value.get(), 'single')
        : null;
    if (
      selection?.start === observed?.start &&
      selection?.end === observed?.end &&
      selection?.direction === observed?.direction
    )
      return;
    selection = observed;
    publish();
  });
  def.expose.method('focusInput', () => {
    if (!run || disabled.get()) return false;
    const fn = run.anatomy.partsOf(INPUT_OTP_FAMILY, 'input')[0]?.getExpose('focusSelf');
    if (typeof fn !== 'function') return false;
    fn();
    return true;
  });
  def.context.trySubscribe(FIELD_CONTEXT, () => publish());
  def.anatomy.subscribeParts(INPUT_OTP_FAMILY, 'input', (_current, parts) => {
    if (!run || parts.length === 1) return;
    selection = null;
    focused.set(false, 'reason: OTP editor lease retired');
    publish();
  });
  let initialValue: string = '';
  def.expose.method('resetValue', () => {
    if (!run) return false;
    const current = run,
      epoch = viewEpoch;
    const reset = run.anatomy.partsOf(INPUT_OTP_FAMILY, 'input')[0]?.getExpose('__resetEditor');
    if (typeof reset === 'function') reset();
    if (run !== current || viewEpoch !== epoch) return false;
    selection = null;
    pendingCompleteValue = null;
    const next = normalize(initialValue);
    if (!run.props.isProvided('value')) value.set(next, 'reason: input-otp value reset');
    if (run !== current || viewEpoch !== epoch) return true;
    publish();
    if (run !== current || viewEpoch !== epoch) return true;
    if (run.props.isProvided('value')) run.expose.emit('valueChange', { value: next });
    return true;
  });
  def.lifecycle.onCreated((current) => {
    run = current;
    value.set(
      normalize(
        (current.props.isProvided('value')
          ? current.props.get().value
          : current.props.get().defaultValue) ?? ''
      ),
      'reason: OTP initialize'
    );
    initialValue = value.get();
    publish();
  });
  def.lifecycle.onMounted((current) => {
    run = current;
    publish();
  });
  def.props.watchAll((current) => {
    run = current;
    const epoch = viewEpoch;
    const prevValue = value.get();
    const controlled = current.props.isProvided('value');
    const nextValue = normalize(controlled ? (current.props.get().value ?? '') : prevValue);
    if (
      !controlled ||
      (pendingCompleteValue !== null &&
        nextValue !== pendingCompleteValue &&
        nextValue !== prevValue)
    ) {
      pendingCompleteValue = null;
    }
    value.set(nextValue, 'reason: OTP owner value');
    if (run !== current || viewEpoch !== epoch) return;
    publish();
    if (run !== current || viewEpoch !== epoch) return;
    if (
      pendingCompleteValue !== null &&
      complete.get() &&
      value.get() === pendingCompleteValue &&
      lastComplete !== value.get()
    ) {
      const completedValue = value.get();
      lastComplete = completedValue;
      pendingCompleteValue = null;
      current.expose.emit('completed', { value: completedValue });
    }
  });
  def.lifecycle.onUnmounted(() => {
    viewEpoch++;
    selection = null;
    pendingCompleteValue = null;
    focused.set(false, 'reason: OTP detach');
    run = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    pendingCompleteValue = null;
    run = null;
  });
  return (r: RendererHandle<any>) => r.slot();
}
export const asInputOtpRoot = defineAsHook<
  InputOtpRootProps,
  InputOtpRootExposes,
  InputOtpRootAsHookContract
>({ name: 'as-input-otp-root', setup });
export default definePrototype({ name: 'base-input-otp-root', setup });
