import { defineHook, tw, type RunHandle } from '@proto.ui/core';
import { asScrollSurface } from '@proto.ui/hooks';
import { bindContentLayer } from '../dialog/content-layer';
import { asTransition } from '../tools';
import { setupDrawerSnap } from './snap';
import {
  DRAWER_CONTEXT,
  DRAWER_CONTENT_CONTEXT,
  DRAWER_PRESENTATION_CONTEXT,
  requestDrawerOpen,
} from './shared';
import type {
  DrawerContentAsHookContract,
  DrawerContentExposes,
  DrawerContentProps,
} from './types';

// Snap 提供同步准入、可用布局绑定和真实的拖动状态。只发布已接纳的方向。
export const useDrawerLayout = defineHook<
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentAsHookContract
>({
  name: 'useDrawerLayout',
  setup(def) {
    const transition = asTransition();
    const side = def.state.enum('drawerSide', 'bottom', {
      options: ['top', 'right', 'bottom', 'left'],
    });
    const sizing = setupDrawerSnap(def, side, () => reconcile());
    transition.isPresent.watch((_run, event) => {
      if (event.type === 'next' && !event.next) sizing.settleDismissal();
    });
    transition.transitionState.watch((_run, event) => {
      if (event.type === 'next' && event.next === 'entered') sizing.settleDismissal();
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(transition.transitionState).eq('entered'),
          w.state(sizing.dragging).eq(false),
          w.state(sizing.settleLayout).eq(true),
          w.meta('preference.reducedMotion').eq('no-preference')
        ),
      intent: (i) =>
        i.feedback.style.use(
          tw('transition-[translate,width,height] duration-380 ease-[cubic-bezier(0.32,0.72,0,1)]')
        ),
    });
    def.context.provide(DRAWER_PRESENTATION_CONTEXT, { rootId: '', side: '' });
    const admitted = () => sizing.hasAccepted() && sizing.admitted.get();
    const publishSide = (run: RunHandle<DrawerContentProps>) => {
      const root = run.context.tryReadAncestor(DRAWER_CONTEXT);
      if (!root) return;
      run.context.update(DRAWER_PRESENTATION_CONTEXT, {
        rootId: root.rootId,
        side: admitted() ? side.get() : '',
      });
    };
    def.context.subscribe(DRAWER_CONTENT_CONTEXT, publishSide);
    def.lifecycle.onCreated(publishSide);
    def.lifecycle.onMounted(publishSide);
    asScrollSurface<DrawerContentProps>().configure({ axes: 'vertical', projection: 'system' });
    const open = def.state.bool('open', false);
    def.expose.state('open', open);
    const reconcile = bindContentLayer(def, open, transition, {
      context: DRAWER_CONTEXT,
      layerRole: 'drawer-content',
      layout: sizing.layout,
      active: (owner) => owner.open && owner.contentAdmitted && admitted(),
      dismiss: (run, reason, source, id) => requestDrawerOpen(run, false, reason, source, id),
    });
  },
});
