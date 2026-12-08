import ts from 'typescript';
import type {
  AnatomyFamilyIR,
  ComponentBody,
  ComponentIR,
  ContextKeyIR,
  ExternIR,
  LiteralValue,
  SourceSpan,
} from '../component-ir.ts';
import {
  requireExternBinding,
  type EsmExternBindings,
  type EsmTarget,
} from '../extern-bindings.ts';
import { unsupportedHostName, type ReachedExtern } from '../validate.ts';
import {
  Names,
  atSource,
  call,
  constDecl,
  f,
  id,
  identifierText,
  member,
  semanticExport,
  str,
  typeRef,
} from './ast.ts';
import { childSites } from '../view.ts';
import { familyDeclarations } from './anatomy.ts';
import { TsData } from './data.ts';

/** What a TypeScript host brings to a module: what its printer may import, the
 * locals it declares itself, and the carriers a public prop cannot be named after. */
export interface TsHost {
  readonly target: EsmTarget;
  /** Shown in a diagnostic, as in "a React carrier". */
  readonly label: string;
  readonly modules: Readonly<Record<string, readonly string[]>>;
  /** A module's default export and the local name it takes, where the host has one. */
  readonly defaults?: Readonly<Record<string, string>>;
  readonly locals: readonly string[];
  readonly reservedProps: readonly string[];
  readonly propName?: (name: string) => string;
  /** The host takes one prop per signal rather than a DOM event listener. A
   * DOM-event host has no listener prop, so `onReady` never collides there. */
  readonly signalListenerProps: boolean;
  /** Hosts that assign properties after construction cannot guarantee required props exist on first read. */
  readonly lateProps?: boolean;
}

interface BodyNames {
  trigger: boolean;
  component: string;
  propsType: string;
  projectionType: string;
  handleType: string;
}

/** The normal exported components of a unit share exactly one module namespace,
 * pool of constants, native type table and set of nominal Context keys. */
export class TsUnit {
  readonly ir: ComponentIR;
  readonly host: TsHost;
  readonly names: Names;
  readonly bodies = new Map<string, BodyNames>();
  /** 这些组件消费调用方给出的行渲染器，或将其传给子窗口。 */
  readonly windowRenderers = new Set<string>();
  readonly families = new Map<
    string,
    {
      family: AnatomyFamilyIR;
      table: string;
      channel: string;
      slot: `part_${string}`;
      injected: string;
    }
  >();
  readonly keys = new Map<string, { key: ContextKeyIR; name: string; identity: string }>();
  readonly data: TsData;
  readonly externs = new Map<
    string,
    {
      extern: ExternIR;
      name: string;
      result: string;
      localResult: string;
      module: string;
      exportName: string;
    }
  >();
  readonly #imports = new Map<string, boolean>();
  readonly #numbers = new Map<string, { value: number; constant?: string }>();
  readonly #tokens = new Map<string, { name: string; values: readonly string[] }>();
  readonly #bits = new DataView(new ArrayBuffer(8));

  readonly trustedHostTypes: boolean;

