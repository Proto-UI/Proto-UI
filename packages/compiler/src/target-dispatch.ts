/** Compiler-owned target emission dispatch and generic target error descriptors. */
import { createRequire } from 'node:module';
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { EmittedArtifact } from './sourcemap.ts';
import type { SharedPureModuleItem } from './shared-functions.ts';
import {
  createTargetEmitBindings,
  type DeclarationModule,
  type TargetEmitOptions,
} from './target-emit-bindings.ts';

export type { DeclarationModule, TargetEmitOptions } from './target-emit-bindings.ts';

const require = createRequire(import.meta.url);
const TARGET_EMIT_BINDINGS = createTargetEmitBindings((specifier) => require(specifier));

/** Public diagnostic fields describing an unexpected target emission failure. */
export interface TargetErrorDescriptor {
  readonly code: string;
  readonly category: string;
  readonly message: string;
}

/** Emit one checked component for `target`. Target modules load lazily on first emission. */
export function emitTargetComponent(
  target: ProtoTarget,
  component: ComponentIR,
  options: TargetEmitOptions
): Promise<string> {
  return TARGET_EMIT_BINDINGS[target].emit(component, options);
}

/** Load the declaration-module printer for `target`. */
export function loadTargetDeclarationEmitter(
  target: ProtoTarget
): Promise<(component: ComponentIR, id: string) => string> {
  return TARGET_EMIT_BINDINGS[target].loadDeclaration();
}

/** Return true when `target` supports importing hoisted pure functions from a shared module. */
export function hasTargetSharedFunctions(target: ProtoTarget): boolean {
  return TARGET_EMIT_BINDINGS[target].loadSharedFunctions !== undefined;
}

/** Load the shared pure-function module printer for `target`. */
export function loadTargetSharedFunctionsEmitter(
  target: ProtoTarget
): Promise<(items: readonly SharedPureModuleItem[]) => string> {
  const load = TARGET_EMIT_BINDINGS[target].loadSharedFunctions;
  if (!load) throw new Error(`Target ${target} does not support shared pure function modules.`);
  return load();
}

/** The file and specifier of the declaration module `name`, spelled for `target`. */
export function targetDeclarationModule(target: ProtoTarget, name: string): DeclarationModule {
  return TARGET_EMIT_BINDINGS[target].declarationModule?.(name) ?? { name, specifier: `./${name}` };
}

/** Emit one checked component synchronously through `target`'s own code emitter. */
export function emitTargetSync(
  target: ProtoTarget,
  component: ComponentIR,
  options: Readonly<Record<string, unknown>>
): string {
  return TARGET_EMIT_BINDINGS[target].emitSync(component, options);
}

/** Return true when `target` provides a sourcemap emitter. */
export function hasTargetSourceMap(target: ProtoTarget): boolean {
  return TARGET_EMIT_BINDINGS[target].emitSourceMap !== undefined;
}

/** Emit one checked component with Source Map v3 and origin metadata synchronously. */
export function emitTargetWithSourceMap(
  target: ProtoTarget,
  component: ComponentIR,
  options: Readonly<Record<string, unknown>>
): EmittedArtifact {
  const emit = TARGET_EMIT_BINDINGS[target].emitSourceMap;
  if (!emit) {
    throw new Error(`--sourcemap is not supported for target ${target}.`);
  }
  return emit(component, options);
}

/** Describe an unexpected error thrown while emitting `target` (non-IR-diagnostic failures). */
export function targetErrorDescriptor(_target: ProtoTarget, error: unknown): TargetErrorDescriptor {
  return {
    code: 'internal',
    category: 'internal',
    message: error instanceof Error ? error.message : String(error),
  };
}
