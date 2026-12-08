import type { InputOtpSlotExposes } from './types';
import type { State } from '@proto.ui/core';
import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible } from '@proto.ui/hooks';
import { INPUT_OTP_CONTEXT, INPUT_OTP_FAMILY } from './shared';
import type { InputOtpSlotProps } from './types';
function setup(def: DefHandle<InputOtpSlotProps>) {
  def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'slot' });
  def.props.define({
    index: {
      type: 'number',
      empty: 'fallback',
      validator: (v) => Number.isInteger(v) && v >= 0 && v < 32,
    },
  });
  def.props.setDefaults({ index: 0 });
  const character = def.state.string('character', ''),
    active = def.state.bool('active', false),
    filled = def.state.bool('filled', false);
  def.expose.state('character', character);
  def.expose.state('active', active);
  def.expose.state('filled', filled);
  asAccessible().tree({ hidden: true });
  let mounted = false;
  let syncRevision = 0;
  let renderedCharacter: string | null = null;
  const sync = (run: RunHandle<InputOtpSlotProps>, requestRender: boolean) => {
    const rev = ++syncRevision;
    const c = run.context.read(INPUT_OTP_CONTEXT),
      index = run.props.get().index ?? 0;
    const nextCharacter = c.value[index] ?? '';
    character.set(nextCharacter, 'reason: OTP slot character');
    if (rev !== syncRevision) return;
    filled.set(nextCharacter !== '', 'reason: OTP slot filled');
    if (rev !== syncRevision) return;
    const selection = c.selection;
    active.set(
      c.focused &&
        !c.disabled &&
        !c.readOnly &&
        index < c.length &&
        selection !== null &&
        (selection.start === selection.end
          ? index === Math.min(selection.start, c.length - 1)
          : index >= selection.start && index < selection.end),
      'reason: OTP host selection'
    );
    if (rev !== syncRevision) return;
    if (requestRender && mounted && renderedCharacter !== nextCharacter) {
      run.update();
    }
  };
  def.context.subscribe(INPUT_OTP_CONTEXT, (run) => sync(run, true));
  def.lifecycle.onCreated((run) => sync(run, false));
  def.lifecycle.onMounted((run) => {
    mounted = true;
    sync(run, true);
  });
  def.lifecycle.onUpdated((run) => sync(run, true));
  def.lifecycle.onUnmounted(() => {
    mounted = false;
    syncRevision++;
  });
  def.lifecycle.onBeforeDispose(() => {
    mounted = false;
    syncRevision++;
  });
  def.props.watchAll((run) => sync(run, true));
  return () => {
    const value = character.get();
    renderedCharacter = value;
    return value;
  };
}
export const asInputOtpSlot = defineAsHook<
  InputOtpSlotProps,
  InputOtpSlotExposes,
  { state: { character: State<string>; active: State<boolean>; filled: State<boolean> } }
>({ name: 'as-input-otp-slot', setup });
export default definePrototype<InputOtpSlotProps, InputOtpSlotExposes>({
  name: 'base-input-otp-slot',
  setup,
});
