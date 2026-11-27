import ts from 'typescript';
import type { ChildView, ElementView, TextRegion } from '../component-ir.ts';
import {
  arrow,
  atSource,
  block,
  call,
  constDecl,
  declaration,
  f,
  id,
  key,
  member,
  object,
  param,
  property,
  readonly,
  semanticExport,
  signature,
  str,
  typeRef,
  valueType,
} from '../react/ast.ts';
import { fieldsAndProps, hasEffects, invoke, type Environment } from './behavior.ts';
import { needsSnapshot } from './data.ts';
import { origin, type WcFunctionPlan, type WcProgram } from './program.ts';
import { initializerInputs, publicParameters } from './surface.ts';

const priv = (name: string) => f.createPrivateIdentifier(name);
const thisPriv = (name: string) => f.createPropertyAccessExpression(f.createThis(), priv(name));
const nonNull = (expr: ts.Expression) => f.createNonNullExpression(expr);
const optCall = (target: ts.Expression, method: string, ...args: ts.Expression[]) =>
  f.createCallChain(
    f.createPropertyAccessChain(target, f.createToken(ts.SyntaxKind.QuestionDotToken), method),
    undefined,
    undefined,
    args
  );

function snapshot(storeExpr: ts.Expression): ts.CallExpression {
  return call(member(storeExpr, 'snapshot'));
}
function publishedInputs(leaseExpr: ts.Expression): ts.CallExpression {
  return call(member(leaseExpr, 'read'));
}
function argumentNames(params: ts.ParameterDeclaration[]): ts.Identifier[] {
  return params.map((p) => p.name as ts.Identifier);
}

function prepareSegment(
  program: WcProgram,
  plan: WcFunctionPlan,
  effects: boolean,
  statements: ts.Statement[]
): ts.Expression {
  let fields: ts.Expression = id('$fields');
  if (plan.fields && program.written.size) {
    if (plan.writes) {
      statements.push(
        constDecl(
          '$draft',
          f.createNewExpression(program.use('FieldDraft'), undefined, [snapshot(id('$store'))])
        )
      );
      fields = member(id('$draft'), 'current');
    } else {
      fields = snapshot(id('$store'));
    }
  }
  if (effects) {
    const queue = f.createNewExpression(
      program.use('SignalQueue'),
      [typeRef(program.inputsType)],
      []
    );
    statements.push(constDecl('$signals', queue));
  }
  return fields;
}

function finishSegment(
  program: WcProgram,
  plan: WcFunctionPlan,
  effects: boolean,
  lease: ts.Expression,
  storeExpr: ts.Expression = id('$store')
): ts.ReturnStatement {
  const args = [lease];
  if (effects || plan.writes) args.push(id(effects ? '$signals' : 'undefined'));
  if (plan.writes) args.push(storeExpr, member(id('$draft'), 'current'), id(program.sameFields));
  return f.createReturnStatement(call(program.use('finishAction'), ...args));
}

function dispatchCall(
  program: WcProgram,
  fn: string,
  args: ts.Expression[],
  inputLease: ts.Expression,
  storeOrFields: ts.Expression,
  tasksExpr: ts.Expression
): ts.CallExpression {
  args.push(inputLease);
  const plan = program.functions.get(fn)!;
  if (plan.fields) args.push(storeOrFields);
  if (plan.tasks && program.taskKeys.size) args.push(tasksExpr);
  return call(id(program.dispatchers.get(fn)!), ...args);
}

export function dispatchers(program: WcProgram): ts.Statement[] {
  return Array.from(program.dispatchers, ([fn, name]) => {
    const plan = program.functions.get(fn)!;
    const params = publicParameters(program, plan.fn.params);
    const args = argumentNames(params);
    const checks = args.map((arg, i) => {
      const binding = plan.fn.params[i];
      const checked = program.guard(binding, arg);
      return f.createExpressionStatement(
        needsSnapshot(binding.type) ? f.createAssignment(arg, checked) : checked
      );
    });
    params.push(param('$lease', program.useType('InputLease', typeRef(program.inputsType))));
    const body: ts.Statement[] = [];
    const tasks = plan.tasks && program.taskKeys.size ? id('$tasks') : undefined;
    const effects = hasEffects(plan, tasks !== undefined);
    if (plan.fields) {
      if (program.written.size) {
        params.push(param('$store', program.useType('FieldStore', typeRef(program.fieldsType))));
      } else {
        params.push(param('$fields', typeRef(program.fieldsType)));
      }
    }
    if (tasks) params.push(param('$tasks', typeRef(program.tasksType)));
    const fields = prepareSegment(program, plan, effects, body);
    const env = {
      ...fieldsAndProps(program, id('$inputs'), fields),
      draft: id('$draft'),
      signals: id('$signals'),
      ...(tasks && { tasks }),
    };
    body.push(f.createExpressionStatement(invoke(plan, args, env)));
    if (plan.writes || effects) body.push(finishSegment(program, plan, effects, id('$lease')));
    const action = arrow(plan.inputs ? [param('$inputs')] : [], block(body));
    const entry: ts.Statement[] = [];
    if (checks.length) {
      entry.push(f.createIfStatement(call(member(id('$lease'), 'active')), block(checks)));
    }
    entry.push(f.createReturnStatement(call(program.use('dispatchAction'), id('$lease'), action)));
    return atSource(
      declaration(name, params, program.useType('ActionDispatch'), entry),
      plan.fn.binding.source
    );
  });
}

