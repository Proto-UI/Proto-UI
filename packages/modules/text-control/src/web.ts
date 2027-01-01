import {
  canonicalizeLineEndings,
  canonicalizeTextControlSelection,
  canonicalizeTextControlValue,
  resolveTextControlSelection,
  type TextControlEvent,
  type TextControlPatch,
  type TextControlSnapshot,
} from '@proto.ui/core';
import type { TextControlHost, TextControlHostConnection, TextControlHostLease } from './caps';
import type { FilePickerDeclaration, TextControlDeclaration } from './declaration';

export type WebTextControl = HTMLTextAreaElement | HTMLInputElement;

function isWebInput(target: WebTextControl): target is HTMLInputElement {
  return target.localName === 'input';
}

function isWebTextArea(target: WebTextControl): target is HTMLTextAreaElement {
  return target.localName === 'textarea';
}

// `url` is intentionally excluded: the browser's URL value-sanitization algorithm
// trims leading/trailing ASCII whitespace, which the module's plain-text
// canonicalization does not mirror. Including it would let controlled restoration
// repeatedly project a value the host cannot retain, violating C-TEXT-CONTROL-0001-I.
const TEXT_COMPATIBLE_INPUT_TYPES = new Set(['text', 'search', 'tel', 'password']);
export type WebTextControlLocalName = 'textarea' | 'input';

export type WebFilePickerLocalName = 'input';

export function resolveWebFilePickerLocalName(
  declaration: FilePickerDeclaration
): WebFilePickerLocalName {
  if (declaration.engine === 'host') return 'input';
  throw new Error('[FilePicker] unsupported Web file-picker declaration.');
}

export function resolveWebTextControlLocalName(
  declaration: TextControlDeclaration
): WebTextControlLocalName {
  if (declaration.content === 'plain-text' && declaration.engine === 'host') {
    if (declaration.lineMode === 'single') return 'input';
    if (declaration.lineMode === 'multiline') return 'textarea';
  }
  throw new Error('[TextControl] unsupported Web text-control declaration.');
}

function isFocusedTarget(target: WebTextControl): boolean {
  return (target.getRootNode() as Document | ShadowRoot).activeElement === target;
}

export function createWebTextControlHost(
  getTarget: () => WebTextControl | null,
  options: Readonly<{ stopPropagation?: boolean; directSelectionOnly?: boolean }> = {}
): TextControlHost {
  return {
    attach(connection) {
      const target = getTarget();
      if (!target) throw new Error('[TextControl] physical web target is unavailable.');
      return attachTarget(target, connection, options);
    },
  };
}

