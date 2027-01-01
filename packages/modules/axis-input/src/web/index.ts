import {
  consumePointerEvent,
  isPointerAvailable,
  ownsPointer,
  reservePointer,
  retirePointer,
  withPointerCapture,
  type PointerOwnership,
} from '@proto.ui/module-base/web/pointer-ownership';

import type { AxisContactFacts } from '@proto.ui/core';
import { webEdgeLayouts } from '@proto.ui/module-base';
import { axisGeometry, recognizeAxisDirection, sameExtent, type AxisGeometry } from './geometry';
import { sameAxisTargets } from '../policy';
import { createPressCounter, pressKeys } from './press';
import { speedAt, traceMove, type SpeedTrace } from './speed';

export * from './geometry';
export * from '../policy';
export * from './web-move-gesture-host';
export * from './web-move-click-arbitration';
export * from './pointer-sample';
export * from './dom';
export * from './speed';

export type AxisSample = AxisContactFacts & {
  readonly generation: number;
  readonly revision: number;
  readonly phase: 'start' | 'move' | 'end' | 'cancel';
  readonly reason: string;
  readonly ratioX: number;
  readonly ratioY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly totalX: number;
  readonly totalY: number;
  /** Only at `end`, in `totalX` and `totalY` per second. */
  readonly velocityX: number;
  readonly velocityY: number;
  /** Only at `start`: the drawn share of a panel whose edge layout settles, otherwise -1. */
  readonly layoutProgress: number;
  /** The place of the part that the contact began on among the origin parts, or -1. */
  readonly originIndex: number;
};
export interface AxisLayoutFrame {
  readonly generation: number;
  readonly revision: number;
  readonly bounds: DOMRect;
  readonly measurable: boolean;
  readonly root?: HTMLElement;
}
export interface AxisGeometryHost {
  current(): AxisLayoutFrame | undefined;
  listen(signal: AbortSignal, listener: (frame: AxisLayoutFrame) => void): void;
}

/** The axes that count down, one bit each. */
const FLIP_X = 1;
const FLIP_Y = 2;

export interface AxisPolicy {
  /** `directional` leaves the contact alone until it has moved along the axis. One axis only. */
  readonly activation?: 'immediate' | 'directional';
  readonly contactBasis?: 'preserve-start' | 'cancel-on-extent-change';
  /** The handle that travels inside the root, or the parts it goes along. One axis only. */
  readonly travel?: () => readonly HTMLElement[];
  /** The part that is measured in place of the root. Of several it is the first. */
  readonly region?: () => readonly HTMLElement[];
  /** The parts that a contact can begin on, in their order. */
  readonly origin?: () => readonly HTMLElement[];
  /** The parts whose sizes together are the whole way of a movement. One axis only. */
  readonly deltaBasis?: () => readonly HTMLElement[];
}

/** The frames of a part that listens, with the place of the one that it measures. */
function regionGeometry(
  own: AxisGeometryHost,
  region: () => readonly HTMLElement[]
): AxisGeometryHost {
  const place = (frame: AxisLayoutFrame): AxisLayoutFrame => {
    const [root] = region();
    if (!root?.isConnected) return { ...frame, root: undefined, measurable: false };
    return {
      generation: frame.generation,
      revision: frame.revision,
      root,
      bounds: root.getBoundingClientRect(),
      measurable: root.getClientRects().length > 0,
    };
  };
  return {
    current() {
      const frame = own.current();
      return frame && place(frame);
    },
    listen: (signal, listener) => own.listen(signal, (frame) => listener(place(frame))),
  };
}

/** The nearest of these parts on the way of the press, or -1. */
function startsOn(path: readonly EventTarget[] = [], parts: readonly HTMLElement[] = []): number {
  for (const target of path) {
    const index = parts.indexOf(target as HTMLElement);
    if (index >= 0) return index;
  }
  return -1;
}

const dragged = new WeakSet<Event>();
/** Skip a press whose contact a directional axis recognized as a movement. */
export const unlessDragged = (press: (event: Event) => void) => (event: Event) => {
  if (!dragged.has(event)) press(event);
};

