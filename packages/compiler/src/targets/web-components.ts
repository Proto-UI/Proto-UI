/** Web Components (Custom Elements) target entrypoint. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { NameAllocator } from '../emit/code-writer.ts';
import type { TsEmitOptions } from '../emit/ts-common.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitWebComponentsModule } from '../emit/web-components.ts';
import {
  WEB_COMPONENTS_ADMITTED_CAPABILITIES,
  WEB_COMPONENT_GLOBALS,
  nativeButtonModule,
  supportsWebComponentsLocal,
  validateWebComponentsSurface,
  webComponentsLocalBinding,
} from '../hosts/web-components.ts';

export type WebComponentsEmitOptions = TsEmitOptions;

/** Emit a typed Custom Elements module directly from Structured HIR v6. */
export function emitWebComponents(
  authored: ComponentIR,
  options: WebComponentsEmitOptions = {}
): string {
  const unit = analyzeComponent(authored, 'web-components');
  const localButton = nativeButtonModule(unit, options.componentName);
  if (localButton) return printFile(localButton);
  if (!supportsWebComponentsLocal(unit)) return emitWebComponentsModule(unit, options);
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
    anatomy: true,
    capabilities: WEB_COMPONENTS_ADMITTED_CAPABILITIES,
    validate: (ir, analysis) => validateWebComponentsSurface(ir, analysis.reservedProps),
  });
  if (!native) throw new TypeError('The admitted local Web Components module was not lowered.');
  return printFile(native);
}
