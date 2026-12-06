import { hasSlot } from '../view.ts';
import { focusSignature, traitProps } from '../typescript/traits.ts';
import ts from 'typescript';
import { anatomyInputs, claims, participantType } from '../typescript/anatomy.ts';
import type { Binding, InputBinding } from '../component-ir.ts';
import {
  atSource,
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
  signature,
  str,
  typeRef,
  valueType,
} from '../typescript/ast.ts';
import { invoke } from '../typescript/behavior.ts';
import type { TsProgram } from '../typescript/program.ts';
import {
  fixedCheck,
  hasInputs,
  hostPropType,
  publicParameters,
  readAppearanceInput,
  readHostInput,
} from '../typescript/surface.ts';

export { hasInputs, publicParameters };

/** React distinguishes omitted props from explicit values via own-property presence. */
export function readProp(
  program: TsProgram,
  binding: InputBinding,
  props: ts.Expression
): ts.Expression {
  const present =
    binding.controlMode === 'dynamic'
      ? undefined
      : call(member(id('Object'), 'hasOwn'), props, str(binding.name));
  return readHostInput(program, binding, member(props, binding.name), present);
}

export function publicSurface(program: TsProgram): ts.Statement[] {
  const { ir } = program;
  const statements: ts.Statement[] = [];
  const props = ir.props.map((p) => {
    const payload = program.data.presence(p.type);
    return atSource(
      signature(p.name, hostPropType(program, p), payload !== undefined || p.default !== undefined),
      p.source
    );
  });
  if (program.unit.windowRenderers.has(ir.id))
    props.push(
      signature(
        'renderItem',
        f.createFunctionTypeNode(
          undefined,
          [param('key', valueType('text'))],
          program.useType('ReactNode')
        )
      )
    );
  if (hasSlot(ir.view)) props.push(signature('children', program.useType('ReactNode'), true));
  for (const [name, type] of traitProps(program)) props.push(signature(name, type, true));
  for (const signal of ir.signals) {
    const callback = f.createFunctionTypeNode(
      undefined,
      [param('value', program.data.type(signal.type))],
      valueType('unit')
    );
    props.push(
      atSource(signature(program.callbacks.get(signal.id)!, callback, true), signal.source)
    );
  }
  if (ir.projections.length) {
    const projected = ir.projections.map(({ name, fn }) => {
      const { binding } = program.functions.get(fn)!.fn;
      return atSource(signature(name, program.data.type(binding.type)), binding.source);
    });
    statements.push(
      f.createInterfaceDeclaration(
        undefined,
        program.projectionType,
        undefined,
        undefined,
        projected
      )
    );
    const appearance = f.createFunctionTypeNode(
      undefined,
      [param('projection', typeRef(program.projectionType))],
      program.useType('CSSProperties')
    );
    props.push(signature('appearance', appearance, true));
  }
  if (program.hasHandle)
    props.push(signature('ref', program.useType('Ref', typeRef(program.handleType)), true));
  statements.push(
    f.createInterfaceDeclaration(undefined, program.propsType, undefined, undefined, props)
  );
  if (program.hasHandle) {
    const extendsProjection = ir.projections.length
      ? [
          f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
            f.createExpressionWithTypeArguments(id(program.projectionType), undefined),
          ]),
        ]
      : undefined;
    const actions = ir.actions.map(({ name, fn }) => {
      const behavior = program.functions.get(fn)!.fn;
      const actionType = f.createFunctionTypeNode(
        undefined,
        publicParameters(program, behavior.params),
        program.useType('ActionDispatch')
      );
      return atSource(signature(name, actionType), behavior.binding.source);
    });
    statements.push(
      f.createInterfaceDeclaration(undefined, program.handleType, undefined, extendsProjection, [
        ...actions,
        ...focusSignature(program),
      ])
    );
  }
  return statements;
}

export function appearanceInput(program: TsProgram): ts.Expression {
  return readAppearanceInput(program, member(id('$props'), 'appearance'));
}

