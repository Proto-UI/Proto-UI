import {
  defineAsHook,
  definePrototype,
  delay,
  type DefHandle,
  type DelayTask,
  type RunHandle,
} from '@proto.ui/core';
import { useOpenState } from '../tools';
import { DEFAULT_TOOLTIP_CLOSE_DELAY, DEFAULT_TOOLTIP_OPEN_DELAY } from './group.proto';
import {
  announceTooltipToGroup,
  createTooltipRootId,
  deriveTooltipInteractionOpen,
  dismissTooltipFromEscape,
  requestTooltipOpen,
  updateTooltipInteraction,
  TOOLTIP_CONTEXT,
  TOOLTIP_FAMILY,
  TOOLTIP_GROUP_CONTEXT,
  type TooltipContextValue,
  type TooltipInteractionReason,
} from './shared';
import type { TooltipRootAsHookContract, TooltipRootExposes, TooltipRootProps } from './types';

function normalizeDelay(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function sameContext(a: TooltipContextValue, b: TooltipContextValue): boolean {
  return (
    a.rootId === b.rootId &&
    a.open === b.open &&
    a.controlled === b.controlled &&
    a.disabled === b.disabled &&
    a.openDelay === b.openDelay &&
    a.closeDelay === b.closeDelay &&
    a.triggerHovered === b.triggerHovered &&
    a.triggerFocused === b.triggerFocused &&
    a.contentHovered === b.contentHovered &&
    a.groupHandoff === b.groupHandoff &&
    a.triggerInteractionOwner === b.triggerInteractionOwner &&
    a.contentInteractionOwner === b.contentInteractionOwner &&
    a.interactionReason === b.interactionReason &&
    a.interactionVersion === b.interactionVersion &&
    a.requestedOpen === b.requestedOpen &&
    a.requestReason === b.requestReason &&
    a.requestVersion === b.requestVersion
  );
}

function setupTooltipRoot(def: DefHandle<TooltipRootProps, TooltipRootExposes>): void {
  const rootId = createTooltipRootId();
  def.anatomy.claim(TOOLTIP_FAMILY, { role: 'root' });
  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    defaultOpen: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
    openDelay: { type: 'number', empty: 'fallback' },
    closeDelay: { type: 'number', empty: 'fallback' },
  });
  def.props.setDefaults({ defaultOpen: false, disabled: false });

  const initialContext: TooltipContextValue = {
    rootId,
    open: false,
    controlled: false,
    disabled: false,
    openDelay: DEFAULT_TOOLTIP_OPEN_DELAY,
    closeDelay: DEFAULT_TOOLTIP_CLOSE_DELAY,
    triggerHovered: false,
    triggerFocused: false,
    contentHovered: false,
    groupHandoff: false,
    triggerInteractionOwner: null,
    contentInteractionOwner: null,
    interactionReason: null,
    interactionVersion: 0,
    requestedOpen: false,
    requestReason: null,
    requestVersion: 0,
  };
  def.context.provide(TOOLTIP_CONTEXT, initialContext);

  let mounted = false;
  let disposed = false;
  let mountEpoch = 0;

  const openState = useOpenState({
    exposeOpenMethodKey: 'openTooltip',
    requestOpen(run, nextOpen, reason) {
      if (disposed) return;
      const ctx = run.context.read(TOOLTIP_CONTEXT);
      if (ctx.disabled) return;
      requestTooltipOpen(run, nextOpen, reason);
    },
  });
  const open = openState.getState?.('open');
  def.expose.event('openChange', { payload: 'json' });

  let cleanupRun: RunHandle<TooltipRootProps> | null = null;
  def.expose.method(
    '__releaseInteraction' as any,
    ((part: string, contributionId: number | string) => {
      if (!cleanupRun || disposed || (part !== 'trigger' && part !== 'content')) return false;
      const numericOwner =
        typeof contributionId === 'number' &&
        Number.isSafeInteger(contributionId) &&
        contributionId > 0;
      const stringOwner = typeof contributionId === 'string' && contributionId.length > 0;
      if (!numericOwner && !stringOwner) return false;
      let current: TooltipContextValue;
      try {
        current = cleanupRun.context.read(TOOLTIP_CONTEXT);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
        throw error;
      }
      const ownerKey = part === 'trigger' ? 'triggerInteractionOwner' : 'contentInteractionOwner';
      if (current[ownerKey] !== contributionId) return false;
      const wasActive =
        part === 'trigger'
          ? current.triggerHovered || current.triggerFocused
          : current.contentHovered;
      try {
        cleanupRun.context.update(TOOLTIP_CONTEXT, {
          ...current,
          ...(part === 'trigger'
            ? { triggerHovered: false, triggerFocused: false }
            : { contentHovered: false }),
          [ownerKey]: null,
          interactionReason: wasActive
            ? (`${part}.pointerleave` as const)
            : current.interactionReason,
          interactionVersion: current.interactionVersion + (wasActive ? 1 : 0),
        });
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
        throw error;
      }
      return true;
    }) as any
  );
  def.expose.method(
    '__updateTriggerInteraction' as any,
    ((owner: string, reason: string) => {
      if (cleanupRun === null || disposed || owner === '') return false;
      let current: TooltipContextValue;
      try {
        current = cleanupRun.context.read(TOOLTIP_CONTEXT);
      } catch (error) {
        if ((error as { code?: string }).code === 'CONTEXT_DISCONNECTED') return false;
        throw error;
      }
      const active = reason === 'trigger.focus' || reason === 'trigger.pointerenter';
      if (active && current.disabled) return false;
      if (
        !active &&
        current.triggerInteractionOwner != null &&
        current.triggerInteractionOwner !== owner
      )
        return false;
      if (reason === 'trigger.focus' || reason === 'trigger.blur')
        return updateTooltipInteraction(
          cleanupRun,
          { triggerFocused: active },
          reason,
          'trigger',
          owner
        );
      if (reason === 'trigger.pointerenter' || reason === 'trigger.pointerleave')
        return updateTooltipInteraction(
          cleanupRun,
          { triggerHovered: active },
          reason,
          'trigger',
          owner
        );
      return false;
    }) as any
  );
  def.expose.method(
    '__updateContentInteraction' as any,
    ((owner: string, hovered: boolean, reason: string) => {
      if (
        !cleanupRun ||
        disposed ||
        typeof owner !== 'string' ||
        owner.length === 0 ||
        typeof hovered !== 'boolean' ||
        (reason !== 'content.pointerenter' && reason !== 'content.pointerleave')
      )
        return false;
      let current: TooltipContextValue;
      try {
        current = cleanupRun.context.read(TOOLTIP_CONTEXT);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
        throw error;
      }
      if (
        current.contentInteractionOwner != null &&
        current.contentInteractionOwner !== owner &&
        !hovered
      )
        return false;
      return updateTooltipInteraction(
        cleanupRun,
        { contentHovered: hovered },
        reason as TooltipInteractionReason,
        'content',
        owner
      );
    }) as any
  );
  def.expose.method(
    '__dismissFromEscape' as any,
    (() => {
      if (!cleanupRun || disposed) return false;
      return dismissTooltipFromEscape(cleanupRun);
    }) as any
  );

  let snapshot = initialContext;
  let published = initialContext;
  let lastRequestVersion = 0;
  let lastInteractionVersion = 0;
  let pendingIntent: boolean | null = null;
  let pendingDelay: DelayTask | null = null;
  let pendingMountInteraction = false;

  const cancelPending = () => {
    pendingDelay?.cancel();
    pendingDelay = null;
    pendingIntent = null;
  };

  const resolveDelays = (run: RunHandle<TooltipRootProps>) => {
    const props = run.props.get();
    const group = run.context.tryRead(TOOLTIP_GROUP_CONTEXT);
    return {
      openDelay: run.props.isProvided('openDelay')
        ? normalizeDelay(props.openDelay, DEFAULT_TOOLTIP_OPEN_DELAY)
        : (group?.openDelay ?? DEFAULT_TOOLTIP_OPEN_DELAY),
      closeDelay: run.props.isProvided('closeDelay')
        ? normalizeDelay(props.closeDelay, DEFAULT_TOOLTIP_CLOSE_DELAY)
        : (group?.closeDelay ?? DEFAULT_TOOLTIP_CLOSE_DELAY),
    };
  };

  const syncContext = (run: RunHandle<TooltipRootProps>) => {
    if (disposed) return;
    const group = run.context.tryRead(TOOLTIP_GROUP_CONTEXT);
    const incoming = group
      ? group.requestOpen && group.requestTooltipId
        ? group.requestTooltipId
        : group.activeTooltipId
      : null;
    const next = {
      ...snapshot,
      ...resolveDelays(run),
      open: open?.get() ?? false,
      groupHandoff:
        !snapshot.controlled && incoming !== null && incoming !== '' && incoming !== rootId,
    };
    snapshot = next;
    if (sameContext(published, next)) return;
    published = next;
    run.context.update(TOOLTIP_CONTEXT, next);
  };

  // 同节点命令由其自己的生命周期清理，独立触发器由部件身份标识。
  def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'trigger', (run, parts) => {
    if (disposed) return;
    const current = run.context.read(TOOLTIP_CONTEXT);
    const owner = current.triggerInteractionOwner;
    if (typeof owner !== 'string' || parts.some((part) => part.id === owner)) return;
    const active = current.triggerHovered || current.triggerFocused;
    run.context.update(TOOLTIP_CONTEXT, {
      ...current,
      triggerHovered: false,
      triggerFocused: false,
      triggerInteractionOwner: null,
      interactionReason: active ? 'trigger.pointerleave' : current.interactionReason,
      interactionVersion: current.interactionVersion + (active ? 1 : 0),
    });
  });

  // A Content that leaves without its own pointer leave still gives its hover
  // back to Root before the part leaves the anatomy domain. A keyed replacement
  // changes the content part identity while keeping the list non-empty, so clear
  // an owner whose part is no longer among the current content parts.
  def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'content', (run, parts) => {
    if (disposed) return;
    const current: TooltipContextValue = run.context.read(TOOLTIP_CONTEXT);
    if (!current.contentHovered && current.contentInteractionOwner == null) return;
    const owner = current.contentInteractionOwner;
    if (owner != null && parts.some((part) => part.id === owner)) return;
    const wasActive = current.contentHovered;
    run.context.update(TOOLTIP_CONTEXT, {
      ...current,
      contentHovered: false,
      contentInteractionOwner: null,
      interactionReason: wasActive ? 'content.pointerleave' : current.interactionReason,
      interactionVersion: current.interactionVersion + (wasActive ? 1 : 0),
    });
  });

  def.context.trySubscribe(TOOLTIP_GROUP_CONTEXT, (run, group) => {
    if (!group || disposed) return;
    const epoch = mountEpoch;
    syncContext(run);
    if (!mounted || disposed || epoch !== mountEpoch) return;
    const ctx = snapshot;
    // The request frame reaches consumers before Group promotes it to active.
    // Treat that frame as the effective owner so the incoming Tooltip does not
    // close itself against the previous active id.
    const activeTooltipId =
      group.requestOpen && group.requestTooltipId ? group.requestTooltipId : group.activeTooltipId;
    if (activeTooltipId && activeTooltipId !== rootId && ctx.open) {
      requestTooltipOpen(run, false, 'group.other-open');
    }
  });

  const interactionDelay = (
    run: RunHandle<TooltipRootProps>,
    nextOpen: boolean,
    reason: string
  ) => {
    if (!nextOpen) return snapshot.closeDelay;
    if (reason === 'trigger.focus') return 0;
    const group = run.context.tryRead(TOOLTIP_GROUP_CONTEXT);
    return group?.warm ? 0 : snapshot.openDelay;
  };

  const scheduleInteractionRequest = (
    run: RunHandle<TooltipRootProps>,
    nextOpen: boolean,
    reason: string
  ) => {
    cancelPending();
    if (!mounted || disposed || snapshot.disabled || nextOpen === (open?.get() ?? false)) return;
    const epoch = mountEpoch;
    pendingIntent = nextOpen;
    pendingDelay = delay(interactionDelay(run, nextOpen, reason), () => {
      if (!mounted || disposed || epoch !== mountEpoch || pendingIntent !== nextOpen) return;
      pendingDelay = null;
      pendingIntent = null;
      const latest = run.context.read(TOOLTIP_CONTEXT);
      if (latest.disabled || deriveTooltipInteractionOpen(latest) !== nextOpen) return;
      requestTooltipOpen(run, nextOpen, reason);
    });
  };

  def.context.subscribe(TOOLTIP_CONTEXT, (run, next) => {
    if (disposed) return;
    snapshot = next;
    published = next;
    if (next.requestVersion !== lastRequestVersion) {
      lastRequestVersion = next.requestVersion;
      lastInteractionVersion = next.interactionVersion;
      pendingMountInteraction = false;
      cancelPending();
      const epoch = mountEpoch;
      if (!next.controlled) open?.set(next.requestedOpen, 'reason: tooltip request');
      if (disposed || epoch !== mountEpoch) return;
      run.expose.emit('openChange', { open: next.requestedOpen, reason: next.requestReason });
      return;
    }
    if (next.interactionVersion !== lastInteractionVersion) {
      lastInteractionVersion = next.interactionVersion;
      if (!mounted) {
        pendingMountInteraction = !next.disabled && deriveTooltipInteractionOpen(next);
        return;
      }
      scheduleInteractionRequest(
        run,
        deriveTooltipInteractionOpen(next),
        next.interactionReason ?? 'interaction'
      );
    }
  });

  const syncProps = (run: RunHandle<TooltipRootProps>) => {
    if (disposed) return;
    const epoch = mountEpoch;
    const props = run.props.get();
    snapshot = {
      ...snapshot,
      controlled: run.props.isProvided('open'),
      disabled: !!props.disabled,
      ...resolveDelays(run),
    };
    syncContext(run);
    if (disposed || epoch !== mountEpoch) return;
    if (snapshot.disabled) {
      pendingMountInteraction = false;
      cancelPending();
      if (open?.get()) requestTooltipOpen(run, false, 'disabled');
    }
  };

  def.lifecycle.onCreated((run) => {
    cleanupRun = run;
    syncProps(run);
  });
  def.props.watch(['open', 'disabled', 'openDelay', 'closeDelay'], (run) => syncProps(run));

  open?.watch((run, event) => {
    if (event.type !== 'next' || disposed) return;
    const epoch = mountEpoch;
    if (pendingIntent === event.next) cancelPending();
    syncContext(run);
    if (!mounted || disposed || epoch !== mountEpoch) return;
    announceTooltipToGroup(
      run,
      rootId,
      event.next,
      typeof event.reason === 'string' ? event.reason : 'open-state'
    );
  });

  const releaseGroup = (run: RunHandle<TooltipRootProps>) => {
    mounted = false;
    mountEpoch += 1;
    pendingMountInteraction = false;
    cancelPending();
    // Do not even publish a request for a Root that no longer owns the Group.
    if (run.context.tryRead(TOOLTIP_GROUP_CONTEXT)?.activeTooltipId !== rootId) return;
    run.context.tryUpdate(TOOLTIP_GROUP_CONTEXT, (group) =>
      group.activeTooltipId === rootId
        ? {
            ...group,
            activeTooltipId: null,
            warm: false,
            requestTooltipId: null,
            requestOpen: false,
            requestReason: 'root.retired',
            requestVersion: group.requestVersion + 1,
          }
        : group
    );
  };

  def.lifecycle.onMounted((run) => {
    if (disposed) return;
    cleanupRun = run;
    mounted = true;
    const epoch = ++mountEpoch;
    const reconcilePreMount = pendingMountInteraction;
    pendingMountInteraction = false;
    syncContext(run);
    if (disposed || !mounted || epoch !== mountEpoch) return;
    if (open?.get()) {
      announceTooltipToGroup(run, rootId, true, 'root.mounted');
      return;
    }
    if (!reconcilePreMount) return;
    const latest = run.context.read(TOOLTIP_CONTEXT);
    if (!latest.disabled && deriveTooltipInteractionOpen(latest)) {
      scheduleInteractionRequest(run, true, latest.interactionReason ?? 'interaction');
    }
  });
  def.lifecycle.onUnmounted(releaseGroup);
  def.lifecycle.onBeforeDispose((run) => {
    disposed = true;
    cleanupRun = null;
    releaseGroup(run);
  });
}

export const asTooltipRoot = defineAsHook<
  TooltipRootProps,
  TooltipRootExposes,
  TooltipRootAsHookContract
>({ name: 'as-tooltip-root', setup: setupTooltipRoot });

const tooltipRoot = definePrototype<TooltipRootProps, TooltipRootExposes>({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-tooltip-root',
  setup: setupTooltipRoot,
});

export default tooltipRoot;
