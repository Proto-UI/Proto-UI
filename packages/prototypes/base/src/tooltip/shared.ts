import { asAccessible, asFocusable } from '@proto.ui/hooks';
import type { TooltipTriggerProps } from './types';
import { defineHook, type AnatomyFamily, type DefHandle, type RunHandle } from '@proto.ui/core';
import type { ContextKey, PropsBaseType } from '@proto.ui/types';
import {
  TOOLTIP_CONTEXT as TOOLTIP_CONTEXT_AUTHORING,
  TOOLTIP_FAMILY as TOOLTIP_FAMILY_AUTHORING,
  TOOLTIP_GROUP_CONTEXT as TOOLTIP_GROUP_CONTEXT_AUTHORING,
  TOOLTIP_GROUP_FAMILY as TOOLTIP_GROUP_FAMILY_AUTHORING,
  type TooltipContextValue,
  type TooltipGroupContextValue,
  type TooltipInteractionPart,
  type TooltipInteractionReason,
} from './authoring';

export type {
  TooltipContextValue,
  TooltipGroupContextValue,
  TooltipInteractionPart,
  TooltipInteractionReason,
} from './authoring';

let nextTooltipRootId = 0;
let nextTooltipInteractionId = 0;

export function createTooltipRootId(): string {
  nextTooltipRootId += 1;
  return `pui-tooltip-${nextTooltipRootId}`;
}

export type TooltipReleaseInteraction = (
  part: TooltipInteractionPart,
  contributionId: string
) => boolean;

export function deriveTooltipInteractionOpen(ctx: TooltipContextValue): boolean {
  return ctx.triggerHovered || ctx.triggerFocused || ctx.contentHovered;
}

function findTooltipRoot(run: RunHandle<any>) {
  try {
    return run.anatomy.partsOf(TOOLTIP_FAMILY, 'root')[0] ?? null;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'ANATOMY_CLAIM_INVALID' || code === 'CONTEXT_DISCONNECTED') return null;
    throw error;
  }
}

export function updateTooltipInteraction<P extends PropsBaseType>(
  run: RunHandle<P>,
  patch: Partial<Pick<TooltipContextValue, 'triggerHovered' | 'triggerFocused' | 'contentHovered'>>,
  reason: TooltipInteractionReason,
  role?: TooltipInteractionPart,
  owner?: number | string
): boolean {
  const root = findTooltipRoot(run);
  if (!root) return false;
  const resolvedRole: TooltipInteractionPart =
    role ?? (reason.startsWith('content.') ? 'content' : 'trigger');
  const resolvedOwner =
    owner !== undefined && owner !== ''
      ? String(owner)
      : resolvedRole === 'content'
        ? 'legacy-content'
        : 'legacy-trigger';
  if (resolvedRole === 'content') {
    const fn = root.getExpose('__updateContentInteraction') as
      | ((owner: string, hovered: boolean, reason: string) => boolean)
      | undefined;
    if (typeof fn !== 'function') return false;
    return fn(resolvedOwner, Boolean(patch.contentHovered), reason);
  }
  const fn = root.getExpose('__updateTriggerInteraction') as
    | ((owner: string, reason: string) => boolean)
    | undefined;
  if (typeof fn !== 'function') return false;
  return fn(resolvedOwner, reason);
}

/** Borrow the current Root's cleanup operation before the part leaves its domain. */
export function createTooltipInteraction(role: TooltipInteractionPart) {
  let owner: string | null = null;
  let releaseOwner: TooltipReleaseInteraction | null = null;
  return {
    mount(run: RunHandle<any>) {
      if (owner !== null) this.release();
      const release = findTooltipRoot(run)?.getExpose('__releaseInteraction');
      owner = `legacy-${++nextTooltipInteractionId}`;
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
      if (recordedOwner !== '' && recordedOwner !== owner && !Object.values(patch).some(Boolean))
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
  const root = findTooltipRoot(run);
  if (!root) return false;
  const fn = root.getExpose(nextOpen ? 'openTooltip' : 'close') as
    | ((reason?: string) => void)
    | undefined;
  if (typeof fn !== 'function') return false;
  fn(reason);
  return true;
}

export function dismissTooltipFromEscape<P extends PropsBaseType>(run: RunHandle<P>): boolean {
  const root = findTooltipRoot(run);
  if (!root) return false;
  const fn = root.getExpose('__dismissFromEscape') as (() => boolean) | undefined;
  if (typeof fn !== 'function') return false;
  return fn();
}

export function announceTooltipToGroup<P extends PropsBaseType>(
  run: RunHandle<P>,
  tooltipId: string,
  open: boolean,
  reason: string
): boolean {
  try {
    const group = run.anatomy.partsOf(TOOLTIP_GROUP_FAMILY, 'root')[0];
    const fn = group?.getExpose('__announce') as
      | ((tooltipId: string, partId: string, open: boolean, reason: string) => void)
      | undefined;
    if (typeof fn !== 'function') return false;
    fn(tooltipId, '', open, reason);
    return true;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'ANATOMY_CLAIM_INVALID' || code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

// The 0.4 authoring helpers create the same runtime handles as the 0.3 parts
// read and provide. Share those handles across both sides of the family.
export const TOOLTIP_FAMILY = TOOLTIP_FAMILY_AUTHORING as unknown as AnatomyFamily;
export const TOOLTIP_GROUP_FAMILY = TOOLTIP_GROUP_FAMILY_AUTHORING as unknown as AnatomyFamily;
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
