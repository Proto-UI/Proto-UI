import type { ComponentIR } from '../ir.ts';
import { emitReactModule, type ReactEmitOptions } from '../emit/react.ts';

export { supportsEarlierReact } from '../emit/react.ts';

export type { ReactExternBindings } from './extern-bindings.ts';
export type EmitReactOptions = ReactEmitOptions;

/** Emit a typed React module directly from Structured HIR v6. */
export function emitReact(authored: ComponentIR, options: EmitReactOptions = {}): string {
  return emitReactModule(authored, options);
}
