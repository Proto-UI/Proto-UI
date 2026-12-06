import type ts from 'typescript';
import { lower } from '../../middle/pipeline.ts';
import type { ResolvedSegment } from '../../middle/segments.ts';
import { TARGETS, eventName } from '../../middle/target.ts';
import type { ComponentBody, ComponentIR, SourceSpan } from '../component-ir.ts';
import type { EsmExternBindings } from '../extern-bindings.ts';
import { reject, unsupportedHostName } from '../validation/diagnostic.ts';
import { requireOwnedRootInput } from './events.ts';
import { nativeTaskCovers } from './native-tasks.ts';
import { TsProgram } from './program.ts';
import { TsUnit, type TsHost } from './unit.ts';

export interface TsEmitterOptions {
  readonly bindings?: EsmExternBindings;
  /** Trust host-declared input types while still validating Proto-specific value domains. */
  readonly trustedHostTypes?: boolean;
}

/** A host whose only lowering is the resolved segments. */
export interface SegmentTarget {
  readonly host: TsHost;
  /** Named in a refusal, as in "The Vue 3 target does not lower …". */
  readonly name: string;
  /** Host owns reached tasks and prints their checked resumable steps. */
  readonly nativeTasks?: boolean;
  /** The unit's Context keys in the host's own mechanism. A host without it prints no Context. */
  readonly contexts?: (unit: TsUnit) => ts.Statement[];
  /** Why this host cannot print a body that segment printers otherwise cover. */
  readonly uncovered?: (ir: ComponentBody) => string | undefined;
  /** Everything one component body declares, in reading order. */
  readonly print: (
    program: TsProgram,
    segments: ReadonlyMap<string, ResolvedSegment>,
    /** Publication cells of the body, each a list of field IDs. */
    cells: readonly (readonly string[])[]
  ) => ts.Statement[];
}

/** A signal's event name in the spelling this host's listeners use. */
export function hostEvent(program: TsProgram, signal: string): string {
  const { name } = program.ir.signals.find((candidate) => candidate.id === signal)!;
  return eventName(TARGETS[program.unit.host.target].framework.eventNames, name);
}

export function refuseLowering(
  target: string,
  ir: ComponentBody,
  what: string,
  source: SourceSpan = ir.source
): never {
  return reject(
    'host-lowering',
    source,
    `The ${target} target does not lower ${JSON.stringify(ir.name)} yet: ${what}.`,
    [ir.id]
  );
}

/**
 * Print an ordinary TypeScript module for a host that has no second lowering.
 * Every body it covers is settled at compile time; one that is not is refused
 * with the reason. The refusal runs before anything else, so the reason is not
 * hidden behind an unbound extern.
 */
export function emitSegmentModule(
  authored: ComponentIR,
  target: SegmentTarget,
  options: TsEmitterOptions
): string {
  const description = TARGETS[target.host.target];
  const lowered = lower(authored, description, {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  const bodies = [ir, ...ir.components];
  const resolved = new Map<string, Map<string, ResolvedSegment>>();
  for (const body of bodies) {
    const reason =
      body.tasks.length && !target.nativeTasks
        ? 'it declares a task'
        : (body.consumes.length || body.provides.length) && !target.contexts
          ? 'it uses Context'
          : target.uncovered?.(body);
    if (reason !== undefined) refuseLowering(target.name, body, reason);
    requireOwnedRootInput(target.name, body, ir);
    if (target.nativeTasks && body.tasks.length) {
      const facts = lowered.facts.get(body.id)!;
      for (const fn of body.behaviors) {
        if (fn.phase !== 'task') continue;
        const task = facts.behaviors.get(fn.binding.id);
        if (!task) continue;
        if (!nativeTaskCovers(fn, task))
          refuseLowering(
            target.name,
            body,
            'a task segment delivers effects or calls an action helper',
            fn.binding.source
          );
      }
    }
    // Two signals can share one event name once the host's spelling is applied.
    const events = new Map<string, string>();
    for (const signal of body.signals) {
      const event = eventName(description.framework.eventNames, signal.name);
      const other = events.get(event);
      if (other !== undefined) {
        unsupportedHostName(
          target.host.target,
          signal.name,
          signal.source,
          `Another signal already has the event name ${JSON.stringify(event)} on this host.`,
          [other, signal.id]
        );
      }
      events.set(event, signal.id);
    }
    const entries = new Map<string, ResolvedSegment>();
    for (const [fn, segment] of lowered.segments.get(body.id) ?? []) {
      if (
        segment.kind === 'blocked' ||
        (segment.kind === 'ordered-effects' && segment.taskEffects && !target.nativeTasks)
      )
        refuseLowering(target.name, body, segment.reason, segment.source);
      entries.set(fn, segment.segment);
    }
    resolved.set(body.id, entries);
  }
  const unit = new TsUnit(ir, reached, options.bindings, target.host, options.trustedHostTypes);
  const programs = bodies.map(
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
  return unit.print([
    ...(target.contexts?.(unit) ?? []),
    ...programs.flatMap((program) =>
      target.print(program, resolved.get(program.ir.id)!, lowered.cells.get(program.ir.id) ?? [])
    ),
  ]);
}
