import { observeAnchorMotion } from './anchor-motion';
import { ownStyles } from './owned-style-lease';
import { observeRootSpace } from './root-space-observer';
import {
  createBorderBoxSizeLease,
  type BorderBoxSizeResult,
  hasBorderBoxInlineClipping,
  layoutInlineStart,
  measureBorderBoxInlineGutter,
} from './border-box-size-lease';
import type {
  AnchoredPositionConnection,
  TargetAlignmentConnection,
  TargetAlignmentStatus,
} from '@proto.ui/core';
import type { AnchoredPositionHostLease } from '../caps';
import {
  reduceScrollExpansion,
  solveTargetAlignment,
  type TargetAlignmentPlan,
} from '../geometry/target-alignment';

export const isHtmlElement = (value: unknown): value is HTMLElement =>
  !!value &&
  typeof value === 'object' &&
  (value as Node).nodeType === 1 &&
  typeof (value as HTMLElement).getBoundingClientRect === 'function' &&
  'offsetWidth' in value &&
  'style' in value;

export function observeResizeBoxes(
  view: (Window & typeof globalThis) | null | undefined,
  targets: Iterable<Element>,
  onResize: () => void
): ResizeObserver[] {
  return typeof view?.ResizeObserver === 'function'
    ? (['content-box', 'border-box'] as const).map((box) => {
        const observer = new view.ResizeObserver(onResize);
        for (const target of targets) observer.observe(target, { box });
        return observer;
      })
    : [];
}

const element = isHtmlElement;

/** Unscrolled layout offset, independent of transforms and intervening positioned ancestors. */
function layoutTop(node: HTMLElement): number {
  let top = 0;
  let current: HTMLElement | null = node;
  while (current) {
    top += current.offsetTop;
    const parent: Element | null = current.offsetParent;
    if (!element(parent)) break;
    top += parent.clientTop;
    current = parent;
  }
  return top;
}
const relativeTop = (node: HTMLElement, ancestor: HTMLElement) =>
  layoutTop(node) - layoutTop(ancestor) - ancestor.clientTop;

const TARGET_KEYS = [
  'surface',
  'scrollport',
  'blockReference',
  'inlineReference',
  'blockTarget',
  'inlineTarget',
] as const;

type Targets = {
  [K in (typeof TARGET_KEYS)[number]]: HTMLElement;
};

export function sameSizeMatch(
  a?: { reference: unknown; targets: readonly unknown[] },
  b?: { reference: unknown; targets: readonly unknown[] }
): boolean {
  return (
    (!a && !b) ||
    (!!a &&
      !!b &&
      a.reference === b.reference &&
      a.targets.length === b.targets.length &&
      a.targets.every((target, index) => target === b.targets[index]))
  );
}

type AlignmentInput = Pick<
  AnchoredPositionConnection,
  'floating' | 'targetAlignment' | 'onAlignment'
>;
function sameGeometry(a: AlignmentInput, b: AlignmentInput): boolean {
  const x = a.targetAlignment,
    y = b.targetAlignment;
  if (!x || !y || a.floating !== b.floating) return false;
  return (
    sameSizeMatch(x.sizeMatch, y.sizeMatch) &&
    ([...TARGET_KEYS, 'atStart', 'atEnd', 'inlineStart'] as const).every(
      (key) => x[key] === y[key]
    ) &&
    (
      ['boundary', 'margin', 'minimumTargetSpanCount', 'inlineOverflow', 'expandOnScroll'] as const
    ).every((key) => x.constraints[key] === y.constraints[key])
  );
}

