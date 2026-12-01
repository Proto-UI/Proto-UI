import ts from 'typescript';
import type { ComponentIR } from './component-ir.ts';
import type { ReactExternBindings } from './extern-bindings.ts';
import { lower } from '../middle/pipeline.ts';
import { TARGETS } from '../middle/target.ts';
import { emitBehavior } from './react/behavior.ts';
import { checkReactChildTopology } from './react/child-topology.ts';
import { component, dispatchers, taskViews } from './react/component.ts';
import { hostActions, hostComponent, hostStorage, planHost } from './react/host-state.ts';
import { TsProgram } from './typescript/program.ts';
import { fieldStorage, inputReader, publicSurface } from './react/surface.ts';
import { TsUnit } from './typescript/unit.ts';
import { REACT, channels } from './react/tables.ts';

/** Print an ordinary TypeScript React module from checked component and behavior IR. */
export function emitReact(
  authored: ComponentIR,
  options: {
    readonly bindings?: ReactExternBindings;
    /** Run no pass. Differential tests compare this output with the optimized one. */
    readonly reference?: boolean;
  } = {}
): string {
  const lowered = lower(authored, TARGETS.react, {
    reference: options.reference,
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  checkReactChildTopology(ir);
  const unit = new TsUnit(ir, reached, options.bindings, REACT);
  const programs = [ir, ...ir.components].map(body => new TsProgram(unit, body, lowered.facts.get(body.id)!, lowered.behaviors.get(body.id)));
  const contexts = channels(unit);
  const hosts = new Map(programs.map(program => [program, planHost(program, lowered.segments.get(program.ir.id))]));
  for (const [program, host] of hosts) program.host = host !== undefined;
  const declarations = programs.flatMap(program => {
    // An inline behavior prints at its uses and needs no declaration.
    const printed = Array.from(program.functions.values()).filter(fn => !fn.inline);
    const host = hosts.get(program);
    if (host) {
      // Every action is an entry or was resolved into one, so only values remain.
      return [
        ...publicSurface(program),
        ...inputReader(program),
        ...hostStorage(host),
        ...printed.filter(fn => fn.fn.phase !== 'action').map(fn => emitBehavior(program, fn)),
        ...hostActions(host),
        ...hostComponent(host),
      ];
    }
    return [
      ...publicSurface(program),
      ...inputReader(program),
      ...fieldStorage(program),
      ...taskViews(program),
      ...printed.flatMap(fn => fn.taskBlocks
        ? fn.blocks.map(block => emitBehavior(program, fn, block))
        : [emitBehavior(program, fn)]),
      ...dispatchers(program),
      ...component(program),
    ];
  });
  const constants = unit.constants();
  const externs = unit.externResults();
  const data = unit.data.declarations();
  const source = ts.factory.createSourceFile(
    [...unit.imports(), ...data, ...externs, ...constants, ...contexts, ...declarations],
    ts.factory.createToken(ts.SyntaxKind.EndOfFileToken),
    ts.NodeFlags.None
  );
  return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(source);
}

export type { ReactExternBindings } from './extern-bindings.ts';
