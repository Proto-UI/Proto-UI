import {
  defineAsHook,
  definePrototype,
  type DefHandle,
  type RunHandle,
  type ExposeMethod,
} from '@proto.ui/core';
import { useOpenState } from '../tools';
import {
  createAlertDialogRootId,
  ALERT_DIALOG_CONTEXT,
  ALERT_DIALOG_FAMILY,
  requestAlertDialogOpen,
  type AlertDialogContextValue,
} from './shared';
import type {
  AlertDialogRootAsHookContract,
  AlertDialogRootExposes,
  AlertDialogRootProps,
} from './types';

function sameContext(a: AlertDialogContextValue, b: AlertDialogContextValue): boolean {
  return (
    a.rootId === b.rootId &&
    a.open === b.open &&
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
    (open: boolean, reason: string, source: 'pointer' | 'keyboard') => void
  >;
};

function setupAlertDialogRoot(
  def: DefHandle<AlertDialogRootProps, AlertDialogRootExposes & RootCommands>
): void {
  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'root' });
  const rootId = createAlertDialogRootId();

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

  def.context.provide(ALERT_DIALOG_CONTEXT, {
    rootId,
    open: false,
    openFocusReason: null,
    returnFocusReason: null,
    controlled: false,
    disabled: false,
    alert: true,
    a11yLabel: '',
    requestedOpen: false,
    requestReason: null,
    requestFocusReason: null,
    requestVersion: 0,
  });

  const openState = useOpenState({
    exposeOpenMethodKey: 'openAlertDialog',
    requestOpen(run, nextOpen, reason) {
      const ctx = run.context.read(ALERT_DIALOG_CONTEXT);
      if (ctx.disabled) return;
      requestAlertDialogOpen(run, nextOpen, reason, 'programmatic');
    },
  });
  const open = openState.getState?.('open');

  def.expose.event('openChange', { payload: 'json' });

  let mounted: RunHandle<AlertDialogRootProps> | null = null;
  def.lifecycle.onMounted((run) => {
    mounted = run;
  });
  def.lifecycle.onUnmounted(() => {
    mounted = null;
  });
  def.lifecycle.onBeforeDispose(() => {
    mounted = null;
  });
  def.expose.method('requestFromCommand', (next, reason, source) => {
    if (!mounted || mounted.context.read(ALERT_DIALOG_CONTEXT).disabled) return;
    requestAlertDialogOpen(mounted, next, reason, source);
  });

  let lastRequestVersion = 0;

  const syncContext = (run: any) => {
    const current: AlertDialogContextValue = run.context.read(ALERT_DIALOG_CONTEXT);
    const controlled = run.props.isProvided('open');
    const nextOpen =
      !controlled && current.requestVersion > lastRequestVersion
        ? current.open
        : (open?.get() ?? false);
    const next: AlertDialogContextValue = {
      ...current,
      open: nextOpen,
      controlled,
      disabled: !!run.props.get().disabled,
      alert: true,
      a11yLabel: run.props.get().a11yLabel ?? '',
    };
    if (sameContext(current, next)) return;
    run.context.update(ALERT_DIALOG_CONTEXT, next);
  };

  def.context.subscribe(ALERT_DIALOG_CONTEXT, (run, next) => {
    const current: AlertDialogContextValue = run.context.read(ALERT_DIALOG_CONTEXT);
    if (next.requestVersion > lastRequestVersion) {
      lastRequestVersion = next.requestVersion;
      if (!current.controlled) {
        open?.set(current.open, 'reason: alertDialog open request => uncontrolled sync');
      }
      run.expose.emit('openChange', {
        open: next.requestedOpen,
        reason: next.requestReason,
        focusReason: next.requestFocusReason,
      });
      return;
    }
    if (!current.controlled) {
      open?.set(current.open, 'reason: alertDialog context sync => open');
    }
  });

  def.lifecycle.onCreated(syncContext);

  def.props.watch(['open', 'disabled', 'a11yLabel'], syncContext);

  open?.watch((run, event) => {
    if (event.type !== 'next') return;
    syncContext(run);
  });
}

export const asAlertDialogRoot = defineAsHook<
  AlertDialogRootProps,
  AlertDialogRootExposes,
  AlertDialogRootAsHookContract
>({
  name: 'as-alert-dialog-root',
  setup: setupAlertDialogRoot,
});

const alertDialogRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-alert-dialog-root',
  setup(def) {
    setupAlertDialogRoot(def);
  },
});

export default alertDialogRoot;
