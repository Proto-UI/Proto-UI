import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import { asCommandItem, type CommandItemExposes } from '@proto.ui/prototypes-base/command';
import type { CommandItemProps } from './types';
import { setupCommandPartPaint } from './visual';
export default definePrototype({
  name: 'shadcn-command-item',
  setup(def) {
    const behavior = asCommandItem();
    const active = baseFact(def, 'active', behavior.getState!('active')!);
    const disabled = baseFact(def, 'disabled', behavior.getState!('disabled')!);
    const { style, presentation } = setupCommandPartPaint(def, 'item');
    def.rule({
      when: () => true,
      style: tw(
        'relative flex min-w-0 cursor-default select-none items-center break-words outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(active) &&
        !read.get(disabled) &&
        read.get(presentation) === 'default',
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(presentation) === 'default' &&
        read.get(active) &&
        !read.get(disabled),
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(presentation) === 'menu' && read.get(active) && !read.get(disabled),
      style: tw('border-input bg-input/50 text-foreground'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CommandItemProps, CommandItemExposes>;
