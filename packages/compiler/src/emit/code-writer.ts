/** Indentation-aware CodeWriter, hygienic NameAllocator, and ImportBag. */
const RESERVED_WORDS = new Set(
  'break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await async type undefined'.split(
    ' '
  )
);

export const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const quoteStr = (value: string) => JSON.stringify(value);
export const propKey = (name: string) => (IDENT_RE.test(name) ? name : quoteStr(name));
export const memberAccessExpr = (obj: string, prop: string) =>
  IDENT_RE.test(prop) ? `${obj}.${prop}` : `${obj}[${quoteStr(prop)}]`;

export class NameAllocator {
  readonly #used: Set<string>;
  constructor(reserved: Iterable<string> = RESERVED_WORDS) {
    this.#used = new Set(reserved);
  }

  take(hint: string): string {
    const base = hint.replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^(\d)/, '_$1') || '_v';
    let name = base;
    for (let suffix = 2; this.#used.has(name); suffix++) name = `${base}_${suffix}`;
    this.#used.add(name);
    return name;
  }

  has(name: string): boolean {
    return this.#used.has(name);
  }
  scope(): NameAllocator {
    return new NameAllocator(this.#used);
  }
}

export class CodeWriter {
  readonly #lines: string[] = [];
  readonly #unit: string;
  #depth = 0;
  constructor(unit = '  ') {
    this.#unit = unit;
  }

  get pad(): string {
    return this.#unit.repeat(this.#depth);
  }
  line(text = ''): this {
    this.#lines.push(text ? this.pad + text : '');
    return this;
  }
  w = (parts: TemplateStringsArray, ...values: unknown[]): this => {
    const text = parts.reduce(
      (acc, part, idx) => acc + part + (idx < values.length ? String(values[idx]) : ''),
      ''
    );
    for (const seg of text.split('\n')) this.line(seg);
    return this;
  };
  indent(fn: () => void): this {
    this.#depth++;
    try {
      fn();
    } finally {
      this.#depth--;
    }
    return this;
  }
  block(header: string, fn: () => void, footer = '}'): this {
    this.line(header);
    this.indent(fn);
    if (footer) this.line(footer);
    return this;
  }
  blank(): this {
    if (this.#lines.length > 0 && this.#lines.at(-1)) this.#lines.push('');
    return this;
  }
  raw(text: string): this {
    this.#lines.push(text);
    return this;
  }
  toString(): string {
    return this.#lines.length > 0 ? `${this.#lines.join('\n')}\n` : '';
  }
}

interface ImportEntry {
  defaultName?: string;
  defaultTypeOnly?: boolean;
  namespaceName?: string;
  named: Map<string, { local: string; typeOnly: boolean }>;
}

export class ImportBag {
  readonly #entries = new Map<string, ImportEntry>();
  readonly #names: NameAllocator;
  constructor(names: NameAllocator) {
    this.#names = names;
  }

  #entryFor(specifier: string): ImportEntry {
    return (
      this.#entries.get(specifier) ??
      this.#entries.set(specifier, { named: new Map() }).get(specifier)!
    );
  }

  add(specifier: string, exported: string, hint = exported, typeOnly = false): string {
    const entry = this.#entryFor(specifier);
    const existing = entry.named.get(exported);
    if (existing) {
      if (!typeOnly) existing.typeOnly = false;
      return existing.local;
    }
    const local = this.#names.take(hint);
    entry.named.set(exported, { local, typeOnly });
    return local;
  }

  addDefault(specifier: string, hint: string, typeOnly = false): string {
    const entry = this.#entryFor(specifier);
    if (entry.defaultName) {
      if (!typeOnly) entry.defaultTypeOnly = false;
      return entry.defaultName;
    }
    entry.defaultTypeOnly = typeOnly;
    return (entry.defaultName = this.#names.take(hint));
  }

  addNamespace(specifier: string, hint: string): string {
    return (this.#entryFor(specifier).namespaceName ??= this.#names.take(hint));
  }

  emit(writer: CodeWriter): void {
    const cmp = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);
    for (const [specifier, entry] of [...this.#entries.entries()].sort(cmp)) {
      if (entry.namespaceName)
        writer.line(`import * as ${entry.namespaceName} from ${quoteStr(specifier)};`);
      const named = [...entry.named.entries()].sort(cmp);
      const allTypes =
        named.length > 0 &&
        named.every(([, spec]) => spec.typeOnly) &&
        (!entry.defaultName || entry.defaultTypeOnly);
      const parts = [
        ...(entry.defaultName ? [entry.defaultName] : []),
        ...(named.length
          ? [
              `{ ${named.map(([exp, spec]) => `${!allTypes && spec.typeOnly ? 'type ' : ''}${exp === spec.local ? exp : `${exp} as ${spec.local}`}`).join(', ')} }`,
            ]
          : []),
      ];
      if (parts.length > 0)
        writer.line(
          `import ${allTypes ? 'type ' : ''}${parts.join(', ')} from ${quoteStr(specifier)};`
        );
    }
  }
}
