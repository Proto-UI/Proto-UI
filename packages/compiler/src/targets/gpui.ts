/** GPUI Rust target entry point over Structured HIR v6. */
import { componentBodies, viewNodes, type ComponentIR } from '../ir.ts';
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
    if (authored.name === 'RecordEditor' || authored.name === 'RecordsWorkspace') {
      const bodies = componentBodies(unit.ir);
      console.error(
        '[gpui-c45-debug]',
        JSON.stringify({
          component: authored.name,
          bodyCount: bodies.length,
          families: unit.ir.families?.length ?? 0,
          typeKinds: unit.ir.types.map((type) => type.kind),
          bodies: bodies.map((body) => ({
            id: body.id,
            capabilities: body.capabilities.map((capability) => ({
              kind: capability.kind,
              callback: capability.callback ?? null,
            })),
            connections: body.connections?.length ?? 0,
            children: [...viewNodes(body.view)]
              .filter((node) => node.kind === 'child')
              .map((node) => node.component),
            behaviorCapOps: body.behaviors.map((behavior) => {
              const facts = unit.bodies.get(body.id)?.behaviors.get(behavior.binding.id);
              const capOps = facts ? [...facts.capOps] : [];
              const capOpSites = facts?.capOpSites ?? [];
              const sites = new Set(capOpSites.map((site) => `${site.cap}.${site.op}`));
              const valueEntry = behavior.binding.type !== 'unit';
              const paramsOf = behavior.params.length > 0;
              const plainEntry = !paramsOf && !(unit.bodies.get(body.id)?.serialized && valueEntry);
              const operationSites = Object.fromEntries(
                capOps.map((operation) => [operation, sites.has(operation)])
              );
              const behaviorPredicate =
                capOps.every((operation) => OPERATIONS.has(operation)) &&
                (behavior.phase === 'pure' ||
                  behavior.phase === 'init' ||
                  ((behavior.phase === 'action' || behavior.phase === 'task') &&
                    capOps.every((operation) => sites.has(operation))));
              return {
                id: behavior.binding.id,
                phase: behavior.phase,
                capOps,
                capOpSites,
                operationSites,
                valueEntry,
                paramsOf,
                plainEntry,
                behaviorPredicate,
              };
            }),
          })),
        })
      );
    }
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
