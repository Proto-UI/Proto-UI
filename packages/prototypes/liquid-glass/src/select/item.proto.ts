import { definePrototype, tw, delay } from '@proto.ui/core';
import { asSelectItem } from '@proto.ui/prototypes-base/select';
import { COMMAND_DISABLED } from '../interactive-surface';
import type { LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes } from './types';

export default definePrototype<LiquidGlassSelectItemProps, LiquidGlassSelectItemExposes>({
  name: 'liquid-glass-select-item',
  setup(def) {
    const state = asSelectItem().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-item] Required Base state handles are missing.');
    const { active, selected, focusVisible, disabled } = state;
    def.feedback.style.use(
      tw(
        'relative flex min-w-0 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm whitespace-normal wrap-anywhere text-start cursor-default select-none outline-none'
      )
    );
    def.rule({
      when: (w) => w.all(w.state(selected).eq(true), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(active).eq(true), w.state(selected).eq(false), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('bg-muted text-foreground')),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('forced-colors-focus-outline ring-2 ring-ring ring-inset')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(`${COMMAND_DISABLED} bg-muted text-muted-foreground`)),
    });
    // A trailing non-interactive indicator follows logical direction without
    // physical left/right offsets; changing selection retains the slotted label.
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
        { style: tw('min-w-0 flex-1 whitespace-normal wrap-anywhere') },
        renderer.r.slot()
      ),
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
    ];
  },
});
