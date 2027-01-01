import type { VueApi } from '../hosts/vue.ts';
import type { SharedPureModuleItem } from '../shared-functions.ts';
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitSharedModule } from '../emit/typescript-local/module-declarations.ts';
import { emitSharedPureFunctionsModule } from '../emit/typescript-local/shared-pure.ts';
import type { TsEmitOptions } from '../emit/typescript-extern.ts';
import { validateVueProps } from './host-props.ts';
import type { EmitWarningOptions } from './validate.ts';

export type EmitVueOptions = TsEmitOptions & EmitWarningOptions;
export type EmitVueSourceMapOptions = EmitVueOptions & SourceMapEmitOptions;

const VUE_RESERVED_GLOBALS = ['Error', 'RangeError', 'Boolean', 'globalThis'];

function lowerVueFile(authored: ComponentIR, host: VueApi, options: EmitVueOptions) {
  const unit = analyzeComponent(authored, host.target, options.onWarning);
  return lowerLocalModule(unit, host, {
    validate: (body, analysis) => validateVueProps(body, analysis, host),
    localName: options.componentName,
    bindings: options.bindings,
    shared: options.shared,
    sharedFunctions: options.sharedFunctions,
    styleTokens: options.styleTokens,
    trustedHostTypes: options.trustedHostTypes,
    reservedGlobals: VUE_RESERVED_GLOBALS,
  });
}

export function emitVue(authored: ComponentIR, host: VueApi, options: EmitVueOptions): string {
  return printFile(lowerVueFile(authored, host, options));
}

/** Emit the shared module that exports hoisted pure functions for Vue consumers. */
export function emitVueSharedPureFunctions(items: readonly SharedPureModuleItem[]): string {
  return printFile(emitSharedPureFunctionsModule(items, VUE_RESERVED_GLOBALS));
}

export function emitVueDeclaration(
  authored: ComponentIR,
  host: VueApi,
  declaration: string
): string {
  return printFile(
    emitSharedModule(authored, declaration, host.declarations, '.ts', VUE_RESERVED_GLOBALS)
  );
}

export function emitVueWithSourceMap(
  authored: ComponentIR,
  host: VueApi,
  options: EmitVueSourceMapOptions
): EmittedArtifact {
  return printFileWithSourceMap(lowerVueFile(authored, host, options), {
    file: options.file,
    sources: options.sources,
  });
}
