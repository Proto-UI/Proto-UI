import type { EventTypeV0, HostEventListenerOptions } from '@proto.ui/types';
import type { EventDiag, EventDispatch } from './types';

type TargetKind = 'root' | 'global';

type Reg = {
  id: string;
  debugLabel?: string; // dev-only

  kind: TargetKind;
  type: EventTypeV0;
  options?: HostEventListenerOptions;

  wrapper?: (event: unknown) => void;
  deactivate?: () => void;
  boundTarget?: EventTarget;
};

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && (x.constructor === Object || x.constructor == null);
}

function sameOptions(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return false;

  if (typeof a !== 'object' || typeof b !== 'object') return false;

  if (isPlainObject(a) && isPlainObject(b)) {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    for (const k of ak) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!Object.is(a[k], b[k])) return false;
    }
    return true;
  }

  return false;
}

function matchReg(r: Reg, kind: TargetKind, type: EventTypeV0, options?: HostEventListenerOptions) {
  return r.kind === kind && r.type === type && sameOptions(r.options, options);
}

export class EventKernel {
  private regs: Reg[] = [];
  private seq = 0;

  private nextId() {
    this.seq++;
    return `ev_${this.seq}`;
  }

  on(kind: TargetKind, type: EventTypeV0, options?: HostEventListenerOptions) {
    const id = this.nextId();
    this.regs.push({ id, kind, type, options });
    return id;
  }

  // Retire the logical registration first. Even if the host rejects physical removal,
  // its callback is inert, the id is gone, and a reentrant off cannot see it again.
  private offAt(index: number) {
    const r = this.regs.splice(index, 1)[0]!;
    if (r.wrapper && r.boundTarget) {
      const target = r.boundTarget;
      const wrapper = r.wrapper;
      r.deactivate?.();
      r.wrapper = undefined;
      r.deactivate = undefined;
      r.boundTarget = undefined;
      target.removeEventListener(r.type, wrapper, r.options);
    }
    return true;
  }

  offById(id: string) {
    for (let i = this.regs.length - 1; i >= 0; i--)
      if (this.regs[i]!.id === id) return this.offAt(i);
    return false;
  }

  /**
   * Remove ONE matching registration (latest-first), by (kind,type,options).
   * This is optional but often convenient for runtime facade.
   */
  offLatest(kind: TargetKind, type: EventTypeV0, options?: HostEventListenerOptions) {
    for (let i = this.regs.length - 1; i >= 0; i--)
      if (matchReg(this.regs[i]!, kind, type, options)) return this.offAt(i);
    return false;
  }

  setLabel(id: string, label: string) {
    for (let i = this.regs.length - 1; i >= 0; i--) {
      const r = this.regs[i]!;
      if (r.id !== id) continue;
      r.debugLabel = label;
      return true;
    }
    return false;
  }

  bindAll(
    dispatch: EventDispatch,
    getTarget: (kind: TargetKind, type: EventTypeV0) => EventTarget
  ) {
    const pending: Array<{
      registration: Reg;
      target: EventTarget;
      wrapper: (event: unknown) => void;
      deactivate: () => void;
    }> = [];

    for (const r of this.regs) {
      if (r.wrapper && r.boundTarget) continue;

      const target = getTarget(r.kind, r.type);
      let active = true;
      const wrapper = (event: unknown) => {
        if (!active) return;
        dispatch(r.id, event, r.type);
      };
      const deactivate = () => {
        active = false;
      };

      pending.push({ registration: r, target, wrapper, deactivate });
    }

    // HC-EVENT-0001 / #466: the whole attachment plan is transactional,
    // including a host call that throws after installing its own callback.
    const attempted: typeof pending = [];

    try {
      for (const binding of pending) {
        const { registration, target, wrapper, deactivate } = binding;
        attempted.push(binding);
        target.addEventListener(registration.type, wrapper, registration.options);
        registration.wrapper = wrapper;
        registration.deactivate = deactivate;
        registration.boundTarget = target;
      }
    } catch (error) {
      // Make the whole failed batch inert before any host removal, which can itself
      // synchronously deliver events. Leave previously bound registrations alone.
      for (const { registration, wrapper, deactivate } of attempted) {
        deactivate();
        if (registration.wrapper === wrapper) {
          registration.wrapper = undefined;
          registration.deactivate = undefined;
          registration.boundTarget = undefined;
        }
      }
      for (const { registration, target, wrapper } of attempted) {
        try {
          target.removeEventListener(registration.type, wrapper, registration.options);
        } catch {
          // Removal failure during rollback must not mask the original error.
        }
      }
      throw error;
    }
  }

  unbindAll() {
    let failed = false;
    let firstError: unknown;
    for (const r of this.regs) {
      if (!r.wrapper || !r.boundTarget) continue;
      const target = r.boundTarget;
      const wrapper = r.wrapper;
      r.deactivate?.();
      r.wrapper = undefined;
      r.deactivate = undefined;
      r.boundTarget = undefined;
      try {
        target.removeEventListener(r.type, wrapper, r.options);
      } catch (error) {
        if (!failed) {
          failed = true;
          firstError = error;
        }
      }
    }
    if (failed) throw firstError;
  }

  cleanupAll() {
    try {
      this.unbindAll();
    } finally {
      this.regs.length = 0;
    }
  }

  snapshot(): readonly EventDiag[] {
    return this.regs.map((r) => ({
      id: r.id,
      kind: r.kind,
      type: String(r.type),
      bound: !!r.boundTarget && !!r.wrapper,
      label: r.debugLabel,
    }));
  }

  hasAny(kind: TargetKind, type?: EventTypeV0) {
    return this.regs.some((r) => r.kind === kind && (type === undefined || r.type === type));
  }

  hasAnyAtAll() {
    return this.regs.length > 0;
  }
}
