import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  setupDrawerHandlePaint,
} from '@proto.ui/prototypes-base/drawer/handle/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS } from '../style-scope/ids';
import { DRAWER_BOTTOM_HANDLE } from './recipes';

const drawerHandle = definePrototype({
  name: 'shadcn-drawer-handle',
  setup(def) {
    const handle = asDrawerHandle();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    // The other edges keep the grip of Base: a control that keys can move is not hidden.
    setupDrawerHandlePaint(def, handle, { bottom: false });
    def.rule({ when: () => true, style: tw('bg-muted') });
    def.rule({ when: (read) => read.get(handle.focusVisible), style: tw('ring-ring') });
    def.rule({
      when: (read) => read.get(handle.side) === 'bottom',
      style: tw('relative mx-[auto] mt-4 w-[100px] shrink-0 cursor-ns-resize'),
    });
    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(handle.side) === 'bottom',
        style: DRAWER_BOTTOM_HANDLE[profile],
      });
    }
    def.rule({
      when: (read) =>
        (read.get(style) === 'lyra' || read.get(style) === 'sera') &&
        read.get(handle.side) !== 'bottom',
      style: tw('rounded-none'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHandle;
