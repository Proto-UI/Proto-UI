import ts from 'typescript';
import type { Binding } from '../component-ir.ts';
import { atSource, declaration, f, id, member, param, str, valueType } from './ast.ts';
import { origin, type TsProgram } from './program.ts';

export function publicParameters(program: TsProgram, bindings: readonly Binding[]): ts.ParameterDeclaration[] {
  const names = program.names.scope();
  return bindings.map((binding) => param(names.take(binding.name), program.data.type(binding.type)));
}

export function hasInputs(program: TsProgram): boolean {
  return program.ir.props.length + program.ir.signals.length > 0;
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
