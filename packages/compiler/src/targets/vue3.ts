import type { ComponentIR } from '../ir.ts';
import type { EmitVueOptions } from '../emit/vue.ts';
import { emitVue } from './vue.ts';
import { vue3LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 3 components from Structured HIR v6. */
export function emitVue3(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVue(authored, vue3LocalBinding, options);
}
