import type { ComponentIR } from './component-ir.ts';
import { emitSegmentModule, type TsEmitterOptions } from './typescript/module.ts';
import { VUE2 } from './vue2/component.ts';

/** Print an ordinary TypeScript module of Vue 2.6 components in the Options API from resolved segments. */
export function emitVue2(authored: ComponentIR, options: TsEmitterOptions = {}): string {
  return emitSegmentModule(authored, VUE2, options);
}
