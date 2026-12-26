import { asAccessible, asFocusable } from '@proto.ui/hooks';
import type { TooltipTriggerProps } from './types';
import { defineHook, type AnatomyFamily, type DefHandle, type RunHandle } from '@proto.ui/core';
import type { ContextKey, PropsBaseType } from '@proto.ui/types';
import {
  TOOLTIP_CONTEXT as TOOLTIP_CONTEXT_AUTHORING,
  TOOLTIP_FAMILY as TOOLTIP_FAMILY_AUTHORING,
  TOOLTIP_GROUP_CONTEXT as TOOLTIP_GROUP_CONTEXT_AUTHORING,
  type TooltipInteractionPart,
  type TooltipInteractionReason,
} from './authoring';

export type { TooltipInteractionPart, TooltipInteractionReason } from './authoring';

export type TooltipContextValue = {
  rootId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  openDelay: number;
  closeDelay: number;
  triggerHovered: boolean;
  triggerFocused: boolean;
  contentHovered: boolean;
  groupHandoff: boolean;
  triggerInteractionOwner?: number | string | null;
  contentInteractionOwner?: number | string | null;
  interactionReason: TooltipInteractionReason | null;
  interactionVersion: number;
  requestedOpen: boolean;
  requestReason: string | null;
  requestVersion: number;
};

export type TooltipGroupContextValue = {
  openDelay: number;
  closeDelay: number;
  skipDelay: number;
  warm: boolean;
  activeTooltipId: string | null;
  requestTooltipId: string | null;
  requestOpen: boolean;
  requestReason: string | null;
  requestVersion: number;
};

let nextTooltipRootId = 0;
let nextTooltipInteractionId = 0;

export function createTooltipRootId(): string {
  nextTooltipRootId += 1;
  return `pui-tooltip-${nextTooltipRootId}`;
}

export type TooltipReleaseInteraction = (
  part: TooltipInteractionPart,
  contributionId: number | string
) => boolean;

export function deriveTooltipInteractionOpen(ctx: TooltipContextValue): boolean {
  return ctx.triggerHovered || ctx.triggerFocused || ctx.contentHovered;
}

export function updateTooltipInteraction<P extends PropsBaseType>(
  run: RunHandle<P>,
  patch: Partial<Pick<TooltipContextValue, 'triggerHovered' | 'triggerFocused' | 'contentHovered'>>,
  reason: TooltipInteractionReason,
  role?: TooltipInteractionPart,
  owner?: number | string
): boolean {
  try {
    run.context.update(
      TOOLTIP_CONTEXT,
      (prev): TooltipContextValue => ({
        ...prev,
        ...patch,
        ...(role === 'trigger' ? { triggerInteractionOwner: owner ?? null } : {}),
        ...(role === 'content' ? { contentInteractionOwner: owner ?? null } : {}),
        interactionReason: reason,
        interactionVersion: prev.interactionVersion + 1,
      })
    );
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

/** Borrow the current Root's cleanup operation before the part leaves its domain. */
export function createTooltipInteraction(role: TooltipInteractionPart) {
  let owner: number | null = null;
  let releaseOwner: TooltipReleaseInteraction | null = null;
  return {
    mount(run: RunHandle<any>) {
      if (owner !== null) this.release();
      const release = run.anatomy
        .partsOf(TOOLTIP_FAMILY, 'root')[0]
        ?.getExpose('__releaseInteraction');
      owner = ++nextTooltipInteractionId;
      releaseOwner = typeof release === 'function' ? (release as TooltipReleaseInteraction) : null;
    },
    update(
      run: RunHandle<any>,
      patch: Partial<
        Pick<TooltipContextValue, 'triggerHovered' | 'triggerFocused' | 'contentHovered'>
      >,
      reason: TooltipInteractionReason
    ) {
      if (owner === null) this.mount(run);
      let current: TooltipContextValue;
      try {
        current = run.context.read(TOOLTIP_CONTEXT);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return;
        throw error;
      }
      const recordedOwner =
        role === 'trigger' ? current.triggerInteractionOwner : current.contentInteractionOwner;
      if (recordedOwner != null && recordedOwner !== owner && !Object.values(patch).some(Boolean))
        return;
      updateTooltipInteraction(run, patch, reason, role, owner ?? undefined);
    },
    release() {
      const previousOwner = owner;
      const release = releaseOwner;
      owner = null;
      releaseOwner = null;
      if (previousOwner !== null) release?.(role, previousOwner);
    },
  };
}

export function requestTooltipOpen<P extends PropsBaseType>(
  run: RunHandle<P>,
  nextOpen: boolean,
  reason: string
): boolean {
  try {
    run.context.update(TOOLTIP_CONTEXT, (prev) => ({
      ...prev,
      open: prev.controlled ? prev.open : nextOpen,
      requestedOpen: nextOpen,
      requestReason: reason,
      requestVersion: prev.requestVersion + 1,
    }));
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export function dismissTooltipFromEscape<P extends PropsBaseType>(run: RunHandle<P>): boolean {
  try {
    run.context.update(
      TOOLTIP_CONTEXT,
      (prev): TooltipContextValue => ({
        ...prev,
        triggerHovered: false,
        triggerFocused: false,
        contentHovered: false,
        interactionReason: 'escape',
        interactionVersion: prev.interactionVersion + 1,
        open: prev.controlled ? prev.open : false,
        requestedOpen: false,
        requestReason: 'escape',
        requestVersion: prev.requestVersion + 1,
      })
    );
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export function announceTooltipToGroup<P extends PropsBaseType>(
  run: RunHandle<P>,
  tooltipId: string,
  open: boolean,
  reason: string
): boolean {
  return run.context.tryUpdate(TOOLTIP_GROUP_CONTEXT, (prev) => ({
    ...prev,
    requestTooltipId: tooltipId,
    requestOpen: open,
    requestReason: reason,
    requestVersion: prev.requestVersion + 1,
  }));
}

// The 0.4 authoring helpers create the same runtime handles as the 0.3 parts
// read and provide. Share those handles across both sides of the family.
export const TOOLTIP_FAMILY = TOOLTIP_FAMILY_AUTHORING as unknown as AnatomyFamily;
export const TOOLTIP_CONTEXT =
  TOOLTIP_CONTEXT_AUTHORING as unknown as ContextKey<TooltipContextValue>;
export const TOOLTIP_GROUP_CONTEXT =
  TOOLTIP_GROUP_CONTEXT_AUTHORING as unknown as ContextKey<TooltipGroupContextValue>;

function setupTooltipIntent(def: Omit<DefHandle<TooltipTriggerProps>, 'expose'>) {
  const accessible = asAccessible();
  def.anatomy.claim(TOOLTIP_FAMILY, { role: 'trigger' });
  def.props.define({ disabled: { type: 'boolean', empty: 'fallback' } });

  const disabled = def.state.bool('disabled', false);
  const hovered = def.state.bool('hovered', false);
  const descriptionKey = def.state.string('tooltipContentRelationshipKey', '');
  const focusable = asFocusable<TooltipTriggerProps>();
  const focused = focusable.focused;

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
