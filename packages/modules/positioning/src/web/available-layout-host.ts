import { webMotionScales } from '@proto.ui/module-base';
import { parentOf, screenElement } from './screen-element';
import { acquireWebTranslation } from './translation-composition';
import type { AvailableLayoutFrame, AvailableSpaceRect } from '@proto.ui/core';
import { insetAt, resolveAvailableExtent } from '../available-layout';
import { createLayoutSettle, type LayoutShares } from './layout-settle';

// 只在布局还在路上时给出进度，避免将像素或 DOM 暴露给原型。
const progressReaders = new WeakMap<HTMLElement, () => number | undefined>();
export function readWebLayoutProgress(target: HTMLElement) {
  return progressReaders.get(target)?.();
}

const gapReaders = new WeakMap<HTMLElement, () => number>();
/** The room between a panel and its edge, which belongs to its extent. */
export const readWebLayoutGap = (target: HTMLElement) => gapReaders.get(target)?.() ?? 0;

type Written = { value: string; priority: string };
/** Host-only realization of neutral layout intent. No component policy or measurements escape. */
export function createWebAvailableLayout(target: HTMLElement) {
  let translation: ReturnType<typeof acquireWebTranslation> | null = null;
  const original = new Map<string, Written>();
  const projected = new Map<string, Written>();
  const relinquished = new Set<string>();
  let disposed = false;
  let status = 'disabled';
  let readProgress: (() => number | undefined) | undefined;
  let gap = 0;
  const readGap = () => (disposed || status !== 'ready' ? 0 : gap);
  let place: ((shares: LayoutShares) => void) | null = null;
  const settle = createLayoutSettle(
    () => target.ownerDocument.defaultView,
    (shares) => {
      if (!disposed && status === 'ready') place?.(shares);
    }
  );
  const read = (name: string): Written => ({
    value: target.style.getPropertyValue(name),
    priority: target.style.getPropertyPriority(name),
  });
  const equal = (a: Written, b: Written) => a.value === b.value && a.priority === b.priority;
  const write = (name: string, value: string) => {
    if (disposed || relinquished.has(name)) return;
    if (!original.has(name)) original.set(name, read(name));
    const before = projected.get(name) ?? original.get(name)!;
    if (!equal(read(name), before)) {
      relinquished.add(name);
      projected.delete(name);
      return;
    }
    const next = { value, priority: original.get(name)!.priority };
    if (!equal(read(name), next)) target.style.setProperty(name, value, next.priority);
    projected.set(name, read(name));
  };
  const restore = (only?: string) => {
    if (only === undefined || only === 'translate') {
      translation?.release();
      translation = null;
    }
    for (const [name, value] of projected) {
      if (only !== undefined && name !== only) continue;
      if (!equal(read(name), value)) {
        relinquished.add(name);
        projected.delete(name);
        continue;
      }
      const baseline = original.get(name)!;
      if (baseline.value) target.style.setProperty(name, baseline.value, baseline.priority);
      else target.style.removeProperty(name);
      projected.delete(name);
    }
  };
  const hide = (reason: string) => {
    settle.reset();
    place = null;
    write('display', 'none');
    status = relinquished.size ? 'ownership-lost' : reason;
  };
  function apply(frame: AvailableLayoutFrame | undefined, rect: AvailableSpaceRect | null) {
    if (disposed) return;
    if (!frame || frame.status === 'disabled') {
      settle.reset();
      place = null;
      restore();
      status = 'disabled';
      return;
    }
    if (frame.status !== 'ready') {
      hide('invalid');
      return;
    }
    if (!rect) {
      hide('unknown');
      return;
    }
    const value = frame.value;
    const view = target.ownerDocument.defaultView;
    if (!view) {
      hide('unknown');
      return;
    }
    const rootText = Number.parseFloat(
      view.getComputedStyle(target.ownerDocument.documentElement).fontSize
    );
    const horizontal = value.edge === 'left' || value.edge === 'right';
    const available = horizontal ? rect.width : rect.height;
    const cross = horizontal ? rect.height : rect.width;
    const bounds = resolveAvailableExtent(value, available, rootText, 0);
    if (!bounds) {
      hide('invalid');
      return;
    }
    const computed = view.getComputedStyle(target);
    // 只认可 RootMotion 仍在目标自身持有的等比缩放。样式表同值不能替代已撤销的写入。
    // 坐标从最近的屏幕元素算起，它外面的变换不影响这里。
    const screen = screenElement(target);
    let element: Element | null = target;
    while (element && element !== screen) {
      const style = view.getComputedStyle(element);
      const effect = (name: string) => {
        const token = style.getPropertyValue(name);
        return !!token && token !== 'none' && token !== 'normal';
      };
      const scale = style.getPropertyValue('scale');
      const transformed =
        effect('transform') ||
        effect('rotate') ||
        (effect('scale') &&
          scale !== '1' &&
          (element !== target ||
            webMotionScales.get(target) !== scale ||
            target.style.getPropertyValue('scale') !== scale ||
            !Number.isFinite(Number(scale)) ||
            Number(scale) <= 0));
      const ancestorBlock =
        element !== target &&
        (effect('translate') ||
          effect('filter') ||
          effect('backdrop-filter') ||
          effect('perspective') ||
          /(?:layout|paint|strict|content)/.test(style.getPropertyValue('contain')) ||
          /(?:transform|translate|scale|rotate|filter|perspective)/.test(
            style.getPropertyValue('will-change')
          ));
      if (transformed || ancestorBlock) {
        hide('unsupported-transform');
        return;
      }
      element = parentOf(element);
    }
    const metric = (name: string) => {
      const token = computed.getPropertyValue(name);
      return token ? Number.parseFloat(token) : 0;
    };
    const widthChrome = [
      'padding-left',
      'padding-right',
      'border-left-width',
      'border-right-width',
    ].reduce((n, key) => n + metric(key), 0);
    const heightChrome = [
      'padding-top',
      'padding-bottom',
      'border-top-width',
      'border-bottom-width',
    ].reduce((n, key) => n + metric(key), 0);
    const extent = value.extent === 'fraction' ? bounds.extent : bounds.cap;
    const room = insetAt(value, value.fraction);
    if (
      ![widthChrome, heightChrome, extent, cross].every(Number.isFinite) ||
      extent <= room ||
      cross <= 2 * room ||
      (horizontal ? widthChrome : heightChrome) > extent - room ||
      (horizontal ? heightChrome : widthChrome) > cross - 2 * room
    ) {
      hide('infeasible');
      return;
    }
    const px = (n: number) => `${n}px`;
    write('position', 'fixed');
    write('box-sizing', 'border-box');
    for (const edge of ['top', 'right', 'bottom', 'left']) write(`margin-${edge}`, '0px');
    write('right', 'auto');
    write('bottom', 'auto');
    if (horizontal) write('left', px(value.edge === 'right' ? rect.x + rect.width : rect.x));
    else write('top', px(value.edge === 'bottom' ? rect.y + rect.height : rect.y));
    write(horizontal ? 'min-height' : 'min-width', '0px');
    write(horizontal ? 'min-width' : 'min-height', px(Math.max(0, bounds.minimum - room)));
    place = ({ fraction, displacement }) => {
      gap = insetAt(value, fraction);
      // A slide of the whole box has this way to go too.
      if (value.inset) write('--pui-slide-gap', px(gap));
      write(horizontal ? 'top' : 'left', px((horizontal ? rect.y : rect.x) + gap));
      write(horizontal ? 'height' : 'width', px(cross - 2 * gap));
      write(horizontal ? 'max-height' : 'max-width', px(cross - 2 * gap));
      write(horizontal ? 'max-width' : 'max-height', px(bounds.cap - gap));
      write(
        horizontal ? 'width' : 'height',
        value.extent === 'intrinsic' ? 'auto' : px(Math.max(0, fraction * bounds.cap - gap))
      );
      if (relinquished.has('translate')) return;
      const trailing = value.edge === 'bottom' || value.edge === 'right';
      const offset = trailing ? displacement - 1 : -displacement;
      translation ??= acquireWebTranslation(target, 'layout');
      const zero = { px: 0, rootText: 0, ownBox: 0 };
      const outward = trailing ? displacement : -displacement;
      const inward = (1 - displacement) * gap;
      const shifted = { px: trailing ? -inward : inward, rootText: 0, ownBox: offset };
      if (
        !translation.set(
          horizontal ? [shifted, zero] : [zero, shifted],
          horizontal ? [outward, 0] : [0, outward]
        )
      ) {
        relinquished.add('translate');
        translation.release();
        translation = null;
      }
    };
    place(settle.aim({ fraction: value.fraction, displacement: value.displacement }, value.settle));
    restore('display');
    status = relinquished.size ? 'ownership-lost' : 'ready';
    readProgress = () => {
      if (disposed || status !== 'ready') return;
      const shares = settle.running();
      if (!shares) return;
      const size = value.extent === 'intrinsic' ? 1 : shares.fraction;
      return Math.min(1, size) * Math.max(0, 1 - shares.displacement);
    };
    progressReaders.set(target, readProgress);
    gapReaders.set(target, readGap);
  }
  return {
    apply,
    getStatus: () => status,
    dispose() {
      if (disposed) return;
      settle.reset();
      restore();
      if (progressReaders.get(target) === readProgress) progressReaders.delete(target);
      if (gapReaders.get(target) === readGap) gapReaders.delete(target);
      disposed = true;
      status = 'disposed';
    },
  };
}
