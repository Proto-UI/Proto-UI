import { sameAxisTargets } from '../policy';
import { runAllSteps } from '@proto.ui/core/internal';
import { readPointerSampleField } from './pointer-sample';
import { createPressCounter, pressKeys } from './press';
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
import { recognizeAxisDirection } from './geometry';
import {
  beginDirectionalClickContact,
  observeDirectionalPointerUp,
} from './web-move-click-arbitration';
import { isHtmlElement, observeDomDetach } from './dom';

type ContactPress = { pointerType: MoveGestureInput; pressCount: number };
type ActiveMove = {
  pointerId: number;
  press: ContactPress;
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

function listen<K extends keyof HTMLElementEventMap>(
  releases: (() => void)[],
  target: HTMLElement | Document | Window,
  type: K,
  handler: (event: HTMLElementEventMap[K]) => void,
  ...capture: [] | [true]
) {
  const listener = (event: Event) => handler(event as HTMLElementEventMap[K]);
  releases.push(() => target.removeEventListener(type, listener, ...capture));
  target.addEventListener(type, listener, ...capture);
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

function sampleOf(
  event: PointerEvent,
  { pointerType, pressCount }: ContactPress,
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
    input: pointerType,
    pressCount,
    ...pressKeys(event),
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

const recognize = (current: ActiveMove, event: PointerEvent) =>
  recognizeAxisDirection(
    current.binding.axis === 'horizontal',
    event.clientX - current.start.x,
    event.clientY - current.start.y
  );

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
      const countPress = createPressCounter();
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
        runAllSteps([
          () => observer?.disconnect(),
          () => releaseListeners?.(),
          () => retirePointer(current.ownership),
        ]);
      };

      const cancel = (reason: MoveGestureCancelReason) => {
        const current = active;
        if (!current) return;
        active = null;
        runAllSteps([
          () => releaseOwner(current),
          () => {
            if (current.started) current.binding.onCancel(reason);
          },
        ]);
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
        const dispatchDocument = event
          .composedPath()
          .find((entry) => (entry as Node).nodeType === 9);
        if (
          disposed ||
          active ||
          (dispatchDocument !== undefined && dispatchDocument !== downDocument) ||
          !target.isConnected ||
          !isPrimaryContact(event) ||
          !isPointerAvailable(target, event.pointerId, event)
        )
          return;
        const press = countPress(event);
        const startSample = sampleOf(event, press, undefined, binding.originTargets);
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
          press,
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
        const releases: (() => void)[] = [];
        releaseGlobalListeners = () => runAllSteps(releases);
        const duringMove = (handler: (event: PointerEvent) => void) => (event: PointerEvent) => {
          if (active === current) handler(event);
        };
        listen(releases, doc, 'pointermove', duringMove(onPointerMove), true);
        listen(releases, doc, 'pointerup', duringMove(onPointerUp), true);
        listen(releases, doc, 'pointercancel', duringMove(onPointerCancel), true);
        if (win)
          listen(releases, win, 'blur', () => {
            if (active === current)
              cancel(hasLostTarget(current) ? 'target-detached' : 'lost-ownership');
          });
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

      const contactOf = (event: PointerEvent) => {
        const current = active;
        if (!current || event.pointerId !== current.pointerId) return;
        if (hasLostTarget(current)) {
          cancel('target-detached');
          return;
        }
        return current;
      };

      const deliver = (event: PointerEvent, ending: boolean) => {
        const current = contactOf(event);
        if (!current || !consumePointerEvent(current.ownership, event)) return;
        if (!current.started) {
          const decision = recognize(current, event);
          if (decision === 'pending' && !ending) return;
          if (decision === 'yield') {
            beginDirectionalClickContact(current.target, current.down);
            if (ending) observeDirectionalPointerUp(current.target, event);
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
        if (ending && current.binding.activation === 'directional')
          observeDirectionalPointerUp(current.target, event);
        const sample = sampleOf(event, current.press, current);
        if (!ending) {
          current.last = sample.position;
          current.binding.onMove(sample);
          return;
        }
        active = null;
        releaseOwner(current);
        current.binding.onEnd(sample);
      };

      const onPointerMove = (event: PointerEvent) => deliver(event, false);
      const onPointerUp = (event: PointerEvent) => deliver(event, true);
      const onPointerCancel = (event: PointerEvent) => {
        const current = contactOf(event);
        if (current && consumePointerEvent(current.ownership, event)) cancel('host-cancel');
      };

      const onLostPointerCapture = (event: PointerEvent) => {
        const current = contactOf(event);
        if (!current) return;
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
        const releases: (() => void)[] = [];
        releaseTargetListeners = () => runAllSteps([...releases, releaseStyles]);
        listen(releases, connectedTarget, 'pointerdown', onPointerDown);
        listen(releases, connectedTarget, 'pointermove', onPointerMove);
        listen(releases, connectedTarget, 'pointerup', onPointerUp);
        listen(releases, connectedTarget, 'pointercancel', onPointerCancel);
        listen(releases, connectedTarget, 'lostpointercapture', onLostPointerCapture);
        listen(releases, connectedTarget, 'dragstart', onNativeDragStart);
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
            sameAxisTargets(nextBinding.originTargets, binding.originTargets) &&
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
          runAllSteps([() => cancel('disposed'), stopDetachObserver, disconnect]);
        },
      };
    },
  };
}
