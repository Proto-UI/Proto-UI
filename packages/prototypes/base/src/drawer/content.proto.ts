import { defineAsHook, definePrototype, tw, type AsHook } from '@proto.ui/core/authoring';
import { setupContentAccessibility } from '../dialog/content-accessibility';
import { DRAWER_FAMILY } from './authoring';
import { useDrawerLayout } from './content-layout';
import { createDrawerPartId, drawerOwner as DRAWER_CONTEXT } from './shared';
import { observeDrawerSide } from './side-observation';
import type { DrawerContentHandles } from './types';

export const asDrawerContent: AsHook<DrawerContentHandles> = defineAsHook<DrawerContentHandles>({
  name: 'as-drawer-content',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'content' });
    def.props.define({ side: { type: 'string', default: 'bottom', empty: 'fallback' } });
    setupContentAccessibility(
      def,
      DRAWER_FAMILY,
      def.context.consumeOptional(DRAWER_CONTEXT),
      (id) => createDrawerPartId(id, 'content'),
      '[base-drawer-content] Alert Drawer requires a Drawer Description containing its primary message.'
    );
    def.rule({ when: () => true, style: tw('fixed min-w-0 min-h-0 content-start wrap-anywhere') });
    const layout = useDrawerLayout();
    const side = layout.getState?.('drawerSide');
    const open = layout.getState?.('open');
    const snapPoint = layout.getState?.('snapPoint');
    const dragging = layout.getState?.('dragging');
    const dragProgress = layout.getState?.('dragProgress');
    const offsetPercentage = layout.getState?.('offsetPercentage');
    const extentValid = layout.getState?.('extentValid');
    const asTransition = layout.getAsHookHandle?.('asTransition');
    if (
      !side ||
      !open ||
      !snapPoint ||
      !dragging ||
      !dragProgress ||
      !offsetPercentage ||
      !extentValid ||
      !asTransition
    )
      throw new Error('[as-drawer-content] missing layout handles.');
    return {
      acceptedSide: observeDrawerSide(side),
      stateHandles: { open, snapPoint, dragging, dragProgress, offsetPercentage, extentValid },
      asTransition,
    };
  },
});

export default definePrototype({
  name: 'base-drawer-content',
  setup() {
    asDrawerContent();
    return (r) => r.slot();
  },
});
