export const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const ENTRY_STYLESHEET_SELECTOR = 'style,link[rel~="stylesheet"]';
export const ENTRY_STYLESHEET_ATTRS = ['href', 'rel', 'media', 'disabled', 'type'];

export function isEntryStylesheetElement(node: Node | null): node is Element {
  return !!node && node.nodeType === 1 && (node as Element).matches(ENTRY_STYLESHEET_SELECTOR);
}

function containsEntryStylesheetElement(node: Node): boolean {
  return (
    isEntryStylesheetElement(node) ||
    (node.nodeType === 1 && !!(node as Element).querySelector(ENTRY_STYLESHEET_SELECTOR))
  );
}

export function invalidatesEntryStyles(record: MutationRecord): boolean {
  if (record.type === 'characterData') {
    return isEntryStylesheetElement(record.target.parentElement);
  }
  if (record.type === 'attributes') return isEntryStylesheetElement(record.target);
  return (
    isEntryStylesheetElement(record.target as Node) ||
    [...record.addedNodes, ...record.removedNodes].some(containsEntryStylesheetElement)
  );
}

function isNamedRadioForEntry(node: Node, names: ReadonlySet<string>): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  if (element.namespaceURI === XHTML_NS && element.localName === 'input') {
    const input = element as HTMLInputElement;
    if (input.type === 'radio' && names.has(input.name)) return true;
  }
  return [...element.querySelectorAll<HTMLInputElement>('input[type="radio"][name]')].some(
    (radio) => names.has(radio.name)
  );
}

function containsReferencedRadioForm(node: Node, formIds: ReadonlySet<string>): boolean {
  if (node.nodeType !== 1 || formIds.size === 0) return false;
  const element = node as Element;
  if (
    element.namespaceURI === XHTML_NS &&
    element.localName === 'form' &&
    formIds.has(element.id)
  ) {
    return true;
  }
  return [...element.querySelectorAll<HTMLFormElement>('form[id]')].some((form) =>
    formIds.has(form.id)
  );
}

export function invalidatesEntryRadioGroup(
  record: MutationRecord,
  names: ReadonlySet<string>,
  formIds: ReadonlySet<string>
): boolean {
  if (record.type === 'childList') {
    return [...record.addedNodes, ...record.removedNodes].some(
      (node) => isNamedRadioForEntry(node, names) || containsReferencedRadioForm(node, formIds)
    );
  }
  if (record.target.nodeType !== 1) return false;
  const element = record.target as Element;
  if (element.namespaceURI === XHTML_NS && element.localName === 'form') {
    return (
      record.attributeName === 'id' &&
      (formIds.has(element.id) || formIds.has(record.oldValue ?? ''))
    );
  }
  if (element.namespaceURI !== XHTML_NS || element.localName !== 'input') {
    return false;
  }
  const input = element as HTMLInputElement;
  const currentOrPreviousNameMatches =
    names.has(input.name) || (record.attributeName === 'name' && names.has(record.oldValue ?? ''));
  if (!currentOrPreviousNameMatches) return false;
  const currentOrPreviousTypeIsRadio =
    input.type === 'radio' ||
    (record.attributeName === 'type' && (record.oldValue ?? '').toLowerCase() === 'radio');
  return currentOrPreviousTypeIsRadio;
}

export function listenToEntryEvents(
  targets: Iterable<EventTarget>,
  types: readonly string[],
  listener: EventListener
) {
  for (const target of targets)
    for (const type of types) target.addEventListener(type, listener, true);
  return () => {
    for (const target of targets)
      for (const type of types) target.removeEventListener(type, listener, true);
  };
}

export function propertyAffectsEntryEligibility(property: string): boolean {
  return (
    property === 'visibility' ||
    property === 'display' ||
    property === 'content-visibility' ||
    property.startsWith('--')
  );
}

/** The declarations of a `style` attribute that can decide who takes focus, in their order. */
function entryDeclarations(css: string | null): string {
  // A value holds its own colons and semicolons only in quotes or brackets, such as those of a URL.
  const found = (css ?? '').match(
    /[-\w]+\s*:(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^()])*\)|[^;"'])*/g
  );
  return (found ?? [])
    .filter((declaration) => {
      const name = declaration.slice(0, declaration.indexOf(':')).trim().toLowerCase();
      return name === 'all' || propertyAffectsEntryEligibility(name);
    })
    .join(';');
}