  constructor(
    ir: ComponentIR,
    reached: readonly ReachedExtern[],
    bindings: EsmExternBindings | undefined,
    host: TsHost,
    trustedHostTypes = false
  ) {
    this.trustedHostTypes = trustedHostTypes;
    this.ir = ir;
    this.host = host;
    this.names = new Names([
      ...Object.values(host.modules).flat(),
      ...Object.values(host.defaults ?? {}),
      ...host.locals,
      '$run',
      'AbortSignal',
      'Error',
      'HTMLElement',
      'Object',
      'Number',
      'RangeError',
      'String',
      'globalThis',
      'Promise',
      'PromiseLike',
      'ReturnType',
      'Symbol',
      'undefined',
      'exports',
      'module',
      'require',
      '__filename',
      '__dirname',
    ]);
    const exports = new Map<string, string>();
    const usedKeys = new Set<string>();
    const claim = (name: string, owner: string, source: SourceSpan) => {
      const prior = exports.get(name);
      if (prior !== undefined)
        unsupportedHostName(
          host.target,
          name,
          source,
          'Two native exports require this module binding.',
          [prior, owner]
        );
      exports.set(name, owner);
    };
    const bindBody = (body: ComponentBody) => {
      const publicNames = {
        component: body.name,
        propsType: `${body.name}Props`,
        projectionType: `${body.name}Projection`,
        handleType: `${body.name}Handle`,
      };
      claim(publicNames.component, body.id, body.source);
      claim(publicNames.propsType, body.id, body.source);
      if (body.projections.length) claim(publicNames.projectionType, body.id, body.source);
      if (
        body.projections.length ||
        body.actions.length ||
        body.nativeControl?.reset ||
        body.traits?.focus?.command
      )
        claim(publicNames.handleType, body.id, body.source);
      this.bodies.set(body.id, {
        trigger: !!body.traits?.trigger,
        component: this.names.take(publicNames.component),
        propsType: this.names.take(publicNames.propsType),
        projectionType: this.names.take(publicNames.projectionType),
        handleType: this.names.take(publicNames.handleType),
      });
      for (const read of body.consumes) usedKeys.add(read.key);
      for (const provider of body.provides) usedKeys.add(provider.key);
    };
    bindBody(ir);
    for (const body of ir.components) bindBody(body);
    const bodies = [ir, ...ir.components];
    for (const body of bodies)
      if (body.presentation?.some((op) => op.kind === 'window')) this.windowRenderers.add(body.id);
    if (this.windowRenderers.size) {
      const parents = new Map<string, Set<string>>();
      for (const body of bodies) {
        for (const site of childSites(body.view)) {
          const owners = parents.get(site.component) ?? new Set<string>();
          owners.add(body.id);
          parents.set(site.component, owners);
        }
      }
      for (const child of this.windowRenderers)
        for (const parent of parents.get(child) ?? []) this.windowRenderers.add(parent);
    }
    for (const key of ir.keys) {
      if (key.exportName === undefined && !usedKeys.has(key.binding.id)) continue;
      if (key.exportName !== undefined) claim(key.exportName, key.binding.id, key.binding.source);
      const name = this.names.take(key.exportName ?? key.binding.name);
      this.keys.set(key.binding.id, { key, name, identity: this.names.take(`${name}Identity`) });
    }
    for (const { extern, source, callPath } of reached) {
      const binding =
        extern.intrinsic === 'delay'
          ? { module: '@proto.ui/compiler/support/owned-tasks', export: 'ownedDelay' }
          : requireExternBinding(extern, host.target, bindings, source, callPath);
      if (
        typeof binding.export !== 'string' ||
        !identifierText(binding.export) ||
        typeof binding.module !== 'string' ||
        !binding.module.trim() ||
        /[\u0000-\u001f\u007f]/u.test(binding.module)
      ) {
        unsupportedHostName(
          host.target,
          extern.name,
          source,
          'Use a nonempty module specifier and a native export identifier.',
          callPath
        );
      }
      const first = String.fromCodePoint(extern.binding.name.codePointAt(0)!);
      const result = `${first.toUpperCase()}${extern.binding.name.slice(first.length)}Result`;
      claim(result, extern.binding.id, extern.binding.source);
      this.externs.set(extern.binding.id, {
        extern,
        name: this.names.take(`${extern.binding.name}Extern`),
        result,
        localResult: this.names.take(result),
        module: binding.module,
        exportName: binding.export,
      });
    }
    for (const family of ir.families ?? []) {
      const table = this.names.take(`${family.debugName}Roles`);
      let slot: `part_${string}`;
      do {
        slot = `part_${this.names.take(table)}`;
      } while (
        [ir, ...ir.components].some((body) => body.props.some((prop) => prop.name === slot))
      );
      this.families.set(family.id, {
        family,
        table,
        channel: this.names.take(`${table}Context`),
        slot,
        injected: this.names.take(`${table}Parent`),
      });
    }
    this.data = new TsData(this);
  }

