import { readPointerSampleField } from '../events/pointer-sample';
import type {
  MoveGestureCancelReason,
  MoveGestureHost,
  MoveGestureHostBinding,
  MoveGestureHostLease,
  MoveGestureInput,
  MoveGesturePoint,
  MoveGestureSample,
} from '@proto.ui/core';
import {
  consumePointerEvent,
  isPointerAvailable,
  ownsPointer,
  reservePointer,
  retirePointer,
  withPointerCapture,
  type PointerOwnership,
} from '@proto.ui/module-base/web/pointer-ownership';
import {
  beginDirectionalClickContact,
  observeDirectionalPointerUp,
} from './web-move-click-arbitration';
import { isHtmlElement, observeDomDetach } from '../platform/dom';

type ActiveMove = {
  pointerId: number;
  input: MoveGestureInput;
  start: MoveGesturePoint;
  last: MoveGesturePoint;
  target: HTMLElement;
  document: Document;
  ownership: PointerOwnership;
  binding: MoveGestureHostBinding;
  started: boolean;
  down: PointerEvent;
  startSample: MoveGestureSample;
};

type TargetStyleSnapshot = Readonly<{
  touchAction: string;
  userSelect: string;
}>;

const targetStyles = new WeakMap<
  HTMLElement,
  { count: number; policy: string; original: TargetStyleSnapshot }
>();

function cleanup(...operations: (() => void)[]): void {
  let failed = false;
  let failure: unknown;
  for (const operation of operations) {
    try {
      operation();
    } catch (error) {
      if (!failed) {
        failed = true;
        failure = error;
      }
    }
  }
  if (failed) throw failure;
}

function retainStyles(target: HTMLElement, policy: string): (() => void) | null {
  let entry = targetStyles.get(target);
  if (entry && entry.policy !== policy) return null;
  if (entry) entry.count++;
  else {
    entry = {
      count: 1,
      policy,
      original: { touchAction: target.style.touchAction, userSelect: target.style.userSelect },
    };
    targetStyles.set(target, entry);
    target.style.touchAction = policy;
    target.style.userSelect = 'none';
  }
  return () => {
    if (--entry!.count !== 0) return;
    target.style.touchAction = entry!.original.touchAction;
    target.style.userSelect = entry!.original.userSelect;
    targetStyles.delete(target);
  };
}

function point(event: PointerEvent): MoveGesturePoint {
  return Object.freeze({ x: event.clientX, y: event.clientY });
}

function inputOf(event: PointerEvent): MoveGestureInput {
  const kind = readPointerSampleField(event, 'pointerType').value;
  if (kind === 'mouse') return 'mouse';
  if (kind === 'touch') return 'touch';
  if (kind === 'pen') return 'pen';
  return 'unknown';
}

function sampleOf(
  event: PointerEvent,
  active?: ActiveMove,
  origins?: readonly unknown[]
): MoveGestureSample {
  const position = point(event);
  const start = active?.start ?? position;
  const last = active?.last ?? position;
  let originIndex = active?.startSample.originIndex;
  if (!active && origins !== undefined) {
    originIndex = null;
    for (const target of event.composedPath()) {
      const index = origins.indexOf(target);
      if (index >= 0) {
        originIndex = index;
        break;
      }
    }
  }
  return Object.freeze({
    input: active?.input ?? inputOf(event),
    position,
    delta: Object.freeze({ x: position.x - last.x, y: position.y - last.y }),
    totalDelta: Object.freeze({ x: position.x - start.x, y: position.y - start.y }),
    timestamp: Number.isFinite(event.timeStamp) ? event.timeStamp : 0,
    ...(originIndex !== undefined ? { originIndex } : {}),
  });
}

function isPrimaryContact(event: PointerEvent): boolean {
  const sample = readPointerSampleField(event, 'pointerType');
  if (!sample.readable) return false;
  if (sample.value === 'mouse' && event.button !== 0) return false;
  return event.isPrimary !== false;
}

function hasLostTarget(current: ActiveMove): boolean {
  return !current.target.isConnected || current.target.ownerDocument !== current.document;
}