/** An inline style that only paints or moves, as every frame of a spring writes one. */
export function isPaintOnlyStyleChange(record: MutationRecord): boolean {
  return (
    record.type === 'attributes' &&
    record.attributeName === 'style' &&
    record.attributeNamespace === null &&
    entryDeclarations(record.oldValue) ===
      entryDeclarations((record.target as Element).getAttribute('style'))
  );
}

export function animationAffectsEntryEligibility(animation: Animation): boolean {
  const effect = animation.effect;
  if (!effect || typeof (effect as KeyframeEffect).getKeyframes !== 'function') return true;
  try {
    return (effect as KeyframeEffect)
      .getKeyframes()
      .some((keyframe) =>
        Object.keys(keyframe).some(
          (property) =>
            property === 'contentVisibility' || propertyAffectsEntryEligibility(property)
        )
      );
  } catch {
    // An opaque animation is correctness-sensitive. Sampling it is bounded to
    // this entry region and ends with the animation or the view epoch.
    return true;
  }
}

function matchingSelectorDelimiter(
  selector: string,
  open: number,
  openChar: string,
  closeChar: string
): number {
  let depth = 1;
  let quote = '';
  for (let index = open + 1; index < selector.length; index += 1) {
    const character = selector[index]!;
    if (character === '\\') {
      index += 1;
      continue;
    }
    if (quote) {
      if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === openChar) depth += 1;
    else if (character === closeChar && --depth === 0) return index;
  }
  return -1;
}

function matchingSelectorParen(selector: string, open: number): number {
  return matchingSelectorDelimiter(selector, open, '(', ')');
}

// These scans ignore the same escaped, quoted and attribute-selector input.
// Return its final index without allocating tokens or substring copies.
function skipSelectorLiteral(selector: string, index: number, character: string): number | null {
  if (character === '\\') return index + 1;
  if (character === '"' || character === "'") {
    for (let end = index + 1; end < selector.length; end += 1) {
      if (selector[end] === '\\') end += 1;
      else if (selector[end] === character) return end;
    }
    return selector.length;
  }
  if (character === ']') return index;
  if (character !== '[') return null;
  const close = matchingSelectorDelimiter(selector, index, '[', ']');
  return close < 0 ? selector.length : close;
}

function containsDocumentRootSelectorList(selector: string): boolean {
  let depth = 0;
  let compoundStart = 0;
  const matchesLastCompound = (end: number) =>
    containsDocumentRootCompound(selector.slice(compoundStart, end));
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    if (character === '(') depth += 1;
    else if (character === ')') depth = Math.max(0, depth - 1);
    else if (!depth && character === ',') {
      if (matchesLastCompound(index)) return true;
      compoundStart = index + 1;
    } else if (!depth && /[>+~\s]/.test(character)) {
      compoundStart = index + 1;
    }
  }
  return matchesLastCompound(selector.length);
}

function containsDocumentRootCompound(selector: string): boolean {
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    if (character === ':') {
      let end = index + 1;
      while (/[\w-]/.test(selector[end] ?? '')) end += 1;
      const name = selector.slice(index + 1, end).toLowerCase();
      if (name === 'root' && selector[end] !== '(') return true;
      if (selector[end] === '(') {
        const close = matchingSelectorParen(selector, end);
        if (close < 0) return false;
        if (
          (name === 'is' || name === 'where') &&
          containsDocumentRootSelectorList(selector.slice(end + 1, close))
        )
          return true;
        // Root-looking tokens inside :not(), :has(), attribute-like custom
        // pseudos or other functions do not make the current subject a root.
        index = close;
      }
      continue;
    }
    if (!/[a-zA-Z_]/.test(character)) continue;
    const previous = selector[index - 1];
    if (previous && !/[\s,>+~(]/.test(previous)) continue;
    let end = index + 1;
    while (/[\w-]/.test(selector[end] ?? '')) end += 1;
    const name = selector.slice(index, end).toLowerCase();
    if (name === 'html' || name === 'body') return true;
    index = end - 1;
  }
  return false;
}

