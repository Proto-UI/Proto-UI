import { updateNativeControl } from '../typescript/traits.ts';
import ts from 'typescript';
import { viewValues, publishView } from '../typescript/presentation.ts';
import type { ResolvedSegment, SegmentResolution } from '../../middle/segments.ts';
import type { Binding, ElementView } from '../component-ir.ts';
import {
  Names,
  arrow,
  atSource,
  block,
  call,
  constDecl,
  f,
  id,
  key,
  member,
  object,
  param,
  property,
  signature,
  typeRef,
} from '../typescript/ast.ts';
import { invoke, type Environment } from '../typescript/behavior.ts';
import { inputPublication } from '../typescript/observers.ts';
import { claims } from '../typescript/anatomy.ts';
import { focusMethod, needsInputView, localTrait } from '../typescript/traits.ts';
import { inputView } from '../typescript/events.ts';
import {
  declareComponent,
  anatomyProvider,
  endViewBeforeRelease,
  firstState,
  observeReactInputs,
  reactTraitState,
  reactPresentation,
  output,
} from './component.ts';
import {
  nativeTaskCovers,
  nativeTaskGroups,
  retireNativeTasks,
} from '../typescript/native-tasks.ts';
import { declareSegmentAction, type SegmentHost } from '../typescript/segments.ts';
import { origin, type TsProgram } from '../typescript/program.ts';
import { hasInputs, publicParameters } from './surface.ts';

/**
 * Host-state lowering. React keeps the state: one `useState` per field the view
 * reads. React exposes state to a render only, while a handle, a listener and a
 * second action in the same tick read what the last segment published. So each
 * instance also keeps the published values, and an action writes both.
 */
export interface HostPlan {
  readonly program: TsProgram;
  /** The resolved segment of every action entry. */
  readonly segments: ReadonlyMap<string, ResolvedSegment>;
  readonly instanceType: string;
  /** Instance member that holds the published inputs. */
  readonly lease: string;
  /** Instance member of each field. */
  readonly members: ReadonlyMap<string, string>;
  /** Instance member that sets the React state of a written field the view reads. */
  readonly setters: ReadonlyMap<string, string>;
  /** Instance member that holds the task groups. */
  readonly tasks: string;
  readonly publishView: string;
}

const self = () => id('$self');

/** A body prints on host state when every action entry resolved and it uses no
 * capability this lowering does not cover yet. */
export function planHost(
  program: TsProgram,
  segments: ReadonlyMap<string, SegmentResolution> | undefined
): HostPlan | undefined {
  const { ir } = program;
  if (!segments || !(program.dispatchers.size || program.observation.inputDependencies.length))
    return undefined;
  // A task prints here when its steps only read and write state, as on the other hosts.
  for (const fn of program.taskKeys.keys()) {
    const task = program.functions.get(fn)!;
    if (!nativeTaskCovers(task.fn, { emits: task.emits, schedulesTasks: task.tasks }))
      return undefined;
  }
  const resolved = new Map<string, ResolvedSegment>();
  for (const fn of program.dispatchers.keys()) {
    const segment = segments.get(fn);
    // A group of ordered effects prints here too, with the tasks it starts or cancels.
    if (!segment || segment.kind === 'blocked') return undefined;
    resolved.set(fn, segment.segment);
  }
  const rendered = new Set<string>();
  const roots = [
    ...program.viewBindings
      .filter((binding) => binding.role !== 'activate')
      .map((binding) => binding.fn),
    ...ir.projections.map((projection) => projection.fn),
    ...ir.provides.map((provider) => provider.fn),
  ];
  for (const fn of roots) for (const dep of program.functions.get(fn)!.captures) rendered.add(dep);
  const names = new Names();
  const members = new Map<string, string>();
  for (const { binding } of ir.fields)
    members.set(binding.id, names.take(program.fieldKeys.get(binding.id)!));
  const setters = new Map<string, string>();
  for (const { binding } of ir.fields) {
    if (!program.written.has(binding.id) || !rendered.has(binding.id)) continue;
    const member = members.get(binding.id)!;
    setters.set(binding.id, names.take(`set${member.charAt(0).toUpperCase()}${member.slice(1)}`));
  }
  return {
    program,
    segments: resolved,
    members,
    setters,
    instanceType: program.names.take(`${program.component}Instance`),
    lease: names.take('inputs'),
    tasks: names.take('tasks'),
    publishView: names.take('publishView'),
  };
}

