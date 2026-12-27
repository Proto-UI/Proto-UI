import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComboboxTrigger } from '@proto.ui/prototypes-base/combobox/trigger/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonRaised,
} from '../button/paint';
export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-combobox-trigger',
  setup(def) {
    const { disabled, focused, focusVisible } = asComboboxTrigger();
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex box-border h-[30px] -ml-px items-center justify-center rounded-l-none rounded-r-[4px] border px-[10px] py-[4px] text-[14px] font-normal leading-[20px] text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)] whitespace-nowrap select-none cursor-pointer outline-none'
      ),
    });
    def.rule({ when: () => true, style: tw(duostrapButtonRaised) });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(focused),
      style: tw(duostrapButtonRestFill.default),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(focused),
      style: tw(duostrapButtonInteractiveFill.default),
    });
    def.rule({
      when: (read) => read.get(focusVisible) && !read.get(disabled),
      style: tw(
        'relative z-[2] outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${duostrapButtonFlatFill.default} opacity-65 cursor-default shadow-none`),
    });
    return (r) => r.slot();
  },
});
