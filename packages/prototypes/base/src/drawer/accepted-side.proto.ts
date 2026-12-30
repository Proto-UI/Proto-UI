import { defineAsHook, type AsHook } from '@proto.ui/core/authoring';
import { drawerHeaderSide } from './header.proto';
import { drawerSideValue } from './side-observation';
import type { DrawerAcceptedSideObservation, DrawerSide } from './types';

type DrawerDirection = { observation: DrawerAcceptedSideObservation };

// P-BASE-DRAWER-ACCEPTED-SIDE-OBSERVATION
export const asDrawerAcceptedSide: AsHook<DrawerDirection> = defineAsHook<DrawerDirection>({
  name: 'as-drawer-accepted-side',
  setup(def) {
    const side = drawerHeaderSide(def);
    const active = def.state.define<boolean>('directionActive', { initialize: () => true });
    const listeners = new Set<(value: DrawerSide | null) => void>();
    let current: DrawerSide | null = null;
    let created = false;
    // 原生和桥接安装都在拥有该句柄的 action 中读取方向。
    const sync = def.action('syncAcceptedSide', (run) => {
      created = true;
      const next = run.get(active) ? drawerSideValue(run.get(side)) : null;
      if (current === next) return;
      current = next;
      for (const listener of listeners) listener(next);
    });
    def.observe([side, active], sync);
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(def.action('attachDirection', (run) => run.set(active, true)));
    def.lifecycle.onUnmounted(def.action('detachDirection', (run) => run.set(active, false)));
    def.lifecycle.onBeforeDispose(def.action('disposeDirection', () => listeners.clear()));
    const observation: DrawerAcceptedSideObservation = Object.freeze({
      read: () => current,
      observe(listener: (value: DrawerSide | null) => void) {
        if (created) throw new Error('[as-drawer-accepted-side] observe requires setup.');
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    return { observation };
  },
});