function fieldType(program: TsProgram, binding: Binding): ts.TypeNode {
  return program.data.type(binding.type);
}

/** What one instance holds beside React's own state. */
export function hostStorage(plan: HostPlan): ts.Statement[] {
  const { program } = plan;
  const lease = program.useType(
    'InputLease',
    hasInputs(program) || program.contexts.size
      ? typeRef(program.inputsType)
      : f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)
  );
  const members: ts.TypeElement[] = [signature(plan.lease, lease)];
  for (const { binding } of program.ir.fields) {
    const name = plan.members.get(binding.id)!;
    const type = fieldType(program, binding);
    // A written field holds the published value between a commit and the next render.
    members.push(
      atSource(
        program.written.has(binding.id)
          ? f.createPropertySignature(undefined, key(name), undefined, type)
          : signature(name, type),
        binding.source
      )
    );
    const setter = plan.setters.get(binding.id);
    if (setter !== undefined)
      members.push(
        signature(
          setter,
          f.createFunctionTypeNode(
            undefined,
            [param('value', type)],
            f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword)
          )
        )
      );
  }
  if (program.ir.presentation)
    members.push(
      signature(
        plan.publishView,
        f.createFunctionTypeNode(undefined, [], f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword))
      )
    );
  if (program.taskKeys.size) members.push(signature(plan.tasks, typeRef(program.tasksType)));
  return [
    f.createInterfaceDeclaration(undefined, plan.instanceType, undefined, undefined, members),
  ];
}

/** Reads of the published view: inputs from the lease snapshot, fields from the instance. */
function published(plan: HostPlan): Environment {
  const { program } = plan;
  return {
    inputs: id('$inputs'),
    read(binding) {
      const prop = program.props.get(binding);
      if (prop) return member(program.hostInputs(id('$inputs')), prop.name);
      return consumed(program, binding) ?? member(self(), plan.members.get(binding)!);
    },
  };
}

/** A published read of a consumed Context value: the provider's current value,
 * through the source this instance last committed. */
function consumed(
  program: TsProgram,
  binding: string,
  inputs: ts.Expression = id('$inputs')
): ts.Expression | undefined {
  const context = program.contexts.get(binding);
  if (context === undefined) return undefined;
  return call(member(member(inputs, context.sourceName), 'getSnapshot'));
}

/** React's terms for a segment: the record holds what was published, and React's
 * state follows it for every field the view reads. */
function segmentHost(plan: HostPlan): SegmentHost {
  const { program } = plan;
  const field = (id: string) => member(self(), plan.members.get(id)!);
  return {
    field,
    dispatch: (fn) => dispatch(plan, fn, []),
    ...(program.contexts.size && {
      props: program.hostInputs(id('$inputs')),
      input: (binding: string, inputs?: ts.Expression) => consumed(program, binding, inputs),
    }),
    notifies: (id) => plan.setters.has(id),
    ...(program.ir.presentation && {
      publish: (writes, single) => [
        ...writes.flatMap(single),
        f.createExpressionStatement(call(member(self(), plan.publishView))),
      ],
    }),
    write(id, value) {
      const statements = [f.createExpressionStatement(f.createAssignment(field(id), value))];
      const setter = plan.setters.get(id);
      if (setter !== undefined)
        statements.push(
          f.createExpressionStatement(
            call(member(self(), setter), ts.isIdentifier(value) ? value : field(id))
          )
        );
      return statements;
    },
    emit(signal, value) {
      const listener = member(program.hostInputs(id('$inputs')), program.callbacks.get(signal)!);
      return [f.createReturnStatement(call(program.use('sendSignal'), listener, value))];
    },
    // Each effect of a group reads the listener that is current when its turn comes.
    // A listener prop is optional.
    orderedSignal: (signal, value) =>
      f.createCallChain(
        member(program.hostInputs(id('$inputs')), program.callbacks.get(signal)!),
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        [value]
      ),
    taskGroup: (name) => member(member(self(), plan.tasks), name),
  };
}

