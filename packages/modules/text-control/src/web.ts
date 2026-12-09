import {
  canonicalizeLineEndings,
  canonicalizeTextControlSelection,
  canonicalizeTextControlValue,
  type TextControlEvent,
  type TextControlPatch,
  type TextControlSnapshot,
} from '@proto.ui/core';
import type { TextControlHost, TextControlHostConnection, TextControlHostLease } from './caps';
import type { TextControlDeclaration } from './declaration';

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
    if (!options.directSelectionOnly && next === lastSelection) return;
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
    ? (['selectionchange'] as const)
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
  | 'selectionChange';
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
  readonly maxLength?: number;
  readonly name?: string;
}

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

const toPatch = (el: WebTextControl, next: WebTextInputs): TextControlPatch => ({
  valueMode: next.value?.kind === 'present' ? 'controlled' : 'uncontrolled',
  value: next.value?.kind === 'present' ? canonicalText(el, next.value.value) : undefined,
  defaultValue: next.defaultValue !== undefined ? canonicalText(el, next.defaultValue) : undefined,
  disabled: next.disabled ?? false,
  readOnly: next.readOnly ?? false,
  placeholder: next.placeholder ?? '',
  name: next.name ?? '',
  maxLength:
    next.maxLength !== undefined &&
    Number.isInteger(next.maxLength) &&
    next.maxLength >= 0 &&
    next.maxLength <= 0x7fffffff
      ? next.maxLength
      : -1,
});

export function createWebTextControl(
  containEvents = false,
  checkText: (value: unknown, origin: string) => string = (v) => String(v)
) {
  let editor: WebTextControl | undefined;
  let lease: TextControlHostLease | undefined;
  let inputs: WebTextInputs | undefined;
  let update: (next: WebTextInputs) => void = (next) => {
    inputs = next;
    if (editor && lease) lease.update(toPatch(editor, next));
  };
  return Object.freeze({
    update: (next: WebTextInputs) => update(next),
    attach(root: HTMLElement, signal: AbortSignal, publish?: (facts: WebTextFacts) => void) {
      const target = root as WebTextControl;
      editor = target;
      let prev: WebTextInputs | undefined;
      const mountLease = (initialInputs?: WebTextInputs) => {
        lease = createWebTextControlHost(() => target, {
          stopPropagation: containEvents,
          directSelectionOnly: true,
        }).attach({
          patch: initialInputs ? toPatch(target, initialInputs) : { valueMode: 'uncontrolled' },
          onEvent(ev) {
            if (signal.aborted) return;
            const type = EVENT_MAP[ev.type];
            const value = checkText(target.value, 'text-control.value');
            publish?.(
              Object.freeze({
                type,
                value,
                composing: ev.composing,
                selection: opt(ev.selection ? Object.freeze({ ...ev.selection }) : undefined),
                data: opt(ev.data !== null ? checkText(ev.data, 'text-control.data') : undefined),
                inputType: opt(ev.inputType),
              })
            );
            if ((type === 'input' || type === 'change') && inputs?.value?.kind === 'present') {
              queueMicrotask(() => {
                if (!signal.aborted && inputs?.value?.kind === 'present')
                  lease?.update(toPatch(target, inputs));
              });
            }
          },
        });
      };
      const sync = (next: WebTextInputs) => {
        if (!lease) {
          prev = inputs = next;
          mountLease(next);
          return;
        }
        const controlledChanged =
          next.value?.kind === 'present' &&
          (prev?.value?.kind !== 'present' || prev.value.value !== next.value.value);
        prev = inputs = next;
        const patch = toPatch(target, next);
        if (!controlledChanged && patch.valueMode === 'controlled') {
          lease.update({ ...patch, value: undefined });
          return;
        }
        lease.update(patch);
      };
      update = sync;
      if (inputs) {
        prev = inputs;
        mountLease(inputs);
      }
      signal.addEventListener(
        'abort',
        () => {
          lease?.dispose();
          lease = editor = undefined;
        },
        { once: true }
      );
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
      const target = root as HTMLInputElement;
      input = target;
      target.type = 'file';
      update(inputs);
      report = () => {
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
      if (containEvents) target.addEventListener('input', (e) => e.stopPropagation(), { signal });
      target.addEventListener(
        'change',
        (e) => {
          if (containEvents) e.stopPropagation();
          if (!target.disabled) report?.();
        },
        { signal }
      );
      signal.addEventListener('abort', () => (input = report = undefined), { once: true });
    },
  });
}
