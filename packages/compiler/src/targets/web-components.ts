import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { EsmExternBindings } from './extern-bindings.ts';
import { lower } from '../middle/pipeline.ts';
import { TARGETS } from '../middle/target.ts';
import { TsProgram } from './typescript/program.ts';
import { TsUnit } from './typescript/unit.ts';
import { planElement, printElement, requireCovered, webComponentsHost } from './web-components/component.ts';

/**
 * Print an ordinary TypeScript module of custom element classes. The consumer
 * registers each class under the tag it chooses. A body this target does not
 * cover yet is refused with the reason.
 */
export function emitWebComponents(authored: ComponentIR, options: { readonly bindings?: EsmExternBindings } = {}): string {
  const lowered = lower(authored, TARGETS['web-components'], {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  for (const body of [ir, ...ir.components]) requireCovered(body);
  const unit = new TsUnit(ir, reached, options.bindings, webComponentsHost());
  const programs = [ir, ...ir.components].map(body => new TsProgram(unit, body, lowered.facts.get(body.id)!, lowered.behaviors.get(body.id)));
  const declarations = programs.flatMap(program => printElement(planElement(program, lowered.segments.get(program.ir.id))));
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
