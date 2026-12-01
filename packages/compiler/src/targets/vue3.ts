import type { ComponentIR } from './component-ir.ts';
import type { EsmExternBindings } from './extern-bindings.ts';
import { emitSegmentModule } from './typescript/module.ts';
import { VUE3 } from './vue3/component.ts';

/** Print an ordinary TypeScript module of Vue 3 components from resolved segments. */
export function emitVue3(authored: ComponentIR, options: { readonly bindings?: EsmExternBindings } = {}): string {
  return emitSegmentModule(authored, VUE3, options.bindings);
}
