import {
  lookupDataType,
  type ComponentBody,
  type DataType,
  type ValueType,
} from '../targets/component-ir.ts';
import type { BodyFacts } from './analyze.ts';
import type { SegmentResolution, SegmentStatement } from './segments.ts';
import type { FrameworkModel } from './target.ts';

export interface ReentryFacts {
  /** Entries that may call into the host while running and must queue follow-up actions. */
  readonly mayReenter: ReadonlySet<string>;
  /** True when any entry or reachable task resumption requires the scheduler. */
  readonly needsQueue: boolean;
}

/** Composite host values may expose members via getters, so snapshotting them can invoke the host. */
function readsHostMembers(type: ValueType, types: readonly DataType[]): boolean {
  const declared = lookupDataType(types, type);
  const payload = declared?.kind === 'presence' ? declared.value : type;
  const data = lookupDataType(types, payload);
  return payload === 'tokens' || (data !== undefined && data.kind !== 'text-literal');
}

/** An external Context getter can raise input during operand evaluation, before publication. */
export function hostReadEntries(body: ComponentBody, facts: BodyFacts): ReadonlySet<string> {
  const entries = new Set<string>();
  if (body.anatomy?.edges.length) {
    for (const [id, fn] of facts.behaviors) if (fn.readsInputs) entries.add(id);
  }
  if (body.consumes.length) {
    const contexts = new Set(body.consumes.map(({ binding }) => binding.id));
    for (const [id, fn] of facts.behaviors) {
      if ([...fn.reads].some((field) => contexts.has(field))) entries.add(id);
    }
  }
  return entries;
}

export function analyzeReentry(
  body: ComponentBody,
  types: readonly DataType[],
  facts: BodyFacts,
  segments: ReadonlyMap<string, SegmentResolution>,
  host: FrameworkModel,
  hostReads = hostReadEntries(body, facts),
  observed: ReadonlySet<string> = new Set()
): ReentryFacts {
  const provided = new Set(body.provides.flatMap(({ fn }) => [...facts.behaviors.get(fn)!.reads]));
  // LiveInputs reads the full snapshot on every entry; fixed-mode validation can also call the host error reporter synchronously.
  const liveCallback =
    host.liveActionInputs &&
    body.props.some(
      (prop) => prop.controlMode === 'fixed-instance' || readsHostMembers(prop.type, types)
    );
  const publishes = (field: string) =>
    host.notification === 'synchronous' || provided.has(field) || observed.has(field);
  const canCallHost = (statement: SegmentStatement): boolean => {
    switch (statement.kind) {
      case 'emit':
      case 'post-commit':
        return true;
      case 'publish':
        return publishes(statement.target);
      case 'commit':
        return statement.fields.some(publishes);
      case 'if':
        return statement.then.some(canCallHost) || statement.else.some(canCallHost);
      case 'presence':
        return statement.present.some(canCallHost) || statement.omitted.some(canCallHost);
      case 'match':
        return statement.cases.some((arm) => arm.body.some(canCallHost));
      case 'let':
      case 'assign':
      case 'stage':
      case 'return':
      case 'fail':
        return false;
    }
  };
  const mayReenter = new Set<string>();
  for (const [fn, resolution] of segments) {
    if (
      resolution.kind === 'blocked' ||
      liveCallback ||
      hostReads.has(fn) ||
      resolution.segment.statements.some(canCallHost)
    ) {
      mayReenter.add(fn);
    }
  }
  const resumes = body.tasks.some(({ fn }) => facts.behaviors.has(fn));
  return { mayReenter, needsQueue: mayReenter.size > 0 || resumes };
}
