import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { POPOVER_FADE_MS, setupPopoverFade } from '../popover/fade';

const datePickerContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-date-picker-content',
  setup(def) {
    const popup = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 10,
      enterDuration: POPOVER_FADE_MS,
      leaveDuration: POPOVER_FADE_MS,
    });
    def.rule({
      when: () => true,
      style: tw(
        'w-auto rounded-[6px] border border-[rgb(0_0_0/20%)] bg-background bg-clip-padding text-foreground font-sans text-[14px] leading-[20px] shadow-[0_5px_10px_rgb(0_0_0/20%)] p-[1px] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto text-left whitespace-normal'
      ),
    });
    setupPopoverFade(def, popup);
    // .popover-content keeps its own 9px/14px inset inside the shell.
    return (r) => r.el('div', {}, [r.el('div', { style: tw('px-[14px] py-[9px]') }, [r.slot()])]);
  },
});

export default datePickerContent;
