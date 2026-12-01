import type { ComponentIR } from './component-ir.ts';
import type { EsmExternBindings } from './extern-bindings.ts';
import { emitSegmentModule } from './typescript/module.ts';
import { webComponents } from './web-components/component.ts';

/**
 * Print an ordinary TypeScript module of custom element classes from resolved
 * segments. The consumer registers each class under the tag it chooses.
 */
export function emitWebComponents(authored: ComponentIR, options: { readonly bindings?: EsmExternBindings } = {}): string {
  return emitSegmentModule(authored, webComponents(), options.bindings);
}
