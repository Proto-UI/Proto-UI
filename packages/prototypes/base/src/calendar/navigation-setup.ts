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
import { CALENDAR_FAMILY, CALENDAR_NAVIGATION_CONTEXT } from './authoring';

export type CalendarNavigationHookResult = {
  readonly a11yLabel: StateHandle<string>;
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
};

export function setupCalendarNavigation04(
  def: Definition,
  direction: -1 | 1
): CalendarNavigationHookResult {
  const isPrevious = direction < 0;
  const defaultLabel = isPrevious ? 'Previous month' : 'Next month';
  def.anatomy.claim(CALENDAR_FAMILY, { role: isPrevious ? 'previous' : 'next' });
  asTrigger();
  const accessible = asAccessible();

  const props = def.props.define({
    disabled: { type: 'boolean', default: false },
    a11yLabel: { type: 'string', default: defaultLabel },
  });
  const context = def.context.consumeOptional(CALENDAR_NAVIGATION_CONTEXT);

  const a11yLabel = def.state.define<string>('a11yLabel', {
    initialize: (read) => read.get(props.a11yLabel),
  });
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

  const clearTransientInteraction = def.action('calendarNavClearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clearTransientInteraction);

  const sync = def.action('calendarNavSync', (run) => {
    run.set(a11yLabel, run.get(props.a11yLabel));
    const consumed = run.get(context);
    const next = consumed.kind !== 'some' || consumed.value.disabled || run.get(props.disabled);
    run.set(disabled, next);
    if (next) {
      run.set(hovered, false);
      run.set(pressed, false);
    }
  });
  def.lifecycle.onCreated(sync);
  def.observe([context, props.disabled, props.a11yLabel], sync);

  const click = def.expose.event<void>('click');
  accessible.role('button');
  accessible.name(a11yLabel);

  const buttonActivate = def.action('calendarNavButtonActivate', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    run.set(pressed, false);
    run.emit(click, undefined);
  });
  const executeCommand = isPrevious
    ? def.action('calendarNavRequestPreviousMonth', (run) => {
        if (run.get(disabled) || run.get(props.disabled)) return;
        const consumed = run.get(context);
        if (consumed.kind !== 'some' || consumed.value.disabled) return;
        const roots = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('requestMonth', consumed.value.previousMonth);
      })
    : def.action('calendarNavRequestNextMonth', (run) => {
        if (run.get(disabled) || run.get(props.disabled)) return;
        const consumed = run.get(context);
        if (consumed.kind !== 'some' || consumed.value.disabled) return;
        const roots = run.anatomy.order.partsOf(CALENDAR_FAMILY, 'root');
        if (roots.length > 0) roots.at(0).call('requestMonth', consumed.value.nextMonth);
      });
  asControlLabel().target(buttonActivate);
  accessible.action('activate', buttonActivate);
  def.event.on('press.commit', buttonActivate);
  def.event.on('press.commit', executeCommand);

  def.event.onGlobal(
    'key.down',
    def.action('calendarNavPreventSpace', (_run) => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focused) && event.key === ' ',
    }
  );

  def.event.on(
    'pointer.enter',
    def.action('calendarNavPointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on('pointer.leave', clearTransientInteraction);
  def.event.on('pointer.cancel', clearTransientInteraction);
  def.event.on('press.cancel', clearTransientInteraction);
  def.event.on(
    'pointer.down',
    def.action('calendarNavPointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('calendarNavPointerUp', (run) => {
      run.set(pressed, false);
    })
  );

  return { a11yLabel, disabled, hovered, focused, focusVisible, pressed };
}

/**
 * Project the borrowed state surface expected by 0.3 callers composing this hook:
 * `a11yLabel` stays direct while Button facts stay on the nested `as-button` handle.
 */
export function projectCalendarNavigationCapture(captured: any) {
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
    stateHandles: { a11yLabel: states.a11yLabel },
    getState: (name: string) => (name === 'a11yLabel' ? states.a11yLabel : undefined),
    getAsHookHandle: (name: string) =>
      name === 'as-button' ? { stateHandles: buttonStates } : undefined,
  };
}
