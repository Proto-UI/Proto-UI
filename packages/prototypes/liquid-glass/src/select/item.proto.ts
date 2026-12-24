import { definePrototype, tw, delay } from '@proto.ui/core';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { COMMAND_DISABLED } from '../interactive-surface';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';
import { MENU_INSET, MENU_ROW, MENU_ROW_ACTIVE } from '../overlay-surface';

export default definePrototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>({
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const { active, hovered, pressed, selected, focusVisible, disabled } = state;
    def.feedback.style.use(tw(MENU_ROW, MENU_INSET));
    // Opening moves focus to the first row. Like Apple, a row shows its fill only
    // under the pointer or once the keyboard is in use.
    def.rule({
      when: (w) =>
        w.all(
          w.state(disabled).eq(false),
          w.any(
            w.all(w.state(hovered).eq(true), w.state(active).eq(true)),
            w.state(pressed).eq(true),
            w.state(focusVisible).eq(true)
          )
        ),
      intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('forced-colors-focus-outline ring-2 ring-ring ring-inset')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, 'text-disabled-foreground')),
    });
    // Apple marks the chosen row with a tick in front of its label. The row keeps
    // the same children when the selection changes, so the slotted label stays.
    let renderTask: { cancel(): void } | null = null;
    selected.watch((run, event) => {
      if (event.type !== 'next') return;
      renderTask?.cancel();
      renderTask = delay(0, () => {
        renderTask = null;
        run.update();
      });
    });
    const clearRenderTask = () => {
      renderTask?.cancel();
      renderTask = null;
    };
    def.lifecycle.onBeforeDispose(clearRenderTask);
    def.lifecycle.onUnmounted(clearRenderTask);
    return (renderer) => [
      renderer.el(
        'span',
        { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
        selected.get()
          ? renderer.svg.root(
              {
                viewBox: '0 0 24 24',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              renderer.svg.path({ d: 'm20 6-11 11-5-5' })
            )
          : null
      ),
      renderer.el(
        'span',
        { style: tw('min-w-0 flex-1 whitespace-normal wrap-anywhere') },
        renderer.r.slot()
      ),
    ];
  },
});
