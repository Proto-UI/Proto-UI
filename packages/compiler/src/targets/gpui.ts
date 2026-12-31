/** GPUI Rust target entry point over Structured HIR (IR_VERSION). */
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { printItems, printItemsWithOrigins, type Item } from '../emit/rust-ast.ts';
import { lowerRustModule, supportsRustModule } from '../emit/rust-local.ts';
import type { SharedModules } from '../shared-declarations.ts';
import { gpuiHost, lowerGpuiDeclaration } from '../hosts/gpui.ts';
import { optimizeGpuiPureItems } from '../hosts/gpui/pure-functions.ts';
import { isValidRustPath } from '../emit/rust-names.ts';
import { admitGpui } from './gpui-admission.ts';
import { requireExternBinding, type GpuiExternBindings } from './extern-bindings.ts';
import { ComponentIRDiagnostic, reject, type EmitWarningOptions } from './validate.ts';

export type { GpuiExternBindings } from './extern-bindings.ts';
export interface EmitGpuiOptions extends EmitWarningOptions {
  readonly bindings?: GpuiExternBindings;
  /** Rust path of the module `emitGpuiDeclaration` printed, by the id of a Context key or
   * anatomy family. A path that starts with `super` starts at the component's own module. */
  readonly shared?: SharedModules;
}
export type EmitGpuiSourceMapOptions = EmitGpuiOptions & SourceMapEmitOptions;

function lowerGpuiItems(authored: ComponentIR, options: EmitGpuiOptions) {
  const unit = analyzeComponent(authored, 'gpui', options.onWarning),
    paths = new Map<string, string>();
  for (const { extern, source, callPath } of unit.reachedExterns) {
    const b = requireExternBinding(extern, 'gpui', options.bindings, source, callPath);
    if (!isValidRustPath(b.path)) {
      throw new ComponentIRDiagnostic(
        'host-name',
        source,
        `Invalid GPUI extern Rust path ${JSON.stringify(b.path)} for ${JSON.stringify(extern.name)}.`,
        callPath
      );
    }
    paths.set(extern.name, b.path);
  }
  for (const module of options.shared?.values() ?? [])
    if (!isValidRustPath(module))
      throw new TypeError(`Invalid Rust path ${JSON.stringify(module)} for a shared module.`);
  // One module declares one key or family. Paths start at the module that holds the component,
  // which prints its items one level below.
  const shared = new Map<string, string>();
  const modules = new Set<string>();
  const declared = [
    ...(unit.ir.families ?? []).map(({ id, source }) => ({ id, source })),
    ...unit.ir.keys.map(({ binding: { id, source } }) => ({ id, source })),
  ];
  for (const { id, source } of declared) {
    const module = options.shared?.get(id);
    if (module === undefined) continue;
    if (modules.has(module))
      reject('host-lowering', source, `GPUI: two shared declarations name the module ${module}.`, [
        authored.id,
        id,
      ]);
    modules.add(module);
    shared.set(
      id,
      module.replace(/^(self|super)::/, (at) => (at === 'self::' ? 'super::' : `super::${at}`))
    );
  }
  admitGpui(unit, shared);
  if (!supportsRustModule(unit, shared)) {
    reject('host-lowering', authored.source, 'The GPUI target does not lower this component yet.', [
      authored.id,
    ]);
  }
  return optimizeGpuiPureItems(lowerRustModule(unit, gpuiHost, paths, shared));
}

/** The module of one Context key or anatomy family, which every module that uses it names. */
export function emitGpuiDeclaration(ir: ComponentIR, id: string): string {
  return printItems(lowerGpuiDeclaration(ir, id));
}

export function emitGpui(authored: ComponentIR, options: EmitGpuiOptions = {}): string {
  return printItems(lowerGpuiItems(authored, options));
}

/** What an application calls to put a component in a window. */
export interface GpuiConstruction {
  /** `mount` takes the properties, a `ContextScope` and the application. `new` takes the properties
   * and then what `takes` names. */
  readonly entry: 'mount' | 'new';
  readonly takes: readonly string[];
  /** The closures that the view accepts: `style_projection`, `content`. `new` has `with_` in front
   * of them and `mount` has `set_`. */
  readonly accepts: readonly string[];
}

function constructionOf(items: readonly Item[], name: string): GpuiConstruction {
  const functions = (function* visit(list: readonly Item[]): Generator<Item & { kind: 'fn' }> {
    for (const item of list) {
      if (item.kind === 'mod') yield* visit(item.items ?? []);
      if (item.kind !== 'impl' || item.trait || item.self.kind !== 'path') continue;
      if (item.self.path.segments.at(-1)?.name !== name) continue;
      for (const member of item.items) if (member.kind === 'fn') yield member;
    }
  })(items);
  const methods = [...functions];
  const entry = methods.some((method) => method.name === 'mount') ? 'mount' : 'new';
  const prefix = entry === 'new' ? 'with_' : 'set_';
  const { params = [] } = methods.find((method) => method.name === entry) ?? {};
  return {
    entry,
    takes: params
      .slice(1)
      .flatMap((param) =>
        param.kind === 'param' && param.pat.kind === 'ident' ? [param.pat.name] : []
      ),
    accepts: ['style_projection', 'content'].filter((closure) =>
      methods.some((method) => method.name === prefix + closure)
    ),
  };
}

/** The Rust source of a component, with the way to construct it. */
export function emitGpuiPart(
  authored: ComponentIR,
  options: EmitGpuiOptions = {}
): { source: string; construction: GpuiConstruction } {
  const items = lowerGpuiItems(authored, options);
  return { source: printItems(items), construction: constructionOf(items, authored.name) };
}

/** Emit GPUI Rust source alongside its Source Map v3 and authored origin mapping table. */
export function emitGpuiWithSourceMap(
  authored: ComponentIR,
  options: EmitGpuiSourceMapOptions = {}
): EmittedArtifact {
  return printItemsWithOrigins(lowerGpuiItems(authored, options), {
    file: options.file ?? `${authored.name}.rs`,
    sources: options.sources,
  });
}
