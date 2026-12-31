import {
  asAccessible,
  defineAsHook,
  definePrototype,
  delay,
  list,
  type ActionContext,
  type AsHook,
  type DerivedHandle,
  type KeyFacts,
  type PointerFacts,
} from '@proto.ui/core/authoring';
import {
  TOAST_DEFAULT_GAP,
  TOAST_DEFAULT_VISIBLE,
  TOAST_STACK_FAMILY,
  TOAST_VIEWPORT_CONTEXT,
} from './authoring';
import type { ToastPosition } from './types';

export type ToastViewportHookResult = {
  position: DerivedHandle<ToastPosition>;
  expanded: DerivedHandle<boolean>;
  paused: DerivedHandle<boolean>;
  hasOpen: DerivedHandle<boolean>;
  frontHeight: DerivedHandle<number>;
  stackHeight: DerivedHandle<number>;
};

export const asToastViewport: AsHook<ToastViewportHookResult> =
  defineAsHook<ToastViewportHookResult>({
    name: 'as-toast-viewport',
    setup(def) {
      def.anatomy.claim(TOAST_STACK_FAMILY, { role: 'root' });
      const props = def.props.define({
        a11yLabel: { type: 'string', default: 'Notifications', empty: 'fallback' },
        hotkey: { type: 'string', default: 'F8', empty: 'fallback' },
        position: {
          type: 'enum',
          options: [
            'top-left',
            'top-center',
            'top-right',
            'bottom-left',
            'bottom-center',
            'bottom-right',
          ],
          default: 'bottom-right',
          empty: 'fallback',
        },
        expand: { type: 'boolean', default: false, empty: 'fallback' },
        visibleToasts: { type: 'number', default: TOAST_DEFAULT_VISIBLE, empty: 'fallback' },
        duration: { type: 'number', optional: true, empty: 'fallback' },
        swipeDirection: {
          type: 'enum',
          options: ['right', 'left', 'up', 'down', 'none'],
          default: 'right',
          empty: 'fallback',
        },
        gap: { type: 'number', default: TOAST_DEFAULT_GAP, empty: 'fallback' },
      });

      // Newest first. The height at a position belongs to the id at the same position.
      const openIds = def.state.define<readonly string[]>('openIds', { initialize: () => [] });
      const heights = def.state.define<readonly number[]>('heights', { initialize: () => [] });
      const presentIds = def.state.define<readonly string[]>('presentIds', {
        initialize: () => [],
      });
      const goneIds = def.state.define<readonly string[]>('goneIds', { initialize: () => [] });
      const hoveredIds = def.state.define<readonly string[]>('hoveredIds', {
        initialize: () => [],
      });
      const hovered = def.state.define<boolean>('hovered', { initialize: () => false });
      // A finger cannot hover: its tap on the pile spreads it until the next press elsewhere.
      const tapped = def.state.define<boolean>('tapped', { initialize: () => false });
      const pressInside = def.state.define<boolean>('pressInside', { initialize: () => false });
      const manualExpand = def.state.define<'auto' | 'open' | 'closed'>('manualExpand', {
        initialize: () => 'auto',
      });
      const manualPause = def.state.define<boolean>('manualPause', { initialize: () => false });
      const dismissEpoch = def.state.define<number>('dismissEpoch', { initialize: () => 0 });
      const dismissReason = def.state.define<string>('dismissReason', {
        initialize: () => 'viewport-dismiss',
      });
      const hotkey = def.state.define<string>('hotkey', {
        initialize: (read) => read.get(props.hotkey),
      });
      def.observe(
        props.hotkey,
        def.action('syncHotkey', (run) => run.set(hotkey, run.get(props.hotkey)))
      );

      const position = def.derive<ToastPosition>('position', (read) => read.get(props.position));
      const visibleToasts = def.derive<number>('visibleToasts', (read) => {
        const count = read.get(props.visibleToasts);
        return count >= 1 && count < Infinity ? count - (count % 1) : TOAST_DEFAULT_VISIBLE;
      });
      const gap = def.derive<number>('gap', (read) => {
        const value = read.get(props.gap);
        return value >= 0 && value < Infinity ? value : TOAST_DEFAULT_GAP;
      });
      const duration = def.derive<number>('duration', (read) => {
        const given = read.get(props.duration);
        return given.kind === 'present' && given.value >= 0 && given.value < Infinity
          ? given.value
          : -1;
      });
      const hasOpen = def.derive<boolean>('hasOpen', (read) => list.length(read.get(openIds)) > 0);
      const attended = def.derive<boolean>(
        'attended',
        (read) => read.get(hovered) || read.get(tapped) || list.length(read.get(hoveredIds)) > 0
      );
      const expanded = def.derive<boolean>(
        'expanded',
        (read) =>
          read.get(props.expand) ||
          read.get(manualExpand) === 'open' ||
          (read.get(manualExpand) === 'auto' && read.get(attended))
      );
      const paused = def.derive<boolean>(
        'paused',
        (read) => read.get(manualPause) || read.get(attended)
      );
      const frontHeight = def.derive<number>('frontHeight', (read) =>
        list.at(read.get(heights), 0, 0)
      );
      const stackHeight = def.derive<number>('stackHeight', (read) => {
        const count = list.length(list.take(read.get(heights), read.get(visibleToasts)));
        if (count === 0) return 0;
        const cards = read.get(expanded)
          ? list.sum(read.get(heights), count)
          : read.get(frontHeight);
        return cards + (count - 1) * read.get(gap);
      });

      def.view.overlay({ open: true, portal: true, boundaryStack: false, modal: false });
      const accessible = asAccessible();
      accessible.role('region');
      accessible.name(props.a11yLabel);
      const focus = def.view.focusRoving({ navigation: 'none', loop: false, entry: 'first' });

      def.context.provide(TOAST_VIEWPORT_CONTEXT, (read) => ({
        position: read.get(position),
        expanded: read.get(expanded),
        paused: read.get(paused),
        visibleToasts: read.get(visibleToasts),
        duration: read.get(duration),
        swipeDirection: read.get(props.swipeDirection),
        dismissEpoch: read.get(dismissEpoch),
        dismissReason: read.get(dismissReason),
        openIds: read.get(openIds),
        heights: read.get(heights),
        gap: read.get(gap),
      }));

      const join = def.action<[string, number], void>('__join', (run, id, height) => {
        const ids = run.get(openIds);
        const index = list.indexOf(ids, id);
        // A toast that is already open keeps its place.
        if (index >= 0) {
          if (list.at(run.get(heights), index, -1) !== height)
            run.set(heights, list.with(run.get(heights), index, height));
          return;
        }
        run.set(openIds, list.concat([id], ids));
        run.set(heights, list.concat([height], run.get(heights)));
      });
      const leave = (run: ActionContext, id: string) => {
        if (list.contains(run.get(hoveredIds), id))
          run.set(hoveredIds, list.without(run.get(hoveredIds), id));
        const index = list.indexOf(run.get(openIds), id);
        if (index < 0) return;
        const rest = list.withoutAt(run.get(openIds), index);
        run.set(openIds, rest);
        run.set(heights, list.withoutAt(run.get(heights), index));
        if (list.length(rest) < 2) run.set(tapped, false);
        if (list.length(rest) > 0) return;
        run.set(hovered, false);
        run.set(manualExpand, 'auto');
      };
      const removeToast = def.action<[string], void>('__leave', (run, id) => leave(run, id));
      // A fresh pointer on a toast spreads the pile again, also after setExpanded(false).
      const expandAgain = (run: ActionContext) => {
        if (run.get(manualExpand) === 'closed') run.set(manualExpand, 'auto');
      };
      const hover = def.action<[string, boolean], void>('__hover', (run, id, present) => {
        const ids = run.get(hoveredIds);
        if (list.contains(ids, id) === present) return;
        if (!present) {
          run.set(hoveredIds, list.without(ids, id));
          return;
        }
        if (!list.contains(run.get(openIds), id)) return;
        run.set(hoveredIds, list.append(ids, id));
        expandAgain(run);
      });
      const tap = def.action('__tap', (run) => {
        if (list.length(run.get(openIds)) < 2) return;
        run.set(tapped, true);
        expandAgain(run);
      });
      def.expose.action('__join', join);
      def.expose.action('__leave', removeToast);
      def.expose.action('__hover', hover);
      def.expose.action('__tap', tap);

      // A toast that was removed with its view cannot say that it leaves. One goes at a time.
      def.anatomy.subscribeParts(TOAST_STACK_FAMILY, 'toast', (run, toasts) => {
        const present = toasts.values('toastId');
        const gone = list.withoutAll(run.get(presentIds), present);
        run.set(presentIds, present);
        if (list.length(gone) > 0) run.set(goneIds, list.concat(run.get(goneIds), gone));
      });
      def.observe(
        goneIds,
        def.action('removeGoneToasts', (run) => {
          const gone = run.get(goneIds);
          if (list.length(gone) === 0) return;
          const id = list.at(gone, 0, '');
          if (!list.contains(run.get(presentIds), id)) leave(run, id);
          run.set(goneIds, list.withoutAt(gone, 0));
        })
      );

      def.expose.state('position', position);
      def.expose.state('expanded', expanded);
      def.expose.state('paused', paused);
      def.expose.state('hasOpen', hasOpen);
      def.expose.state('frontHeight', frontHeight);
      def.expose.state('stackHeight', stackHeight);
      def.expose.action(
        'focusFirst',
        def.action('focusFirst', () => focus.focusFirst())
      );
      const setExpanded = (run: ActionContext, next: boolean) => {
        run.set(manualExpand, next ? 'open' : 'closed');
        if (!next) run.set(tapped, false);
      };
      def.expose.action(
        'setExpanded',
        def.action<[boolean], void>('setExpanded', (run, next) => setExpanded(run, next))
      );
      def.expose.action(
        'toggleExpanded',
        def.action('toggleExpanded', (run) => {
          const next = !run.get(expanded);
          if (!next) run.set(hovered, false);
          setExpanded(run, next);
        })
      );
      def.expose.action(
        'pauseAll',
        def.action('pauseAll', (run) => run.set(manualPause, true))
      );
      def.expose.action(
        'resumeAll',
        def.action('resumeAll', (run) => run.set(manualPause, false))
      );
      def.expose.action(
        'dismissAll',
        def.action<[reason?: string], void>('dismissAll', (run, reason = 'viewport-dismiss') => {
          run.set(dismissReason, reason);
          run.set(dismissEpoch, run.get(dismissEpoch) + 1);
        })
      );

      const releaseHover = def.action('releaseHover', (run) => {
        run.set(hovered, false);
        run.set(hoveredIds, []);
      });
      def.event.on(
        'pointer.enter',
        def.action<[PointerFacts], void>('pointerEntered', (run, event) => {
          if (event.pointerType === 'touch' || !run.get(hasOpen)) return;
          run.set(hovered, true);
          expandAgain(run);
        })
      );
      def.event.on('pointer.leave', releaseHover);
      def.event.on('pointer.cancel', releaseHover);
      // A press on a part belongs to that part alone, its release also comes here.
      def.event.on(
        'pointer.up',
        def.action('pointerReleased', (run) => run.set(pressInside, true))
      );
      const settlePress = def.task<[], void>(
        'settlePress',
        { policy: 'latest', lifetime: 'view' },
        async (task) => {
          // The release may reach the global listener before the one above.
          const waited = await task.await(delay, 0);
          if (waited.kind !== 'ok') return;
          if (!task.get(pressInside)) task.set(tapped, false);
          task.set(pressInside, false);
        }
      );
      def.event.onGlobal(
        'pointer.up',
        def.action('pointerReleasedAnywhere', (run) => run.start(settlePress))
      );
      def.event.onGlobal(
        'key.down',
        def.action<[KeyFacts], void>('focusOnHotkey', (run, event) => {
          if (event.key === run.get(hotkey)) focus.focusFirst();
        }),
        { preventDefault: (read, event) => event.key === read.get(hotkey) }
      );
      def.lifecycle.onUnmounted(
        def.action('viewportUnmounted', (run) => {
          run.set(hovered, false);
          run.set(hoveredIds, []);
          run.set(manualExpand, 'auto');
        })
      );

      return { position, expanded, paused, hasOpen, frontHeight, stackHeight };
    },
  });

const toastViewport = definePrototype({
  name: 'base-toast-viewport',
  setup() {
    asToastViewport();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastViewport;
