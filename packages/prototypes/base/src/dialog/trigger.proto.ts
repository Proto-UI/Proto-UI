import { asAccessible } from '@proto.ui/hooks';
import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { setupDialogCommand } from './command';
import {
  createDialogPartId,
  DIALOG_CONTEXT,
  DIALOG_FAMILY,
  requestDialogOpen,
  type DialogContextValue,
  type DialogOpenFocusReason,
} from './shared';
import type {
  DialogTriggerAsHookContract,
  DialogTriggerExposes,
  DialogTriggerProps,
} from './types';

function setupDialogTrigger(def: DefHandle<DialogTriggerProps, DialogTriggerExposes>): void {
  const accessible = asAccessible();
  // P-BASE-DIALOG-TRIGGER-COMMAND, P-BASE-DIALOG-TRIGGER-NO-BUTTON-DEPENDENCY
  def.anatomy.claim(DIALOG_FAMILY, { role: 'trigger' });
  const command = setupDialogCommand(def, 'dialog trigger');
  const expanded = def.state.bool('dialogExpanded', false);
  const hasPopup = def.state.string('dialogHasPopup', 'dialog');
  const controls = def.state.string('dialogContentId', '');
  // P-BASE-DIALOG-TRIGGER-A11Y
  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });

  const readDialogContext = (run: RunHandle<DialogTriggerProps>): DialogContextValue | null => {
    try {
      return run.context.read(DIALOG_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };

  const syncDialogFacts = (ctx: DialogContextValue) => {
    expanded.set(ctx.open, 'reason: dialog trigger expanded sync');
    controls.set(createDialogPartId(ctx.rootId, 'content'), 'reason: dialog trigger controls sync');
  };

  const sync = (run: RunHandle<DialogTriggerProps>) => {
    const ctx = readDialogContext(run);
    command.syncDisabled(!!run.props.get().disabled || !!ctx?.disabled);
    if (ctx) {
      syncDialogFacts(ctx);
    } else {
      expanded.set(false, 'reason: dialog trigger disconnected expanded reset');
      controls.set('', 'reason: dialog trigger disconnected controls reset');
    }
  };

  def.context.subscribe(DIALOG_CONTEXT, (run, next) => {
    // P-BASE-DIALOG-TRIGGER-DISABLED, P-BASE-DIALOG-TRIGGER-A11Y
    command.syncDisabled(!!run.props.get().disabled || next.disabled);
    syncDialogFacts(next);
  });

  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);

  def.props.watch(['disabled'], (run, next) => {
    command.syncDisabled(!!next.disabled || !!readDialogContext(run)?.disabled);
  });

  def.event.on('press.commit', (run, ev) => {
    // P-BASE-DIALOG-TRIGGER-REQUEST, P-BASE-DIALOG-TRIGGER-DISABLED
    const ctx = readDialogContext(run);
    if (!ctx || command.disabled.get()) return;
    const openFocusReason: DialogOpenFocusReason = ev?.key ? 'keyboard' : 'pointer';
    requestDialogOpen(run, !ctx.open, 'trigger.press', openFocusReason);
  });
}

// P-BASE-DIALOG-TRIGGER-AUTHORING-ENTRIES
export const asDialogTrigger = defineAsHook<
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogTriggerAsHookContract
>({
  name: 'as-dialog-trigger',
  setup: setupDialogTrigger,
});

const dialogTrigger = definePrototype({
  name: 'base-dialog-trigger',
  setup: setupDialogTrigger,
});

export default dialogTrigger;
