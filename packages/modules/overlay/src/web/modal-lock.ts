import type { OverlayModal } from '../caps';

const OVERFLOW_PROPS = ['overflow', 'overflow-x', 'overflow-y'] as const;

type InlineStyleSnapshot = { value: string; priority: string };
type Lock = {
  owners: Set<object>;
  overflow: InlineStyleSnapshot[];
  padding: Map<string, InlineStyleSnapshot>;
};
const locks = new WeakMap<HTMLElement, Lock>();

function snapshotInlineStyle(el: HTMLElement, property: string): InlineStyleSnapshot {
  return {
    value: el.style.getPropertyValue(property),
    priority: el.style.getPropertyPriority(property),
  };
}

function restoreInlineStyle(
  el: HTMLElement,
  property: string,
  snapshot: InlineStyleSnapshot
): void {
  if (snapshot.value) el.style.setProperty(property, snapshot.value, snapshot.priority);
  else el.style.removeProperty(property);
}

// Root clientWidth is the viewport width in standards mode and may grow even
// when scrollbar-gutter:stable still reserves space inside the root border box.
// Intersect both measurements instead of equating scrollbar disappearance with
// newly usable page width. The rectangle also preserves the actual gutter side.
function readPageInlineSpace(root: HTMLElement) {
  const rect = root.getBoundingClientRect();
  const width = Math.max(0, Math.min(root.clientWidth, rect.width));
  return { width, left: rect.left + root.clientLeft };
}

/**
 * Web scroll-lock realization; one owner cannot release another owner's lock.
 * Compensates only the measured removed gutter on its actual side so the page does
 * not shift horizontally when the lock engages.
 */
export function createWebOverlayModal(doc: Document): OverlayModal {
  const owner = {};
  let body: HTMLElement | null = null;
  return {
    lock() {
      if (body || !doc.body) return;
      const target = doc.body;
      body = target;
      let lock = locks.get(target);
      if (!lock) {
        const root = doc.documentElement;
        const before = readPageInlineSpace(root);
        const computed = doc.defaultView?.getComputedStyle(target);
        const originalPadding = {
          left: Number.parseFloat(computed?.paddingLeft ?? ''),
          right: Number.parseFloat(computed?.paddingRight ?? ''),
        };
        const overflow = OVERFLOW_PROPS.map((prop) => snapshotInlineStyle(target, prop));
        lock = {
          owners: new Set(),
          overflow,
          padding: new Map(),
        };
        locks.set(target, lock);
        const lockPriority = overflow.find((s) => s.priority)?.priority ?? '';
        OVERFLOW_PROPS.forEach((prop, i) => {
          if (i === 0 || overflow[i].value) target.style.setProperty(prop, 'hidden', lockPriority);
        });
        // Reading after the lock flushes real layout. A root scrollbar or a
        // stable gutter may survive body overflow:hidden and need no padding.
        const after = readPageInlineSpace(root);
        const gained = Math.max(0, after.width - before.width);
        const left = Math.min(gained, Math.max(0, before.left - after.left));
        for (const [side, amount] of [
          ['left', left],
          ['right', gained - left],
        ] as const) {
          if (!Number.isFinite(amount) || amount <= 0) continue;
          const property = `padding-${side}`;
          const snapshot = snapshotInlineStyle(target, property);
          lock.padding.set(property, snapshot);
          const base = originalPadding[side];
          target.style.setProperty(
            property,
            `${(Number.isFinite(base) ? base : 0) + amount}px`,
            snapshot.priority
          );
        }
      }
      lock.owners.add(owner);
    },
    unlock() {
      if (!body) return;
      const target = body;
      body = null;
      const lock = locks.get(target);
      if (!lock) return;
      lock.owners.delete(owner);
      if (lock.owners.size) return;
      OVERFLOW_PROPS.forEach((prop, i) => {
        if (i === 0 || lock.overflow[i].value) restoreInlineStyle(target, prop, lock.overflow[i]);
      });
      for (const [property, snapshot] of lock.padding)
        restoreInlineStyle(target, property, snapshot);
      locks.delete(target);
    },
  };
}
