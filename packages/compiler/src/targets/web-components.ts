import type { ComponentIR } from './component-ir.ts';
import { emitSegmentModule, type TsEmitterOptions } from './typescript/module.ts';
import { webComponents } from './web-components/component.ts';

/**
 * Print an ordinary TypeScript module of custom element classes from resolved
 * segments. The consumer registers each class under the tag it chooses.
 */
export function emitWebComponents(authored: ComponentIR, options: TsEmitterOptions = {}): string {
  return emitSegmentModule(authored, webComponents(), options);
}
