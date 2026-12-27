import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  type AsHook,
  type EventHandle,
  type Focusable,
  type KeyFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';

export interface ToggleHookResult {
  readonly active: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly focusSelf: Focusable['focusSelf'];
  readonly activeChange: EventHandle<{ active: boolean }>;
}

// P-BASE-TOGGLE-AUTHORING-ENTRIES
export const asToggle: AsHook<ToggleHookResult> = defineAsHook<ToggleHookResult>({
  name: 'as-toggle',
  setup(def) {
    // P-BASE-TOGGLE-ROLE-ACTIVE-CONTROL, P-BASE-TOGGLE-PROTOCOL-INDEPENDENCE,
    // P-BASE-TOGGLE-TRIGGER-SEMANTICS
    asTrigger();

    // P-BASE-TOGGLE-PROP-ACTIVE, P-BASE-TOGGLE-PROP-DEFAULT-ACTIVE,
    // P-BASE-TOGGLE-PROP-DISABLED, P-BASE-TOGGLE-PROP-NO-EVENT-CALLBACK
    const props = def.props.define({
      active: { type: 'boolean', optional: true },
      defaultActive: { type: 'boolean', default: false },
      disabled: { type: 'boolean', default: false },
    });

    // P-BASE-TOGGLE-ACTIVE-EXPOSE, P-BASE-TOGGLE-ACTIVE-SCOPED-NAME,
    // P-BASE-TOGGLE-ACTIVE-NOT-CHECKED, P-BASE-TOGGLE-ACTIVE-NOT-TRANSIENT-PRESSED
    const active = def.state.define<boolean>('active', {
      initialize: (read) => {
        const controlled = read.get(props.active);
        return controlled.kind === 'present' ? controlled.value : read.get(props.defaultActive);
      },
    });
    // P-BASE-TOGGLE-DISABLED-EXPOSE, P-BASE-TOGGLE-POINTER-HOVER, P-BASE-TOGGLE-PRESS-LIFECYCLE
    const disabled = def.state.define<boolean>('disabled', {
      initialize: (read) => read.get(props.disabled),
    });
    const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
    const pressed = def.state.define<boolean>('pressed', { initialize: () => false });

    // P-BASE-TOGGLE-FOCUSABLE, P-BASE-TOGGLE-DISABLED-REJECT-FOCUS
    const focus = asFocusable();
    focus.configure({ disabled: props.disabled });

    // P-BASE-TOGGLE-ACTIVE-CHANGE-SIGNAL, P-BASE-TOGGLE-ACTIVE-CHANGE-PROTOCOL-NAME
    const activeChange = def.expose.event<{ active: boolean }>('activeChange');

    const clearTransient = def.action('clearTransient', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });

    // P-BASE-TOGGLE-CONTROLLED-ACTIVE
    const syncActive = def.action('syncActive', (run) => {
      const controlled = run.get(props.active);
      if (controlled.kind === 'present') run.set(active, controlled.value);
    });

    // P-BASE-TOGGLE-DISABLED-EXPOSE, P-BASE-TOGGLE-DISABLED-CLEAR-TRANSIENT
    const syncDisabled = def.action('syncDisabled', (run) => {
      const next = run.get(props.disabled);
      run.set(disabled, next);
      if (next) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    });

    // P-BASE-TOGGLE-ACTIVATION-FLIPS-ACTIVE, P-BASE-TOGGLE-DISABLED-SUPPRESS-ACTIVATION,
    // P-BASE-TOGGLE-UNCONTROLLED-UPDATES-ACTIVE, P-BASE-TOGGLE-CONTROLLED-EMITS-NEXT
    const activate = def.action('activate', (run) => {
      if (run.get(disabled)) return;
      run.set(pressed, false);
      const next = !run.get(active);
      if (run.get(props.active).kind === 'omitted') run.set(active, next);
      run.emit(activeChange, { active: next });
    });

    def.observe(props.active, syncActive);
    def.observe(props.disabled, syncDisabled);
    // P-BASE-TOGGLE-TRANSIENT-CLEANUP: active belongs to the logical instance.
    def.lifecycle.onUnmounted(clearTransient);

    // P-BASE-TOGGLE-ACCESSIBLE-ROLE, P-BASE-TOGGLE-ACCESSIBLE-NAME, P-BASE-TOGGLE-A11Y-PRESSED
    const accessible = asAccessible();
    accessible.role('button');
    accessible.nameFromContent();
    accessible.state('pressed', active);
    accessible.state('disabled', disabled);
    accessible.action('activate', activate);

    asControlLabel().target(activate);

    // P-BASE-TOGGLE-KEYBOARD-ACTIVATION, P-BASE-TOGGLE-KEYBOARD-SPACE-PREVENT-DEFAULT
    def.event.onGlobal(
      'key.down',
      def.action<[KeyFacts], void>('onKeyDown', () => {}),
      {
        preventDefault: (read, event) =>
          !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
      }
    );

    // P-BASE-TOGGLE-POINTER-HOVER, P-BASE-TOGGLE-PRESS-LIFECYCLE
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

    // P-BASE-TOGGLE-ACTIVE-EXPOSE, P-BASE-TOGGLE-FOCUSABLE, P-BASE-TOGGLE-REQUEST-FOCUS
    def.expose.state('active', active);
    def.expose.state('disabled', disabled);
    def.expose.state('hovered', hovered);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.state('pressed', pressed);
    def.expose.method('focusSelf', focus.focusSelf);

    return {
      active,
      disabled,
      hovered,
      focused: focus.focused,
      focusVisible: focus.focusVisible,
      pressed,
      focusSelf: focus.focusSelf,
      activeChange,
    };
  },
});

const toggle = definePrototype({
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
  name: 'base-toggle',
  setup() {
    asToggle();
    return (r) => r.slot();
  },
});

export default toggle;
