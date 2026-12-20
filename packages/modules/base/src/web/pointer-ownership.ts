declare const pointerOwnershipBrand: unique symbol;

/** An opaque reservation of one target and one document-local pointer. */
export interface PointerOwnership {
  readonly [pointerOwnershipBrand]: true;
}

type Ownership = {
  readonly target: HTMLElement;
  readonly document: Document;
  readonly pointerId: number;
  readonly releaseCapture: () => void;
  phase: 'live' | 'retiring' | 'retired';
  captureDepth: number;
  captureAttempted: boolean;
};

const ownerships = new WeakMap<PointerOwnership, Ownership>();
const targets = new WeakMap<HTMLElement, Ownership>();
const pointers = new WeakMap<Document, Map<number, Ownership>>();
const consumedEvents = new WeakSet<Event>();

function live(ownership: Ownership): boolean {
  return ownership.phase === 'live';
}

/** This observation is advisory; reservePointer rechecks both resources. */
export function isPointerAvailable(target: HTMLElement, pointerId: number, event?: Event): boolean {
  return (
    (event === undefined || !consumedEvents.has(event)) &&
    !targets.has(target) &&
    !pointers.get(target.ownerDocument)?.has(pointerId)
  );
}

export function reservePointer(
  target: HTMLElement,
  pointerId: number,
  releaseCapture: () => void,
  event?: Event
): PointerOwnership | undefined {
  if (event !== undefined && consumedEvents.has(event)) return undefined;
  const document = target.ownerDocument;
  let documentPointers = pointers.get(document);
  if (
    (event !== undefined && consumedEvents.has(event)) ||
    targets.has(target) ||
    documentPointers?.has(pointerId)
  )
    return undefined;

  const lease = {} as PointerOwnership;
  const ownership: Ownership = {
    target,
    document,
    pointerId,
    releaseCapture,
    phase: 'live',
    captureDepth: 0,
    captureAttempted: false,
  };
  if (!documentPointers) {
    documentPointers = new Map();
    pointers.set(document, documentPointers);
  }
  ownerships.set(lease, ownership);
  targets.set(target, ownership);
  documentPointers.set(pointerId, ownership);
  return lease;
}

export function ownsPointer(lease: PointerOwnership): boolean {
  const ownership = ownerships.get(lease);
  return ownership !== undefined && live(ownership);
}

export function consumePointerEvent(lease: PointerOwnership, event: Event): boolean {
  if (!ownsPointer(lease) || consumedEvents.has(event)) return false;
  consumedEvents.add(event);
  return true;
}

function finishRetirement(ownership: Ownership, lease: PointerOwnership): void {
  try {
    if (ownership.captureAttempted) ownership.releaseCapture();
  } finally {
    if (targets.get(ownership.target) === ownership) targets.delete(ownership.target);
    const documentPointers = pointers.get(ownership.document);
    if (documentPointers?.get(ownership.pointerId) === ownership) {
      documentPointers.delete(ownership.pointerId);
      if (documentPointers.size === 0) pointers.delete(ownership.document);
    }
    ownership.phase = 'retired';
    ownerships.delete(lease);
  }
}

/** Keep both resources reserved until a synchronous capture operation unwinds. */
export function withPointerCapture(lease: PointerOwnership, operation: () => void): boolean {
  const ownership = ownerships.get(lease);
  if (!ownership || !live(ownership)) return false;

  ownership.captureAttempted = true;
  ownership.captureDepth++;
  let completed = false;
  try {
    operation();
    completed = true;
    return live(ownership);
  } finally {
    ownership.captureDepth--;
    if (ownership.captureDepth === 0 && ownership.phase === 'retiring') {
      if (completed) finishRetirement(ownership, lease);
      else {
        try {
          finishRetirement(ownership, lease);
        } catch {
          // Cleanup must not replace the capture operation's thrown value.
        }
      }
    }
  }
}

export function retirePointer(lease: PointerOwnership): void {
  const ownership = ownerships.get(lease);
  if (!ownership || !live(ownership)) return;
  ownership.phase = 'retiring';
  if (ownership.captureDepth === 0) finishRetirement(ownership, lease);
}