/** Snapshot host values once on entry. A published handle never reads mutable host getters. */
export function inputReader(program: TsProgram): ts.Statement[] {
  if (!program.groupsInputs) return [];
  const statements: ts.Statement[] = [];
  let hostType: ts.TypeNode = f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword);
  if (hasInputs(program)) {
    const items = program.ir.props.map((p) => property(p.name, readProp(program, p, id('$props'))));
    items.push(...anatomyInputs(program));
    for (const [name] of traitProps(program))
      items.push(property(name, member(id('$props'), name)));
    for (const signal of program.ir.signals) {
      const name = program.callbacks.get(signal.id)!;
      const listener = member(id('$props'), name);
      items.push(
        property(
          name,
          program.unit.trustedHostTypes
            ? listener
            : call(program.use('readCallback'), listener, str(`${program.ir.name}.${name}`))
        )
      );
    }
    if (program.fixed.length && program.ir.projections.length)
      items.push(property('appearance', appearanceInput(program)));
    statements.push(
      declaration(
        program.readInputs,
        [
          param('$props', typeRef(program.propsType)),
          ...claims(program).map((c) =>
            param(`$${c.slot}`, participantType(program, c.table, c.role))
          ),
        ],
        undefined,
        [f.createReturnStatement(object(items))]
      )
    );
    hostType = typeRef('ReturnType', f.createTypeQueryNode(id(program.readInputs)));
  }
  if (
    program.hasOwner ||
    program.taskKeys.size ||
    program.observation.inputDependencies.length ||
    (program.fixed.length && !program.contexts.size)
  ) {
    let inputType: ts.TypeNode = hostType;
    if (program.contexts.size) {
      const members = hasInputs(program) ? [signature('host', hostType)] : [];
      for (const { binding, sourceName, snapshotKey } of program.contexts.values()) {
        members.push(
          signature(sourceName, program.useType('ContextValue', program.data.type(binding.type)))
        );
        if (snapshotKey) members.push(signature(snapshotKey, program.data.type(binding.type)));
      }
      inputType = f.createTypeLiteralNode(members);
    }
    statements.push(
      f.createTypeAliasDeclaration(undefined, program.inputsType, undefined, inputType)
    );
  }
  if (program.fixed.length)
    statements.push(
      fixedCheck(program, program.contexts.size ? hostType : typeRef(program.inputsType))
    );
  // The host-state lowering calls the published callback directly.
  for (const signal of program.host ? [] : program.ir.signals) {
    const listener = program.listeners.get(signal.id);
    if (listener === undefined) continue;
    const callback = member(program.hostInputs(id('$inputs')), program.callbacks.get(signal.id)!);
    const getListener = declaration(
      listener,
      [param('$inputs', typeRef(program.inputsType))],
      undefined,
      [f.createReturnStatement(callback)]
    );
    statements.push(atSource(getListener, signal.source));
  }
  return statements;
}

export function initializerInputs(program: TsProgram): Binding[] {
  const inputs = new Set<string>();
  for (const { init } of program.ir.fields) {
    for (const binding of program.functions.get(init)!.captures)
      if (program.props.has(binding) || program.contexts.has(binding)) inputs.add(binding);
  }
  return Array.from(inputs, (binding) => program.binding(binding));
}

export function fieldStorage(program: TsProgram): ts.Statement[] {
  if (!program.ir.fields.length) return [];
  const { fields } = program.ir;
  const names = program.names.scope();
  const available = new Map<string, string>();
  const parameters = initializerInputs(program).map((binding) => {
    const name = names.take(binding.name);
    available.set(binding.id, name);
    return param(name, program.data.type(binding.type));
  });
  const members: ts.TypeElement[] = [];
  const initializers: ts.Statement[] = [];
  const values: ts.PropertyAssignment[] = [];
  for (const { binding, init } of fields) {
    const field = program.fieldKeys.get(binding.id)!;
    members.push(
      program.written.has(binding.id)
        ? f.createPropertySignature(
            undefined,
            key(field),
            undefined,
            program.data.type(binding.type)
          )
        : signature(field, program.data.type(binding.type))
    );
    const name = names.take(binding.name);
    const value = invoke(program.functions.get(init)!, [], {
      read: (dep) => id(available.get(dep)!),
    });
    initializers.push(atSource(constDecl(name, value), binding.source));
    available.set(binding.id, name);
    values.push(property(field, id(name)));
  }
  initializers.push(f.createReturnStatement(object(values)));
  const statements: ts.Statement[] = [
    f.createInterfaceDeclaration(undefined, program.fieldsType, undefined, undefined, members),
    declaration(program.initFields, parameters, typeRef(program.fieldsType), initializers),
  ];
  if (program.written.size) {
    const comparisons: ts.Expression[] = Array.from(program.written, (dep) => {
      const field = program.fieldKeys.get(dep)!;
      return program.data.compare(
        program.fields.get(dep)!.type,
        member(id('$before'), field),
        member(id('$after'), field),
        true
      );
    });
    const same = comparisons.reduce((lhs, rhs) =>
      f.createBinaryExpression(lhs, ts.SyntaxKind.AmpersandAmpersandToken, rhs)
    );
    statements.push(
      declaration(
        program.sameFields,
        [
          param('$before', typeRef(program.fieldsType)),
          param('$after', typeRef(program.fieldsType)),
        ],
        valueType('bool'),
        [f.createReturnStatement(same)]
      )
    );
  }
  return statements;
}
