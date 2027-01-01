import {
  asAccessible,
  asControlLabel,
  asFocusable,
  asTrigger,
  tw,
  type Definition,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { CAROUSEL_CONTEXT, CAROUSEL_FAMILY } from './authoring';

export type CarouselNavigationHookResult = {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
};

export function setupCarouselNavigation(
  def: Definition,
  delta: number
): CarouselNavigationHookResult {
  def.anatomy.claim(CAROUSEL_FAMILY, { role: delta < 0 ? 'previous' : 'next' });
  asTrigger();
  const accessible = asAccessible();

  const props = def.props.define({
    disabled: { type: 'boolean', default: false },
  });
  const context = def.context.consumeOptional(CAROUSEL_CONTEXT);

  const disabled = def.state.define<boolean>('disabled', {
    initialize: (read) => read.get(props.disabled),
  });
  def.expose.state('disabled', disabled);
  accessible.state('disabled', disabled);

  const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
  def.expose.state('hovered', hovered);

  const focusable = asFocusable();
  focusable.configure({ disabled });
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.method('focusSelf', focusable.focusSelf);

  const pressed = def.state.define<boolean>('pressed', { initialize: () => false });
  def.expose.state('pressed', pressed);

  def.rule({ when: () => true, style: tw('select-none') });

  const clearTransientInteraction = def.action('carouselNavClearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clearTransientInteraction);

  const syncDisabled = def.action('carouselNavSyncDisabled', (run) => {
    const consumed = run.get(context);
    const next =
      consumed.kind === 'none'
        ? true
        : run.get(props.disabled) ||
          consumed.value.disabled ||
          consumed.value.count === 0 ||
          (!consumed.value.loop &&
            (delta < 0
              ? consumed.value.index <= 0
              : consumed.value.index >= consumed.value.maxIndex));
    run.set(disabled, next);
    if (next) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.lifecycle.onCreated(syncDisabled);
  def.observe([context, props.disabled], syncDisabled);

  const click = def.expose.event<void>('click');
  accessible.role('button');
  accessible.nameFromContent();

  const buttonActivate = def.action('carouselNavButtonActivate', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    run.set(pressed, false);
    run.emit(click, undefined);
  });
  // C-CONTROL-REQUEST-0001: the Button click signal is delivered before the
  // navigation command rechecks availability, so an outward click listener can
  // synchronously disable the control and suppress the request.
  const executeCommand = def.action('carouselNavExecuteCommand', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    const consumed = run.get(context);
    if (consumed.kind !== 'some') return;
    if (
      consumed.value.disabled ||
      consumed.value.count === 0 ||
      (!consumed.value.loop &&
        (delta < 0 ? consumed.value.index <= 0 : consumed.value.index >= consumed.value.maxIndex))
    )
      return;
    const roots = run.anatomy.order.partsOf(CAROUSEL_FAMILY, 'root');
    if (roots.length > 0) roots.at(0).call('requestIndex', consumed.value.index + delta);
  });
  asControlLabel().target(buttonActivate);
  accessible.action('activate', buttonActivate);
  def.event.on('press.commit', buttonActivate);
  def.event.on('press.commit', executeCommand);

  def.event.onGlobal(
    'key.down',
    def.action('carouselNavPreventSpace', (_run) => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focused) && event.key === ' ',
    }
  );

  def.event.on(
    'pointer.enter',
    def.action('carouselNavPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on('pointer.leave', clearTransientInteraction);
  def.event.on('pointer.cancel', clearTransientInteraction);
  def.event.on('press.cancel', clearTransientInteraction);
  def.event.on(
    'pointer.down',
    def.action('carouselNavPointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('carouselNavPointerUp', (run) => {
      run.set(pressed, false);
    })
  );

  return { disabled, hovered, focused, focusVisible, pressed };
}

/**
 * Project the borrowed state surface expected by 0.3 callers composing this hook
 * inside a 0.3 prototype: Button facts stay on the nested `as-button` handle.
 */
export function projectCarouselNavigationCapture(captured: any) {
  const states = captured.stateHandles ?? {};
  const buttonStates = {
    disabled: states.disabled,
    hovered: states.hovered,
    focused: states.focused,
    focusVisible: states.focusVisible,
    pressed: states.pressed,
  };
  return {
    ...captured,
    stateHandles: undefined,
    getState: undefined,
    getAsHookHandle: (name: string) =>
      name === 'as-button' ? { stateHandles: buttonStates } : undefined,
  };
}
