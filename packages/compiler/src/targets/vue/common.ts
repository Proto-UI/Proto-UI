import { traitProps, focusSignature } from '../typescript/traits.ts';
import ts from 'typescript';
import { anatomyInputTypes } from '../typescript/anatomy.ts';
import type { InputBinding } from '../component-ir.ts';
import { unsupportedHostName } from '../validation/diagnostic.ts';
import {
  type Names,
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
  signature,
  typeRef,
  valueType,
} from '../typescript/ast.ts';
import type { FunctionPlan, TsProgram } from '../typescript/program.ts';
import { inputPublication, observationSnapshot } from '../typescript/observers.ts';
import type { FieldWrite, SegmentHost } from '../typescript/segments.ts';
import { fixedCheck, hasInputs, hostPropType, publicParameters } from '../typescript/surface.ts';

/** What the appearance callback returns on this version of Vue. */
export type StyleType = (program: TsProgram) => ts.TypeNode;

/** Whether a behavior reads a prop. A Vue host hands Context down through its own
 * provider, so only a prop needs the accepted inputs. */
export function readsProps(program: TsProgram, behavior: FunctionPlan): boolean {
  return [...behavior.captures].some((dep) => program.props.has(dep));
}

export function vuePropName(name: string): string {
  return name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
}

/** Subscribe to compile-time selected props and Context values; one input update shares a single snapshot. */
export function watchInputs(
  program: TsProgram,
  host: SegmentHost,
  owner: ts.Expression,
  props: ts.Expression,
  vue3: boolean
): ts.Statement[] {
  const deps = program.observation.inputDependencies;
  if (!deps.length) return [];
  const sources = [...new Set([...deps, ...program.fixed.map((prop) => prop.id)])].map((dep) => {
    const prop = program.props.get(dep);
    return prop ? member(props, vuePropName(prop.name)) : host.field(dep);
  });
  const read = observationSnapshot(program, call(member(owner, 'read')), host.field);
  const previous = id(program.names.take('previousInputs'));
  const callback = arrow(
    [],
    block([
      constDecl('$before', previous),
      constDecl('$after', read),
      f.createExpressionStatement(f.createAssignment(previous, id('$after'))),
      f.createExpressionStatement(
        call(inputPublication(program, host, owner), id('$before'), id('$after'))
      ),
    ])
  );
  return [
    f.createVariableStatement(
      undefined,
      f.createVariableDeclarationList(
        [f.createVariableDeclaration(previous, undefined, undefined, read)],
        ts.NodeFlags.Let
      )
    ),
    f.createExpressionStatement(
      call(
        vue3 ? program.use('watch') : member(props, '$watch'),
        vue3
          ? f.createArrayLiteralExpression(sources.map((source) => arrow([], source)))
          : arrow([], f.createArrayLiteralExpression(sources)),
        callback
      )
    ),
  ];
}

/** The public types a consumer names: the projection and the exposed handle. */
export function publicTypes(program: TsProgram): ts.Statement[] {
  const { ir } = program;
  const statements: ts.Statement[] = [];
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
  }
  if (program.hasHandle) {
    const projection = ir.projections.length
      ? [
          f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
            f.createExpressionWithTypeArguments(id(program.projectionType), undefined),
          ]),
        ]
      : undefined;
    const actions = ir.actions.map(({ name, fn }) => {
      const behavior = program.functions.get(fn)!.fn;
      const type = f.createFunctionTypeNode(
        undefined,
        publicParameters(program, behavior.params),
        program.useType('ActionDispatch')
      );
      return atSource(signature(name, type), behavior.binding.source);
    });
    statements.push(
      f.createInterfaceDeclaration(undefined, program.handleType, undefined, projection, [
        ...actions,
        ...focusSignature(program),
      ])
    );
  }
  return statements;
}

export function appearanceType(program: TsProgram, style: StyleType): ts.TypeNode {
  return f.createFunctionTypeNode(
    undefined,
    [param('projection', typeRef(program.projectionType))],
    style(program)
  );
}

/** The inputs an action and the view read: props with their declared presence,
 * and one listener per signal. */
export function inputsType(
  program: TsProgram,
  style: StyleType,
  signalsAreInputs: boolean
): ts.Statement[] {
  const { ir } = program;
  if (!hasInputs(program)) return [];
  const members = ir.props.map((prop) =>
    atSource(signature(prop.name, program.data.type(prop.type)), prop.source)
  );
  members.push(...anatomyInputTypes(program));
  for (const [name, type] of traitProps(program)) members.push(signature(name, type, true));
  for (const signal of signalsAreInputs ? ir.signals : []) {
    const listener = f.createFunctionTypeNode(
      undefined,
      [param('value', program.data.type(signal.type))],
      valueType('unit')
    );
    members.push(atSource(signature(program.callbacks.get(signal.id)!, listener), signal.source));
  }
  if (ir.projections.length)
    members.push(
      signature(
        'appearance',
        f.createUnionTypeNode([
          appearanceType(program, style),
          f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
        ])
      )
    );
  const statements: ts.Statement[] = [
    f.createInterfaceDeclaration(undefined, program.inputsType, undefined, undefined, members),
  ];
  if (program.fixed.length) statements.push(fixedCheck(program, typeRef(program.inputsType)));
  return statements;
}

