import {
  asAccessible,
  defineAsHook,
  definePrototype,
  text,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { INPUT_OTP_FAMILY } from './authoring';
import { INPUT_OTP_AUTHORING_CONTEXT, type InputOtpContextData } from './authoring-context';

export interface InputOtpSlotHookResult {
  readonly character: StateHandle<string>;
  readonly active: StateHandle<boolean>;
  readonly filled: StateHandle<boolean>;
  readonly disabled: DerivedHandle<boolean>;
  /** The place in the code, for the edges of the row. */
  readonly first: DerivedHandle<boolean>;
  readonly last: DerivedHandle<boolean>;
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
  const context = def.context.consume<InputOtpContextData>(INPUT_OTP_AUTHORING_CONTEXT);
  const sync = def.action('syncSlot', (run) => {
    const c = run.get(context);
    const index = run.get(props.index);
    const nextCharacter = text.sliceUtf16(c.value, index, index + 1);
    run.set(character, nextCharacter);
    run.set(filled, nextCharacter !== '');
    const start = c.selectionStart;
    const end = c.selectionEnd;
    run.set(
      active,
      c.focused &&
        !c.disabled &&
        !c.readOnly &&
        index < c.length &&
        c.hasSelection &&
        (start === end
          ? index === (start < c.length ? start : c.length - 1)
          : index >= start && index < end)
    );
  });
  def.observe([context, props.index], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUnmounted(
    def.action('clearSlot', (run) => {
      run.set(active, false);
    })
  );
  return {
    character,
    active,
    filled,
    disabled: def.derive<boolean>('slotDisabled', (read) => read.get(context).disabled),
    first: def.derive<boolean>('slotFirst', (read) => read.get(props.index) === 0),
    last: def.derive<boolean>(
      'slotLast',
      (read) => read.get(props.index) === read.get(context).length - 1
    ),
  };
}

export const asInputOtpSlot: AsHook<InputOtpSlotHookResult> = defineAsHook<InputOtpSlotHookResult>({
  name: 'as-input-otp-slot',
  setup,
  projectHandle(captured) {
    const character = captured.getState?.('character') as unknown as {
      get(): string;
      watch(callback: (run: { update(): void }, event: { type: string }) => void): void;
    };
    character.watch((run, event) => {
      if (event.type === 'next') run.update();
    });
    return { ...captured, render: () => character.get() } as unknown as InputOtpSlotHookResult;
  },
});

export default definePrototype({
  name: 'base-input-otp-slot',
  setup() {
    const { character } = asInputOtpSlot();
    return (r) => r.el('div', {}, [r.get(character)]);
  },
});
