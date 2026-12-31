import {
  asAccessible,
  defineAsHook,
  definePrototype,
  list,
  tw,
  type ActionContext,
  type AsHook,
  type Definition,
  type DerivedHandle,
  type DismissReason,
  type PartRequestResult,
  type PresencePath,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupOverlayPresence, type OverlayPresence } from '../behaviors/overlay-presence';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import { clamp } from '../progress/range';
import { coast } from '../tools/coast';
import {
  DRAWER_CONTENT_CONTEXT,
  DRAWER_CONTEXT,
  DRAWER_FAMILY,
  DRAWER_SIDE_CONTEXT,
} from './authoring';
import { nearestPoint, setupDrawerExtent, type DrawerExtent } from './extent';
import { drawerPresenceTiming, type DrawerTiming } from './timing';
import type { DrawerExtentLength, DrawerSide } from './types';

type PresentationCurve = readonly [number, number, number, number];

const PLACE = { px: 0, rootText: 0, ownBox: 0 };
const AFTER = { px: 0, rootText: 0, ownBox: 1 };
const BEFORE = { px: 0, rootText: 0, ownBox: -1 };

/** The sheet of iOS 26.2, `experiments/apple-glass-reference/controls.md`. */
const SETTLE_RESPONSE = 0.344;
const SETTLE_DAMPING = 1;
/** Let go below the threshold, that sheet leaves with a small swing beyond its edge. */
const LEAVE_DAMPING = 0.8;
/** Shorter than the way of a free scroll: 510 px per second do not turn that sheet, 800 do. */
const COAST_SECONDS = 0.16;

export type DrawerContent = OverlayPresence & {
  open: DerivedHandle<boolean>;
  /** The edge that it lies on, or '' before it can be laid out. */
  side: DerivedHandle<DrawerSide | ''>;
  snapPoint: StateHandle<number>;
  dragging: StateHandle<boolean>;
  dragProgress: DerivedHandle<number>;
  /** Whether 1 is the snap point next to it, also while it is dragged. */
  full: DerivedHandle<boolean>;
  /** The layout carries it out from where a drag has let it go, so nothing else has to. */
  draggedOut: StateHandle<boolean>;
};

export type DrawerContentOptions = PanelOptions | SlidingPanelOptions;
/** Presence brings the panel in from its edge and takes it out there, with this curve. */
type SlidingPanelOptions = PanelOptions & { easing: PresentationCurve };
type PanelOptions = {
  timing: DrawerTiming;
  /** The largest size at the top and the bottom. At the sides it is 20 root-text. */
  maximum?: DrawerExtentLength;
  /** Room in px to the edge and to both sides. */
  inset?: number;
};

/** From beyond the edge that the panel lies on to its place. */
function edgePath(
  side: DerivedHandle<DrawerSide | '' | 'hand'>,
  easing: PresentationCurve
): PresencePath {
  return {
    closed: {
      translate: {
        source: side,
        cases: {
          top: [PLACE, BEFORE],
          bottom: [PLACE, AFTER],
          left: [BEFORE, PLACE],
          right: [AFTER, PLACE],
          // The layout carries it out from where the hand has let it go.
          hand: [PLACE, PLACE],
        },
      },
    },
    entered: { translate: [PLACE, PLACE] },
    easing,
  };
}

