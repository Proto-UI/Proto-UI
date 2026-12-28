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

    const focusOwner = def.state.define<string>('__toastFocusOwner', { initialize: () => '' });
    const reportFocus = (run: ActionContext, focused: boolean) => {
      const previous = run.get(focusOwner);
      if (focused === (previous !== '')) return;
      const id = focused ? run.anatomy.order.idOfSelf(TOAST_FAMILY) : previous;
      if (id === '') return;
      run.set(focusOwner, focused ? id : '');
      const roots = run.anatomy.order.partsOf(TOAST_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).call('__setFocused', id, focused);
    };
    def.observe(
      focus.focused,
      def.action('notifyFocus', (run) => reportFocus(run, run.get(focus.focused)))
    );
    def.lifecycle.onUnmounted(def.action('clearToastFocus', (run) => reportFocus(run, false)));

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
    def.event.on('press.commit', activate);
    accessible.action('activate', activate, { event: 'press.commit' });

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
