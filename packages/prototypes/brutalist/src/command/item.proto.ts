import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../style';
import { baseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'brutalist-command-item',
  setup(def) {
    const behavior = asCommandItem();
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const selected = baseFact(def, 'selected', behavior.getState!('selected')!);
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'relative flex w-full min-w-0 cursor-default select-none items-center gap-2 rounded-sm border-2 border-transparent px-2.5 py-1.5 text-sm font-medium outline-none break-words'
      ),
    });
    def.rule({
      when: (read) => !read.get(selected),
      style: tw('font-sans'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50 cursor-not-allowed'),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(disabled),
      style: tw('bg-main text-main-foreground border-black shadow-[2px_2px_0_0_#000]'),
    });
    def.rule({
      when: (read) =>
        read.get(reducedMotion) === 'no-preference' && read.get(active) && !read.get(disabled),
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (read) =>
        !(
          read.get(reducedMotion) === 'no-preference' &&
          read.get(active) &&
          !read.get(disabled)
        ),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('font-heading font-bold'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandItemProps, CommandItemExposes>;