export function createTargetAlignmentLease(initial: AlignmentInput): AnchoredPositionHostLease {
  let connection = initial;
  let disposed = false;
  let version = 0;
  let lastStatus: TargetAlignmentStatus | null = null;
  let stop: (() => void) | null = null;
  let restore: (() => void) | null = null;
  let updateGeometry: (() => void) | null = null;

  const retire = () => {
    stop?.();
    stop = null;
    updateGeometry = null;
    restore?.();
    restore = null;
  };
  const start = () => {
    const current = connection;
    const request = ++version;
    lastStatus = null;
    retire();
    const live = () => !disposed && version === request;
    const report = (status: TargetAlignmentStatus) => {
      if (live()) {
        lastStatus = status;
        connection.onAlignment?.(status);
      }
    };
    const pending = (reason: 'missing-target' | 'detached-target' = 'missing-target') =>
      report({ status: 'pending-target', reason });
    const descriptor = current.targetAlignment;
    const keys = TARGET_KEYS;
    if (
      !descriptor ||
      !element(current.floating) ||
      !keys.every((key) => element(descriptor[key]))
    ) {
      pending();
      return;
    }
    const targets = descriptor as TargetAlignmentConnection & Targets;
    const frame = current.floating;
    const doc = frame.ownerDocument;
    const view = doc.defaultView;
    if (!view) {
      pending('detached-target');
      return;
    }
    const sizing = descriptor.sizeMatch;
    if (
      sizing &&
      (!element(sizing.reference) || sizing.targets.length === 0 || !sizing.targets.every(element))
    ) {
      pending();
      return;
    }
    const sizeTargets = sizing ? (sizing.targets as readonly HTMLElement[]) : [];
    const sizeLease = sizing
      ? createBorderBoxSizeLease(sizing.reference as HTMLElement, sizeTargets, live)
      : null;
    const owned = ownStyles(frame);
    const rejectAdmission = (reason: 'invalid-geometry' | 'ownership-lost' | 'size-conflict') => {
      // Admission failure is observable synchronously. Roll back our sizing
      // before delivery; pending layout keeps its identity claims instead.
      sizeLease?.abort(reason);
      report({ status: 'unavailable', reason });
    };
    const reportSizeFailure = (
      result: Extract<BorderBoxSizeResult, { kind: 'pending' | 'unavailable' }>
    ) => {
      if (result.kind === 'pending') pending();
      else if (result.reason === 'detached-target') pending('detached-target');
      else report({ status: 'unavailable', reason: result.reason });
    };
    const prepareSize = () => {
      if (!sizeLease) return true;
      const result = sizeLease.prepare();
      if (result.kind === 'prepared') return true;
      reportSizeFailure(result);
      return false;
    };
    restore = () => {
      owned.restore();
      sizeLease?.restore();
    };
    let plan: TargetAlignmentPlan | null = null;
    let requestedSpan = 0;
    let previousScroll = targets.scrollport.scrollTop;
    let expand = false;
    let frameTask: number | null = null;
    let applied = false;
    let writing = false;
    let ownershipLost = false;
    let referenceBox: readonly number[] | null = null;
    const write = (name: string, value: string) => {
      if (!live() || ownershipLost) return false;
      if (!owned.write(name, value)) {
        ownershipLost = true;
        rejectAdmission('ownership-lost');
        return false;
      }
      return true;
    };
    const connected = () =>
      frame.isConnected &&
      keys.every((key) => targets[key].isConnected && targets[key].ownerDocument === doc) &&
      sizeTargets.every((target) => target.isConnected && target.ownerDocument === doc);
    const readViewport = () => {
      const root = doc.documentElement;
      return {
        width: root.clientWidth > 0 ? root.clientWidth : view.innerWidth,
        height: root.clientHeight > 0 ? root.clientHeight : view.innerHeight,
      };
    };
    const viewportPending = () => {
      const { width, height } = readViewport();
      const c = descriptor.constraints;
      // The numerical plan deliberately preserves a tiny viewport's derived
      // negative maximum. It is not a CSS length or a lost style claim. Keep
      // this current lease pending until there is a positive usable block span.
      // Invalid dimensions/constraints still reach the normal rejection path.
      return (
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        width >= 0 &&
        height >= 0 &&
        Number.isFinite(c.margin * 2) &&
        c.margin >= 0 &&
        Number.isFinite(c.minimumTargetSpanCount) &&
        c.minimumTargetSpanCount > 0 &&
        c.boundary === 'layout-viewport' &&
        c.inlineOverflow === 'preserve-start' &&
        typeof c.expandOnScroll === 'boolean' &&
        (width === 0 || height <= c.margin * 2)
      );
    };
    const readPlan = (): TargetAlignmentPlan | null => {
      if (!live() || !connected()) {
        if (live()) report({ status: 'pending-target', reason: 'detached-target' });
        return null;
      }
      if (viewportPending()) {
        pending();
        return null;
      }
      const reference = targets.blockReference.getBoundingClientRect();
      // Floating layout uses CSSOM offset precision, not the Surface's animated paint bounds.
      // Keep the neutral Frame origin and reference viewport fractions.
      const frameBox = frame.getBoundingClientRect();
      const origin = frameBox.left - layoutInlineStart(frame);
      const surfaceLeft = origin + layoutInlineStart(targets.surface);
      const surfaceWidth = targets.surface.offsetWidth;
      if (targets.blockTarget.offsetHeight <= 0 || reference.height <= 0) {
        pending();
        return null;
      }
      const paint = view.getComputedStyle(targets.surface);
      const scroll = view.getComputedStyle(targets.scrollport);
      const css = (text: string) => Number.parseFloat(text);
      const gutters = sizeTargets.map((target) =>
        measureBorderBoxInlineGutter(target, targets.surface)
      );
      if (gutters.some((gutter) => gutter === null)) {
        rejectAdmission('invalid-geometry');
        return null;
      }
      const minimumOuterInlineSpan = sizeTargets.length
        ? (sizing?.reference as HTMLElement).offsetWidth + Math.max(...(gutters as number[]))
        : undefined;
      const frameStyle = view.getComputedStyle(frame);
      const direction = frameStyle.direction === 'rtl' ? 'rtl' : 'ltr';
      const matchedTarget = sizeTargets.includes(targets.blockTarget);
      const targetLeft = origin + layoutInlineStart(targets.blockTarget);
      // How much further in the target starts in the Surface than its reference does in the control.
      const inlineTargetInset = () => {
        const start = origin + layoutInlineStart(targets.inlineTarget);
        const value = targets.inlineReference.getBoundingClientRect();
        const inset =
          direction === 'rtl'
            ? surfaceLeft + surfaceWidth - start - targets.inlineTarget.offsetWidth
            : start - surfaceLeft;
        const own =
          direction === 'rtl' ? reference.right - value.right : value.left - reference.left;
        return Math.max(0, inset - own);
      };
      const inlineStartInset = matchedTarget
        ? direction === 'rtl'
          ? surfaceLeft + surfaceWidth - targetLeft - targets.blockTarget.offsetWidth
          : targetLeft - surfaceLeft
        : descriptor.inlineStart === 'target'
          ? inlineTargetInset()
          : undefined;
      // Resolved fixed insets expose the neutral Frame's containing block.
      // Root clientWidth excludes a classic scrollbar but does not describe
      // both reserved gutters: viewport rects then have a nonzero origin and
      // a different width from the space used by CSS left/right. Keep the
      // reference, Surface and collision bounds in that same local space.
      const pixels = (value: string) =>
        value.endsWith('px') ? Number.parseFloat(value) : Number.NaN;
      const left = pixels(frameStyle.left);
      const right = pixels(frameStyle.right);
      const marginLeft = pixels(frameStyle.marginLeft);
      const marginRight = pixels(frameStyle.marginRight);
      const fixedWidth = left + frameBox.width + right + marginLeft + marginRight;
      const fixedOrigin = frameBox.left - left - marginLeft;
      const hasFixedSpace =
        frameBox.width > 0 &&
        Number.isFinite(fixedWidth) &&
        fixedWidth > 0 &&
        Number.isFinite(fixedOrigin);
      // Environments without layout do not resolve auto insets to pixels.
      const inlineOrigin = hasFixedSpace ? fixedOrigin : 0;
      const vp = readViewport();
      const viewportWidth = hasFixedSpace ? fixedWidth : vp.width;
      const viewportHeight = vp.height;
      const result = solveTargetAlignment(
        {
          direction,
          viewport: { width: viewportWidth, height: viewportHeight },
          reference: {
            left: reference.left - inlineOrigin,
            right: reference.right - inlineOrigin,
            top: reference.top,
            width: reference.width,
            height: reference.height,
          },
          surface: {
            left: surfaceLeft - inlineOrigin,
            right: surfaceLeft + surfaceWidth - inlineOrigin,
            width: surfaceWidth,
            clientHeight: targets.surface.clientHeight,
            borderTop: css(paint.borderTopWidth),
            borderBottom: css(paint.borderBottomWidth),
            paddingTop: css(paint.paddingTop),
            paddingBottom: css(paint.paddingBottom),
          },
          target: {
            offset: relativeTop(targets.blockTarget, targets.scrollport),
            height: targets.blockTarget.offsetHeight,
            atStart: descriptor.atStart,
            atEnd: descriptor.atEnd,
            ...(minimumOuterInlineSpan === undefined ? {} : { minimumOuterInlineSpan }),
            ...(inlineStartInset === undefined ? {} : { inlineStartInset }),
          },
          scrollport: {
            scrollHeight: targets.scrollport.scrollHeight,
            offsetTop: relativeTop(targets.scrollport, targets.surface),
            height: targets.scrollport.offsetHeight,
            paddingTop: css(scroll.paddingTop),
            paddingBottom: css(scroll.paddingBottom),
          },
        },
        descriptor.constraints
      );
      if (!live()) return null;
      if (result.kind !== 'plan') {
        rejectAdmission('invalid-geometry');
        return null;
      }
      return result.plan;
    };
    const equivalent = (a: TargetAlignmentPlan, b: TargetAlignmentPlan) =>
      a.inline.edge === b.inline.edge &&
      a.block.pin === b.block.pin &&
      Math.abs(a.inline.inset - b.inline.inset) < 0.01 &&
      Math.abs(a.inline.minimumSpan - b.inline.minimumSpan) < 0.01 &&
      Math.abs(a.block.requestedSpan - b.block.requestedSpan) < 0.01 &&
      Math.abs(a.block.minimumSpan - b.block.minimumSpan) < 0.01 &&
      Math.abs(a.block.maximumSpan - b.block.maximumSpan) < 0.01 &&
      a.requestedScroll === b.requestedScroll;
    const position = () => {
      if (!live() || writing || ownershipLost) return;
      writing = true;
      let stable = false;
      let nextReferenceBox: readonly number[] = [];
      try {
        const unavailable = sizeLease?.checkAvailability();
        if (unavailable) {
          reportSizeFailure(unavailable);
          return;
        }
        if (!owned.isCurrent()) {
          ownershipLost = true;
          rejectAdmission('ownership-lost');
          return;
        }
        if (viewportPending()) {
          pending();
          return;
        }
        const reference = targets.blockReference.getBoundingClientRect();
        nextReferenceBox = [reference.left, reference.top, reference.width, reference.height];
        const referenceChanged =
          !!referenceBox && nextReferenceBox.some((value, index) => value !== referenceBox![index]);
        for (const [name, value] of Object.entries({
          position: 'fixed',
          display: 'flex',
          'flex-direction': 'column',
          // Scroll expansion owns end alignment only while its reference
          // geometry is current. A new reference plan resets that alignment
          // with its span/scroll; a same-reference refresh retains expansion.
          ...(!applied || referenceChanged ? { 'justify-content': 'normal' } : {}),
          // Neutral reference facts, matching the edge host and native targets.
          // Family recipes may bind popup chrome to the anchor without a size lease.
          '--proto-ui-anchor-width': `${targets.blockReference.offsetWidth}px`,
          '--proto-ui-anchor-height': `${targets.blockReference.offsetHeight}px`,
        }))
          if (!write(name, value)) return;
        if (!prepareSize()) return;
        // Inline constraints can reflow preceding rows. Never use pre-width block metrics.
        let candidate = readPlan();
        if (!candidate) return;
        for (let pass = 0; pass < 4; pass++) {
          for (const [name, value] of Object.entries({
            'min-width': `${candidate.inline.minimumSpan}px`,
            ...(sizeLease ? { width: `${candidate.inline.minimumSpan}px` } : {}),
            [candidate.inline.edge]: `${candidate.inline.inset}px`,
            [candidate.inline.edge === 'left' ? 'right' : 'left']: '',
          }))
            if (!write(name, value)) return;
          if (!prepareSize()) return;
          const constrained = readPlan();
          if (!constrained) return;
          plan = constrained;
          const nextSpan =
            applied && !referenceChanged
              ? Math.min(Math.max(requestedSpan, plan.block.requestedSpan), plan.block.maximumSpan)
              : plan.block.requestedSpan;
          const styles: Record<string, string> = {
            top: plan.block.pin === 'start' ? '0px' : '',
            bottom: plan.block.pin === 'end' ? '0px' : '',
            margin: `${plan.block.margin}px 0px`,
            height: `${nextSpan}px`,
            'min-height': `${plan.block.minimumSpan}px`,
            'max-height': `${plan.block.maximumSpan}px`,
          };
          for (const [name, value] of Object.entries(styles)) if (!write(name, value)) return;
          requestedSpan = nextSpan;
          if ((!applied || referenceChanged) && plan.requestedScroll !== undefined && live())
            targets.scrollport.scrollTop = plan.requestedScroll;
          else if (referenceChanged && live()) targets.scrollport.scrollTop = 0;
          previousScroll = targets.scrollport.scrollTop;
          const settled = readPlan();
          if (!settled) return;
          if (equivalent(candidate, constrained) && equivalent(constrained, settled)) {
            // Certify the dimensions already used by this plan without writing
            // again. A late reference resize consumes another existing bounded
            // solve pass; it cannot silently admit a plan for an earlier size.
            const sized = sizeLease?.verify();
            if (sized?.kind === 'reference-changed') {
              if (!prepareSize()) return;
              const resized = readPlan();
              if (!resized) return;
              candidate = resized;
              continue;
            }
            if (sized?.kind === 'unavailable' || sized?.kind === 'pending') {
              reportSizeFailure(sized);
              return;
            }
            for (const target of sizeTargets) {
              const clipped = hasBorderBoxInlineClipping(target, frame);
              if (clipped !== false) {
                rejectAdmission(clipped === null ? 'invalid-geometry' : 'size-conflict');
                return;
              }
            }
            stable = true;
            break;
          }
          candidate = settled;
        }
      } finally {
        writing = false;
      }
      if (!live()) return;
      if (!stable) {
        rejectAdmission('invalid-geometry');
        return;
      }
      const firstApply = !applied;
      referenceBox = nextReferenceBox;
      if (firstApply || lastStatus?.status !== 'applied') {
        applied = true;
        report({ status: 'applied' });
        if (!live()) return;
      }
      if (firstApply) {
        frameTask = view.requestAnimationFrame(() => {
          frameTask = null;
          if (live()) expand = descriptor.constraints.expandOnScroll;
        });
      }
    };
    const onScroll = () => {
      if (!live() || writing || ownershipLost || !plan || viewportPending()) return;
      const actualScroll = targets.scrollport.scrollTop;
      const result = reduceScrollExpansion({
        enabled: expand,
        previousActualScroll: previousScroll,
        actualScroll,
        previousRequestedSpan: requestedSpan,
        minimumSpan: plan.block.minimumSpan,
        availableSpan: plan.block.maximumSpan,
        pin: plan.block.pin,
      });
      if (result.kind !== 'plan') return;
      previousScroll = actualScroll;
      writing = true;
      try {
        if (result.plan.requestedSpan !== undefined) {
          if (!write('height', `${result.plan.requestedSpan}px`)) return;
          requestedSpan = result.plan.requestedSpan;
        }
        if (result.plan.contentAlignment && !write('justify-content', 'flex-end')) return;
        if (result.plan.requestedScroll !== undefined && live())
          targets.scrollport.scrollTop = result.plan.requestedScroll;
        previousScroll = targets.scrollport.scrollTop;
      } finally {
        writing = false;
      }
    };
    const motion = observeAnchorMotion(targets.blockReference, frame, position);
    const invalidate = () => {
      if (!live() || ownershipLost) return;
      motion.refresh();
      const wasApplied = lastStatus?.status === 'applied';
      position();
      if (wasApplied && lastStatus?.status === 'applied' && live()) motion.wake();
    };
    const onOuterScroll = (event: Event) => {
      if (event.target !== targets.scrollport) invalidate();
    };
    const observedTargets = new Set([frame, ...keys.map((key) => targets[key]), ...sizeTargets]);
    // These metrics use both boxes. One observer cannot retain two box registrations per target.
    const observers = observeResizeBoxes(view, observedTargets, invalidate);
    targets.scrollport.addEventListener('scroll', onScroll);
    doc.addEventListener('scroll', onOuterScroll, true);
    view.addEventListener('resize', invalidate);
    // Root/body gutters can move an unchanged reference without a window
    // resize or any observed part resizing. Share the active root-space lease.
    const stopRoot = observeRootSpace(doc, invalidate);
    stop = () => {
      motion.dispose();
      stopRoot();
      for (const observer of observers) observer.disconnect();
      targets.scrollport.removeEventListener('scroll', onScroll);
      doc.removeEventListener('scroll', onOuterScroll, true);
      view.removeEventListener('resize', invalidate);
      if (frameTask !== null) view.cancelAnimationFrame(frameTask);
      frameTask = null;
    };
    updateGeometry = invalidate;
    position();
  };
  start();
  return {
    update(next) {
      if (disposed) return;
      if (sameGeometry(connection, next)) {
        connection = next;
        const request = version;
        updateGeometry?.();
        if (!disposed && version === request && connection === next && lastStatus)
          next.onAlignment?.(lastStatus);
        return;
      }
      connection = next;
      start();
    },
    requestUpdate() {
      if (!disposed) updateGeometry?.();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      version++;
      retire();
    },
  };
}
