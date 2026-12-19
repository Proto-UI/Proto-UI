/** GPUI Rust target entry point over Structured HIR v6. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printItems } from '../emit/rust-ast.ts';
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

export function emitGpui(authored: ComponentIR, options: EmitGpuiOptions = {}): string {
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
    reject(
      'host-lowering',
      authored.source,
      'The GPUI target has no legacy fallback for this component.',
      [authored.id]
    );
  }
  return printItems(lowerRustModule(unit, gpuiHost, paths));
}
