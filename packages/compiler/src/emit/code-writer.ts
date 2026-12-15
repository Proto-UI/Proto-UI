/** Indentation-aware CodeWriter, hygienic NameAllocator, and TypeScript import declarations. */
import type ts from 'typescript';
import { factory, printNode } from './typescript-ast.ts';
const RESERVED_WORDS = new Set(
  'break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await async type undefined BigUint64Array Float64Array'.split(
    ' '
  )
);

export const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const quoteStr = (value: string) => JSON.stringify(value);
// A colon after a bare or quoted __proto__ changes the prototype instead of defining a field.
export const propKey = (name: string) =>
  name === '__proto__' ? '["__proto__"]' : IDENT_RE.test(name) ? name : quoteStr(name);
export const memberAccessExpr = (obj: string, prop: string) =>
  IDENT_RE.test(prop) ? `${obj}.${prop}` : `${obj}[${quoteStr(prop)}]`;

export class NameAllocator {
  readonly #used: Set<string>;
  #nextSuffix = new Map<string, number>();
  #module: NameAllocator = this;
  #locals?: Set<string>;
  constructor(reserved: Iterable<string> = RESERVED_WORDS) {
    this.#used = new Set(reserved);
  }

  // A lazy import must also be visible from scopes allocated before its first use.
  take(hint: string, forImport = false): string {
    const locals = forImport ? this.#module.#locals : undefined;
    const base = hint.replace(/[^A-Za-z0-9_$]+/g, '_').replace(/^(\d)/, '_$1') || '_v';
    let name = base;
    if (this.has(base) || locals?.has(base)) {
      // Used names never leave this scope. Earlier suffixes cannot become free.
      let suffix = this.#nextSuffix.get(base) ?? 2;
      do name = `${base}_${suffix++}`;
      while (this.has(name) || locals?.has(name));
      this.#nextSuffix.set(base, suffix);
    }
    this.#used.add(name);
    if (this !== this.#module) (this.#module.#locals ??= new Set()).add(name);
    return name;
  }

  has(name: string): boolean {
    return this.#used.has(name) || (this !== this.#module && this.#module.#used.has(name));
  }
  scope(): NameAllocator {
    const child = new NameAllocator(this.#used);
    child.#module = this.#module;
    child.#nextSuffix = new Map(this.#nextSuffix);
    return child;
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
  capture(fn: () => void): string {
    const start = this.#lines.length,
      depth = this.#depth;
    this.#depth = 0;
    try {
      fn();
      return this.#lines.slice(start).join('\n');
    } finally {
      this.#lines.length = start;
      this.#depth = depth;
    }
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
    const local = this.#names.take(hint, true);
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
    return (entry.defaultName = this.#names.take(hint, true));
  }

  declarations(): ts.ImportDeclaration[] {
    const result: ts.ImportDeclaration[] = [];
    const cmp = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);
    const append = (specifier: string, typeOnly: boolean, name?: string, named?: ts.NamedImports) =>
      result.push(
        factory.createImportDeclaration(
          undefined,
          factory.createImportClause(
            typeOnly,
            name ? factory.createIdentifier(name) : undefined,
            named
          ),
          factory.createStringLiteral(specifier)
        )
      );
    for (const [specifier, entry] of [...this.#entries.entries()].sort(cmp)) {
      const named = [...entry.named.entries()].sort(cmp);
      // TypeScript forbids a type-only clause containing both default and named bindings.
      // A default used only as a type also stays erased when this module has value imports.
      if (entry.defaultName && entry.defaultTypeOnly) append(specifier, true, entry.defaultName);
      const defaultName = entry.defaultTypeOnly ? undefined : entry.defaultName;
      if (!defaultName && !named.length) continue;
      const allTypes = !defaultName && named.every(([, item]) => item.typeOnly);
      const bindings = named.length
        ? factory.createNamedImports(
            named.map(([exported, item]) => {
              const original = IDENT_RE.test(exported)
                ? factory.createIdentifier(exported)
                : factory.createStringLiteral(exported);
              return factory.createImportSpecifier(
                !allTypes && item.typeOnly,
                exported === item.local ? undefined : original,
                factory.createIdentifier(item.local)
              );
            })
          )
        : undefined;
      append(specifier, allTypes, defaultName, bindings);
    }
    return result;
  }

  emit(writer: CodeWriter): void {
    for (const declaration of this.declarations()) writer.line(printNode(declaration));
  }
}