function propOption(program: TsProgram, prop: InputBinding): ts.Expression {
  const payload = program.data.presence(prop.type);
  const declared = hostPropType(program, prop);
  // The shared input reader validates the actual Proto domain. A native Boolean
  // constructor would first coerce an empty host string to true and lose it.
  const type = f.createAsExpression(
    f.createAsExpression(f.createNull(), f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
    program.useType('PropType', declared)
  );
  const options = [property('type', type)];
  // An omitted prop arrives as undefined. Stating that default also keeps Vue from
  // casting an absent boolean to false.
  if (payload !== undefined) options.push(property('default', id('undefined')));
  else if (!prop.default) options.push(property('required', f.createTrue()));
  else {
    const literal = program.literal(prop.default);
    options.push(
      property('default', prop.default.kind === 'tokens' ? arrow([], literal) : literal)
    );
  }
  return object(options);
}

/** The `props` option: every declared prop, and the appearance callback where the component projects state. */
export function propOptions(program: TsProgram, style: StyleType): ts.PropertyAssignment[] {
  const props = program.ir.props.map((prop) => {
    const name = vuePropName(prop.name);
    if (vuePropName(name) !== name) {
      unsupportedHostName(
        program.unit.host.target,
        prop.name,
        prop.source,
        'Vue would normalize this name again. Give the public input a stable prop name.',
        [prop.id]
      );
    }
    return atSource(property(name, propOption(program, prop)), prop.source);
  });
  for (const [name, type] of traitProps(program))
    props.push(
      property(
        name,
        object([
          property('type', f.createAsExpression(id('Object'), program.useType('PropType', type))),
          property('default', id('undefined')),
        ])
      )
    );
  if (program.ir.projections.length) {
    const type = f.createAsExpression(
      id('Function'),
      program.useType('PropType', appearanceType(program, style))
    );
    props.push(
      property('appearance', object([property('type', type), property('default', id('undefined'))]))
    );
  }
  return props;
}

/**
 * A publication cell on Vue: fields that publish together are one frozen record
 * in one reactive value, so a watcher that runs inside the write sees a commit whole.
 */
export interface VueCell {
  /** Instance member that holds the record. */
  readonly member: string;
  /** Module type of the record. */
  readonly type: string;
  /** Field IDs in declaration order. */
  readonly fields: readonly string[];
}

/** Name each cell and index it by its fields. */
export function planCells(
  program: TsProgram,
  cells: readonly (readonly string[])[],
  members: Names
): ReadonlyMap<string, VueCell> {
  const byField = new Map<string, VueCell>();
  for (const fields of cells) {
    const cell: VueCell = {
      member: members.take('state'),
      type: program.names.take(`${program.component}State`),
      fields,
    };
    for (const field of fields) byField.set(field, cell);
  }
  return byField;
}

/** The record type of each cell. */
export function cellTypes(program: TsProgram, cells: ReadonlyMap<string, VueCell>): ts.Statement[] {
  return [...new Set(cells.values())].map((cell) =>
    f.createInterfaceDeclaration(
      undefined,
      cell.type,
      undefined,
      undefined,
      cell.fields.map((field) => {
        const binding = program.fields.get(field)!;
        return atSource(
          signature(program.fieldKeys.get(field)!, program.data.type(binding.type)),
          binding.source
        );
      })
    )
  );
}

/** A new record for a cell. A name that already spells its key is written once. */
export function cellRecord(
  program: TsProgram,
  values: readonly FieldWrite[],
  rest?: ts.Expression
): ts.Expression {
  const members: ts.ObjectLiteralElementLike[] = rest ? [f.createSpreadAssignment(rest)] : [];
  for (const { field, value } of values) {
    const name = program.fieldKeys.get(field)!;
    members.push(
      ts.isIdentifier(value) && value.text === name
        ? f.createShorthandPropertyAssignment(name)
        : property(name, value)
    );
  }
  return call(member(id('Object'), 'freeze'), object(members));
}

/** Whether printing an expression twice reads the same value twice. */
function repeatable(value: ts.Expression): boolean {
  if (ts.isPropertyAccessExpression(value)) return repeatable(value.expression);
  return ts.isIdentifier(value) || ts.isLiteralExpression(value);
}

/**
 * Publish one publication point. The fields of a cell become one write of a new
 * record, made only when some field changed by Proto sameness: a new record
 * always notifies, so the comparison is what keeps an unchanged commit silent.
 * `record` is the held record of a cell, as an expression that can be assigned.
 */
export function publishCells(
  program: TsProgram,
  cells: ReadonlyMap<string, VueCell>,
  record: (cell: VueCell) => ts.Expression,
  writes: readonly FieldWrite[],
  single: (write: FieldWrite) => ts.Statement[],
  within: Names
): ts.Statement[] {
  const out: ts.Statement[] = [];
  const done = new Set<VueCell>();
  for (const write of writes) {
    const cell = cells.get(write.field);
    if (!cell) {
      out.push(...single(write));
      continue;
    }
    if (done.has(cell)) continue;
    done.add(cell);
    const held = record(cell);
    const values: FieldWrite[] = [];
    const changes: ts.Expression[] = [];
    // The record keeps its fields in declaration order whatever order a path wrote them.
    for (const field of cell.fields) {
      const own = writes.find((candidate) => candidate.field === field);
      if (!own) continue;
      let value = own.value;
      if (!repeatable(value)) {
        const name = within.take('next');
        out.push(constDecl(name, value));
        value = id(name);
      }
      const current = member(held, program.fieldKeys.get(field)!);
      const same = program.data.compare(program.fields.get(field)!.type, current, value, true);
      changes.push(
        ts.isBinaryExpression(same) &&
          same.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
          ? f.createBinaryExpression(
              same.left,
              ts.SyntaxKind.ExclamationEqualsEqualsToken,
              same.right
            )
          : f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, same)
      );
      values.push({ field, value });
    }
    const next = cellRecord(
      program,
      values,
      values.length === cell.fields.length ? undefined : held
    );
    out.push(
      f.createIfStatement(
        changes.reduce((left, right) =>
          f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right)
        ),
        block([f.createExpressionStatement(f.createAssignment(held, next))])
      )
    );
  }
  return out;
}