  use(name: string): ts.Identifier {
    this.#imports.set(name, false);
    return id(name);
  }
  useType(name: string, ...args: ts.TypeNode[]): ts.TypeReferenceNode {
    if (!this.#imports.has(name)) this.#imports.set(name, true);
    return typeRef(name, ...args);
  }

  imports(): ts.ImportDeclaration[] {
    const result: ts.ImportDeclaration[] = [];
    for (const [module, choices] of Object.entries(this.host.modules)) {
      const names = choices.filter((name) => this.#imports.has(name));
      const standard = this.host.defaults?.[module];
      const whole =
        standard !== undefined && this.#imports.has(standard) ? id(standard) : undefined;
      if (!names.length && !whole) continue;
      const items = names.map((name) =>
        f.createImportSpecifier(this.#imports.get(name)!, undefined, id(name))
      );
      result.push(
        f.createImportDeclaration(
          undefined,
          f.createImportClause(
            false,
            whole,
            names.length ? f.createNamedImports(items) : undefined
          ),
          str(module)
        )
      );
    }
    const native = new Map<string, ts.ImportSpecifier[]>();
    for (const { module, exportName, name } of this.externs.values()) {
      const specifier = f.createImportSpecifier(
        false,
        exportName === name ? undefined : id(exportName),
        id(name)
      );
      const group = native.get(module);
      if (group) group.push(specifier);
      else native.set(module, [specifier]);
    }
    for (const [module, imports] of native) {
      result.push(
        f.createImportDeclaration(
          undefined,
          f.createImportClause(false, undefined, f.createNamedImports(imports)),
          str(module)
        )
      );
    }
    return result;
  }

  externResults(): ts.Statement[] {
    const declarations: ts.Statement[] = [];
    for (const { extern, result, localResult } of this.externs.values()) {
      declarations.push(
        atSource(
          f.createTypeAliasDeclaration(
            undefined,
            localResult,
            undefined,
            this.data.type(extern.binding.type)
          ),
          extern.binding.source
        )
      );
      declarations.push(
        f.createExportDeclaration(
          undefined,
          false,
          f.createNamedExports([semanticExport(localResult, result, true)])
        )
      );
    }
    return declarations;
  }

  reserveLiteral(literal: LiteralValue): void {
    if (literal.kind === 'tokens') {
      const key = literal.values.join(' ');
      if (!this.#tokens.has(key))
        this.#tokens.set(key, { name: this.names.take('styleTokens'), values: literal.values });
      return;
    }
    if (literal.kind !== 'number') return;
    const hex = literal.bits.toLowerCase();
    if (this.#numbers.has(hex)) return;
    this.#bits.setBigUint64(0, BigInt(`0x${hex}`));
    const value = this.#bits.getFloat64(0);
    const entry =
      Number.isNaN(value) && hex !== '7ff8000000000000'
        ? { value, constant: this.names.take(`nan_${hex}`) }
        : { value };
    this.#numbers.set(hex, entry);
  }

  literal(literal: LiteralValue): ts.Expression {
    switch (literal.kind) {
      case 'bool':
        return literal.value ? f.createTrue() : f.createFalse();
      case 'text':
        return str(literal.value);
      case 'tokens':
        return id(this.#tokens.get(literal.values.join(' '))!.name);
    }
    const { value, constant } = this.#numbers.get(literal.bits.toLowerCase())!;
    if (constant) return id(constant);
    if (Number.isNaN(value)) return member(id('Number'), 'NaN');
    if (!Number.isFinite(value))
      return member(id('Number'), value < 0 ? 'NEGATIVE_INFINITY' : 'POSITIVE_INFINITY');
    const magnitude = f.createNumericLiteral(Math.abs(value));
    return value < 0 || Object.is(value, -0)
      ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, magnitude)
      : magnitude;
  }

  constants(): ts.Statement[] {
    const statements: ts.Statement[] = [];
    for (const [hex, { constant }] of this.#numbers) {
      if (!constant) continue;
      const high = f.createNumericLiteral(`0x${hex.slice(0, 8)}`);
      const low = f.createNumericLiteral(`0x${hex.slice(8)}`);
      statements.push(constDecl(constant, call(this.use('numberFromBits'), high, low)));
    }
    for (const { name, values } of this.#tokens.values()) {
      statements.push(
        constDecl(
          name,
          call(member(id('Object'), 'freeze'), f.createArrayLiteralExpression(values.map(str)))
        )
      );
    }
    return statements;
  }

  /** Print the module: what the unit shares, then the declarations of its bodies. */
  print(declarations: readonly ts.Statement[]): string {
    // A constant, an extern result and a data type can each add an import, so imports are read last.
    const constants = this.constants();
    const externs = this.externResults();
    const families = familyDeclarations(this);
    const data = this.data.declarations();
    const statements = [
      ...this.imports(),
      ...data,
      ...families,
      ...externs,
      ...constants,
      ...declarations,
    ];
    const source = f.createSourceFile(
      statements,
      f.createToken(ts.SyntaxKind.EndOfFileToken),
      ts.NodeFlags.None
    );
    return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(source);
  }
}
