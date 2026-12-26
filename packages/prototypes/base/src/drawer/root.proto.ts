import type { RunHandle } from '@proto.ui/core';
import { defineAsHook, definePrototype, type DefHandle, type ExposeMethod } from '@proto.ui/core';
import { useOpenState } from '../tools';
import {
  createDrawerRootId,
  DRAWER_CONTEXT,
  DRAWER_FAMILY,
  requestDrawerOpen,
  type DrawerContextValue,
  type DrawerOpenFocusReason,
} from './shared';
import type { DrawerRootAsHookContract, DrawerRootExposes, DrawerRootProps } from './types';

function sameContext(a: DrawerContextValue, b: DrawerContextValue): boolean {
  return (
    a.rootId === b.rootId &&
    a.open === b.open &&
    a.contentAdmitted === b.contentAdmitted &&
    a.openFocusReason === b.openFocusReason &&
    a.returnFocusReason === b.returnFocusReason &&
    a.controlled === b.controlled &&
    a.disabled === b.disabled &&
    a.alert === b.alert &&
    a.a11yLabel === b.a11yLabel &&
    a.requestedOpen === b.requestedOpen &&
    a.requestReason === b.requestReason &&
    a.requestFocusReason === b.requestFocusReason &&
    a.requestVersion === b.requestVersion
  );
}

type RootCommands = {
  requestFromCommand: ExposeMethod<
    (action: string, reason: string, focusReason: 'programmatic' | 'keyboard' | 'pointer') => void
  >;
};

function setupDrawerRoot(def: DefHandle<DrawerRootProps, DrawerRootExposes & RootCommands>): void {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'root' });
  const rootId = createDrawerRootId();

  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    defaultOpen: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    a11yLabel: { type: 'string', empty: 'fallback' },
  });
  def.props.setDefaults({
    defaultOpen: false,
    disabled: false,
    a11yLabel: '',
  });

  def.context.provide(DRAWER_CONTEXT, {
    rootId,
    open: false,
    contentAdmitted: false,
    openFocusReason: null,
    returnFocusReason: null,
    controlled: false,
    disabled: false,
    alert: false,
    a11yLabel: '',
    requestedOpen: false,
    requestReason: null,
    requestFocusReason: null,
    requestVersion: 0,
  });

  const openState = useOpenState({
    exposeOpenMethodKey: 'openDrawer',
    requestOpen(run, nextOpen, reason) {
      const ctx = run.context.read(DRAWER_CONTEXT);
      if (ctx.disabled) return;
      requestDrawerOpen(run, nextOpen, reason, 'programmatic');
    },
  });
  const open = openState.getState?.('open');

  def.expose.event('openChange', { payload: 'json' });

  let lastRequestVersion = 0;

  let currentRun: RunHandle<DrawerRootProps> | null = null;
  let contentId: string | null = null;
  let generation = 0;
  let dead = false;
  const syncContext = (run: RunHandle<DrawerRootProps>) => {
    if (dead) return;
    currentRun = run;
    const current = run.context.read(DRAWER_CONTEXT);
    const controlled = run.props.isProvided('open');
    const nextOpen =
      !controlled && current.requestVersion > lastRequestVersion
        ? current.open
        : (open?.get() ?? false);
    const next: DrawerContextValue = {
      ...current,
      open: nextOpen,
      contentAdmitted: contentId !== null,
      controlled,
      disabled: !!run.props.get().disabled,
      alert: false,
      a11yLabel: run.props.get().a11yLabel ?? '',
    };
    if (sameContext(current, next)) return;
    run.context.update(DRAWER_CONTEXT, next);
  };

  def.expose.method('__admitContent', (instanceId) => {
    if (dead || !currentRun) throw new Error('[Drawer] Content admission requires a live Root.');
    if (contentId !== null && contentId !== instanceId)
      throw new Error('[Drawer] Only one live Content may be admitted by a Root.');
    if (contentId === instanceId) return generation;
    contentId = instanceId;
    const acceptedGeneration = ++generation;
    try {
      syncContext(currentRun);
    } catch (error) {
      if (!dead && contentId === instanceId && generation === acceptedGeneration) {
        contentId = null;
        generation++;
        try {
          if (currentRun) syncContext(currentRun);
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            '[Drawer] Admission publication and rollback failed.'
          );
        }
      }
      throw error;
    }
    if (dead || contentId !== instanceId || generation !== acceptedGeneration)
      throw new Error('[Drawer] Content admission was interrupted.');
    return acceptedGeneration;
  });
  def.expose.method('__releaseContent', (instanceId, leaseGeneration) => {
    if (dead || !currentRun || contentId !== instanceId || generation !== leaseGeneration) return;
    contentId = null;
    generation++;
    syncContext(currentRun);
  });
  def.expose.method('requestFromCommand', (action, reason, focusReason) => {
    if (dead || !currentRun) return;
    const focus: DrawerOpenFocusReason =
      focusReason === 'keyboard' || focusReason === 'pointer' ? focusReason : 'programmatic';
    const ctx = currentRun.context.read(DRAWER_CONTEXT);
    if (ctx.disabled) return;
    const nextOpen = action === 'toggle' ? !ctx.open : false;
    requestDrawerOpen(currentRun, nextOpen, reason, focus);
  });

  def.lifecycle.onBeforeDispose(() => {
    dead = true;
    contentId = null;
    generation++;
    currentRun = null;
  });

  def.context.subscribe(DRAWER_CONTEXT, (run, next) => {
    const current = run.context.read(DRAWER_CONTEXT);
    if (next.requestVersion > lastRequestVersion) {
      lastRequestVersion = next.requestVersion;
      if (!current.controlled) {
        open?.set(current.open, 'reason: drawer open request => uncontrolled sync');
      }
      run.expose.emit('openChange', {
        open: next.requestedOpen,
        reason: next.requestReason,
        focusReason: next.requestFocusReason,
      });
      return;
    }
    if (!current.controlled) {
      open?.set(current.open, 'reason: drawer context sync => open');
    }
  });

  def.lifecycle.onCreated(syncContext);

  def.props.watch(['open', 'disabled', 'a11yLabel'], syncContext);

  open?.watch((run, event) => {
    if (event.type !== 'next') return;
    syncContext(run);
  });
}

export const asDrawerRoot = defineAsHook<
  DrawerRootProps,
  DrawerRootExposes,
  DrawerRootAsHookContract
>({
  name: 'as-drawer-root',
  setup: setupDrawerRoot,
});

const drawerRoot = definePrototype({
  name: 'base-drawer-root',
  setup(def) {
    setupDrawerRoot(def);
  },
});

export default drawerRoot;