function hasDocumentRootRelationalSubject(selector: string): boolean {
  let depth = 0;
  const compoundStarts = [0];
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    if (character === ':' && selector.slice(index + 1, index + 4).toLowerCase() === 'has') {
      let open = index + 4;
      while (/\s/.test(selector[open] ?? '')) open += 1;
      if (
        selector[open] === '(' &&
        containsDocumentRootCompound(selector.slice(compoundStarts[depth] ?? 0, index))
      )
        return true;
    }
    // A relational condition inside a negative or positional predicate may
    // govern a root compound outside that predicate's argument.
    if (
      character === ':' &&
      nonMonotonicEntryHasEnd(selector, index) >= 0 &&
      containsDocumentRootCompound(selector)
    )
      return true;
    if (character === '(') {
      depth += 1;
      compoundStarts[depth] = index + 1;
    } else if (character === ')') {
      compoundStarts.length = depth;
      depth = Math.max(0, depth - 1);
    } else if (/[,>+~\s]/.test(character)) {
      compoundStarts[depth] = index + 1;
    }
  }
  return false;
}

function collectSiblingDependencySubjects(
  selector: string,
  externalSubjects: readonly Element[],
  candidates: readonly Element[]
): Element[] {
  let depth = 0;
  const siblingPositions: number[] = [];
  const dependencies = new Set<Element>();
  const firstCompound = (suffix: string) => {
    let innerDepth = 0;
    for (let index = 0; index < suffix.length; index += 1) {
      const character = suffix[index]!;
      const literalEnd = skipSelectorLiteral(suffix, index, character);
      if (literalEnd !== null) {
        index = literalEnd;
        continue;
      }
      if (character === '(') innerDepth += 1;
      else if (character === ')') innerDepth = Math.max(0, innerDepth - 1);
      else if (!innerDepth && /[>+~\s]/.test(character)) return suffix.slice(0, index);
    }
    return suffix;
  };
  const collectBranch = (branchEnd: number) => {
    for (const position of siblingPositions) {
      const suffix = selector.slice(position + 1, branchEnd).trim();
      if (!suffix) continue;
      try {
        const subject = firstCompound(suffix);
        const matchingSubjects = subject
          ? externalSubjects.filter((candidate) => candidate.matches(subject))
          : [];
        if (
          matchingSubjects.length > 0 &&
          candidates.some((candidate) => candidate.matches(suffix))
        )
          for (const candidate of matchingSubjects) dependencies.add(candidate);
      } catch {
        // A sibling-bearing selector that cannot be safely probed remains
        // correctness-sensitive. Observe sibling branches at every bounded
        // external subject rather than falling back to the whole document.
        for (const candidate of externalSubjects) dependencies.add(candidate);
      }
    }
  };
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    if (character === '(') depth += 1;
    else if (character === ')') depth = Math.max(0, depth - 1);
    else if (!depth && (character === '+' || character === '~')) siblingPositions.push(index);
    else if (!depth && character === ',') {
      collectBranch(index);
      siblingPositions.length = 0;
    }
  }
  collectBranch(selector.length);
  return [...dependencies];
}

function styleRuleCanAffectEntryEligibility(rule: CSSStyleRule): boolean {
  const style = rule.style;
  if (!style) return false;
  for (let index = 0; index < style.length; index += 1) {
    const property = style.item(index);
    if (propertyAffectsEntryEligibility(property)) return true;
  }
  return false;
}

function canSkipEntryRelationalRule(rule: CSSStyleRule, observesResize: boolean): boolean {
  const style = rule.style;
  if (!style?.length || rule.cssRules?.length) return false;
  for (let index = 0; index < style.length; index += 1) {
    const property = style.item(index);
    if (
      property !== 'background-color' &&
      !/^scroll-(?:margin|padding)(?:-|$)/.test(property) &&
      !(observesResize && property === 'grid-template-columns')
    )
      return false;
  }
  return true;
}

function nonMonotonicEntryHasEnd(selector: string, index: number): number {
  const predicate = /^:(?:not|nth-child|nth-last-child)\(/.exec(selector.slice(index));
  if (!predicate) return -1;
  const open = index + predicate[0].length - 1;
  const close = matchingSelectorParen(selector, open);
  return close >= 0 && selector.slice(open + 1, close).includes(':has(') ? close : -1;
}

function relaxEntryHasConditions(selector: string): string {
  let result = '';
  let start = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const literalEnd = skipSelectorLiteral(selector, index, selector[index]!);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    if (selector[index] !== ':') continue;
    const isHas = selector.startsWith(':has(', index);
    const close = isHas
      ? matchingSelectorParen(selector, index + 4)
      : nonMonotonicEntryHasEnd(selector, index);
    if (close < 0) {
      if (isHas) return selector;
      continue;
    }
    // Relax the enclosing predicate, not an inner :has. An always-true
    // argument would otherwise make :not(:has(...)) reject every candidate.
    result += selector.slice(start, index) + ':where(*)';
    start = close + 1;
    index = close;
  }
  return result + selector.slice(start);
}

