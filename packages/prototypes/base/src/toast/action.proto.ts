import {
  asAccessible,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { TOAST_FAMILY } from './authoring';

export type ToastActionHookResult = {
  disabled: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

export const asToastAction: AsHook<ToastActionHookResult> = defineAsHook<ToastActionHookResult>({
  name: 'as-toast-action',
  setup(def) {
    def.anatomy.claim(TOAST_FAMILY, { role: 'action' });
    asTrigger();
    const props = def.props.define({
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      a11yLabel: { type: 'string', default: '', empty: 'fallback' },
      keepOpen: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const focus = asFocusable();
    focus.configure({ disabled });

    const accessible = asAccessible();
    accessible.role('button');
    accessible.nameFromContent();
    accessible.name(props.a11yLabel);
    accessible.state('disabled', disabled);

    const actionEvent = def.expose.event<void>('action');
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);

    const reportedFocus = def.state.define<boolean>('__reportedToastFocus', {
      initialize: () => false,
    });
    const callRootFocus = (run: ActionContext, focused: boolean) => {
      const roots = run.anatomy.order.partsOf(TOAST_FAMILY, 'root');
      if (roots.length === 0) return;
      roots.at(0).call('__setFocused', run.anatomy.order.idOfSelf(TOAST_FAMILY), focused);
    };
    const notifyFocus = def.action('notifyFocus', (run) => {
      const next = run.get(focus.focused);
      if (next === run.get(reportedFocus)) return;
      run.set(reportedFocus, next);
      callRootFocus(run, next);
    });
    def.observe(focus.focused, notifyFocus);
    const clearFocus = def.action('clearToastFocus', (run) => {
      run.set(reportedFocus, false);
    });
    def.lifecycle.onUnmounted(clearFocus);

    const syncProps = def.action('syncProps', (run) => {
      run.set(disabled, run.get(props.disabled));
    });
    def.observe(props.disabled, syncProps);
    def.lifecycle.onCreated(syncProps);

    def.event.onGlobal(
      'key.down',
      def.action('preventSpaceDefault', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      }
    );

    const activate = def.action('activate', (run) => {
      if (run.get(disabled)) return;
      const keepOpen = run.get(props.keepOpen);
      run.emit(actionEvent, undefined);
      if (keepOpen) return;
      const roots = run.anatomy.order.partsOf(TOAST_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('close', 'action');
    });
    accessible.action('activate', activate);
    def.event.on('press.commit', activate);

    return {
      disabled,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
    };
  },
});

const toastAction = definePrototype({
  name: 'base-toast-action',
  setup() {
    asToastAction();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastAction;
