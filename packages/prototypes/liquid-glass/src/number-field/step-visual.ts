import { tw, type DefHandle, type State } from '@proto.ui/core';
import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
} from '@proto.ui/prototypes-base/number-field';
import { FIELD_FOCUS } from '../content-surface';
import { TYPE_BODY } from '../type-scale';

/** Shared pointer feedback; Number Field retains value, activation and focus ownership. */
export function setupNumberFieldStepVisual(
  def: DefHandle<NumberFieldPartProps, NumberFieldStepExposes>,
  state: { disabled: State<boolean>; focusVisible: State<boolean> }
) {
  const pressed = def.state.bool('stepPointerPressed', false);
  const release = () => pressed.set(false, 'reason: step pointer press ended');
  def.event.on('pointer.down', () => {
    if (!state.disabled.get()) pressed.set(true, 'reason: step pointer down');
  });
  def.event.on('pointer.up', release);
  def.event.on('pointer.leave', release);
  def.event.on('pointer.cancel', release);
  def.lifecycle.onUnmounted(release);
  if ('watch' in state.disabled) {
    state.disabled.watch((_run, event) => {
      if (event.type === 'next' && event.next) release();
    });
  }

  def.feedback.style.use(
    tw(
      'inline-flex h-8 min-w-[47px] shrink-0 items-center justify-center rounded-full border border-transparent bg-muted px-2 font-sans text-foreground select-none outline-none',
      TYPE_BODY
    )
  );
  def.rule({
    when: (w) => w.state(state.disabled).eq(false),
    intent: (i) => i.feedback.style.use(tw('cursor-pointer')),
  });
  def.rule({
    when: (w) => w.all(w.state(state.disabled).eq(false), w.state(pressed).eq(true)),
    intent: (i) => i.feedback.style.use(tw('bg-border')),
  });
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('text-muted-foreground cursor-not-allowed')),
  });
}
