import ts from 'typescript';
import { affectedObservers } from '../../middle/observers.ts';
import {
  arrow,
  block,
  call,
  constDecl,
  f,
  id,
  member,
  object,
  param,
  property,
  signature,
  str,
  type Names,
  typeRef,
} from './ast.ts';
import { hasInputs } from './surface.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';
import type { FieldWrite, SegmentHost } from './segments.ts';

export function observationsReadInputs(program: TsProgram, fields: ReadonlySet<string>): boolean {
  return affectedObservers(program.observation, [...fields]).some((observer) =>
    observer.watched.some((fn) => program.functions.get(fn)!.inputs)
  );
}

/** Emit before/after comparisons only for values this publication can change; callbacks queue on publish and run after all effects deliver. */
export function observePublication(
  program: TsProgram,
  fields: readonly string[],
  before: Environment,
  after: Environment,
  publish: ts.Statement[],
  dispatch: (fn: string) => ts.Expression,
  names: Names
): ts.Statement[] {
  const observers = affectedObservers(program.observation, fields);
  if (!observers.length) return publish;
  const snapshots: ts.Statement[] = [];
  const settled: ts.Statement[] = [];
  const changes = new Map<string, ts.Expression>();
  for (const { watched } of observers)
    for (const fn of watched) {
      if (changes.has(fn)) continue;
      const read = program.functions.get(fn)!;
      const prior = id(names.take(`previous_${read.fn.binding.name}`));
      snapshots.push(constDecl(prior.text, invoke(read, [], before)));
      const same = program.data.compare(read.fn.binding.type, prior, invoke(read, [], after), true);
      const changed = id(names.take(`changed_${read.fn.binding.name}`));
      settled.push(constDecl(changed.text, f.createLogicalNot(same)));
      changes.set(fn, changed);
    }
  for (const { watched, fn } of observers) {
    const changed = watched
      .map((key) => changes.get(key)!)
      .reduce((a, b) => f.createLogicalOr(a, b));
    settled.push(
      f.createIfStatement(
        changed,
        f.createExpressionStatement(call(program.use('observeCallback'), dispatch(fn)))
      )
    );
  }
  return [...snapshots, ...publish, ...settled];
}

export function committedView(
  program: TsProgram,
  host: Pick<SegmentHost, 'input' | 'field'>,
  inputs = id('$inputs')
): Environment {
  return {
    read(binding) {
      const prop = program.props.get(binding);
      if (prop)
        return member(
          program.unit.host.target === 'react' ? program.hostInputs(inputs) : inputs,
          prop.name
        );
      return host.input?.(binding, inputs) ?? host.field(binding);
    },
  };
}

/** Vue and custom elements snapshot provider values on demand; regular actions still read live from the original provider. */
export function observationSnapshot(
  program: TsProgram,
  inputs: ts.Expression,
  read: (binding: string) => ts.Expression
): ts.Expression {
  const values: ts.ObjectLiteralElementLike[] = [];
  for (const { binding, snapshotKey } of program.contexts.values()) {
    if (snapshotKey) values.push(property(snapshotKey, read(binding.id)));
  }
  if (!values.length) return inputs;
  return object([...(hasInputs(program) ? [f.createSpreadAssignment(inputs)] : []), ...values]);
}

export function observationSnapshotType(program: TsProgram): ts.TypeNode {
  const host = hasInputs(program);
  const fields = [...program.contexts.values()].flatMap(({ binding, snapshotKey }) =>
    snapshotKey ? [signature(snapshotKey, program.data.type(binding.type))] : []
  );
  if (program.unit.host.target === 'react' || !fields.length) return typeRef(program.inputsType);
  const context = f.createTypeLiteralNode(fields);
  return host ? f.createIntersectionTypeNode([typeRef(program.inputsType), context]) : context;
}

/** A host input commit publishes all dynamic controlled values first, then compares pure reads and dispatches observer actions. */
export function inputPublication(
  program: TsProgram,
  host: Pick<SegmentHost, 'input' | 'field' | 'publish' | 'write' | 'dispatch'>,
  lease: ts.Expression,
  published = program.observation.inputDependencies,
  effects: ts.Statement[] = []
): ts.ArrowFunction {
  const names = program.names.scope();
  function fromSnapshot(inputs: ts.Identifier): Environment {
    const current = committedView(program, host, inputs);
    return {
      read(binding) {
        const key = program.contexts.get(binding)?.snapshotKey;
        return key === undefined ? current.read(binding) : member(inputs, key);
      },
    };
  }
  const before = fromSnapshot(id('$before'));
  const after = fromSnapshot(id('$after'));
  const deps = [...published];
  const writes: FieldWrite[] = [];
  for (const pair of program.ir.controlled ?? []) {
    if (!pair.local || !published.includes(pair.prop)) continue;
    deps.push(pair.local);
    const input = after.read(pair.prop);
    const supplied = f.createStrictEquality(member(input, 'kind'), str('present'));
    writes.push({
      field: pair.local,
      value: f.createConditionalExpression(
        supplied,
        undefined,
        member(input, 'value'),
        undefined,
        host.field(pair.local)
      ),
    });
  }
  const single = ({ field, value }: FieldWrite) => {
    const next = id(names.take('accepted'));
    const same = program.data.compare(
      program.fields.get(field)!.type,
      host.field(field),
      next,
      true
    );
    return [
      constDecl(next.text, value),
      f.createIfStatement(f.createLogicalNot(same), block(host.write(field, next))),
    ];
  };
  const publish = host.publish?.(writes, single, names) ?? writes.flatMap(single);
  const work = observePublication(program, deps, before, after, publish, host.dispatch, names);
  const snapshot = observationSnapshotType(program);
  return arrow(
    [param('$before', snapshot), param('$after', snapshot)],
    call(
      program.use('observeCallback'),
      call(program.use('dispatchAction'), lease, arrow([], block([...work, ...effects])))
    )
  );
}
