import {
  asAccessible,
  asFocusable,
  asTrigger,
  type Definition,
  type Focusable,
  type PropHandle,
  type DerivedHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';

export type OverlayCommand = {
  disabled: StateHandle<boolean>;
  hovered: StateHandle<boolean>;
  pressed: StateHandle<boolean>;
  focused: Focusable['focused'];
  focusVisible: Focusable['focusVisible'];
};

/**
 * The button behaviour of a part that opens or closes an overlay: disabled with its family,
 * hover, press, focus and Space. The part itself says what a commit does.
 */
export function setupOverlayCommand(
  def: Definition,
  familyDisabled: DerivedHandle<boolean>,
  /** The overlay gives this command the focus when it opens. */
  scopeEntry = false
): OverlayCommand & {
  /** The part's own input, for a command that asks again after its `click` was heard. */
  disabledInput: PropHandle<boolean>;
} {
  asTrigger();
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled, scopeEntry });

  const syncDisabled = def.action('syncDisabled', (run) => {
    run.set(disabled, run.get(props.disabled) || run.get(familyDisabled));
    if (run.get(disabled)) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.observe([familyDisabled, props.disabled], syncDisabled);
  def.lifecycle.onCreated(syncDisabled);

  const accessible = asAccessible();
  accessible.role('button');
  accessible.nameFromContent();
  accessible.state('disabled', disabled);

  def.event.onGlobal(
    'key.down',
    def.action('keyDown', () => {}),
    {
      preventDefault: (read, event) =>
        event.key === ' ' && !read.get(disabled) && read.get(focus.focused),
    }
  );
  // A withdrawn view does not give its hover or press to the next one.
  const clear = def.action('clearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.event.on(
    'pointer.enter',
    def.action('pointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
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
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('press.cancel', clear);
  def.lifecycle.onUnmounted(clear);

  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.state('pressed', pressed);
  def.expose.method('focusSelf', focus.focusSelf);
  return {
    disabledInput: props.disabled,
    disabled,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}
