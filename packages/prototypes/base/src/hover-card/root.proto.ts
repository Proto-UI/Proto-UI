import {
  defineAsHook,
  definePrototype,
  delay,
  text,
  tw,
  type ActionContext,
  type AsHook,
  type StateHandle,
} from '@proto.ui/core/authoring';
import {
  DEFAULT_HOVER_CARD_CLOSE_DELAY,
  DEFAULT_HOVER_CARD_OPEN_DELAY,
  HOVER_CARD_CONTEXT,
  HOVER_CARD_FAMILY,
  type HoverCardInteractionReason,
} from './shared';

export type HoverCardRootHookResult = {
  open: StateHandle<boolean>;
};

export const asHoverCardRoot: AsHook<HoverCardRootHookResult> =
  defineAsHook<HoverCardRootHookResult>({
    name: 'as-hover-card-root',
    setup(def) {
      // P-BASE-HOVER-CARD-ROLE-LINK-PREVIEW, P-BASE-HOVER-CARD-ROOT-OWNER
      def.anatomy.claim(HOVER_CARD_FAMILY, { role: 'root' });

      // P-BASE-HOVER-CARD-PROPS, P-BASE-HOVER-CARD-DELAYS
      const props = def.props.define({
        open: { type: 'boolean', optional: true, empty: 'fallback' },
        defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
        disabled: { type: 'boolean', default: false, empty: 'fallback' },
        openDelay: { type: 'number', default: DEFAULT_HOVER_CARD_OPEN_DELAY, empty: 'fallback' },
        closeDelay: { type: 'number', default: DEFAULT_HOVER_CARD_CLOSE_DELAY, empty: 'fallback' },
      });

      const open = def.state.define<boolean>('open', {
        initialize: (read) => {
          const controlled = read.get(props.open);
          return controlled.kind === 'present' ? controlled.value : read.get(props.defaultOpen);
        },
      });
      const controlled = def.derive<boolean>(
        'controlled',
        (read) => read.get(props.open).kind === 'present'
      );
      const disabled = def.derive<boolean>('disabled', (read) => read.get(props.disabled));
      const openDelay = def.derive<number>('openDelay', (read) => {
        const value = read.get(props.openDelay);
        return value === value && value >= 0 && value !== Infinity
          ? value
          : DEFAULT_HOVER_CARD_OPEN_DELAY;
      });
      const closeDelay = def.derive<number>('closeDelay', (read) => {
        const value = read.get(props.closeDelay);
        return value === value && value >= 0 && value !== Infinity
          ? value
          : DEFAULT_HOVER_CARD_CLOSE_DELAY;
      });

      const triggerHovered = def.state.define<boolean>('triggerHovered', {
        initialize: () => false,
      });
      const triggerFocused = def.state.define<boolean>('triggerFocused', {
        initialize: () => false,
      });
      const contentHovered = def.state.define<boolean>('contentHovered', {
        initialize: () => false,
      });
      const triggerOwner = def.state.define<number>('triggerInteractionOwner', {
        initialize: () => 0,
      });
      const contentOwner = def.state.define<number>('contentInteractionOwner', {
        initialize: () => 0,
      });
      const triggerOwnerPart = def.state.define<string>('triggerOwnerPart', {
        initialize: () => '',
      });
      const contentOwnerPart = def.state.define<string>('contentOwnerPart', {
        initialize: () => '',
      });
      const interactionReason = def.state.define<HoverCardInteractionReason | ''>(
        'interactionReason',
        { initialize: () => '' }
      );
      const interactionVersion = def.state.define<number>('interactionVersion', {
        initialize: () => 0,
      });
      const requestedOpen = def.state.define<boolean>('requestedOpen', { initialize: () => false });
      const requestReason = def.state.define<string>('requestReason', {
        initialize: () => '',
      });
      const requestVersion = def.state.define<number>('requestVersion', { initialize: () => 0 });
      const nextInteractionId = def.state.define<number>('nextInteractionId', {
        initialize: () => 0,
      });
      const pendingIntent = def.state.define<string>('pendingIntent', { initialize: () => 'none' });
      const requestGeneration = def.state.define<number>('requestGeneration', {
        initialize: () => 0,
      });
      const viewGeneration = def.state.define<number>('viewGeneration', { initialize: () => 0 });
      const rootIdentity = def.state.define<number>('interactionRootIdentity', {
        initialize: () => 0,
      });
      const viewMounted = def.state.define<boolean>('viewMounted', { initialize: () => false });
      const mountGeneration = def.state.define<number>('mountGeneration', { initialize: () => 0 });

      // P-BASE-HOVER-CARD-CONTEXT
      def.context.provide(HOVER_CARD_CONTEXT, (read) => ({
        open: read.get(open),
        controlled: read.get(controlled),
        disabled: read.get(disabled),
        openDelay: read.get(openDelay),
        closeDelay: read.get(closeDelay),
        triggerHovered: read.get(triggerHovered),
        triggerFocused: read.get(triggerFocused),
        contentHovered: read.get(contentHovered),
        triggerInteractionOwner: read.get(triggerOwner),
        contentInteractionOwner: read.get(contentOwner),
        interactionReason: read.get(interactionReason),
        interactionVersion: read.get(interactionVersion),
        requestedOpen: read.get(requestedOpen),
        requestReason: read.get(requestReason),
        requestVersion: read.get(requestVersion),
      }));

      // P-BASE-HOVER-CARD-OPEN-CHANGE
      const openChange = def.expose.event<{ open: boolean; reason: string }>('openChange');

      const computeOwner = (identity: number, current: number): number => {
        if (current >= 9007199254740990) return 0;
        const next = current + 1;
        const root = identity === 0 ? 1 : identity;
        const sum = root + next;
        const owner = (sum * (sum + 1)) / 2 + next;
        if (owner > 9007199254740991) return 0;
        return owner;
      };

      const updateTriggerHover = (
        run: ActionContext,
        partId: string,
        next: boolean,
        reason: HoverCardInteractionReason
      ) => {
        if (partId === '') return;
        const ownerPart = run.get(triggerOwnerPart);
        const owner = run.get(triggerOwner);
        if (ownerPart !== partId) {
          if (!next && owner !== 0) return;
          const current = run.get(nextInteractionId);
          const nextOwner = computeOwner(run.get(rootIdentity), current);
          if (nextOwner === 0) return;
          run.set(nextInteractionId, current + 1);
          run.set(triggerOwnerPart, partId);
          run.set(triggerOwner, nextOwner);
        }
        run.set(triggerHovered, next);
        run.set(interactionReason, reason);
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      };

      const updateTriggerFocus = (
        run: ActionContext,
        partId: string,
        next: boolean,
        reason: HoverCardInteractionReason
      ) => {
        if (partId === '') return;
        const ownerPart = run.get(triggerOwnerPart);
        const owner = run.get(triggerOwner);
        if (ownerPart !== partId) {
          if (!next && owner !== 0) return;
          const current = run.get(nextInteractionId);
          const nextOwner = computeOwner(run.get(rootIdentity), current);
          if (nextOwner === 0) return;
          run.set(nextInteractionId, current + 1);
          run.set(triggerOwnerPart, partId);
          run.set(triggerOwner, nextOwner);
        }
        run.set(triggerFocused, next);
        run.set(interactionReason, reason);
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      };

      const clearTriggerPart = (
        run: ActionContext,
        partId: string,
        reason: HoverCardInteractionReason
      ) => {
        if (partId === '') return;
        const ownerPart = run.get(triggerOwnerPart);
        const owner = run.get(triggerOwner);
        if (ownerPart !== partId) {
          if (owner !== 0) return;
          const current = run.get(nextInteractionId);
          const nextOwner = computeOwner(run.get(rootIdentity), current);
          if (nextOwner === 0) return;
          run.set(nextInteractionId, current + 1);
          run.set(triggerOwnerPart, partId);
          run.set(triggerOwner, nextOwner);
        }
        run.set(triggerHovered, false);
        run.set(triggerFocused, false);
        run.set(interactionReason, reason);
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      };

      const updateContent = (
        run: ActionContext,
        partId: string,
        nextHovered: boolean,
        reason: HoverCardInteractionReason
      ) => {
        if (partId === '') return;
        const ownerPart = run.get(contentOwnerPart);
        const owner = run.get(contentOwner);
        if (ownerPart !== partId) {
          if (!nextHovered && owner !== 0) return;
          const current = run.get(nextInteractionId);
          const nextOwner = computeOwner(run.get(rootIdentity), current);
          if (nextOwner === 0) return;
          run.set(nextInteractionId, current + 1);
          run.set(contentOwnerPart, partId);
          run.set(contentOwner, nextOwner);
        }
        run.set(contentHovered, nextHovered);
        run.set(interactionReason, reason);
        run.set(interactionVersion, run.get(interactionVersion) + 1);
      };

      const markTriggerHover = def.action<[string, boolean], void>(
        '__markTriggerHover',
        (run, partId, next) =>
          updateTriggerHover(
            run,
            partId,
            next,
            next ? 'trigger.pointerenter' : 'trigger.pointerleave'
          )
      );
      const markTriggerFocus = def.action<[string, boolean], void>(
        '__markTriggerFocus',
        (run, partId, next) =>
          updateTriggerFocus(run, partId, next, next ? 'trigger.focus' : 'trigger.blur')
      );
      const clearTrigger = def.action<[string], void>('__clearTrigger', (run, partId) =>
        clearTriggerPart(run, partId, 'trigger.pointerleave')
      );
      const markContentHover = def.action<[string, boolean], void>(
        '__markContentHover',
        (run, partId, next) =>
          updateContent(run, partId, next, next ? 'content.pointerenter' : 'content.pointerleave')
      );

      const withdrawTriggerPart = (run: ActionContext, partId: string): void => {
        if (partId === '' || run.get(triggerOwnerPart) !== partId) return;
        const owner = run.get(triggerOwner);
        run.set(triggerOwnerPart, '');
        if (owner === 0) return;
        const wasActive = run.get(triggerHovered) || run.get(triggerFocused);
        run.set(triggerHovered, false);
        run.set(triggerFocused, false);
        run.set(triggerOwner, 0);
        if (wasActive) {
          run.set(interactionReason, 'trigger.pointerleave');
          run.set(interactionVersion, run.get(interactionVersion) + 1);
        }
      };
      const withdrawTrigger = def.action<[string], void>('__withdrawTrigger', withdrawTriggerPart);

      const withdrawContentPart = (run: ActionContext, partId: string): void => {
        if (partId === '' || run.get(contentOwnerPart) !== partId) return;
        const owner = run.get(contentOwner);
        run.set(contentOwnerPart, '');
        if (owner === 0) return;
        const wasActive = run.get(contentHovered);
        run.set(contentHovered, false);
        run.set(contentOwner, 0);
        if (wasActive) {
          run.set(interactionReason, 'content.pointerleave');
          run.set(interactionVersion, run.get(interactionVersion) + 1);
        }
      };
      const withdrawContent = def.action<[string], void>('__withdrawContent', withdrawContentPart);

      // Part unmount may already invalidate the part's own anatomy domain. Root is
      // the interaction owner, so it retires contributions whose part disappeared.
      def.anatomy.subscribeParts(HOVER_CARD_FAMILY, 'trigger', (run) => {
        const ownerPart = run.get(triggerOwnerPart);
        if (ownerPart === '' || run.get(triggerOwner) === 0) return;
        const parts = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'trigger');
        if (parts.indexOfId(ownerPart) < 0) withdrawTriggerPart(run, ownerPart);
      });
      def.anatomy.subscribeParts(HOVER_CARD_FAMILY, 'content', (run) => {
        const ownerPart = run.get(contentOwnerPart);
        if (ownerPart === '' || run.get(contentOwner) === 0) return;
        const parts = run.anatomy.order.partsOf(HOVER_CARD_FAMILY, 'content');
        if (parts.indexOfId(ownerPart) < 0) withdrawContentPart(run, ownerPart);
      });

      // C-ANATOMY-0009-E: borrowers invoke this operation in this Root's callback
      // scope. They never retain our run handle or rediscover a provider at release.
      const releaseInteraction = def.action<[string, number], boolean>(
        'releaseInteraction',
        (run, part, contributionId) => {
          if (
            (part !== 'trigger' && part !== 'content') ||
            contributionId <= 0 ||
            contributionId > 9007199254740991
          )
            return false;
          if (part === 'trigger') {
            if (run.get(triggerOwner) !== contributionId) return false;
            const wasActive = run.get(triggerHovered) || run.get(triggerFocused);
            run.set(triggerHovered, false);
            run.set(triggerFocused, false);
            run.set(triggerOwner, 0);
            run.set(triggerOwnerPart, '');
            if (wasActive) {
              run.set(interactionReason, 'trigger.pointerleave');
              run.set(interactionVersion, run.get(interactionVersion) + 1);
            }
            return true;
          }
          if (run.get(contentOwner) !== contributionId) return false;
          const wasActive = run.get(contentHovered);
          run.set(contentHovered, false);
          run.set(contentOwner, 0);
          run.set(contentOwnerPart, '');
          if (wasActive) {
            run.set(interactionReason, 'content.pointerleave');
            run.set(interactionVersion, run.get(interactionVersion) + 1);
          }
          return true;
        }
      );

      // P-BASE-HOVER-CARD-DELAYS, P-BASE-HOVER-CARD-INTERACTION-INTENT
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
          if (task.get(props.open).kind === 'omitted') task.set(open, nextOpen);
        }
      );

      // A view-lifetime task started while the view is detached starts on its next
      // mount. It tells Root when it is mounted again, so interactions that arrived
      // while detached are reconciled only after the view is ready.
      const viewReadyTask = def.task<[], void>(
        'viewReady',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          task.set(viewMounted, true);
          task.set(mountGeneration, task.get(mountGeneration) + 1);
        }
      );

      const applyRequest = (run: ActionContext, nextOpen: boolean, reason: string) => {
        run.set(requestedOpen, nextOpen);
        run.set(requestReason, reason);
        run.set(requestVersion, run.get(requestVersion) + 1);
        run.set(requestGeneration, run.get(viewGeneration));
        if (run.get(props.open).kind === 'omitted') run.set(open, nextOpen);
      };

      const request = (run: ActionContext, nextOpen: boolean, reason: string) => {
        if (run.get(props.disabled)) return;
        run.cancel(pendingTask);
        run.set(pendingIntent, 'none');
        applyRequest(run, nextOpen, reason);
      };

      const openHoverCard = def.action<[reason?: string], void>(
        'openHoverCard',
        (run, reason = 'programmatic') => request(run, true, reason)
      );
      const close = def.action<[reason?: string], void>('close', (run, reason = 'programmatic') =>
        request(run, false, reason)
      );
      const toggle = def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') =>
        request(run, !run.get(open), reason)
      );

      const onMountReady = def.action('mountReady', (run) => {
        if (!run.get(viewMounted) || run.get(props.disabled)) return;
        const target =
          run.get(triggerHovered) || run.get(triggerFocused) || run.get(contentHovered);
        // A mounted Root only resumes an interaction that asks to open. A stale
        // close direction belongs to the detached epoch and must not fire later.
        if (!target || run.get(open)) return;
        run.cancel(pendingTask);
        run.set(pendingIntent, 'open');
        const activeReason = run.get(interactionReason);
        const reason = activeReason === '' ? 'interaction' : activeReason;
        run.start(pendingTask, run.get(openDelay), true, reason);
      });

      const onInteraction = def.action('interactionChanged', (run) => {
        if (!run.get(viewMounted) || run.get(props.disabled)) {
          run.cancel(pendingTask);
          run.set(pendingIntent, 'none');
          return;
        }
        const target =
          run.get(triggerHovered) || run.get(triggerFocused) || run.get(contentHovered);
        if (target === run.get(open)) {
          run.cancel(pendingTask);
          run.set(pendingIntent, 'none');
          return;
        }
        const intent = target ? 'open' : 'close';
        if (run.get(pendingIntent) === intent) return;
        run.cancel(pendingTask);
        run.set(pendingIntent, intent);
        const duration = target ? run.get(openDelay) : run.get(closeDelay);
        const activeReason = run.get(interactionReason);
        const reason = activeReason === '' ? 'interaction' : activeReason;
        run.start(pendingTask, duration, target, reason);
      });

      const emitRequest = def.action('emitRequest', (run) => {
        if (run.get(requestGeneration) !== run.get(viewGeneration)) return;
        run.emit(openChange, {
          open: run.get(requestedOpen),
          reason: run.get(requestReason),
        });
      });

      const onOpenChanged = def.action('openChanged', (run) => {
        const next = run.get(open);
        const pending = run.get(pendingIntent);
        if ((pending === 'open' && next) || (pending === 'close' && !next)) {
          run.cancel(pendingTask);
          run.set(pendingIntent, 'none');
        }
      });

      const syncOwner = def.action('syncOwner', (run) => {
        const owned = run.get(props.open);
        if (owned.kind === 'present') run.set(open, owned.value);
      });

      const syncDisabled = def.action('syncDisabled', (run) => {
        if (run.get(props.disabled)) {
          run.cancel(pendingTask);
          run.set(pendingIntent, 'none');
        }
      });

      const onUnmounted = def.action('rootUnmounted', (run) => {
        run.cancel(pendingTask);
        run.set(viewMounted, false);
        run.set(pendingIntent, 'none');
        run.set(triggerHovered, false);
        run.set(triggerFocused, false);
        run.set(contentHovered, false);
        run.set(triggerOwner, 0);
        run.set(contentOwner, 0);
        run.set(triggerOwnerPart, '');
        run.set(contentOwnerPart, '');
        run.set(interactionReason, '');
        run.set(interactionVersion, run.get(interactionVersion) + 1);
        run.set(viewGeneration, run.get(viewGeneration) + 1);
        run.start(viewReadyTask);
      });

      const parsePartIdentity = (id: string, candidate: number): number => {
        if (candidate > 4096) return 0;
        if (id === 'pui-part-' + text.fromNumber(candidate)) return candidate;
        return parsePartIdentity(id, candidate + 1);
      };

      const claimRootIdentity = def.action('claimRootIdentity', (run) => {
        const id = run.anatomy.order.idOfSelf(HOVER_CARD_FAMILY);
        const parsed = parsePartIdentity(id, 1);
        if (parsed > 0) run.set(rootIdentity, parsed);
        run.start(viewReadyTask);
      });
      def.lifecycle.onCreated(claimRootIdentity);

      def.observe(mountGeneration, onMountReady);
      def.observe(interactionVersion, onInteraction);
      def.observe(requestVersion, emitRequest);
      def.observe(open, onOpenChanged);
      def.observe(props.open, syncOwner);
      def.observe(props.disabled, syncDisabled);
      def.lifecycle.onUnmounted(onUnmounted);

      // P-BASE-HOVER-CARD-OPEN-EXPOSE, P-BASE-HOVER-CARD-CONTROLLED-OWNER
      def.expose.state('open', open);
      def.expose.action('releaseInteraction', releaseInteraction);
      def.expose.action('__markTriggerHover', markTriggerHover);
      def.expose.action('__markTriggerFocus', markTriggerFocus);
      def.expose.action('__clearTrigger', clearTrigger);
      def.expose.action('__markContentHover', markContentHover);
      def.expose.action('__withdrawTrigger', withdrawTrigger);
      def.expose.action('__withdrawContent', withdrawContent);
      def.expose.action('openHoverCard', openHoverCard);
      def.expose.action('close', close);
      def.expose.action('toggle', toggle);
      return { open };
    },
  });

const hoverCardRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-hover-card-root',
  setup(def) {
    asHoverCardRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.slot();
  },
});

export default hoverCardRoot;
