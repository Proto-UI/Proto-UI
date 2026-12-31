import {
  axisGeometry,
  sameExtent,
  sameAxisTargets,
  validateAxisPolicy,
  type AxisGeometry as Geometry,
  createWebMoveGestureHost,
  isHtmlElement,
  observeDomDetach,
} from '@proto.ui/module-axis-input/web';
import type {
  AxisInputCancelReason,
  AxisInputConfig,
  AxisInputHost,
  AxisInputHostBinding,
  AxisInputHostLease,
  AxisInputSample,
  MoveGestureHost,
  MoveGestureHostLease,
  MoveGestureSample,
} from '@proto.ui/core';
import { readWebLayoutGap, readWebLayoutProgress } from '@proto.ui/module-positioning';

type Region = {
  geometry: Geometry;
  /** The vertical axis of a contact that follows both. */
  cross?: Geometry;
  left: number;
  top: number;
};
type Session = {
  region: Region;
  onSample: AxisInputHostBinding['onSample'];
  started: boolean;
  trace: { at: number; total: number }[];
};

/** How far back the speed at release is taken, in ms. A contact that rests longer has none. */
const VELOCITY_WINDOW = 80;
/** A shorter way than about one frame has no speed that means something. */
const VELOCITY_SPAN = 8;

function velocityAt(trace: Session['trace'], now: number, total: number): number {
  const last = trace[trace.length - 1];
  // The end usually repeats the place of the last move, a little later.
  const at = last?.total === total ? last.at : now;
  const first = trace.find((sample) => at - sample.at <= VELOCITY_WINDOW);
  if (!first || now - at > VELOCITY_WINDOW || at - first.at < VELOCITY_SPAN) return 0;
  return (total - first.total) / ((at - first.at) / 1000);
}

function webTarget(value: unknown): HTMLElement {
  if (!isHtmlElement(value))
    throw new TypeError('[AxisInput] Web host requires HTMLElement targets.');
  return value;
}
function ratios(sample: MoveGestureSample, axis: 'x' | 'y', geometry: Geometry) {
  const rawPosition = (sample.position[axis] - geometry.origin) / geometry.span;
  const delta = (sample.delta[axis] / geometry.deltaSpan) * geometry.sign;
  const totalDelta = (sample.totalDelta[axis] / geometry.deltaSpan) * geometry.sign;
  if (![rawPosition, delta, totalDelta].every(Number.isFinite)) return null;
  const position = Math.min(1, Math.max(0, geometry.sign === 1 ? rawPosition : 1 - rawPosition));
  return { position, delta, totalDelta };
}
function normalized(
  sample: MoveGestureSample,
  config: AxisInputConfig,
  { geometry, cross, left, top }: Region,
  phase: 'start' | 'move' | 'end'
): AxisInputSample | null {
  const along = ratios(sample, config.axis === 'vertical' ? 'y' : 'x', geometry);
  const across = cross && ratios(sample, 'y', cross);
  if (!along || across === null) return null;
  const { altKey, ctrlKey, metaKey, shiftKey, pressCount, input: pointerType } = sample;
  return Object.freeze({
    phase,
    ...along,
    ...(across ? { cross: across } : {}),
    contact: Object.freeze({
      x: sample.position.x - left,
      y: sample.position.y - top,
      distanceX: sample.totalDelta.x,
      distanceY: sample.totalDelta.y,
      pointerType,
      pressCount,
      altKey,
      ctrlKey,
      metaKey,
      shiftKey,
    }),
    ...(sample.originIndex !== undefined ? { originIndex: sample.originIndex } : {}),
  });
}
const sameBasis = (a: Geometry, b: Geometry) =>
  sameExtent(a.basisSpan!, b.basisSpan!, (a.basisError ?? 0) + (b.basisError ?? 0)) &&
  sameExtent(
    a.basisDeltaSpan!,
    b.basisDeltaSpan!,
    (a.basisDeltaError ?? 0) + (b.basisDeltaError ?? 0)
  );
function sameConfig(a: AxisInputConfig, b: AxisInputConfig): boolean {
  return (
    a.axis === b.axis &&
    a.direction === b.direction &&
    a.reverse === b.reverse &&
    a.disabled === b.disabled &&
    a.readOnly === b.readOnly &&
    (a.contactBasis ?? 'preserve-start') === (b.contactBasis ?? 'preserve-start') &&
    (a.activation ?? 'immediate') === (b.activation ?? 'immediate')
  );
}

