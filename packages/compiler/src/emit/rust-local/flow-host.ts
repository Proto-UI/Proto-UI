/** Flow host bindings (storage writes, commits, signals, failures and tasks) for Rust body lowering. */
import { path, withRustOrigin, type Expr, type Stmt } from '../rust-ast.ts';
import { rCall, rIdent, rMethod, rPath } from '../rust-data.ts';
import { rustPartCommand } from '../rust-anatomy.ts';
import type { RustEnv } from '../rust-expr.ts';
import { rustFlow, type FlowMode, type RustFlowHost, type RustFlowTaskHost } from '../rust-flow.ts';
import type { BodyStorageContext } from './storage.ts';
import type { BodyObserverContext } from './observers.ts';

const orChanged = (changed: Expr, test: Expr): Stmt => ({
  kind: 'expr',
  expr: { kind: 'binary', op: '|=', left: changed, right: test },
});

export type BodyFlowContext = ReturnType<typeof createBodyFlowContext>;
export type BodyLoweringContext = BodyStorageContext & BodyObserverContext & BodyFlowContext;

export function createBodyFlowContext(input: BodyStorageContext & BodyObserverContext) {
  const {
    unit,
    body,
    info,
    host,
    places,
    pending,
    storage,
    orExprs,
    prepareObservers,
    reads,
    scoped,
    signalIds,
    x,
    types,
    facts,
    beh,
    behIdx,
    name,
    partRoles,
  } = input;
  const extIdx = new Map(unit.ir.externs.map((e, i) => [e.binding.id, i]));
  const taskIdx = new Map(body.tasks.map((t, i) => [t.fn, i]));
  const [open, close] = info.serialized ? host.delivery() : [[], []];
  const flowHost = (
    observed: ReadonlySet<string>,
    staged: ReadonlySet<string> = new Set(),
    taskHost?: RustFlowTaskHost
  ): RustFlowHost => ({
    write: (field, v) =>
      staged.has(field)
        ? rMethod(pending(field), 'write', [v])
        : host.storage.writeField(places.get(field)!.index, v),
    commit: (fields, effects) => {
      const changed = rPath('changed');
      const stagedObserved = fields.some((id) => staged.has(id) && observed.has(id));
      const out: Stmt[] = stagedObserved
        ? [{ kind: 'let', pat: rIdent('changed', true), init: { kind: 'bool', value: false } }]
        : [];
      const tests: Expr[] = [];
      for (const id of fields) {
        const p = places.get(id)!;
        const field = storage(id, 'self');
        if (staged.has(id)) {
          const next = rPath('next');
          out.push({
            kind: 'expr',
            expr: {
              kind: 'if',
              cond: {
                kind: 'let',
                pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent('next')] },
                expr: rMethod(pending(id), 'finish'),
              },
              then: {
                stmts: [
                  ...(observed.has(id)
                    ? [orChanged(changed, types.differs(p.type, field, next))]
                    : []),
                  { kind: 'expr', expr: { kind: 'binary', op: '=', left: field, right: next } },
                ],
              },
            },
          });
        } else if (observed.has(id)) {
          const test = types.differs(p.type, rPath(`__prev_${p.index}`), field);
          if (stagedObserved) out.push(orChanged(changed, test));
          else tests.push(test);
        }
      }
      const test = stagedObserved ? changed : tests.length ? orExprs(tests) : undefined;
      const obs = prepareObservers(fields);
      out.push(...obs.checks);
      const publish = (cond: Expr, stmts: Stmt[]): Stmt => ({
        kind: 'expr',
        expr: { kind: 'if', cond, then: { stmts } },
      });
      const hasGeometry = body.capabilities.some((c) => c.kind === 'geometry');
      const hasAxis = body.capabilities.some((c) => c.kind === 'axis');
      const hasTextControl = body.capabilities.some((c) => c.kind === 'text-control');
      const hasScroll = body.capabilities.some((c) => c.kind === 'scroll');
      const repaintStmts = (): Stmt[] => {
        const value = host.repaint(
          scoped,
          body.provides.some((p) => reads(p.fn).length > 0),
          hasGeometry,
          hasAxis,
          hasTextControl,
          hasScroll,
          body.capabilities.some((c) => c.kind === 'image-view' || c.kind === 'file-picker')
        );
        return Array.isArray(value) ? value : [value];
      };
      if (effects.length)
        return [
          ...out,
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, repaintStmts())] : []),
          ...effects,
          ...close,
        ];
      if (!obs.flags.length)
        return test ? [...out, publish(test, [...open, ...repaintStmts(), ...close])] : out;
      const any = orExprs([...(test ? [test] : []), ...obs.flags]);
      return [
        ...out,
        publish(any, [
          ...open,
          ...obs.schedule,
          ...(test ? [publish(test, repaintStmts())] : []),
          ...close,
        ]),
      ];
    },
    typeOf: (id) => places.get(id)?.type ?? body.signals.find((signal) => signal.id === id)!.type,
    emit: (signal, v) =>
      host.emit(
        rCall(`${name}Signal::${signalIds[body.signals.findIndex((s) => s.id === signal)]!}`, [v])
      ),
    startTask: host.startTask
      ? (fnId, args) =>
          host.startTask!(taskIdx.get(fnId)!, `__pui_task_${behIdx.get(fnId)!}_entry`, args)
      : undefined,
    cancelTask: host.cancelTask ? (fnId) => host.cancelTask!(taskIdx.get(fnId)!) : undefined,
    capEffect: host.capEffect,
    callPart: host.callPart
      ? (part, op, action, args, fresh, reply) => {
          const { target, params, value } = rustPartCommand(types, partRoles, part, op, action);
          const names = args.map(fresh);
          return [
            ...args.map(
              (arg, i): Stmt => ({ kind: 'let', pat: rIdent(names[i]!), init: arg(params[i]!) })
            ),
            reply === undefined
              ? host.callPart!(target, value(names.map((held) => rPath(held))))
              : host.requestPart!(
                  target,
                  (answer) => value([...names.map((held) => rPath(held)), answer]),
                  behIdx.get(reply)!
                ),
          ];
        }
      : undefined,
    committed: () => host.committed(),
    failed: (reason) => host.failed(reason),
    failure: (reason, source) =>
      withRustOrigin(
        host.failure(
          withRustOrigin(x.text(reason), source),
          x.text(source.file),
          source.start,
          source.end
        ),
        source
      ),
    fieldConstraints: (fieldId) => {
      const f = body.fields.find((item) => item.binding.id === fieldId);
      if (!f?.constraints) return undefined;
      return {
        constraints: f.constraints,
        isList: types.data(f.binding.type)?.kind === 'number-list',
      };
    },
    task: taskHost,
  });
  const fnInfo = (id: string) => ({
    phase: beh(id).phase,
    params: beh(id).params.map((p) => p.type),
  });
  const lowerFlow = (
    id: string,
    mode: FlowMode,
    observed: ReadonlySet<string>,
    base: RustEnv,
    staged?: ReadonlySet<string>
  ) =>
    rustFlow(
      types,
      x,
      flowHost(observed, staged),
      facts(id),
      fnInfo,
      beh(id).binding.type
    )(beh(id).body, mode, base);
  return { extIdx, taskIdx, open, close, flowHost, fnInfo, lowerFlow };
}
