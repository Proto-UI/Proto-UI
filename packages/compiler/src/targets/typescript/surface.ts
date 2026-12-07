import ts from 'typescript';
import type { Binding, InputBinding } from '../component-ir.ts';
import { atSource, call, declaration, f, id, member, param, str, valueType } from './ast.ts';
import { isData } from './data.ts';
import { origin, type TsProgram } from './program.ts';

export function publicParameters(
  program: TsProgram,
  bindings: readonly Binding[]
): ts.ParameterDeclaration[] {
  const names = program.names.scope();
  return bindings.map((binding) =>
    param(names.take(binding.name), program.data.type(binding.type))
  );
}

export function hasInputs(program: TsProgram): boolean {
  return (
    !!program.ir.anatomy ||
    !!program.ir.traits?.trigger ||
    !!program.ir.traits?.controlLabel ||
    !!program.ir.traits?.preferences ||
    !!program.ir.presentation?.some((op) => op.kind === 'material') ||
    program.ir.props.length + program.ir.signals.length + program.ir.projections.length > 0
  );
}

export function hostPropType(program: TsProgram, prop: InputBinding): ts.TypeNode {
  return prop.options
    ? f.createUnionTypeNode(prop.options.map((key) => f.createLiteralTypeNode(str(key))))
    : program.data.type(program.data.presence(prop.type) ?? prop.type);
}

/** React signals presence via own properties; Vue and custom elements treat undefined as omitted. */
export function readHostInput(
  program: TsProgram,
  prop: InputBinding,
  raw: ts.Expression,
  own?: ts.Expression
): ts.Expression {
  const payload = program.data.presence(prop.type);
  const type = payload ?? prop.type;
  const trusted = program.unit.trustedHostTypes;
  const scalar =
    type === 'bool' ||
    type === 'number' ||
    (isData(type) && program.data.definition(type).kind === 'text-literal');
  let value = prop.options
    ? call(
        program.use('readEnum'),
        raw,
        f.createArrayLiteralExpression(prop.options.map(str)),
        origin(program.ir.name, prop)
      )
    : trusted && scalar
      ? raw
      : program.data.read(type, raw, origin(program.ir.name, prop));
  // Vue already applies declared defaults; custom elements may still be unset at mount even when a setter exists.
  if (trusted && payload === undefined && !program.unit.host.lateProps && (!own || !prop.default))
    return value;
  const missing = () => call(program.use('missingInput'), origin(program.ir.name, prop));
  // React allows passing undefined explicitly, which differs from omitting an optional prop.
  if (own && trusted && scalar)
    value = f.createBinaryExpression(raw, ts.SyntaxKind.QuestionQuestionToken, missing());
  const present = payload === undefined ? value : call(program.use('presentInput'), value);
  const omitted =
    payload !== undefined
      ? program.use('omittedInput')
      : prop.default
        ? program.literal(prop.default)
        : missing();
  if (own) return f.createConditionalExpression(own, undefined, present, undefined, omitted);
  const absent = f.createStrictEquality(raw, id('undefined'));
  return f.createConditionalExpression(absent, undefined, omitted, undefined, present);
}

export function readAppearanceInput(program: TsProgram, raw: ts.Expression): ts.Expression {
  if (program.unit.trustedHostTypes) return raw;
  return call(program.use('readCallback'), raw, str(`${program.ir.name}.appearance`));
}

/** A fixed input keeps the presence it had when the instance was created. */
export function fixedCheck(program: TsProgram, checkedType: ts.TypeNode): ts.Statement {
  const checks = program.fixed.map((binding) => {
    const kind = (input: string) => member(member(id(input), binding.name), 'kind');
    const changed = f.createBinaryExpression(
      kind('$before'),
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      kind('$after')
    );
    const error = f.createNewExpression(program.use('HostValueError'), undefined, [
      str('the same input presence for this instance'),
      origin(program.ir.name, binding),
    ]);
    return atSource(f.createIfStatement(changed, f.createThrowStatement(error)), binding.source);
  });
  return declaration(
    program.checkFixed,
    [param('$before', checkedType), param('$after', checkedType)],
    valueType('unit'),
    checks
  );
}
