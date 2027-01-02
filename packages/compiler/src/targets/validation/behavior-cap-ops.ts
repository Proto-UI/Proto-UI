/**
 * Capability operation expression typing and capability command call validation
 * for Component IR behaviors.
 */
import { AUTHORING_DATE_OPTIONS, AUTHORING_NUMBER_OPTIONS } from '@proto.ui/core/internal';
import { CAPABILITY_REGISTRY } from '../../capabilities.ts';
import {
  LIST_OPERATIONS,
  NUMBER_OPERATIONS,
  PLAIN_OPERATIONS,
  isPlainContent,
  listItemType,
  SCROLL_COMMANDS,
} from '../../ir.ts';
import type { DataType, Expr, SourceSpan, Stmt, ValueType } from '../../ir.ts';
import {
  checkArity,
  dataTypeOf,
  forEachArgument,
  isComputesPhase,
  literalText,
  requireAssignable,
  requireEffectful,
  roleOf,
  typeOfData,
  type BehaviorCheckState,
  type BehaviorScope,
} from './behavior-context.ts';
import { isObjectRecord, ownField } from './shape.ts';

const FOCUS_MOVES: readonly string[] = [
  'focusFirst',
  'focusLast',
  'focusNext',
  'focusPrev',
  'focusSelected',
];

export type ExprTypeEvaluator = (e: Expr, scope: BehaviorScope, src: SourceSpan) => ValueType;

const CAP_OP_ARITY: Readonly<Record<string, number>> = {
  'value.null': 0,
  'data.none': 0,
  'data.of': 1,
  'data.isEmpty': 1,
  'data.textLength': 1,
  'date.format': 3,
  'number.format': 3,
  'number.parse': 3,
  'number.canFormat': 2,
  ...Object.fromEntries(
    Object.entries(LIST_OPERATIONS).map(([op, { args }]) => [`list.${op}`, args.length])
  ),
  'clock.now': 0,
  'view.isCurrent': 0,
  'text.utf16Length': 1,
  'text.sliceUtf16': 3,
  'text.trim': 1,
  'text.keep': 2,
  'text.lowercase': 1,
  'data.admit': 2,
  'data.accepted': 1,
  'text.fold': 1,
  'text.contains': 2,
  'text.fromNumber': 1,
  'value.coalesce': 2,
  'anatomy.partsOf': 2,
  'anatomy.descendantsOf': 3,
  'anatomy.indexOfSelf': 1,
  'anatomy.idOfSelf': 1,
  'anatomy.tableCell': 7,
  'anatomy.tableValidity': 6,
  'anatomy.length': 1,
  'anatomy.at': 2,
  'anatomy.indexOfId': 2,
  'anatomy.step': 4,
  'anatomy.matchPrefix': 4,
  'anatomy.where': 3,
  'anatomy.whereIn': 3,
  'anatomy.indexOfState': 3,
  'anatomy.partId': 1,
  'anatomy.get': 2,
  'anatomy.values': 2,
  'anatomy.record': 3,
  'overlay.isOpen': 0,
  'overlay.openOverlay': 1,
  'overlay.close': 1,
  'overlay.toggle': 1,
  'focusScope.isActive': 0,
  'focusScope.activate': 1,
  'focusScope.deactivate': 1,
  'focusScope.configure': 1,
  'focusScope.focusFirst': 0,
  'focusScope.focusLast': 0,
  'focusScope.focusNext': 0,
  'focusScope.focusPrev': 0,
  'focusScope.focusSelected': 0,
};

const TABLE_COORDINATES: readonly (readonly [name: string, type: ValueType])[] = [
  ['columnCount', 'number'],
  ['columnIndex', 'number'],
  ['columnSpan', 'number'],
  ['rowCount', 'number'],
  ['rowIndex', 'number'],
  ['rowSpan', 'number'],
  ['valid', 'bool'],
];