function recognize(
  current: ActiveMove,
  event: PointerEvent
): 'pending' | 'accept' | 'yield' | 'invalid' {
  const x = Math.abs(event.clientX - current.start.x);
  const y = Math.abs(event.clientY - current.start.y);
  const main = current.binding.axis === 'horizontal' ? x : y;
  const cross = current.binding.axis === 'horizontal' ? y : x;
  if (!Number.isFinite(main) || !Number.isFinite(cross)) return 'invalid';
  // Proto UI's draft trial threshold, not an inferred Apple parameter.
  if (cross >= 4 && cross >= main) return 'yield';
  return main >= 4 && main > cross ? 'accept' : 'pending';
}

function validate(binding: MoveGestureHostBinding): void {
  if (binding.activation !== 'immediate' && binding.activation !== 'directional')
    throw new TypeError('[MoveGesture] Invalid activation policy.');
  if (
    binding.activation === 'directional' &&
    binding.axis !== 'horizontal' &&
    binding.axis !== 'vertical'
  )
    throw new TypeError('[MoveGesture] Directional recognition requires one axis.');
}

function requireWebTarget(target: unknown): HTMLElement {
  if (!isHtmlElement(target)) {
    throw new TypeError('[MoveGesture] Web host requires an HTMLElement target.');
  }
  return target;
}

/**
 * Web realization of the bounded Move Gesture host capability.
 * Pointer capture, touch-action, DOM targets, and CSS pixels remain local to
 * this implementation and do not enter the portable gesture contract.
 */
