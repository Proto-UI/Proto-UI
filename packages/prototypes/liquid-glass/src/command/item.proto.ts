import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCommandItem,
  type CommandItemProps,
  type CommandItemExposes,
} from '@proto.ui/prototypes-base/command';
import { COMMAND_DISABLED } from '../interactive-surface';
import { useBaseVisual } from '../select/authoring-facts';

export default definePrototype({
  name: 'liquid-glass-command-item',
  setup(def) {
    const behavior = asCommandItem();
    // Concentric inner corner radius (rounded-xl = 12px inside rounded-2xl 16px - p-1 4px).
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 cursor-default select-none items-center gap-2 rounded-xl px-3 py-2 font-sans text-sm outline-none break-words'
      ),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.meta('preference.reducedMotion').eq('no-preference'),
        intent: (i) => i.feedback.style.use(tw('transition-colors duration-150')),
      });
      base.rule({
        when: (w) => w.state(behavior.getState!('disabled')!).eq(true),
        intent: (i) => i.feedback.style.use(tw(`${COMMAND_DISABLED} text-muted-foreground`)),
      });
      base.rule({
        when: (w) =>
          w.all(
            w.state(behavior.getState!('active')!).eq(true),
            w.state(behavior.getState!('disabled')!).eq(false)
          ),
        intent: (i) => i.feedback.style.use(tw('bg-primary text-primary-foreground')),
      });
      base.rule({
        when: (w) => w.state(behavior.getState!('selected')!).eq(true),
        intent: (i) => i.feedback.style.use(tw('font-semibold')),
      });
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandItemProps, CommandItemExposes>;
