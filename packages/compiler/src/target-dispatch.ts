/** Compiler-owned target emission dispatch and generic target error descriptors. */
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { ExternBindingDocument } from './targets/extern-bindings.ts';
import type { SharedModules } from './shared-declarations.ts';

/** Per-target inputs needed to print one checked component. */
export interface TargetEmitOptions {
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

interface TargetEmitBinding {
  readonly emit: (component: ComponentIR, options: TargetEmitOptions) => Promise<string>;
  /** Loads the target's declaration-module printer, when the target prints declaration modules. */
  readonly loadDeclaration?: () => Promise<(component: ComponentIR, id: string) => string>;
  /** Names a declaration module that is written beside its users. By default `./<name>`. */
  readonly declarationModule?: (name: string) => DeclarationModule;
  /** Descriptor for an external generator executable missing at launch (`ENOENT`). */
  readonly missingGenerator?: TargetErrorDescriptor;
}

// Static imports cannot be used here: per-target lazy-load timing is a preserved contract.
// Loading this module (or the app compile path) must load zero target printers, and emitting
// one target must load only that target's printer. The runtime-selected key indexes this
// single target binding table rather than component or prototype names.
const TARGET_EMIT_BINDINGS: Readonly<Record<ProtoTarget, TargetEmitBinding>> = Object.freeze({
  react: {
    emit: async (component, { bindings, minimumReact, shared, trustedHostTypes }) =>
      (await import('./targets/react.ts')).emitReact(component, {
        bindings: bindings.react,
        shared,
        trustedHostTypes,
        ...(minimumReact === undefined ? {} : { minimumReact }),
      }),
    loadDeclaration: async () => (await import('./targets/react.ts')).emitReactDeclaration,
  },
  gpui: {
    emit: async (component, { bindings, shared }) =>
      (await import('./targets/gpui.ts')).emitGpui(component, {
        bindings: bindings.gpui,
        shared,
      }),
    loadDeclaration: async () => (await import('./targets/gpui.ts')).emitGpuiDeclaration,
    // The crate declares each file as a module of its own name, all below one parent.
    declarationModule: (name) => {
      const module = name.replace(/[^A-Za-z0-9_]/g, '_');
      return { name: module, specifier: `super::${module}` };
    },
    missingGenerator: Object.freeze({
      code: 'generator',
      category: 'host-unavailable',
      message:
        'The gpui target runs the Rust generator. Install Cargo or set PROTO_UI_GPUI_GENERATOR to a built generator.',
    }),
  },
  vue2: {
    emit: async (component, { bindings, shared, trustedHostTypes }) =>
      (await import('./targets/vue2.ts')).emitVue2(component, {
        bindings: bindings.vue2,
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () => (await import('./targets/vue2.ts')).emitVue2Declaration,
  },
  vue3: {
    emit: async (component, { bindings, shared, trustedHostTypes }) =>
      (await import('./targets/vue3.ts')).emitVue3(component, {
        bindings: bindings.vue3,
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () => (await import('./targets/vue3.ts')).emitVue3Declaration,
  },
  'web-components': {
    emit: async (component, { bindings, shared, trustedHostTypes }) =>
      (await import('./targets/web-components.ts')).emitWebComponents(component, {
        bindings: bindings['web-components'],
        shared,
        trustedHostTypes,
      }),
    loadDeclaration: async () =>
      (await import('./targets/web-components.ts')).emitWebComponentsDeclaration,
  },
  flutter: {
    emit: async (component, { bindings }) =>
      (await import('./targets/flutter.ts')).emitFlutter(component, {
        bindings: bindings.flutter,
      }),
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

/** Load the declaration-module printer for `target`, or undefined when `target` emits none. */
export async function loadTargetDeclarationEmitter(
  target: ProtoTarget
): Promise<((component: ComponentIR, id: string) => string) | undefined> {
  return TARGET_EMIT_BINDINGS[target].loadDeclaration?.();
}

/** The file and specifier of the declaration module `name`, spelled for `target`. */
export function targetDeclarationModule(target: ProtoTarget, name: string): DeclarationModule {
  return TARGET_EMIT_BINDINGS[target].declarationModule?.(name) ?? { name, specifier: `./${name}` };
}

/** Describe an unexpected error thrown while emitting `target` (non-IR-diagnostic failures). */
export function targetErrorDescriptor(target: ProtoTarget, error: unknown): TargetErrorDescriptor {
  const missingGenerator = TARGET_EMIT_BINDINGS[target].missingGenerator;
  const enoent =
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
  if (missingGenerator && enoent) {
    return { ...missingGenerator };
  }
  return {
    code: 'internal',
    category: 'internal',
    message: error instanceof Error ? error.message : String(error),
  };
}
