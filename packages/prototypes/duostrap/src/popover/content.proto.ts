import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { POPOVER_FADE_MS, setupPopoverFade } from './fade';

const popoverContent = definePrototype({
  name: 'duostrap-popover-content',
  setup(def) {
    const popup = setupPopoverContent(def, {
      side: 'right',
      sideOffset: 10,
      enterDuration: POPOVER_FADE_MS,
      leaveDuration: POPOVER_FADE_MS,
    });
    // The Proto positioning owner replaces upstream absolute top/left and
    // z-index. The 1px shell and 276px cap are .popover, not .popover-content.
    def.rule({
      when: () => true,
      style: tw(
        'rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground font-sans text-[14px] leading-[20px] shadow-[0_5px_10px_rgb(0_0_0/20%)] p-[1px] max-w-[min(276px,var(--proto-ui-available-width))] max-h-[var(--proto-ui-available-height)] overflow-y-auto text-left whitespace-normal'
      ),
    });
    setupPopoverFade(def, popup);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverContent;
