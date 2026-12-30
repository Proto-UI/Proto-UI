import { tw, type DefHandle, type ObservedStateHandle, type State } from '@proto.ui/core';
import type {
  TextareaRootProps,
  TextareaRootStateHandles,
} from '@proto.ui/prototypes-base/textarea';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

/** Field 组合始终由绑定提供 invalid。 */
export function setupTextareaVisual(
  def: DefHandle<TextareaRootProps>,
  state: TextareaRootStateHandles,
  invalid: State<boolean> | ObservedStateHandle<boolean, TextareaRootProps>
) {
  def.feedback.style.use(
    tw(
      'flex min-h-[80px] w-full resize-y rounded-base border-2 border-border bg-secondary-background px-3 py-2 font-sans font-medium text-sm text-foreground placeholder:text-muted-foreground outline-none selection:bg-main selection:text-main-foreground'
    )
  );
  def.rule({
    when: (w) =>
      w.all(w.meta('colorScheme').eq('dark'), w.state(invalid).eq(false)),
    intent: (i) => i.feedback.style.use(tw('border-foreground')),
  });
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(BRUTALIST_FOCUS_TOKENS)),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw('cursor-not-allowed opacity-50')),
  });
    def.rule({
      when: (w) => w.state(invalid).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('border-2 border-destructive ring-2 ring-destructive/20')),
    });
}
