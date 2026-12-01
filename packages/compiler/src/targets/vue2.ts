import type { ComponentIR } from './component-ir.ts';
import type { EsmExternBindings } from './extern-bindings.ts';
import { emitSegmentModule } from './typescript/module.ts';
import { VUE2 } from './vue2/component.ts';

/** Print an ordinary TypeScript module of Vue 2.6 components in the Options API from resolved segments. */
export function emitVue2(authored: ComponentIR, options: { readonly bindings?: EsmExternBindings } = {}): string {
  return emitSegmentModule(authored, VUE2, options.bindings);
}
