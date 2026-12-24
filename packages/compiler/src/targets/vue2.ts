import type { ComponentIR } from '../ir.ts';
import type { EmittedArtifact } from '../sourcemap.ts';
import type { SharedPureModuleItem } from '../shared-functions.ts';
import {
  emitVue,
  emitVueDeclaration,
  emitVueSharedPureFunctions,
  emitVueWithSourceMap,
  type EmitVueOptions,
  type EmitVueSourceMapOptions,
} from './vue.ts';
import { vue2LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions, EmitVueSourceMapOptions };

/** Emit an ordinary TypeScript module of Vue 2.6 Options API components from Structured HIR (IR_VERSION). */
export function emitVue2(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVue(authored, vue2LocalBinding, options);
}

/** Emit the shared module that exports hoisted pure functions for Vue2 consumers. */
export function emitVue2SharedPureFunctions(items: readonly SharedPureModuleItem[]): string {
  return emitVueSharedPureFunctions(items);
}

/** Emit the module that declares one Context key or anatomy family of `authored`. */
export function emitVue2Declaration(authored: ComponentIR, declaration: string): string {
  return emitVueDeclaration(authored, vue2LocalBinding, declaration);
}

/** Emit a Vue 2 TypeScript module alongside its Source Map v3 and authored origin table. */
export function emitVue2WithSourceMap(
  authored: ComponentIR,
  options: EmitVueSourceMapOptions = {}
): EmittedArtifact {
  return emitVueWithSourceMap(authored, vue2LocalBinding, options);
}