function attachTarget(
  target: WebTextControl,
  connection: TextControlHostConnection,
  options: Readonly<{ stopPropagation?: boolean; directSelectionOnly?: boolean }>
): TextControlHostLease {
  assertTextCompatibleTarget(target);
  let patch = connection.patch;
  let composing = false;
  let disposed = false;
  let valueProjectionDeferred = false;
  let applyingPatch = true;
  let selectionQueued = false;
  let lastSelection = '';
  const readSelection = () => readWebTextSelection(target);
  const send = (
    type: TextControlEvent['type'],
    data: string | null,
    inputType: string | null,
    selection = readSelection()
  ) => {
    connection.onEvent(
      Object.freeze({
        type,
        value: canonicalizeLineEndings(target.value),
        composing,
        data,
        inputType,
        selection,
      })
    );
  };
  const selectionKey = (selection = readSelection()) => JSON.stringify([target.value, selection]);
  const emitSelection = (event?: Event) => {
    if (disposed || applyingPatch) return;
    assertTextCompatibleTarget(target);
    if (options.stopPropagation && (event?.type === 'select' || event?.type === 'selectionchange'))
      event.stopPropagation();
    const selection = readSelection();
    const next = selectionKey(selection);
    // An editor that takes the focus says where its caret stands, even if it never moved.
    if (!options.directSelectionOnly && event?.type !== 'focus' && next === lastSelection) return;
    lastSelection = next;
    send('selectionchange', null, null, selection);
  };
  const queueSelection = () => {
    if (options.directSelectionOnly || selectionQueued || disposed) return;
    selectionQueued = true;
    queueMicrotask(() => {
      selectionQueued = false;
      emitSelection();
    });
  };

  const emit = (event: Event) => {
    if (disposed) return;
    if (options.stopPropagation) event.stopPropagation();
    assertTextCompatibleTarget(target);
    const type = event.type as TextControlEvent['type'];
    const editingEvent = event as Event & {
      readonly data?: unknown;
      readonly inputType?: unknown;
      readonly isComposing?: unknown;
    };
    const carriesData = type === 'input' || type.startsWith('composition');
    const data = carriesData && typeof editingEvent.data === 'string' ? editingEvent.data : null;
    const inputType =
      type === 'input' && typeof editingEvent.inputType === 'string'
        ? editingEvent.inputType
        : null;
    if (type === 'compositionstart') composing = true;
    if (type === 'input' && editingEvent.isComposing === true) composing = true;
    if (type === 'compositionend') composing = false;
    const selection = readSelection();
    lastSelection = selectionKey(selection);
    send(type, data, inputType, selection);
    if (disposed) return;
    if (type === 'compositionend' && valueProjectionDeferred) {
      assertTextCompatibleTarget(target);
      applyingPatch = true;
      try {
        valueProjectionDeferred = applyPatch(target, patch, true);
      } finally {
        applyingPatch = false;
      }
      queueSelection();
    }
  };

  const eventTypes = [
    'input',
    'change',
    'compositionstart',
    'compositionupdate',
    'compositionend',
  ] as const;
  for (const type of eventTypes) target.addEventListener(type, emit);
  const selectionTypes = options.directSelectionOnly
    ? (['selectionchange', 'focus'] as const)
    : (['select', 'selectionchange', 'keyup', 'pointerup', 'focus'] as const);
  for (const type of selectionTypes) target.addEventListener(type, emitSelection);
  const documentTarget = target.ownerDocument;
  const onDocumentSelection = () => {
    if (isFocusedTarget(target)) emitSelection();
  };
  if (!options.directSelectionOnly)
    documentTarget.addEventListener('selectionchange', onDocumentSelection);
  valueProjectionDeferred = applyPatch(target, patch, true, true);
  lastSelection = selectionKey();
  applyingPatch = false;

  return {
    update(next) {
      if (disposed) return;
      assertTextCompatibleTarget(target);
      patch = next;
      applyingPatch = true;
      try {
        valueProjectionDeferred = applyPatch(target, patch, !composing);
      } finally {
        applyingPatch = false;
      }
      queueSelection();
    },
    setSelection(anchor, focus) {
      if (disposed || composing) return false;
      assertTextCompatibleTarget(target);
      const next = resolveTextControlSelection(target.value, anchor, focus);
      if (!next) return false;
      target.setSelectionRange(next.start, next.end, next.direction);
      return true;
    },
    snapshot(): TextControlSnapshot {
      if (disposed) throw new Error('[TextControl] cannot snapshot a disposed Web host lease.');
      assertTextCompatibleTarget(target);
      return Object.freeze({
        value: canonicalizeLineEndings(target.value),
        composing,
        selection: readSelection(),
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const type of eventTypes) target.removeEventListener(type, emit);
      for (const type of selectionTypes) target.removeEventListener(type, emitSelection);
      if (!options.directSelectionOnly)
        documentTarget.removeEventListener('selectionchange', onDocumentSelection);
    },
  };
}

function assertTextCompatibleTarget(target: WebTextControl): void {
  if (isWebInput(target) && !TEXT_COMPATIBLE_INPUT_TYPES.has(target.type)) {
    throw new Error(`[TextControl] unsupported Web input type "${target.type}".`);
  }
}

function applyPatch(
  target: WebTextControl,
  patch: TextControlPatch,
  allowValueProjection: boolean,
  initial = false
): boolean {
  let valueProjectionDeferred = false;
  const value =
    patch.value ?? (initial && patch.valueMode === 'uncontrolled' ? patch.defaultValue : undefined);
  if (typeof value === 'string' && target.value !== value) {
    if (allowValueProjection) replaceValuePreservingEditingSession(target, value);
    else valueProjectionDeferred = true;
  }
  if (typeof patch.defaultValue === 'string' && target.defaultValue !== patch.defaultValue) {
    applyTextValue(target, target.value, patch.defaultValue);
  }
  if (typeof patch.disabled === 'boolean') target.disabled = patch.disabled;
  if (typeof patch.readOnly === 'boolean') target.readOnly = patch.readOnly;
  if (typeof patch.placeholder === 'string') target.placeholder = patch.placeholder;
  if (typeof patch.rows === 'number' && Number.isFinite(patch.rows) && isWebTextArea(target)) {
    target.rows = Math.max(1, Math.trunc(patch.rows));
  }
  if (typeof patch.cols === 'number' && Number.isFinite(patch.cols) && isWebTextArea(target)) {
    target.cols = Math.max(1, Math.trunc(patch.cols));
  }
  if (typeof patch.required === 'boolean') target.required = patch.required;
  if (typeof patch.name === 'string') target.name = patch.name;
  if (typeof patch.autoComplete === 'string') {
    if (patch.autoComplete) target.setAttribute('autocomplete', patch.autoComplete);
    else target.removeAttribute('autocomplete');
  }
  for (const key of ['minLength', 'maxLength'] as const) {
    const raw = patch[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      const n = Math.trunc(raw);
      if (n < 0) target.removeAttribute(key.toLowerCase());
      else target[key] = n;
    }
  }
  if ((patch.wrap === 'soft' || patch.wrap === 'hard') && isWebTextArea(target)) {
    target.wrap = patch.wrap;
  }
  if (isWebInput(target) || isWebTextArea(target)) {
    target.inputMode = patch.inputMode ?? '';
    target.enterKeyHint = patch.enterKeyHint ?? '';
  }
  return valueProjectionDeferred;
}

function readWebTextSelection(target: WebTextControl) {
  try {
    return canonicalizeTextControlSelection(
      {
        start: target.selectionStart,
        end: target.selectionEnd,
        direction: target.selectionDirection,
      },
      target.value,
      isWebInput(target) ? 'single' : 'multiline'
    );
  } catch {
    return null;
  }
}

function applyTextValue(target: WebTextControl, value: string, nextDefaultValue?: string): void {
  const isTextCompatible =
    isWebTextArea(target) || (isWebInput(target) && TEXT_COMPATIBLE_INPUT_TYPES.has(target.type));
  const focused = isTextCompatible && isFocusedTarget(target);
  let start: number | null = null;
  let end: number | null = null;
  let direction: 'forward' | 'backward' | 'none' = 'none';
  if (focused) {
    try {
      start = target.selectionStart;
      end = target.selectionEnd;
      const rawDir = target.selectionDirection;
      if (rawDir === 'forward' || rawDir === 'backward' || rawDir === 'none') direction = rawDir;
    } catch {
      start = end = null;
    }
  }
  const { scrollTop, scrollLeft } = target;
  if (nextDefaultValue !== undefined) {
    target.defaultValue = nextDefaultValue;
    if (target.value === value) return;
  }
  target.value = value;
  if (!isTextCompatible) return;
  if (
    focused &&
    start !== null &&
    end !== null &&
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    start <= end
  ) {
    const len = value.length;
    target.setSelectionRange(Math.min(start, len), Math.min(end, len), direction);
  }
  target.scrollTop = scrollTop;
  target.scrollLeft = scrollLeft;
}

export function replaceValuePreservingEditingSession(target: WebTextControl, value: string): void {
  applyTextValue(target, value);
}

type WebOption<T> = { readonly kind: 'none' } | { readonly kind: 'some'; readonly value: T };
const NONE: WebOption<never> = Object.freeze({ kind: 'none' } as const);
const opt = <T>(v: T | null | undefined): WebOption<T> =>
  v == null ? NONE : Object.freeze({ kind: 'some', value: v });

export type WebTextEditType =
  | 'input'
  | 'change'
  | 'compositionStart'
  | 'compositionUpdate'
  | 'compositionEnd'
  | 'selectionChange'
  | 'reset';
export interface WebTextFacts {
  readonly type: WebTextEditType;
  readonly value: string;
  readonly composing: boolean;
  readonly data: WebOption<string>;
  readonly inputType: WebOption<string>;
  readonly selection: WebOption<{
    readonly start: number;
    readonly end: number;
    readonly direction: string;
  }>;
}
export interface WebTextInputs {
  readonly value?:
    | { readonly kind: 'omitted' }
    | { readonly kind: 'present'; readonly value: string };
  readonly defaultValue?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly placeholder?: string;
  readonly required?: boolean;
  readonly autoComplete?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly name?: string;
  readonly inputMode?: string;
  readonly enterKeyHint?: string;
  readonly rows?: number;
  readonly cols?: number;
  readonly wrap?: string;
}

const VALID_INPUT_MODES = new Set([
  'none',
  'text',
  'decimal',
  'numeric',
  'tel',
  'search',
  'email',
  'url',
]);
const VALID_ENTER_KEY_HINTS = new Set([
  'enter',
  'done',
  'go',
  'next',
  'previous',
  'search',
  'send',
]);

const canonicalText = (el: WebTextControl, raw: string) =>
  canonicalizeTextControlValue(raw, isWebInput(el) ? 'single' : 'multiline');

const EVENT_MAP: Record<TextControlEvent['type'], WebTextEditType> = {
  input: 'input',
  change: 'change',
  compositionstart: 'compositionStart',
  compositionupdate: 'compositionUpdate',
  compositionend: 'compositionEnd',
  selectionchange: 'selectionChange',
};

const toLengthBound = (value: number | undefined): number =>
  value !== undefined && Number.isInteger(value) && value >= 0 && value <= 0x7fffffff ? value : -1;

const toPatch = (el: WebTextControl, next: WebTextInputs): TextControlPatch => ({
  valueMode: next.value?.kind === 'present' ? 'controlled' : 'uncontrolled',
  value: next.value?.kind === 'present' ? canonicalText(el, next.value.value) : undefined,
  defaultValue: next.defaultValue !== undefined ? canonicalText(el, next.defaultValue) : undefined,
  disabled: next.disabled ?? false,
  readOnly: next.readOnly ?? false,
  placeholder: next.placeholder ?? '',
  required: next.required ?? false,
  name: next.name ?? '',
  autoComplete: next.autoComplete ?? '',
  minLength: toLengthBound(next.minLength),
  maxLength: toLengthBound(next.maxLength),
  inputMode:
    next.inputMode !== undefined && VALID_INPUT_MODES.has(next.inputMode)
      ? (next.inputMode as TextControlPatch['inputMode'])
      : undefined,
  enterKeyHint:
    next.enterKeyHint !== undefined && VALID_ENTER_KEY_HINTS.has(next.enterKeyHint)
      ? (next.enterKeyHint as TextControlPatch['enterKeyHint'])
      : undefined,
  ...(isWebTextArea(el)
    ? {
        ...(next.rows !== undefined && Number.isFinite(next.rows) ? { rows: next.rows } : {}),
        ...(next.cols !== undefined && Number.isFinite(next.cols) ? { cols: next.cols } : {}),
        ...(next.wrap === 'soft' || next.wrap === 'hard' ? { wrap: next.wrap } : {}),
      }
    : {}),
});

export function createWebTextControl(
  containEvents = false,
  checkText: (value: unknown, origin: string) => string = (v) => String(v)
) {
  let lease: TextControlHostLease | undefined;
  let inputs: WebTextInputs | undefined;
  let syncActive: ((next: WebTextInputs) => void) | undefined;
  let resetActive: ((value?: string) => boolean) | undefined;
  const NONE = Object.freeze({ kind: 'none' as const });
  let detachActive: (() => void) | undefined;
  return Object.freeze({
    update(next: WebTextInputs) {
      inputs = next;
      syncActive?.(next);
    },
    resetValue(value?: string): boolean {
      if (value !== undefined && typeof value !== 'string') return false;
      return resetActive ? resetActive(value) : false;
    },
    setSelection(anchor: number, focus: number): boolean {
      return lease?.setSelection?.(anchor, focus) ?? false;
    },
    attach(root: HTMLElement, signal: AbortSignal, publish?: (facts: WebTextFacts) => void) {
      if (signal.aborted) return;
      detachActive?.();
      const target = root as WebTextControl;
      let prev: WebTextInputs | undefined;
      let active = true;
      const mountLease = (initialPatch?: TextControlPatch) => {
        const mountedLease = createWebTextControlHost(() => target, {
          stopPropagation: containEvents,
          directSelectionOnly: true,
        }).attach({
          patch: initialPatch ?? { valueMode: 'uncontrolled' },
          onEvent(ev) {
            if (!active || signal.aborted) return;
            const type = EVENT_MAP[ev.type];
            const value = checkText(canonicalText(target, ev.value), 'text-control.value');
            publish?.(
              Object.freeze({
                type,
                value,
                composing: ev.composing,
                selection: opt(ev.selection ? Object.freeze({ ...ev.selection }) : undefined),
                data: opt(
                  ev.data !== null
                    ? checkText(canonicalText(target, ev.data), 'text-control.data')
                    : undefined
                ),
                inputType: opt(ev.inputType),
              })
            );
            const mustRestore =
              active &&
              !signal.aborted &&
              inputs?.value?.kind === 'present' &&
              (((type === 'input' || type === 'change') && !ev.composing) ||
                type === 'compositionEnd');
            if (mustRestore) {
              queueMicrotask(() => {
                if (
                  active &&
                  !signal.aborted &&
                  lease === mountedLease &&
                  inputs?.value?.kind === 'present'
                ) {
                  mountedLease.update(toPatch(target, inputs));
                }
              });
            }
          },
        });
        lease = mountedLease;
      };
      const sync = (next: WebTextInputs) => {
        if (!active || signal.aborted) return;
        if (!lease) {
          prev = next;
          mountLease(toPatch(target, next));
          return;
        }
        const patch = toPatch(target, next);
        const controlledChanged =
          patch.valueMode === 'controlled' &&
          (prev?.value?.kind !== 'present' ||
            canonicalText(target, prev.value.value) !== patch.value);
        prev = next;
        if (!controlledChanged && patch.valueMode === 'controlled') {
          lease.update({ ...patch, value: undefined });
          return;
        }
        lease.update(patch);
      };
      const reset = (nextValue?: string): boolean => {
        if (!active || signal.aborted || !lease) return false;
        const current = inputs ?? {};
        const controlled = current.value?.kind === 'present';
        const basePatch = toPatch(target, current);
        lease.dispose();
        lease = undefined;
        if (controlled) {
          mountLease(basePatch);
          publish?.(
            Object.freeze({
              type: 'reset',
              value: checkText(basePatch.value ?? '', 'text-control.value'),
              composing: false,
              selection: NONE,
              data: NONE,
              inputType: NONE,
            })
          );
          return false;
        }
        const targetValue = canonicalText(target, nextValue ?? current.defaultValue ?? '');
        mountLease({ ...basePatch, valueMode: 'uncontrolled', value: targetValue });
        publish?.(
          Object.freeze({
            type: 'reset',
            value: checkText(targetValue, 'text-control.value'),
            composing: false,
            selection: NONE,
            data: NONE,
            inputType: NONE,
          })
        );
        return true;
      };
      const detach = () => {
        if (!active) return;
        active = false;
        signal.removeEventListener('abort', detach);
        if (syncActive === sync) syncActive = undefined;
        if (resetActive === reset) resetActive = undefined;
        if (detachActive === detach) detachActive = undefined;
        lease?.dispose();
        lease = undefined;
      };
      syncActive = sync;
      resetActive = reset;
      detachActive = detach;
      try {
        if (inputs) {
          prev = inputs;
          mountLease(toPatch(target, inputs));
        }
      } catch (error) {
        detach();
        throw error;
      }
      signal.addEventListener('abort', detach, { once: true });
    },
  });
}

export interface WebFileInputs {
  readonly accept?: string;
  readonly disabled?: boolean;
  readonly multiple?: boolean;
}
export interface WebFileFacts {
  readonly count: number;
  readonly names: readonly string[];
  readonly totalBytes: number;
}
export function createWebFilePicker(
  containEvents = false,
  checkText: (value: unknown, origin: string) => string = (v) => String(v)
) {
  let input: HTMLInputElement | undefined;
  let report: (() => void) | undefined;
  let inputs: WebFileInputs = {};
  function update(next: WebFileInputs) {
    inputs = next;
    if (!input) return;
    input.accept = next.accept ?? '';
    input.multiple = next.multiple ?? false;
    input.disabled = next.disabled ?? false;
  }
  return Object.freeze({
    update,
    reset() {
      if (input) {
        input.value = '';
        report?.();
      }
    },
    attach(root: HTMLElement, signal: AbortSignal, publish?: (facts: WebFileFacts) => void) {
      if (signal.aborted) return;
      const target = root as HTMLInputElement;
      input = target;
      target.type = 'file';
      update(inputs);
      const onReport = () => {
        if (!publish || signal.aborted) return;
        const files = Array.from(target.files ?? []);
        publish(
          Object.freeze({
            count: files.length,
            names: Object.freeze(files.map((f) => checkText(f.name, 'file.name'))),
            totalBytes: files.reduce((s, f) => s + f.size, 0),
          })
        );
      };
      report = onReport;
      if (containEvents) target.addEventListener('input', (e) => e.stopPropagation(), { signal });
      target.addEventListener(
        'change',
        (e) => {
          if (containEvents) e.stopPropagation();
          if (!target.disabled) onReport();
        },
        { signal }
      );
      signal.addEventListener(
        'abort',
        () => {
          if (input === target && report === onReport) input = report = undefined;
        },
        { once: true }
      );
    },
  });
}
