import {
  asAccessible,
  defineAsHook,
  definePrototype,
  equals,
  text,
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
    const nextCharacter = text.sliceUtf16(c.value, index, index + 1);
    run.set(character, nextCharacter);
    run.set(filled, nextCharacter !== '');
    const selection = c.selection;
    const hasSelection = !equals(selection, null);
    const sel = selection as { start: number; end: number };
    run.set(
      active,
      c.focused &&
        !c.disabled &&
        !c.readOnly &&
        index < c.length &&
        hasSelection &&
        (sel.start === sel.end
          ? index === (sel.start < c.length ? sel.start : c.length - 1)
          : index >= sel.start && index < sel.end)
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
      const character = captured.getState?.('character') as {
        get(): string;
        watch(callback: (run: { update(): void }, event: { type: string }) => void): void;
      };
      character.watch((run, event) => {
        if (event.type === 'next') run.update();
      });
      return { ...result, render: () => character.get() };
    },
  });

export default definePrototype({
  name: 'base-input-otp-slot',
  setup() {
    const { character } = asInputOtpSlot();
    return (r) => r.el('div', {}, [r.get(character)]);
  },
});
