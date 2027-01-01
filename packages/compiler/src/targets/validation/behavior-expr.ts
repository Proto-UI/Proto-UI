/**
 * Expression type inference and argument type checking for Component IR behaviors.
 */
import {
  dataDiscriminant,
  type Binding,
  type Expr,
  type SourceSpan,
  type ValueType,
} from '../../ir.ts';
import { literalType } from './literal.ts';
import { isObjectRecord, ownField } from './shape.ts';
import {
  checkArity,
  dataTypeOf,
  forEachArgument,
  isTextType,
  recordPureCall,
  referencePath,
  requireAssignable,
  requireFn,
  testScope,
  typeOfData,
  type BehaviorCheckState,
  type BehaviorScope,
} from './behavior-context.ts';
import { checkCapOpExpr } from './behavior-cap-ops.ts';

export function checkExprType(
  state: BehaviorCheckState,
  e: Expr,
  scope: BehaviorScope,
  src: SourceSpan
): ValueType {
  const type = inferExprType(state, e, scope, src);
  state.context.expressionTypes?.set(e, type);
  const reference = referencePath(state, e, type);
  if (reference) {
    state.references.set(e, reference);
    scope.paths.set(reference.key, reference);
  }
  return type;
}

export function requireExprType(
  state: BehaviorCheckState,
  value: Expr,
  expected: ValueType,
  scope: BehaviorScope,
  src: SourceSpan,
  detail: string
): void {
  requireAssignable(state, value, checkExprType(state, value, scope, src), expected, src, detail);
}

export function requireExprArgs(
  state: BehaviorCheckState,
  args: readonly Expr[],
  parameters: readonly Binding[] | readonly ValueType[],
  scope: BehaviorScope,
  src: SourceSpan,
  name: string
): void {
  forEachArgument(state, args, src, (arg, index) => {
    const parameter = parameters[index]!;
    const expected = typeof parameter === 'string' ? parameter : parameter.type;
    requireExprType(state, arg, expected, scope, src, `${name} ${index}`);
  });
}

