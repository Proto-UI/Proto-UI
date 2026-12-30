import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asMenubarItem } from '@proto.ui/prototypes-base/menubar';
import type { MenubarItemProps, MenubarItemExposes } from './types';
import { setupMenuItemPaint } from '../dropdown/visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const menubarItem = definePrototype({
  name: 'shadcn-menubar-item',
  setup(def) {
    const behavior = asMenubarItem();
    const states = {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
    };
    useAuthoringCompat((raw) => {
      setupMenuItemPaint(raw, states, 'menubar');
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<MenubarItemProps, MenubarItemExposes>;
menubarItem.modules = asMenubarItem.modules;

export default menubarItem;