export function taskViews(program: WcProgram): ts.Statement[] {
  if (!program.taskKeys.size) return [];
  const statements: ts.Statement[] = [];
  const groups: ts.TypeElement[] = [];
  for (const [fn, name] of program.taskKeys) {
    const plan = program.functions.get(fn)!;
    const members: ts.TypeElement[] = [];
    if (plan.inputs) members.push(signature('inputs', typeRef(program.inputsType)));
    if (plan.writes) {
      members.push(signature('draft', program.useType('FieldDraft', typeRef(program.fieldsType))));
    } else if (plan.fields) {
      members.push(signature('fields', typeRef(program.fieldsType)));
    }
    if (hasEffects(plan, true)) {
      members.push(
        signature('signals', program.useType('SignalQueue', typeRef(program.inputsType)))
      );
    }
    if (plan.tasks) members.push(signature('tasks', typeRef(program.tasksType)));
    statements.push(
      f.createInterfaceDeclaration(undefined, plan.taskView!, undefined, undefined, members)
    );
    groups.push(
      signature(
        name,
        program.useType(
          'OwnedTaskGroup',
          typeRef(plan.taskView!),
          program.data.type(plan.fn.binding.type)
        )
      )
    );
  }
  statements.push(
    f.createInterfaceDeclaration(undefined, program.tasksType, undefined, undefined, groups)
  );
  return statements;
}

interface LoweredElement {
  kind: 'element';
  field: string;
  view: ElementView;
  children: LoweredNode[];
}
interface LoweredText {
  kind: 'text';
  field: string;
  view: TextRegion;
}
interface LoweredChild {
  kind: 'child';
  field: string;
  view: ChildView;
}
type LoweredNode = LoweredElement | LoweredText | LoweredChild;

function planDomTree(root: ElementView): {
  tree: LoweredElement;
  elements: LoweredElement[];
  texts: LoweredText[];
  children: LoweredChild[];
} {
  const elements: LoweredElement[] = [];
  const texts: LoweredText[] = [];
  const children: LoweredChild[] = [];

  function walkElement(view: ElementView): LoweredElement {
    const field = `#el_${elements.length}`;
    const node: LoweredElement = { kind: 'element', field, view, children: [] };
    elements.push(node);
    for (const child of view.children) {
      if (child.kind === 'element') {
        node.children.push(walkElement(child));
      } else if (child.kind === 'text') {
        const textNode: LoweredText = { kind: 'text', field: `#txt_${texts.length}`, view: child };
        texts.push(textNode);
        node.children.push(textNode);
      } else {
        const childNode: LoweredChild = {
          kind: 'child',
          field: `#child_${children.length}`,
          view: child,
        };
        children.push(childNode);
        node.children.push(childNode);
      }
    }
    return node;
  }

  return { tree: walkElement(root), elements, texts, children };
}

