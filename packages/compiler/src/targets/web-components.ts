/** Web Components (Custom Elements) target entrypoint. */
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import type { TsEmitOptions } from '../emit/ts-common.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { lowerLocalModule } from '../emit/typescript-local.ts';
import { emitWebComponentsModule } from '../emit/web-components.ts';
import { supportsWebComponentsLocal, webComponentsLocalBinding } from '../hosts/web-components.ts';

export type WebComponentsEmitOptions = TsEmitOptions;

/** Emit a typed Custom Elements module directly from Structured HIR v6. */
export function emitWebComponents(
  authored: ComponentIR,
  options: WebComponentsEmitOptions = {}
): string {
  const unit = analyzeComponent(authored, 'web-components');
  if (!supportsWebComponentsLocal(unit)) return emitWebComponentsModule(unit, options);
  const name = options.componentName ?? authored.name;
  const native = lowerLocalModule(unit, webComponentsLocalBinding, {
    publicName: name,
    // The class may not shadow the global its own lifecycle schedules with.
    ...(name === 'queueMicrotask' && { localName: `${name}Element` }),
    bindings: options.bindings,
    trustedHostTypes: options.trustedHostTypes,
  });
  if (!native) throw new TypeError('The admitted local Web Components module was not lowered.');
  return printFile(native);
}