export function checkCapOpExpr(
  state: BehaviorCheckState,
  e: Extract<Expr, { kind: 'capOp' }>,
  scope: BehaviorScope,
  src: SourceSpan,
  evalExpr: ExprTypeEvaluator
): ValueType {
  const source = e.source ?? src;
  if (typeof e.cap !== 'string' || typeof e.op !== 'string')
    state.fail('ir-shape', source, 'Capability operation requires a capability and a name.');
  const op = `${e.cap}.${e.op}`;
  const bad = (detail: string): never => state.fail('ir-shape', source, `${op}: ${detail}`);
  if (!Array.isArray(ownField(e, 'args')))
    state.fail('ir-shape', source, 'Capability operation requires an argument list.');
  const args: ValueType[] = [];
  forEachArgument(state, e.args, source, (arg) => args.push(evalExpr(arg, scope, source)));
  const overlayOp = e.cap === 'overlay' || e.cap === 'focusScope';
  const arity = overlayOp
    ? 0
    : Object.hasOwn(CAP_OP_ARITY, op)
      ? op === 'anatomy.tableCell' && args.length === 8
        ? 8
        : CAP_OP_ARITY[op]!
      : state.fail('ir-shape', source, `Unknown capability operation ${op}.`);
  const onFamily = [
    'partsOf',
    'descendantsOf',
    'indexOfSelf',
    'idOfSelf',
    'tableCell',
    'tableValidity',
  ].includes(e.op);
  // An operation on parts reports a wrong receiver before a wrong argument count.
  if (!overlayOp && (e.cap !== 'anatomy' || onFamily))
    checkArity(state, args.length, arity, source, op);
  const text = (index: number): string => literalText(state, e.args[index], source);
  const takes = (first: number, ...types: ValueType[]): void =>
    types.forEach((type, i) =>
      requireAssignable(
        state,
        e.args[first + i]!,
        args[first + i]!,
        type,
        source,
        `${op} argument ${first + i}`
      )
    );
  if (op === 'value.coalesce') {
    const left = dataTypeOf(state, args[0]!);
    const result = left?.kind === 'nullable' ? left.value : args[0]!;
    takes(1, result);
    return result;
  }
  if (op === 'value.null') {
    if (!e.type || dataTypeOf(state, e.type)?.kind !== 'nullable')
      return bad('Expected a nullable type.');
    return e.type;
  }
  if (op === 'data.of' || op === 'data.none') {
    if (!e.type || dataTypeOf(state, e.type)?.kind !== 'plain')
      return bad('Expected a plain type.');
    if (args.some((type) => !isPlainContent(state.ir.types, type)))
      return bad('Expected a value that a plain value can hold.');
    return e.type;
  }
  if (e.cap === 'data' && Object.hasOwn(PLAIN_OPERATIONS, e.op)) {
    if (dataTypeOf(state, args[0]!)?.kind !== 'plain') return bad('Expected a plain value.');
    return PLAIN_OPERATIONS[e.op as keyof typeof PLAIN_OPERATIONS];
  }
  if (op === 'date.format') {
    takes(0, 'text', 'text');
    const options = dataTypeOf(state, args[2]!);
    if (options?.kind !== 'record') return bad('Expected a date options record.');
    const record = e.args[2]!;
    for (const field of options.fields) {
      if (!Object.hasOwn(AUTHORING_DATE_OPTIONS, field.name))
        return bad(`Unknown date option ${field.name}.`);
      const choices: readonly string[] =
        AUTHORING_DATE_OPTIONS[field.name as keyof typeof AUTHORING_DATE_OPTIONS];
      const type = dataTypeOf(state, field.type);
      const value =
        record.kind === 'record' && record.fields.find((item) => item.name === field.name)?.value;
      const token =
        value && value.kind === 'lit' && value.value.kind === 'text'
          ? value.value.value
          : type?.kind === 'text-literal'
            ? type.value
            : undefined;
      if (field.type !== 'text' && type?.kind !== 'text-literal')
        return bad(`Expected text for ${field.name}.`);
      if (token !== undefined && !choices.includes(token))
        return bad(`Invalid ${field.name} option.`);
    }
    return 'text';
  }
  if (e.cap === 'number' && Object.hasOwn(NUMBER_OPERATIONS, e.op)) {
    const { takes: first, gives } = NUMBER_OPERATIONS[e.op as keyof typeof NUMBER_OPERATIONS];
    takes(0, ...first);
    const options = dataTypeOf(state, args[first.length]!);
    if (options?.kind !== 'record') return bad('Expected a number format options record.');
    for (const { name, type } of options.fields) {
      if (!Object.hasOwn(AUTHORING_NUMBER_OPTIONS, name))
        return bad(`Unknown number format option ${name}.`);
      const expected = AUTHORING_NUMBER_OPTIONS[name as keyof typeof AUTHORING_NUMBER_OPTIONS];
      const literal = dataTypeOf(state, type)?.kind === 'text-literal';
      if (type !== expected && !(expected === 'text' && literal))
        return bad(`Expected ${expected} for ${name}.`);
    }
    return gives;
  }
  if (op === 'view.isCurrent') {
    if (isComputesPhase(state))
      state.fail('illegal-effect', source, 'View ownership requires an action.');
    return 'bool';
  }
  if (op === 'clock.now') {
    if (isComputesPhase(state))
      state.fail('illegal-effect', source, 'Clock access is not allowed in pure/init phase.');
    return 'number';
  }
  if (overlayOp) {
    if (!state.body.capabilities.some((cap) => cap.kind === e.cap))
      bad(`requires a ${e.cap} provider on this component.`);
    const read = e.cap === 'overlay' ? 'isOpen' : 'isActive';
    if (e.op === read) {
      if (args.length) bad('expects no arguments.');
      return 'bool';
    }
    if (e.cap === 'overlay') {
      if (!['openOverlay', 'close', 'toggle'].includes(e.op)) bad('no result type.');
      if (args.length > 1) bad('expects at most one argument.');
      if (args.length) takes(0, 'text');
    } else if (e.op === 'configure') {
      if (args.length !== 1) bad('expects one argument.');
      checkFocusScopeOptions(state, e.args[0]!, args[0]!, source);
    } else if (e.op === 'activate' || e.op === 'deactivate') {
      if (args.length > 1) bad('expects at most one argument.');
      if (args.length) checkFocusScopeOptions(state, e.args[0]!, args[0]!, source);
    } else if (FOCUS_MOVES.includes(e.op)) {
      if (args.length) bad('expects no arguments.');
    } else bad('no result type.');
    return 'unit';
  }
  if (op === 'data.admit') {
    if (state.context.partTypes.has(args[0]!)) return bad('Expected a data operand.');
    const shape = text(1);
    return typeOfData(state, 'admission', source, (type) => type.shape === shape);
  }
  if (op === 'data.accepted') {
    if (dataTypeOf(state, args[0])?.kind !== 'admission')
      return bad('Expected a data.admit result.');
    return 'bool';
  }
  if (e.cap === 'list') {
    const operation = LIST_OPERATIONS[e.op]!;
    const listType = args[0]!;
    const item = listItemType(operation, dataTypeOf(state, listType));
    if (!item) return state.fail('type-mismatch', source, `${op} does not take this list.`);
    takes(
      1,
      ...operation.args
        .slice(1)
        .map((kind) => (kind === 'list' ? listType : kind === 'item' ? item : 'number'))
    );
    const { gives } = operation;
    return gives === 'list' ? listType : gives === 'item' ? item : gives;
  }
  if (e.cap === 'text') {
    if (e.op === 'fromNumber') {
      takes(0, 'number');
      return 'text';
    }
    if (e.op === 'sliceUtf16') takes(0, 'text', 'number', 'number');
    else if (e.op === 'contains') takes(0, 'text', 'text');
    else takes(0, 'text');
    return e.op === 'contains' ? 'bool' : e.op === 'utf16Length' ? 'number' : 'text';
  }
  if (onFamily) {
    const family = text(0);
    if (!state.context.claimedFamilies.has(family)) bad(`unclaimed anatomy family ${family}.`);
    if (e.op === 'indexOfSelf') return 'number';
    if (e.op === 'idOfSelf') return 'text';
    const roleAt = (index: number) =>
      roleOf(state, { family, role: text(index) }) ?? bad(`unknown anatomy role ${text(index)}.`);
    if (e.op === 'tableValidity') {
      if (
        !state.body.capabilities.some(
          (c) => c.kind === 'anatomy' && c.meta?.family === family && c.meta.role === 'root'
        )
      )
        bad('tableValidity requires the claimed root.');
      const roleNames = ['root', 'caption', 'row', 'headerCell', 'cell'];
      const roles = state.context.families.get(family)?.roles;
      if (
        !roles ||
        roles.length !== roleNames.length ||
        roleNames.some((role) => !roles.some((r) => r.name === role))
      )
        bad('tableValidity requires the five Table roles.');
      for (const [index, kind] of [
        [1, 'text'],
        [2, 'text'],
        [3, 'data'],
        [4, 'number'],
        [5, 'number'],
      ] as const) {
        for (const role of index < 3 ? ['headerCell'] : ['headerCell', 'cell']) {
          const stateType = roleOf(state, { family, role })?.states.find(
            (s) => s.name === text(index)
          )?.type;
          if (
            !stateType ||
            (kind === 'data' ? dataTypeOf(state, stateType)?.kind !== 'plain' : stateType !== kind)
          )
            bad('invalid ' + kind + ' table state ' + text(index));
        }
      }
      return 'bool';
    }
    const role = roleAt(1).name;
    if (e.op === 'descendantsOf') {
      const ancestor = dataTypeOf(state, args[2]);
      if (ancestor?.kind !== 'part' || ancestor.family !== family)
        return state.fail(
          'type-mismatch',
          source,
          'Expected an ancestor part of the queried family.'
        );
    }
    if (e.op === 'partsOf' || e.op === 'descendantsOf')
      return typeOfData(
        state,
        'parts',
        source,
        (type) => type.family === family && type.role === role
      );
    const primaryCell = roleAt(2);
    const additionalCell = args.length === 8 ? roleAt(7) : undefined;
    if (
      additionalCell &&
      (additionalCell.name === primaryCell.name || additionalCell.name === role)
    )
      bad('additionalCellRole must differ from cellRole and rowRole.');
    // The row id is required; an empty name leaves out a span. Both cell
    // roles must expose the exact same coordinate inputs.
    for (const { states } of additionalCell ? [primaryCell, additionalCell] : [primaryCell]) {
      for (const [index, type] of [
        [3, 'text'],
        [4, 'number'],
        [5, 'number'],
      ] as const) {
        const name = text(index);
        if ((name || index === 3) && states.find((item) => item.name === name)?.type !== type)
          bad(`invalid ${type} state ${name}.`);
      }
    }
    takes(6, 'number');
    return typeOfData(
      state,
      'record',
      source,
      ({ fields }) =>
        fields.length === TABLE_COORDINATES.length &&
        TABLE_COORDINATES.every(
          ([name, type], i) => fields[i]!.name === name && fields[i]!.type === type
        )
    );
  }
  const receiver = dataTypeOf(state, args[0]);
  const single = e.op === 'partId' || e.op === 'get';
  if (receiver?.kind !== (single ? 'part' : 'parts'))
    return state.fail('type-mismatch', source, `${op} requires ${single ? 'part' : 'parts'}.`);
  checkArity(state, args.length, arity, source, op);
  const { family, role } = receiver as Extract<DataType, { kind: 'part' | 'parts' }>;
  const stateType = (): ValueType =>
    roleOf(state, { family, role })?.states.find((field) => field.name === text(1))?.type ??
    bad(`invalid anatomy state ${text(1)}.`);
  switch (e.op) {
    case 'partId':
      return 'text';
    case 'get':
      return stateType();
    case 'at':
      takes(1, 'number');
      return typeOfData(
        state,
        'part',
        source,
        (type) => type.family === family && type.role === role
      );
    case 'indexOfId':
      takes(1, 'text');
      break;
    case 'step':
      takes(1, 'number', 'number', 'bool');
      break;
    case 'matchPrefix':
      if (stateType() !== 'text') bad(`state ${text(1)} is not text.`);
      takes(2, 'text', 'number');
      break;
    case 'where':
    case 'indexOfState':
      takes(2, stateType());
      if (e.op === 'where') return args[0]!;
      break;
    case 'whereIn': {
      if (stateType() !== 'text') bad(`state ${text(1)} is not text.`);
      if (dataTypeOf(state, args[2]!)?.kind !== 'text-list')
        return state.fail('type-mismatch', source, `${op} requires a text list.`);
      return args[0]!;
    }
    case 'values':
      if (stateType() !== 'text') bad(`state ${text(1)} is not text.`);
      return typeOfData(state, 'text-list', source);
    case 'record': {
      if (stateType() !== 'text') bad(`state ${text(1)} is not text.`);
      const value = roleOf(state, { family, role })?.states.find(({ name }) => name === text(2));
      if (dataTypeOf(state, value?.type)?.kind !== 'plain') bad(`state ${text(2)} is not data.`);
      return typeOfData(state, 'plain-record', source);
    }
    case 'length':
      break;
    default:
      bad('no result type.');
  }
  return 'number';
}

