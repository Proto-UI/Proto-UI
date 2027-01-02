/** Shared target selection. A target printer loads only when requested. */
import type * as RustAst from './emit/rust-ast.ts';
import type { ComponentIR, ProtoTarget } from './ir.ts';
import type { EmittedArtifact } from './source-map.ts';
import type { EsmTarget, ExternBindingDocument } from './targets/extern-bindings.ts';
import type { SharedModules } from './shared-declarations.ts';
import type { SharedFunctions, SharedPureModuleItem } from './shared-functions.ts';
import type { EmitWarningOptions } from './targets/validate.ts';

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

export interface TargetEmitBinding {
  readonly emit: Printer<Promise<string>, TargetEmitOptions>;
  readonly emitSync: Printer<string>;
  readonly emitSourceMap?: Printer<EmittedArtifact>;
  readonly loadDeclaration: () => Promise<DeclarationPrinter>;
  readonly loadSharedFunctions?: () => Promise<SharedPrinter>;
  /** Names a declaration module that is written beside its users. By default `./<name>`. */
  readonly declarationModule?: (name: string) => DeclarationModule;
  /** A browser may need to load the same native AST module to name a declaration. */
  readonly declarationModuleAsync?: (name: string) => Promise<DeclarationModule>;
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
    declarationModuleAsync?: TargetEmitBinding['declarationModuleAsync'];
  }
): TargetEmitBinding {
  const {
    component,
    declaration,
    sourceMap,
    sharedFunctions,
    declarationModule,
    declarationModuleAsync,
  } = printers;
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
    declarationModuleAsync,
  };
}

/** The synchronous loader is supplied by the Node entry only. */
export interface TargetModules {
  './targets/react.ts': typeof import('./targets/react.ts');
  './targets/gpui.ts': typeof import('./targets/gpui.ts');
  './targets/vue2.ts': typeof import('./targets/vue2.ts');
  './targets/vue3.ts': typeof import('./targets/vue3.ts');
  './targets/web-components.ts': typeof import('./targets/web-components.ts');
  './targets/flutter.ts': typeof import('./targets/flutter.ts');
  './emit/rust-ast.ts': typeof import('./emit/rust-ast.ts');
}
export type SyncTargetLoader = <Name extends keyof TargetModules>(
  name: Name
) => TargetModules[Name];

function gpuiDeclarationModule(name: string, rust: typeof RustAst): DeclarationModule {
  const module = name.replace(/[^A-Za-z0-9_]/g, '_');
  const path = { segments: [{ name: 'super' }, { name: module }] };
  return { name: module, specifier: rust.printExpr({ kind: 'path', path }) };
}

/** One target table for asynchronous browser loads and synchronous Node callers. */
export function createTargetEmitBindings(
  loadSync: SyncTargetLoader = () => {
    throw new Error('Synchronous target loading is unavailable in the browser compiler.');
  }
): Readonly<Record<ProtoTarget, TargetEmitBinding>> {
  // Both load edges stay literal and lazy. Capability queries never load a printer.
  return Object.freeze({
    react: bindTarget(
      () => import('./targets/react.ts'),
      () => loadSync('./targets/react.ts'),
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
      () => loadSync('./targets/gpui.ts'),
      (options) => targetOptions('gpui', options),
      {
        component: (m) => m.emitGpui,
        declaration: (m) => m.emitGpuiDeclaration,
        sourceMap: (m) => m.emitGpuiWithSourceMap,
        // Each file is a sibling module in the same crate.
        declarationModule: (name) => gpuiDeclarationModule(name, loadSync('./emit/rust-ast.ts')),
        declarationModuleAsync: async (name) =>
          gpuiDeclarationModule(name, await import('./emit/rust-ast.ts')),
      }
    ),
    vue2: bindTarget(
      () => import('./targets/vue2.ts'),
      () => loadSync('./targets/vue2.ts'),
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
      () => loadSync('./targets/vue3.ts'),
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
      () => loadSync('./targets/web-components.ts'),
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
      () => loadSync('./targets/flutter.ts'),
      (options) => targetOptions('flutter', options),
      {
        component: (m) => m.emitFlutter,
        declaration: (m) => m.emitFlutterDeclaration,
        declarationModule: (name) => ({ name, specifier: `${name}.dart` }),
      }
    ),
  });
}
