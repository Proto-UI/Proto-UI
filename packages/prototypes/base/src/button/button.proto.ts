import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
  type EventHandle,
  type Focusable,
  type Renderer,
  type ReadHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
export type { ButtonProps, ButtonExposes, ButtonStateHandles, ButtonAsHookContract } from './types';

function setupButton(def: Definition) {
  // P-BASE-BUTTON-CONTENT-SELECTION: action-subject affordance, not visual paint.
  // C-CONTENT-SELECTION-AFFORDANCE-0001 preserves explicit select-text restoration,
  // host range/copy behavior and useful neighboring content. No event cancellation.
  def.rule({ when: () => true, style: tw('select-none') });
  const accessible = asAccessible();
  // P-BASE-BUTTON-TRIGGER-SEMANTICS, P-BASE-BUTTON-NESTED-TRIGGER-ROUTE
  asTrigger();

  // P-BASE-BUTTON-PROP-DISABLED
  const props = def.props.define({
    disabled: { type: 'boolean', default: false },
  });

  // A composed command constrains this owner, not a second control or prop schema.
  const inheritedDisabled = def.state.define('inheritedDisabled', { initialize: () => false });

  // P-BASE-BUTTON-DISABLED-EXPOSE
  const disabled = def.state.define('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  def.expose.state('disabled', disabled);
  accessible.state('disabled', disabled);

  // P-BASE-BUTTON-POINTER-HOVER
  const hovered = def.state.define('hovered', { initialize: () => false });
  def.expose.state('hovered', hovered);

  // P-BASE-BUTTON-FOCUSABLE, P-BASE-BUTTON-DISABLED-REJECT-FOCUS
  const focusable = asFocusable();
  focusable.configure({ disabled });

  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  // P-BASE-BUTTON-FOCUSABLE
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);

  // P-BASE-BUTTON-REQUEST-FOCUS, P-BASE-BUTTON-DISABLED-REJECT-FOCUS
  def.expose.method('focusSelf', focusable.focusSelf);

  // P-BASE-BUTTON-PRESS-LIFECYCLE
  const pressed = def.state.define('pressed', { initialize: () => false });
  def.expose.state('pressed', pressed);

  const clearTransientInteraction = def.action('clearTransientInteraction', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });

  // P-BASE-BUTTON-PRESS-LIFECYCLE, P-BASE-BUTTON-POINTER-HOVER
  def.lifecycle.onUnmounted(clearTransientInteraction);

  // P-BASE-BUTTON-PROP-DISABLED-CONTROLLED, P-BASE-BUTTON-DISABLED-CLEAR-TRANSIENT
  const syncDisabled = def.action('syncDisabled', (run) => {
    const nextDisabled = run.get(props.disabled) || run.get(inheritedDisabled);
    run.set(disabled, nextDisabled);
    if (nextDisabled) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.lifecycle.onCreated(syncDisabled);
  def.observe([props.disabled, inheritedDisabled], syncDisabled);

  const configureDisabled = (source: ReadHandle<boolean>): void => {
    const syncInheritedDisabled = def.action('syncInheritedDisabled', (run) => {
      run.set(inheritedDisabled, run.get(source));
    });
    def.lifecycle.onCreated(syncInheritedDisabled);
    def.observe(source, syncInheritedDisabled);
  };

  // P-BASE-BUTTON-CLICK-SIGNAL, P-BASE-BUTTON-CLICK-PROTOCOL-NAME
  const click = def.expose.event<void>('click');
  // P-BASE-BUTTON-ROLE-COMMAND

  // P-BASE-BUTTON-ACCESSIBLE-ROLE
  accessible.role('button');

  // P-BASE-BUTTON-ACCESSIBLE-NAME, P-BASE-BUTTON-CONTENT-LABEL-SOURCE
  accessible.nameFromContent();

  const activate = def.action('activate', (run) => {
    if (run.get(disabled)) return;
    run.set(pressed, false);
    run.emit(click, undefined);
  });
  asControlLabel().target(activate);
  accessible.action('activate', activate);
  def.event.on('press.commit', activate);

  // P-BASE-BUTTON-KEYBOARD-ACTIVATION, P-BASE-BUTTON-KEYBOARD-SPACE-PREVENT-DEFAULT,
  // HC-DEFAULT-ACTION-0001: prevention is requested through the portable
  // control facade, never through a raw host preventDefault function.
  def.event.onGlobal(
    'key.down',
    def.action('preventSpace', (_run) => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focused) && event.key === ' ',
    }
  );

  // P-BASE-BUTTON-POINTER-HOVER
  def.event.on(
    'pointer.enter',
    def.action('pointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.leave',
    def.action('pointerLeave', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    })
  );
  def.event.on(
    'pointer.cancel',
    def.action('pointerCancel', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    })
  );
  def.event.on('press.cancel', clearTransientInteraction);

  // P-BASE-BUTTON-PRESS-LIFECYCLE
  def.event.on(
    'pointer.down',
    def.action('pointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('pointerUp', (run) => run.set(pressed, false))
  );

  /*
   * P-BASE-BUTTON-PROP-LABEL-DEFERRED: independent naming uses InstanceAssociations.controlLabel.
   * TODO(P-BASE-BUTTON-A11Y-ENHANCEMENT): practice optional a11y enhancements through the future a11y syntax.
   */
  return {
    configureDisabled,
    disabled,
    hovered,
    focused,
    focusVisible,
    pressed,
    focusSelf: focusable.focusSelf,
    click,
  };
}

/** Setup-only composition boundary for commands that constrain one Button owner. */
export type ButtonDisabledOwner = {
  readonly disabled: StateHandle<boolean>;
  configureDisabled(source: ReadHandle<boolean>): void;
};

type ButtonHookResult = ButtonDisabledOwner & {
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly focusSelf: Focusable['focusSelf'];
  readonly click: EventHandle<void>;
};

/*
 * P-BASE-BUTTON criteria outside Button-internal prototype syntax:
 * - P-BASE-BUTTON-NO-VISUAL-VARIANT-CORE: absence of visual props is the implementation.
 * - P-BASE-BUTTON-PROP-VISUAL-DEFERRED: owned by feedback/style or visual variants.
 * - P-BASE-BUTTON-ICON-CONTENT: content/styling convention, not a Button structure API.
 * - P-BASE-BUTTON-PROP-FORM-DEFERRED: awaits Form prototype cataloging.
 * - P-BASE-BUTTON-FORM-EXTENSION: awaits Form prototype cataloging.
 * - P-BASE-BUTTON-PROP-COMMAND-DEFERRED: awaits command/overlay capability cataloging.
 */

// P-BASE-BUTTON-AUTHORING-ENTRIES
export const asButton: AsHook<ButtonHookResult> = defineAsHook({
  name: 'as-button',
  setup: setupButton,
});

const button = definePrototype({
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
  name: 'base-button',
  setup() {
    asButton();
    return (renderer: Renderer) => renderer.slot();
  },
});

export default button;