function scopedEntryRelationalSubject(selector: string) {
  const hasStart = selector.indexOf(':has(');
  const negativeStart = selector.indexOf(':not(:has(');
  const negative = negativeStart >= 0 && negativeStart + 5 === hasStart;
  const start = negative ? negativeStart : hasStart;
  // A single positive or negative top-level condition observes its actual
  // subject. Relative sibling selectors and complex branches keep the
  // conservative ancestor watch because their inputs can leave that subject.
  if (
    start < 0 ||
    (!negative && selector.slice(0, start).includes('(')) ||
    selector.indexOf(':has(', hasStart + 1) !== -1
  )
    return null;
  const relativeOpen = hasStart + 4;
  const relativeClose = matchingSelectorParen(selector, relativeOpen);
  if (
    relativeClose < 0 ||
    (negative && selector[relativeClose + 1] !== ')') ||
    /[,+~]/.test(selector.slice(relativeOpen + 1, relativeClose))
  )
    return null;
  const close = negative ? relativeClose + 1 : relativeClose;
  let depth = 0;
  let prefix = '';
  let prefixStart = 0;
  let subject: string | null = null;
  const positionSubjects: string[] = [];
  for (let index = 0; index < selector.length; index += 1) {
    if (index === start) {
      if (depth !== 0) return null;
      subject = prefix + selector.slice(prefixStart, start) + ':where(*)';
      prefix = subject;
      prefixStart = close + 1;
      index = close;
      continue;
    }
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      if (subject === null && literalEnd >= start) return null;
      index = literalEnd;
    } else if (character === '(') depth += 1;
    else if (character === ')') depth -= 1;
    else if (subject !== null && depth === 0 && /[>\s]/.test(character)) break;
    else if (character === ':') {
      const position =
        /^:(?:(?:first|last|only)-(?:child|of-type)\b|nth-(?:last-)?(?:child|of-type)\()/i.exec(
          selector.slice(index)
        );
      if (!position) continue;
      if (depth !== 0) return null;
      let end = index + position[0].length;
      if (position[0].endsWith('(')) {
        const close = matchingSelectorParen(selector, end - 1);
        // A selector-filtered sibling list can also depend on sibling state.
        if (close < 0 || /\bof\b/i.test(selector.slice(end, close))) return null;
        end = close + 1;
      }
      // Register the dependency even when the subject starts out of position.
      prefix += selector.slice(prefixStart, index) + ':where(*)';
      positionSubjects.push(prefix);
      prefixStart = end;
      index = end - 1;
    }
  }
  const probe = prefix + selector.slice(prefixStart);
  // Simple nth formulas have already been removed. A sibling combinator or
  // selector list elsewhere still needs the conservative ancestor watch.
  return subject === null || /[,+~]/.test(probe) ? null : { subject, probe, positionSubjects };
}