/** Static requests carry literal metadata. Dynamic requests are checked segment operands. */
function checkFocusOptions(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType,
  source: SourceSpan
): void {
  const data = dataTypeOf(state, type);
  const record = data?.kind === 'optional' ? data.value : type;
  if (state.context.recordFields.has(record)) {
    checkScopeOptionRecord(state, value, record, source, 'focusSelf', FOCUS_REQUEST_FIELDS);
    return;
  }
  requireAssignable(state, value, type, 'text', source, 'Focus options');
  if (value.kind !== 'lit' || value.value.kind !== 'text')
    state.fail('ir-shape', source, 'focusSelf options require literal JSON text.');
  let options: unknown;
  try {
    options = JSON.parse(value.value.value);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    state.fail('ir-shape', source, 'focusSelf options require valid JSON.');
  }
  if (!isObjectRecord(options))
    state.fail('ir-shape', source, 'focusSelf options require a JSON object.');
  for (const name of Object.keys(options)) {
    const option = options[name];
    if (name === 'preventScroll' && typeof option === 'boolean') continue;
    if (
      name === 'reason' &&
      (option === 'programmatic' || option === 'keyboard' || option === 'pointer')
    )
      continue;
    state.fail('ir-shape', source, `Invalid focusSelf option ${name}.`);
  }
}

