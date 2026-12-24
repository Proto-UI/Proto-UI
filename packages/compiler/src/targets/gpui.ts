/** GPUI Rust target entry point over Structured HIR (IR_VERSION). */
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { printItems, printItemsWithOrigins } from '../emit/rust-ast.ts';
import { lowerRustModule, supportsRustModule } from '../emit/rust-local.ts';
import { sharedPartItems } from '../emit/rust-anatomy.ts';
import { RustTypes } from '../emit/rust-data.ts';
import { sharedDeclaration, type SharedModules } from '../shared-declarations.ts';
import { gpuiHost } from '../hosts/gpui.ts';
import { isValidRustPath } from '../emit/rust-names.ts';
import { admitGpui } from './gpui-admission.ts';
import { requireExternBinding, type GpuiExternBindings } from './extern-bindings.ts';
import { ComponentIRDiagnostic, reject, type EmitWarningOptions } from './validate.ts';

export type { GpuiExternBindings } from './extern-bindings.ts';
export interface EmitGpuiOptions extends EmitWarningOptions {
  readonly bindings?: GpuiExternBindings;
  /** Rust path of the module `emitGpuiDeclaration` printed, by anatomy family id. */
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
  const modules = new Set<string>();
  for (const { id, source } of unit.ir.families ?? []) {
    const module = options.shared?.get(id);
    if (module === undefined) continue;
    if (modules.has(module))
      reject('host-lowering', source, `GPUI: two anatomy families share the module ${module}.`, [
        authored.id,
        id,
      ]);
    modules.add(module);
  }
  for (const { binding } of unit.ir.keys)
    if (options.shared?.has(binding.id))
      reject('host-lowering', binding.source, 'GPUI: a Context key has no shared module.', [
        authored.id,
        binding.id,
      ]);
  admitGpui(unit, options.shared);
  if (!supportsRustModule(unit, options.shared)) {
    reject('host-lowering', authored.source, 'The GPUI target does not lower this component yet.', [
      authored.id,
    ]);
  }
  return lowerRustModule(unit, gpuiHost, paths, options.shared);
}

/** The module of one anatomy family, which every module that takes part in it names. */
export function emitGpuiDeclaration(ir: ComponentIR, id: string): string {
  const { family, types } = sharedDeclaration(ir, id);
  if (!family)
    reject('host-lowering', ir.source, 'GPUI: a Context key has no shared module.', [ir.id, id]);
  return printItems(sharedPartItems(family, new RustTypes({ ...ir, types: [...types] }, 'Shared')));
}

export function emitGpui(authored: ComponentIR, options: EmitGpuiOptions = {}): string {
  return printItems(lowerGpuiItems(authored, options));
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