function staticEntryRelationalProbe(selector: string): string | null {
  const probe = relaxEntryHasConditions(selector);
  for (let index = 0; index < probe.length; index += 1) {
    const character = probe[index]!;
    const literalEnd = skipSelectorLiteral(probe, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    // Sibling or unresolved nesting conditions can become applicable through
    // changes outside the entry's observed tree and composed ancestor chain.
    if (character === '&' || character === '+' || character === '~') return null;
    if (character !== ':') continue;
    const predicate = /^:(?:is|where|not)\(/.exec(probe.slice(index));
    // Dynamic/positional predicates and pseudo-elements (including part and
    // slotted) cannot be ruled out by an unmatched Element.matches() sample.
    if (!predicate) return null;
    index += predicate[0].length - 1;
  }
  return probe;
}

const entryPositionCondition =
  /:(?:(?:first|last|only)-(?:child|of-type)\b|nth-(?:last-)?(?:child|of-type)\()/i;
const filteredEntryPositionCondition = /:nth-(?:last-)?child\([^)]*\bof\b/i;

function potentialEntryPositionSubjects(selector: string, candidates: readonly Element[]) {
  type PositionSubject = { probe: string; filtered: boolean; watchesDefinition: boolean };
  const subjects: PositionSubject[] = [];
  const branchSubjects: PositionSubject[] = [];
  let copyFrom = 0;
  let probe = '';
  const collect = (end: number) => {
    if (!branchSubjects.length) return;
    const relaxed = probe + selector.slice(copyFrom, end);
    if (candidates.some((candidate) => candidate.matches(relaxed)))
      subjects.push(...branchSubjects);
  };
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      if (character === '[') {
        // A filtered position can start outside the entry attribute allowlist.
        probe += selector.slice(copyFrom, index) + ':where(*)';
        copyFrom = literalEnd + 1;
      }
      index = literalEnd;
    } else if (character === ',') {
      collect(index);
      copyFrom = index + 1;
      probe = '';
      branchSubjects.length = 0;
    } else if (character === ':') {
      let end = index + (selector[index + 1] === ':' ? 2 : 1);
      while (/[\w-]/.test(selector[end] ?? '')) end += 1;
      if (selector[end] === '(') {
        const close = matchingSelectorParen(selector, end);
        if (close < 0) break;
        end = close + 1;
      }
      // Dependency discovery must include currently inactive states, including
      // position tests nested in a functional pseudo such as :not().
      probe += selector.slice(copyFrom, index) + ':where(*)';
      const predicate = selector.slice(index, end);
      if (entryPositionCondition.test(predicate))
        branchSubjects.push({
          probe,
          filtered: filteredEntryPositionCondition.test(predicate),
          watchesDefinition: /:defined\b/i.test(predicate),
        });
      copyFrom = end;
      index = end - 1;
    }
  }
  collect(selector.length);
  return subjects;
}

function selectorMayDependOnInputState(selector: string): boolean {
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index]!;
    const literalEnd = skipSelectorLiteral(selector, index, character);
    if (literalEnd !== null) {
      index = literalEnd;
      continue;
    }
    // An unresolved nesting selector cannot prove that input is unrelated.
    if (character === '&') return true;
    if (character !== ':') continue;
    const pseudoElement = selector[index + 1] === ':';
    const start = index + (pseudoElement ? 2 : 1);
    let end = start;
    while (/[\w-]/.test(selector[end] ?? '')) end += 1;
    const name = selector.slice(start, end).toLowerCase();
    // Attribute/tree changes, focus/modality and URL changes already have
    // their own observers. Native checkedness, validity, range, placeholder,
    // dir=auto direction, autofill and unknown pseudo states may change
    // without a DOM mutation.
    // Keep those conservative across the stylesheet's whole scope, including
    // form-associated controls, sibling conditions and nested :has branches.
    // Known native part names do not themselves test the host's input state.
    // Continue scanning host/state pseudo-classes and retain unknown names.
    const independent = pseudoElement
      ? /^(?:before|after|first-letter|first-line|marker|backdrop|selection|placeholder|part|slotted|file-selector-button|-webkit-(?:details-marker|search-decoration|date-and-time-value|datetime-edit(?:-(?:fields-wrapper|(?:year|month|day|hour|minute|second|millisecond|meridiem)-field))?|calendar-picker-indicator|(?:inner|outer)-spin-button))$/.test(
          name
        )
      : /^(?:is|where|not|has|nth(?:-last)?-(?:child|of-type)|(?:first|last|only)-(?:child|of-type)|root|scope|host|host-context|empty|defined|lang|hover|active|focus(?:-within|-visible)?|link|any-link|visited|target(?:-within)?|enabled|disabled|required|optional|read-only|read-write|before|after|first-letter|first-line)$/.test(
          name
        );
    if (!independent || selector[end] === '\\') return true;
    // Continue through functional pseudo arguments so e.g. :not(:checked)
    // and :nth-child(2 of :has(input:invalid)) retain their state dependency.
    index = end - 1;
  }
  return false;
}

type EntrySelectorSyntax = {
  selector: string;
  sibling: boolean;
  relational: boolean;
  positional: boolean;
  inputState?: boolean;
  /** Matches on the text of an inline style. */
  inlineStyle: boolean;
  documentRoot?: boolean;
  scoped?: ReturnType<typeof scopedEntryRelationalSubject>;
  probe?: string;
  staticRootProbe?: string | null;
};

// Per-window CSSOM generation bumped synchronously by every non-inline
// stylesheet invalidation (insertRule/deleteRule/replace, selector/media/
// declaration setters, <style>/<link> DOM mutations and load events).
// WeakMap values hold no stylesheet references, so retired sheets are GC-free.
const entryStyleEpochs = new WeakMap<Window, number>();

