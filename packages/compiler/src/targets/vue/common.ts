import ts from 'typescript';
import type { InputBinding, ValueType } from '../component-ir.ts';
import { arrow, atSource, f, id, object, param, property, signature, typeRef, valueType } from '../typescript/ast.ts';
import { isData } from '../typescript/data.ts';
import type { TsProgram } from '../typescript/program.ts';
import { fixedCheck, hasInputs, publicParameters } from '../typescript/surface.ts';

/** What the appearance callback returns on this version of Vue. */
export type StyleType = (program: TsProgram) => ts.TypeNode;

/** The public types a consumer names: the projection and the exposed handle. */
export function publicTypes(program: TsProgram): ts.Statement[] {
  const { ir } = program;
  const statements: ts.Statement[] = [];
  if (ir.projections.length) {
    const projected = ir.projections.map(({ name, fn }) => {
      const { binding } = program.functions.get(fn)!.fn;
      return atSource(signature(name, program.data.type(binding.type)), binding.source);
    });
    statements.push(f.createInterfaceDeclaration(undefined, program.projectionType, undefined, undefined, projected));
  }
  if (program.hasHandle) {
    const projection = ir.projections.length ? [f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [f.createExpressionWithTypeArguments(id(program.projectionType), undefined)])] : undefined;
    const actions = ir.actions.map(({ name, fn }) => {
      const behavior = program.functions.get(fn)!.fn;
      const type = f.createFunctionTypeNode(undefined, publicParameters(program, behavior.params), program.useType('ActionDispatch'));
      return atSource(signature(name, type), behavior.binding.source);
    });
    statements.push(f.createInterfaceDeclaration(undefined, program.handleType, undefined, projection, actions));
  }
  return statements;
}


export function appearanceType(program: TsProgram, style: StyleType): ts.TypeNode {
  return f.createFunctionTypeNode(undefined, [param('projection', typeRef(program.projectionType))], style(program));
}

/** The inputs an action and the view read: props with their declared presence,
 * and one listener per signal. */
export function inputsType(program: TsProgram, style: StyleType, signalsAreInputs: boolean): ts.Statement[] {
  const { ir } = program;
  if (!hasInputs(program)) return [];
  const members = ir.props.map(prop => atSource(signature(prop.name, program.data.type(prop.type)), prop.source));
  for (const signal of signalsAreInputs ? ir.signals : []) {
    const listener = f.createFunctionTypeNode(undefined, [param('value', program.data.type(signal.type))], valueType('unit'));
    members.push(atSource(signature(program.callbacks.get(signal.id)!, listener), signal.source));
  }
  if (ir.projections.length) members.push(signature('appearance', f.createUnionTypeNode([appearanceType(program, style), f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)])));
  const statements: ts.Statement[] = [f.createInterfaceDeclaration(undefined, program.inputsType, undefined, undefined, members)];
  if (program.fixed.length) statements.push(fixedCheck(program, typeRef(program.inputsType)));
  return statements;
}

const constructors: Record<string, string> = { bool: 'Boolean', number: 'Number', text: 'String', tokens: 'Array' };

/** Vue checks a prop's runtime type by constructor in development builds. */
function constructorOf(program: TsProgram, type: ValueType): string {
  if (!isData(type)) return constructors[type] ?? 'Object';
  const definition = program.data.definition(type);
  if (definition.kind === 'presence') return constructorOf(program, definition.value);
  return definition.kind === 'text-literal' ? 'String' : 'Object';
}

function propOption(program: TsProgram, prop: InputBinding): ts.Expression {
  const payload = program.data.presence(prop.type);
  const declared = program.data.type(payload ?? prop.type);
  const type = f.createAsExpression(id(constructorOf(program, prop.type)), program.useType('PropType', declared));
  const options = [property('type', type)];
  // An omitted prop arrives as undefined. Stating that default also keeps Vue from
  // casting an absent boolean to false.
  if (payload !== undefined) options.push(property('default', id('undefined')));
  else if (!prop.default) options.push(property('required', f.createTrue()));
  else {
    const literal = program.literal(prop.default);
    options.push(property('default', prop.default.kind === 'tokens' ? arrow([], literal) : literal));
  }
  return object(options);
}


/** The `props` option: every declared prop, and the appearance callback where the component projects state. */
export function propOptions(program: TsProgram, style: StyleType): ts.PropertyAssignment[] {
  const props = program.ir.props.map(prop => atSource(property(prop.name, propOption(program, prop)), prop.source));
  if (program.ir.projections.length) {
    const type = f.createAsExpression(id('Function'), program.useType('PropType', appearanceType(program, style)));
    props.push(property('appearance', object([property('type', type), property('default', id('undefined'))])));
  }
  return props;
}
