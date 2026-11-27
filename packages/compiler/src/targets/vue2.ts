import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { Vue2ExternBindings } from './extern-bindings.ts';
import { validateComponent } from './validate.ts';
import { emitBehavior } from './vue2/behavior.ts';
import { component, dispatchers, taskViews } from './vue2/component.ts';
import { Vue2Program } from './vue2/program.ts';
import { fieldStorage, inputReader, publicSurface } from './vue2/surface.ts';
import { Vue2Unit } from './vue2/unit.ts';

/** Print an ordinary TypeScript Vue 2 module from checked component and behavior IR. */
export function emitVue2(
  ir: ComponentIR,
  options: { readonly bindings?: Vue2ExternBindings } = {}
): string {
  const reached = validateComponent(ir);
  const unit = new Vue2Unit(ir, reached, options.bindings);
  const programs = [ir, ...ir.components].map((body) => new Vue2Program(unit, body));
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

export type { Vue2ExternBindings } from './extern-bindings.ts';
