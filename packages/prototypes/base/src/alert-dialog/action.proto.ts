import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { setupAlertDialogCommand } from './command';
import {
  ALERT_DIALOG_CONTEXT,
  ALERT_DIALOG_FAMILY,
  requestAlertDialogOpen,
  type AlertDialogOpenFocusReason,
} from './shared';
import type {
  AlertDialogActionAsHookContract,
  AlertDialogActionExposes,
  AlertDialogActionProps,
} from './types';

function setupAlertDialogAction(
  def: DefHandle<AlertDialogActionProps, AlertDialogActionExposes>
): void {
  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'action' });
  def.expose.event('action', { payload: 'json' });
  const command = setupAlertDialogCommand(def, 'alertDialog action');

  const readRootDisabled = (run: RunHandle<AlertDialogActionProps>): boolean => {
    try {
      return run.context.read(ALERT_DIALOG_CONTEXT).disabled;
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
      throw error;
    }
  };

  const sync = (run: RunHandle<AlertDialogActionProps>) => {
    command.syncDisabled(!!run.props.get().disabled || readRootDisabled(run));
  };

  def.context.subscribe(ALERT_DIALOG_CONTEXT, (run, next) => {
    command.syncDisabled(!!run.props.get().disabled || next.disabled);
  });

  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);

  def.props.watch(['disabled'], (run, next) => {
    command.syncDisabled(!!next.disabled || readRootDisabled(run));
  });

  def.event.on('press.commit', (run, ev) => {
    if (command.disabled.get()) return;
    const returnFocusReason: AlertDialogOpenFocusReason = ev?.key ? 'keyboard' : 'pointer';
    run.expose.emit('action', { reason: 'action.press' });
    requestAlertDialogOpen(run, false, 'action.press', returnFocusReason);
  });
}

export const asAlertDialogAction = defineAsHook<
  AlertDialogActionProps,
  AlertDialogActionExposes,
  AlertDialogActionAsHookContract
>({
  name: 'as-alert-dialog-action',
  setup: setupAlertDialogAction,
});

const alertDialogAction = definePrototype({
  name: 'base-alert-dialog-action',
  setup: setupAlertDialogAction,
});

export default alertDialogAction;
