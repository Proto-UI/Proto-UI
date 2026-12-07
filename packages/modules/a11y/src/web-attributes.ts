import type { A11ySemanticObjectSnapshot } from '@proto.ui/core';

const ariaAttrEntries = (keys: string) =>
  keys
    .split(' ')
    .map((key) => [key, `aria-${key.replace(/^column/, 'col').toLowerCase()}`] as const);

export const ARIA_STATE_ATTRS = /*#__PURE__*/ ariaAttrEntries(
  'atomic autocomplete current sort busy checked disabled expanded hasPopup invalid live orientation pressed rowCount columnCount rowIndex columnIndex rowSpan columnSpan readOnly required selected modal multiSelectable valueMin valueMax valueNow valueText level posInSet setSize'
);

const TABLE_COUNT_STATE_KEYS: readonly string[] = ['rowCount', 'columnCount', 'setSize'];
const POSITIVE_INTEGER_STATE_KEYS: readonly string[] = [
  'rowIndex',
  'columnIndex',
  'rowSpan',
  'columnSpan',
  'level',
  'posInSet',
];

export const ARIA_RELATION_ATTRS = /*#__PURE__*/ ariaAttrEntries(
  'activeDescendant controls describedBy errorMessage labelledBy'
);

export type ScalarAttributes = Map<string, string | undefined>;

export function hasProjectedHeadingLevel(snapshot: A11ySemanticObjectSnapshot): boolean {
  const level = snapshot.level;
  return (
    snapshot.role === 'heading' &&
    typeof level === 'number' &&
    Number.isInteger(level) &&
    level >= 1 &&
    level <= 6
  );
}

export function projectedScalarAttributes(
  snapshot: A11ySemanticObjectSnapshot,
  includeRelations = true
): ScalarAttributes {
  const attrs: ScalarAttributes = new Map();
  if (snapshot.id !== undefined) attrs.set('id', snapshot.id || undefined);
  if (snapshot.role !== undefined) attrs.set('role', snapshot.role || undefined);
  if (hasProjectedHeadingLevel(snapshot)) attrs.set('aria-level', String(snapshot.level));
  // Content naming leaves the host's explicit name available. Omitting this
  // scalar also releases this owner's previous text-name contribution.
  if (snapshot.name?.kind === 'text')
    attrs.set('aria-label', readTextTarget(snapshot.name.value) || undefined);
  if (snapshot.description) {
    attrs.set(
      'aria-description',
      snapshot.description.kind === 'text'
        ? readTextTarget(snapshot.description.value) || undefined
        : undefined
    );
  }
  for (const [key, attr] of ARIA_STATE_ATTRS) {
    if (!Object.prototype.hasOwnProperty.call(snapshot.states, key)) continue;
    // The existing explicit heading-level declaration wins when supplied.
    if (key === 'level' && snapshot.level !== undefined) continue;
    attrs.set(attr, projectedStateAttributeValue(key, snapshot.states[key]));
  }
  if (Object.prototype.hasOwnProperty.call(snapshot.states, 'hidden')) {
    attrs.set('aria-hidden', projectedAttributeValue(snapshot.states.hidden));
    attrs.set('hidden', snapshot.states.hidden === true ? '' : undefined);
  }
  if (includeRelations) {
    for (const [key, attr] of ARIA_RELATION_ATTRS) {
      if (!Object.prototype.hasOwnProperty.call(snapshot.relations, key)) continue;
      const relation = snapshot.relations[key];
      if (!Array.isArray(relation) && snapshot.relationModes?.[key] !== 'append') {
        attrs.set(attr, typeof relation === 'string' ? relation || undefined : undefined);
      }
    }
  }
  const actionKeys = Object.keys(snapshot.actions).sort();
  if (actionKeys.length) attrs.set('data-pui-a11y-actions', actionKeys.join(' ') || undefined);
  if (snapshot.tree) {
    if (Object.prototype.hasOwnProperty.call(snapshot.tree, 'hidden')) {
      attrs.set('aria-hidden', projectedAttributeValue(snapshot.tree.hidden));
    }
    if (Object.prototype.hasOwnProperty.call(snapshot.tree, 'mergeChildren')) {
      attrs.set(
        'data-pui-a11y-merge-children',
        projectedAttributeValue(snapshot.tree.mergeChildren)
      );
    }
  }
  return attrs;
}