/** The panel of a Drawer. A library that draws it differently gives its options. */
export function setupDrawerContent(def: Definition, options: DrawerContentOptions): DrawerContent {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'content' });
  const requested = setupDrawerExtent(def, options.maximum ?? { unit: 'available', value: 1 });
  const props = def.props.define({
    dragDismissible: { type: 'boolean', default: true, empty: 'fallback' },
    dragDismissThreshold: { type: 'number', default: 0.25, empty: 'fallback' },
    inset: { type: 'number', default: options.inset ?? 0, empty: 'fallback' },
  });
  const drawer = def.context.consumeOptional(DRAWER_CONTEXT);

  // C-DRAWER-CONTENT-ADMISSION-0001: a panel that was laid out keeps its last extent when the
  // props ask for one that is not possible. A new one is only shown with an extent of its own.
  const extent = def.state.define<DrawerExtent>('extent', {
    initialize: (read) => read.get(requested),
  });
  const accepted = def.state.define<boolean>('extentAccepted', {
    initialize: (read) => read.get(requested).valid,
  });
  const extentValid = def.state.define<boolean>('extentValid', {
    initialize: (read) => read.get(requested).valid,
  });
  const snapPoint = def.state.define<number>('snapPoint', {
    initialize: (read) => {
      const first = read.get(requested);
      return first.intrinsic ? 1 : first.selection;
    },
  });
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.open && read.get(accepted);
  });
  const movable = def.derive<boolean>('movable', (read) => {
    const facts = read.get(drawer);
    return (
      facts.kind === 'some' &&
      !facts.value.disabled &&
      read.get(open) &&
      read.get(extentValid) &&
      (!read.get(extent).intrinsic || read.get(props.dragDismissible))
    );
  });

  const dragging = def.state.define<boolean>('dragging', { initialize: () => false });
  const draggedOut = def.state.define<boolean>('draggedOut', { initialize: () => false });
  /** Where the contact has caught the panel, and where it has brought it. */
  const caughtAt = def.state.define<number>('caughtAt', { initialize: () => 1 });
  const broughtTo = def.state.define<number>('broughtTo', { initialize: () => 1 });
  /** A release or a new snap point has moved it since it opened. Its way in belongs to presence. */
  const moved = def.state.define<boolean>('moved', { initialize: () => false });
  const epoch = def.state.define<number>('contactEpoch', { initialize: () => 0 });

  const lowest = def.derive<number>('lowestRest', (read) => list.at(read.get(extent).points, 0, 1));
  const dragProgress = def.derive<number>('dragProgress', (read) => {
    if (read.get(draggedOut) && !read.get(open)) return 0;
    if (read.get(dragging) || read.get(draggedOut)) return read.get(broughtTo);
    return read.get(snapPoint);
  });
  const full = def.derive<boolean>('full', (read) => {
    const now = read.get(extent);
    return (
      !now.intrinsic &&
      list.at(now.points, now.points.length - 1, 1) === 1 &&
      nearestPoint(now.points, read.get(dragProgress)) === 1
    );
  });
  const offsetPercentage = def.derive<number>('offsetPercentage', (read) => {
    const thousandths = (1 - read.get(dragProgress)) * 100000 + 0.5;
    return (thousandths - (thousandths % 1)) / 1000;
  });

  // The panel grows between its rest places. Below the lowest one it leaves by its edge in one piece.
  def.view.overlay({
    open,
    availableSpace: true,
    layerRole: 'drawer-content',
    availableLayout: {
      edge: def.derive<DrawerSide>('extentEdge', (read) => read.get(extent).side),
      extent: def.derive<'intrinsic' | 'fraction'>('extentMode', (read) =>
        read.get(extent).intrinsic ? 'intrinsic' : 'fraction'
      ),
      fraction: def.derive<number>('extentFraction', (read) =>
        clamp(read.get(dragProgress), read.get(lowest), 1)
      ),
      minimum: {
        unit: def.derive('minimumExtentUnit', (read) => read.get(extent).minimumUnit),
        value: def.derive<number>('minimumExtentValue', (read) => read.get(extent).minimumValue),
      },
      maximum: {
        unit: def.derive('maximumExtentUnit', (read) => read.get(extent).maximumUnit),
        value: def.derive<number>('maximumExtentValue', (read) => read.get(extent).maximumValue),
      },
      displacement: def.derive<number>('extentDisplacement', (read) =>
        clamp(1 - read.get(dragProgress) / read.get(lowest), 0, 1)
      ),
      inset: {
        size: def.derive<number>('extentInset', (read) =>
          read.get(props.inset) > 0 ? read.get(props.inset) : 0
        ),
        until: lowest,
      },
      settle: {
        when: def.derive<boolean>(
          'extentSettles',
          (read) =>
            read.get(moved) && !read.get(dragging) && (read.get(open) || read.get(draggedOut))
        ),
        response: SETTLE_RESPONSE,
        damping: def.derive<number>('extentSettleDamping', (read) =>
          read.get(draggedOut) && !read.get(open) ? LEAVE_DAMPING : SETTLE_DAMPING
        ),
      },
    },
  });

  const report = (run: ActionContext) => {
    if (run.get(drawer).kind === 'none') return;
    const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
    if (roots.length > 0)
      roots.at(0).call('admit', run.anatomy.order.idOfSelf(DRAWER_FAMILY), run.get(accepted));
  };
  const accept = (run: ActionContext, first: boolean) => {
    const next = run.get(requested);
    run.set(epoch, run.get(epoch) + 1);
    run.set(dragging, false);
    run.set(extentValid, next.valid);
    if (!next.valid) {
      if (first) run.set(accepted, false);
      return;
    }
    const restarts = first || !run.get(accepted) || run.get(extent).intrinsic !== next.intrinsic;
    const rests = next.intrinsic
      ? 1
      : next.controlled || restarts
        ? next.selection
        : nearestPoint(next.points, run.get(snapPoint));
    if (!restarts && run.get(open) && rests !== run.get(snapPoint)) run.set(moved, true);
    run.set(extent, next);
    run.set(snapPoint, rests);
    run.set(accepted, true);
  };
  def.observe(
    requested,
    def.action('acceptExtent', (run) => accept(run, false))
  );
  def.expose.method(
    'adopt',
    def.action('adopt', (run) => {
      accept(run, true);
      report(run);
    })
  );
  def.observe(accepted, def.action('reportExtent', report));
  def.lifecycle.onCreated(def.action('reportFirstExtent', report));

  const snapPointChange = def.expose.event<{ snapPoint: number; reason: string }>(
    'snapPointChange'
  );
  const snap = (run: ActionContext, to: number, reason: string) => {
    const now = run.get(extent);
    if (!run.get(movable) || now.intrinsic) return;
    const next = nearestPoint(now.points, to);
    if (next === run.get(snapPoint)) return;
    run.set(moved, true);
    if (!now.controlled) run.set(snapPoint, next);
    run.emit(snapPointChange, { snapPoint: next, reason });
  };
  def.expose.method(
    'requestSnapPoint',
    def.action<[value: number, reason?: string], void>(
      'requestSnapPoint',
      (run, value, reason = 'programmatic') => snap(run, value, reason)
    )
  );
  def.expose.method('snapTo', def.action<[number, string], void>('snapTo', snap));
  const hearAnswer = def.action<[PartRequestResult<boolean>], void>(
    'hearAnswer',
    (run, _answer) => {
      if (run.get(open)) run.set(draggedOut, false);
    }
  );
  const drag = def.action<[string, number, number, number], void>(
    'drag',
    (run, phase, way, speed, caught) => {
      if (phase === 'cancel' || !run.get(movable)) {
        run.set(dragging, false);
        return;
      }
      if (phase === 'start') {
        const from = caught >= 0 ? caught : run.get(snapPoint);
        run.set(draggedOut, false);
        run.set(caughtAt, from);
        run.set(broughtTo, from);
        run.set(dragging, true);
      } else if (!run.get(dragging)) return;
      const now = run.get(extent);
      const dismissible = run.get(props.dragDismissible);
      const least = run.get(lowest);
      const from = run.get(caughtAt);
      // Samples count in sizes of the panel, which has at least its lowest one.
      const size = now.intrinsic ? 1 : clamp(from, least, 1);
      const next = clamp(
        from + way * size,
        dismissible ? 0 : least,
        list.at(now.points, now.points.length - 1, 1)
      );
      run.set(broughtTo, next);
      if (phase !== 'end') return;
      run.set(dragging, false);
      run.set(moved, true);
      const threshold = clamp(run.get(props.dragDismissThreshold), 0, least);
      // The speed at release decides with the place: a short flick goes on to where it would rest.
      const rest = coast(next, speed * size, COAST_SECONDS);
      if (!dismissible || rest >= threshold) {
        snap(run, rest, 'drag.snap');
        return;
      }
      // It stays where the hand has left it until the owner has answered.
      run.set(draggedOut, true);
      const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
      if (roots.length > 0) roots.at(0).request('dismiss', hearAnswer, 'drag.dismiss');
    }
  );
  def.expose.method('drag', drag);
  def.observe(
    movable,
    def.action('letGo', (run) => {
      if (!run.get(movable)) run.set(dragging, false);
    })
  );
  def.observe(
    open,
    def.action('restartWay', (run) => {
      // Opened again on its way out, it enters like any other.
      if (run.get(open)) run.set(draggedOut, false);
      if (!run.get(draggedOut)) run.set(moved, false);
    })
  );

  def.expose.state('open', open);
  def.expose.state('snapPoint', snapPoint);
  def.expose.state('dragging', dragging);
  def.expose.state('dragProgress', dragProgress);
  def.expose.state('offsetPercentage', offsetPercentage);
  def.expose.state('extentValid', extentValid);
  def.expose.state('full', full);
  def.expose.state('draggedOut', draggedOut);

  const side = def.derive<DrawerSide | ''>('side', (read) =>
    read.get(accepted) ? read.get(extent).side : ''
  );
  def.context.provide(DRAWER_SIDE_CONTEXT, (read) => ({ side: read.get(side) }));
  def.context.provide(DRAWER_CONTENT_CONTEXT, (read) => {
    const now = read.get(extent);
    return {
      side: now.side,
      intrinsic: now.intrinsic,
      movable: read.get(movable),
      dismissible: read.get(props.dragDismissible),
      snapPoint: read.get(snapPoint),
      points: now.points,
      epoch: read.get(epoch),
    };
  });

  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    const roots = run.anatomy.order.partsOf(DRAWER_FAMILY, 'root');
    if (roots.length > 0)
      roots.at(0).call('request', false, reason, reason === 'escape' ? 'keyboard' : 'pointer');
  });
  def.view.boundary({ closeOnEscape: true, closeOnOutsidePress: true, onDismiss: dismiss });
  const focusReason = def.derive<OverlayFocusReason>('contentFocusReason', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' ? facts.value.focusReason : 'programmatic';
  });
  def.view.focusScope({
    entry: 'container',
    restore: 'previous',
    trap: true,
    loop: true,
    reason: focusReason,
  });
  def.view.scroll({ mode: 'vertical' });

  const timing =
    'easing' in options
      ? {
          ...options.timing,
          path: edgePath(
            def.derive<DrawerSide | '' | 'hand'>('wayOut', (read) =>
              read.get(draggedOut) ? 'hand' : read.get(side)
            ),
            options.easing
          ),
        }
      : options.timing;
  const presence = setupOverlayPresence(def, open, drawerPresenceTiming(def, drawer, timing));
  def.observe(
    presence.isPresent,
    def.action('endWayOut', (run) => {
      if (run.get(presence.isPresent)) return;
      run.set(draggedOut, false);
      run.set(moved, false);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('dropContact', (run) => {
      run.set(dragging, false);
      run.set(draggedOut, false);
      run.set(moved, false);
    })
  );

  // A framework can attach the title before the content. The subscription reports only what follows.
  const hasTitle = def.state.define<boolean>('hasTitle', { initialize: () => false });
  def.lifecycle.onCreated(
    def.action('seekTitle', (run) => {
      if (run.get(drawer).kind === 'none') return;
      run.set(hasTitle, run.anatomy.order.partsOf(DRAWER_FAMILY, 'title').length > 0);
    })
  );
  def.anatomy.subscribeParts(DRAWER_FAMILY, 'title', (run, titles) =>
    run.set(hasTitle, titles.length > 0)
  );
  const label = def.derive<string>('label', (read) => {
    const facts = read.get(drawer);
    return read.get(hasTitle) || facts.kind === 'none' ? '' : facts.value.a11yLabel;
  });
  const modal = def.derive<boolean>('modal', () => true);
  const accessible = asAccessible();
  accessible.part(DRAWER_FAMILY, { key: 'content' });
  accessible.role('dialog');
  accessible.name(label);
  accessible.state('modal', modal);
  accessible.relation('labelledBy', {
    target: { kind: 'part', family: DRAWER_FAMILY, role: 'title', key: 'title' },
  });
  accessible.relation('describedBy', {
    target: { kind: 'part', family: DRAWER_FAMILY, role: 'description', key: 'description' },
  });
  def.rule({
    when: () => true,
    style: tw('fixed min-w-0 min-h-0 content-start wrap-anywhere'),
  });
  // The layout measures the size of the content before the view is present.
  def.rule({
    when: (read) => !read.get(open) && !read.get(presence.isPresent),
    style: tw('hidden'),
  });
  return { ...presence, open, side, snapPoint, dragging, dragProgress, full, draggedOut };
}

export const asDrawerContent: AsHook<DrawerContent> = defineAsHook<DrawerContent>({
  name: 'as-drawer-content',
  setup: (def) => setupDrawerContent(def, { timing: { enterDuration: 300, leaveDuration: 200 } }),
});

const drawerContent = definePrototype({
  name: 'base-drawer-content',
  setup() {
    asDrawerContent();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerContent;
