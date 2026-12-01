import ts from 'typescript';
import type { Binding, InputBinding } from '../component-ir.ts';
import { atSource, call, declaration, f, id, member, param, str, valueType } from './ast.ts';
import { origin, type TsProgram } from './program.ts';

export function publicParameters(program: TsProgram, bindings: readonly Binding[]): ts.ParameterDeclaration[] {
  const names = program.names.scope();
  return bindings.map((binding) => param(names.take(binding.name), program.data.type(binding.type)));
}

export function hasInputs(program: TsProgram): boolean {
  return program.ir.props.length + program.ir.signals.length + program.ir.projections.length > 0;
}

/** A native host's prop option does not establish a Proto value domain or own
 * a composite snapshot. Check every value at the boundary before it enters IR. */
export function readHostInput(program: TsProgram, prop: InputBinding, raw: ts.Expression): ts.Expression {
  const absent = f.createBinaryExpression(raw, ts.SyntaxKind.EqualsEqualsEqualsToken, id('undefined'));
  const payload = program.data.presence(prop.type);
  const present = payload === undefined
    ? program.guard(prop, raw)
    : call(program.use('presentInput'), program.data.read(payload, raw, origin(prop)));
  const omitted = payload !== undefined ? program.use('omittedInput')
    : prop.default ? program.literal(prop.default) : call(program.use('missingInput'), origin(prop));
  return f.createConditionalExpression(absent, undefined, omitted, undefined, present);
}

export function readAppearanceInput(program: TsProgram, raw: ts.Expression): ts.Expression {
  const { file, start, end } = program.ir.source;
  return call(program.use('readCallback'), raw, str(`${file}:${start}-${end} (appearance)`));
}

/** A fixed input keeps the presence it had when the instance was created. */
export function fixedCheck(program: TsProgram, checkedType: ts.TypeNode): ts.Statement {
  const checks = program.fixed.map(binding => {
    const kind = (input: string) => member(member(id(input), binding.name), 'kind');
    const changed = f.createBinaryExpression(kind('$before'), ts.SyntaxKind.ExclamationEqualsEqualsToken, kind('$after'));
    const error = f.createNewExpression(program.use('HostValueError'), undefined, [str('the same input presence for this instance'), origin(binding)]);
    return atSource(f.createIfStatement(changed, f.createThrowStatement(error)), binding.source);
  });
  return declaration(program.checkFixed, [param('$before', checkedType), param('$after', checkedType)], valueType('unit'), checks);
}
