/** Compiler-owned target emission dispatch and generic target error descriptors. */
import { createRequire } from 'node:module';
import type * as RustAst from './emit/rust-ast.ts';
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { EmittedArtifact } from './sourcemap.ts';
import type { EsmTarget, ExternBindingDocument } from './targets/extern-bindings.ts';
import type { SharedModules } from './shared-declarations.ts';
import type { SharedFunctions, SharedPureModuleItem } from './shared-functions.ts';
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
  /** Pure derived functions declared in a shared module instead of locally (Web targets). */
  readonly sharedFunctions?: SharedFunctions;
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

type DirectOptions = Readonly<Record<string, unknown>>;
type Printer<Result, Options = DirectOptions> = (
  component: ComponentIR,
  options: Options
) => Result;
type DeclarationPrinter = (component: ComponentIR, id: string) => string;
type SharedPrinter = (items: readonly SharedPureModuleItem[]) => string;

interface TargetEmitBinding {
  readonly emit: Printer<Promise<string>, TargetEmitOptions>;
  readonly emitSync: Printer<string>;
  readonly emitSourceMap?: Printer<EmittedArtifact>;
  readonly loadDeclaration: () => Promise<DeclarationPrinter>;
  readonly loadSharedFunctions?: () => Promise<SharedPrinter>;
  /** Names a declaration module that is written beside its users. By default `./<name>`. */
  readonly declarationModule?: (name: string) => DeclarationModule;
}

function targetOptions<T extends ProtoTarget>(target: T, options: TargetEmitOptions) {
  const { bindings, shared, onWarning } = options;
  return { bindings: bindings[target], onWarning, shared };
}

function webOptions(target: EsmTarget, options: TargetEmitOptions) {
  const minimumReact = target === 'react' ? options.minimumReact : undefined;
  return {
    ...targetOptions(target, options),
    sharedFunctions: options.sharedFunctions,
    trustedHostTypes: options.trustedHostTypes,
    ...(minimumReact === undefined ? {} : { minimumReact }),
  };
}

/** The app passes a binding document. Synchronous callers already supply printer options.
 * Infer the module from import() so require's untyped result cannot hide a missing export. */
function bindTarget<Module, Options>(
  load: () => Promise<Module>,
  loadSync: () => NoInfer<Module>,
  project: (options: TargetEmitOptions) => Options,
  printers: {
    component: (module: Module) => Printer<string, DirectOptions | NoInfer<Options>>;
    declaration: (module: Module) => DeclarationPrinter;
    sourceMap?: (module: Module) => Printer<EmittedArtifact>;
    sharedFunctions?: (module: Module) => SharedPrinter;
    declarationModule?: TargetEmitBinding['declarationModule'];
  }
): TargetEmitBinding {
  const { component, declaration, sourceMap, sharedFunctions, declarationModule } = printers;
  return {
    emit: async (ir, options) => {
      const projected = project(options);
      return component(await load())(ir, projected);
    },
    emitSync: (ir, options) => component(loadSync())(ir, options),
    emitSourceMap: sourceMap && ((ir, options) => sourceMap(loadSync())(ir, options)),
    loadDeclaration: async () => declaration(await load()),
    loadSharedFunctions: sharedFunctions && (async () => sharedFunctions(await load())),
    declarationModule,
  };
}

// Both load edges stay literal and lazy. Capability queries never load a printer.
const TARGET_EMIT_BINDINGS: Readonly<Record<ProtoTarget, TargetEmitBinding>> = Object.freeze({
  react: bindTarget(
    () => import('./targets/react.ts'),
    () => require('./targets/react.ts'),
    (options) => webOptions('react', options),
    {
      component: (m) => m.emitReact,
      declaration: (m) => m.emitReactDeclaration,
      sourceMap: (m) => m.emitReactWithSourceMap,
      sharedFunctions: (m) => m.emitReactSharedPureFunctions,
    }
  ),
  gpui: bindTarget(
    () => import('./targets/gpui.ts'),
    () => require('./targets/gpui.ts'),
    (options) => targetOptions('gpui', options),
    {
      component: (m) => m.emitGpui,
      declaration: (m) => m.emitGpuiDeclaration,
      sourceMap: (m) => m.emitGpuiWithSourceMap,
      // Each file is a sibling module in the same crate.
      declarationModule: (name) => {
        const rust: typeof RustAst = require('./emit/rust-ast.ts');
        const module = name.replace(/[^A-Za-z0-9_]/g, '_');
        const path = { segments: [{ name: 'super' }, { name: module }] };
        return { name: module, specifier: rust.printExpr({ kind: 'path', path }) };
      },
    }
  ),
  vue2: bindTarget(
    () => import('./targets/vue2.ts'),
    () => require('./targets/vue2.ts'),
    (options) => webOptions('vue2', options),
    {
      component: (m) => m.emitVue2,
      declaration: (m) => m.emitVue2Declaration,
      sourceMap: (m) => m.emitVue2WithSourceMap,
      sharedFunctions: (m) => m.emitVue2SharedPureFunctions,
    }
  ),
  vue3: bindTarget(
    () => import('./targets/vue3.ts'),
    () => require('./targets/vue3.ts'),
    (options) => webOptions('vue3', options),
    {
      component: (m) => m.emitVue3,
      declaration: (m) => m.emitVue3Declaration,
      sourceMap: (m) => m.emitVue3WithSourceMap,
      sharedFunctions: (m) => m.emitVue3SharedPureFunctions,
    }
  ),
  'web-components': bindTarget(
    () => import('./targets/web-components.ts'),
    () => require('./targets/web-components.ts'),
    (options) => webOptions('web-components', options),
    {
      component: (m) => m.emitWebComponents,
      declaration: (m) => m.emitWebComponentsDeclaration,
      sourceMap: (m) => m.emitWebComponentsWithSourceMap,
      sharedFunctions: (m) => m.emitWebComponentsSharedPureFunctions,
    }
  ),
  flutter: bindTarget(
    () => import('./targets/flutter.ts'),
    () => require('./targets/flutter.ts'),
    (options) => targetOptions('flutter', options),
    {
      component: (m) => m.emitFlutter,
      declaration: (m) => m.emitFlutterDeclaration,
      declarationModule: (name) => ({ name, specifier: `${name}.dart` }),
    }
  ),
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
