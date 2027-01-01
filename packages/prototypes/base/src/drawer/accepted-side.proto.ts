import { defineAsHook, type AsHook, type DerivedHandle } from '@proto.ui/core/authoring';
import { DRAWER_SIDE_CONTEXT } from './authoring';
import type { DrawerSide } from './types';

/** The edge of the Content around this part, or '' where its own Drawer has none that is shown. */
export const asDrawerAcceptedSide: AsHook<{ side: DerivedHandle<DrawerSide | ''> }> = defineAsHook({
  name: 'as-drawer-accepted-side',
  setup(def) {
    const content = def.context.consumeOptional(DRAWER_SIDE_CONTEXT);
    return {
      side: def.derive<DrawerSide | ''>('acceptedSide', (read) => {
        const facts = read.get(content);
        return facts.kind === 'some' ? facts.value.side : '';
      }),
    };
  },
});
