import {
  type AnatomyPartView,
  type AvailableLayoutBinding,
  type AxisInputSample,
  type DefHandle,
  type RunHandle,
  type OwnedStateHandle,
} from '@proto.ui/core';
import {
  DRAWER_CONTEXT,
  DRAWER_CONTENT_CONTEXT,
  DRAWER_FAMILY,
  createDrawerContentInstanceId,
  requestDrawerOpen,
  type DrawerContextValue,
} from './shared';
import type { DrawerContentProps, DrawerContentExposes } from './types';
import { drawerExtentModel } from './extent-model';
import { coast } from '../tools';
export { drawerExtentModel } from './extent-model';

/** The sheet of iOS 26.2, `experiments/apple-glass-reference/controls.md`. */
const SETTLE = { response: 0.344, damping: 1 };
/** Let go below the threshold, that sheet leaves with a small swing beyond its edge. */
const LEAVE_DAMPING = 0.8;
/** Shorter than the way of a free scroll: 510 px per second do not turn that sheet, 800 do. */
const COAST_SECONDS = 0.16;

function nearest(points: readonly number[], value: number): number {
  // The accepted extent model always supplies at least one resting point.
  const finite = Number.isFinite(value) ? value : points[points.length - 1]!;
  return points.reduce((best, point) =>
    Math.abs(point - finite) <= Math.abs(best - finite) ? point : best
  );
}
export function setupDrawerSnap(
  def: DefHandle<DrawerContentProps, DrawerContentExposes>,
  side: OwnedStateHandle<string>,
  onAdmissionChange: (admitted: boolean) => void
) {
  def.props.define({
    snapPoints: { type: 'object', empty: 'fallback' },
    snapPoint: { type: 'number', empty: 'fallback' },
    defaultSnapPoint: { type: 'number', empty: 'fallback' },
    minExtent: { type: 'object', empty: 'fallback' },
    maxExtent: { type: 'object', empty: 'fallback' },
    dragDismissible: { type: 'boolean', empty: 'fallback' },
    dragDismissThreshold: { type: 'number', empty: 'fallback' },
    inset: { type: 'number', empty: 'fallback' },
  });
  def.props.setDefaults({
    dragDismissible: true,
    dragDismissThreshold: 0.25,
    maxExtent: { unit: 'available', value: 1 },
    inset: 0,
  });
  const snapPoint = def.state.numberRange('snapPoint', 1, { min: 0, max: 1, clamp: true });
  const dragProgress = def.state.numberRange('dragProgress', 1, { min: 0, max: 1, clamp: true });
  const dragging = def.state.bool('dragging', false);
  const offsetPercentage = def.state.numberRange('offsetPercentage', 0, {
    min: 0,
    max: 100,
    clamp: true,
  });
  const extentValid = def.state.bool('extentValid', false);
  const admitted = def.state.bool('contentAdmitted', false);
  const instanceId = createDrawerContentInstanceId();
  let ownerId: string | null = null;
  let lastRootId: string | null = null;
  let leaseGeneration = 0;
  let admissionRoot: AnatomyPartView | null = null;
  let initialized = false;
  let registering = false;
  let declarationDisposed = false;
  const readRootContext = (run: RunHandle<DrawerContentProps>): DrawerContextValue | null => {
    try {
      return run.context.read(DRAWER_CONTEXT);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
      throw error;
    }
  };
  const releaseRootAdmission = (root: AnatomyPartView | null, generation: number) => {
    // Re-read the original declaration after local callbacks: it may have
    // retired synchronously, while a still-live former Root still owns its lease.
    const release = root?.getExpose('__releaseContent') as
      | ((id: string, generation: number) => void)
      | null;
    if (typeof release === 'function') release(instanceId, generation);
  };
  const releaseAdmission = () => {
    const root = admissionRoot,
      oldGeneration = leaseGeneration;
    admissionRoot = null;
    leaseGeneration = 0;
    ownerId = null;
    try {
      admitted.set(false, 'reason: drawer declaration released');
      onAdmissionChange(false);
    } catch (error) {
      try {
        releaseRootAdmission(root, oldGeneration);
      } catch (releaseError) {
        throw new AggregateError(
          [error, releaseError],
          '[Drawer] Content and Root release failed.'
        );
      }
      throw error;
    }
    releaseRootAdmission(root, oldGeneration);
  };
  const admit = (run: RunHandle<DrawerContentProps>) => {
    if (declarationDisposed) throw new Error('[Drawer] Disposed Content cannot acquire admission.');
    const rootCtx = readRootContext(run);
    if (!rootCtx) return;
    const rootId = rootCtx.rootId;
    if (registering || (ownerId === rootId && leaseGeneration > 0)) return;
    const root = run.anatomy.partsOf(DRAWER_FAMILY, 'root')[0];
    const register = root?.getExpose('__admitContent');
    const release = root?.getExpose('__releaseContent');
    if (!root || typeof register !== 'function' || typeof release !== 'function')
      throw new Error('[Drawer] Content requires its Root admission methods.');
    registering = true;
    ownerId = rootId;
    try {
      leaseGeneration = register(instanceId) as number;
      admissionRoot = root;
      if (declarationDisposed || readRootContext(run)?.rootId !== rootId)
        throw new Error('[Drawer] Content owner changed during admission.');
      admitted.set(true, 'reason: drawer declaration admitted');
      onAdmissionChange(true);
    } catch (error) {
      try {
        releaseAdmission();
      } catch (releaseError) {
        throw new AggregateError([error, releaseError], '[Drawer] Admission and cleanup failed.');
      }
      throw error;
    } finally {
      registering = false;
    }
  };
  const layoutEnabled = def.state.bool('availableExtent', true);
  const extent = def.state.enum('extentMode', 'intrinsic', {
    options: ['intrinsic', 'fraction'] as const,
  });
  const edge = def.state.enum('extentEdge', 'bottom', {
    options: ['top', 'right', 'bottom', 'left'] as const,
  });
  const units = ['logical', 'root-text', 'available', 'available-minus-root-text'] as const;
  const minimumUnit = def.state.enum('minimumExtentUnit', 'logical', { options: units });
  const maximumUnit = def.state.enum('maximumExtentUnit', 'available', { options: units });
  const minimumValue = def.state.numberRange('minimumExtentValue', 0, {
    min: 0,
    max: Number.MAX_VALUE,
  });
  const maximumValue = def.state.numberRange('maximumExtentValue', 1, {
    min: 0,
    max: Number.MAX_VALUE,
  });
  const displacement = def.state.numberRange('extentDisplacement', 0, {
    min: 0,
    max: 1,
    clamp: true,
  });
  const fraction = def.state.numberRange('extentFraction', 1, { min: 0, max: 1, clamp: true });
  const settles = def.state.bool('extentSettles', false);
  const settleDamping = def.state.numberRange('extentSettleDamping', SETTLE.damping, {
    min: 0.1,
    max: 1,
  });
  const inset = def.state.numberRange('extentInset', 0, { min: 0, max: Number.MAX_VALUE });
  const lowestFraction = def.state.numberRange('extentLowest', 1, { min: 0, max: 1, clamp: true });
  const full = def.state.bool('full', false);
  const draggedOut = def.state.bool('draggedOut', false);
  const layout: AvailableLayoutBinding = {
    enabled: layoutEnabled,
    edge,
    extent,
    fraction,
    minimum: { unit: minimumUnit, value: minimumValue },
    maximum: { unit: maximumUnit, value: maximumValue },
    displacement,
    inset: { size: inset, until: lowestFraction },
    settle: { when: settles, response: SETTLE.response, damping: settleDamping },
  };
  def.expose.state('offsetPercentage', offsetPercentage);
  def.expose.state('snapPoint', snapPoint);
  def.expose.state('dragProgress', dragProgress);
  def.expose.state('dragging', dragging);
  def.expose.state('extentValid', extentValid);
  def.expose.state('full', full);
  def.expose.state('draggedOut', draggedOut);
  def.expose.event('snapPointChange', { payload: 'json' });
  def.context.provide(DRAWER_CONTENT_CONTEXT, {
    side: 'bottom',
    open: false,
    disabled: false,
    snapPoint: 1,
    snapPoints: [1],
    dismissible: true,
    extentMode: 'intrinsic',
    extentValid: false,
    contactRevision: 0,
  });
  let currentRun: RunHandle<DrawerContentProps> | null = null;
  let viewEpoch = 0;
  let requestSequence = 0;
  // State and Context subscribers may replace the view or logical Root owner.
  // Keep every continuation bound to the owner that accepted its input.
  const captureOwner = () => {
    const epoch = viewEpoch;
    const owner = ownerId;
    const generation = leaseGeneration;
    return () =>
      currentRun !== null &&
      !declarationDisposed &&
      viewEpoch === epoch &&
      ownerId === owner &&
      leaseGeneration === generation;
  };
  let points = [1],
    start = 1,
    rootOpen = false,
    rootDisabled = false,
    accepted = false,
    controlled = false,
    contactRevision = 0;
  const render = (run: RunHandle<DrawerContentProps>, isCurrent = captureOwner()) => {
    if (!isCurrent()) return;
    offsetPercentage.set(
      Math.round((1 - dragProgress.get()) * 100000) / 1000,
      'reason: drawer continuous percentage projection'
    );
    if (!isCurrent()) return;
    run.context.update(DRAWER_CONTENT_CONTEXT, {
      side: side.get() as 'top' | 'right' | 'bottom' | 'left',
      open: rootOpen && accepted,
      disabled: rootDisabled,
      snapPoint: snapPoint.get(),
      snapPoints: points,
      dismissible: run.props.get().dragDismissible !== false,
      extentMode: extent.get(),
      extentValid: extentValid.get(),
      contactRevision,
    });
  };
  // The panel grows between its rest places. Below the lowest one it leaves by its edge in one piece.
  const show = (progress: number, isCurrent: () => boolean) => {
    dragProgress.set(progress, 'reason: drawer progress');
    if (!isCurrent()) return;
    const lowest = extent.get() === 'intrinsic' ? 1 : points[0]!;
    fraction.set(Math.max(progress, lowest), 'reason: drawer drawn extent');
    if (!isCurrent()) return;
    displacement.set(Math.max(0, 1 - progress / lowest), 'reason: drawer way out of its edge');
    if (!isCurrent()) return;
    full.set(
      extent.get() === 'fraction' && points.at(-1) === 1 && nearest(points, progress) === 1,
      'reason: drawer rests at its full extent, or is nearest to it'
    );
  };
  let retainingDismissal = false;
  const keep = () => {
    retainingDismissal = false;
    draggedOut.set(false, 'reason: drawer way out is over');
    settleDamping.set(SETTLE.damping, 'reason: drawer settles');
  };
  const cancel = (isCurrent = captureOwner()) => {
    if (!isCurrent()) return;
    const run = currentRun!;
    if (retainingDismissal) {
      render(run, isCurrent);
      return;
    }
    dragging.set(false, 'reason: drawer drag cancelled');
    if (!isCurrent()) return;
    show(extent.get() === 'intrinsic' ? 1 : snapPoint.get(), isCurrent);
    if (!isCurrent()) return;
    render(run, isCurrent);
  };
  const request = (next: number, reason: string) => {
    const run = currentRun;
    if (
      !run ||
      declarationDisposed ||
      !rootOpen ||
      rootDisabled ||
      !extentValid.get() ||
      extent.get() !== 'fraction'
    )
      return;
    const value = nearest(points, next);
    if (value === snapPoint.get()) return;
    const owns = captureOwner();
    const sequence = ++requestSequence;
    const isCurrent = () => owns() && sequence === requestSequence;
    settles.set(true, 'reason: drawer snap change');
    if (!isCurrent()) return;
    if (!controlled) snapPoint.set(value, 'reason: drawer snap request');
    if (!isCurrent()) return;
    show(snapPoint.get(), isCurrent);
    if (!isCurrent()) return;
    render(run, isCurrent);
    if (!isCurrent()) return;
    run.expose.emit('snapPointChange', { snapPoint: value, reason });
  };
  def.expose.method('requestSnapPoint', (next, reason = 'programmatic') => request(next, reason));
  def.expose.method('__onAxisInput', (sample: AxisInputSample) => {
    const run = currentRun;
    if (!run || declarationDisposed) return;
    const isCurrent = captureOwner();
    if (sample.phase === 'cancel' || !rootOpen || rootDisabled || !extentValid.get()) {
      cancel(isCurrent);
      return;
    }
    const intrinsic = extent.get() === 'intrinsic';
    if (intrinsic && run.props.get().dragDismissible === false) {
      cancel(isCurrent);
      return;
    }
    if (sample.phase === 'start') {
      keep();
      start = sample.layoutProgress ?? (intrinsic ? 1 : snapPoint.get());
      dragging.set(true, 'reason: drawer drag start');
      if (!isCurrent()) return;
    }
    if (!dragging.get()) return;
    const lowerBound = intrinsic ? 0 : run.props.get().dragDismissible === false ? points[0]! : 0;
    // Samples count in sizes of the panel, which has at least its lowest one.
    const size = intrinsic ? 1 : Math.max(start, points[0]!);
    const next = Math.max(
      lowerBound,
      Math.min(intrinsic ? 1 : points[points.length - 1]!, start + sample.totalDelta * size)
    );
    show(next, isCurrent);
    if (!isCurrent()) return;
    // Only now, so that a hand which catches the panel on its way finds it where it is.
    settles.set(false, 'reason: drawer follows the hand');
    if (!isCurrent()) return;
    render(run, isCurrent);
    if (!isCurrent()) return;
    if (sample.phase !== 'end') return;
    settles.set(true, 'reason: drawer released');
    if (!isCurrent()) return;
    dragging.set(false, 'reason: drawer drag end');
    if (!isCurrent()) return;
    const configured = run.props.get().dragDismissThreshold;
    const ceiling = intrinsic ? 1 : points[0]!;
    const threshold =
      typeof configured === 'number' && Number.isFinite(configured)
        ? Math.max(0, Math.min(ceiling, configured))
        : Math.min(ceiling, 0.25);
    // The speed at release decides with the place: a short flick goes on to where it would rest.
    const rest = coast(next, sample.velocity && sample.velocity * size, COAST_SECONDS);
    if (run.props.get().dragDismissible !== false && rest < threshold) {
      // 请求会同步触发 Root、Handle 和视图回调，必须先保留预览。
      retainingDismissal = true;
      draggedOut.set(true, 'reason: drawer leaves from the hand');
      requestDrawerOpen(run, false, 'drag.dismiss', 'pointer');
      if (!isCurrent()) return;
      if (!readRootContext(run)?.open) {
        settleDamping.set(LEAVE_DAMPING, 'reason: drawer leaves from the hand');
        if (isCurrent()) show(0, isCurrent);
        return;
      }
      keep();
    } else if (!intrinsic) request(rest, 'drag.snap');
    if (!isCurrent()) return;
    cancel(isCurrent);
  });
  const sync = (run: RunHandle<DrawerContentProps>, created = false) => {
    currentRun = run;
    const props = run.props.get(),
      raw = run.props.getRaw();
    const nextSide = props.side ?? 'bottom';
    const validSide = ['top', 'right', 'bottom', 'left'].includes(nextSide);
    const horizontal = nextSide === 'left' || nextSide === 'right';
    const model = drawerExtentModel({
      snapPoints: raw.snapPoints,
      snapPoint: raw.snapPoint,
      defaultSnapPoint: raw.defaultSnapPoint,
      side: nextSide,
      minExtent: raw.minExtent ?? props.minExtent,
      maxExtent: raw.maxExtent ?? (horizontal ? undefined : props.maxExtent),
    });
    contactRevision++;
    if (!validSide || model.status === 'invalid') {
      extentValid.set(false, 'reason: rejected drawer extent input');
      cancel();
      if (!accepted)
        throw new TypeError(
          `[Drawer] Invalid initial extent configuration: ${!validSide ? 'side' : model.status === 'invalid' ? model.reason : 'unknown'}.`
        );
      return;
    }
    const room = props.inset;
    inset.set(
      typeof room === 'number' && Number.isFinite(room) ? Math.max(0, room) : 0,
      'reason: drawer room to the edges'
    );
    const previousMode = extent.get();
    side.set(nextSide, 'reason: drawer accepted edge');
    edge.set(nextSide, 'reason: drawer accepted layout edge');
    if (model.status === 'ready') {
      extent.set(model.mode, 'reason: drawer accepted extent mode');
      points = model.mode === 'intrinsic' ? [1] : model.points;
      lowestFraction.set(points[0]!, 'reason: drawer lowest rest place');
      controlled = model.controlled;
      minimumUnit.set(model.minimum.unit, 'reason: drawer accepted minimum unit');
      minimumValue.set(model.minimum.value, 'reason: drawer accepted minimum');
      maximumUnit.set(model.maximum.unit, 'reason: drawer accepted maximum unit');
      maximumValue.set(model.maximum.value, 'reason: drawer accepted maximum');
      const selection =
        model.mode === 'intrinsic'
          ? 1
          : model.controlled || created || previousMode !== model.mode
            ? model.selection!
            : nearest(points, snapPoint.get());
      if (!created && rootOpen && previousMode === model.mode && selection !== snapPoint.get())
        settles.set(true, 'reason: drawer controlled snap change');
      snapPoint.set(selection, 'reason: drawer accepted snap owner');
    }
    accepted = true;
    if (initialized) admit(run);
    extentValid.set(true, 'reason: drawer valid extent configuration');
    cancel();
  };
  const reconcileRoot = (run: RunHandle<DrawerContentProps>, fallback?: DrawerContextValue) => {
    currentRun = run;
    const ctx = readRootContext(run) ?? fallback ?? null;
    if (!ctx) {
      rootOpen = false;
      rootDisabled = false;
      cancel();
      return;
    }
    if (
      initialized &&
      !registering &&
      ((ownerId !== null && ownerId !== ctx.rootId) ||
        (ownerId === null && lastRootId !== ctx.rootId))
    ) {
      if (ownerId !== null) releaseAdmission();
      keep();
      lastRootId = ctx.rootId;
      accepted = false;
      sync(run, true);
    }
    const latest = readRootContext(run) ?? ctx;
    const returns = !rootOpen && latest.open && latest.contentAdmitted;
    rootOpen = latest.open && latest.contentAdmitted;
    // Opened again on its way out: it enters like any other.
    if (returns && retainingDismissal) {
      keep();
      settles.set(false, 'reason: drawer opened again');
      cancel();
    }
    rootDisabled = latest.disabled;
    if (!rootOpen && !retainingDismissal) settles.set(false, 'reason: drawer closed');
    if (!rootOpen || rootDisabled) cancel();
    else render(run);
  };
  def.context.subscribe(DRAWER_CONTEXT, (run, next) => {
    reconcileRoot(run, next);
  });
  def.lifecycle.onCreated((run) => {
    const root = readRootContext(run);
    initialized = true;
    lastRootId = root?.rootId ?? null;
    rootOpen = root ? root.open && root.contentAdmitted : false;
    rootDisabled = root ? root.disabled : false;
    sync(run, true);
    const latest = readRootContext(run);
    if (latest) {
      rootOpen = latest.open && latest.contentAdmitted;
      rootDisabled = latest.disabled;
      if (!rootOpen || rootDisabled) cancel();
      else render(run);
    }
  });
  def.lifecycle.onBeforeDispose(() => {
    viewEpoch++;
    currentRun = null;
    declarationDisposed = true;
    try {
      releaseAdmission();
    } finally {
      currentRun = null;
    }
  });
  def.lifecycle.onMounted((run) => {
    viewEpoch++;
    reconcileRoot(run);
  });
  def.lifecycle.onUpdated((run) => {
    reconcileRoot(run);
  });
  def.props.watch(
    [
      'snapPoints',
      'snapPoint',
      'side',
      'minExtent',
      'maxExtent',
      'dragDismissible',
      'dragDismissThreshold',
      'inset',
    ],
    (run) => sync(run)
  );
  def.lifecycle.onUnmounted(() => {
    keep();
    const epoch = ++viewEpoch;
    currentRun = null;
    dragging.set(false, 'reason: drawer view detached');
    if (viewEpoch !== epoch || declarationDisposed) return;
    show(
      extent.get() === 'intrinsic' ? 1 : snapPoint.get(),
      () => viewEpoch === epoch && !declarationDisposed
    );
  });
  return {
    snapPoint,
    dragging,
    dragProgress,
    offsetPercentage,
    extentValid,
    admitted,
    layout,
    settleDismissal() {
      if (!retainingDismissal) return;
      keep();
      if (rootOpen) settles.set(true, 'reason: drawer dismissal reversed');
      cancel();
    },
    hasAccepted: () => accepted,
  };
}
