import type { AnatomyFamily, RunHandle } from '@proto.ui/core';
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
