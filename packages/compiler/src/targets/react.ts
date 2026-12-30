import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import type { SharedModules } from '../shared-declarations.ts';
import type { SharedPureModuleItem, SharedFunctions } from '../shared-functions.ts';
import type { StyleTokensOutput } from '../emit/typescript-extern.ts';
import type { ReactExternBindings } from './extern-bindings.ts';

import { analyzeComponent } from '../middle.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitSharedModule } from '../emit/typescript-local/module-declarations.ts';
import { emitSharedPureFunctionsModule } from '../emit/typescript-local/shared-pure.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { validateReactProps } from './host-props.ts';
import { reactDeclarations, reactLocalBinding } from '../hosts/react.ts';
import { checkChildParentTopology } from './host-props.ts';
import type { EmitWarningOptions } from './validate.ts';

export type { ReactExternBindings };

export interface ReactEmitOptions extends EmitWarningOptions {
  readonly bindings?: ReactExternBindings;
  readonly trustedHostTypes?: boolean;
  readonly componentName?: string;
  readonly minimumReact?: string;
  /** Modules that declare a Context key or anatomy family of this component, by its id. */
  readonly shared?: SharedModules;
  /** Pure derived functions declared in a shared module instead of locally. */
  readonly sharedFunctions?: SharedFunctions;
  /**
   * Where the style tokens go. By default they are the element's class, for a project with Tailwind.
   * With `attribute` they are its `data-pui-style`, which the style sheet of the Proto UI CLI reads,
   * so the caller's own classes win over them.
   */
  readonly styleTokens?: StyleTokensOutput;
}

export type EmitReactOptions = ReactEmitOptions;
export type EmitReactSourceMapOptions = EmitReactOptions & SourceMapEmitOptions;

/** Return true when the target React floor still needs React 18.3-19.1 lifecycle shims. */
export function supportsEarlierReact(minimum?: string): boolean {
  if (minimum === undefined) return true;
  const m = /^(\d+)\.(\d+)$/.exec(minimum);
  if (!m)
    throw new TypeError(
      `minimumReact must be a major.minor release such as "19.2", not ${JSON.stringify(minimum)}.`
    );
  const maj = Number(m[1]),
    min = Number(m[2]);
  if (maj < 18 || (maj === 18 && min < 3))
    throw new RangeError(
      `minimumReact ${minimum} is before React 18.3, the earliest supported release.`
    );
  return maj < 19 || (maj === 19 && min < 2);
}

function lowerReactFile(authored: ComponentIR, options: EmitReactOptions) {
  const earlier = supportsEarlierReact(options.minimumReact);
  const unit = analyzeComponent(authored, 'react', options.onWarning);
  checkChildParentTopology(
    authored,
    (component) =>
      `The React backend does not yet support logical keyed child identity for ${JSON.stringify(component)} across different host element parents. This is a missing backend capability for valid component topology, even when the current keys are distinct.`
  );
  return lowerLocalModule(unit, (ctx) => reactLocalBinding(ctx, earlier), {
    validate: validateReactProps,
    publicName: options.componentName,
    bindings: options.bindings,
    shared: options.shared,
    sharedFunctions: options.sharedFunctions,
    styleTokens: options.styleTokens,
    identifierExports: true,
    trustedHostTypes: options.trustedHostTypes,
  });
}

/** Emit a typed React module directly from Structured HIR (IR_VERSION). */
export function emitReact(authored: ComponentIR, options: EmitReactOptions = {}): string {
  return printFile(lowerReactFile(authored, options));
}

/** Emit the shared module that exports hoisted pure functions for React consumers. */
export function emitReactSharedPureFunctions(items: readonly SharedPureModuleItem[]): string {
  return printFile(emitSharedPureFunctionsModule(items));
}

/** Emit the module that declares one Context key or anatomy family of `authored`. */
export function emitReactDeclaration(authored: ComponentIR, declaration: string): string {
  return printFile(emitSharedModule(authored, declaration, reactDeclarations, '.ts'));
}

/** Emit a typed React module alongside its Source Map v3 and authored origin table. */
export function emitReactWithSourceMap(
  authored: ComponentIR,
  options: EmitReactSourceMapOptions = {}
): EmittedArtifact {
  return printFileWithSourceMap(lowerReactFile(authored, options), {
    file: options.file,
    sources: options.sources,
  });
}
