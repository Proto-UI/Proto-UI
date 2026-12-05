import ts from 'typescript';
import type { ComponentBody, ElementView, EventConnection } from '../component-ir.ts';
import { reject } from '../validation/diagnostic.ts';
import {
  arrow,
  atSource,
  block,
  call,
  constDecl,
  f,
  id,
  member,
  object,
  param,
  property,
  str,
} from './ast.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';

export const INPUT_SUPPORT = [
  'bindInputView',
  'bindViewEpoch',
  'bindPress',
  'keyFacts',
  'pointerFacts',
];

function composesChild(view: ElementView): boolean {
  return view.children.some(
    (child) => child.kind === 'child' || (child.kind === 'element' && composesChild(child))
  );
}

export function requireOwnedRootInput(target: string, body: ComponentBody): void {
  const connection = body.connections?.find(
    ({ event, scope }) =>
      !scope && (event === 'pointer.down' || event.startsWith('key.') || event.startsWith('press.'))
  );
  if (connection && composesChild(body.view)) {
    reject(
      'host-lowering',
      connection.source,
      `The ${target} target does not lower ${JSON.stringify(body.name)} yet: it connects ${connection.event} on a root that composes a child component, which would also hear the child's input.`,
      [body.id]
    );
  }
}

export type InputDispatch = (fn: string, args: ts.Expression[]) => ts.Expression;

/** Emit native listeners with compiled action calls. Only the gesture lifecycle needs a host primitive. */
export function inputView(
  program: TsProgram,
  env: Environment,
  dispatch: InputDispatch,
  readInputs: ts.Expression,
  cleanupEntry = (fn: string, scheduler: ts.Expression) => dispatch(fn, [scheduler])
): ts.Expression {
  const names = program.names.scope();
  const root = id(names.take('root'));
  const signal = id(names.take('signal'));
  const event = id(names.take('sample'));
  const facts = id(names.take('facts'));
  const stopped = () => f.createIfStatement(member(signal, 'aborted'), f.createReturnStatement());
  function listener(connection: EventConnection): ts.ArrowFunction {
    const body: ts.Statement[] = [];
    const predicate = connection.response && program.functions.get(connection.response.when);
    const snapshot = new Map<string, ts.Identifier>();
    for (const dep of predicate?.captures ?? []) {
      const held = id(names.take(program.binding(dep).name));
      snapshot.set(dep, held);
      body.push(constDecl(held.text, env.read(dep)));
    }
    if (connection.payload) {
      const read = connection.event.startsWith('key.') ? 'keyFacts' : 'pointerFacts';
      body.push(constDecl(facts.text, call(program.use(read), event)), stopped());
    }
    if (predicate) {
      const when = invoke(predicate, predicate.fn.params.length ? [facts] : [], {
        read: (dep) => snapshot.get(dep)!,
      });
      body.push(
        f.createIfStatement(
          f.createLogicalAnd(when, member(event, 'cancelable')),
          f.createExpressionStatement(call(member(event, 'preventDefault')))
        ),
        stopped()
      );
    }
    const args = program.functions.get(connection.fn)!.fn.params.length ? [facts] : [];
    body.push(
      f.createExpressionStatement(
        call(program.use('observeNativeAction'), dispatch(connection.fn, args))
      )
    );
    return atSource(
      arrow(connection.payload || predicate ? [param(event.text)] : [], block(body)),
      connection.source
    );
  }
  const bind: ts.Statement[] = [];
  const presses = new Map<string, ts.Expression[]>();
  for (const connection of program.ir.connections ?? []) {
    const handler = listener(connection);
    if (connection.event.startsWith('press.')) {
      const phase = connection.event.slice('press.'.length);
      const callbacks = presses.get(phase) ?? [];
      callbacks.push(handler);
      presses.set(phase, callbacks);
      continue;
    }
    const global = connection.scope === 'global';
    const target = global ? member(member(root, 'ownerDocument'), 'defaultView') : root;
    const options = [
      signal.text === 'signal'
        ? f.createShorthandPropertyAssignment(signal)
        : property('signal', signal),
    ];
    const capture =
      global && (connection.event === 'pointer.enter' || connection.event === 'pointer.leave');
    const args = [
      str(connection.event.replace('.', '')),
      handler,
      object([...options, ...(capture ? [property('capture', f.createTrue())] : [])]),
    ];
    const subscribe = global
      ? f.createCallChain(
          f.createPropertyAccessChain(
            target,
            f.createToken(ts.SyntaxKind.QuestionDotToken),
            'addEventListener'
          ),
          undefined,
          undefined,
          args
        )
      : call(member(target, 'addEventListener'), ...args);
    bind.push(f.createExpressionStatement(subscribe));
  }
  if (presses.size) {
    const disabled = program.ir.view.disabled && program.functions.get(program.ir.view.disabled);
    const enabled =
      disabled &&
      arrow(
        [],
        block([
          ...(disabled.inputs ? [constDecl('$inputs', readInputs)] : []),
          f.createReturnStatement(f.createLogicalNot(invoke(disabled, [], env))),
        ])
      );
    const callbacks = object(
      [...presses].map(([phase, entries]) =>
        property(phase, f.createArrayLiteralExpression(entries))
      )
    );
    bind.push(
      f.createExpressionStatement(
        call(program.use('bindPress'), root, signal, callbacks, ...(enabled ? [enabled] : []))
      )
    );
  }
  const cleanup = program.ir.unmounted?.map((fn) =>
    cleanupEntry(fn, program.use('dispatchViewCleanup'))
  );
  const attach = arrow([param(root.text), param(signal.text)], block(bind));
  if (!cleanup?.length) return call(program.use('bindInputView'), attach);
  const report = program.use(cleanup.length === 1 ? 'observeCallback' : 'observeNativeActions');
  return call(
    program.use('bindViewEpoch'),
    bind.length ? attach : id('undefined'),
    arrow([], call(report, ...cleanup))
  );
}