export function clearWebA11ySnapshot(el: HTMLElement, snapshot: A11ySemanticObjectSnapshot): void {
  if (typeof snapshot.id !== 'undefined') el.removeAttribute('id');
  if (typeof snapshot.role !== 'undefined') el.removeAttribute('role');
  if (hasProjectedHeadingLevel(snapshot)) el.removeAttribute('aria-level');
  if (snapshot.name?.kind === 'text') el.removeAttribute('aria-label');
  if (snapshot.description) el.removeAttribute('aria-description');

  for (const [key, attr] of ARIA_STATE_ATTRS) {
    if (Object.prototype.hasOwnProperty.call(snapshot.states, key)) el.removeAttribute(attr);
  }
  if (Object.prototype.hasOwnProperty.call(snapshot.states, 'hidden')) {
    el.removeAttribute('aria-hidden');
    el.removeAttribute('hidden');
  }
  for (const [key, attr] of ARIA_RELATION_ATTRS) {
    if (!Object.prototype.hasOwnProperty.call(snapshot.relations, key)) continue;
    if (Array.isArray(snapshot.relations[key])) continue;
    if (snapshot.relationModes?.[key] === 'append') {
      setTokenListAttr(
        el,
        attr,
        withoutTokens(readTokens(el.getAttribute(attr)), relationTokens(snapshot, key))
      );
    } else {
      el.removeAttribute(attr);
    }
  }
  if (Object.keys(snapshot.actions).length) el.removeAttribute('data-pui-a11y-actions');
  if (snapshot.tree) {
    if (Object.prototype.hasOwnProperty.call(snapshot.tree, 'hidden')) {
      el.removeAttribute('aria-hidden');
    }
    if (Object.prototype.hasOwnProperty.call(snapshot.tree, 'mergeChildren')) {
      el.removeAttribute('data-pui-a11y-merge-children');
    }
  }
}

function projectedStateAttributeValue(key: string, value: unknown): string | undefined {
  if (key === 'multiSelectable') return typeof value === 'boolean' ? String(value) : undefined;
  if (key === 'autocomplete')
    return typeof value === 'string' && ['none', 'inline', 'list', 'both'].includes(value)
      ? value
      : undefined;
  if (key === 'sort')
    return typeof value === 'string' && ['none', 'ascending', 'descending', 'other'].includes(value)
      ? value
      : undefined;
  if (key === 'current')
    return typeof value === 'boolean'
      ? String(value)
      : typeof value === 'string' &&
          ['false', 'true', 'page', 'step', 'location', 'date', 'time'].includes(value)
        ? value
        : undefined;
  // Range readouts use canonical numeric text so nullable values/bounds can withdraw facts.
  if (key === 'valueMin' || key === 'valueMax' || key === 'valueNow') {
    if (
      typeof value === 'string' &&
      /^-?(?:0|[1-9][0-9]*)(?:[.][0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(value) &&
      Number.isFinite(Number(value))
    )
      return value;
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined;
  }
  if (key === 'valueText') return typeof value === 'string' && value !== '' ? value : undefined;
  if (TABLE_COUNT_STATE_KEYS.includes(key)) {
    return typeof value === 'number' && Number.isSafeInteger(value) && (value === -1 || value > 0)
      ? String(value)
      : undefined;
  }
  if (POSITIVE_INTEGER_STATE_KEYS.includes(key)) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
      ? String(value)
      : undefined;
  }
  return projectedAttributeValue(value);
}

function projectedAttributeValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
}

export function applyScalarAttributes(el: HTMLElement, attributes: ScalarAttributes): void {
  for (const [attr, value] of attributes) {
    // ID projection participates in the registry's own-write bookkeeping.
    // Matching non-ID values can retain ownership without a DOM mutation.
    if (attr !== 'id' && el.getAttribute(attr) === (value ?? null)) continue;
    if (value === undefined) el.removeAttribute(attr);
    else el.setAttribute(attr, value);
  }
}

export function applyWebA11ySnapshot(
  el: HTMLElement,
  snapshot: A11ySemanticObjectSnapshot,
  previousSnapshot?: A11ySemanticObjectSnapshot
): void {
  const attributes = projectedScalarAttributes(snapshot);
  applyScalarAttributes(el, attributes);
  if (
    !attributes.has('aria-level') &&
    previousSnapshot &&
    hasProjectedHeadingLevel(previousSnapshot)
  ) {
    el.removeAttribute('aria-level');
  }
  for (const [key, attr] of ARIA_RELATION_ATTRS) {
    if (
      Object.prototype.hasOwnProperty.call(snapshot.relations, key) &&
      !Array.isArray(snapshot.relations[key]) &&
      snapshot.relationModes?.[key] === 'append'
    ) {
      const previousOwned =
        previousSnapshot?.relationModes?.[key] === 'append'
          ? relationTokens(previousSnapshot, key)
          : [];
      setTokenListAttr(el, attr, [
        ...withoutTokens(readTokens(el.getAttribute(attr)), previousOwned),
        ...relationTokens(snapshot, key),
      ]);
    }
  }
}

function relationTokens(snapshot: A11ySemanticObjectSnapshot, key: string): string[] {
  return readTokens(snapshot.relations[key]);
}

export function readTokens(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(/\s+/).filter(Boolean))];
}

function withoutTokens(current: string[], removed: string[]): string[] {
  const removal = new Set(removed);
  return current.filter((token) => !removal.has(token));
}

export function tokenListValue(tokens: readonly string[]): string {
  return [...new Set(tokens)].join(' ');
}

function setTokenListAttr(el: HTMLElement, attr: string, tokens: readonly string[]): void {
  setOptionalAttr(el, attr, tokenListValue(tokens));
}

export function setOptionalAttr(el: HTMLElement, attr: string, value: string | undefined): void {
  if (value === undefined || value === '') {
    el.removeAttribute(attr);
    return;
  }
  el.setAttribute(attr, value);
}

function readTextTarget(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as { get?: unknown }).get === 'function'
  ) {
    const next = (value as { get(): unknown }).get();
    return typeof next === 'string' ? next : undefined;
  }
  return undefined;
}
