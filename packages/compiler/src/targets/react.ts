import type { ComponentIR } from './component-ir.ts';
import type { TsEmitterOptions } from './typescript/module.ts';
import { lower } from '../middle/pipeline.ts';
import { TARGETS } from '../middle/target.ts';
import { emitBehavior } from './typescript/block-behavior.ts';
import { checkReactChildTopology } from './react/child-topology.ts';
import { component, dispatchers, taskViews } from './react/component.ts';
import { hostActions, hostComponent, hostStorage, planHost } from './react/host-state.ts';
import { nativeTaskDeclarations } from './typescript/native-tasks.ts';
import { requireOwnedRootInput } from './typescript/events.ts';
import { TsProgram } from './typescript/program.ts';
import { fieldStorage, inputReader, publicSurface } from './react/surface.ts';
import { TsUnit } from './typescript/unit.ts';
import { REACT, REACT_FROM_18_3, channels } from './react/tables.ts';

/** Print an ordinary TypeScript React module from checked component and behavior IR. */
export function emitReact(
  authored: ComponentIR,
  options: TsEmitterOptions & {
    /** Run no pass. Differential tests compare this output with the optimized one. */
    readonly reference?: boolean;
    /** The earliest React release the module runs on, such as `"19.2"`. The default
     * is the support library's whole peer range, from React 18.3. */
    readonly minimumReact?: string;
  } = {}
): string {
  const lowered = lower(authored, TARGETS.react, {
    reference: options.reference,
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  checkReactChildTopology(ir);
  for (const body of [ir, ...ir.components]) requireOwnedRootInput('React', body, ir);
  const host = supportsEarlierReact(options.minimumReact) ? REACT_FROM_18_3 : REACT;
  const unit = new TsUnit(ir, reached, options.bindings, host, options.trustedHostTypes);
  const programs = [ir, ...ir.components].map(
    (body) =>
      new TsProgram(
        unit,
        body,
        lowered.facts.get(body.id)!,
        lowered.behaviors.get(body.id),
        lowered.reentry.get(body.id),
        lowered.observers.get(body.id)!
      )
  );
  const contexts = channels(unit);
  const hosts = new Map(
    programs.map((program) => [program, planHost(program, lowered.segments.get(program.ir.id))])
  );
  for (const [program, host] of hosts) program.host = host !== undefined;
  const declarations = programs.flatMap((program) => {
    // An inline behavior prints at its uses and needs no declaration.
    const printed = Array.from(program.functions.values()).filter((fn) => !fn.inline);
    const host = hosts.get(program);
    if (host) {
      // Every action is an entry or was resolved into one, so values and task steps remain.
      return [
        ...publicSurface(program),
        ...inputReader(program),
        ...hostStorage(host),
        ...nativeTaskDeclarations(program),
        ...printed
          .filter((fn) => fn.fn.phase !== 'action' && fn.fn.phase !== 'task')
          .map((fn) => emitBehavior(program, fn)),
        ...hostActions(host),
        ...hostComponent(host),
      ];
    }
    return [
      ...publicSurface(program),
      ...inputReader(program),
      ...fieldStorage(program),
      ...taskViews(program),
      ...printed.flatMap((fn) =>
        fn.taskBlocks
          ? fn.blocks.map((block) => emitBehavior(program, fn, block))
          : [emitBehavior(program, fn)]
      ),
      ...dispatchers(program),
      ...component(program),
    ];
  });
  return unit.print([...contexts, ...declarations]);
}

function supportsEarlierReact(minimum: string | undefined): boolean {
  if (minimum === undefined) return true;
  const match = /^(\d+)\.(\d+)$/.exec(minimum);
  if (!match)
    throw new TypeError(
      `minimumReact must be a major.minor release such as "19.2", not ${JSON.stringify(minimum)}.`
    );
  const [major, minor] = [Number(match[1]), Number(match[2])];
  if (major < 18 || (major === 18 && minor < 3))
    throw new RangeError(
      `minimumReact ${minimum} is before React 18.3, the earliest supported release.`
    );
  return major < 19 || (major === 19 && minor < 2);
}

export type { ReactExternBindings } from './extern-bindings.ts';
