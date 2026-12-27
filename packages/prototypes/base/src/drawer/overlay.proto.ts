import type { RunHandle } from '@proto.ui/core';
import { defineAsHook, definePrototype, tw, type DefHandle } from '@proto.ui/core';
import { asHitParticipation, asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../tools';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './shared';
import type {
  DrawerMaskAsHookContract,
  DrawerMaskExposes,
  DrawerMaskHandles,
  DrawerMaskProps,
} from './types';

function projectDrawerMaskHandle(
  result: import('@proto.ui/core').AsHookResult<DrawerMaskProps, DrawerMaskAsHookContract>
): DrawerMaskHandles {
  // C-AS-HOOK-0009-E, C-AS-HOOK-0009-F: selectively re-export Transition's
  // stable child handle without flattening its state into Drawer Mask.
  const open = result.getState?.('open');
  const asTransition = result.getAsHookHandle?.('asTransition');
  if (!open || !asTransition) {
    throw new Error('[as-drawer-mask] missing captured Drawer or Transition handles.');
  }
  return { stateHandles: { open }, asTransition };
}

function setupDrawerMask(def: DefHandle<DrawerMaskProps, DrawerMaskExposes>): void {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'mask' });

  def.props.define({
    passthrough: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({
    passthrough: false,
  });

  const overlay = asOverlay<DrawerMaskProps>();
  overlay.configure({
    closeOnEscape: false,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    portal: true,
    modal: true,
    layerRole: 'drawer-mask',
  });

  const hitParticipation = asHitParticipation({
    debugLabel: 'drawer-mask',
    meta: {
      overlayKind: 'drawer-mask',
    },
  });

  const transition = asTransition();
  // A backdrop press must not steal native focus after Content synchronously
  // restores Trigger. Presence includes leaving; dismissal still belongs to Content.
  def.event.on('pointer.down', (run, event) => {
    if (!transition.isPresent.get() || run.props.get().passthrough) return;
    event.control.requestDefaultActionPrevention({
      reason: 'drawer.mask.preserve-focus',
      source: 'base-drawer-mask',
    });
  });
  const open = def.state.bool('open', false);

  let hitRegionDispose: ReturnType<typeof hitParticipation.registerSelfRegion> | null = null;
  let hitSyncDisposed = false;

  const syncHitParticipation = (run: RunHandle<DrawerMaskProps>) => {
    if (hitSyncDisposed) return;

    hitRegionDispose?.();
    hitRegionDispose = null;

    hitRegionDispose = hitParticipation.registerSelfRegion({
      role: 'mask',
      mode: run.props.get().passthrough ? 'passthrough' : 'participating',
      meta: {
        overlayKind: 'drawer-mask',
      },
    });
  };

  const updateOpen = (nextOpen: boolean, reason?: string) => {
    open.set(nextOpen, reason ?? 'reason: drawer mask sync => open');
    if (nextOpen) {
      overlay.openOverlay(reason ?? 'drawer.open');
    } else {
      overlay.close(reason ?? 'drawer.close');
    }
  };

  def.context.subscribe(DRAWER_CONTEXT, (_run, next) => {
    updateOpen(next.open && next.contentAdmitted, 'reason: drawer context sync => mask open');
  });

  def.props.watch(['passthrough'], (run) => {
    syncHitParticipation(run);
  });

  const syncOpenFromContext = (run: RunHandle<DrawerMaskProps>, reason: string) => {
    try {
      const ctx = run.context.read(DRAWER_CONTEXT);
      updateOpen(ctx.open && ctx.contentAdmitted, reason);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') {
        updateOpen(false, reason);
        return;
      }
      throw error;
    }
  };

  def.lifecycle.onCreated((run) => {
    syncOpenFromContext(run, 'reason: lifecycle.onCreated => drawer mask open sync');
  });

  // C-LIFECYCLE-0002-I: bind presence after onCreated has synced initial open
  // from DRAWER_CONTEXT so initially open transitions do not receive a spurious
  // initial leave() before opening.
  overlay.bindPresence({
    enter: transition.controls.enter,
    leave: transition.controls.leave,
    present: transition.isPresent,
  });

  def.lifecycle.onMounted((run) => {
    hitSyncDisposed = false;
    syncHitParticipation(run);
    syncOpenFromContext(run, 'reason: lifecycle.onMounted => drawer mask open sync');
  });

  def.lifecycle.onUpdated((run) => {
    syncOpenFromContext(run, 'reason: lifecycle.onUpdated => drawer mask open sync');
  });

  def.lifecycle.onUnmounted(() => {
    hitSyncDisposed = true;
    hitRegionDispose?.();
    hitRegionDispose = null;
  });

  def.rule({
    when: (w) => w.state(transition.isPresent).eq(false),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}

export const asDrawerMask = defineAsHook<
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerMaskAsHookContract,
  DrawerMaskHandles
>({
  name: 'as-drawer-mask',
  setup: setupDrawerMask,
  projectHandle: projectDrawerMaskHandle,
});

const drawerMask = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-drawer-mask',
  setup(def) {
    setupDrawerMask(def);
    def.feedback.style.use(tw('fixed inset-0'));
  },
});

export default drawerMask;