interface ScopeOptionSpec {
  readonly type: 'bool' | 'text';
  readonly choices?: readonly string[];
}

function checkScopeOptionRecord(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType,
  source: SourceSpan,
  what: string,
  spec: Readonly<Record<string, ScopeOptionSpec>>
): void {
  const fields = state.context.recordFields.get(type);
  if (!fields) state.fail('type-mismatch', source, `${what} requires a record.`);
  for (const [name, fieldType] of fields) {
    const expected = Object.hasOwn(spec, name) ? spec[name] : undefined;
    if (!expected) state.fail('type-mismatch', source, `Invalid ${what} option ${name}.`);
    if (expected.type === 'bool') {
      if (fieldType === 'bool') continue;
      state.fail('type-mismatch', source, `Invalid ${what} option ${name}.`);
    }
    const choices = expected.choices;
    if (fieldType === 'text') {
      const field =
        value.kind === 'record'
          ? value.fields.find((item) => item.name === name)?.value
          : undefined;
      if (
        field?.kind !== 'lit' ||
        (field.value.kind === 'text' && (!choices || choices.includes(field.value.value)))
      )
        continue;
    } else {
      const literal = dataTypeOf(state, fieldType);
      if (literal?.kind === 'text-literal' && (!choices || choices.includes(literal.value)))
        continue;
    }
    state.fail('type-mismatch', source, `Invalid ${what} option ${name}.`);
  }
}

