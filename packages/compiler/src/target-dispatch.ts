/** Compiler-owned target emission dispatch and generic target error descriptors. */
import { createRequire } from 'node:module';
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { EmittedArtifact } from './sourcemap.ts';
import type { ExternBindingDocument } from './targets/extern-bindings.ts';
import type { SharedModules } from './shared-declarations.ts';
import type { EmitWarningOptions } from './targets/validate.ts';

const require = createRequire(import.meta.url);

/** Per-target inputs needed to print one checked component. */
export interface TargetEmitOptions extends EmitWarningOptions {
  /** Validated per-target extern binding tables. */
  readonly bindings: ExternBindingDocument;
  /** Minimum React release floor, forwarded only to the React target when present. */
  readonly minimumReact?: string | undefined;
  /** Trusted host type mode, forwarded only to TypeScript targets. */
  readonly trustedHostTypes: boolean;
  /** Where the module of each shared Context key and anatomy family is, by the declaration's id. */
  readonly shared?: SharedModules;
}

/** Public diagnostic fields describing an unexpected target emission failure. */
export interface TargetErrorDescriptor {
  readonly code: string;
  readonly category: string;
  readonly message: string;
}

/** A declaration module beside the components that share it. */
export interface DeclarationModule {
  /** File name without extension. */
  readonly name: string;
  /** What a component names the module by. */
  readonly specifier: string;
}

interface TargetModuleExports {
  readonly [exportName: string]: (component: ComponentIR, options?: unknown) => unknown;
}

interface TargetEmitBinding {
  readonly emitName: string;
  readonly sourceMapEmitName?: string;
  readonly loadSync: () => TargetModuleExports;
  readonly emit: (component: ComponentIR, options: TargetEmitOptions) => Promise<string>;
  /** Loads the target's declaration-module printer. */
  readonly loadDeclaration: () => Promise<(component: ComponentIR, id: string) => string>;
  /** Names a declaration module that is written beside its users. By default `./<name>`. */
  readonly declarationModule?: (name: string) => DeclarationModule;
}

// Static imports cannot be used here: per-target lazy-load timing is a preserved contract.
// Loading this module (or the app compile path) must load zero target printers, and emitting
// one target must load only that target's printer. The runtime-selected key indexes this
// single target binding table rather than component or prototype names. Every specifier
// below is a literal per-target closure so module graphs stay statically enumerable.
const TARGET_EMIT_BINDINGS: Readonly<Record<ProtoTarget, TargetEmitBinding>> = Object.freeze({
  react: {
    emitName: 'emitReact',
    sourceMapEmitName: 'emitReactWithSourceMap',
    loadSync: () => require('./targets/react.ts'),
    emit: async (component, { bindings, minimumReact, shared, trustedHostTypes, onWarning }) =>
      (await import('./targets/react.ts')).emitReact(component, {
        bindings: bindings.react,
        onWarning,
        shared,
        trustedHostTypes,
        ...(minimumReact === undefined ? {} : { minimumReact }),
      }),
    loadDeclaration: async () => (await import('./targets/react.ts')).emitReactDeclaration,
  },
  gpui: {
    emitName: 'emitGpui',
    sourceMapEmitName: 'emitGpuiWithSourceMap',
    loadSync: () => require('./targets/gpui.ts'),
    emit: async (component, { bindings, shared, onWarning }) =>
      (await import('./targets/gpui.ts')).emitGpui(component, {
        bindings: bindings.gpui,
        onWarning,
        shared,
      }),
    loadDeclaration: async () => (await import('./targets/gpui.ts')).emitGpuiDeclaration,
    // The crate declares each file as a module of its own name, all below one parent.
    declarationModule: (name) => {
      const module = name.replace(/[^A-Za-z0-9_]/g, '_');
      return { name: module, specifier: `super::${module}` };
    },
  },
  vue2: {
    emitName: 'emitVue2',
    sourceMapEmitName: 'emitVue2WithSourceMap',
    loadSync: () => require('./targets/vue2.ts'),
    emit: async (component, { bindings, shared, trustedHostTypes, onWarning }) =>
      (await import('./targets/vue2.ts')).emitVue2(component, {
        bindings: bindings.vue2,
        onWarning,
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () => (await import('./targets/vue2.ts')).emitVue2Declaration,
  },
  vue3: {
    emitName: 'emitVue3',
    sourceMapEmitName: 'emitVue3WithSourceMap',
    loadSync: () => require('./targets/vue3.ts'),
    emit: async (component, { bindings, shared, trustedHostTypes, onWarning }) =>
      (await import('./targets/vue3.ts')).emitVue3(component, {
        bindings: bindings.vue3,
        onWarning,
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () => (await import('./targets/vue3.ts')).emitVue3Declaration,
  },
  'web-components': {
    emitName: 'emitWebComponents',
    sourceMapEmitName: 'emitWebComponentsWithSourceMap',
    loadSync: () => require('./targets/web-components.ts'),
    emit: async (component, { bindings, shared, trustedHostTypes, onWarning }) =>
      (await import('./targets/web-components.ts')).emitWebComponents(component, {
        bindings: bindings['web-components'],
        onWarning,
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () =>
      (await import('./targets/web-components.ts')).emitWebComponentsDeclaration,
  },
  flutter: {
    emitName: 'emitFlutter',
    loadSync: () => require('./targets/flutter.ts'),
    emit: async (component, { bindings, shared, onWarning }) =>
      (await import('./targets/flutter.ts')).emitFlutter(component, {
        bindings: bindings.flutter,
        onWarning,
        shared,
      }),
    loadDeclaration: async () => (await import('./targets/flutter.ts')).emitFlutterDeclaration,
    declarationModule: (name) => ({ name, specifier: `${name}.dart` }),
  },
});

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
  const entry = TARGET_EMIT_BINDINGS[target];
  return entry.loadSync()[entry.emitName](component, options) as string;
}

/** Return true when `target` provides a sourcemap emitter. */
export function hasTargetSourceMap(target: ProtoTarget): boolean {
  return TARGET_EMIT_BINDINGS[target].sourceMapEmitName !== undefined;
}

/** Emit one checked component with Source Map v3 and origin metadata synchronously. */
export function emitTargetWithSourceMap(
  target: ProtoTarget,
  component: ComponentIR,
  options: Readonly<Record<string, unknown>>
): EmittedArtifact {
  const entry = TARGET_EMIT_BINDINGS[target];
  if (!entry.sourceMapEmitName) {
    throw new Error(`--sourcemap is not supported for target ${target}.`);
  }
  return entry.loadSync()[entry.sourceMapEmitName](component, options) as EmittedArtifact;
}

/** Describe an unexpected error thrown while emitting `target` (non-IR-diagnostic failures). */
export function targetErrorDescriptor(_target: ProtoTarget, error: unknown): TargetErrorDescriptor {
  return {
    code: 'internal',
    category: 'internal',
    message: error instanceof Error ? error.message : String(error),
  };
}
