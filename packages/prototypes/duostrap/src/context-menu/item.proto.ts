import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asContextMenuItem,
  type ContextMenuItemProps as BaseContextMenuItemProps,
  type ContextMenuItemExposes,
} from '@proto.ui/prototypes-base/context-menu';
import { setupMenuItemInset, useMenuItemPaint } from '../dropdown/menu-paint';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype({
  name: 'duostrap-context-menu-item',
  setup(def) {
    const state = asContextMenuItem().stateHandles;
    if (!state) throw new Error('Missing Base menu item state');
    def.rule({
      when: () => true,
      style: tw(
        'flex min-w-0 items-center gap-2 pr-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap cursor-pointer select-none outline-none'
      ),
    });
    setupMenuItemInset(def, tw('pl-7'));
    useMenuItemPaint({
      disabled: state.disabled,
      focused: state.focused,
      focusVisible: state.focusVisible,
      active: state.active,
      destructive: tw('bg-destructive text-primary-foreground'),
      disabledStyle: tw('text-[#999] cursor-default'),
      focusStyle: tw('ring-2 ring-inset ring-ring'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ContextMenuItemProps, ContextMenuItemExposes>;