const FOCUS_REASON_CHOICES = ['programmatic', 'keyboard', 'pointer'] as const;
const FOCUS_REQUEST_FIELDS = {
  reason: { type: 'text', choices: FOCUS_REASON_CHOICES },
  preventScroll: { type: 'bool' },
} as const;

function checkFocusScopeOptions(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType,
  source: SourceSpan
): void {
  const fields = state.context.recordFields.get(type);
  if (!fields) state.fail('type-mismatch', source, 'focusScope options require a record.');
  const spec: Record<string, ScopeOptionSpec> = {
    ...FOCUS_REQUEST_FIELDS,
    entry: { type: 'text', choices: ['first', 'container', 'manual', 'configured'] },
    restore: { type: 'text', choices: ['trigger', 'previous', 'none'] },
    trap: { type: 'bool' },
    loop: { type: 'bool' },
  };
  checkScopeOptionRecord(state, value, type, source, 'focusScope', spec);
}

function checkRovingOptions(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType,
  source: SourceSpan
): void {
  const fields = state.context.recordFields.get(type);
  if (!fields) state.fail('type-mismatch', source, 'focusRoving.configure requires a record.');
  const { inputs, policies } = CAPABILITY_REGISTRY.focusRoving;
  for (const [name, fieldType] of fields) {
    const choices = policies && Object.hasOwn(policies, name) ? policies[name] : undefined;
    if (!choices) {
      if (Object.hasOwn(inputs, name) && fieldType === inputs[name]) continue;
    } else if (fieldType === 'text') {
      // A runtime record can also arrive through a reference or a prepared effect operand.
      const field =
        value.kind === 'record'
          ? value.fields.find((item) => item.name === name)?.value
          : undefined;
      if (
        field?.kind !== 'lit' ||
        (field.value.kind === 'text' && choices.includes(field.value.value))
      )
        continue;
    } else {
      const literal = dataTypeOf(state, fieldType);
      if (literal?.kind === 'text-literal' && choices.includes(literal.value)) continue;
    }
    state.fail('type-mismatch', source, `Invalid focusRoving.configure option ${name}.`);
  }
}

