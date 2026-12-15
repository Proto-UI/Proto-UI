import type { ComponentIR } from '../ir.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';

import { analyzeComponent } from '../middle.ts';
import { lowerLocalModule, supportsLocalModule } from '../emit/typescript-local.ts';
import { printFile } from '../emit/typescript-ast.ts';
import { validateVueProps } from './host-props.ts';
import { vue2LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 2.6 Options API components from Structured HIR v6. */
export function emitVue2(authored: ComponentIR, options: EmitVueOptions = {}): string {
  const unit = analyzeComponent(authored, 'vue2');
  if (supportsLocalModule(unit)) validateVueProps(unit.ir.props, 'vue2');
  const native = lowerLocalModule(unit, vue2LocalBinding, {
    localName: options.componentName,
    bindings: options.bindings,
    trustedHostTypes: options.trustedHostTypes,
  });
  return native ? printFile(native) : emitVueModule(unit, 'vue2', options);
}