export function currentEntryStyleEpoch(view: Window): number {
  return entryStyleEpochs.get(view) ?? 0;
}

export function bumpEntryStyleEpoch(view: Window): void {
  entryStyleEpochs.set(view, (entryStyleEpochs.get(view) ?? 0) + 1);
}

// The stylesheet cache is only read or written while a live
// watchEntryStyleInvalidation owns CSSOM prototype hooks and the document
// stylesheet MutationObserver on this window. Without a live watch, CSSOM can
// change unobserved, so callers scan uncached sheets directly.
const activeEntryStyleWatches = new WeakSet<Window>();

export function setEntryStyleWatchActive(view: Window, active: boolean): void {
  if (active) activeEntryStyleWatches.add(view);
  else activeEntryStyleWatches.delete(view);
}

type EntrySheetItem =
  | {
      kind: 'style';
      rule: CSSStyleRule;
      syntax: EntrySelectorSyntax;
      canAffectEligibility: boolean;
    }
  | { kind: 'import'; rule: CSSImportRule };

type EntrySheetSummary = {
  epoch: number;
  mediaQueries: string[];
  inputState: boolean;
  inlineStyle: boolean;
  items: EntrySheetItem[];
};

// Cached per CSSStyleSheet object: unchanged sheets never re-walk cssRules or
// re-read rule declarations during DOM/inline-style rebuilds. Values reference
// rules owned by the key sheet only, so a WeakMap entry collects with its sheet.
const entrySheetSummaries = new WeakMap<CSSStyleSheet, EntrySheetSummary>();

function buildEntrySheetSummary(
  sheet: CSSStyleSheet,
  epoch: number,
  ScopeRule:
    | (new () => CSSGroupingRule & { readonly start: string | null; readonly end: string | null })
    | undefined
): EntrySheetSummary | null {
  let rootRules: CSSRuleList;
  try {
    rootRules = sheet.cssRules;
  } catch {
    // Cross-origin sheets remain opaque. Leave them uncached so owner-media
    // handling and catch behavior stay live on every visit.
    return null;
  }
  try {
    const mediaQueries: string[] = [];
    const mediaSeen = new Set<string>();
    const collectMedia = (media: MediaList | null | undefined) => {
      const query = media?.mediaText;
      if (query && !mediaSeen.has(query)) {
        mediaSeen.add(query);
        mediaQueries.push(query);
      }
    };
    collectMedia(sheet.media);
    let inputState = false;
    let inlineStyle = false;
    const items: EntrySheetItem[] = [];
    const visitRules = (rules: CSSRuleList) => {
      for (const rule of rules) {
        const type = rule.type;
        if (type !== 1 && !inputState && ScopeRule && rule instanceof ScopeRule)
          inputState =
            selectorMayDependOnInputState(rule.start ?? '') ||
            selectorMayDependOnInputState(rule.end ?? '');
        if (type === 3 || type === 4) collectMedia((rule as CSSImportRule | CSSMediaRule).media);
        if (type === 3) {
          items.push({ kind: 'import', rule: rule as CSSImportRule });
          continue;
        }
        if (type === 1) {
          const styleRule = rule as CSSStyleRule;
          const syntax = readEntrySelectorSyntax(styleRule);
          inputState ||= syntax.inputState ??= selectorMayDependOnInputState(syntax.selector);
          inlineStyle ||= syntax.inlineStyle;
          const canAffectEligibility = syntax.sibling
            ? styleRuleCanAffectEntryEligibility(styleRule)
            : false;
          items.push({ kind: 'style', rule: styleRule, syntax, canAffectEligibility });
        }
        if ('cssRules' in rule) visitRules((rule as CSSGroupingRule).cssRules);
      }
    };
    visitRules(rootRules);
    return { epoch, mediaQueries, inputState, inlineStyle, items };
  } catch {
    return null;
  }
}

const entrySelectorSyntax = new WeakMap<CSSStyleRule, EntrySelectorSyntax>();

function resolveEntryRuleSelector(rule: CSSStyleRule): string {
  const source = rule.selectorText;
  if (!source.includes('&')) return source;
  let parent: CSSRule | null = rule.parentRule;
  while (parent && parent.type !== 1) parent = parent.parentRule;
  if (!parent) return source;
  return source.replaceAll('&', `:is(${resolveEntryRuleSelector(parent as CSSStyleRule)})`);
}

