import { readEnum, readText, type InputPresence } from './values.ts';

type Option<T> = { readonly kind: 'none' } | { readonly kind: 'some'; readonly value: T };
const none = Object.freeze({ kind: 'none' } as const);
function optional<T>(value: T | null | undefined): Option<T> {
  return value == null ? none : Object.freeze({ kind: 'some', value });
}

type Editor = HTMLInputElement | HTMLTextAreaElement;
function canonicalText(editor: Editor, raw: string): string {
  return editor.localName === 'input' ? raw.replace(/[\r\n]/gu, '') : raw.replace(/\r\n?/gu, '\n');
}
function selectionOf(editor: Editor, value: string) {
  try {
    const { selectionStart: start, selectionEnd: end, selectionDirection: direction } = editor;
    if (
      start !== null &&
      end !== null &&
      Number.isInteger(start) &&
      Number.isInteger(end) &&
      start >= 0 &&
      start <= end &&
      end <= value.length &&
      (direction === 'forward' || direction === 'backward' || direction === 'none')
    )
      return Object.freeze({ start, end, direction });
  } catch {
    /* 宿主没有可读的选择区。 */
  }
  return undefined;
}

type EditType =
  | 'input'
  | 'change'
  | 'compositionStart'
  | 'compositionUpdate'
  | 'compositionEnd'
  | 'selectionChange';
interface TextFacts {
  readonly type: EditType;
  readonly value: string;
  readonly composing: boolean;
  readonly data: Option<string>;
  readonly inputType: Option<string>;
  readonly selection: Option<{
    readonly start: number;
    readonly end: number;
    readonly direction: string;
  }>;
}
interface TextInputs {
  readonly value?: InputPresence<string>;
  readonly defaultValue?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly name?: string;
}

/** 同一宿主节点保留选择区和滚动。IME 持有候选文本期间暂缓受控回写。 */
export function createTextControl(containEvents = false) {
  let editor: Editor | undefined;
  let inputs: TextInputs | undefined;
  let initialized = false;
  let composing = false;
  function writeValue(
    target: Editor,
    value: string,
    selection: ReturnType<typeof selectionOf>,
    scrollTop: number,
    scrollLeft: number
  ) {
    target.value = value;
    if (selection)
      target.setSelectionRange(
        Math.min(selection.start, value.length),
        Math.min(selection.end, value.length),
        selection.direction
      );
    target.scrollTop = scrollTop;
    target.scrollLeft = scrollLeft;
  }
  function syncValue(initial = false) {
    if (!editor || !inputs || composing) return;
    const raw =
      inputs.value?.kind === 'present'
        ? inputs.value.value
        : initial
          ? inputs.defaultValue
          : undefined;
    if (raw === undefined) return;
    const value = canonicalText(editor, raw);
    if (editor.value === value) return;
    writeValue(
      editor,
      value,
      selectionOf(editor, editor.value),
      editor.scrollTop,
      editor.scrollLeft
    );
  }
  function update(next: TextInputs) {
    const previous = inputs;
    inputs = next;
    if (!editor) return;
    editor.disabled = next.disabled ?? false;
    editor.readOnly = next.readOnly ?? false;
    editor.placeholder = next.placeholder ?? '';
    editor.name = next.name ?? '';
    if (
      next.maxLength !== undefined &&
      Number.isInteger(next.maxLength) &&
      next.maxLength >= 0 &&
      next.maxLength <= 0x7fffffff
    )
      editor.maxLength = next.maxLength;
    else editor.removeAttribute('maxlength');
    if (
      !initialized ||
      (next.value?.kind === 'present' &&
        (previous?.value?.kind !== 'present' || previous.value.value !== next.value.value))
    )
      syncValue(!initialized);
    if (next.defaultValue !== undefined) {
      const resetValue = canonicalText(editor, next.defaultValue);
      if (editor.defaultValue !== resetValue) {
        const currentValue = editor.value;
        const selection = selectionOf(editor, currentValue);
        const { scrollTop, scrollLeft } = editor;
        editor.defaultValue = resetValue;
        if (editor.value !== currentValue)
          writeValue(editor, currentValue, selection, scrollTop, scrollLeft);
      }
    }
    initialized = true;
  }
  return Object.freeze({
    update,
    attach(root: HTMLElement, signal: AbortSignal, publish?: (facts: TextFacts) => void) {
      const target = root as Editor;
      editor = target;
      composing = false;
      initialized = false;
      if (inputs) update(inputs);
      const report = (type: EditType, event: Event) => {
        if (signal.aborted) return;
        if (containEvents) event.stopPropagation();
        const input = event as InputEvent;
        if (type === 'compositionStart' || input.isComposing) composing = true;
        if (type === 'compositionEnd') composing = false;
        const value = readText(target.value, 'text-control.value');
        const selection = selectionOf(target, value);
        publish?.(
          Object.freeze({
            type,
            value,
            composing,
            selection: optional(selection),
            data: optional(
              typeof input.data === 'string' ? readText(input.data, 'text-control.data') : undefined
            ),
            inputType: optional(typeof input.inputType === 'string' ? input.inputType : undefined),
          })
        );
        if (type === 'input' || type === 'change' || type === 'compositionEnd')
          queueMicrotask(() => {
            if (!signal.aborted) syncValue();
          });
      };
      for (const type of [
        'input',
        'change',
        'compositionStart',
        'compositionUpdate',
        'compositionEnd',
        'selectionChange',
      ] as const)
        target.addEventListener(type.toLowerCase(), (event) => report(type, event), { signal });
      signal.addEventListener(
        'abort',
        () => {
          editor = undefined;
          composing = false;
        },
        { once: true }
      );
    },
  });
}

