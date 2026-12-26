import {
  asAccessible,
  asFocusable,
  asTrigger,
  type Definition,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { FORM_CONTEXT, FORM_FAMILY } from './shared';

export interface FormActionHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
}

/** Form owns activation. Shared privileged input/focus capabilities do not add a Button owner. */
export function setupFormAction(def: Definition, action: 'submit' | 'reset'): FormActionHookResult {
  def.anatomy.claim(FORM_FAMILY, { role: action });
  asTrigger();
  const props = def.props.define({
    disabled: { type: 'boolean', empty: 'fallback', default: false },
  });
  const disabled = def.state.define<boolean>('disabled', { initialize: () => false });
  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  const focus = asFocusable();
  focus.configure({ disabled });
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  def.expose.method('focusSelf', focus.focusSelf);
  const a = asAccessible();
  a.role('button');
  a.nameFromContent();
  a.state('disabled', disabled);
  const context = def.context.consumeOptional(FORM_CONTEXT);
  const clear = def.action('formActionClear', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  const sync = def.action('formActionSync', (run) => {
    const consumed = run.get(context);
    const next = run.get(props.disabled) || (consumed.kind === 'some' && consumed.value.disabled);
    run.set(disabled, next);
    if (next) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.observe([context, props.disabled], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onUnmounted(clear);
  def.event.on(
    'pointer.enter',
    def.action('formActionPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('press.cancel', clear);
  def.event.on(
    'pointer.down',
    def.action('formActionPointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('formActionPointerUp', (run) => {
      run.set(pressed, false);
    })
  );
  def.observe(
    focus.focused,
    def.action('formActionBlur', (run) => {
      if (!run.get(focus.focused)) run.set(pressed, false);
    })
  );
  def.event.onGlobal(
    'key.down',
    def.action('formActionSpace', () => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focus.focused) && event.key === ' ',
    }
  );
  return {
    disabled,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
    focusSelf: focus.focusSelf,
  };
}
