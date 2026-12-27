import { defineAsHook, definePrototype, type DefHandle } from '@proto.ui/core';
import { asAccessible, asFocusable, asTrigger } from '@proto.ui/hooks';
import { TOAST_FAMILY, dismissToast, createToastId } from './shared';
import type { ToastActionProps, ToastActionExposes, ToastActionAsHookContract } from './types';

function setup(def: DefHandle<ToastActionProps, ToastActionExposes>) {
  const focusId = createToastId();
  let mounted = false,
    viewEpoch = 0;
  def.lifecycle.onMounted(() => {
    mounted = true;
    viewEpoch++;
  });
  def.anatomy.claim(TOAST_FAMILY, { role: 'action' });
  asTrigger();
  def.props.define({
    disabled: { type: 'boolean', empty: 'fallback' },
    a11yLabel: { type: 'string', empty: 'fallback' },
    keepOpen: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ disabled: false, keepOpen: false });
  const disabled = def.state.bool('disabled', false);
  const focus = asFocusable();
  focus.configure({ disabled: false });
  const a11y = asAccessible();
  a11y.role('button');
  a11y.action('activate', { event: 'press.commit' });
  a11y.nameFromContent();
  a11y.state('disabled', disabled);
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.event('action', { payload: 'void' });
  const label = def.state.string('label', '');
  a11y.name(label);
  const sync = (run: any) => {
    disabled.set(!!run.props.get().disabled, 'reason: toast command disabled');
    focus.setDisabled(disabled.get());
    label.set(run.props.get().a11yLabel ?? '', 'reason: toast action name');
  };
  def.lifecycle.onCreated(sync);
  def.props.watchAll(sync);
  const notifyFocus = (run: any, focused: boolean) => {
    try {
      const fn = run.anatomy.partsOf(TOAST_FAMILY, 'root')[0]?.getExpose('__setFocused');
      if (typeof fn === 'function') fn(focusId, focused);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'ANATOMY_CLAIM_INVALID' || code === 'CONTEXT_DISCONNECTED') return;
      throw error;
    }
  };
  focus.focused.watch((run, event) => {
    if (event.type === 'next') notifyFocus(run, event.next);
  });
  def.lifecycle.onUnmounted((run) => {
    mounted = false;
    viewEpoch++;
    notifyFocus(run, false);
  });
  def.event.onGlobal('key.down', (_run, event) => {
    if (focus.focused.get() && !disabled.get() && event.key === ' ')
      event.control.requestDefaultActionPrevention({
        reason: 'toast.command-space',
        source: 'base-toast-action',
      });
  });
  def.event.on('press.commit', (run) => {
    if (!mounted || disabled.get()) return;
    const epoch = viewEpoch;
    const keepOpen = !!run.props.get().keepOpen;
    run.expose.emit('action');
    if (!mounted || epoch !== viewEpoch || keepOpen) return;
    dismissToast(run, 'action');
  });
}

export const asToastAction = defineAsHook<
  ToastActionProps,
  ToastActionExposes,
  ToastActionAsHookContract
>({ name: 'as-toast-action', setup });
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-toast-action',
  setup,
});
