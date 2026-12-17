import type { VueApi } from '../hosts/vue.ts';
import type { ComponentIR } from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { checkTaskExterns, moduleExports } from '../emit/typescript-extern.ts';
import { lowerLocalModule, missesOnlyExternTargets } from '../emit/typescript-local.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';
import { validateVueProps } from './host-props.ts';

export function emitVue(authored: ComponentIR, host: VueApi, options: EmitVueOptions): string {
  const unit = analyzeComponent(authored, host.target);
  const native = lowerLocalModule(unit, host, {
    validate: (body, analysis) => validateVueProps(body, analysis, host),
    localName: options.componentName,
    bindings: options.bindings,
    trustedHostTypes: options.trustedHostTypes,
    keyedChildren: true,
    slotRoot: true,
  });
  if (native) return printFile(native);
  if (missesOnlyExternTargets(unit)) {
    checkTaskExterns(unit, options.bindings, moduleExports(unit));
  }
  return emitVueModule(unit, host, options);
}
