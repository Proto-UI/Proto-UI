import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownItem } from '@proto.ui/prototypes-base/dropdown/item/proto';
import type { DropdownItemProps as BaseDropdownItemProps } from '@proto.ui/prototypes-base/dropdown';

export interface DuostrapDropdownItemProps extends BaseDropdownItemProps {
  inset?: boolean;
  variant?: 'default' | 'destructive';
}

export default definePrototype({
  name: 'duostrap-dropdown-item',
  setup(def) {
    const { disabled, focused, focusVisible, active, hovered } = asDropdownItem();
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
        'relative flex min-w-0 w-full items-center gap-[8px] pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap text-start cursor-pointer select-none'
      ),
    });
    def.rule({ when: (read) => !read.get(inset), style: tw('pl-[20px]') });
    def.rule({ when: (read) => read.get(inset), style: tw('pl-9') });
    def.rule({
      when: (read) => read.get(variant) === 'destructive' && !read.get(disabled),
      style: tw('text-destructive'),
    });
    def.rule({
      when: (read) =>
        read.get(variant) === 'default' &&
        !read.get(disabled) &&
        (read.get(focused) || read.get(active) || read.get(hovered)),
      style: tw('bg-[linear-gradient(#08c,#0077b3)] text-primary-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(variant) === 'destructive' &&
        !read.get(disabled) &&
        (read.get(focused) || read.get(active) || read.get(hovered)),
      style: tw(
        'bg-[#da4f49_linear-gradient(#ee5f5b,#bd362f)_0_0_repeat-x] text-primary-foreground'
      ),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('text-[#999] cursor-default') });
    def.rule({ when: (read) => read.get(focusVisible), style: tw('ring-2 ring-ring ring-inset') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
