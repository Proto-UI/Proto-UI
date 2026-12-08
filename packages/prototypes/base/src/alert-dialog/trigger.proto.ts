import { asAccessible } from '@proto.ui/hooks';
import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { setupAlertDialogCommand } from './command';
import {
  createAlertDialogPartId,
  ALERT_DIALOG_CONTEXT,
  ALERT_DIALOG_FAMILY,
  requestAlertDialogOpen,
  type AlertDialogContextValue,
  type AlertDialogOpenFocusReason,
} from './shared';
import type {
  AlertDialogTriggerAsHookContract,
  AlertDialogTriggerExposes,
  AlertDialogTriggerProps,
} from './types';

function setupAlertDialogTrigger(
  def: DefHandle<AlertDialogTriggerProps, AlertDialogTriggerExposes>
): void {
  const accessible = asAccessible();

  def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'trigger' });
  const command = setupAlertDialogCommand(def, 'alertDialog trigger');
  const expanded = def.state.bool('alertDialogExpanded', false);
  const hasPopup = def.state.string('alertDialogHasPopup', 'dialog');
  const controls = def.state.string('alertDialogContentId', '');

  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });

  const readAlertDialogContext = (
    run: RunHandle<AlertDialogTriggerProps>
  ): AlertDialogContextValue | null => {
    try {
      return run.context.read(ALERT_DIALOG_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };

  const syncAlertDialogFacts = (ctx: AlertDialogContextValue) => {
    expanded.set(ctx.open, 'reason: alertDialog trigger expanded sync');
    controls.set(
      createAlertDialogPartId(ctx.rootId, 'content'),
      'reason: alertDialog trigger controls sync'
    );
  };

  const sync = (run: RunHandle<AlertDialogTriggerProps>) => {
    const ctx = readAlertDialogContext(run);
    command.syncDisabled(!!run.props.get().disabled || !!ctx?.disabled);
    if (ctx) {
      syncAlertDialogFacts(ctx);
    } else {
      expanded.set(false, 'reason: alertDialog trigger disconnected expanded reset');
      controls.set('', 'reason: alertDialog trigger disconnected controls reset');
    }
  };

  def.context.subscribe(ALERT_DIALOG_CONTEXT, (run, next) => {
    command.syncDisabled(!!run.props.get().disabled || next.disabled);
    syncAlertDialogFacts(next);
  });

  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);

  def.props.watch(['disabled'], (run, next) => {
    command.syncDisabled(!!next.disabled || !!readAlertDialogContext(run)?.disabled);
  });

  def.event.on('press.commit', (run, ev) => {
    const ctx = readAlertDialogContext(run);
    if (!ctx || command.disabled.get()) return;
    const openFocusReason: AlertDialogOpenFocusReason = ev?.key ? 'keyboard' : 'pointer';
    requestAlertDialogOpen(run, !ctx.open, 'trigger.press', openFocusReason);
  });
}

export const asAlertDialogTrigger = defineAsHook<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes,
  AlertDialogTriggerAsHookContract
>({
  name: 'as-alert-dialog-trigger',
  setup: setupAlertDialogTrigger,
});

const alertDialogTrigger = definePrototype({
  name: 'base-alert-dialog-trigger',
  setup: setupAlertDialogTrigger,
});

export default alertDialogTrigger;
