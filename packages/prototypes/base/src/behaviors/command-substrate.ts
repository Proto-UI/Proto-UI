import {
  asFocusable,
  asTrigger,
  defineAsHook,
  type Definition,
  type FocusRequestOptions,
  type KeyFacts,
  type Prototype,
} from '@proto.ui/core/authoring';

export { setupOverlayCommand } from './overlay-command';
export type { OverlayCommand as OverlayCommandSubstrate } from './overlay-command';

export type CommandSubstrateProps = { disabled?: boolean };
export type InteractiveCommandOptions = { focusableWhenDisabled?: boolean };

function declareCommand(def: Definition, focusableWhenDisabled: boolean) {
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
  focus.configure({ disabled: focusableWhenDisabled ? false : disabled });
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
export function setupInteractiveCommand(def: Definition, options?: InteractiveCommandOptions) {
  const command = declareCommand(def, options?.focusableWhenDisabled === true);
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

const asCommand = defineAsHook({
  name: 'as-interactive-command',
  setup: (def) => declareCommand(def, false),
});
const asNavigableCommand = defineAsHook({
  name: 'as-navigable-command',
  setup: (def) => declareCommand(def, true),
});

type Captured = Omit<NonNullable<ReturnType<typeof asCommand>['stateHandles']>, 'disabledInput'>;
type Focus = Pick<Captured, 'focused' | 'focusVisible'> & {
  focusSelf(options?: FocusRequestOptions): void;
  blur(): void;
  setNavParticipation(mode: 'auto' | 'none'): void;
  setRovingStatus(status: { selected?: boolean; active?: boolean }): void;
};
export type InteractiveCommandSubstrate = Captured &
  Omit<Focus, 'blur'> & {
    resetInteraction(reason: string, options?: { blur?: boolean }): void;
    syncDisabled(disabled: boolean): void;
  };

/** 旧原型须在自身的捕获范围内公开状态，样式家族从父级 Item 或 Trigger 读取这些状态。 */
export function projectInteractiveCommand(
  def: Pick<Parameters<Prototype<CommandSubstrateProps>['setup']>[0], 'expose'>,
  focus: Focus,
  reasonPrefix: string,
  options?: InteractiveCommandOptions
): InteractiveCommandSubstrate {
  const command = options?.focusableWhenDisabled ? asNavigableCommand() : asCommand();
  if (!command.stateHandles) throw new Error('Missing interactive command state handles');
  const { disabled, hovered, pressed } = command.stateHandles;
  const { focused, focusVisible } = focus;
  const focusSelf = (request?: FocusRequestOptions) => {
    if (!disabled.get() || options?.focusableWhenDisabled) focus.focusSelf(request);
  };
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('pressed', pressed);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.method('focusSelf', focusSelf);
  return {
    disabled,
    hovered,
    pressed,
    focused,
    focusVisible,
    focusSelf,
    setNavParticipation: (mode) => focus.setNavParticipation(mode),
    setRovingStatus: (status) => focus.setRovingStatus(status),
    resetInteraction(reason, resetOptions) {
      hovered.set(false, reason);
      pressed.set(false, reason);
      if (resetOptions?.blur) focus.blur();
    },
    syncDisabled(next) {
      disabled.set(next, `reason: ${reasonPrefix} disabled sync`);
    },
  };
}