function readEntrySelectorSyntax(rule: CSSStyleRule): EntrySelectorSyntax {
  // Keep CSSOM reads live, including the current parent of a nested rule.
  // Only selector syntax is shared between entries; declarations and matches
  // still depend on the current stylesheet and DOM.
  const selector = resolveEntryRuleSelector(rule);
  const cached = entrySelectorSyntax.get(rule);
  if (cached?.selector === selector) return cached;

  const relational = selector.includes(':has(');
  const positional = relational && entryPositionCondition.test(selector);
  const syntax = {
    selector,
    sibling: /[+~](?!=)/.test(selector),
    relational,
    positional,
    inlineStyle: /\[\s*(?:[*\w-]*\|)?style\b/i.test(selector),
  };
  entrySelectorSyntax.set(rule, syntax);
  return syntax;
}

export function collectEntryStyleDependencies(
  view: Window & typeof globalThis,
  roots: Iterable<Document | ShadowRoot>,
  target: HTMLElement,
  ancestors: readonly Element[],
  observesResize: boolean,
  observedRoots: ReadonlySet<Node>,
  allowRootNarrowing: boolean
) {
  const ScopeRule = (
    view as unknown as {
      CSSScopeRule?: new () => CSSGroupingRule & {
        readonly start: string | null;
        readonly end: string | null;
      };
    }
  ).CSSScopeRule;
  const queries = new Set<string>();
  const visitedSheets = new Set<CSSStyleSheet>();
  let relational = 0;
  let inputState = false;
  let inlineStyle = false;
  let arbitraryEntryAttributes = false;
  const siblingSubjects = new Set<Element>();
  const relationalSubjects = new Set<Element>();
  const positionParents = new Set<Node>();
  const filteredPositionParents = new Map<Element | ShadowRoot, boolean>();
  const externalSubjects = [target, ...ancestors];
  // Resolve descendants only for a selector that actually consumes them.
  // The snapshot stays local to this synchronous, read-only dependency scan.
  let candidates: Element[] | undefined;
  let unfilteredPositionCandidates: Element[] | undefined;
  const getCandidates = () =>
    (candidates ??= [
      ...externalSubjects,
      ...Array.from(observedRoots).flatMap((root) => [
        ...(root.nodeType === 1 ? [root as Element] : []),
        ...(root as HTMLElement | ShadowRoot).querySelectorAll('*'),
      ]),
    ]);
  const cacheEnabled = activeEntryStyleWatches.has(view);
  const epoch = currentEntryStyleEpoch(view);
  const visitStyleRule = (item: Extract<EntrySheetItem, { kind: 'style' }>) => {
    const { syntax, rule } = item;
    const { selector, positional } = syntax;
    if (item.canAffectEligibility)
      for (const subject of collectSiblingDependencySubjects(
        selector,
        externalSubjects,
        getCandidates()
      ))
        siblingSubjects.add(subject);
    if (!syntax.relational || (relational === 2 && !positional)) return;
    // Paint and anchor offsets do not change eligibility. Grid track sizes
    // are covered by the entry's resize observer, including container-query
    // changes. Keep watching mixed declarations and nested rules.
    if (!canSkipEntryRelationalRule(rule, observesResize)) {
      try {
        let foundPositionParent = false;
        if (
          relational !== 2 &&
          (syntax.documentRoot ??= hasDocumentRootRelationalSubject(selector))
        ) {
          if (syntax.staticRootProbe === undefined)
            syntax.staticRootProbe = staticEntryRelationalProbe(selector);
          // Image maps and external radio peers can depend on styled nodes
          // outside the observed composed/portal candidate set.
          const probe = allowRootNarrowing ? syntax.staticRootProbe : null;
          // A static rule for another component cannot affect this region.
          // Keep arbitrary local selector attributes live so a future match
          // rebuilds the graph; ancestors already observe every attribute.
          arbitraryEntryAttributes = true;
          let possible = true;
          if (probe !== null) {
            try {
              possible = getCandidates().some((candidate) => candidate.matches(probe));
            } catch {
              // CSSOM may accept a selector that matches() cannot resolve,
              // such as a stylesheet namespace prefix. Keep the root watch.
            }
          }
          if (possible) relational = 2;
        }
        if (relational !== 2) {
          if (syntax.probe === undefined) {
            syntax.scoped = scopedEntryRelationalSubject(selector);
            syntax.probe = syntax.scoped?.probe ?? relaxEntryHasConditions(selector);
          }
          const { scoped, probe } = syntax;
          if (probe.includes('[')) arbitraryEntryAttributes = true;
          // The bounded ancestor fallback skips body and html. A known
          // sibling-position dependency still needs its direct parent.
          if (
            (!relational || scoped?.positionSubjects.length) &&
            getCandidates().some((candidate) => candidate.matches(probe))
          ) {
            const matches = scoped
              ? getCandidates().filter((candidate) => candidate.matches(scoped.subject))
              : [];
            if (!matches.length) relational = 1;
            else {
              arbitraryEntryAttributes = true;
              for (const candidate of matches) relationalSubjects.add(candidate);
            }
            for (const subject of scoped?.positionSubjects ?? [])
              for (const candidate of externalSubjects)
                if (candidate.parentNode && candidate.matches(subject)) {
                  positionParents.add(candidate.parentNode);
                  foundPositionParent = true;
                }
          }
        }
        // A document-wide observer cannot cover a separate shadow tree,
        // and local attribute filters cannot observe arbitrary peer state.
        if (positional && (!foundPositionParent || filteredEntryPositionCondition.test(selector))) {
          const possible = getCandidates();
          for (const {
            probe: subject,
            filtered,
            watchesDefinition,
          } of potentialEntryPositionSubjects(selector, possible)) {
            relational ||= 1;
            for (const candidate of filtered
              ? possible
              : (unfilteredPositionCandidates ??= [
                  ...externalSubjects,
                  ...Array.from(observedRoots).filter(
                    (root): root is Element => root.nodeType === 1 && root !== target
                  ),
                ])) {
              const parent = candidate.parentNode;
              if (!parent || !candidate.matches(subject)) continue;
              if (
                filtered &&
                (parent.nodeType === 1 || (parent.nodeType === 11 && !!(parent as ShadowRoot).host))
              ) {
                positionParents.add(parent);
                const root = parent as Element | ShadowRoot;
                filteredPositionParents.set(
                  root,
                  watchesDefinition || filteredPositionParents.get(root) === true
                );
              } else if (
                parent === target.ownerDocument.body ||
                parent === target.ownerDocument.documentElement ||
                observedRoots.has(candidate)
              ) {
                positionParents.add(parent);
              }
            }
          }
        }
      } catch {
        // Unknown selector syntax is correctness-sensitive: retain a bounded
        // external-chain fallback rather than silently missing a change.
        relational ||= 1;
        inputState = true;
      }
    }
  };
  const visitSheet = (sheet: CSSStyleSheet) => {
    if (visitedSheets.has(sheet)) return;
    visitedSheets.add(sheet);
    let summary: EntrySheetSummary | null | undefined;
    if (cacheEnabled) {
      summary = entrySheetSummaries.get(sheet);
      if (!summary || summary.epoch !== epoch) {
        summary = buildEntrySheetSummary(sheet, epoch, ScopeRule);
        if (summary) entrySheetSummaries.set(sheet, summary);
        else entrySheetSummaries.delete(sheet);
      }
    } else {
      summary = buildEntrySheetSummary(sheet, epoch, ScopeRule);
    }
    if (!summary) {
      // Cross-origin sheets remain opaque; their owner media still applies.
      const query = sheet.media?.mediaText;
      if (query) queries.add(query);
      relational ||= 1;
      inputState = true;
      inlineStyle = true;
      return;
    }
    for (const query of summary.mediaQueries) queries.add(query);
    inputState ||= summary.inputState;
    inlineStyle ||= summary.inlineStyle;
    try {
      for (const item of summary.items) {
        if (item.kind === 'import') {
          const imported = item.rule.styleSheet;
          if (imported) visitSheet(imported);
          else inputState = inlineStyle = true;
        } else {
          visitStyleRule(item);
        }
      }
    } catch {
      // Keep the same sheet-level conservative fallback as uncached CSSOM reads.
      relational ||= 1;
      inputState = true;
      inlineStyle = true;
    }
  };
  for (const root of roots)
    for (const sheet of [...(root.styleSheets ?? []), ...(root.adoptedStyleSheets ?? [])])
      visitSheet(sheet);
  return [
    Array.from(queries, (query) => view.matchMedia(query)),
    relational,
    siblingSubjects,
    relationalSubjects,
    positionParents,
    filteredPositionParents,
    inputState,
    arbitraryEntryAttributes,
    inlineStyle,
  ] as const;
}
