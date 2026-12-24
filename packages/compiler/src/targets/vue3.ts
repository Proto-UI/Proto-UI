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
import { vue3LocalBinding } from '../hosts/vue.ts';

export type { EmitVueOptions, EmitVueSourceMapOptions };

/** Emit an ordinary TypeScript module of Vue 3 components from Structured HIR (IR_VERSION). */
export function emitVue3(authored: ComponentIR, options: EmitVueOptions = {}): string {
  return emitVue(authored, vue3LocalBinding, options);
}

/** Emit the shared module that exports hoisted pure functions for Vue3 consumers. */
export function emitVue3SharedPureFunctions(items: readonly SharedPureModuleItem[]): string {
  return emitVueSharedPureFunctions(items);
}

/** Emit the module that declares one Context key or anatomy family of `authored`. */
export function emitVue3Declaration(authored: ComponentIR, declaration: string): string {
  return emitVueDeclaration(authored, vue3LocalBinding, declaration);
}

/** Emit a Vue 3 TypeScript module alongside its Source Map v3 and authored origin table. */
export function emitVue3WithSourceMap(
  authored: ComponentIR,
  options: EmitVueSourceMapOptions = {}
): EmittedArtifact {
  return emitVueWithSourceMap(authored, vue3LocalBinding, options);
}
