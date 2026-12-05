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
  /** 这些入口在执行期间可能调用宿主，必须为后续动作建立延迟队列。 */
  readonly mayReenter: ReadonlySet<string>;
  /** 任一入口或可达任务的恢复需要调度器。 */
  readonly needsQueue: boolean;
}

/** 宿主复合值可能通过 getter 提供成员。读取其快照本身即可调用宿主。 */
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
  // LiveInputs 在每个入口读取整个快照。固定模式校验也可能同步调用宿主的错误报告器。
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
