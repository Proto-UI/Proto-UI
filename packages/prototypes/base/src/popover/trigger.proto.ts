import { asAccessible } from '@proto.ui/hooks';
import { defineAsHook, definePrototype, type DefHandle, type RunHandle } from '@proto.ui/core';
import { setupPopoverCommand } from './command';
import {
  createPopoverPartId,
  POPOVER_CONTEXT,
  POPOVER_FAMILY,
  requestPopoverOpen,
  type PopoverContextValue,
  type PopoverOpenFocusReason,
} from './shared';
import type {
  PopoverTriggerAsHookContract,
  PopoverTriggerExposes,
  PopoverTriggerProps,
} from './types';

function setupPopoverTrigger(def: DefHandle<PopoverTriggerProps, PopoverTriggerExposes>): void {
  const accessible = asAccessible();

  def.anatomy.claim(POPOVER_FAMILY, { role: 'trigger' });
  const command = setupPopoverCommand(def, 'popover trigger');
  const expanded = def.state.bool('popoverExpanded', false);
  const hasPopup = def.state.string('popoverHasPopup', 'dialog');
  const controls = def.state.string('popoverContentId', '');

  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });

  const readPopoverContext = (run: RunHandle<PopoverTriggerProps>): PopoverContextValue | null => {
    try {
      return run.context.read(POPOVER_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };

  const syncPopoverFacts = (ctx: PopoverContextValue) => {
    expanded.set(ctx.open, 'reason: popover trigger expanded sync');
    controls.set(
      createPopoverPartId(ctx.rootId, 'content'),
      'reason: popover trigger controls sync'
    );
  };

  const sync = (run: RunHandle<PopoverTriggerProps>) => {
    const ctx = readPopoverContext(run);
    command.syncDisabled(!!run.props.get().disabled || !!ctx?.disabled);
    if (ctx) {
      syncPopoverFacts(ctx);
    } else {
      expanded.set(false, 'reason: popover trigger disconnected expanded reset');
      controls.set('', 'reason: popover trigger disconnected controls reset');
    }
  };

  def.context.subscribe(POPOVER_CONTEXT, (run, next) => {
    command.syncDisabled(!!run.props.get().disabled || next.disabled);
    syncPopoverFacts(next);
  });

  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);

  def.props.watch(['disabled'], (run, next) => {
    command.syncDisabled(!!next.disabled || !!readPopoverContext(run)?.disabled);
  });

  def.event.on('press.commit', (run, ev) => {
    const ctx = readPopoverContext(run);
    if (!ctx || command.disabled.get()) return;
    const openFocusReason: PopoverOpenFocusReason = ev?.key ? 'keyboard' : 'pointer';
    requestPopoverOpen(run, !ctx.open, 'trigger.press', openFocusReason);
  });
}

export const asPopoverTrigger = defineAsHook<
  PopoverTriggerProps,
  PopoverTriggerExposes,
  PopoverTriggerAsHookContract
>({
  name: 'as-popover-trigger',
  setup: setupPopoverTrigger,
});

const popoverTrigger = definePrototype({
  name: 'base-popover-trigger',
  setup: setupPopoverTrigger,
});

export default popoverTrigger;
