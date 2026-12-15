import type { ComponentIR } from '../ir.ts';
import type { EmitVueOptions } from '../emit/vue.ts';
import { emitVue } from './vue.ts';
import { vue2LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions };

/** Emit an ordinary TypeScript module of Vue 2.6 Options API components from Structured HIR v6. */
export function emitVue2(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVue(authored, vue2LocalBinding, options);
}