export function component(program: WcProgram): ts.Statement[] {
  const { ir } = program;
  const dom = planDomTree(ir.view);
  const classMembers: ts.ClassElement[] = [];
  const fieldRef = () => nonNull(thisPriv(program.written.size ? '#store' : '#fields'));
  const tasksRef = () => nonNull(thisPriv('#tasks'));
  const undefType = f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword);
  const nullable = (type: ts.TypeNode) => f.createUnionTypeNode([type, undefType]);

  // Static metadata + idempotent registration helper
  classMembers.push(
    f.createPropertyDeclaration(
      [f.createModifier(ts.SyntaxKind.StaticKeyword), readonly()],
      'defaultTagName',
      undefined,
      undefined,
      str(program.defaultTagName)
    )
  );
  classMembers.push(
    f.createMethodDeclaration(
      [f.createModifier(ts.SyntaxKind.StaticKeyword)],
      undefined,
      'define',
      undefined,
      undefined,
      [
        f.createParameterDeclaration(
          undefined,
          undefined,
          'tagName',
          undefined,
          valueType('text'),
          member(id(program.component), 'defaultTagName')
        ),
      ],
      valueType('text'),
      block([
        f.createReturnStatement(
          call(program.use('ensureDefined'), id(program.component), id('tagName'))
        ),
      ])
    )
  );

  // Private runtime state fields
  classMembers.push(
    f.createPropertyDeclaration(
      undefined,
      priv('#hostProps'),
      undefined,
      typeRef(program.propsType),
      f.createAsExpression(object([]), typeRef(program.propsType))
    )
  );
  classMembers.push(
    f.createPropertyDeclaration(
      undefined,
      priv('#connected'),
      undefined,
      valueType('bool'),
      f.createFalse()
    )
  );
  classMembers.push(
    f.createPropertyDeclaration(
      [readonly()],
      priv('#owner'),
      undefined,
      undefined,
      f.createNewExpression(program.use('PublishedInputs'), [typeRef(program.inputsType)], [])
    )
  );
  if (program.fixed.length) {
    classMembers.push(
      f.createPropertyDeclaration(
        undefined,
        priv('#checked'),
        undefined,
        nullable(typeRef(program.hostInputsType)),
        undefined
      )
    );
  }
  if (program.ir.fields.length) {
    if (program.written.size) {
      classMembers.push(
        f.createPropertyDeclaration(
          undefined,
          priv('#store'),
          undefined,
          nullable(program.useType('FieldStore', typeRef(program.fieldsType))),
          undefined
        )
      );
    } else {
      classMembers.push(
        f.createPropertyDeclaration(
          undefined,
          priv('#fields'),
          undefined,
          nullable(typeRef(program.fieldsType)),
          undefined
        )
      );
    }
  }
  if (program.taskKeys.size) {
    classMembers.push(
      f.createPropertyDeclaration(
        undefined,
        priv('#tasks'),
        undefined,
        nullable(typeRef(program.tasksType)),
        undefined
      )
    );
  }
  for (const [index, provider] of ir.provides.entries()) {
    const channel = program.unit.keys.get(provider.key)!;
    classMembers.push(
      f.createPropertyDeclaration(
        undefined,
        priv(`#provide_${index}`),
        undefined,
        nullable(program.useType('ProvidedContext', program.data.type(channel.key.binding.type))),
        undefined
      )
    );
  }
  if (program.written.size || program.contexts.size) {
    classMembers.push(
      f.createPropertyDeclaration(
        [readonly()],
        priv('#unsubs'),
        undefined,
        f.createArrayTypeNode(f.createFunctionTypeNode(undefined, [], valueType('unit'))),
        f.createArrayLiteralExpression([])
      )
    );
  }
  if (ir.projections.length) {
    classMembers.push(
      f.createPropertyDeclaration(
        [readonly()],
        priv('#appliedAppearance'),
        undefined,
        undefined,
        f.createNewExpression(id('Set'), [valueType('text')], [])
      )
    );
  }

  // Direct DOM node fields
  for (const el of dom.elements) {
    const elType = el.view.tag === 'button' ? typeRef('HTMLButtonElement') : typeRef('HTMLElement');
    classMembers.push(
      f.createPropertyDeclaration(undefined, priv(el.field), undefined, nullable(elType), undefined)
    );
  }
  for (const txt of dom.texts) {
    classMembers.push(
      f.createPropertyDeclaration(
        undefined,
        priv(txt.field),
        undefined,
        nullable(typeRef('Text')),
        undefined
      )
    );
  }
  for (const child of dom.children) {
    const body = program.unit.bodies.get(child.view.component)!;
    classMembers.push(
      f.createPropertyDeclaration(
        undefined,
        priv(child.field),
        undefined,
        nullable(program.useType('ChildSlot', typeRef(body.propsType), typeRef(body.component))),
        undefined
      )
    );
  }

  // Public setProps(props)
  const setPropsBody: ts.Statement[] = [
    f.createIfStatement(
      f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, thisPriv('#connected')),
      block([
        f.createExpressionStatement(
          f.createAssignment(
            thisPriv('#hostProps'),
            object([f.createSpreadAssignment(id('$props'))])
          )
        ),
        f.createReturnStatement(),
      ])
    ),
  ];
  if (program.hasHostInputs) {
    setPropsBody.push(constDecl('$nextHost', call(id(program.readInputs), id('$props'))));
    if (program.fixed.length) {
      setPropsBody.push(
        f.createExpressionStatement(
          call(id(program.checkFixed), nonNull(thisPriv('#checked')), id('$nextHost'))
        )
      );
      setPropsBody.push(
        f.createExpressionStatement(f.createAssignment(thisPriv('#checked'), id('$nextHost')))
      );
    }
    setPropsBody.push(
      f.createExpressionStatement(
        f.createAssignment(thisPriv('#hostProps'), object([f.createSpreadAssignment(id('$props'))]))
      )
    );
    if (program.contexts.size) {
      setPropsBody.push(constDecl('$before', publishedInputs(thisPriv('#owner'))));
      const members: ts.PropertyAssignment[] = [property('host', id('$nextHost'))];
      for (const { sourceName } of program.contexts.values()) {
        members.push(property(sourceName, member(id('$before'), sourceName)));
      }
      setPropsBody.push(
        f.createExpressionStatement(call(member(thisPriv('#owner'), 'publish'), object(members)))
      );
    } else {
      setPropsBody.push(
        f.createExpressionStatement(call(member(thisPriv('#owner'), 'publish'), id('$nextHost')))
      );
    }
  } else {
    setPropsBody.push(
      f.createExpressionStatement(
        f.createAssignment(thisPriv('#hostProps'), object([f.createSpreadAssignment(id('$props'))]))
      )
    );
  }
  if (ir.provides.length) {
    setPropsBody.push(f.createExpressionStatement(call(thisPriv('#updateProviders'))));
  }
  setPropsBody.push(f.createExpressionStatement(call(thisPriv('#sync'))));
  classMembers.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'setProps',
      undefined,
      undefined,
      [param('$props', typeRef(program.propsType))],
      valueType('unit'),
      block(setPropsBody)
    )
  );

  // Public projection getters & action methods directly on the custom element
  for (const { name, fn } of ir.projections) {
    const plan = program.functions.get(fn)!;
    const body: ts.Statement[] = [
      plan.inputs
        ? constDecl('$inputs', publishedInputs(thisPriv('#owner')))
        : f.createExpressionStatement(publishedInputs(thisPriv('#owner'))),
    ];
    if (plan.fields) {
      body.push(
        constDecl(
          '$fields',
          program.written.size
            ? snapshot(nonNull(thisPriv('#store')))
            : nonNull(thisPriv('#fields'))
        )
      );
    }
    body.push(
      f.createReturnStatement(
        invoke(plan, [], fieldsAndProps(program, id('$inputs'), id('$fields')))
      )
    );
    classMembers.push(
      f.createGetAccessorDeclaration(
        undefined,
        key(name),
        [],
        program.data.type(plan.fn.binding.type),
        block(body)
      )
    );
  }
  for (const { name, fn } of ir.actions) {
    const plan = program.functions.get(fn)!;
    const params = publicParameters(program, plan.fn.params);
    const dispatch = dispatchCall(
      program,
      fn,
      argumentNames(params),
      thisPriv('#owner'),
      fieldRef(),
      tasksRef()
    );
    classMembers.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        key(name),
        undefined,
        undefined,
        params,
        program.useType('ActionDispatch'),
        block([f.createReturnStatement(dispatch)])
      )
    );
  }

  // connectedCallback()
  const connectBody: ts.Statement[] = [
    f.createIfStatement(thisPriv('#connected'), f.createReturnStatement()),
  ];
  for (const { binding, key: channelName, sourceName } of program.contexts.values()) {
    connectBody.push(
      atSource(
        constDecl(
          sourceName,
          call(
            program.use('resolveRequiredContext'),
            f.createThis(),
            id(channelName),
            origin(binding)
          )
        ),
        binding.source
      )
    );
  }
  if (program.hasHostInputs) {
    connectBody.push(constDecl('$checked', call(id(program.readInputs), thisPriv('#hostProps'))));
    if (program.fixed.length) {
      connectBody.push(
        f.createExpressionStatement(f.createAssignment(thisPriv('#checked'), id('$checked')))
      );
    }
  }
  if (program.contexts.size) {
    const members: ts.PropertyAssignment[] = program.hasHostInputs
      ? [property('host', id('$checked'))]
      : [];
    for (const { sourceName } of program.contexts.values()) {
      members.push(property(sourceName, id(sourceName)));
    }
    connectBody.push(constDecl('$inputs', object(members)));
  } else if (program.hasHostInputs) {
    connectBody.push(constDecl('$inputs', id('$checked')));
  } else {
    connectBody.push(constDecl('$inputs', id('undefined')));
  }
  connectBody.push(
    f.createExpressionStatement(call(member(thisPriv('#owner'), 'publish'), id('$inputs')))
  );

  const connectEnv = fieldsAndProps(program, id('$inputs'), id('$fields'));
  if (ir.fields.length) {
    const initArgs = initializerInputs(program).map((binding) => connectEnv.read(binding.id));
    const initCall = call(id(program.initFields), ...initArgs);
    if (program.written.size) {
      connectBody.push(constDecl('$fields', initCall));
      connectBody.push(
        f.createExpressionStatement(
          f.createAssignment(
            thisPriv('#store'),
            f.createNewExpression(program.use('FieldStore'), undefined, [id('$fields')])
          )
        )
      );
      const onFieldChange: ts.Statement[] = [];
      if (ir.provides.length) {
        onFieldChange.push(f.createExpressionStatement(call(thisPriv('#updateProviders'))));
      }
      onFieldChange.push(f.createExpressionStatement(call(thisPriv('#sync'))));
      connectBody.push(
        f.createExpressionStatement(
          call(
            member(thisPriv('#unsubs'), 'push'),
            call(member(nonNull(thisPriv('#store')), 'subscribe'), arrow([], block(onFieldChange)))
          )
        )
      );
    } else {
      connectBody.push(constDecl('$fields', initCall));
      connectBody.push(
        f.createExpressionStatement(f.createAssignment(thisPriv('#fields'), id('$fields')))
      );
    }
  }

  if (program.taskKeys.size) {
    const groups: ts.PropertyAssignment[] = [];
    for (const task of ir.tasks) {
      const name = program.taskKeys.get(task.fn);
      if (name === undefined) continue;
      const plan = program.functions.get(task.fn)!;
      const body: ts.Statement[] = [];
      const effects = hasEffects(plan, true);
      let fieldsExpr: ts.Expression = nonNull(thisPriv('#fields'));
      if (plan.fields && program.written.size) {
        if (plan.writes) {
          body.push(
            constDecl(
              '$draft',
              f.createNewExpression(program.use('FieldDraft'), undefined, [
                snapshot(nonNull(thisPriv('#store'))),
              ])
            )
          );
          fieldsExpr = member(id('$draft'), 'current');
        } else {
          fieldsExpr = snapshot(nonNull(thisPriv('#store')));
        }
      }
      if (effects) {
        body.push(
          constDecl(
            '$signals',
            f.createNewExpression(program.use('SignalQueue'), [typeRef(program.inputsType)], [])
          )
        );
      }
      const view: ts.PropertyAssignment[] = [];
      if (plan.inputs) view.push(property('inputs', id('$inputs')));
      if (plan.writes) view.push(property('draft', id('$draft')));
      else if (plan.fields) view.push(property('fields', fieldsExpr));
      if (effects) view.push(property('signals', id('$signals')));
      if (plan.tasks) view.push(property('tasks', nonNull(thisPriv('#tasks'))));
      body.push(f.createExpressionStatement(call(id('$body'), object(view))));
      body.push(
        finishSegment(program, plan, effects, thisPriv('#owner'), nonNull(thisPriv('#store')))
      );
      const enter = call(id('$enter'), arrow([param('$body')], block(body)));
      const dispatch = call(
        program.use('dispatchAction'),
        thisPriv('#owner'),
        arrow(plan.inputs ? [param('$inputs')] : [], enter)
      );
      const group = f.createNewExpression(
        program.use('OwnedTaskGroup'),
        [typeRef(plan.taskView!), program.data.type(plan.fn.binding.type)],
        [str(task.policy), arrow([param('$enter')], dispatch)]
      );
      groups.push(atSource(property(name, group), task.source));
    }
    connectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv('#tasks'), object(groups)))
    );
  }

  // Register provided contexts BEFORE mounting child elements
  for (const [index, provider] of ir.provides.entries()) {
    const channel = program.unit.keys.get(provider.key)!;
    const plan = program.functions.get(provider.fn)!;
    const initialVal = invoke(plan, [], connectEnv);
    connectBody.push(
      atSource(
        f.createExpressionStatement(
          f.createAssignment(
            thisPriv(`#provide_${index}`),
            call(
              program.use('registerProvidedContext'),
              f.createThis(),
              member(id(channel.name), 'identity'),
              initialVal,
              member(id(channel.name), 'same')
            )
          )
        ),
        provider.source
      )
    );
  }

  // Subscribe to consumed contexts
  for (const { sourceName } of program.contexts.values()) {
    const onCtxChange: ts.Statement[] = [];
    if (ir.provides.length) {
      onCtxChange.push(f.createExpressionStatement(call(thisPriv('#updateProviders'))));
    }
    onCtxChange.push(f.createExpressionStatement(call(thisPriv('#sync'))));
    connectBody.push(
      f.createExpressionStatement(
        call(
          member(thisPriv('#unsubs'), 'push'),
          call(member(id(sourceName), 'subscribe'), arrow([], block(onCtxChange)))
        )
      )
    );
  }

  // Direct DOM node construction
  function emitBuild(node: LoweredElement, parentExpr: ts.Expression): void {
    const createCall = call(member(id('document'), 'createElement'), str(node.view.tag));
    connectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv(node.field), createCall))
    );
    const elExpr = nonNull(thisPriv(node.field));
    if (node.view.tag === 'button') {
      connectBody.push(
        f.createExpressionStatement(f.createAssignment(member(elExpr, 'type'), str('button')))
      );
    }
    if (node.view.activate !== undefined) {
      const clickBody: ts.Statement[] = [
        f.createIfStatement(
          f.createPrefixUnaryExpression(
            ts.SyntaxKind.ExclamationToken,
            call(member(thisPriv('#owner'), 'active'))
          ),
          f.createReturnStatement()
        ),
      ];
      if (node.view.disabled !== undefined) {
        const disabledPlan = program.functions.get(node.view.disabled)!;
        if (disabledPlan.inputs) {
          clickBody.push(constDecl('$inputs', publishedInputs(thisPriv('#owner'))));
        }
        if (disabledPlan.fields) {
          clickBody.push(
            constDecl(
              '$fields',
              program.written.size
                ? snapshot(nonNull(thisPriv('#store')))
                : nonNull(thisPriv('#fields'))
            )
          );
        }
        const locked = invoke(
          disabledPlan,
          [],
          fieldsAndProps(program, id('$inputs'), id('$fields'))
        );
        clickBody.push(f.createIfStatement(locked, f.createReturnStatement()));
      }
      clickBody.push(
        f.createExpressionStatement(
          call(
            program.use('observeNativeAction'),
            dispatchCall(
              program,
              node.view.activate,
              [],
              thisPriv('#owner'),
              fieldRef(),
              tasksRef()
            )
          )
        )
      );
      connectBody.push(
        f.createExpressionStatement(
          call(member(elExpr, 'addEventListener'), str('click'), arrow([], block(clickBody)))
        )
      );
    }
    for (const child of node.children) {
      if (child.kind === 'element') {
        emitBuild(child, elExpr);
      } else if (child.kind === 'text') {
        connectBody.push(
          f.createExpressionStatement(
            f.createAssignment(
              thisPriv(child.field),
              call(member(id('document'), 'createTextNode'), str(''))
            )
          )
        );
        connectBody.push(
          f.createExpressionStatement(
            call(member(elExpr, 'append'), nonNull(thisPriv(child.field)))
          )
        );
      } else {
        const body = program.unit.bodies.get(child.view.component)!;
        const factory = arrow(
          [],
          block([
            f.createExpressionStatement(
              call(
                program.use('ensureDefined'),
                id(body.component),
                member(id(body.component), 'defaultTagName')
              )
            ),
            f.createReturnStatement(f.createNewExpression(id(body.component), undefined, [])),
          ])
        );
        const slot = f.createNewExpression(
          program.use('ChildSlot'),
          [typeRef(body.propsType), typeRef(body.component)],
          [factory]
        );
        connectBody.push(
          f.createExpressionStatement(f.createAssignment(thisPriv(child.field), slot))
        );
        connectBody.push(
          f.createExpressionStatement(
            call(member(elExpr, 'append'), member(nonNull(thisPriv(child.field)), 'anchor'))
          )
        );
      }
    }
    connectBody.push(f.createExpressionStatement(call(member(parentExpr, 'append'), elExpr)));
  }

  emitBuild(dom.tree, f.createThis());
  connectBody.push(
    f.createExpressionStatement(f.createAssignment(thisPriv('#connected'), f.createTrue()))
  );
  connectBody.push(f.createExpressionStatement(call(thisPriv('#sync'))));
  for (const fn of ir.created) {
    connectBody.push(
      f.createExpressionStatement(
        call(
          program.use('observeNativeAction'),
          dispatchCall(program, fn, [], thisPriv('#owner'), fieldRef(), tasksRef())
        )
      )
    );
  }
  classMembers.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'connectedCallback',
      undefined,
      undefined,
      [],
      valueType('unit'),
      block(connectBody)
    )
  );

  // disconnectedCallback()
  const disconnectBody: ts.Statement[] = [
    f.createIfStatement(
      f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, thisPriv('#connected')),
      f.createReturnStatement()
    ),
    f.createExpressionStatement(f.createAssignment(thisPriv('#connected'), f.createFalse())),
    f.createExpressionStatement(call(member(thisPriv('#owner'), 'release'))),
  ];
  if (program.taskKeys.size) {
    for (const name of program.taskKeys.values()) {
      disconnectBody.push(
        f.createExpressionStatement(
          optCall(
            f.createPropertyAccessChain(
              thisPriv('#tasks'),
              f.createToken(ts.SyntaxKind.QuestionDotToken),
              name
            ),
            'dispose'
          )
        )
      );
    }
    disconnectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv('#tasks'), id('undefined')))
    );
  }
  for (const child of dom.children) {
    disconnectBody.push(f.createExpressionStatement(optCall(thisPriv(child.field), 'dispose')));
    disconnectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv(child.field), id('undefined')))
    );
  }
  if (program.written.size || program.contexts.size) {
    disconnectBody.push(
      f.createForOfStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration('$unsub')],
          ts.NodeFlags.Const
        ),
        thisPriv('#unsubs'),
        f.createExpressionStatement(call(id('$unsub')))
      )
    );
    disconnectBody.push(
      f.createExpressionStatement(
        f.createAssignment(member(thisPriv('#unsubs'), 'length'), f.createNumericLiteral(0))
      )
    );
  }
  for (const index of ir.provides.keys()) {
    disconnectBody.push(
      f.createExpressionStatement(optCall(thisPriv(`#provide_${index}`), 'dispose'))
    );
    disconnectBody.push(
      f.createExpressionStatement(
        f.createAssignment(thisPriv(`#provide_${index}`), id('undefined'))
      )
    );
  }
  disconnectBody.push(f.createExpressionStatement(optCall(thisPriv(dom.tree.field), 'remove')));
  for (const el of dom.elements) {
    disconnectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv(el.field), id('undefined')))
    );
  }
  for (const txt of dom.texts) {
    disconnectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv(txt.field), id('undefined')))
    );
  }
  if (ir.projections.length) {
    disconnectBody.push(
      f.createExpressionStatement(call(member(thisPriv('#appliedAppearance'), 'clear')))
    );
  }
  if (program.fixed.length) {
    disconnectBody.push(
      f.createExpressionStatement(f.createAssignment(thisPriv('#checked'), id('undefined')))
    );
  }
  if (ir.fields.length) {
    disconnectBody.push(
      f.createExpressionStatement(
        f.createAssignment(thisPriv(program.written.size ? '#store' : '#fields'), id('undefined'))
      )
    );
  }
  classMembers.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      'disconnectedCallback',
      undefined,
      undefined,
      [],
      valueType('unit'),
      block(disconnectBody)
    )
  );

  // #updateProviders()
  if (ir.provides.length) {
    const updateBody: ts.Statement[] = [
      f.createIfStatement(
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          call(member(thisPriv('#owner'), 'active'))
        ),
        f.createReturnStatement()
      ),
    ];
    const providerPlans = ir.provides.map((p) => program.functions.get(p.fn)!);
    if (providerPlans.some((p) => p.inputs)) {
      updateBody.push(constDecl('$inputs', publishedInputs(thisPriv('#owner'))));
    }
    if (providerPlans.some((p) => p.fields)) {
      updateBody.push(
        constDecl(
          '$fields',
          program.written.size
            ? snapshot(nonNull(thisPriv('#store')))
            : nonNull(thisPriv('#fields'))
        )
      );
    }
    const env = fieldsAndProps(program, id('$inputs'), id('$fields'));
    for (const [index, provider] of ir.provides.entries()) {
      const plan = program.functions.get(provider.fn)!;
      updateBody.push(
        f.createExpressionStatement(
          optCall(thisPriv(`#provide_${index}`), 'publish', invoke(plan, [], env))
        )
      );
    }
    classMembers.push(
      f.createMethodDeclaration(
        undefined,
        undefined,
        priv('#updateProviders'),
        undefined,
        undefined,
        [],
        valueType('unit'),
        block(updateBody)
      )
    );
  }

  // #sync() — direct in-place DOM updates
  const syncBody: ts.Statement[] = [
    f.createIfStatement(
      f.createBinaryExpression(
        f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, thisPriv('#connected')),
        ts.SyntaxKind.BarBarToken,
        f.createPrefixUnaryExpression(
          ts.SyntaxKind.ExclamationToken,
          call(member(thisPriv('#owner'), 'active'))
        )
      ),
      f.createReturnStatement()
    ),
  ];
  const renderFns = [
    ...program.viewBindings.filter((b) => b.role !== 'activate').map((b) => b.fn),
    ...ir.projections.map((p) => p.fn),
  ];
  const syncReadsInputs =
    ir.projections.length > 0 || renderFns.some((fn) => program.functions.get(fn)!.inputs);
  const syncReadsFields = renderFns.some((fn) => program.functions.get(fn)!.fields);
  if (syncReadsInputs) {
    syncBody.push(constDecl('$inputs', publishedInputs(thisPriv('#owner'))));
  }
  if (syncReadsFields) {
    syncBody.push(
      constDecl(
        '$fields',
        program.written.size ? snapshot(nonNull(thisPriv('#store'))) : nonNull(thisPriv('#fields'))
      )
    );
  }
  const syncEnv: Environment = fieldsAndProps(program, id('$inputs'), id('$fields'));

  for (const el of dom.elements) {
    const elExpr = nonNull(thisPriv(el.field));
    if (el.view.style !== undefined) {
      const tokens = invoke(program.functions.get(el.view.style)!, [], syncEnv);
      const clsExpr = call(member(tokens, 'join'), str(' '));
      syncBody.push(
        f.createExpressionStatement(f.createAssignment(member(elExpr, 'className'), clsExpr))
      );
    }
    if (el.view.disabled !== undefined) {
      const disabledExpr = invoke(program.functions.get(el.view.disabled)!, [], syncEnv);
      syncBody.push(
        f.createExpressionStatement(f.createAssignment(member(elExpr, 'disabled'), disabledExpr))
      );
    }
    if (el.view === ir.view && ir.projections.length) {
      const callback = member(program.hostInputs(id('$inputs')), 'appearance');
      const projection = object(
        ir.projections.map(({ name, fn }) =>
          property(name, invoke(program.functions.get(fn)!, [], syncEnv))
        )
      );
      const styleExpr = f.createCallChain(
        callback,
        f.createToken(ts.SyntaxKind.QuestionDotToken),
        undefined,
        [call(member(id('Object'), 'freeze'), projection)]
      );
      syncBody.push(
        f.createExpressionStatement(
          call(program.use('applyAppearance'), elExpr, thisPriv('#appliedAppearance'), styleExpr)
        )
      );
    }
  }
  for (const txt of dom.texts) {
    const txtExpr = nonNull(thisPriv(txt.field));
    const textVal = invoke(program.functions.get(txt.view.value)!, [], syncEnv);
    syncBody.push(
      f.createExpressionStatement(f.createAssignment(member(txtExpr, 'data'), textVal))
    );
  }
  for (const child of dom.children) {
    const slotExpr = nonNull(thisPriv(child.field));
    const keyVal = invoke(program.functions.get(child.view.key)!, [], syncEnv);
    const childProps = object(
      child.view.props.map((p) =>
        atSource(property(p.name, invoke(program.functions.get(p.fn)!, [], syncEnv)), p.source)
      )
    );
    syncBody.push(f.createExpressionStatement(call(member(slotExpr, 'sync'), keyVal, childProps)));
  }
  classMembers.push(
    f.createMethodDeclaration(
      undefined,
      undefined,
      priv('#sync'),
      undefined,
      undefined,
      [],
      valueType('unit'),
      block(syncBody)
    )
  );

  const heritage: ts.HeritageClause[] = [
    f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
      f.createExpressionWithTypeArguments(id('HTMLElement'), undefined),
    ]),
  ];
  if (program.hasHandle) {
    heritage.push(
      f.createHeritageClause(ts.SyntaxKind.ImplementsKeyword, [
        f.createExpressionWithTypeArguments(id(program.handleType), undefined),
      ])
    );
  }
  const classDecl = f.createClassDeclaration(
    undefined,
    program.component,
    undefined,
    heritage,
    classMembers
  );

  const exports = [
    semanticExport(program.component, ir.name),
    semanticExport(program.propsType, `${ir.name}Props`, true),
  ];
  if (ir.projections.length) {
    exports.push(semanticExport(program.projectionType, `${ir.name}Projection`, true));
  }
  if (program.hasHandle) {
    exports.push(semanticExport(program.handleType, `${ir.name}Handle`, true));
  }
  return [
    atSource(classDecl, ir.source),
    f.createExportDeclaration(undefined, false, f.createNamedExports(exports)),
  ];
}
