import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asMenubarRoot,
  type MenubarRootProps as BaseMenubarRootProps,
  type MenubarRootExposes,
} from '@proto.ui/prototypes-base/menubar';
import { EDGE, FILL_REGULAR } from '../overlay-surface';

export type MenubarRootProps = BaseMenubarRootProps & {
  /** Auto enhances the floating menu bar; pass opaque to opt out. */
  material?: 'auto' | 'opaque';
};

const menubarRoot = definePrototype({
  name: 'liquid-glass-menubar-root',
  setup(def) {
    const props = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    asMenubarRoot();
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: () => true,
      style: tw(
        FILL_REGULAR,
        'relative inline-flex box-border min-w-0 flex-wrap items-center rounded-[22px] p-1 shadow-xl'
      ),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) => read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default menubarRoot as Prototype<MenubarRootProps, MenubarRootExposes>;