function checkPresenceOptions(
  state: BehaviorCheckState,
  value: Expr,
  type: ValueType,
  source: SourceSpan
): void {
  const fields = state.context.recordFields.get(type);
  if (!fields) state.fail('type-mismatch', source, 'presence.configure requires a record.');
  const allowed = new Set(['duration', 'enterDuration', 'leaveDuration', 'interrupt']);
  const choices = CAPABILITY_REGISTRY.presence.policies?.interrupt ?? [
    'reverse',
    'wait',
    'immediate',
  ];
  for (const [name, fieldType] of fields) {
    if (!allowed.has(name))
      state.fail('type-mismatch', source, `Invalid presence.configure option ${name}.`);
    if (name === 'interrupt') {
      if (fieldType === 'text') {
        const field =
          value.kind === 'record'
            ? value.fields.find((item) => item.name === name)?.value
            : undefined;
        if (
          field?.kind === 'lit' &&
          field.value.kind === 'text' &&
          !choices.includes(field.value.value)
        )
          state.fail('type-mismatch', source, `Invalid presence.configure option ${name}.`);
        continue;
      }
      const literal = dataTypeOf(state, fieldType);
      if (literal?.kind === 'text-literal' && choices.includes(literal.value)) continue;
      state.fail('type-mismatch', source, `presence.configure.${name} requires text.`);
    }
  }
}

