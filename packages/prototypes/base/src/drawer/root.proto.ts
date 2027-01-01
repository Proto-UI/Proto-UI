import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupOverlayRoot } from '../behaviors/overlay-root';
import { DRAWER_CONTEXT, DRAWER_FAMILY, DRAWER_SIDE_CONTEXT } from './authoring';
import type { DrawerSide } from './types';

export type DrawerRoot = { open: StateHandle<boolean> };

export const asDrawerRoot: AsHook<DrawerRoot> = defineAsHook<DrawerRoot>({
  name: 'as-drawer-root',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'root' });
    const root = setupOverlayRoot(def);
    def.expose.method('openDrawer', root.openByMethod);

    // C-DRAWER-CONTENT-ADMISSION-0001: `open` stays as asked while no Content can be shown.
    const contentId = def.state.define<string>('contentId', { initialize: () => '' });
    const admitted = def.state.define<boolean>('contentAdmitted', { initialize: () => false });
    const seekContent = def.action('seekContent', (run) => {
      const contents = run.anatomy.order.partsOf(DRAWER_FAMILY, 'content');
      const id = contents.length === 0 ? '' : contents.at(0).id();
      if (id === run.get(contentId)) return;
      run.set(contentId, id);
      run.set(admitted, false);
      if (contents.length > 0) contents.at(0).call('adopt');
    });
    def.lifecycle.onCreated(seekContent);
    def.anatomy.subscribeParts(DRAWER_FAMILY, 'content', seekContent);
    def.expose.method(
      'admit',
      def.action<[string, boolean], void>('admit', (run, id, next) => {
        // A second Content is a mistake, and does not speak for the first.
        if (id === run.get(contentId)) run.set(admitted, next);
      })
    );

    def.expose.action(
      'dismiss',
      def.action<[string], boolean>('dismiss', (run, reason) => {
        root.ask(run, false, reason, 'pointer');
        return true;
      })
    );

    def.context.provide(DRAWER_SIDE_CONTEXT, (): { side: DrawerSide | '' } => ({ side: '' }));
    def.context.provide(DRAWER_CONTEXT, (read) => ({
      open: read.get(root.open),
      contentAdmitted: read.get(admitted),
      disabled: read.get(root.disabled),
      a11yLabel: read.get(root.a11yLabel),
      requestReason: read.get(root.requestReason),
      focusReason: read.get(root.focusReason),
    }));
    return { open: root.open };
  },
});

const drawerRoot = definePrototype({
  name: 'base-drawer-root',
  setup() {
    asDrawerRoot();
    return (r) => r.slot();
  },
});

export default drawerRoot;
