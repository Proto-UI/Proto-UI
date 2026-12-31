import type { PropsBaseType } from '@proto.ui/types';
import type { RunHandle } from './handles';
import type { Unsubscribe } from './state';

export type TextControlValueMode = 'controlled' | 'uncontrolled';
export type TextControlWrap = 'soft' | 'hard';

export type TextControlLineMode = 'single' | 'multiline';
export type TextControlInputMode =
  | 'none'
  | 'text'
  | 'decimal'
  | 'numeric'
  | 'tel'
  | 'search'
  | 'email'
  | 'url';

/**
 * Patch fields shared by single-line and multiline controls.
 */
export type TextControlPatchCommon = Readonly<{
  valueMode?: TextControlValueMode;
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  required?: boolean;
  name?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  inputMode?: TextControlInputMode;
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
}>;

/**
 * Multiline-only presentation fields. These are meaningless on a single-line
 * control and are excluded from the single-line patch shape.
 */
export type TextControlMultilinePatchFields = Readonly<{
  rows?: number;
  cols?: number;
  wrap?: TextControlWrap;
}>;

/**
 * Patch accepted by a single-line control. `rows`/`wrap` are not part of the
 * shape, so passing them is a compile-time error.
 */
export type TextControlSingleLinePatch = TextControlPatchCommon;

/**
 * Patch accepted by a multiline control.
 */
export type TextControlMultilinePatch = TextControlPatchCommon & TextControlMultilinePatchFields;

/**
 * Line-mode-aware portable patch. A `single` mode resolves to the single-line
 * shape so a single-line handle rejects `rows`/`wrap` at compile time. An
 * unresolved (`single | multiline`) or `multiline` mode resolves to the full
 * multiline shape; the module still validates `rows`/`wrap` against the retained
 * line-mode declaration at runtime as a backstop.
 */
export type TextControlPatch<Mode extends TextControlLineMode = TextControlLineMode> = [
  Mode,
] extends ['single']
  ? TextControlSingleLinePatch
  : TextControlMultilinePatch;

/**
 * Canonicalize CR/LF line endings to LF at the Text Control module boundary
 * before comparison, state projection, snapshots, and outward payloads.
 * Web DOM sanitization alone is not sufficient.
 */
export function canonicalizeLineEndings(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Normalize a Text Control value to the portable line-mode domain. Single-line
 * controls remove normalized line feeds so module state cannot diverge from a
 * host editor whose value-sanitization algorithm strips them.
 */
export function canonicalizeTextControlValue(value: string, lineMode: TextControlLineMode): string {
  const normalized = canonicalizeLineEndings(value);
  return lineMode === 'single' ? normalized.replace(/\n/g, '') : normalized;
}

export type TextControlEventType =
  | 'input'
  | 'change'
  | 'selectionchange'
  | 'compositionstart'
  | 'compositionupdate'
  | 'compositionend';

/** Host-owned UTF-16 offsets into the accompanying canonical value. */
export type TextControlSelection = Readonly<{
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
}>;

function utf16CodeUnitLength(value: string): number {
  let units = 0;
  for (const codePoint of value) units += codePoint.codePointAt(0)! > 0xffff ? 2 : 1;
  return units;
}

/** Validate source offsets and normalize them with the same value transform. */
export function canonicalizeTextControlSelection(
  selection: unknown,
  value: string,
  lineMode: TextControlLineMode
): TextControlSelection | null {
  if (!selection || typeof selection !== 'object') return null;
  try {
    const { start, end, direction } = selection as TextControlSelection;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end > utf16CodeUnitLength(value) ||
      (direction !== 'forward' && direction !== 'backward' && direction !== 'none')
    )
      return null;
    return Object.freeze({
      start: utf16CodeUnitLength(canonicalizeTextControlValue(value.slice(0, start), lineMode)),
      end: utf16CodeUnitLength(canonicalizeTextControlValue(value.slice(0, end), lineMode)),
      direction,
    });
  } catch {
    return null;
  }
}

export type TextControlEvent = Readonly<{
  type: TextControlEventType;
  value: string;
  composing: boolean;
  data: string | null;
  inputType: string | null;
  /** Missing on older hosts means unknown, not an insertion position. */
  selection?: TextControlSelection | null;
}>;

export type TextControlSnapshot = Readonly<{
  value: string;
  composing: boolean;
  selection?: TextControlSelection | null;
}>;

export interface TextControlHandle<
  P extends PropsBaseType = PropsBaseType,
  Mode extends TextControlLineMode = TextControlLineMode,
> {
  on(
    type: TextControlEventType,
    callback: (run: RunHandle<P>, event: TextControlEvent) => void
  ): Unsubscribe;
  sync(patch: TextControlPatch<Mode>): void;
  /** Reset mounted editing, replacing the old composition/event lease. Uncontrolled values reset to the supplied or default value.
   * Controlled canonical ownership is never mutated; false asks the consumer to request owner Props. */
  resetValue(value?: string): boolean;
  /** Select from `anchor` to `focus`, UTF-16 offsets into the canonical value. Equal offsets place the
   * caret and a smaller focus selects backward. Offsets past the end stop there. False leaves the
   * selection as it is: no mounted editor, a running composition or an invalid offset. */
  setSelection(anchor: number, focus: number): boolean;
  snapshot(): TextControlSnapshot | null;
}

/** The host range from `anchor` to `focus`, or null for an offset that is no whole number from 0. */
export function resolveTextControlSelection(
  value: string,
  anchor: unknown,
  focus: unknown
): TextControlSelection | null {
  const place = (offset: unknown): number | null => {
    if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) return null;
    const at = Math.min(offset, value.length);
    // Between the halves of a surrogate pair there is no place for a caret.
    const inPair =
      at > 0 &&
      /[\uD800-\uDBFF]/.test(value.charAt(at - 1)) &&
      /[\uDC00-\uDFFF]/.test(value.charAt(at));
    return inPair ? at - 1 : at;
  };
  const from = place(anchor);
  const to = place(focus);
  if (from === null || to === null) return null;
  return Object.freeze({
    start: Math.min(from, to),
    end: Math.max(from, to),
    direction: from === to ? 'none' : to < from ? 'backward' : 'forward',
  });
}
