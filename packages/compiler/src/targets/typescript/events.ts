import ts from 'typescript';
import type { ComponentBody, EventConnection, ComponentIR } from '../component-ir.ts';
import { childSites } from '../view.ts';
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
import { hasTriggerChild, TRIGGER_PARENT, localTrait, type TraitAccess } from './traits.ts';
import { attachPresentation } from './presentation.ts';
import { attachParts } from './anatomy.ts';
import { invoke, type Environment } from './behavior.ts';
import type { TsProgram } from './program.ts';

export const INPUT_SUPPORT = [
  'bindInputView',
  'bindViewEpoch',
  'bindPress',
  'keyFacts',
  'pointerFacts',
];

export function requireOwnedRootInput(target: string, body: ComponentBody, ir: ComponentIR): void {
  const children = childSites(body.view);
  if (!children.length) return;
  const members = new Map([ir, ...ir.components].map((component) => [component.id, component]));
  const surfaceChild = (owner: ComponentBody) =>
    owner.traits?.trigger &&
    childSites(owner.view)
      .map((site) => members.get(site.component)!)
      .find((child) => child.traits?.trigger);
  const grouped = surfaceChild(body);
  if (grouped) {
    let surface = grouped;
    for (let child = surfaceChild(surface); child; child = surfaceChild(surface)) surface = child;
    const accessible = body.traits?.accessible;
    const projected = surface.traits?.accessible;
    const missing =
      (body.view.kind === 'element' && body.view.tag === 'button') ||
      (body.traits?.focus && !surface.traits?.focus) ||
      (accessible &&
        ((accessible.role && accessible.role !== projected?.role) ||
          accessible.name ||
          accessible.pressed ||
          (accessible.disabled && !projected?.disabled) ||
          (accessible.activate && !projected?.activate)));
    if (missing)
      reject(
        'host-lowering',
        accessible?.source ?? body.traits!.trigger!.source,
        `The ${target} target needs a shared focus and accessibility projection for this trigger surface.`,
        [body.id, surface.id]
      );
  }
  const connection = body.connections?.find(
    ({ event, scope }) =>
      !scope &&
      (event === 'pointer.down' ||
        event.startsWith('key.') ||
        (event.startsWith('press.') && !grouped))
  );
  if (connection) {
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
  cleanupEntry = (fn: string, scheduler: ts.Expression) => dispatch(fn, [scheduler]),
  access: TraitAccess = localTrait,
  tasks: ts.Expression = id('$tasks'),
  refresh: ts.Expression = id('$refresh')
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
  // 挂载回调可以立即启动计时任务，先登记本次视图。
  for (const task of program.ir.tasks) {
    const name = program.taskKeys.get(task.fn);
    if (name && task.lifetime === 'view')
      bind.push(f.createExpressionStatement(call(member(member(tasks, name), 'bindView'), signal)));
  }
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
  const { focus, accessible, trigger, controlLabel, preferences } = program.ir.traits ?? {};
  const observe = (fn: string, args: ts.Expression[] = []) =>
    call(program.use('observeNativeAction'), dispatch(fn, args));
  const flag = (id: string | undefined) => (id ? program.functions.get(id) : undefined);
  const eligibility = (ids: (string | undefined)[]) => {
    const guards = [...new Set(ids)].flatMap((id) => flag(id) ?? []);
    return guards.length
      ? arrow(
          [],
          block([
            ...(guards.some((g) => g.inputs) ? [constDecl('$inputs', readInputs)] : []),
            f.createReturnStatement(
              f.createLogicalNot(
                guards.map((g) => invoke(g, [], env)).reduce((a, b) => f.createLogicalOr(a, b))
              )
            ),
          ])
        )
      : undefined;
  };
  const disabled = [program.ir.view.disabled, accessible?.disabled];
  const enabled = eligibility(disabled);
  const connect = (expr: ts.Expression) => bind.push(f.createExpressionStatement(expr));
  const commits = new Set([accessible?.activate]);
  // 没有 Trigger 时，根元素的原生 click 已经负责自己的动作。
  if (trigger) commits.add(program.ir.view.activate);
  else commits.delete(program.ir.view.activate);
  for (const fn of commits) {
    if (!fn || program.ir.connections?.some((c) => c.event === 'press.commit' && c.fn === fn))
      continue;
    const entries = presses.get('commit') ?? [];
    entries.push(arrow([], observe(fn)));
    presses.set('commit', entries);
  }
  if (presses.size || trigger) {
    const callbacks = object(
      [...presses].map(([phase, entries]) =>
        property(phase, f.createArrayLiteralExpression(entries))
      )
    );
    if (trigger) {
      const parent = member(program.hostInputs(readInputs), TRIGGER_PARENT);
      const leaf = !hasTriggerChild(program);
      connect(
        call(
          member(access('triggerRoute'), 'attach'),
          root,
          signal,
          parent,
          leaf ? f.createTrue() : f.createFalse(),
          callbacks,
          ...(enabled ? [enabled] : [])
        )
      );
    } else
      connect(
        call(program.use('bindPress'), root, signal, callbacks, ...(enabled ? [enabled] : []))
      );
  }
  if (focus) {
    const publisher = arrow(
      [param('focused'), param('visible')],
      observe(focus.publish, [id('focused'), id('visible')])
    );
    connect(
      call(
        member(access('focusTarget'), 'attach'),
        root,
        signal,
        publisher,
        eligibility([...disabled, focus.disabled]) ?? id('undefined'),
        ...(trigger ? [access('triggerRoute')] : [])
      )
    );
  }
  if (preferences) {
    const publisher = arrow(
      [param('$values')],
      observe(
        preferences.publish,
        preferences.items.map((_, index) => f.createElementAccessExpression(id('$values'), index))
      )
    );
    connect(
      call(
        member(access('preferences'), 'attach'),
        root,
        signal,
        publisher,
        member(program.hostInputs(readInputs), 'preferenceSource')
      )
    );
  }
  if (controlLabel) {
    const opts = object(
      ['naming', 'activation'].map((k) =>
        property(
          k,
          controlLabel.kind === 'label' && controlLabel[k as 'naming' | 'activation']
            ? f.createTrue()
            : f.createFalse()
        )
      )
    );
    const args: ts.Expression[] = [root, signal, opts];
    if (controlLabel.kind === 'target') {
      const current = () =>
        enabled ? f.createLogicalAnd(call(id('current')), call(enabled)) : call(id('current'));
      const action = f.createExpressionStatement(observe(controlLabel.activate));
      const body: ts.Statement[] = [];
      if (focus)
        body.push(
          f.createIfStatement(
            current(),
            f.createExpressionStatement(
              call(
                member(access('focusTarget'), 'focusSelf'),
                object([
                  property(
                    'reason',
                    f.createConditionalExpression(
                      f.createStrictEquality(id('source'), str('pointer')),
                      undefined,
                      str('pointer'),
                      undefined,
                      str('programmatic')
                    )
                  ),
                ])
              )
            )
          )
        );
      body.push(f.createIfStatement(current(), action));
      args.push(arrow([param('current'), ...(focus ? [param('source')] : [])], block(body)));
      if (trigger) args.push(access('triggerRoute'));
    }
    connect(call(member(access('labelParticipant'), 'attach'), ...args));
  }
  const native = program.ir.nativeControl;
  if (native) {
    const callback = native.callback
      ? [arrow([param(facts.text)], observe(native.callback, [facts]))]
      : [];
    connect(call(member(access('nativeControl'), 'attach'), root, signal, ...callback));
  }
  bind.push(
    ...attachPresentation(program, root, signal, env, readInputs, dispatch, access, refresh)
  );
  bind.push(...attachParts(program, root, signal, env, readInputs, dispatch, access));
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
