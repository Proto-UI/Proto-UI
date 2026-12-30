import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asContextMenuItem,
  type ContextMenuItemProps as BaseContextMenuItemProps,
} from '@proto.ui/prototypes-base/context-menu';
import {
  contextMenuItemPalette,
  setupMenuItemInset,
  useMenuItemPaint,
} from '../dropdown/menu-paint';

export type ContextMenuItemProps = BaseContextMenuItemProps & {
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

export default definePrototype({
  name: 'duostrap-context-menu-item',
  setup(def) {
    const state = asContextMenuItem().stateHandles;
    if (state === undefined) throw new Error('Missing Base menu item state');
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
      palette: contextMenuItemPalette,
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
