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
import { DATA_TABLE_CONTEXT, DATA_TABLE_FAMILY } from './authoring';

export type DataTablePageControlHookResult = {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
};

export function setupDataTablePageControl(
  def: Definition,
  delta: number
): DataTablePageControlHookResult {
  def.anatomy.claim(DATA_TABLE_FAMILY, { role: delta < 0 ? 'previous' : 'next' });
  asTrigger();
  const accessible = asAccessible();

  const props = def.props.define({
    disabled: { type: 'boolean', default: false },
  });
  const context = def.context.consumeOptional(DATA_TABLE_CONTEXT);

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

  const clearTransientInteraction = def.action('dataTablePageClearTransient', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.lifecycle.onUnmounted(clearTransientInteraction);

  const syncDisabled = def.action('dataTablePageSyncDisabled', (run) => {
    const consumed = run.get(context);
    const next =
      consumed.kind === 'some'
        ? run.get(props.disabled) || consumed.value.disabled
        : run.get(props.disabled);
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

  const buttonActivate = def.action('dataTablePageButtonActivate', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    run.set(pressed, false);
    run.emit(click, undefined);
  });
  // C-CONTROL-REQUEST-0001: deliver the Button click signal before rechecking
  // availability so an outward click listener can synchronously disable the
  // control or owner and suppress the page request.
  const executeCommand = def.action('dataTablePageExecuteCommand', (run) => {
    if (run.get(disabled) || run.get(props.disabled)) return;
    const consumed = run.get(context);
    if (consumed.kind !== 'some' || consumed.value.disabled) return;
    const roots = run.anatomy.order.partsOf(DATA_TABLE_FAMILY, 'root');
    if (roots.length > 0) roots.at(0).call('requestPage', consumed.value.page + delta);
  });
  asControlLabel().target(buttonActivate);
  accessible.action('activate', buttonActivate);
  def.event.on('press.commit', buttonActivate);
  def.event.on('press.commit', executeCommand);

  def.event.onGlobal(
    'key.down',
    def.action('dataTablePagePreventSpace', (_run) => undefined),
    {
      preventDefault: (read, event) =>
        !read.get(disabled) && read.get(focused) && event.key === ' ',
    }
  );

  def.event.on(
    'pointer.enter',
    def.action('dataTablePagePointerEnter', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on('pointer.leave', clearTransientInteraction);
  def.event.on('pointer.cancel', clearTransientInteraction);
  def.event.on('press.cancel', clearTransientInteraction);
  def.event.on(
    'pointer.down',
    def.action('dataTablePagePointerDown', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  def.event.on(
    'pointer.up',
    def.action('dataTablePagePointerUp', (run) => {
      run.set(pressed, false);
    })
  );

  return { disabled, hovered, focused, focusVisible, pressed };
}

/**
 * Project the borrowed state surface expected by 0.3 callers composing this hook:
 * Button facts stay on the nested `as-button` handle.
 */
export function projectDataTablePageControlCapture(captured: any) {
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
