import {
  defineAsHook,
  defineHook,
  definePrototype,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asAccessible, asFocusable } from '@proto.ui/hooks';
import {
  createTooltipInteraction,
  TOOLTIP_CONTEXT,
  TOOLTIP_FAMILY,
  type TooltipContextValue,
} from './shared';
import type {
  TooltipTriggerAsHookContract,
  TooltipTriggerExposes,
  TooltipTriggerProps,
} from './types';

function setupTooltipIntent(
  def: Omit<DefHandle<TooltipTriggerProps>, 'expose'>,
  ownsFocus = false
) {
  const accessible = asAccessible();
  def.anatomy.claim(TOOLTIP_FAMILY, { role: 'trigger' });
  def.props.define({ disabled: { type: 'boolean', empty: 'fallback' } });
  if (ownsFocus) def.props.setDefaults({ disabled: false });

  const disabled = def.state.bool('disabled', false);
  const hovered = def.state.bool('hovered', false);
  const descriptionKey = def.state.string('tooltipContentRelationshipKey', '');
  const focusable = asFocusable<TooltipTriggerProps>();
  if (ownsFocus) focusable.configure({ disabled: false });
  const focused = focusable.focused;
  const focusVisible = focusable.focusVisible;

  accessible.relation('describedBy', {
    target: { kind: 'part', family: TOOLTIP_FAMILY, role: 'content', key: descriptionKey },
    mode: 'append',
  });

  const interaction = createTooltipInteraction('trigger');
  let interactionMounted = false;
  let pendingFocused: boolean | null = null;
  let disposed = false;

  const syncContext = (run: RunHandle<TooltipTriggerProps>, ctx: TooltipContextValue) => {
    const nextDisabled = !!run.props.get().disabled || ctx.disabled;
    disabled.set(nextDisabled, 'reason: tooltip trigger disabled sync');
    if (nextDisabled) pendingFocused = null;
    if (ownsFocus) focusable.setDisabled(nextDisabled);
    const contentPresent = run.anatomy.partsOf(TOOLTIP_FAMILY, 'content').length > 0;
    descriptionKey.set(
      ctx.open && contentPresent ? 'content' : '',
      'reason: tooltip trigger describedBy sync'
    );
    if (!nextDisabled) return;
    hovered.set(false, 'reason: tooltip trigger disabled');
    if (!ctx.triggerHovered && !ctx.triggerFocused) return;
    interaction.update(
      run,
      { triggerHovered: false, triggerFocused: false },
      'trigger.pointerleave'
    );
  };

  def.context.subscribe(TOOLTIP_CONTEXT, (run, next) => syncContext(run, next));
  def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'content', (run) => {
    try {
      syncContext(run, run.context.read(TOOLTIP_CONTEXT));
    } catch (error) {
      if ((error as { code?: string })?.code !== 'CONTEXT_DISCONNECTED') throw error;
    }
  });
  def.props.watch(['disabled'], (run) => syncContext(run, run.context.read(TOOLTIP_CONTEXT)));
  def.lifecycle.onCreated((run) => syncContext(run, run.context.read(TOOLTIP_CONTEXT)));
  def.lifecycle.onMounted((run) => {
    if (disposed) return;
    interaction.mount(run);
    interactionMounted = true;
    syncContext(run, run.context.read(TOOLTIP_CONTEXT));
    // C-AS-FOCUSABLE-0001-G can fulfill pending focus before this author callback.
    // Consume only observed next events, never an old retained focused.get().
    const observed = pendingFocused;
    pendingFocused = null;
    if (observed !== null && !disabled.get()) {
      interaction.update(
        run,
        { triggerFocused: observed },
        observed ? 'trigger.focus' : 'trigger.blur'
      );
    }
  });

  const releaseTriggerInteraction = () => {
    interactionMounted = false;
    pendingFocused = null;
    hovered.set(false, 'reason: tooltip trigger unmounted');
    interaction.release();
  };
  def.lifecycle.onUnmounted(releaseTriggerInteraction);
  def.lifecycle.onBeforeDispose(() => {
    disposed = true;
    releaseTriggerInteraction();
  });

  def.event.on('pointer.enter', (run) => {
    if (disabled.get()) return;
    hovered.set(true, 'reason: tooltip trigger pointer.enter');
    interaction.update(run, { triggerHovered: true }, 'trigger.pointerenter');
  });
  def.event.on('pointer.leave', (run) => {
    hovered.set(false, 'reason: tooltip trigger pointer.leave');
    interaction.update(run, { triggerHovered: false }, 'trigger.pointerleave');
  });

  focused.watch((run, event) => {
    if (event.type !== 'next' || disposed) return;
    if (disabled.get()) {
      pendingFocused = null;
      return;
    }
    if (!interactionMounted) {
      pendingFocused = event.next;
      return;
    }
    interaction.update(
      run,
      { triggerFocused: event.next },
      event.next ? 'trigger.focus' : 'trigger.blur'
    );
  });
  return { disabled, hovered, focused, focusVisible, focusable };
}

function setupTooltipTrigger(def: DefHandle<TooltipTriggerProps, TooltipTriggerExposes>): void {
  const { disabled, hovered, focused, focusVisible, focusable } = setupTooltipIntent(def, true);
  def.expose.state('disabled', disabled);
  def.expose.state('hovered', hovered);
  def.expose.state('focused', focused);
  def.expose.state('focusVisible', focusVisible);
  def.expose.method('focusSelf', (options) => {
    if (!disabled.get()) focusable.focusSelf(options);
  });
}

/**
 * Same-node Tooltip participation for an existing focusable command, such as asButton.
 * The command owns focus configuration, activation, role, name and outward exposes.
 * Tooltip only observes its focus and pointer intent and appends its description.
 */
export const useTooltipTrigger = defineHook<TooltipTriggerProps, {}>({
  name: 'useTooltipTrigger',
  setup(def) {
    setupTooltipIntent(def);
  },
});

export const asTooltipTrigger = defineAsHook<
  TooltipTriggerProps,
  TooltipTriggerExposes,
  TooltipTriggerAsHookContract
>({ name: 'as-tooltip-trigger', setup: setupTooltipTrigger });

const tooltipTrigger = definePrototype<TooltipTriggerProps, TooltipTriggerExposes>({
  name: 'base-tooltip-trigger',
  setup: setupTooltipTrigger,
});

export default tooltipTrigger;
