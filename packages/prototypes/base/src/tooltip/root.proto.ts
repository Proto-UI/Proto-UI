import {
  defineAsHook,
  definePrototype,
  delay,
  text,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  DEFAULT_TOOLTIP_CLOSE_DELAY,
  DEFAULT_TOOLTIP_OPEN_DELAY,
  TOOLTIP_CONTEXT,
  TOOLTIP_FAMILY,
  TOOLTIP_GROUP_CONTEXT,
  TOOLTIP_GROUP_FAMILY,
  type TooltipInteractionReason,
} from './authoring';

export type TooltipRootHookResult = {
  open: StateHandle<boolean>;
};

export const asTooltipRoot: AsHook<TooltipRootHookResult> = defineAsHook<TooltipRootHookResult>({
  name: 'as-tooltip-root',
  setup(def) {
    def.anatomy.claim(TOOLTIP_FAMILY, { role: 'root' });
    def.anatomy.claim(TOOLTIP_GROUP_FAMILY, { role: 'item' });

    const props = def.props.define({
      open: { type: 'boolean', optional: true, empty: 'fallback' },
      defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
      disabled: { type: 'boolean', default: false, empty: 'fallback' },
      openDelay: { type: 'number', optional: true, empty: 'fallback' },
      closeDelay: { type: 'number', optional: true, empty: 'fallback' },
    });

    const group = def.context.consumeOptional(TOOLTIP_GROUP_CONTEXT);

    const open = def.state.define<boolean>('open', {
      initialize: (read) => {
        const owned = read.get(props.open);
        return owned.kind === 'present' ? owned.value : read.get(props.defaultOpen);
      },
    });
    const publishedOpen = def.state.define<boolean>('publishedOpen', {
      initialize: (read) => read.get(open),
    });
    const controlled = def.derive<boolean>(
      'controlled',
      (read) => read.get(props.open).kind === 'present'
    );
    const disabled = def.derive<boolean>('disabled', (read) => read.get(props.disabled));
    const openDelay = def.derive<number>('openDelay', (read) => {
      const owned = read.get(props.openDelay);
      if (owned.kind === 'present') {
        const value = owned.value;
        return value === value && value >= 0 && value !== Infinity
          ? value
          : DEFAULT_TOOLTIP_OPEN_DELAY;
      }
      const g = read.get(group);
      return g.kind === 'some' ? g.value.openDelay : DEFAULT_TOOLTIP_OPEN_DELAY;
    });
    const closeDelay = def.derive<number>('closeDelay', (read) => {
      const owned = read.get(props.closeDelay);
      if (owned.kind === 'present') {
        const value = owned.value;
        return value === value && value >= 0 && value !== Infinity
          ? value
          : DEFAULT_TOOLTIP_CLOSE_DELAY;
      }
      const g = read.get(group);
      return g.kind === 'some' ? g.value.closeDelay : DEFAULT_TOOLTIP_CLOSE_DELAY;
    });

    const rootId = def.state.define<string>('rootId', { initialize: () => '' });
    const triggerHovered = def.state.define<boolean>('triggerHovered', {
      initialize: () => false,
    });
    const triggerFocused = def.state.define<boolean>('triggerFocused', {
      initialize: () => false,
    });
    const contentHovered = def.state.define<boolean>('contentHovered', {
      initialize: () => false,
    });
    const triggerOwner = def.state.define<string>('triggerInteractionOwner', {
      initialize: () => '',
    });
    const contentOwner = def.state.define<string>('contentInteractionOwner', {
      initialize: () => '',
    });
    const interactionReason = def.state.define<TooltipInteractionReason | ''>('interactionReason', {
      initialize: () => '',
    });
    const interactionVersion = def.state.define<number>('interactionVersion', {
      initialize: () => 0,
    });
    const requestedOpen = def.state.define<boolean>('requestedOpen', { initialize: () => false });
    const requestReason = def.state.define<string>('requestReason', { initialize: () => '' });
    const requestVersion = def.state.define<number>('requestVersion', { initialize: () => 0 });
    const pendingIntent = def.state.define<string>('pendingIntent', { initialize: () => 'none' });
    const pendingMountInteraction = def.state.define<boolean>('pendingMountInteraction', {
      initialize: () => false,
    });
    const requestGeneration = def.state.define<number>('requestGeneration', {
      initialize: () => 0,
    });
    const viewGeneration = def.state.define<number>('viewGeneration', { initialize: () => 0 });
    const viewMounted = def.state.define<boolean>('viewMounted', { initialize: () => false });
    const mountGeneration = def.state.define<number>('mountGeneration', { initialize: () => 0 });
    const announcedOpen = def.state.define<boolean>('announcedOpen', { initialize: () => false });

    const groupHandoff = def.derive<boolean>('groupHandoff', (read) => {
      if (read.get(controlled)) return false;
      const g = read.get(group);
      if (g.kind === 'none') return false;
      const incoming =
        g.value.requestOpen && g.value.requestTooltipId !== ''
          ? g.value.requestTooltipId
          : g.value.activeTooltipId;
      const id = read.get(rootId);
      return incoming !== '' && incoming !== id;
    });

    def.context.provide(TOOLTIP_CONTEXT, (read) => ({
      rootId: read.get(rootId),
      open: read.get(publishedOpen),
      controlled: read.get(controlled),
      disabled: read.get(disabled),
      openDelay: read.get(openDelay),
      closeDelay: read.get(closeDelay),
      triggerHovered: read.get(triggerHovered),
      triggerFocused: read.get(triggerFocused),
      contentHovered: read.get(contentHovered),
      groupHandoff: read.get(groupHandoff),
      triggerInteractionOwner: read.get(triggerOwner),
      contentInteractionOwner: read.get(contentOwner),
      interactionReason: read.get(interactionReason),
      interactionVersion: read.get(interactionVersion),
      requestedOpen: read.get(requestedOpen),
      requestReason: read.get(requestReason),
      requestVersion: read.get(requestVersion),
    }));

    const openChange = def.expose.event<{ open: boolean; reason: string }>('openChange');

    const announceToGroup = (run: ActionContext, nextOpen: boolean, reason: string) => {
      const g = run.get(group);
      if (g.kind === 'none') return;
      const id = run.get(rootId);
      if (id === '') return;
      const groups = run.anatomy.order.partsOf(TOOLTIP_GROUP_FAMILY, 'root');
      if (groups.length === 0) return;
      const partId = run.anatomy.order.idOfSelf(TOOLTIP_GROUP_FAMILY);
      groups.at(0).call('__announce', id, partId, nextOpen, reason);
    };

    const resolveInteractionDelay = (
      run: ActionContext,
      nextOpen: boolean,
      reason: string
    ): number => {
      if (!nextOpen) return run.get(closeDelay);
      if (reason === 'trigger.focus') return 0;
      const g = run.get(group);
      return g.kind === 'some' && g.value.warm ? 0 : run.get(openDelay);
    };

    const pendingTask = def.task<[number, boolean, string], void>(
      'pendingInteraction',
      { policy: 'latest', lifetime: 'view' },
      async (task, duration, nextOpen, reason) => {
        const waited = await task.await(delay, duration);
        if (waited.kind !== 'ok') return;
        task.set(pendingIntent, 'none');
        if (task.get(props.disabled)) return;
        if (task.get(open) === nextOpen) return;
        const target =
          task.get(triggerHovered) || task.get(triggerFocused) || task.get(contentHovered);
        if (target !== nextOpen) return;
        task.set(requestedOpen, nextOpen);
        task.set(requestReason, reason);
        task.set(requestVersion, task.get(requestVersion) + 1);
        task.set(requestGeneration, task.get(viewGeneration));
        if (task.get(props.open).kind === 'omitted') {
          task.set(open, nextOpen);
          task.set(publishedOpen, nextOpen);
        }
      }
    );

    const viewReadyTask = def.task<[], void>(
      'viewReady',
      { policy: 'latest', lifetime: 'view' },
      async (task) => {
        task.set(viewMounted, true);
        task.set(publishedOpen, task.get(open));
        task.set(mountGeneration, task.get(mountGeneration) + 1);
      }
    );

    const applyRequest = (run: ActionContext, nextOpen: boolean, reason: string) => {
      run.cancel(pendingTask);
      run.set(pendingIntent, 'none');
      run.set(pendingMountInteraction, false);
      run.set(requestedOpen, nextOpen);
      run.set(requestReason, reason);
      run.set(requestVersion, run.get(requestVersion) + 1);
      run.set(requestGeneration, run.get(viewGeneration));
      if (run.get(props.open).kind === 'omitted') run.set(open, nextOpen);
    };

    const requestByMethod = (run: ActionContext, nextOpen: boolean, reason: string) => {
      if (run.get(props.disabled)) return;
      applyRequest(run, nextOpen, reason);
    };

    const openTooltip = def.action<[reason?: string], void>(
      'openTooltip',
      (run, reason = 'programmatic') => requestByMethod(run, true, reason)
    );
    const close = def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
      requestByMethod(run, false, reason)
    );
    const toggle = def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') =>
      requestByMethod(run, !run.get(open), reason)
    );

    const updateTriggerInteraction = def.action<[string, string], boolean>(
      '__updateTriggerInteraction',
      (run, owner, reason) => {
        if (owner === '') return false;
        const active = reason === 'trigger.focus' || reason === 'trigger.pointerenter';
        if (active && run.get(props.disabled)) return false;
        const currentOwner = run.get(triggerOwner);
        if (!active && currentOwner !== '' && currentOwner !== owner) return false;
        if (reason === 'trigger.focus' || reason === 'trigger.blur') {
          run.set(triggerOwner, owner);
          run.set(triggerFocused, active);
          run.set(interactionReason, reason);
          run.set(interactionVersion, run.get(interactionVersion) + 1);
          return true;
        }
        if (reason === 'trigger.pointerenter' || reason === 'trigger.pointerleave') {
          run.set(triggerOwner, owner);
          run.set(triggerHovered, active);
          run.set(interactionReason, reason);
          run.set(interactionVersion, run.get(interactionVersion) + 1);
          return true;
        }
        return false;
      }
    );

    const updateContentInteraction = def.action<[string, boolean, string], boolean>(
      '__updateContentInteraction',
      (run, owner, hovered, reason) => {
        if (
          owner === '' ||
          (reason !== 'content.pointerenter' && reason !== 'content.pointerleave')
        )
          return false;
        if (hovered && run.get(props.disabled)) return false;
        const currentOwner = run.get(contentOwner);
        if (!hovered && currentOwner !== '' && currentOwner !== owner) return false;
        run.set(contentOwner, owner);
        run.set(contentHovered, hovered);
        run.set(interactionReason, reason);
        run.set(interactionVersion, run.get(interactionVersion) + 1);
        return true;
      }
    );

    const releaseInteraction = def.action<[string, string], boolean>(
      '__releaseInteraction',
      (run, part, owner) => {
        if (owner === '' || (part !== 'trigger' && part !== 'content')) return false;
        if (part === 'trigger') {
          if (run.get(triggerOwner) !== owner) return false;
          const wasActive = run.get(triggerHovered) || run.get(triggerFocused);
          run.set(triggerHovered, false);
          run.set(triggerFocused, false);
          run.set(triggerOwner, '');
          if (wasActive) {
            run.set(interactionReason, 'trigger.pointerleave');
            run.set(interactionVersion, run.get(interactionVersion) + 1);
          }
          return true;
        }
        if (run.get(contentOwner) !== owner) return false;
        const wasActive = run.get(contentHovered);
        run.set(contentHovered, false);
        run.set(contentOwner, '');
        if (wasActive) {
          run.set(interactionReason, 'content.pointerleave');
          run.set(interactionVersion, run.get(interactionVersion) + 1);
        }
        return true;
      }
    );

    const dismissFromEscape = def.action<[], boolean>('__dismissFromEscape', (run) => {
      run.set(triggerHovered, false);
      run.set(triggerFocused, false);
      run.set(contentHovered, false);
      run.set(interactionReason, 'escape');
      run.set(interactionVersion, run.get(interactionVersion) + 1);
      applyRequest(run, false, 'escape');
      return true;
    });

    def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'trigger', (run) => {
      const owner = run.get(triggerOwner);
      if (owner === '' || !text.contains(owner, 'pui-part-')) return;
      const parts = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'trigger');
      if (parts.indexOfId(owner) >= 0) return;
      const wasActive = run.get(triggerHovered) || run.get(triggerFocused);
      run.set(triggerHovered, false);
      run.set(triggerFocused, false);
      run.set(triggerOwner, '');
      if (wasActive) {
        run.set(interactionReason, 'trigger.pointerleave');
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      }
    });

    def.anatomy.subscribeParts(TOOLTIP_FAMILY, 'content', (run) => {
      const owner = run.get(contentOwner);
      if (owner === '' || !text.contains(owner, 'pui-part-')) return;
      const parts = run.anatomy.order.partsOf(TOOLTIP_FAMILY, 'content');
      if (parts.indexOfId(owner) >= 0) return;
      const wasActive = run.get(contentHovered);
      run.set(contentHovered, false);
      run.set(contentOwner, '');
      if (wasActive) {
        run.set(interactionReason, 'content.pointerleave');
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      }
    });

    const onMountReady = def.action('mountReady', (run) => {
      if (!run.get(viewMounted)) return;
      run.set(publishedOpen, run.get(open));
      const reconcilePreMount = run.get(pendingMountInteraction);
      run.set(pendingMountInteraction, false);
      if (run.get(open)) {
        run.set(announcedOpen, true);
        announceToGroup(run, true, 'root.mounted');
        return;
      }
      if (!reconcilePreMount || run.get(props.disabled)) return;
      const target = run.get(triggerHovered) || run.get(triggerFocused) || run.get(contentHovered);
      if (!target) return;
      run.cancel(pendingTask);
      run.set(pendingIntent, 'open');
      const activeReason = run.get(interactionReason);
      const reason = activeReason === '' ? 'interaction' : activeReason;
      run.start(pendingTask, resolveInteractionDelay(run, true, reason), true, reason);
    });

    const onInteraction = def.action('interactionChanged', (run) => {
      const activeReason = run.get(interactionReason);
      if (activeReason === 'escape') return;
      const target = run.get(triggerHovered) || run.get(triggerFocused) || run.get(contentHovered);
      if (!run.get(viewMounted)) {
        run.set(pendingMountInteraction, !run.get(props.disabled) && target);
        run.cancel(pendingTask);
        run.set(pendingIntent, 'none');
        return;
      }
      if (run.get(props.disabled) || target === run.get(open)) {
        run.cancel(pendingTask);
        run.set(pendingIntent, 'none');
        return;
      }
      const intent = target ? 'open' : 'close';
      if (run.get(pendingIntent) === intent) return;
      run.cancel(pendingTask);
      run.set(pendingIntent, intent);
      const reason = activeReason === '' ? 'interaction' : activeReason;
      run.start(pendingTask, resolveInteractionDelay(run, target, reason), target, reason);
    });

    const emitRequest = def.action('emitRequest', (run) => {
      if (run.get(requestGeneration) !== run.get(viewGeneration)) return;
      const currentOpen = run.get(open);
      run.set(publishedOpen, currentOpen);
      const reqReason = run.get(requestReason);
      if (run.get(viewMounted) && currentOpen !== run.get(announcedOpen)) {
        run.set(announcedOpen, currentOpen);
        announceToGroup(run, currentOpen, reqReason === '' ? 'open-state' : reqReason);
      }
      run.emit(openChange, {
        open: run.get(requestedOpen),
        reason: reqReason,
      });
    });

    const onGroupChanged = def.action('groupChanged', (run) => {
      if (!run.get(viewMounted) || !run.get(open)) return;
      const g = run.get(group);
      if (g.kind === 'none') return;
      const active =
        g.value.requestOpen && g.value.requestTooltipId !== ''
          ? g.value.requestTooltipId
          : g.value.activeTooltipId;
      if (active !== '' && active !== run.get(rootId)) {
        applyRequest(run, false, 'group.other-open');
      }
    });

    const syncOwner = def.action('syncOwner', (run) => {
      const owned = run.get(props.open);
      if (owned.kind !== 'present') return;
      const next = owned.value;
      const prev = run.get(open);
      run.set(open, next);
      run.set(publishedOpen, next);
      const pending = run.get(pendingIntent);
      if ((pending === 'open' && next) || (pending === 'close' && !next)) {
        run.cancel(pendingTask);
        run.set(pendingIntent, 'none');
      }
      if (run.get(viewMounted) && prev !== next) {
        run.set(announcedOpen, next);
        announceToGroup(run, next, 'open-state');
      }
    });

    const syncDisabled = def.action('syncDisabled', (run) => {
      if (!run.get(props.disabled)) return;
      run.set(pendingMountInteraction, false);
      run.cancel(pendingTask);
      run.set(pendingIntent, 'none');
      run.set(triggerHovered, false);
      run.set(triggerFocused, false);
      run.set(contentHovered, false);
      run.set(triggerOwner, '');
      run.set(contentOwner, '');
      if (run.get(open)) applyRequest(run, false, 'disabled');
    });

    const onUnmounted = def.action('rootUnmounted', (run) => {
      run.cancel(pendingTask);
      run.set(viewMounted, false);
      run.set(pendingIntent, 'none');
      run.set(pendingMountInteraction, false);
      run.set(viewGeneration, run.get(viewGeneration) + 1);
      run.set(announcedOpen, false);
      const g = run.get(group);
      const id = run.get(rootId);
      if (g.kind === 'some' && id !== '' && g.value.activeTooltipId === id) {
        const groups = run.anatomy.order.partsOf(TOOLTIP_GROUP_FAMILY, 'root');
        if (groups.length > 0) groups.at(0).call('__retire', id);
      }
      run.start(viewReadyTask);
    });

    const onCreated = def.action('claimRootIdentity', (run) => {
      const id = run.anatomy.order.idOfSelf(TOOLTIP_FAMILY);
      run.set(rootId, id);
      if (run.get(props.disabled) && run.get(open)) {
        applyRequest(run, false, 'disabled');
      }
      run.start(viewReadyTask);
    });

    def.lifecycle.onCreated(onCreated);
    def.lifecycle.onUnmounted(onUnmounted);
    def.observe(mountGeneration, onMountReady);
    def.observe(interactionVersion, onInteraction);
    def.observe(requestVersion, emitRequest);
    def.observe(group, onGroupChanged);
    def.observe(props.open, syncOwner);
    def.observe(props.disabled, syncDisabled);

    def.expose.state('open', open);
    def.expose.action('openTooltip', openTooltip);
    def.expose.action('close', close);
    def.expose.action('toggle', toggle);
    def.expose.action('__updateTriggerInteraction', updateTriggerInteraction);
    def.expose.action('__updateContentInteraction', updateContentInteraction);
    def.expose.action('__releaseInteraction', releaseInteraction);
    def.expose.action('__dismissFromEscape', dismissFromEscape);
    return { open };
  },
});

const tooltipRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-tooltip-root',
  setup() {
    asTooltipRoot();
    return (r) => r.slot();
  },
});

export default tooltipRoot;
