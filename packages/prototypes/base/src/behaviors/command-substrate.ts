import {
  asFocusable,
  asTrigger,
  type Definition,
  type KeyFacts,
  type PropHandle,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import type { OverlayCommand } from './overlay-command';

export { setupOverlayCommand } from './overlay-command';
export type { OverlayCommand as OverlayCommandSubstrate } from './overlay-command';

export type CommandSubstrateProps = { disabled?: boolean };
export type InteractiveCommandOptions = {
  focusableWhenDisabled?: boolean;
  /** Whether the command takes part in the focus now. Without it, it always does. */
  participates?: ReadHandle<boolean>;
};
/** The states of a command, and the input that disables it. */
export type InteractiveCommand = OverlayCommand & { disabledInput: PropHandle<boolean> };

export function declareCommand(def: Definition): InteractiveCommand {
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
  const clear = def.action('clearInteraction', (run) => {
    run.set(hovered, false);
    run.set(pressed, false);
  });
  def.observe(
    disabled,
    def.action('resetDisabledCommand', (run) => {
      if (!run.get(disabled)) return;
      run.set(hovered, false);
      run.set(pressed, false);
    })
  );
  def.event.on(
    'key.down',
    def.action<[KeyFacts], void>('commandSpace', () => {}),
    {
      preventDefault: (read, event) =>
        event.key === ' ' && !read.get(disabled) && read.get(focus.focused),
    }
  );
  def.event.on(
    'pointer.enter',
    def.action('hoverCommand', (run) => {
      if (!run.get(disabled)) run.set(hovered, true);
    })
  );
  def.event.on(
    'pointer.down',
    def.action('pressCommand', (run) => {
      if (!run.get(disabled)) run.set(pressed, true);
    })
  );
  const release = def.action('releaseCommand', (run) => run.set(pressed, false));
  def.event.on('pointer.up', release);
  def.event.on('press.commit', release);
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.event.on('press.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  return {
    disabledInput: props.disabled,
    disabled,
    hovered,
    pressed,
    focused: focus.focused,
    focusVisible: focus.focusVisible,
  };
}

/** 由命令所属的原型决定角色、家族禁用条件和激活行为。 */
export function setupInteractiveCommand(
  def: Definition,
  options?: InteractiveCommandOptions
): InteractiveCommand {
  const command = declareCommand(def);
  const disabled = (options?.focusableWhenDisabled ?? false) ? false : command.disabled;
  asFocusable().configure(
    options?.participates === undefined
      ? { disabled }
      : { disabled, participates: options.participates }
  );
  def.observe(
    command.disabledInput,
    def.action('syncDisabledInput', (run) =>
      run.set(command.disabled, run.get(command.disabledInput))
    )
  );
  def.expose.state('disabled', command.disabled);
  def.expose.state('hovered', command.hovered);
  def.expose.state('pressed', command.pressed);
  def.expose.state('focused', command.focused);
  def.expose.state('focusVisible', command.focusVisible);
  def.expose.method('focusSelf', asFocusable().focusSelf);
  return command;
}