/** One function per action entry. The segment's writes and its effect stand
 * where the middle end placed them; the dispatch keeps reentry order. */
export function hostActions(plan: HostPlan): ts.Statement[] {
  const host = segmentHost(plan);
  const lease = member(self(), plan.lease);
  return Array.from(plan.segments, ([fn, segment]) =>
    declareSegmentAction(plan.program, fn, segment, host, plan.instanceType, lease)
  );
}

function dispatch(plan: HostPlan, fn: string, args: ts.Expression[]): ts.Expression {
  return call(id(plan.program.functions.get(fn)!.name), self(), ...args);
}

function readLease(plan: HostPlan): ts.Expression {
  return call(member(member(self(), plan.lease), 'read'));
}

function nativeClick(plan: HostPlan, { activate, disabled }: ElementView): ts.ArrowFunction {
  const { program } = plan;
  const body: ts.Statement[] = [];
  if (disabled !== undefined) {
    const guard = program.functions.get(disabled)!;
    if (guard.inputs) body.push(constDecl('$inputs', readLease(plan)));
    body.push(f.createIfStatement(invoke(guard, [], published(plan)), f.createReturnStatement()));
  }
  body.push(
    f.createExpressionStatement(
      call(program.use('observeNativeAction'), dispatch(plan, activate!, []))
    )
  );
  return arrow([], block(body));
}

function handle(plan: HostPlan, view: ts.Expression): ts.Statement[] {
  const { program } = plan;
  const members: ts.ObjectLiteralElementLike[] = focusMethod(program);
  for (const { name, fn } of program.ir.projections) {
    const projection = program.functions.get(fn)!;
    // Reading the lease also rejects a released instance.
    const body: ts.Statement[] = [
      projection.inputs
        ? constDecl('$inputs', readLease(plan))
        : f.createExpressionStatement(readLease(plan)),
    ];
    body.push(f.createReturnStatement(invoke(projection, [], published(plan))));
    members.push(f.createGetAccessorDeclaration(undefined, key(name), [], undefined, block(body)));
  }
  for (const { name, fn } of program.ir.actions) {
    const params = publicParameters(program, program.functions.get(fn)!.fn.params);
    const args = params.map((p) => p.name as ts.Identifier);
    members.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        key(name),
        undefined,
        undefined,
        params,
        undefined,
        block([f.createReturnStatement(dispatch(plan, fn, args))])
      )
    );
  }
  const handleType = f.createUnionTypeNode([
    typeRef(program.handleType),
    f.createLiteralTypeNode(f.createNull()),
  ]);
  const held = f.createCallExpression(program.use('useRef'), [handleType], [f.createNull()]);
  const frozen = call(member(id('Object'), 'freeze'), object(members));
  const once = f.createBinaryExpression(
    member(id('$handle'), 'current'),
    ts.SyntaxKind.QuestionQuestionEqualsToken,
    frozen
  );
  const dependencies = f.createArrayLiteralExpression([id('$owner'), self()]);
  const args = [id('$owner'), id('$ref'), arrow([], once), dependencies, view];
  // An instance with tasks keeps its view while a hidden tree holds it.
  if (program.taskKeys.size) args.push(f.createTrue());
  const retained = call(program.use('useRetainedHandle'), ...args);
  return [constDecl('$handle', held), f.createReturnStatement(retained)];
}

