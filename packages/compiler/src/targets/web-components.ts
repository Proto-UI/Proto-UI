import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { WebComponentsExternBindings } from './extern-bindings.ts';
import { validateComponent } from './validate.ts';
import { emitBehavior } from './web-components/behavior.ts';
import { component, dispatchers, taskViews } from './web-components/component.ts';
import { WcProgram } from './web-components/program.ts';
import { fieldStorage, inputReader, publicSurface } from './web-components/surface.ts';
import { WcUnit } from './web-components/unit.ts';

/** Print an ordinary TypeScript Web Components module from checked component and behavior IR. */
export function emitWebComponent(
  ir: ComponentIR,
  options: { readonly bindings?: WebComponentsExternBindings } = {}
): string {
  const reached = validateComponent(ir);
  const unit = new WcUnit(ir, reached, options.bindings);
  const programs = [ir, ...ir.components].map((body) => new WcProgram(unit, body));
  const channels = unit.channels();
  const declarations = programs.flatMap((program) => [
    ...publicSurface(program),
    ...inputReader(program),
    ...fieldStorage(program),
    ...taskViews(program),
    ...Array.from(program.functions.values()).flatMap((fn) =>
      fn.taskBlocks
        ? fn.blocks.map((block) => emitBehavior(program, fn, block))
        : [emitBehavior(program, fn)]
    ),
    ...dispatchers(program),
    ...component(program),
  ]);
  const constants = unit.constants();
  const externs = unit.externResults();
  const data = unit.data.declarations();
  const source = ts.factory.createSourceFile(
    [...unit.imports(), ...data, ...externs, ...constants, ...channels, ...declarations],
    ts.factory.createToken(ts.SyntaxKind.EndOfFileToken),
    ts.NodeFlags.None
  );
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(source);
}

export type { WebComponentsExternBindings } from './extern-bindings.ts';
