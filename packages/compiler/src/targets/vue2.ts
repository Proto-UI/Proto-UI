import type { ComponentIR } from '../ir.ts';
import { emitVueModule, type EmitVueOptions } from '../emit/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 2.6 Options API components from Structured HIR v6. */
export function emitVue2(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVueModule(authored, 'vue2', options);
}
