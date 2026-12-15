import type { ComponentIR } from '../ir.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';

import { analyzeComponent } from '../middle.ts';
import { checkSignalEventCollisions } from '../emit/ts-common.ts';
import { lowerLocalModule, supportsLocalModule } from '../emit/typescript-local.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { validateVueProps, vueProp } from './host-props.ts';
import { vue3LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 3 components from Structured HIR v6. */
export function emitVue3(authored: ComponentIR, options: EmitVueOptions = {}): string {
  const unit = analyzeComponent(authored, 'vue3');
  if (supportsLocalModule(unit)) {
    const props = validateVueProps(unit.ir.props, 'vue3');
    checkSignalEventCollisions('vue3', unit.ir.signals, props, vueProp);
  }
  const native = lowerLocalModule(unit, vue3LocalBinding, {
    localName: options.componentName,
    bindings: options.bindings,
    trustedHostTypes: options.trustedHostTypes,
  });
  return native ? printFile(native) : emitVueModule(unit, 'vue3', options);
}
