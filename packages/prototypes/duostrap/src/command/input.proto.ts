import { definePrototype, tw } from '@proto.ui/core';
import {
  asCommandInput,
  type CommandInputProps,
  type CommandInputExposes,
} from '@proto.ui/prototypes-base/command';
export default definePrototype<CommandInputProps, CommandInputExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-command-input',
  modules: asCommandInput.modules,
  setup(def) {
    const behavior = asCommandInput();
    def.feedback.style.use(
      tw(
        'block box-border h-[30px] w-full min-w-0 rounded-[4px] border border-border px-[8px] py-[4px] text-[14px] font-normal leading-[20px] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%)]'
      )
    );
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(false),
      intent: (i) => i.feedback.style.use(tw('bg-background text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(behavior.getState!('focused')!).eq(true),
          w.state(behavior.getState!('disabled')!).eq(false)
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'outline-none border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)]'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('focusVisible')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-[#eee] text-[#555] cursor-not-allowed')),
    });
    return behavior.render;
  },
});
