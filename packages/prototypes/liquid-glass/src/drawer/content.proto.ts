import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { asDrawerContent, type DrawerContentExposes } from '@proto.ui/prototypes-base/drawer';
import { useGlassWhile } from '../dialog/presentation';
import { asHeldSheet } from '../held-panel.proto';
import { EDGE } from '../overlay-surface';
import { sheetTiming } from './motion';
import { useSheetMotion } from './presentation';
import type { DrawerContentProps } from './types';

const drawerContent = definePrototype({
  name: 'liquid-glass-drawer-content',
  setup(def) {
    const behavior = asDrawerContent();
    asHeldSheet();
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw(
        'rounded-continuous-[38px] bg-background text-foreground px-4 pb-4 flex flex-col gap-4 outline-none'
      ),
    });
    behavior.asTransition.configure(sheetTiming);
    useSheetMotion(behavior);
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    useGlassWhile(behavior.asTransition.isPresent);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerContent as Prototype<DrawerContentProps, DrawerContentExposes>;
