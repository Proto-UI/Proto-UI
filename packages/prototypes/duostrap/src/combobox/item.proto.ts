import { definePrototype, tw } from '@proto.ui/core';
import {
  asComboboxItem,
  type ComboboxItemProps,
  type ComboboxItemExposes,
} from '@proto.ui/prototypes-base/combobox';
export default definePrototype<ComboboxItemProps, ComboboxItemExposes>({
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
  name: 'duostrap-combobox-item',
  modules: asComboboxItem.modules,
  setup(def) {
    const behavior = asComboboxItem();
    def.feedback.style.use(
      tw(
        'block min-w-0 cursor-pointer select-none px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('text-[#999] cursor-default')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.getState!('selected')!).eq(true),
          w.state(behavior.getState!('active')!).eq(false),
          w.state(behavior.getState!('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('font-bold text-primary')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.getState!('selected')!).eq(true),
          w.state(behavior.getState!('active')!).eq(true),
          w.state(behavior.getState!('disabled')!).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('font-bold')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.getState!('active')!).eq(true),
          w.state(behavior.getState!('disabled')!).eq(false)
        ),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground')),
    });
    return behavior.render;
  },
});
