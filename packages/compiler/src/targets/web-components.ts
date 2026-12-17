/** Web Components (Custom Elements) target entrypoint. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { NameAllocator } from '../emit/code-writer.ts';
import type { TsEmitOptions } from '../emit/ts-common.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { checkTaskExterns, moduleExports } from '../emit/typescript-extern.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitWebComponentsModule } from '../emit/web-components.ts';
import {
  WEB_COMPONENT_GLOBALS,
  nativeButtonModule,
  supportsWebComponentsLocal,
  validateWebComponentsSurface,
  webComponentsLocalBinding,
  webComponentsMissesOnlyExternTargets,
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
  if (!supportsWebComponentsLocal(unit)) {
    if (webComponentsMissesOnlyExternTargets(unit)) {
      const claim = moduleExports(unit);
      const publicName = options.componentName ?? unit.ir.name;
      claim(publicName, unit.ir.id, unit.ir.source);
      if (unit.ir.projections.length)
        claim(`${publicName}Projection`, unit.ir.id, unit.ir.source);
      checkTaskExterns(unit, options.bindings, claim);
    }
    return emitWebComponentsModule(unit, options);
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
    validate: (ir, analysis) => validateWebComponentsSurface(ir, analysis.reservedProps),
  });
  if (!native) throw new TypeError('The admitted local Web Components module was not lowered.');
  return printFile(native);
}
