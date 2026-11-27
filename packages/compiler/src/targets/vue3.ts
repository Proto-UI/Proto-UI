import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { Vue3ExternBindings } from './extern-bindings.ts';
import { validateComponent } from './validate.ts';
import { emitBehavior } from './vue3/behavior.ts';
import { component, dispatchers, taskViews } from './vue3/component.ts';
import { Vue3Program } from './vue3/program.ts';
import { fieldStorage, inputReader, publicSurface } from './vue3/surface.ts';
import { Vue3Unit } from './vue3/unit.ts';

/** Print an ordinary TypeScript Vue 3 module from checked component and behavior IR. */
export function emitVue3(
  ir: ComponentIR,
  options: { readonly bindings?: Vue3ExternBindings } = {}
): string {
  const reached = validateComponent(ir);
  const unit = new Vue3Unit(ir, reached, options.bindings);
  const programs = [ir, ...ir.components].map((body) => new Vue3Program(unit, body));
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

export type { Vue3ExternBindings } from './extern-bindings.ts';