interface ImageInputs {
  readonly src: string;
  readonly decorative?: boolean;
  readonly alt?: string;
  readonly fit?: string;
}
type Status = 'idle' | 'loading' | 'loaded' | 'error';
export function createImageView() {
  let refresh: ((next: ImageInputs) => void) | undefined;
  let inputs: ImageInputs | undefined;
  return Object.freeze({
    update(next: ImageInputs) {
      inputs = next;
      refresh?.(next);
    },
    attach(root: HTMLElement, signal: AbortSignal, publish?: (status: Status) => void) {
      const img = root as HTMLImageElement;
      let source: string | undefined;
      let generation = 0;
      let previousIssue: string | undefined;
      refresh = (next) => {
        const alt = next.alt ?? '';
        const decorative = next.decorative === true;
        const valid = decorative ? !alt.trim() : !!alt.trim();
        const uri = valid ? next.src : '';
        const issue =
          next.src && !valid
            ? decorative
              ? 'A decorative image requires empty alt text.'
              : 'An informative image requires nonempty alt text.'
            : undefined;
        if (issue && issue !== previousIssue) console.warn(issue);
        previousIssue = issue;
        img.alt = decorative ? '' : alt;
        img.style.objectFit = readEnum(
          next.fit ?? 'contain',
          ['contain', 'cover', 'fill'],
          'image-view.fit'
        );
        if (source === uri) return;
        source = uri;
        const request = ++generation;
        img.removeAttribute('src');
        if (!uri) {
          publish?.('idle');
          return;
        }
        publish?.('loading');
        const current = () => !signal.aborted && request === generation;
        if (!current()) return;
        img.src = uri;
        // 复用节点的原生事件没有请求标识。decode 绑定此处的请求和挂载代次。
        const finish = (status: Status) => {
          if (current()) publish?.(status);
        };
        void img.decode().then(
          () => finish('loaded'),
          () => finish('error')
        );
      };
      signal.addEventListener(
        'abort',
        () => {
          generation++;
          refresh = undefined;
        },
        { once: true }
      );
      if (inputs) refresh(inputs);
    },
  });
}

interface FileInputs {
  readonly accept?: string;
  readonly disabled?: boolean;
  readonly multiple?: boolean;
}
interface FileFacts {
  readonly count: number;
  readonly names: readonly string[];
  readonly totalBytes: number;
}
export function createFilePicker(containEvents = false) {
  let input: HTMLInputElement | undefined;
  let report: (() => void) | undefined;
  let inputs: FileInputs = {};
  function update(next: FileInputs) {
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
    attach(root: HTMLElement, signal: AbortSignal, publish?: (facts: FileFacts) => void) {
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
            names: Object.freeze(files.map((file) => readText(file.name, 'file.name'))),
            totalBytes: files.reduce((sum, file) => sum + file.size, 0),
          })
        );
      };
      if (containEvents)
        target.addEventListener('input', (event) => event.stopPropagation(), { signal });
      target.addEventListener(
        'change',
        (event) => {
          if (containEvents) event.stopPropagation();
          if (!target.disabled) report?.();
        },
        { signal }
      );
      signal.addEventListener(
        'abort',
        () => {
          input = undefined;
          report = undefined;
        },
        { once: true }
      );
    },
  });
}
