import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asMenubarContent,
  type MenubarContentProps as BaseMenubarContentProps,
  type MenubarContentExposes,
} from '@proto.ui/prototypes-base/menubar';
import { useGlassWhile } from '../dialog/presentation';
import { setupMenuSurface } from '../dropdown/panel';

export type MenubarContentProps = BaseMenubarContentProps & {
  /** Opaque retains the same surface geometry and fallback colors without requesting glass material. */
  material?: 'auto' | 'opaque';
};

const menubarContent = definePrototype({
  name: 'liquid-glass-menubar-content',
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const behavior = asMenubarContent();
    setupMenuSurface(def);
    useGlassWhile(behavior.getState!('open')!);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default menubarContent as unknown as Prototype<MenubarContentProps, MenubarContentExposes>;
