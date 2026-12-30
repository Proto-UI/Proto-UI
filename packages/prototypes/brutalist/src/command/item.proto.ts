import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';
import { useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-command-item',
  setup(def) {
    const behavior = asCommandItem();
    const active = behavior.getState!('active')!;
    const selected = behavior.getState!('selected')!;
    const disabled = behavior.getState!('disabled')!;
    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full min-w-0 cursor-default select-none items-center gap-2 rounded-sm border-2 border-transparent px-2.5 py-1.5 text-sm font-medium outline-none break-words'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(selected).eq(false),
        intent: (i) => i.feedback.style.use(tw('font-sans')),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('pointer-events-none opacity-50 cursor-not-allowed')),
      });
      base.rule({
        when: (w) => w.all(w.state(active).eq(true), w.state(disabled).eq(false)),
        intent: (i) =>
          i.feedback.style.use(
            tw('bg-main text-main-foreground border-black shadow-[2px_2px_0_0_#000]')
          ),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.meta('preference.reducedMotion').eq('no-preference'),
            w.state(active).eq(true),
            w.state(disabled).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw(BRUTALIST_FLAT_MOTION_TOKENS)),
      });
      base.rule({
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
      base.rule({
        when: (w) => w.state(selected).eq(true),
        intent: (i) => i.feedback.style.use(tw('font-heading font-bold')),
      });
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandItemProps, CommandItemExposes>;
