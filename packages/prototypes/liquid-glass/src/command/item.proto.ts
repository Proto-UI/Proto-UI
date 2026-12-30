import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { COMMAND_DISABLED } from '../interactive-surface';
import { baseFact } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-command-item',
  setup(def) {
    const behavior = asCommandItem();
    const motion = def.meta.preference('preference.reducedMotion');
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const selected = baseFact(def, 'selected', behavior.getState!('selected')!);
    // Concentric inner corner radius (rounded-xl = 12px inside rounded-2xl 16px - p-1 4px).
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 cursor-default select-none items-center gap-2 rounded-xl px-3 py-2 font-sans text-sm outline-none break-words'
      ),
    });
    def.rule({
      when: (read) => read.get(motion) === 'no-preference',
      style: tw('transition-colors duration-150'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(`${COMMAND_DISABLED} text-muted-foreground`),
    });
    def.rule({
      when: (read) => read.get(active) && !read.get(disabled),
      style: tw('bg-primary text-primary-foreground'),
    });
    def.rule({
      when: (read) => read.get(selected),
      style: tw('font-semibold'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CommandItemProps, CommandItemExposes>;
