import type ts from 'typescript';
import { lower } from '../../middle/pipeline.ts';
import type { ResolvedSegment } from '../../middle/segments.ts';
import { TARGETS } from '../../middle/target.ts';
import type { ComponentBody, ComponentIR, SourceSpan } from '../component-ir.ts';
import type { EsmExternBindings } from '../extern-bindings.ts';
import { reject } from '../validation/diagnostic.ts';
import { TsProgram } from './program.ts';
import { TsUnit, type TsHost } from './unit.ts';

/** A host whose only lowering is the resolved segments. */
export interface SegmentTarget {
  readonly host: TsHost;
  /** Named in a refusal, as in "The Vue 3 target does not lower …". */
  readonly name: string;
  /** Why this host cannot print a body that segment printers otherwise cover. */
  readonly uncovered?: (ir: ComponentBody) => string | undefined;
  /** Everything one component body declares, in reading order. */
  readonly print: (program: TsProgram, segments: ReadonlyMap<string, ResolvedSegment>) => ts.Statement[];
}

export function refuseLowering(target: string, ir: ComponentBody, what: string, source: SourceSpan = ir.source): never {
  return reject('host-lowering', source, `The ${target} target does not lower ${JSON.stringify(ir.name)} yet: ${what}.`, [ir.id]);
}

/**
 * Print an ordinary TypeScript module for a host that has no second lowering.
 * Every body it covers is settled at compile time; one that is not is refused
 * with the reason. The refusal runs before anything else, so the reason is not
 * hidden behind an unbound extern.
 */
export function emitSegmentModule(authored: ComponentIR, target: SegmentTarget, bindings: EsmExternBindings | undefined): string {
  const lowered = lower(authored, TARGETS[target.host.target], {
    forms: ['structured-bodies', 'inline-expressions', 'resolved-segments'],
  });
  const { ir, reached } = lowered;
  const bodies = [ir, ...ir.components];
  const resolved = new Map<string, Map<string, ResolvedSegment>>();
  for (const body of bodies) {
    const reason = body.tasks.length ? 'it declares a task'
      : body.consumes.length || body.provides.length ? 'it uses Context'
      : body.created.length ? 'it runs an action when it is created'
      : target.uncovered?.(body);
    if (reason !== undefined) refuseLowering(target.name, body, reason);
    const entries = new Map<string, ResolvedSegment>();
    for (const [fn, segment] of lowered.segments.get(body.id) ?? []) {
      if (segment.kind === 'blocked') refuseLowering(target.name, body, segment.reason, segment.source);
      entries.set(fn, segment.segment);
    }
    resolved.set(body.id, entries);
  }
  const unit = new TsUnit(ir, reached, bindings, target.host);
  const programs = bodies.map(body => new TsProgram(unit, body, lowered.facts.get(body.id)!, lowered.behaviors.get(body.id)));
  return unit.print(programs.flatMap(program => target.print(program, resolved.get(program.ir.id)!)));
}
