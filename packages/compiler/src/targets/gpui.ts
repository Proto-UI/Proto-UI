/** GPUI Rust target entry point over Structured HIR v6. */
import { componentBodies, type ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { printItems, printItemsWithOrigins } from '../emit/rust-ast.ts';
import { lowerRustModule, supportsRustModule } from '../emit/rust-local.ts';
import { gpuiHost } from '../hosts/gpui.ts';
import { isValidRustPath } from '../emit/rust-names.ts';
import { admitGpui } from './gpui-admission.ts';
import { requireExternBinding, type GpuiExternBindings } from './extern-bindings.ts';
import { ComponentIRDiagnostic, reject } from './validate.ts';

export type { GpuiExternBindings } from './extern-bindings.ts';
export interface EmitGpuiOptions {
  readonly bindings?: GpuiExternBindings;
}
export type EmitGpuiSourceMapOptions = EmitGpuiOptions & SourceMapEmitOptions;

function lowerGpuiItems(authored: ComponentIR, options: EmitGpuiOptions) {
  const unit = analyzeComponent(authored, 'gpui'),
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
  admitGpui(unit);
  if (!supportsRustModule(unit)) {
    const bodies = componentBodies(unit.ir);
    console.error(
      '[gpui-debug] native lowering rejected',
      JSON.stringify({
        component: authored.name,
        bodyCount: bodies.length,
        capabilities: bodies.map((body) => ({ id: body.id, capabilities: body.capabilities })),
        behaviors: bodies.map((body) => ({
          id: body.id,
          facts: body.behaviors.map((fn) => {
            const facts = unit.bodies.get(body.id)?.behaviors.get(fn.binding.id);
            return {
              id: fn.binding.id,
              capOps: facts ? [...facts.capOps] : [],
              capOpSites: facts?.capOpSites ?? [],
            };
          }),
        })),
        types: unit.ir.types,
        families: unit.ir.families ?? [],
      })
    );
    reject(
      'host-lowering',
      authored.source,
      'The GPUI target has no legacy fallback for this component.',
      [authored.id]
    );
  }
  return lowerRustModule(unit, gpuiHost, paths);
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
