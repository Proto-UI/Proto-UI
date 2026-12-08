import { getSemanticGroupKeyV0, type ResidentMotionProperty } from '@proto.ui/core';
export type MotionLength = Readonly<{ px: number; rem: number; percent: number }>;
export type MotionTranslate = Readonly<{ x: MotionLength; y: MotionLength }>;
export type MotionColor = Readonly<{ role: string; alpha: number }>;
/** The variable spelling is the governed numeric-State projection, not arbitrary CSS. */
export function motionWidthSource(token: string): string | null {
  return token.match(/^w-\[calc\(var\(--pui-([a-z][a-z0-9-]*)\)\*1%\)\]$/)?.[1] ?? null;
}
const mkLength = (px = 0, rem = 0, percent = 0): MotionLength => ({ px, rem, percent });
const zero = (): MotionLength => Object.freeze(mkLength());
function length(raw: string, negative: boolean): MotionLength | null {
  let result: MotionLength | null = null;
  if (/^\d+(?:\.\d+)?$/.test(raw)) result = mkLength(0, Number(raw) / 4);
  else if (raw === 'px') result = mkLength(1);
  else if (/^\d+\/\d+$/.test(raw)) {
    const [numerator, denominator] = raw.split('/').map(Number);
    if (Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && denominator > 0)
      result = mkLength(0, 0, (100 * numerator) / denominator);
  } else if (raw === 'full') result = mkLength(0, 0, 100);
  else if (/^\[calc\(/.test(raw)) {
    const calc = raw
      .replaceAll('_', '')
      .match(/^\[calc\((-?\d+(?:\.\d+)?)%([+-])(\d+(?:\.\d+)?)(px|rem)\)\]$/);
    if (calc) {
      const offset = Number(calc[3]) * (calc[2] === '-' ? -1 : 1);
      result = mkLength(
        calc[4] === 'px' ? offset : 0,
        calc[4] === 'rem' ? offset : 0,
        Number(calc[1])
      );
    }
  } else {
    const m = raw.match(/^\[(-?\d+(?:\.\d+)?)(px|rem|%)\]$/);
    if (m) {
      const n = Number(m[1]);
      result = mkLength(m[2] === 'px' ? n : 0, m[2] === 'rem' ? n : 0, m[2] === '%' ? n : 0);
    }
  }
  return (
    result && Object.freeze(negative ? mkLength(-result.px, -result.rem, -result.percent) : result)
  );
}
/** Split only top-level variant separators; arbitrary selectors/values may contain colons. */
function utility(token: string): { value: string; scoped: boolean; important: boolean } {
  let square = 0,
    round = 0,
    start = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (c === '[') square++;
    else if (c === ']') square--;
    else if (c === '(') round++;
    else if (c === ')') round--;
    else if (c === ':' && square === 0 && round === 0) start = i + 1;
  }
  const raw = token.slice(start);
  const value = raw.replace(/^!|!$/g, '');
  return { value, scoped: start > 0, important: value !== raw };
}
/** Consumes final semantic tokens, never lowered host selectors or CSS strings. */
export function extractResidentMotionTarget(
  tokens: readonly string[],
  property: ResidentMotionProperty,
  numbers: Readonly<Record<string, number>> = {}
):
  | {
      supported: true;
      value: MotionTranslate | MotionColor | MotionLength;
      ownedTokens: readonly string[];
    }
  | { supported: false; reason: string } {
  const relevant = (t: string) =>
    property === 'translate'
      ? /^-?translate-[xy]-/.test(t)
      : property === 'width'
        ? /^w-/.test(t)
        : getSemanticGroupKeyV0(t) === 'bg-';
  const utilities = tokens.map(utility);
  if (utilities.some((t) => (t.scoped || t.important) && relevant(t.value)))
    return { supported: false, reason: 'selector-dependent-target' };
  if (utilities.some((t) => /^(transition($|-)|animate-)/.test(t.value)))
    return { supported: false, reason: 'competing-timing-writer' };
  const owned = tokens.filter(relevant);
  if (property === 'translate') {
    if (utilities.some((t) => /^-?(transform|rotate-|scale-|skew-|perspective-)/.test(t.value)))
      return { supported: false, reason: 'transform-composition-unavailable' };
    let x = zero(),
      y = zero();
    const seen = new Set<string>();
    for (const token of owned) {
      const m = token.match(/^(-?)translate-([xy])-(.+)$/)!;
      if (seen.has(m[2])) return { supported: false, reason: 'ambiguous-target' };
      seen.add(m[2]);
      const v = length(m[3], m[1] === '-');
      if (!v) return { supported: false, reason: 'length-unavailable' };
      if (m[2] === 'x') x = v;
      else y = v;
    }
    if (!owned.length) return { supported: false, reason: 'missing-target' };
    return { supported: true, value: Object.freeze({ x, y }), ownedTokens: Object.freeze(owned) };
  }
  if (owned.length !== 1) return { supported: false, reason: 'missing-or-ambiguous-target' };
  if (property === 'width') {
    const source = motionWidthSource(owned[0]);
    const descriptor = source ? Object.getOwnPropertyDescriptor(numbers, source) : undefined;
    const percent = descriptor && 'value' in descriptor ? descriptor.value : undefined;
    const value = source
      ? typeof percent === 'number' && Number.isFinite(percent) && percent >= 0
        ? Object.freeze({ px: 0, rem: 0, percent })
        : null
      : length(owned[0].slice(2), false);
    if (!value)
      return {
        supported: false,
        reason: source ? 'numeric-source-unavailable' : 'length-unavailable',
      };
    return { supported: true, value, ownedTokens: Object.freeze(owned) };
  }
  const m = owned[0].match(/^bg-([a-z][a-z0-9-]*)(?:\/(\d+(?:\.\d+)?))?$/);
  if (!m || (m[2] !== undefined && Number(m[2]) > 100))
    return { supported: false, reason: 'color-unavailable' };
  return {
    supported: true,
    value: Object.freeze({ role: m[1], alpha: m[2] === undefined ? 1 : Number(m[2]) / 100 }),
    ownedTokens: Object.freeze(owned),
  };
}
export function resolveMotionTranslate(
  value: MotionTranslate,
  basis: { rootFontPx: number | null; width: number | null; height: number | null }
): readonly number[] | null {
  const axis = (v: MotionLength, size: number | null) => {
    if (
      (v.rem &&
        (basis.rootFontPx === null ||
          !Number.isFinite(basis.rootFontPx) ||
          basis.rootFontPx < 0)) ||
      (v.percent && (size === null || !Number.isFinite(size) || size < 0))
    )
      return null;
    const result = v.px + v.rem * (basis.rootFontPx ?? 0) + (v.percent * (size ?? 0)) / 100;
    return Number.isFinite(result) ? result : null;
  };
  const x = axis(value.x, basis.width),
    y = axis(value.y, basis.height);
  return x === null || y === null ? null : Object.freeze([x, y]);
}

export function resolveMotionWidth(
  value: MotionLength,
  basis: { rootFontPx: number | null; containingBlockWidth?: number | null }
): readonly number[] | null {
  const resolved = resolveMotionTranslate(
    { x: value, y: zero() },
    { rootFontPx: basis.rootFontPx, width: basis.containingBlockWidth ?? null, height: null }
  );
  return resolved && resolved[0] >= 0 ? Object.freeze([resolved[0]]) : null;
}
