import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { drawerHeaderSide } from './header.proto';

type DrawerDirection = {
  acceptedSide: StateHandle<string>;
  observeSide(listener: (side: string) => void): () => void;
};

// P-BASE-DRAWER-ACCEPTED-SIDE-OBSERVATION
export const asDrawerAcceptedSide: AsHook<DrawerDirection> = defineAsHook<DrawerDirection>({
  name: 'as-drawer-accepted-side',
  setup(def) {
    const side = drawerHeaderSide(def);
    const active = def.state.define<boolean>('directionActive', { initialize: () => true });
    const acceptedSide = def.state.define<string>('acceptedSide', {
      initialize: (read) => read.get(side),
    });
    // 两个祖先 Context 随逻辑父级变化重新绑定，视图分离期间不发布方向。
    def.observe(
      [side, active],
      def.action('syncAcceptedSide', (run) => {
        run.set(acceptedSide, run.get(active) ? run.get(side) : '');
      })
    );
    def.lifecycle.onMounted(def.action('attachDirection', (run) => run.set(active, true)));
    def.lifecycle.onUnmounted(def.action('detachDirection', (run) => run.set(active, false)));
    // 原生句柄只能在所属 action 中读取。观察者随实例一起释放。
    const observeSide = (listener: (side: string) => void) => {
      let subscribed = true;
      const publish = def.action('publishAcceptedSide', (run) => {
        if (subscribed) listener(run.get(acceptedSide));
      });
      def.lifecycle.onCreated(publish);
      def.observe(acceptedSide, publish);
      return () => {
        subscribed = false;
      };
    };
    return { acceptedSide, observeSide };
  },
});

export default definePrototype({
  name: 'base-drawer-accepted-side',
  setup(def) {
    const direction = asDrawerAcceptedSide();
    def.expose.state('acceptedSide', direction.acceptedSide);
    return (r) => r.slot();
  },
});