export function hostComponent(plan: HostPlan): ts.Statement[] {
  const { program } = plan;
  const { ir } = program;
  const statements = reactTraitState(program);
  const contexts = program.contexts.size !== 0;
  // With Context the published inputs also hold each consumed source, as `host` beside them.
  const checked = id(contexts ? '$checked' : '$inputs');
  const inputs = hasInputs(program) || contexts ? id('$inputs') : id('undefined');
  if (hasInputs(program)) {
    const candidate = program.fixed.length
      ? call(
          program.use('useFixedInputs'),
          id('$props'),
          ...(claims(program).length
            ? [
                arrow(
                  [param('props', typeRef(program.propsType))],
                  call(
                    id(program.readInputs),
                    id('props'),
                    ...claims(program).map((c) => localTrait(c.slot))
                  )
                ),
              ]
            : [id(program.readInputs)]),
          id(program.checkFixed)
        )
      : call(
          id(program.readInputs),
          id('$props'),
          ...claims(program).map((c) => localTrait(c.slot))
        );
    statements.push(constDecl(checked.text, candidate));
  }
  // React resolves the nearest provider in the logical tree, through a portal too.
  const rendered = new Set<string>();
  for (const fn of [
    ...program.viewBindings.filter((b) => b.role !== 'activate').map((b) => b.fn),
    ...ir.projections.map((p) => p.fn),
    ...ir.provides.map((p) => p.fn),
    ...ir.fields.map((field) => field.init),
  ])
    for (const dep of program.functions.get(fn)!.captures) rendered.add(dep);
  for (const {
    binding,
    key: channel,
    sourceName,
    valueName,
    snapshotKey,
  } of program.contexts.values()) {
    const source = call(
      program.use('useRequiredContext'),
      id(channel),
      origin(program.ir.name, binding)
    );
    statements.push(atSource(constDecl(sourceName, source), binding.source));
    const snapshot = call(program.use('useContextSnapshot'), id(sourceName));
    statements.push(
      snapshotKey || rendered.has(binding.id)
        ? constDecl(valueName, snapshot)
        : f.createExpressionStatement(snapshot)
    );
  }
  if (contexts) {
    const members: ts.ObjectLiteralElementLike[] = hasInputs(program)
      ? [property('host', checked)]
      : [];
    for (const { sourceName, valueName, snapshotKey } of program.contexts.values()) {
      members.push(f.createShorthandPropertyAssignment(sourceName));
      if (snapshotKey) members.push(property(snapshotKey, id(valueName)));
    }
    statements.push(constDecl('$inputs', object(members)));
  }
  if (needsInputView(ir))
    statements.push(
      firstState(
        '$bindInputs',
        program,
        inputView(
          program,
          published(plan),
          (fn, args) => dispatch(plan, fn, args),
          readLease(plan),
          undefined,
          localTrait,
          member(self(), plan.tasks)
        )
      )
    );
  if (ir.unmounted?.length || ir.traits?.focus || ir.traits?.preferences || ir.presentation)
    statements.push(endViewBeforeRelease(program));
  statements.push(
    constDecl(
      '$owner',
      call(
        program.use(
          program.hasHandle || program.taskKeys.size ? 'useRetainedInputs' : 'usePublishedInputs'
        ),
        inputs
      )
    )
  );
  // Each render reads React's state. An initializer reads props and earlier fields.
  const names = program.names.scope();
  const locals = new Map<string, string>();
  const environment: Environment = {
    read(dep) {
      const prop = program.props.get(dep);
      if (prop) return member(checked, prop.name);
      const context = program.contexts.get(dep);
      return id(context ? context.valueName : locals.get(dep)!);
    },
  };
  const held = (name: string, local: string) =>
    name === local ? f.createShorthandPropertyAssignment(local) : property(name, id(local));
  const initial: ts.ObjectLiteralElementLike[] = [property(plan.lease, id('$owner'))];
  for (const { binding, init } of ir.fields) {
    const value = arrow([], invoke(program.functions.get(init)!, [], environment));
    const local = names.take(binding.name);
    const elements = [f.createBindingElement(undefined, undefined, local)];
    locals.set(binding.id, local);
    initial.push(held(plan.members.get(binding.id)!, local));
    const setter = plan.setters.get(binding.id);
    if (setter !== undefined) {
      const setLocal = names.take(setter);
      elements.push(f.createBindingElement(undefined, undefined, setLocal));
      initial.push(held(setter, setLocal));
    }
    statements.push(
      atSource(
        // The field's own type, so a union is not narrowed to its initial member.
        constDecl(
          f.createArrayBindingPattern(elements),
          f.createCallExpression(
            program.use('useState'),
            [program.data.type(binding.type)],
            [value]
          )
        ),
        binding.source
      )
    );
  }
  // A task group runs after this record exists, so its steps can name the record.
  if (program.taskKeys.size)
    initial.push(property(plan.tasks, nativeTaskGroups(program, segmentHost(plan), id('$owner'))));
  if (ir.presentation)
    initial.push(
      property(
        plan.publishView,
        arrow(
          [],
          block([
            ...(hasInputs(program) || contexts ? [constDecl('$inputs', readLease(plan))] : []),
            f.createExpressionStatement(publishView(program, viewValues(program, published(plan)))),
          ])
        )
      )
    );
  statements.push(firstState('$self', program, object(initial), typeRef(plan.instanceType)));
  if (program.taskKeys.size) {
    const retire = retireNativeTasks(program, member(self(), plan.tasks));
    statements.push(
      firstState('$retireTasks', program, arrow([], block(retire))),
      f.createExpressionStatement(call(program.use('useTaskLifetime'), id('$retireTasks')))
    );
  }
  if (program.observation.inputDependencies.length) {
    statements.push(
      ...observeReactInputs(
        program,
        inputs,
        checked,
        inputPublication(program, segmentHost(plan), id('$owner'))
      )
    );
  }
  if (ir.created.length) {
    const created = ir.created.map((fn) =>
      f.createExpressionStatement(call(program.use('observeNativeAction'), dispatch(plan, fn, [])))
    );
    statements.push(
      f.createExpressionStatement(
        call(program.use('useCreatedActions'), id('$owner'), arrow([], block(created)))
      )
    );
  }

  statements.push(...reactPresentation(program, environment));
  let view = output(program, ir.view, environment, (element) => nativeClick(plan, element));
  // A provider hands down this render's value, and a fresh read through the record.
  const providers = ir.provides.map((provider) => {
    const channel = program.unit.keys.get(provider.key)!.name;
    const projection = program.functions.get(provider.fn)!;
    const frame = call(
      program.use('useProvidedContext'),
      id(channel),
      invoke(projection, [], environment),
      arrow([], invoke(projection, [], published(plan)))
    );
    const source = names.take(`provide_${channel}`);
    statements.push(atSource(constDecl(source, frame), provider.source));
    return { channel, source };
  });
  for (const { channel, source } of providers.reverse())
    view = call(
      program.use('createElement'),
      member(id(channel), 'Provider'),
      object([property('value', id(source))]),
      view
    );
  if (ir.nativeControl)
    statements.push(
      f.createExpressionStatement(
        call(program.use('useLayoutEffect'), arrow([], updateNativeControl(program, environment)))
      )
    );
  view = anatomyProvider(program, view);
  if (program.hasHandle) statements.push(...handle(plan, view));
  else if (program.taskKeys.size)
    statements.push(
      f.createReturnStatement(call(program.use('useRetainedView'), id('$owner'), view))
    );
  else statements.push(f.createReturnStatement(view));
  return declareComponent(program, statements);
}