function readTargets(binding: AxisInputHostBinding) {
  validateAxisPolicy(binding.config);
  return {
    input: webTarget(binding.inputTarget),
    geometryTarget: webTarget(binding.geometryTarget),
    travelTargets: binding.travelTargets?.map(webTarget),
    deltaBasis: binding.deltaBasisTargets?.map(webTarget),
    originTargets: binding.originTargets?.map(webTarget),
  };
}

/** Web-only conversion. The DOM and Move samples never leave this host. */
export function createWebAxisInputHost(
  move: MoveGestureHost = createWebMoveGestureHost()
): AxisInputHost {
  return {
    attach(initial): AxisInputHostLease {
      let binding = initial;
      let { input, geometryTarget, travelTargets, deltaBasis, originTargets } =
        readTargets(initial);
      let moveLease: MoveGestureHostLease | null = null;
      let session: Session | null = null;
      let pending: Region | null = null;
      let observer: MutationObserver | null = null;
      let basisFrame: { window: Window; id: number } | null = null;
      let epoch = 0;
      let disposed = false;
      const allTargets = () => [
        input,
        geometryTarget,
        ...(travelTargets ?? []),
        ...(deltaBasis ?? []),
        ...(originTargets ?? []),
      ];
      const detached = () => allTargets().some((part) => !part.isConnected);
      const stopObserver = () => {
        observer?.disconnect();
        observer = null;
        if (basisFrame) basisFrame.window.cancelAnimationFrame(basisFrame.id);
        basisFrame = null;
      };
      const terminate = (reason: AxisInputCancelReason) => {
        const old = session;
        session = null;
        pending = null;
        stopObserver();
        if (old?.started) old.onSample(Object.freeze({ phase: 'cancel', reason }));
      };
      const frameWindow = () => {
        const win = geometryTarget.ownerDocument.defaultView;
        return win &&
          typeof win.requestAnimationFrame === 'function' &&
          typeof win.cancelAnimationFrame === 'function'
          ? win
          : null;
      };
      const readGeometry = (): Region | null => {
        const { axis, ...config } = binding.config;
        const both = axis === 'both';
        // Two directions have no one travel or displacement basis.
        if (both && (travelTargets || deltaBasis)) return null;
        const geometry = axisGeometry(
          geometryTarget,
          { ...config, axis: both ? 'horizontal' : axis },
          travelTargets,
          deltaBasis
        );
        const cross = both
          ? axisGeometry(geometryTarget, { ...config, axis: 'vertical' })
          : undefined;
        if (!geometry || cross === null) return null;
        const { left, top } = geometryTarget.getBoundingClientRect();
        // A panel that keeps room to its edge counts its way from the edge.
        const room = both || travelTargets || deltaBasis ? 0 : readWebLayoutGap(geometryTarget);
        if (room) geometry.deltaSpan += room;
        return { geometry, ...(cross && { cross }), left, top };
      };
      const isCurrent = (current: Session, currentEpoch: number) =>
        !disposed && currentEpoch === epoch && session === current;
      const connect = () => {
        if (disposed || binding.config.disabled || binding.config.readOnly) return;
        const currentEpoch = epoch;
        const lease = move.attach({
          target: input,
          axis: binding.config.axis,
          activation: binding.config.activation ?? 'immediate',
          ...(originTargets ? { originTargets } : {}),
          shouldStart(sample) {
            if (
              disposed ||
              currentEpoch !== epoch ||
              !input.isConnected ||
              originTargets?.some((part) => !part.isConnected)
            )
              return false;
            if (binding.config.contactBasis === 'cancel-on-extent-change' && !frameWindow())
              return false;
            pending = readGeometry();
            return !!pending && !!normalized(sample, binding.config, pending, 'start');
          },
          onStart(sample) {
            if (disposed || currentEpoch !== epoch || !pending) return;
            session = { region: pending, onSample: binding.onSample, started: false, trace: [] };
            pending = null;
            const event = normalized(sample, binding.config, session.region, 'start');
            if (!event) {
              restart('invalid-geometry');
              return;
            }
            const current = session;
            current.trace.push({ at: sample.timestamp, total: 0 });
            if (!validBasis(current, currentEpoch)) return;
            observer = observeDomDetach(allTargets(), () => {
              if (session === current && currentEpoch === epoch && detached())
                restart('target-detached');
            });
            observeBasis(current, currentEpoch);
            if (!isCurrent(current, currentEpoch)) return;
            current.started = true;
            const layoutProgress = readWebLayoutProgress(geometryTarget);
            current.onSample(
              layoutProgress === undefined ? event : Object.freeze({ ...event, layoutProgress })
            );
          },
          onMove(sample) {
            receive(sample, 'move', currentEpoch);
          },
          onEnd(sample) {
            receive(sample, 'end', currentEpoch);
          },
          onCancel(reason) {
            if (currentEpoch === epoch) terminate(reason);
          },
        });
        if (disposed || currentEpoch !== epoch) lease.dispose();
        else moveLease = lease;
      };
      const restart = (reason: AxisInputCancelReason) => {
        const currentEpoch = ++epoch;
        const lease = moveLease;
        moveLease = null;
        lease?.dispose();
        terminate(reason);
        if (currentEpoch === epoch) connect();
      };
      const validBasis = (current: Session, currentEpoch: number): boolean => {
        if (!isCurrent(current, currentEpoch)) return false;
        if (detached()) {
          restart('target-detached');
          return false;
        }
        const live = readGeometry();
        if (!isCurrent(current, currentEpoch)) return false;
        if (!live) {
          restart('invalid-geometry');
          return false;
        }
        if (
          binding.config.contactBasis === 'cancel-on-extent-change' &&
          (!sameBasis(live.geometry, current.region.geometry) ||
            (live.cross && !sameBasis(live.cross, current.region.cross!)))
        ) {
          restart('basis-changed');
          return false;
        }
        return true;
      };
      const observeBasis = (current: Session, currentEpoch: number) => {
        if (binding.config.contactBasis !== 'cancel-on-extent-change') return;
        const win = frameWindow();
        if (!win) {
          restart('invalid-geometry');
          return;
        }
        const tick = () => {
          // A cancelled callback can still arrive; it belongs to this contact, not the next one.
          if (!isCurrent(current, currentEpoch)) return;
          basisFrame = null;
          if (!validBasis(current, currentEpoch)) return;
          basisFrame = { window: win, id: win.requestAnimationFrame(tick) };
        };
        basisFrame = { window: win, id: win.requestAnimationFrame(tick) };
      };
      const receive = (sample: MoveGestureSample, phase: 'move' | 'end', currentEpoch: number) => {
        const current = session;
        if (!current || !validBasis(current, currentEpoch)) return;
        const event = normalized(sample, binding.config, current.region, phase);
        if (!event) {
          restart('invalid-geometry');
          return;
        }
        if (phase === 'end') {
          session = null;
          stopObserver();
        }
        if (event.phase !== 'end') {
          if (event.phase === 'move') {
            current.trace.push({ at: sample.timestamp, total: event.totalDelta });
            if (current.trace.length > 32) current.trace.shift();
          }
          return current.onSample(event);
        }
        const velocity = velocityAt(current.trace, sample.timestamp, event.totalDelta);
        current.onSample(Object.freeze({ ...event, velocity }));
      };
      connect();
      return {
        update(next) {
          if (disposed) return;
          const targets = readTargets(next);
          const replaced =
            input !== targets.input ||
            geometryTarget !== targets.geometryTarget ||
            !sameAxisTargets(targets.travelTargets, travelTargets) ||
            !sameAxisTargets(targets.deltaBasis, deltaBasis) ||
            !sameAxisTargets(targets.originTargets, originTargets);
          const changed = !sameConfig(binding.config, next.config);
          binding = next;
          ({ input, geometryTarget, travelTargets, deltaBasis, originTargets } = targets);
          if (replaced || changed)
            restart(
              replaced
                ? 'target-replaced'
                : next.config.disabled || next.config.readOnly
                  ? 'disabled'
                  : 'configuration-changed'
            );
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          restart('disposed');
        },
      };
    },
  };
}