export function checkCapCallStmt(
  state: BehaviorCheckState,
  stmt: Extract<Stmt, { kind: 'call' }>,
  scope: BehaviorScope,
  evalExpr: ExprTypeEvaluator
): void {
  requireEffectful(state, stmt);
  const args: ValueType[] = [];
  forEachArgument(state, stmt.args, stmt.source, (arg) =>
    args.push(evalExpr(arg, scope, stmt.source))
  );
  if (stmt.cap === 'positioning' && stmt.op === 'targetAlignment') {
    const caps = state.body.capabilities;
    const family = caps.find((c) => c.kind === 'overlay')?.meta?.regions?.family;
    if (!family || !caps.some((c) => c.kind === 'positioning' && c.meta?.targetAlignment))
      state.fail('ir-shape', stmt.source, 'Undeclared positioning.targetAlignment.');
    if (!args.length) return;
    // A host that lines up nothing keeps only that it was asked.
    if (args.length === 1 && stmt.args[0]!.kind === 'lit' && args[0] === 'bool') return;
    if (args.length < 13 || args.length > 16)
      state.fail('ir-shape', stmt.source, 'Invalid targetAlignment arity.');
    const inline = stmt.args[args.length - 1];
    if (
      args.length % 2 === 0 &&
      (inline?.kind !== 'lit' || inline.value.kind !== 'text' || inline.value.value !== 'target')
    )
      state.fail('type-mismatch', stmt.source, 'Invalid targetAlignment inline start.');
    for (const i of [0, 1, 2, 3, 4, 5, ...(args.length >= 15 ? [13, 14] : [])]) {
      const d = dataTypeOf(state, args[i]);
      if (
        (d?.kind !== 'part' && d?.kind !== 'parts') ||
        d.kind !== (i === 14 ? 'parts' : 'part') ||
        d.family !== family ||
        !roleOf(state, d)
      )
        state.fail('type-mismatch', stmt.source, 'Expected current overlay family parts.');
    }
    if (
      args[6] !== 'bool' ||
      args[7] !== 'bool' ||
      literalText(state, stmt.args[8], stmt.source) !== 'layout-viewport' ||
      args[9] !== 'number' ||
      args[10] !== 'number' ||
      literalText(state, stmt.args[11], stmt.source) !== 'preserve-start' ||
      args[12] !== 'bool'
    )
      state.fail(
        'type-mismatch',
        stmt.source,
        'Invalid targetAlignment constraints or endpoint facts.'
      );
    return;
  }
  if (stmt.cap === 'focus') {
    if (
      stmt.op !== 'focusSelf' ||
      !state.body.capabilities.some((cap) => cap.kind === 'focus') ||
      args.length > 1
    ) {
      state.fail('ir-shape', stmt.source, `Invalid focus call ${stmt.op}.`);
    }
    if (args.length === 1) checkFocusOptions(state, stmt.args[0]!, args[0]!, stmt.source);
    return;
  }
  if (stmt.cap === 'scroll') {
    const scroll = state.body.capabilities.find((cap) => cap.kind === 'scroll');
    if (stmt.op === 'reveal') {
      if (state.behavior.phase !== 'action' || scroll?.mode !== 'vertical' || args.length !== 2)
        return state.fail(
          'ir-shape',
          stmt.source,
          'Reveal requires a vertical scroll surface and a typed family member.'
        );
      const family = literalText(state, stmt.args[0], stmt.source);
      const part = dataTypeOf(state, args[1]);
      if (
        part?.kind !== 'part' ||
        part.family !== family ||
        !roleOf(state, part) ||
        !state.body.capabilities.some(
          (cap) =>
            cap.kind === 'anatomy' &&
            cap.meta?.family === family &&
            typeof cap.meta?.role === 'string'
        )
      )
        return state.fail(
          'type-mismatch',
          stmt.source,
          'Scroll reveal requires a current part of the claimed family.'
        );
      return;
    }
    const params = SCROLL_COMMANDS[stmt.op as keyof typeof SCROLL_COMMANDS];
    if (
      !scroll ||
      scroll.mode === 'both' ||
      params?.length !== args.length ||
      (stmt.op !== 'moveTo' && !scroll.meta?.follow)
    )
      return state.fail('ir-shape', stmt.source, `Invalid scroll call ${stmt.op}.`);
    for (const [index, type] of params.entries())
      requireAssignable(
        state,
        stmt.args[index]!,
        args[index]!,
        type,
        stmt.source,
        `scroll.${stmt.op} argument`
      );
    return;
  }
  if (stmt.cap === 'presence') {
    if (!state.body.capabilities.some((cap) => cap.kind === 'presence'))
      state.fail(
        'ir-shape',
        stmt.source,
        `presence.${stmt.op} requires a presence provider on this component.`
      );
    if (stmt.op === 'enter' || stmt.op === 'leave' || stmt.op === 'complete') {
      if (args.length !== 0)
        state.fail('ir-shape', stmt.source, `Invalid presence call ${stmt.op}.`);
      return;
    }
    if (stmt.op === 'setPresent') {
      if (args.length !== 1)
        state.fail('ir-shape', stmt.source, 'Invalid presence call setPresent.');
      requireAssignable(
        state,
        stmt.args[0]!,
        args[0]!,
        'bool',
        stmt.source,
        'presence.setPresent argument'
      );
      return;
    }
    if (stmt.op === 'interrupt') {
      if (args.length !== 1)
        state.fail('ir-shape', stmt.source, 'Invalid presence call interrupt.');
      requireAssignable(
        state,
        stmt.args[0]!,
        args[0]!,
        'text',
        stmt.source,
        'presence.interrupt argument'
      );
      const choices = CAPABILITY_REGISTRY.presence.policies?.interrupt ?? [];
      if (
        stmt.args[0]!.kind === 'lit' &&
        stmt.args[0]!.value.kind === 'text' &&
        !choices.includes(stmt.args[0]!.value.value)
      )
        state.fail('type-mismatch', stmt.source, 'Invalid presence interrupt value.');
      return;
    }
    if (stmt.op === 'configure') {
      if (args.length !== 1)
        state.fail('ir-shape', stmt.source, 'Invalid presence call configure.');
      checkPresenceOptions(state, stmt.args[0]!, args[0]!, stmt.source);
      return;
    }
    state.fail('ir-shape', stmt.source, `Invalid presence call ${stmt.op}.`);
  }
  if (stmt.cap === 'overlay') {
    if (!state.body.capabilities.some((cap) => cap.kind === 'overlay'))
      state.fail(
        'ir-shape',
        stmt.source,
        `overlay.${stmt.op} requires an overlay provider on this component.`
      );
    if (!['openOverlay', 'close', 'toggle'].includes(stmt.op!) || args.length > 1)
      state.fail('ir-shape', stmt.source, `Invalid overlay call ${stmt.op}.`);
    if (args.length)
      requireAssignable(state, stmt.args[0]!, args[0]!, 'text', stmt.source, 'overlay reason');
    return;
  }
  if (stmt.cap === 'focusScope') {
    if (!state.body.capabilities.some((cap) => cap.kind === 'focusScope'))
      state.fail(
        'ir-shape',
        stmt.source,
        `focusScope.${stmt.op} requires a focusScope provider on this component.`
      );
    if (stmt.op === 'configure') {
      if (args.length !== 1)
        state.fail('ir-shape', stmt.source, 'Invalid focusScope call configure.');
      checkFocusScopeOptions(state, stmt.args[0]!, args[0]!, stmt.source);
    } else if (stmt.op === 'activate' || stmt.op === 'deactivate') {
      if (args.length > 1)
        state.fail('ir-shape', stmt.source, `Invalid focusScope call ${stmt.op}.`);
      if (args.length) checkFocusScopeOptions(state, stmt.args[0]!, args[0]!, stmt.source);
    } else if (FOCUS_MOVES.includes(stmt.op!)) {
      if (args.length) state.fail('ir-shape', stmt.source, `Invalid focusScope call ${stmt.op}.`);
    } else state.fail('ir-shape', stmt.source, `Invalid focusScope call ${stmt.op}.`);
    return;
  }
  if (stmt.cap === 'focusRoving') {
    if (
      !['focusFirst', 'focusLast', 'focusNext', 'focusPrev', 'focusSelected', 'configure'].includes(
        stmt.op!
      ) ||
      args.length !== (stmt.op === 'configure' ? 1 : 0)
    )
      state.fail('ir-shape', stmt.source, `Invalid focusRoving call ${stmt.op}.`);
    if (!state.body.capabilities.some((cap) => cap.kind === 'focusRoving'))
      state.fail(
        'ir-shape',
        stmt.source,
        `focusRoving.${stmt.op} requires a focusRoving provider on this component.`
      );
    if (stmt.op === 'configure') checkRovingOptions(state, stmt.args[0]!, args[0]!, stmt.source);
    return;
  }
  if (
    stmt.cap !== 'anatomy' ||
    (stmt.op !== 'call' && stmt.op !== 'request' && stmt.op !== 'focusSelf')
  )
    state.fail('ir-shape', stmt.source, `Unknown capability call ${stmt.cap}.${stmt.op}.`);
  const receiver = dataTypeOf(state, args[0]);
  const role = receiver?.kind === 'part' ? roleOf(state, receiver) : undefined;
  if (!role) state.fail('type-mismatch', stmt.source, 'Anatomy call requires a part receiver.');
  if (stmt.op === 'focusSelf') {
    if (!role.focusSelf || args.length < 1 || args.length > 2)
      state.fail('ir-shape', stmt.source, 'Invalid anatomy focusSelf call.');
    if (args.length === 2) checkFocusOptions(state, stmt.args[1]!, args[1]!, stmt.source);
  } else {
    const name = literalText(state, stmt.args[1], stmt.source);
    const action =
      role.actions.find((item) => item.name === name) ??
      state.fail('unknown-binding', stmt.source, `Unknown anatomy action ${name}.`);
    if ((action.result !== undefined) !== (stmt.op === 'request'))
      state.fail('type-mismatch', stmt.source, 'Anatomy member requires its declared call mode.');
    if (stmt.op === 'request') {
      if (state.behavior.phase !== 'action')
        state.fail('illegal-effect', stmt.source, 'Part requests require an action.');
      const fn = state.context.functions.get(stmt.fn);
      const dt = dataTypeOf(state, fn?.params[0]?.type);
      if (
        !fn ||
        fn.phase !== 'action' ||
        fn.binding.type !== 'unit' ||
        fn.params.length !== 1 ||
        dt?.kind !== 'tagged' ||
        dt.discriminant !== 'kind' ||
        dt.cases.length !== 3 ||
        !['ok', 'invalid', 'cancelled'].every((tag) => {
          const payload = dataTypeOf(state, dt.cases.find((c) => c.tag === tag)?.payload);
          return (
            payload?.kind === 'record' &&
            (tag === 'ok'
              ? payload.fields.length === 1 &&
                payload.fields[0]!.name === 'value' &&
                payload.fields[0]!.type === action.result
              : payload.fields.length === 0)
          );
        })
      )
        state.fail('type-mismatch', stmt.source, 'Invalid anatomy request continuation.');
    }
    checkArity(state, args.length - 2, action.params.length, stmt.source, `anatomy.${name}`);
    for (let index = 0; index < action.params.length; index++)
      requireAssignable(
        state,
        stmt.args[index + 2]!,
        args[index + 2]!,
        action.params[index]!,
        stmt.source,
        `Anatomy action ${name} argument ${index}`
      );
  }
}
