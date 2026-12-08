import type { ComponentIR } from '../ir.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 3 components from Structured HIR v6. */
export function emitVue3(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVueModule(authored, 'vue3', options);
}