export function createWebMoveGestureHost(): MoveGestureHost {
  return {
    attach(initialBinding: MoveGestureHostBinding): MoveGestureHostLease {
      validate(initialBinding);
      let binding = initialBinding;
      let target = requireWebTarget(binding.target);
      let disposed = false;
      let revision = 0;
      let active: ActiveMove | null = null;
      let detachObserver: MutationObserver | null = null;
      let releaseTargetListeners: (() => void) | null = null;
      let releaseGlobalListeners: (() => void) | null = null;

      const stopDetachObserver = () => {
        const observer = detachObserver;
        detachObserver = null;
        observer?.disconnect();
      };

      const releaseOwner = (current: ActiveMove) => {
        const observer = detachObserver;
        const releaseListeners = releaseGlobalListeners;
        detachObserver = null;
        releaseGlobalListeners = null;
        cleanup(
          () => observer?.disconnect(),
          () => releaseListeners?.(),
          () => retirePointer(current.ownership)
        );
      };

      const cancel = (reason: MoveGestureCancelReason) => {
        const current = active;
        if (!current) return;
        active = null;
        cleanup(
          () => releaseOwner(current),
          () => {
            if (current.started) current.binding.onCancel(reason);
          }
        );
      };

      const observeDetach = (current: ActiveMove) => {
        if (active !== current || disposed) return;
        stopDetachObserver();
        if (active !== current || disposed) return;
        const observer = observeDomDetach([current.target], () => {
          if (active === current && hasLostTarget(current)) cancel('target-detached');
        });
        if (active === current && !disposed) detachObserver = observer;
        else observer?.disconnect();
      };

      const onPointerDown = (event: PointerEvent) => {
        const downDocument = target.ownerDocument;
        const dispatchDocument = event.composedPath().find((entry) => (entry as Node).nodeType === 9);
        if (
          disposed ||
          active ||
          (dispatchDocument !== undefined && dispatchDocument !== downDocument) ||
          !target.isConnected ||
          !isPrimaryContact(event) ||
          !isPointerAvailable(target, event.pointerId, event)
        )
          return;
        const startSample = sampleOf(event, undefined, binding.originTargets);
        if (
          binding.activation === 'directional' &&
          ![event.clientX, event.clientY].every(Number.isFinite)
        )
          return;
        const startingRevision = revision;
        const startingBinding = binding;
        if (startingBinding.shouldStart && !startingBinding.shouldStart(startSample)) return;
        if (
          disposed ||
          active ||
          startingRevision !== revision ||
          target.ownerDocument !== downDocument ||
          !target.isConnected ||
          !isPointerAvailable(target, event.pointerId, event)
        )
          return;

        const startingTarget = target;
        const doc = downDocument;
        const pointerId = event.pointerId;
        const ownership = reservePointer(
          startingTarget,
          pointerId,
          () => {
            try {
              if (startingTarget.hasPointerCapture?.(pointerId)) {
                startingTarget.releasePointerCapture(pointerId);
              }
            } catch {
              // The host may already have released ownership during teardown.
            }
          },
          event
        );
        if (!ownership) return;
        if (!consumePointerEvent(ownership, event)) {
          retirePointer(ownership);
          return;
        }
        const start = startSample.position;
        const current: ActiveMove = {
          pointerId,
          input: startSample.input,
          start,
          last: start,
          target: startingTarget,
          document: doc,
          ownership,
          binding: startingBinding,
          started: false,
          down: event,
          startSample,
        };
        active = current;
        if (startingBinding.activation !== 'directional') event.preventDefault();
        if (active !== current || disposed) return;
        const win = doc.defaultView;
        const onDocumentMove = (sample: PointerEvent) => {
          if (active === current) onPointerMove(sample);
        };
        const onDocumentUp = (sample: PointerEvent) => {
          if (active === current) onPointerUp(sample);
        };
        const onDocumentCancel = (sample: PointerEvent) => {
          if (active === current) onPointerCancel(sample);
        };
        const onBlur = () => {
          if (active === current)
            cancel(hasLostTarget(current) ? 'target-detached' : 'lost-ownership');
        };
        releaseGlobalListeners = () => {
          cleanup(
            () => doc.removeEventListener('pointermove', onDocumentMove, true),
            () => doc.removeEventListener('pointerup', onDocumentUp, true),
            () => doc.removeEventListener('pointercancel', onDocumentCancel, true),
            () => win?.removeEventListener('blur', onBlur)
          );
        };
        doc.addEventListener('pointermove', onDocumentMove, true);
        doc.addEventListener('pointerup', onDocumentUp, true);
        doc.addEventListener('pointercancel', onDocumentCancel, true);
        win?.addEventListener('blur', onBlur);
        observeDetach(current);
        if (startingBinding.activation !== 'directional') accept(current);
      };

      const accept = (current: ActiveMove) => {
        if (active !== current || disposed) return;
        const startingRevision = revision;
        if (current.binding.activation === 'directional')
          beginDirectionalClickContact(current.target, current.down);
        try {
          if (
            !withPointerCapture(current.ownership, () =>
              current.target.setPointerCapture?.(current.pointerId)
            )
          )
            return;
        } catch {
          // Capture is a Web strategy, not a portable precondition.
        }
        if (active !== current || disposed || !ownsPointer(current.ownership)) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        if (revision !== startingRevision) {
          cancel('target-replaced');
          return;
        }
        current.started = true;
        current.binding.onStart(current.startSample);
      };

      const onPointerMove = (event: PointerEvent) => {
        const current = active;
        if (!current || event.pointerId !== current.pointerId) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        if (!consumePointerEvent(current.ownership, event)) return;
        if (!current.started) {
          const decision = recognize(current, event);
          if (decision === 'yield') beginDirectionalClickContact(current.target, current.down);
          if (decision === 'yield' || decision === 'invalid') {
            cancel('host-cancel');
            return;
          }
          if (decision === 'pending') return;
          accept(current);
          if (active !== current || !current.started || disposed) return;
        }
        event.preventDefault();
        if (active !== current || disposed) return;
        const next = sampleOf(event, current);
        current.last = next.position;
        current.binding.onMove(next);
      };

      const onPointerUp = (event: PointerEvent) => {
        const current = active;
        if (!current || event.pointerId !== current.pointerId) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        if (!consumePointerEvent(current.ownership, event)) return;
        if (!current.started) {
          const decision = recognize(current, event);
          if (decision === 'yield') {
            beginDirectionalClickContact(current.target, current.down);
            observeDirectionalPointerUp(current.target, event);
          }
          if (decision !== 'accept') {
            cancel('host-cancel');
            return;
          }
          accept(current);
          if (active !== current || !current.started || disposed) return;
        }
        event.preventDefault();
        if (active !== current || disposed) return;
        if (current.binding.activation === 'directional')
          observeDirectionalPointerUp(current.target, event);
        const endSample = sampleOf(event, current);
        active = null;
        releaseOwner(current);
        current.binding.onEnd(endSample);
      };

      const onPointerCancel = (event: PointerEvent) => {
        const current = active;
        if (!current || event.pointerId !== current.pointerId) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        if (!consumePointerEvent(current.ownership, event)) return;
        cancel('host-cancel');
      };

      const onLostPointerCapture = (event: PointerEvent) => {
        const current = active;
        if (!current || event.pointerId !== current.pointerId) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        if (
          event.target !== current.target ||
          current.target.hasPointerCapture?.(current.pointerId) ||
          active !== current
        )
          return;
        if (!consumePointerEvent(current.ownership, event)) return;
        cancel('lost-ownership');
      };

      const onNativeDragStart = (event: DragEvent) => event.preventDefault();

      const connect = () => {
        const policy =
          binding.activation === 'directional'
            ? binding.axis === 'horizontal'
              ? 'pan-y'
              : 'pan-x'
            : 'none';
        const connectedTarget = target;
        const releaseStyles = retainStyles(connectedTarget, policy);
        if (!releaseStyles) return;
        const onDown = (event: PointerEvent) => onPointerDown(event);
        const onMove = (event: PointerEvent) => onPointerMove(event);
        const onUp = (event: PointerEvent) => onPointerUp(event);
        const onCancel = (event: PointerEvent) => onPointerCancel(event);
        const onLostCapture = (event: PointerEvent) => onLostPointerCapture(event);
        const onDragStart = (event: DragEvent) => onNativeDragStart(event);
        releaseTargetListeners = () => {
          cleanup(
            () => connectedTarget.removeEventListener('pointerdown', onDown),
            () => connectedTarget.removeEventListener('pointermove', onMove),
            () => connectedTarget.removeEventListener('pointerup', onUp),
            () => connectedTarget.removeEventListener('pointercancel', onCancel),
            () => connectedTarget.removeEventListener('lostpointercapture', onLostCapture),
            () => connectedTarget.removeEventListener('dragstart', onDragStart),
            releaseStyles
          );
        };
        connectedTarget.addEventListener('pointerdown', onDown);
        connectedTarget.addEventListener('pointermove', onMove);
        connectedTarget.addEventListener('pointerup', onUp);
        connectedTarget.addEventListener('pointercancel', onCancel);
        connectedTarget.addEventListener('lostpointercapture', onLostCapture);
        connectedTarget.addEventListener('dragstart', onDragStart);
      };

      const disconnect = () => {
        const release = releaseTargetListeners;
        releaseTargetListeners = null;
        release?.();
      };

      connect();

      return {
        update(nextBinding) {
          if (disposed) return;
          validate(nextBinding);
          const nextTarget = requireWebTarget(nextBinding.target);
          const currentRevision = ++revision;
          if (
            nextTarget === target &&
            (nextBinding.originTargets?.length ?? 0) === (binding.originTargets?.length ?? 0) &&
            !(
              nextBinding.originTargets?.some(
                (origin, i) => origin !== binding.originTargets?.[i]
              ) ?? false
            ) &&
            ((nextBinding.activation === 'immediate' && binding.activation === 'immediate') ||
              (nextBinding.axis === binding.axis && nextBinding.activation === binding.activation))
          ) {
            binding = nextBinding;
            return;
          }
          cancel('target-replaced');
          if (disposed || currentRevision !== revision) return;
          disconnect();
          if (disposed || currentRevision !== revision) return;
          binding = nextBinding;
          target = nextTarget;
          connect();
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          revision++;
          cleanup(() => cancel('disposed'), stopDetachObserver, disconnect);
        },
      };
    },
  };
}
