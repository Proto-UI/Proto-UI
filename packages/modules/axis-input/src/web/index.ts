export interface AxisSample {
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
}
export interface AxisLayoutFrame {
  readonly generation: number;
  readonly revision: number;
  readonly bounds: DOMRect;
  readonly measurable: boolean;
}
export interface AxisGeometryHost {
  current(): AxisLayoutFrame | undefined;
  listen(signal: AbortSignal, listener: (frame: AxisLayoutFrame) => void): void;
}

export function bindAxis(
  geometry: AxisGeometryHost,
  root: HTMLElement,
  signal: AbortSignal,
  mode: string,
  config: () => { reverse?: boolean; disabled?: boolean },
  report: (sample: AxisSample) => void
) {
  type Contact = {
    id: number;
    bounds: DOMRect;
    firstX: number;
    firstY: number;
    x: number;
    y: number;
    reverse: boolean;
    last: AxisSample;
  };
  let contact: Contact | undefined;
  const release = (held: Contact) => {
    contact = undefined;
    try {
      if (root.hasPointerCapture(held.id)) root.releasePointerCapture(held.id);
    } catch {}
  };
  const cancel = (reason: string) => {
    const held = contact;
    if (!held) return;
    release(held);
    report({ ...held.last, phase: 'cancel', reason, deltaX: 0, deltaY: 0 });
  };
  function sample(event: PointerEvent, phase: 'start' | 'move' | 'end') {
    const frame = geometry.current();
    const { disabled, reverse = false } = config();
    if (contact && contact.id !== event.pointerId) return;
    if (!frame?.measurable || disabled || (contact && contact.reverse !== reverse)) {
      cancel(
        disabled
          ? 'disabled'
          : contact && contact.reverse !== reverse
            ? 'configuration-changed'
            : 'invalid-geometry'
      );
      return;
    }
    const b = contact?.bounds ?? frame.bounds;
    if ((mode !== 'vertical' && b.width <= 0) || (mode !== 'horizontal' && b.height <= 0)) {
      cancel('invalid-geometry');
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    const sign = reverse ? -1 : 1;
    const ratio = (pos: number) => Math.max(0, Math.min(1, reverse ? 1 - pos : pos));
    const facts: AxisSample = {
      generation: frame.generation,
      revision: frame.revision,
      phase,
      reason: '',
      ratioX: mode === 'vertical' ? 0 : ratio((x - b.left) / b.width),
      ratioY: mode === 'horizontal' ? 0 : ratio((y - b.top) / b.height),
      deltaX: mode === 'vertical' ? 0 : (sign * (x - (contact?.x ?? x))) / b.width,
      deltaY: mode === 'horizontal' ? 0 : (sign * (y - (contact?.y ?? y))) / b.height,
      totalX: mode === 'vertical' ? 0 : (sign * (x - (contact?.firstX ?? x))) / b.width,
      totalY: mode === 'horizontal' ? 0 : (sign * (y - (contact?.firstY ?? y))) / b.height,
    };
    if (phase === 'start') {
      if (contact || event.button !== 0 || !event.isPrimary) return;
      try {
        root.setPointerCapture(event.pointerId);
      } catch {
        return;
      }
      contact = {
        id: event.pointerId,
        bounds: b,
        x,
        y,
        firstX: x,
        firstY: y,
        reverse,
        last: facts,
      };
    } else {
      if (!contact) return;
      contact.x = x;
      contact.y = y;
      contact.last = facts;
      if (phase === 'end') release(contact);
    }
    report(Object.freeze(facts));
  }
  for (const [ev, phase] of [
    ['pointerdown', 'start'],
    ['pointermove', 'move'],
    ['pointerup', 'end'],
  ] as const)
    root.addEventListener(ev, (e) => sample(e, phase), { signal });
  for (const ev of ['pointercancel', 'lostpointercapture'] as const)
    root.addEventListener(
      ev,
      (e) => {
        if (contact?.id === e.pointerId) cancel(ev);
      },
      { signal }
    );
  geometry.listen(signal, (frame) => {
    if (!contact) return;
    const { disabled, reverse = false } = config();
    if (disabled || contact.reverse !== reverse || !frame.measurable)
      cancel(
        disabled
          ? 'disabled'
          : contact.reverse !== reverse
            ? 'configuration-changed'
            : 'invalid-geometry'
      );
  });
  root.ownerDocument.defaultView?.addEventListener('blur', () => cancel('blur'), { signal });
  signal.addEventListener('abort', () => cancel('owner-ended'), { once: true });
}