export function bindAxis(
  own: AxisGeometryHost,
  root: HTMLElement,
  signal: AbortSignal,
  fixedMode: string,
  options: () => {
    /** The axis of the next gesture, where it follows an input. A new value ends the current one. */
    mode?: string;
    reverse?: boolean;
    disabled?: boolean;
    readOnly?: boolean;
    direction?: string;
    contactBasis?: string;
    /** A new value ends the current gesture. */
    epoch?: number;
  },
  report: (sample: AxisSample) => void,
  { activation, contactBasis, travel, region, origin, deltaBasis }: AxisPolicy = {}
) {
  const geometry = region ? regionGeometry(own, region) : own;
  const directional = activation === 'directional';
  type FrameIdentity = {
    generation: number;
    revision: number;
    root: HTMLElement | undefined;
  };
  type Pending = {
    id: number;
    lease?: PointerOwnership;
    frame?: FrameIdentity;
    invalidated: boolean;
    captureAttempted: boolean;
    /** Recognition outlives the pointerdown event. */
    waiting?: boolean;
    inputDocument: Document | undefined;
    geometryDocument: Document | undefined;
  };
  type Parts = readonly HTMLElement[] | undefined;
  type Measured = AxisGeometry & { travel: Parts; origins: Parts; basis: Parts };
  type Contact = {
    id: number;
    /** The top left corner of the region, whatever part of it the travel takes. */
    corner: { left: number; top: number };
    lease: PointerOwnership;
    bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
    /** The px between a panel and its edge, which belong to the way along the axis. */
    gap: number;
    measured: Measured | undefined;
    generation: number;
    inputDocument: Document;
    geometryRoot: HTMLElement | undefined;
    geometryDocument: Document | undefined;
    firstX: number;
    firstY: number;
    x: number;
    y: number;
    policy: Policy;
    traceX: SpeedTrace;
    traceY: SpeedTrace;
    last: AxisSample;
  };
  type Policy = {
    readonly mode: string;
    readonly flip: number;
    readonly epoch: number | undefined;
    readonly contactBasis: string;
  };
  const config = () => {
    const inputs = options();
    const { mode = fixedMode, reverse = false, disabled, readOnly, direction, epoch } = inputs;
    const flipX = reverse !== (mode !== 'vertical' && direction === 'rtl');
    const policy: Policy = {
      mode,
      flip: (flipX ? FLIP_X : 0) | (reverse ? FLIP_Y : 0),
      epoch,
      contactBasis: inputs.contactBasis ?? contactBasis ?? 'preserve-start',
    };
    return { disabled: disabled || readOnly, policy };
  };
  const samePolicy = (a: Policy, b: Policy) =>
    a.mode === b.mode &&
    a.flip === b.flip &&
    a.contactBasis === b.contactBasis &&
    Object.is(a.epoch, b.epoch);
  /** The travel and basis of a contact, or undefined where the handle or its box is unusable. */
  const measure = ({ mode, contactBasis }: Policy): Measured | undefined => {
    const handles = travel?.();
    if (handles && !handles.length) return;
    const origins = origin?.();
    const basis = deltaBasis?.();
    const facts = axisGeometry(
      region?.()[0] ?? root,
      { axis: mode === 'vertical' ? 'vertical' : 'horizontal', contactBasis },
      handles,
      basis
    );
    return facts ? { ...facts, travel: handles, origins, basis } : undefined;
  };
  const basisFailure = (measured: Measured, policy: Policy) => {
    const now = measure(policy);
    if (!now) return 'invalid-geometry';
    if (
      !sameAxisTargets(now.travel, measured.travel) ||
      !sameAxisTargets(now.origins, measured.origins) ||
      !sameAxisTargets(now.basis, measured.basis)
    )
      return 'target-replaced';
    if (now.basisSpan === undefined) return;
    const error = (now.basisError ?? 0) + (measured.basisError ?? 0);
    const deltaError = (now.basisDeltaError ?? 0) + (measured.basisDeltaError ?? 0);
    if (
      !sameExtent(now.basisSpan, measured.basisSpan!, error) ||
      !sameExtent(now.basisDeltaSpan!, measured.basisDeltaSpan!, deltaError)
    )
      return 'basis-changed';
  };
  const countPress = createPressCounter();
  let pending: Pending | undefined;
  let contact: Contact | undefined;
  let releasing = false;
  let geometryNotifications = 0;

  const matchesFrame = (identity: FrameIdentity, frame: AxisLayoutFrame | undefined) =>
    !!frame?.measurable &&
    frame.generation === identity.generation &&
    frame.revision === identity.revision &&
    frame.root === identity.root;
  const connected = (
    inputDocument: Document,
    geometryRoot: HTMLElement | undefined,
    geometryDocument: Document | undefined
  ) =>
    root.isConnected &&
    root.ownerDocument === inputDocument &&
    (!geometryRoot ||
      (geometryRoot.isConnected && geometryRoot.ownerDocument === geometryDocument));
  const pendingIsLive = (attempt: Pending) =>
    pending === attempt &&
    !attempt.invalidated &&
    !signal.aborted &&
    !!attempt.lease &&
    ownsPointer(attempt.lease);
  const invalidatePending = (id?: number) => {
    const attempt = pending;
    if (!attempt || (id !== undefined && attempt.id !== id)) return;
    attempt.invalidated = true;
    if (attempt.waiting) pending = undefined;
    if (attempt.lease) retirePointer(attempt.lease);
  };
  const release = (held: Contact) => {
    if (contact !== held) return false;
    contact = undefined;
    releasing = true;
    try {
      retirePointer(held.lease);
    } finally {
      releasing = false;
    }
    return true;
  };
  const cancel = (reason: string, held = contact) => {
    if (!held || !release(held)) return;
    report({ ...held.last, phase: 'cancel', reason, deltaX: 0, deltaY: 0, layoutProgress: -1 });
  };
  const retireInvalidPending = (attempt: Pending) => {
    const geometryRoot = attempt.frame?.root;
    if (
      !root.isConnected ||
      (attempt.inputDocument !== undefined && root.ownerDocument !== attempt.inputDocument) ||
      (geometryRoot &&
        (!geometryRoot.isConnected ||
          (attempt.geometryDocument !== undefined &&
            geometryRoot.ownerDocument !== attempt.geometryDocument)))
    ) {
      if (pending === attempt) invalidatePending(attempt.id);
    }
  };
  const cancelInvalidContact = (held: Contact) => {
    if (!connected(held.inputDocument, held.geometryRoot, held.geometryDocument))
      cancel('invalid-geometry', held);
  };
  const validAttempt = (
    attempt: Pending,
    frame: FrameIdentity,
    policy: Policy,
    inputDocument: Document,
    geometryDocument: Document | undefined
  ) => {
    if (!pendingIsLive(attempt) || !matchesFrame(frame, geometry.current())) return false;
    if (!pendingIsLive(attempt)) return false;
    const latest = config();
    if (!pendingIsLive(attempt) || latest.disabled || !samePolicy(latest.policy, policy))
      return false;
    if (
      !matchesFrame(frame, geometry.current()) ||
      !connected(inputDocument, frame.root, geometryDocument) ||
      !pendingIsLive(attempt)
    )
      return false;
    const finalConfig = config();
    return (
      pendingIsLive(attempt) && !finalConfig.disabled && samePolicy(finalConfig.policy, policy)
    );
  };

  function start(event: PointerEvent) {
    const downDocument = root.ownerDocument;
    const dispatchPath =
      typeof event.composedPath === 'function' ? event.composedPath() : undefined;
    const dispatchDocument = dispatchPath?.find((entry) => (entry as Node).nodeType === 9);
    if (dispatchDocument !== undefined && dispatchDocument !== downDocument) return;
    if (signal.aborted || pending || contact || releasing || event.button !== 0 || !event.isPrimary)
      return;
    const attempt: Pending = {
      id: event.pointerId,
      invalidated: false,
      captureAttempted: false,
      inputDocument: undefined,
      geometryDocument: undefined,
    };
    pending = attempt;
    try {
      if (
        root.ownerDocument !== downDocument ||
        !isPointerAvailable(root, attempt.id, event) ||
        pending !== attempt ||
        attempt.invalidated ||
        signal.aborted
      )
        return;
      const lease = reservePointer(
        root,
        attempt.id,
        () => {
          try {
            if (root.hasPointerCapture(attempt.id)) root.releasePointerCapture(attempt.id);
          } catch {}
        },
        event
      );
      if (!lease) return;
      attempt.lease = lease;
      if (!pendingIsLive(attempt)) return;
      const inputDocument = root.ownerDocument;
      attempt.inputDocument = inputDocument;
      const frame = geometry.current();
      if (!pendingIsLive(attempt) || !frame?.measurable) return;
      const identity: FrameIdentity = {
        generation: frame.generation,
        revision: frame.revision,
        root: frame.root,
      };
      const geometryDocument = identity.root?.ownerDocument;
      attempt.geometryDocument = geometryDocument;
      attempt.frame = identity;
      const { disabled, policy } = config();
      if (
        !pendingIsLive(attempt) ||
        disabled ||
        !connected(inputDocument, identity.root, geometryDocument) ||
        !pendingIsLive(attempt)
      )
        return;

      // A view can move without a new frame. External hosts without a physical
      // geometry root retain their supplied bounds instead.
      const box = identity.root ? identity.root.getBoundingClientRect() : frame.bounds;
      const { mode } = policy;
      const horizontal = mode !== 'vertical';
      const measures =
        (travel ?? origin ?? deltaBasis) !== undefined ||
        policy.contactBasis === 'cancel-on-extent-change';
      const measured = measures ? measure(policy) : undefined;
      if (measures && !measured) return;
      const b = { left: box.left, top: box.top, width: box.width, height: box.height };
      if (measured && horizontal) [b.left, b.width] = [measured.origin, measured.span];
      else if (measured) [b.top, b.height] = [measured.origin, measured.span];
      if (
        !pendingIsLive(attempt) ||
        (mode !== 'vertical' && b.width <= 0) ||
        (mode !== 'horizontal' && b.height <= 0) ||
        !validAttempt(attempt, identity, policy, inputDocument, geometryDocument)
      )
        return;

      const x = event.clientX;
      const y = event.clientY;
      const edge = identity.root && webEdgeLayouts.get(identity.root);
      const ratio = (pos: number, axis: number) =>
        Math.max(0, Math.min(1, policy.flip & axis ? 1 - pos : pos));
      const facts: AxisSample = {
        generation: identity.generation,
        revision: identity.revision,
        phase: 'start',
        reason: '',
        ratioX: mode === 'vertical' ? 0 : ratio((x - b.left) / b.width, FLIP_X),
        ratioY: mode === 'horizontal' ? 0 : ratio((y - b.top) / b.height, FLIP_Y),
        deltaX: 0,
        deltaY: 0,
        totalX: 0,
        totalY: 0,
        velocityX: 0,
        velocityY: 0,
        layoutProgress: edge?.progress() ?? -1,
        originIndex: startsOn(dispatchPath, measured?.origins),
        x: x - box.left,
        y: y - box.top,
        distanceX: 0,
        distanceY: 0,
        ...countPress(event),
        ...pressKeys(event),
      };
      if (!pendingIsLive(attempt)) return;
      const open = () => {
        try {
          if (
            !withPointerCapture(lease, () => {
              attempt.captureAttempted = true;
              root.setPointerCapture(attempt.id);
            })
          )
            return;
        } catch {
          return;
        }
        if (!validAttempt(attempt, identity, policy, inputDocument, geometryDocument)) return;
        if (measured && basisFailure(measured, policy)) return;
        if (!directional && !consumePointerEvent(lease, event)) return;
        contact = {
          id: attempt.id,
          lease,
          corner: { left: box.left, top: box.top },
          bounds: b,
          gap: travel || deltaBasis || mode === 'both' ? 0 : (edge?.gap() ?? 0),
          measured,
          generation: identity.generation,
          inputDocument,
          geometryRoot: identity.root,
          geometryDocument,
          x,
          y,
          firstX: x,
          firstY: y,
          policy,
          traceX: [],
          traceY: [],
          last: facts,
        };
        pending = undefined;
        report(Object.freeze(facts));
      };
      if (!directional) {
        open();
        return;
      }
      if (!consumePointerEvent(lease, event)) return;
      attempt.waiting = true;
      recognize(attempt, event, open, horizontal);
    } finally {
      if (pending === attempt && !attempt.waiting) {
        try {
          if (attempt.lease) retirePointer(attempt.lease);
        } finally {
          pending = undefined;
        }
      }
    }
  }

  /** Follow an undecided contact across the document. Its release stays marked once it moved. */
  function recognize(attempt: Pending, down: PointerEvent, open: () => void, horizontal: boolean) {
    const life = new AbortController();
    const stop = () => life.abort();
    const drop = () => {
      stop();
      if (pending === attempt) invalidatePending(attempt.id);
    };
    let verdict: ReturnType<typeof recognizeAxisDirection> = 'pending';
    const decide = (event: PointerEvent) => {
      if (verdict !== 'pending') return;
      verdict = recognizeAxisDirection(
        horizontal,
        event.clientX - down.clientX,
        event.clientY - down.clientY
      );
      if (verdict === 'pending' || pending !== attempt) return;
      if (verdict === 'accept') open();
      if (pending === attempt) invalidatePending(attempt.id);
    };
    const on = (type: string, listener: (event: PointerEvent) => void) =>
      root.ownerDocument.addEventListener(
        type,
        (event) => {
          if ((event as PointerEvent).pointerId === attempt.id) listener(event as PointerEvent);
        },
        { capture: true, signal: life.signal }
      );
    on('pointerdown', drop);
    on('pointermove', decide);
    on('pointerup', (event) => {
      decide(event);
      drop();
      if (verdict === 'accept' || verdict === 'yield') dragged.add(event);
    });
    on('pointercancel', drop);
    signal.addEventListener('abort', stop, { once: true, signal: life.signal });
  }

  function sample(event: PointerEvent, phase: 'move' | 'end') {
    const attempt = pending;
    if (attempt?.waiting) return;
    if (attempt?.id === event.pointerId) {
      if (phase === 'move') {
        retireInvalidPending(attempt);
        return;
      }
      if (!attempt.lease || !consumePointerEvent(attempt.lease, event)) {
        retireInvalidPending(attempt);
        return;
      }
      invalidatePending(attempt.id);
      return;
    }
    const held = contact;
    if (!held || held.id !== event.pointerId) return;
    if (!consumePointerEvent(held.lease, event)) {
      cancelInvalidContact(held);
      return;
    }
    if (signal.aborted) {
      cancel('owner-ended', held);
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    const frame = geometry.current();
    if (contact !== held) return;
    const identity: FrameIdentity | undefined = frame?.measurable
      ? { generation: frame.generation, revision: frame.revision, root: frame.root }
      : undefined;
    const { disabled, policy } = config();
    if (contact !== held) return;
    if (disabled || !samePolicy(held.policy, policy)) {
      cancel(disabled ? 'disabled' : 'configuration-changed', held);
      return;
    }
    if (
      !identity ||
      identity.generation !== held.generation ||
      identity.root !== held.geometryRoot ||
      !matchesFrame(identity, geometry.current()) ||
      !connected(held.inputDocument, held.geometryRoot, held.geometryDocument) ||
      !ownsPointer(held.lease)
    ) {
      cancel('invalid-geometry', held);
      return;
    }
    if (contact !== held) return;
    const observedNotifications = geometryNotifications;
    const finalConfig = config();
    if (contact !== held) return;
    if (finalConfig.disabled || !samePolicy(finalConfig.policy, held.policy)) {
      cancel(finalConfig.disabled ? 'disabled' : 'configuration-changed', held);
      return;
    }
    if (geometryNotifications !== observedNotifications) {
      const latest = geometry.current();
      if (contact !== held) return;
      if (
        !matchesFrame(identity, latest) ||
        !connected(held.inputDocument, held.geometryRoot, held.geometryDocument) ||
        !ownsPointer(held.lease)
      ) {
        cancel('invalid-geometry', held);
        return;
      }
      if (contact !== held) return;
    }
    const { mode } = held.policy;
    const failure = held.measured && basisFailure(held.measured, held.policy);
    if (contact !== held) return;
    if (failure) {
      cancel(failure, held);
      return;
    }
    const b = held.bounds;
    const sign = (axis: number) => (policy.flip & axis ? -1 : 1);
    const ratio = (pos: number, axis: number) =>
      Math.max(0, Math.min(1, policy.flip & axis ? 1 - pos : pos));
    const way = deltaBasis && held.measured?.deltaSpan;
    const width = way ?? b.width + held.gap;
    const height = way ?? b.height + held.gap;
    const totalX = mode === 'vertical' ? 0 : (sign(FLIP_X) * (x - held.firstX)) / width;
    const totalY = mode === 'horizontal' ? 0 : (sign(FLIP_Y) * (y - held.firstY)) / height;
    const at = event.timeStamp;
    const ends = phase === 'end';
    if (!ends) {
      traceMove(held.traceX, at, totalX);
      traceMove(held.traceY, at, totalY);
    }
    const facts: AxisSample = {
      generation: identity.generation,
      revision: identity.revision,
      phase,
      reason: '',
      ratioX: mode === 'vertical' ? 0 : ratio((x - b.left) / b.width, FLIP_X),
      ratioY: mode === 'horizontal' ? 0 : ratio((y - b.top) / b.height, FLIP_Y),
      deltaX: mode === 'vertical' ? 0 : (sign(FLIP_X) * (x - held.x)) / width,
      deltaY: mode === 'horizontal' ? 0 : (sign(FLIP_Y) * (y - held.y)) / height,
      totalX,
      totalY,
      velocityX: ends ? speedAt(held.traceX, at, totalX) : 0,
      velocityY: ends ? speedAt(held.traceY, at, totalY) : 0,
      layoutProgress: -1,
      originIndex: held.last.originIndex,
      x: x - held.corner.left,
      y: y - held.corner.top,
      distanceX: x - held.firstX,
      distanceY: y - held.firstY,
      pointerType: held.last.pointerType,
      pressCount: held.last.pressCount,
      ...pressKeys(event),
    };
    held.x = x;
    held.y = y;
    held.last = facts;
    if (phase === 'end') release(held);
    report(Object.freeze(facts));
  }
  /** While a gesture can start, the browser must not pan or select along its axis. */
  let restoreTouch: (() => void) | undefined;
  let heldTouch: string | undefined;
  const syncTouch = () => {
    const live = signal.aborted ? undefined : config();
    const touch =
      !live || live.disabled
        ? undefined
        : !directional
          ? 'none'
          : live.policy.mode === 'vertical'
            ? 'pan-x'
            : 'pan-y';
    if (touch === heldTouch) return;
    heldTouch = touch;
    restoreTouch?.();
    restoreTouch = undefined;
    if (touch === undefined) return;
    const { style } = root;
    const { touchAction, userSelect } = style;
    style.touchAction = touch;
    style.userSelect = 'none';
    restoreTouch = () => Object.assign(style, { touchAction, userSelect });
  };
  syncTouch();
  root.addEventListener('pointerdown', start, { signal });
  root.addEventListener('pointermove', (event) => sample(event, 'move'), { signal });
  root.addEventListener('pointerup', (event) => sample(event, 'end'), { signal });
  for (const ev of ['pointercancel', 'lostpointercapture'] as const)
    root.addEventListener(
      ev,
      (event) => {
        const attempt = pending;
        if (attempt?.id === event.pointerId) {
          // A queued loss from an older capture can arrive after a new capture.
          if (ev === 'lostpointercapture' && !attempt.captureAttempted) {
            invalidatePending(attempt.id);
            return;
          }
          if (ev === 'lostpointercapture') {
            if (!pendingIsLive(attempt)) return;
            let captured = false;
            try {
              captured = root.hasPointerCapture(event.pointerId);
            } catch {
              retireInvalidPending(attempt);
              return;
            }
            if (pending !== attempt || !pendingIsLive(attempt)) return;
            if (captured) {
              retireInvalidPending(attempt);
              return;
            }
          }
          if (!attempt.lease || !consumePointerEvent(attempt.lease, event)) {
            retireInvalidPending(attempt);
            return;
          }
          invalidatePending(attempt.id);
          return;
        }
        const held = contact;
        if (!held || held.id !== event.pointerId) return;
        if (ev === 'lostpointercapture') {
          let captured = false;
          try {
            captured = root.hasPointerCapture(event.pointerId);
          } catch {
            cancelInvalidContact(held);
            return;
          }
          if (contact !== held) return;
          if (captured) {
            cancelInvalidContact(held);
            return;
          }
        }
        if (!consumePointerEvent(held.lease, event)) {
          cancelInvalidContact(held);
          return;
        }
        cancel(ev, held);
      },
      { signal }
    );
  geometry.listen(signal, (frame) => {
    syncTouch();
    geometryNotifications++;
    const attempt = pending;
    if (attempt && (!attempt.frame || !matchesFrame(attempt.frame, frame)))
      invalidatePending(attempt.id);
    const held = contact;
    if (!held) return;
    const { disabled, policy } = config();
    if (contact !== held) return;
    if (
      disabled ||
      !samePolicy(held.policy, policy) ||
      !frame.measurable ||
      frame.generation !== held.generation ||
      frame.root !== held.geometryRoot ||
      !connected(held.inputDocument, held.geometryRoot, held.geometryDocument) ||
      !ownsPointer(held.lease)
    )
      cancel(
        disabled
          ? 'disabled'
          : !samePolicy(held.policy, policy)
            ? 'configuration-changed'
            : 'invalid-geometry',
        held
      );
  });
  root.ownerDocument.defaultView?.addEventListener(
    'blur',
    () => {
      invalidatePending();
      cancel('blur');
    },
    { signal }
  );
  signal.addEventListener(
    'abort',
    () => {
      invalidatePending();
      cancel('owner-ended');
      syncTouch();
    },
    { once: true }
  );
}
