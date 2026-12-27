import { definePrototype, tw } from '@proto.ui/core';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';
export default definePrototype<CommandItemProps, CommandItemExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-command-item',
  modules: asCommandItem.modules,
  setup(def) {
    const behavior = asCommandItem();
    const active = behavior.getState!('active')!;
    const selected = behavior.getState!('selected')!;
    const disabled = behavior.getState!('disabled')!;
    def.feedback.style.use(
      tw(
        'relative flex w-full min-w-0 cursor-default select-none items-center gap-2 rounded-sm border-2 border-transparent px-2.5 py-1.5 text-sm font-medium outline-none break-words'
      )
    );
    def.rule({
      when: (w) => w.state(selected).eq(false),
      intent: (i) => i.feedback.style.use(tw('font-sans')),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50 cursor-not-allowed')),
    });
    def.rule({
      when: (w) => w.all(w.state(active).eq(true), w.state(disabled).eq(false)),
      intent: (i) =>
        i.feedback.style.use(
          tw('bg-main text-main-foreground border-black shadow-[2px_2px_0_0_#000]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.meta('preference.reducedMotion').eq('no-preference'),
          w.state(active).eq(true),
          w.state(disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw(BRUTALIST_FLAT_MOTION_TOKENS)),
    });
    def.rule({
      when: (w) =>
        w.not(
          w.all(
            w.meta('preference.reducedMotion').eq('no-preference'),
            w.state(active).eq(true),
            w.state(disabled).eq(false)
          )
        ),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    def.rule({
      when: (w) => w.state(selected).eq(true),
      intent: (i) => i.feedback.style.use(tw('font-heading font-bold')),
    });
    return behavior.render;
  },
});
