import { tw, type DefHandle, type State } from '@proto.ui/core';
import { FIELD_FOCUS } from './content-surface';
import { TYPE_BODY } from './type-scale';

export type ContentActionVariant = 'regular' | 'prominent' | 'destructive';

const FILLS: Record<ContentActionVariant, { rest: string; pressed: string; strong: string }> = {
  regular: { rest: 'bg-muted text-foreground', pressed: 'bg-border', strong: 'bg-muted' },
  prominent: {
    rest: 'bg-primary text-primary-foreground',
    pressed: 'bg-primary/80',
    strong: 'bg-primary-strong text-strong-foreground',
  },
  destructive: {
    rest: 'bg-destructive text-destructive-foreground',
    pressed: 'bg-destructive/80',
    strong: 'bg-destructive-strong text-strong-foreground',
  },
};

/** A flat capsule in the content, not a floating control; the Base part owns the action. */
export function setupContentActionVisual(
  def: DefHandle<any, any>,
  state: { pressed: State<boolean>; disabled: State<boolean>; focusVisible: State<boolean> },
  variants: readonly ContentActionVariant[]
) {
  def.feedback.style.use(
    tw(
      'inline-flex min-h-11 shrink-0 items-center justify-center rounded-full border border-transparent px-5 py-2 font-semibold whitespace-nowrap select-none cursor-pointer',
      TYPE_BODY
    )
  );
  for (const name of variants) {
    def.rule({
      when: (w) => w.all(w.prop('variant').eq(name), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FILLS[name].rest)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq(name),
          w.state(state.disabled).eq(false),
          w.state(state.pressed).eq(true)
        ),
      intent: (i) => i.feedback.style.use(tw(FILLS[name].pressed)),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq(name),
          w.state(state.disabled).eq(false),
          w.meta('preference.contrast').eq('more')
        ),
      intent: (i) => i.feedback.style.use(tw(FILLS[name].strong)),
    });
  }
  def.rule({
    when: (w) => w.state(state.focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(FIELD_FOCUS, 'ring-offset-2 ring-offset-background')),
  });
  def.rule({
    when: (w) => w.state(state.disabled).eq(true),
    intent: (i) =>
      i.feedback.style.use(
        tw('bg-disabled-fill text-disabled-fill-foreground pointer-events-none cursor-default')
      ),
  });
}
