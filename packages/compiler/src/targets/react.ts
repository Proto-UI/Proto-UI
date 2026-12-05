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
import { call, f } from './typescript/ast.ts';
import { REACT, channels } from './react/tables.ts';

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
  const earlier = supportsEarlierReact(options.minimumReact);
  const lowered = lower(authored, TARGETS.react, {
    reference: options.reference,
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  checkReactChildTopology(ir);
  for (const body of [ir, ...ir.components]) requireOwnedRootInput('React', body, ir);
  const unit = new TsUnit(ir, reached, options.bindings, REACT, options.trustedHostTypes);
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
  // React DOM releases before 19.2 need more than React's own hooks to retire an
  // instance. The module installs that support once, before any component renders.
  const install =
    earlier && VERSIONED.some((name) => unit.uses(name))
      ? [f.createExpressionStatement(call(unit.use('supportEarlierReact')))]
      : [];
  return unit.print([...install, ...contexts, ...declarations]);
}

/** The support hooks whose behavior differs before React 19.2. */
const VERSIONED = [
  'usePublishedInputs',
  'useProvidedContext',
  'useRetainedInputs',
  'useRetainedHandle',
  'useRetainedView',
  'useTaskLifetime',
];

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
