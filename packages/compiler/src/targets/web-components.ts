/** Web Components (Custom Elements) target entrypoint. */
import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact, SourceMapEmitOptions } from '../sourcemap.ts';
import { analyzeComponent } from '../middle.ts';
import { NameAllocator } from '../emit/names.ts';
import type { TsEmitOptions } from '../emit/typescript-extern.ts';
import { printFile, printFileWithSourceMap } from '../emit/typescript-ast.ts';
import { localModuleBlocker, lowerLocalModule } from '../emit/typescript-local.ts';
import { reject } from './validate.ts';
import {
  WEB_COMPONENTS_ADMITTED_CAPABILITIES,
  WEB_COMPONENT_GLOBALS,
  nativeButtonModule,
  supportsWebComponentsLocal,
  validateWebComponentsSurface,
  webComponentsLocalBinding,
} from '../hosts/web-components.ts';

export type WebComponentsEmitOptions = TsEmitOptions;
export type WebComponentsSourceMapOptions = WebComponentsEmitOptions & SourceMapEmitOptions;

function lowerWebComponentsFile(authored: ComponentIR, options: WebComponentsEmitOptions) {
  const unit = analyzeComponent(authored, 'web-components');
  const localButton = nativeButtonModule(unit, options.componentName);
  if (localButton) return localButton;
  if (!supportsWebComponentsLocal(unit)) {
    reject(
      'host-lowering',
      authored.source,
      `The web-components target has no legacy fallback for this component (${localModuleBlocker(unit) ?? 'unsupported component'}).`
    );
  }
  const publicName = options.componentName ?? authored.name;
  // The class is named before the host binds, so reserve the shell's globals first.
  const names = new NameAllocator();
  for (const name of WEB_COMPONENT_GLOBALS) names.take(name);
  const native = lowerLocalModule(unit, webComponentsLocalBinding, {
    publicName,
    localName: names.take(publicName),
    bindings: options.bindings,
    trustedHostTypes: options.trustedHostTypes,
    keyedChildren: true,
    dynamicChildKeys: true,
    localOnlyContextKeys: true,
    elementActivate: true,
    sharedControlledLocals: true,
    anatomy: true,
    slotRoot: true,
    capabilities: WEB_COMPONENTS_ADMITTED_CAPABILITIES,
    validate: (ir, analysis) => validateWebComponentsSurface(ir, analysis.reservedProps),
  });
  if (!native) {
    reject(
      'host-lowering',
      authored.source,
      `The web-components target has no legacy fallback for this component (${localModuleBlocker(unit) ?? 'unsupported component'}).`
    );
  }
  return native;
}

/** Emit a typed Custom Elements module directly from Structured HIR (IR_VERSION). */
export function emitWebComponents(
  authored: ComponentIR,
  options: WebComponentsEmitOptions = {}
): string {
  return printFile(lowerWebComponentsFile(authored, options));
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
