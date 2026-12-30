/** Web Components (Custom Elements) target entrypoint. */
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { NameAllocator } from '../emit/names.ts';
import type { TsEmitOptions } from '../emit/typescript-extern.ts';
import type { SharedPureModuleItem } from '../shared-functions.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitSharedModule } from '../emit/typescript-local/module-declarations.ts';
import { emitSharedPureFunctionsModule } from '../emit/typescript-local/shared-pure.ts';
import { reject, type EmitWarningOptions } from './validate.ts';
import {
  WEB_COMPONENT_GLOBALS,
  nativeButtonLocalBinding,
  validateWebComponentsSurface,
  webComponentsBlocker,
  webComponentsDeclarations,
  webComponentsLocalBinding,
} from '../hosts/web-components.ts';

export type WebComponentsEmitOptions = TsEmitOptions & EmitWarningOptions;
export type WebComponentsSourceMapOptions = WebComponentsEmitOptions & SourceMapEmitOptions;

function lowerWebComponentsFile(authored: ComponentIR, options: WebComponentsEmitOptions) {
  const unit = analyzeComponent(authored, 'web-components', options.onWarning);
  const spec = nativeButtonLocalBinding(unit);
  if (spec)
    return lowerLocalModule(unit, spec.bind, {
      ...(options.componentName === undefined ? {} : { publicName: options.componentName }),
      localName: spec.localName,
      sharedFunctions: options.sharedFunctions,
      styleTokens: options.styleTokens,
    });
  const blocker = webComponentsBlocker(unit);
  if (blocker)
    reject(
      'host-lowering',
      authored.source,
      `The web-components target does not lower this component yet: ${blocker}.`,
      [authored.id]
    );
  const publicName = options.componentName ?? authored.name;
  // The class is named before the host binds, so reserve the shell's globals first.
  const names = new NameAllocator();
  for (const name of WEB_COMPONENT_GLOBALS) names.take(name);
  return lowerLocalModule(unit, webComponentsLocalBinding, {
    publicName,
    localName: names.take(publicName),
    bindings: options.bindings,
    shared: options.shared,
    sharedFunctions: options.sharedFunctions,
    styleTokens: options.styleTokens,
    trustedHostTypes: options.trustedHostTypes,
    validate: (ir, analysis) =>
      validateWebComponentsSurface(
        ir,
        analysis.reservedProps,
        options.styleTokens === 'attribute'
      ),
  });
}

/** Emit a typed Custom Elements module directly from Structured HIR (IR_VERSION). */
export function emitWebComponents(
  authored: ComponentIR,
  options: WebComponentsEmitOptions = {}
): string {
  return printFile(lowerWebComponentsFile(authored, options));
}

/** Emit the shared module that exports hoisted pure functions for Web Components consumers. */
export function emitWebComponentsSharedPureFunctions(
  items: readonly SharedPureModuleItem[]
): string {
  return printFile(emitSharedPureFunctionsModule(items, WEB_COMPONENT_GLOBALS));
}

/** Emit the module that declares one Context key or anatomy family of `authored`. */
export function emitWebComponentsDeclaration(authored: ComponentIR, declaration: string): string {
  return printFile(
    emitSharedModule(authored, declaration, webComponentsDeclarations, '.ts', WEB_COMPONENT_GLOBALS)
  );
}

/** Emit a Custom Elements module alongside its Source Map v3 and authored origin table. */
export function emitWebComponentsWithSourceMap(
  authored: ComponentIR,
  options: WebComponentsSourceMapOptions = {}
): EmittedArtifact {
  return printFileWithSourceMap(lowerWebComponentsFile(authored, options), {
    file: options.file,
    sources: options.sources,
  });
}
