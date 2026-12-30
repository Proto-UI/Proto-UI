import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asMenubarTrigger } from '@proto.ui/prototypes-base/menubar';
import type { MenubarTriggerProps, MenubarTriggerExposes } from './types';
import { setupMenubarTriggerPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const menubarTrigger = definePrototype({
  name: 'shadcn-menubar-trigger',
  setup(def) {
    const behavior = asMenubarTrigger();
    const states = {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
      expanded: behavior.getState!('expanded')!,
    };
    useAuthoringCompat((raw) => {
      setupMenubarTriggerPaint(raw, states);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<MenubarTriggerProps, MenubarTriggerExposes>;
menubarTrigger.modules = asMenubarTrigger.modules;

export default menubarTrigger;
