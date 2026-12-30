import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { INPUT_OTP_FAMILY } from './authoring';
import {
  INPUT_OTP_AUTHORING_CONTEXT,
  type InputOtpContext,
} from './authoring-context';

export interface InputOtpSlotHookResult {
  readonly character: StateHandle<string>;
  readonly active: StateHandle<boolean>;
  readonly filled: StateHandle<boolean>;
}

function setup(def: Definition) {
  def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'slot' });
  const props = def.props.define({
    index: {
      type: 'number',
      default: 0,
      empty: 'fallback',
      constraints: { integer: true, min: 0, max: 31 },
    },
  });
  const character = def.state.define<string>('character', { initialize: () => '' });
  const active = def.state.define<boolean>('active', { initialize: () => false });
  const filled = def.state.define<boolean>('filled', { initialize: () => false });
  def.expose.state('character', character);
  def.expose.state('active', active);
  def.expose.state('filled', filled);
  asAccessible().tree({ hidden: true });
  const context = def.context.consume<InputOtpContext>(INPUT_OTP_AUTHORING_CONTEXT);
  const sync = def.action('syncSlot', (run) => {
    const c = run.get(context);
    const index = run.get(props.index);
    const nextCharacter = c.value[index] ?? '';
    run.set(character, nextCharacter);
    run.set(filled, nextCharacter !== '');
    const selection = c.selection;
    run.set(
      active,
      c.focused &&
        !c.disabled &&
        !c.readOnly &&
        index < c.length &&
        selection !== null &&
        (selection.start === selection.end
          ? index === Math.min(selection.start, c.length - 1)
          : index >= selection.start && index < selection.end)
    );
  });
  def.observe([context, props.index], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  return { character, active, filled };
}

export const asInputOtpSlot: AsHook<InputOtpSlotHookResult> =
  defineAsHook<InputOtpSlotHookResult>({
    name: 'as-input-otp-slot',
    setup,
    projectHandle(captured, result) {
      const character = captured.getState?.('character') as
        | {
            get(): string;
            watch(callback: (run: { update(): void }, event: { type: string }) => void): void;
          }
        | undefined;
      if (character) {
        character.watch((run, event) => {
          if (event.type === 'next') run.update();
        });
      }
      return { ...result, render: () => (character ? character.get() : '') };
    },
  });

export default definePrototype({
  name: 'base-input-otp-slot',
  setup() {
    const { character } = asInputOtpSlot();
    return (r) => r.el('div', {}, [r.get(character)]);
  },
});
