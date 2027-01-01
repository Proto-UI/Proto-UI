import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asContextMenuItem } from '@proto.ui/prototypes-base/context-menu/item/proto';
import type { ContextMenuItemProps as BaseContextMenuItemProps } from '@proto.ui/prototypes-base/context-menu';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype({
  name: 'duostrap-context-menu-item',
  setup(def) {
    const { disabled, focused, focusVisible, active } = asContextMenuItem();
    const { inset, variant } = def.props.define({
      inset: { type: 'boolean', empty: 'fallback', default: false },
      variant: {
        type: 'enum',
        options: ['default', 'destructive'],
        empty: 'fallback',
        default: 'default',
      },
    });
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 items-center gap-2 pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap cursor-pointer select-none outline-none'
      ),
    });
    def.rule({ when: (read) => !read.get(inset), style: tw('pl-[20px]') });
    def.rule({ when: (read) => read.get(inset), style: tw('pl-7') });
    def.rule({
      when: (read) => read.get(variant) === 'destructive' && !read.get(disabled),
      style: tw('text-destructive'),
    });
    def.rule({
      when: (read) =>
        read.get(variant) === 'default' &&
        !read.get(disabled) &&
        (read.get(focused) || read.get(active)),
      style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(variant) === 'destructive' &&
        !read.get(disabled) &&
        (read.get(focused) || read.get(active)),
      style: tw('bg-destructive text-primary-foreground'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('text-[#999] cursor-default') });
    def.rule({ when: (read) => read.get(focusVisible), style: tw('ring-2 ring-inset ring-ring') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
