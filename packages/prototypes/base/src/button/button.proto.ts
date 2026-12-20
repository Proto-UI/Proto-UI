import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type EventHandle,
  type Focusable,
  type KeyFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';

export interface ButtonHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly focusSelf: Focusable['focusSelf'];
  readonly click: EventHandle<void>;
}

// P-BASE-BUTTON-AUTHORING-ENTRIES
export const asButton: AsHook<ButtonHookResult> = defineAsHook<ButtonHookResult>({
  name: 'as-button',
  setup(def) {
    // P-BASE-BUTTON-CONTENT-SELECTION: action-subject affordance, not visual paint.
    // C-CONTENT-SELECTION-AFFORDANCE-0001 preserves explicit select-text restoration,
    // host range/copy behavior and useful neighboring content. No event cancellation.
    def.rule({ when: () => true, style: tw('select-none') });

    // P-BASE-BUTTON-TRIGGER-SEMANTICS, P-BASE-BUTTON-NESTED-TRIGGER-ROUTE
    asTrigger();

    // P-BASE-BUTTON-PROP-DISABLED
    const props = def.props.define({
      disabled: { type: 'boolean', default: false },
    });

    // P-BASE-BUTTON-DISABLED-EXPOSE, P-BASE-BUTTON-POINTER-HOVER, P-BASE-BUTTON-PRESS-LIFECYCLE
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });

    // P-BASE-BUTTON-FOCUSABLE, P-BASE-BUTTON-DISABLED-REJECT-FOCUS
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });

    // P-BASE-BUTTON-CLICK-SIGNAL, P-BASE-BUTTON-CLICK-PROTOCOL-NAME
    const click = def.expose.event<void>('click');

    const clearTransient = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });

    // P-BASE-BUTTON-PROP-DISABLED-CONTROLLED, P-BASE-BUTTON-DISABLED-CLEAR-TRANSIENT
    const syncDisabled = def.action('syncDisabled', (run) => {
      const next = run.get(props.disabled);
      run.set(disabled, next);
      if (next) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    });

    // P-BASE-BUTTON-ROLE-COMMAND, P-BASE-BUTTON-DISABLED-SUPPRESS-ACTIVATION
    const activate = def.action('activate', (run) => {
      if (run.get(disabled)) return;
      run.set(pressed, false);
      run.emit(click, undefined);
    });

    def.observe(props.disabled, syncDisabled);
    def.lifecycle.onUnmounted(clearTransient);

    // P-BASE-BUTTON-ACCESSIBLE-ROLE, P-BASE-BUTTON-ACCESSIBLE-NAME, P-BASE-BUTTON-ROLE-COMMAND
    const accessible = asAccessible();
    accessible.role('button');
    accessible.nameFromContent();
    accessible.state('disabled', disabled);
    accessible.action('activate', activate);

    asControlLabel().target(activate);

    // P-BASE-BUTTON-KEYBOARD-ACTIVATION, P-BASE-BUTTON-KEYBOARD-SPACE-PREVENT-DEFAULT,
    // HC-DEFAULT-ACTION-0001
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('onKeyDown', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      }
    );

    // P-BASE-BUTTON-POINTER-HOVER, P-BASE-BUTTON-PRESS-LIFECYCLE
    def.event.on(
      'pointer.enter',
      def.action('onPointerEnter', (run) => {
        if (run.get(disabled)) return;
        run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearTransient);
    def.event.on('pointer.cancel', clearTransient);
    def.event.on('press.cancel', clearTransient);
    def.event.on(
      'pointer.down',
      def.action('onPointerDown', (run) => {
        if (run.get(disabled)) return;
        run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('onPointerUp', (run) => {
        run.set(pressed, false);
      })
    );
    def.event.on('press.commit', activate);

    // P-BASE-BUTTON-DISABLED-EXPOSE, P-BASE-BUTTON-FOCUSABLE, P-BASE-BUTTON-REQUEST-FOCUS
    def.expose.state('disabled', disabled);
    def.expose.state('hovered', hovered);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.state('pressed', pressed);
    def.expose.method('focusSelf', focus.focusSelf);

    return {
      disabled,
      hovered,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
      pressed,
      focusSelf: focus.focusSelf,
      click,
    };
  },
});

const button = definePrototype({
  name: 'base-button',
  setup() {
    asButton();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default button;