function inferExprType(
  state: BehaviorCheckState,
  e: Expr,
  scope: BehaviorScope,
  src: SourceSpan
): ValueType {
  if (!isObjectRecord(e) || !Object.hasOwn(e, 'kind'))
    state.fail('ir-shape', src, 'Expected an expression.');
  if (e.kind === 'lit') {
    const litKind =
      literalType(ownField(e, 'value')) ?? state.fail('ir-shape', src, 'Invalid literal value.');
    if (litKind === 'numbers') return typeOfData(state, 'number-list', src);
    if (litKind === 'texts') return typeOfData(state, 'text-list', src);
    return litKind;
  }
  if (e.kind === 'ref')
    return scope.locals.get(e.id) ?? state.fail('unknown-binding', src, `Unknown local ${e.id}.`);
  if (e.kind === 'prepared') {
    if (!state.context.realized || scope.preparedSlot !== e.slot)
      state.fail('ir-shape', src, 'Prepared operands require the matching guarded commit effect.');
    const operands =
      state.effectSlots.get(e.slot) ??
      state.fail('unknown-binding', src, `Unknown effect slot ${e.slot}.`);
    if (!Number.isInteger(e.index) || e.index < 0 || e.index >= operands.length)
      state.fail('ir-shape', src, `Invalid operand ${e.index} of effect slot ${e.slot}.`);
    return operands[e.index]!;
  }
  if (e.kind === 'prop' || e.kind === 'state' || e.kind === 'capture' || e.kind === 'context') {
    const { props, states, domainStates, captures, consumes } = state.context;
    const known = { prop: props, state: states, capture: captures, context: consumes }[e.kind];
    return (
      (known.get(e.id) ?? (e.kind === 'state' ? domainStates.get(e.id) : undefined))?.type ??
      state.fail('unknown-binding', src, `Unknown ${e.kind} ${e.id}.`)
    );
  }
  if (e.kind === 'derived') {
    const fn = requireFn(state, e.id, src);
    if (fn.phase !== 'pure')
      state.fail('invalid-phase', src, `Derived read ${e.id} requires a pure behavior.`);
    checkArity(state, 0, fn.params.length, src, e.id);
    recordPureCall(state, e.id, src);
    return fn.binding.type;
  }
  if (e.kind === 'hasValue') {
    const kind = e.nullable ? 'nullable' : 'presence';
    if (dataTypeOf(state, checkExprType(state, e.value, scope, src))?.kind !== kind)
      state.fail('type-mismatch', src, `hasValue requires a ${kind} value.`);
    return 'bool';
  }
  if (e.kind === 'record') {
    if (!Array.isArray(ownField(e, 'fields')))
      state.fail('ir-shape', src, 'Record construction requires a field list.');
    const fields = state.context.recordFields.get(e.type);
    const shape = dataTypeOf(state, e.type);
    if (
      !fields ||
      shape?.kind !== 'record' ||
      fields.size < e.fields.length ||
      shape.fields.filter((f) => !f.optional).length > e.fields.length
    )
      state.fail('type-mismatch', src, 'Record field count mismatch.');
    const seen = new Set<string>();
    for (let i = 0; i < e.fields.length; i++) {
      const field = ownField(e.fields, i);
      if (!isObjectRecord(field)) state.fail('ir-shape', src, 'Record field must be an object.');
      const expected = fields.get(field.name);
      if (seen.has(field.name) || expected === undefined)
        state.fail('type-mismatch', src, `Invalid record field ${field.name}.`);
      if (
        field.omitAbsent !== undefined &&
        (field.omitAbsent !== true ||
          !shape.fields.some((item) => item.name === field.name && item.optional) ||
          !(
            field.value.kind === 'ref' ||
            (field.value.kind === 'field' && field.value.value.kind === 'ref')
          ))
      )
        state.fail(
          'ir-shape',
          src,
          'Conditional spread requires an optional field of an evaluated record.'
        );
      seen.add(field.name);
      requireExprType(state, field.value, expected, scope, src, `Record field ${field.name}`);
    }
    if (shape.fields.some((f) => !f.optional && !seen.has(f.name)))
      state.fail('type-mismatch', src, 'Record field count mismatch.');
    return e.type;
  }
  if (e.kind === 'capOp')
    return checkCapOpExpr(state, e, scope, src, (arg, argScope, argSrc) =>
      checkExprType(state, arg, argScope, argSrc)
    );
  if (e.kind === 'field') {
    const owner = checkExprType(state, e.value, scope, src);
    const fields = state.context.recordFields.get(owner);
    if (fields)
      return (
        fields.get(e.field) ??
        state.fail('unknown-binding', src, `Unknown record field ${e.field}.`)
      );
    const type = dataTypeOf(state, owner);
    const reference = state.references.get(e.value);
    const tags = reference ? scope.tags.get(reference.key) : undefined;
    if (
      type?.kind === (e.nullable ? 'nullable' : 'presence') &&
      tags?.size === 1 &&
      tags.has('present') &&
      e.field === 'value'
    )
      return type.value;
    if (type?.kind === 'tagged') {
      let common: ValueType | undefined;
      for (const arm of type.cases) {
        if (tags && !tags.has(arm.tag)) continue;
        const field = state.context.recordFields.get(arm.payload)!.get(e.field);
        if (field === undefined || (common !== undefined && field !== common)) {
          common = undefined;
          break;
        }
        common = field;
      }
      if (common !== undefined) return common;
    }
    return state.fail(
      'type-mismatch',
      src,
      `Field ${e.field} requires a record or a narrowed tagged value.`
    );
  }
  if (e.kind === 'unary') {
    if (e.op !== 'not' && e.op !== 'neg')
      state.fail('ir-shape', src, `Unknown unary operator ${e.op}.`);
    const type = e.op === 'not' ? 'bool' : 'number';
    requireExprType(state, e.value, type, scope, src, `Unary ${e.op} operand`);
    return type;
  }
  if (e.kind === 'tagged') {
    const type = dataTypeOf(state, e.type);
    if (type?.kind === 'presence') {
      if (e.tag === 'present')
        requireExprType(state, e.payload, type.value, scope, src, 'Present payload');
      else if (e.tag === 'omitted') checkExprType(state, e.payload, scope, src);
      else state.fail('ir-shape', src, `Unknown presence tag ${e.tag}.`);
    } else if (type?.kind === 'tagged') {
      const arm =
        type.cases.find((item) => item.tag === e.tag) ??
        state.fail('ir-shape', src, `Unknown tag ${e.tag}.`);
      requireExprType(state, e.payload, arm.payload, scope, src, `${e.tag} payload`);
    } else
      state.fail('type-mismatch', src, 'Tagged construction requires a tagged or presence type.');
    return e.type;
  }
  if (e.kind === 'tag') {
    const type = dataTypeOf(state, checkExprType(state, e.value, scope, src));
    const discriminant = dataDiscriminant(type);
    if (discriminant === undefined)
      state.fail('type-mismatch', src, 'Tag access requires a tagged or presence value.');
    if (e.discriminant !== undefined && e.discriminant !== discriminant)
      state.fail('ir-shape', src, `Unknown discriminant ${e.discriminant}.`);
    return 'text';
  }
  if (e.kind === 'list') {
    const listKind = Object.hasOwn(e, 'type') ? dataTypeOf(state, e.type)?.kind : undefined;
    if (listKind !== 'text-list' && listKind !== 'number-list')
      state.fail('type-mismatch', src, 'List requires a text-list or number-list result type.');
    if (!Array.isArray(ownField(e, 'items')))
      state.fail('ir-shape', src, 'List construction requires an item list.');
    const itemType = listKind === 'number-list' ? 'number' : 'text';
    for (let i = 0; i < e.items.length; i++) {
      if (!Object.hasOwn(e.items, i)) state.fail('ir-shape', src, `Missing list item ${i}.`);
      requireExprType(state, e.items[i]!, itemType, scope, src, 'List item');
    }
    return e.type;
  }
  if (e.kind === 'bin') {
    if (e.op === 'and' || e.op === 'or') {
      requireExprType(state, e.left, 'bool', scope, src, `Logical ${e.op} left operand`);
      requireExprType(
        state,
        e.right,
        'bool',
        testScope(state, scope, e.left, e.op === 'and'),
        src,
        `Logical ${e.op} right operand`
      );
      return 'bool';
    }
    const left = checkExprType(state, e.left, scope, src),
      right = checkExprType(state, e.right, scope, src);
    const texts = isTextType(state, left) && isTextType(state, right);
    if (e.op === 'eq' || e.op === 'neq') {
      if (state.context.resultTypes.has(left) || state.context.resultTypes.has(right))
        state.context.fail(
          'type-mismatch',
          src,
          'Anatomy parts and records of them have no equality. Compare a state they expose.'
        );
      if (e.operandType !== undefined) {
        state.context.checkType(e.operandType, src);
        requireAssignable(state, e.left, left, e.operandType, src, 'Equality left operand');
        requireAssignable(state, e.right, right, e.operandType, src, 'Equality right operand');
      } else if (
        left === 'tokens' ||
        right === 'tokens' ||
        (dataTypeOf(state, left) && !isTextType(state, left)) ||
        (dataTypeOf(state, right) && !isTextType(state, right))
      )
        state.fail('type-mismatch', src, 'Composite equality requires an operand type.');
      else if (left !== right && !texts)
        state.fail(
          'type-mismatch',
          src,
          `Equality requires operands from one domain: received ${left} and ${right}.`
        );
      return 'bool';
    }
    if (e.op === 'concat') {
      if (!texts) state.fail('type-mismatch', src, 'Concatenation requires text operands.');
      return 'text';
    }
    if (['lt', 'lte', 'gt', 'gte'].includes(e.op)) {
      if (!(left === 'number' && right === 'number') && !texts)
        state.fail('type-mismatch', src, 'Comparison requires operands from one ordered domain.');
      return 'bool';
    }
    if (!['add', 'sub', 'mul', 'div', 'mod'].includes(e.op))
      state.fail('ir-shape', src, `Unknown binary operator ${e.op}.`);
    if (left !== 'number' || right !== 'number')
      state.fail('type-mismatch', src, `Arithmetic ${e.op} requires number operands.`);
    return 'number';
  }
  if (e.kind === 'cond') {
    requireExprType(state, e.test, 'bool', scope, src, 'Conditional test');
    const thenType = checkExprType(state, e.then, testScope(state, scope, e.test, true), src),
      elseType = checkExprType(state, e.else, testScope(state, scope, e.test, false), src);
    if (thenType === elseType) return thenType;
    const left = dataTypeOf(state, thenType),
      right = dataTypeOf(state, elseType);
    if (left?.kind === 'nullable' && left.value === elseType) return thenType;
    if (right?.kind === 'nullable' && right.value === thenType) return elseType;
    if (isTextType(state, thenType) && isTextType(state, elseType)) return 'text';
    return state.fail(
      'type-mismatch',
      src,
      `Conditional arms disagree: ${thenType} and ${elseType}.`
    );
  }
  if (e.kind === 'call') {
    if (!Array.isArray(ownField(e, 'args')))
      state.fail('ir-shape', src, 'Expression call requires an argument list.');
    const callee = requireFn(state, e.fn, src);
    if (callee.phase !== 'pure' && callee.phase !== 'init')
      state.fail('invalid-phase', src, `Expression call ${e.fn} must be pure.`);
    checkArity(state, e.args.length, callee.params.length, src, e.fn);
    recordPureCall(state, e.fn, src);
    requireExprArgs(state, e.args, callee.params, scope, src, `Call ${e.fn} argument`);
    return callee.binding.type;
  }
  return state.fail('ir-shape', src, `Unknown expression kind ${(e as { kind?: string }).kind}.`);
}
