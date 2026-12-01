import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { EsmExternBindings } from './extern-bindings.ts';
import { lower } from '../middle/pipeline.ts';
import { TARGETS } from '../middle/target.ts';
import { TsProgram } from './typescript/program.ts';
import { TsUnit } from './typescript/unit.ts';
import { VUE3, planVue, printVue, requireCovered } from './vue3/component.ts';

/**
 * Print an ordinary TypeScript module of Vue 3 components. A body prints from
 * its resolved segments; one this target does not cover yet is refused with the
 * reason, because Vue has no second lowering to fall back on.
 */
export function emitVue3(authored: ComponentIR, options: { readonly bindings?: EsmExternBindings } = {}): string {
  const lowered = lower(authored, TARGETS.vue3, {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  for (const body of [ir, ...ir.components]) requireCovered(body);
  const unit = new TsUnit(ir, reached, options.bindings, VUE3);
  const programs = [ir, ...ir.components].map(body => new TsProgram(unit, body, lowered.facts.get(body.id)!, lowered.behaviors.get(body.id)));
  const declarations = programs.flatMap(program => printVue(planVue(program, lowered.segments.get(program.ir.id))));
  const constants = unit.constants();
  const externs = unit.externResults();
  const data = unit.data.declarations();
  const source = ts.factory.createSourceFile(
    [...unit.imports(), ...data, ...externs, ...constants, ...declarations],
    ts.factory.createToken(ts.SyntaxKind.EndOfFileToken),
    ts.NodeFlags.None
  );
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(source);
}
