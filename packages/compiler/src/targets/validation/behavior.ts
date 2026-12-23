/** Typed behavior admission and flow scopes shared by every lowering pass. */
import {
  lookupDataType,
  type AnatomyFamilyIR,
  type Behavior,
  type Binding,
  type ComponentBody,
  type ComponentIR,
  type DataType,
  type Expr,
  type ExternIR,
  type InputBinding,
  type SourceSpan,
  type Stmt,
  type ValueType,
} from '../../ir.ts';
import { isScalarText } from '../../support/value-domain.ts';
import { literalType } from './literal.ts';

export interface BehaviorValidationContext {
  expanded?: boolean;
  realized?: boolean;
  expressionTypes?: Map<Expr, ValueType>;
  readonly functions: ReadonlyMap<string, Behavior>;
  readonly props: ReadonlyMap<string, InputBinding>;
  readonly states: ReadonlyMap<string, Binding>;
  /** Validated domain handles are readable until the domain-lowering pass supplies storage. */
  readonly domainStates: ReadonlyMap<string, Binding>;
  readonly captures: ReadonlyMap<string, Binding>;
  readonly consumes: ReadonlyMap<string, Binding>;
  readonly signals: ReadonlyMap<string, Binding>;
  readonly externs: ReadonlyMap<string, ExternIR>;
  readonly families: ReadonlyMap<string, AnatomyFamilyIR>;
  readonly claimedFamilies: ReadonlySet<string>;
  fail(code: string, source: SourceSpan | undefined, detail: string, path?: string[]): never;
  checkType(type: ValueType, source: SourceSpan): void;
  checkBinding(binding: Binding): void;
  uniqueBindings(bindings: readonly Binding[]): void;
}

const CAP_OP_ARITY: Readonly<Record<string, number>> = {
  'clock.now': 0,
  'text.fold': 1,
  'text.contains': 2,
  'anatomy.partsOf': 2,
  'anatomy.indexOfSelf': 1,
  'anatomy.idOfSelf': 1,
  'anatomy.tableCell': 7,
  'anatomy.length': 1,
  'anatomy.at': 2,
  'anatomy.indexOfId': 2,
  'anatomy.step': 4,
  'anatomy.matchPrefix': 4,
  'anatomy.where': 3,
  'anatomy.indexOfState': 3,
  'anatomy.partId': 1,
  'anatomy.get': 2,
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

interface CheckedPath {
  readonly key: string;
  readonly root: string;
  readonly type: ValueType;
}

interface Scope {
  locals: Map<string, ValueType>;
  paths: Map<string, CheckedPath>;
  tags: Map<string, ReadonlySet<string>>;
  discriminants: Map<string, string>;
  preparedSlot?: string;
}
type EffectScope = 'body' | 'commit-effect';

const typesOf = (params: readonly Binding[]) => params.map((param) => param.type);

class BehaviorValidator {
  private readonly ir: ComponentIR;
  private readonly body: ComponentBody;
  private readonly context: BehaviorValidationContext;
  private readonly references = new WeakMap<Expr, CheckedPath>();
  private readonly effectSlots = new Map<string, readonly ValueType[]>();
  private readonly activeScopes = new Map<string, Scope[]>();
  private readonly pureCalls = new Map<string, Map<string, SourceSpan>>();
  private caller: string | undefined;
  private readonly fail: BehaviorValidationContext['fail'];

  constructor(ir: ComponentIR, body: ComponentBody, context: BehaviorValidationContext) {
    this.ir = ir;
    this.body = body;
    this.context = context;
    this.fail = context.fail;
  }

  private dataType(type?: ValueType) {
    return type ? lookupDataType(this.ir.types, type) : undefined;
  }
  private isText(type: ValueType): boolean {
    return type === 'text' || this.dataType(type)?.kind === 'text-literal';
  }

  private childScope(scope: Scope): Scope {
    return {
      locals: new Map(scope.locals),
      paths: new Map(scope.paths),
      tags: new Map(scope.tags),
      discriminants: new Map(scope.discriminants),
      ...(scope.preparedSlot ? { preparedSlot: scope.preparedSlot } : {}),
    };
  }

  /** Extend the checked local path one field at a time. Quote each segment independently. */
  private referencePath(value: Expr, type: ValueType): CheckedPath | undefined {
    if (value.kind === 'ref') return { key: JSON.stringify(value.id), root: value.id, type };
    if (value.kind !== 'field') return undefined;
    const parent = this.references.get(value.value);
    if (parent)
      return { key: `${parent.key}.${JSON.stringify(value.field)}`, root: parent.root, type };
  }

  private declaredTags(id: string, scope: Scope): readonly string[] {
    const type = this.dataType(scope.paths.get(id)?.type);
    return type?.kind === 'presence'
      ? ['omitted', 'present']
      : type?.kind === 'tagged'
        ? type.cases.map((arm) => arm.tag)
        : [];
  }

  private refineTag(scope: Scope, id: string, tag: string, equals: boolean): void {
    const possible = scope.tags.get(id) ?? new Set(this.declaredTags(id, scope));
    scope.tags.set(id, new Set([...possible].filter((item) => (item === tag) === equals)));
  }

  private testScope(scope: Scope, test: Expr, truth: boolean): Scope {
    if (test.kind === 'unary' && test.op === 'not')
      return this.testScope(scope, test.value, !truth);
    if (test.kind === 'bin' && ((test.op === 'and' && truth) || (test.op === 'or' && !truth)))
      return this.testScope(this.testScope(scope, test.left, truth), test.right, truth);
    const refined = this.childScope(scope);
    const reference = (value: Expr): string | undefined => {
      const path = this.references.get(value);
      if (path) refined.paths.set(path.key, path);
      return path?.key;
    };
    if (test.kind === 'hasValue') {
      const key = reference(test.value);
      if (key) this.refineTag(refined, key, 'present', truth);
    }
    if (test.kind === 'bin') {
      if (test.op === 'eq' || test.op === 'neq') {
        const discriminated = (value: Expr): string | undefined =>
          value.kind === 'tag'
            ? reference(value.value)
            : value.kind === 'ref'
              ? scope.discriminants.get(value.id)
              : undefined;
        const left = discriminated(test.left),
          right = discriminated(test.right);
        const id = left ?? right,
          value = left ? test.right : test.left;
        if (id && value.kind === 'lit' && value.value.kind === 'text')
          this.refineTag(refined, id, value.value.value, test.op === 'eq' ? truth : !truth);
      }
    }
    return refined;
  }

  private mergeLiveScopes(scope: Scope, live: readonly Scope[]): void {
    const paths = new Set([
      ...scope.paths.keys(),
      ...live.flatMap((branch) => [...branch.paths.keys()]),
    ]);
    for (const id of paths) {
      const references = [
        scope.paths.get(id),
        ...live.map((branch) => branch.paths.get(id)),
      ].filter(
        (reference): reference is CheckedPath =>
          reference !== undefined && scope.locals.has(reference.root)
      );
      const reference = references[0];
      if (!reference || references.some((item) => item.type !== reference.type)) {
        scope.tags.delete(id);
        continue;
      }
      scope.paths.set(id, reference);
      const declared = this.declaredTags(id, scope);
      if (!declared.length) continue;
      const union = new Set(live.flatMap((branch) => [...(branch.tags.get(id) ?? declared)]));
      scope.tags.set(id, union);
    }
  }

  private requireFn(id: string, src: SourceSpan) {
    return (
      this.context.functions.get(id) ?? this.fail('unknown-binding', src, `Unknown behavior ${id}.`)
    );
  }

  private recordCall(id: string, source: SourceSpan): void {
    if (this.caller === undefined) return;
    let calls = this.pureCalls.get(this.caller);
    if (!calls) this.pureCalls.set(this.caller, (calls = new Map()));
    if (!calls.has(id)) calls.set(id, source);
  }

  // A derivation has no arguments. Its dependency walk can cross recursive helpers,
  // but a helper called with new arguments does not itself read a derived value.
  private checkPureCycles(): void {
    if (!this.pureCalls.size) return;
    const finished = new Set<string>();
    const active = new Map<string, number>();
    const stack: {
      id: string;
      calls: Iterator<[string, SourceSpan]>;
      helpers?: Set<string>;
    }[] = [];
    const enter = (id: string, parent?: (typeof stack)[number]) => {
      const calls = this.pureCalls.get(id);
      if (!calls || finished.has(id)) return;
      let helpers: Set<string> | undefined;
      if (this.context.functions.get(id)!.params.length) {
        if (!parent) return;
        // Share visits only within this derivation. Another derivation may call the
        // same recursive group on a path back to itself.
        helpers = parent.helpers ??= new Set();
        if (helpers.has(id)) return;
        helpers.add(id);
      } else {
        active.set(id, stack.length);
      }
      stack.push({ id, calls: calls.entries(), helpers });
    };
    for (const root of this.pureCalls.keys()) {
      enter(root);
      while (stack.length) {
        const top = stack[stack.length - 1]!;
        const next = top.calls.next();
        if (next.done) {
          stack.pop();
          if (active.delete(top.id)) finished.add(top.id);
          continue;
        }
        const [callee, source] = next.value;
        const start = active.get(callee);
        if (start !== undefined) {
          const cycle = stack.slice(start).map((item) => item.id);
          cycle.push(callee);
          this.fail('pure-cycle', source, `Pure dependency cycle: ${cycle.join(' -> ')}.`, cycle);
        }
        enter(callee, top);
      }
    }
  }

  private isAssignable(value: Expr, actual: ValueType, expected: ValueType): boolean {
    if (actual === expected || (expected === 'text' && this.isText(actual))) return true;
    const literal = this.dataType(expected);
    if (literal?.kind === 'text-literal') {
      if (value.kind === 'lit' && value.value.kind === 'text')
        return value.value.value === literal.value;
      if (value.kind === 'cond')
        return (
          this.isAssignable(value.then, actual, expected) &&
          this.isAssignable(value.else, actual, expected)
        );
    }
    return false;
  }

  private requireType(
    value: Expr,
    expected: ValueType,
    scope: Scope,
    src: SourceSpan,
    phase: Behavior['phase'],
    detail: string
  ): void {
    this.requireAssignable(value, this.exprType(value, scope, src, phase), expected, src, detail);
  }

  private requireAssignable(
    value: Expr,
    actual: ValueType,
    expected: ValueType,
    src: SourceSpan,
    detail: string
  ): void {
    if (!this.isAssignable(value, actual, expected))
      this.fail('type-mismatch', src, `${detail}: expected ${expected}, received ${actual}.`);
  }

  private requireArgs(
    args: readonly Expr[],
    types: readonly ValueType[],
    scope: Scope,
    src: SourceSpan,
    phase: Behavior['phase'],
    name: string
  ): void {
    args.forEach((arg, index) =>
      this.requireType(arg, types[index]!, scope, src, phase, `${name} ${index}`)
    );
  }

  private literalText(value: Expr | undefined, src: SourceSpan): string {
    if (value?.kind !== 'lit' || value.value.kind !== 'text')
      this.fail('ir-shape', src, 'This operation requires a literal text name.');
    return value.value.value;
  }

  private checkArity(actual: number, expected: number, src: SourceSpan, name: string): void {
    if (actual !== expected)
      this.fail('wrong-arity', src, `${name} expects ${expected} arguments, received ${actual}.`);
  }

  private exprType(e: Expr, scope: Scope, src: SourceSpan, phase: Behavior['phase']): ValueType {
    const type = this.inferExprType(e, scope, src, phase);
    this.context.expressionTypes?.set(e, type);
    const reference = this.referencePath(e, type);
    if (reference) {
      this.references.set(e, reference);
      scope.paths.set(reference.key, reference);
    }
    return type;
  }

  private inferExprType(
    e: Expr,
    scope: Scope,
    src: SourceSpan,
    phase: Behavior['phase']
  ): ValueType {
    if (!e || typeof e !== 'object') this.fail('ir-shape', src, 'Expected an expression.');
    if (e.kind === 'lit') {
      const litKind = literalType(e.value) ?? this.fail('ir-shape', src, 'Invalid literal value.');
      if (litKind === 'numbers') return this.typeOf('number-list', src);
      if (litKind === 'texts') return this.typeOf('text-list', src);
      return litKind;
    }
    if (e.kind === 'ref')
      return scope.locals.get(e.id) ?? this.fail('unknown-binding', src, `Unknown local ${e.id}.`);
    if (e.kind === 'prepared') {
      if (!this.context.realized || scope.preparedSlot !== e.slot)
        this.fail('ir-shape', src, 'Prepared operands require the matching guarded commit effect.');
      const operands =
        this.effectSlots.get(e.slot) ??
        this.fail('unknown-binding', src, `Unknown effect slot ${e.slot}.`);
      if (!Number.isInteger(e.index) || e.index < 0 || e.index >= operands.length)
        this.fail('ir-shape', src, `Invalid operand ${e.index} of effect slot ${e.slot}.`);
      return operands[e.index]!;
    }
    if (e.kind === 'prop')
      return (
        this.context.props.get(e.id)?.type ??
        this.fail('unknown-binding', src, `Unknown prop ${e.id}.`)
      );
    if (e.kind === 'state')
      return (
        this.context.states.get(e.id)?.type ??
        this.context.domainStates.get(e.id)?.type ??
        this.fail('unknown-binding', src, `Unknown state ${e.id}.`)
      );
    if (e.kind === 'capture')
      return (
        this.context.captures.get(e.id)?.type ??
        this.fail('unknown-binding', src, `Unknown capture ${e.id}.`)
      );
    if (e.kind === 'context')
      return (
        this.context.consumes.get(e.id)?.type ??
        this.fail('unknown-binding', src, `Unknown context ${e.id}.`)
      );
    if (e.kind === 'derived') {
      const fn = this.requireFn(e.id, src);
      if (fn.phase !== 'pure')
        this.fail('invalid-phase', src, `Derived read ${e.id} requires a pure behavior.`);
      this.checkArity(0, fn.params.length, src, e.id);
      this.recordCall(e.id, src);
      return fn.binding.type;
    }
    if (e.kind === 'hasValue') {
      if (this.dataType(this.exprType(e.value, scope, src, phase))?.kind !== 'presence')
        this.fail('type-mismatch', src, 'hasValue requires presence value.');
      return 'bool';
    }
    if (e.kind === 'record') {
      if (!Array.isArray(e.fields))
        this.fail('ir-shape', src, 'Record construction requires a field list.');
      const rec = this.dataType(e.type);
      if (rec?.kind !== 'record' || rec.fields.length !== e.fields.length)
        this.fail('type-mismatch', src, 'Record field count mismatch.');
      const fmap = new Map(rec.fields.map((f) => [f.name, f.type]));
      const seen = new Set<string>();
      for (const field of e.fields) {
        if (!field || typeof field !== 'object' || Array.isArray(field))
          this.fail('ir-shape', src, 'Record field must be an object.');
        if (seen.has(field.name) || !fmap.has(field.name))
          this.fail('type-mismatch', src, `Invalid record field ${field.name}.`);
        seen.add(field.name);
        this.requireType(
          field.value,
          fmap.get(field.name)!,
          scope,
          src,
          phase,
          `Record field ${field.name}`
        );
      }
      return e.type;
    }
    if (e.kind === 'capOp') return this.capOpType(e, scope, src, phase);
    if (e.kind === 'field') {
      const type = this.dataType(this.exprType(e.value, scope, src, phase));
      if (type?.kind === 'record')
        return (
          type.fields.find((field) => field.name === e.field)?.type ??
          this.fail('unknown-binding', src, `Unknown record field ${e.field}.`)
        );
      const reference = this.references.get(e.value);
      const tags = reference ? scope.tags.get(reference.key) : undefined;
      if (
        type?.kind === 'presence' &&
        tags?.size === 1 &&
        tags.has('present') &&
        e.field === 'value'
      )
        return type.value;
      if (type?.kind === 'tagged') {
        const possible = type.cases.filter((arm) => !tags || tags.has(arm.tag));
        const fields = possible.map((arm) => {
          const record = this.dataType(arm.payload);
          return record?.kind === 'record'
            ? record.fields.find((field) => field.name === e.field)?.type
            : undefined;
        });
        if (fields.length && fields[0] && fields.every((field) => field === fields[0]))
          return fields[0];
      }
      return this.fail(
        'type-mismatch',
        src,
        `Field ${e.field} requires a record or a narrowed tagged value.`
      );
    }
    if (e.kind === 'unary') {
      if (e.op !== 'not' && e.op !== 'neg')
        this.fail('ir-shape', src, `Unknown unary operator ${e.op}.`);
      const type = e.op === 'not' ? 'bool' : 'number';
      this.requireType(e.value, type, scope, src, phase, `Unary ${e.op} operand`);
      return type;
    }
    if (e.kind === 'tagged') {
      const type = this.dataType(e.type);
      if (type?.kind === 'presence') {
        if (e.tag === 'present')
          this.requireType(e.payload, type.value, scope, src, phase, 'Present payload');
        else if (e.tag === 'omitted') this.exprType(e.payload, scope, src, phase);
        else this.fail('ir-shape', src, `Unknown presence tag ${e.tag}.`);
      } else if (type?.kind === 'tagged') {
        const arm =
          type.cases.find((item) => item.tag === e.tag) ??
          this.fail('ir-shape', src, `Unknown tag ${e.tag}.`);
        this.requireType(e.payload, arm.payload, scope, src, phase, `${e.tag} payload`);
      } else
        this.fail('type-mismatch', src, 'Tagged construction requires a tagged or presence type.');
      return e.type;
    }
    if (e.kind === 'tag') {
      const type = this.dataType(this.exprType(e.value, scope, src, phase));
      if (type?.kind !== 'tagged' && type?.kind !== 'presence')
        this.fail('type-mismatch', src, 'Tag access requires a tagged or presence value.');
      const discriminant = type.kind === 'tagged' ? type.discriminant : 'kind';
      if (e.discriminant !== undefined && e.discriminant !== discriminant)
        this.fail('ir-shape', src, `Unknown discriminant ${e.discriminant}.`);
      return 'text';
    }
    if (e.kind === 'list') {
      const listKind = e.type ? this.dataType(e.type)?.kind : undefined;
      if (!e.type || (listKind !== 'text-list' && listKind !== 'number-list'))
        this.fail('type-mismatch', src, 'List requires a text-list or number-list result type.');
      if (!Array.isArray(e.items))
        this.fail('ir-shape', src, 'List construction requires an item list.');
      const itemType = listKind === 'number-list' ? 'number' : 'text';
      for (let i = 0; i < e.items.length; i++) {
        if (!Object.hasOwn(e.items, i)) this.fail('ir-shape', src, `Missing list item ${i}.`);
        this.requireType(e.items[i]!, itemType, scope, src, phase, 'List item');
      }
      return e.type;
    }
    if (e.kind === 'bin') {
      if (e.op === 'and' || e.op === 'or') {
        this.requireType(e.left, 'bool', scope, src, phase, `Logical ${e.op} left operand`);
        this.requireType(
          e.right,
          'bool',
          this.testScope(scope, e.left, e.op === 'and'),
          src,
          phase,
          `Logical ${e.op} right operand`
        );
        return 'bool';
      }
      const left = this.exprType(e.left, scope, src, phase),
        right = this.exprType(e.right, scope, src, phase);
      if (e.op === 'eq' || e.op === 'neq') {
        const kinds = [left, right].map((type) => this.dataType(type)?.kind);
        if (kinds.includes('part') || kinds.includes('parts'))
          this.context.fail(
            'type-mismatch',
            src,
            'Anatomy parts have no equality. Compare a state they expose.'
          );
        if (e.operandType !== undefined) {
          this.context.checkType(e.operandType, src);
          this.requireAssignable(e.left, left, e.operandType, src, 'Equality left operand');
          this.requireAssignable(e.right, right, e.operandType, src, 'Equality right operand');
        } else if (
          left === 'tokens' ||
          right === 'tokens' ||
          (this.dataType(left) && !this.isText(left)) ||
          (this.dataType(right) && !this.isText(right))
        )
          this.fail('type-mismatch', src, 'Composite equality requires an operand type.');
        else if (left !== right && !(this.isText(left) && this.isText(right)))
          this.fail(
            'type-mismatch',
            src,
            `Equality requires operands from one domain: received ${left} and ${right}.`
          );
        return 'bool';
      }
      if (e.op === 'concat') {
        if (!this.isText(left) || !this.isText(right))
          this.fail('type-mismatch', src, 'Concatenation requires text operands.');
        return 'text';
      }
      if (['lt', 'lte', 'gt', 'gte'].includes(e.op)) {
        if (
          !(left === 'number' && right === 'number') &&
          !(this.isText(left) && this.isText(right))
        )
          this.fail('type-mismatch', src, 'Comparison requires operands from one ordered domain.');
        return 'bool';
      }
      if (!['add', 'sub', 'mul', 'div', 'mod'].includes(e.op))
        this.fail('ir-shape', src, `Unknown binary operator ${e.op}.`);
      if (left !== 'number' || right !== 'number')
        this.fail('type-mismatch', src, `Arithmetic ${e.op} requires number operands.`);
      return 'number';
    }
    if (e.kind === 'cond') {
      this.requireType(e.test, 'bool', scope, src, phase, 'Conditional test');
      const thenType = this.exprType(e.then, this.testScope(scope, e.test, true), src, phase),
        elseType = this.exprType(e.else, this.testScope(scope, e.test, false), src, phase);
      if (thenType === elseType) return thenType;
      if (this.isText(thenType) && this.isText(elseType)) return 'text';
      return this.fail(
        'type-mismatch',
        src,
        `Conditional arms disagree: ${thenType} and ${elseType}.`
      );
    }
    if (e.kind === 'call') {
      if (!Array.isArray(e.args))
        this.fail('ir-shape', src, 'Expression call requires an argument list.');
      const callee = this.requireFn(e.fn, src);
      if (callee.phase !== 'pure' && callee.phase !== 'init')
        this.fail('invalid-phase', src, `Expression call ${e.fn} must be pure.`);
      this.checkArity(e.args.length, callee.params.length, src, e.fn);
      this.recordCall(e.fn, src);
      this.requireArgs(e.args, typesOf(callee.params), scope, src, phase, `Call ${e.fn} argument`);
      return callee.binding.type;
    }
    return this.fail('ir-shape', src, `Unknown expression kind ${(e as { kind?: unknown }).kind}.`);
  }

  /** The reference to the data type of `kind` that `matches`. */
  private typeOf<K extends DataType['kind']>(
    kind: K,
    source: SourceSpan,
    matches: (type: DataType & { kind: K }) => boolean = () => true
  ): ValueType {
    const index = this.ir.types.findIndex(
      (type) => type.kind === kind && matches(type as DataType & { kind: K })
    );
    return index < 0
      ? this.fail('ir-shape', source, `The component declares no matching ${kind} type.`)
      : `data:${index}`;
  }

  private roleOf({ family, role }: { family: string; role: string }) {
    return this.context.families.get(family)?.roles.find((item) => item.name === role);
  }

  private capOpType(
    e: Extract<Expr, { kind: 'capOp' }>,
    scope: Scope,
    src: SourceSpan,
    phase: Behavior['phase']
  ): ValueType {
    const source = e.source ?? src;
    if (typeof e.cap !== 'string' || typeof e.op !== 'string')
      this.fail('ir-shape', source, 'Capability operation requires a capability and a name.');
    const op = `${e.cap}.${e.op}`;
    const bad = (detail: string): never => this.fail('ir-shape', source, `${op}: ${detail}`);
    if (!Array.isArray(e.args))
      this.fail('ir-shape', source, 'Capability operation requires an argument list.');
    const args = Array.from(e.args, (arg) => this.exprType(arg, scope, source, phase));
    const arity = Object.hasOwn(CAP_OP_ARITY, op)
      ? CAP_OP_ARITY[op]!
      : this.fail('ir-shape', source, `Unknown capability operation ${op}.`);
    const onFamily = ['partsOf', 'indexOfSelf', 'idOfSelf', 'tableCell'].includes(e.op);
    // An operation on parts reports a wrong receiver before a wrong argument count.
    if (e.cap !== 'anatomy' || onFamily) this.checkArity(args.length, arity, source, op);
    const text = (index: number): string => this.literalText(e.args[index], source);
    const takes = (first: number, ...types: ValueType[]): void =>
      types.forEach((type, i) =>
        this.requireAssignable(
          e.args[first + i]!,
          args[first + i]!,
          type,
          source,
          `${op} argument ${first + i}`
        )
      );
    if (op === 'clock.now') {
      if (phase === 'pure' || phase === 'init')
        this.fail('illegal-effect', source, 'Clock access is not allowed in pure/init phase.');
      return 'number';
    }
    if (e.cap === 'text') {
      takes(0, ...args.map(() => 'text' as const));
      return e.op === 'fold' ? 'text' : 'bool';
    }
    if (onFamily) {
      const family = text(0);
      if (!this.context.claimedFamilies.has(family)) bad(`unclaimed anatomy family ${family}.`);
      if (e.op === 'indexOfSelf') return 'number';
      if (e.op === 'idOfSelf') return 'text';
      const roleAt = (index: number) =>
        this.roleOf({ family, role: text(index) }) ?? bad(`unknown anatomy role ${text(index)}.`);
      const role = roleAt(1).name;
      if (e.op === 'partsOf')
        return this.typeOf('parts', source, (type) => type.family === family && type.role === role);
      const { states } = roleAt(2);
      // The row id is required; an empty name leaves out a span.
      for (const [index, type] of [
        [3, 'text'],
        [4, 'number'],
        [5, 'number'],
      ] as const) {
        const name = text(index);
        if ((name || index === 3) && states.find((state) => state.name === name)?.type !== type)
          bad(`invalid ${type} state ${name}.`);
      }
      takes(6, 'number');
      return this.typeOf(
        'record',
        source,
        ({ fields }) =>
          fields.length === TABLE_COORDINATES.length &&
          TABLE_COORDINATES.every(
            ([name, type], i) => fields[i]!.name === name && fields[i]!.type === type
          )
      );
    }
    const receiver = this.dataType(args[0]);
    const single = e.op === 'partId' || e.op === 'get';
    if (receiver?.kind !== (single ? 'part' : 'parts'))
      return this.fail('type-mismatch', source, `${op} requires ${single ? 'part' : 'parts'}.`);
    this.checkArity(args.length, arity, source, op);
    const { family, role } = receiver as Extract<DataType, { kind: 'part' | 'parts' }>;
    const state = (): ValueType =>
      this.roleOf({ family, role })?.states.find((field) => field.name === text(1))?.type ??
      bad(`invalid anatomy state ${text(1)}.`);
    switch (e.op) {
      case 'partId':
        return 'text';
      case 'get':
        return state();
      case 'at':
        takes(1, 'number');
        return this.typeOf('part', source, (type) => type.family === family && type.role === role);
      case 'indexOfId':
        takes(1, 'text');
        break;
      case 'step':
        takes(1, 'number', 'number', 'bool');
        break;
      case 'matchPrefix':
        if (state() !== 'text') bad(`state ${text(1)} is not text.`);
        takes(2, 'text', 'number');
        break;
      case 'where':
      case 'indexOfState':
        takes(2, state());
        if (e.op === 'where') return args[0]!;
        break;
      case 'length':
        break;
      default:
        bad('no result type.');
    }
    return 'number';
  }

  private bindLocal(binding: Binding, scope: Scope): void {
    this.context.checkBinding(binding);
    if (scope.locals.has(binding.id) || this.effectSlots.has(binding.id))
      this.fail('ir-shape', binding.source, `Duplicate local ${binding.id}.`);
    scope.locals.set(binding.id, binding.type);
  }

  private checkBlock(
    statements: readonly Stmt[],
    scope: Scope,
    behavior: Behavior,
    entry = false
  ): boolean {
    if (!Array.isArray(statements))
      this.fail(
        'ir-shape',
        behavior.binding.source ?? this.body.source,
        'Behavior body must be an array of statements.'
      );
    let terminates = false;
    let slotPrefix = entry;
    const caller = this.caller;
    for (const statement of statements) {
      if (!statement || typeof statement !== 'object' || Array.isArray(statement))
        this.fail(
          'ir-shape',
          behavior.binding.source ?? this.body.source,
          'Statements must be objects.'
        );
      // Dead tails are still type checked, but cannot introduce a reactive cycle.
      if (terminates) this.caller = undefined;
      slotPrefix &&= statement.kind === 'effect-slot';
      terminates = this.checkStmt(statement, scope, behavior, 'body', slotPrefix) || terminates;
    }
    this.caller = caller;
    return terminates;
  }

  private checkStmt(
    stmt: Stmt,
    scope: Scope,
    behavior: Behavior,
    effectScope: EffectScope = 'body',
    slotDeclaration = false
  ): boolean {
    const stmtSource = stmt.source ?? this.body.source;
    const phase = behavior.phase;
    const needs = (allowed: boolean | undefined, detail: string): void => {
      if (!allowed) this.fail('ir-shape', stmtSource, detail);
    };
    const guard = 'guard' in stmt ? stmt.guard : undefined;
    if (guard !== undefined) {
      if (!this.context.realized || effectScope !== 'commit-effect')
        this.fail('ir-shape', stmt.source, 'Effect guards require a realized commit.');
      if (typeof guard !== 'string' || !this.effectSlots.has(guard))
        this.fail('unknown-binding', stmt.source, `Unknown effect slot ${String(guard)}.`);
      scope = { ...scope, preparedSlot: guard };
    }
    if (
      this.context.realized &&
      effectScope === 'body' &&
      (stmt.kind === 'emit' ||
        (stmt.kind === 'call' &&
          (stmt.effect === 'start' || stmt.effect === 'cancel' || stmt.effect === 'cap')))
    )
      this.fail('ir-shape', stmt.source, 'Realized effects must occur inside a commit.');
    const effectful = (): void => {
      if (phase === 'pure' || phase === 'init')
        this.fail(
          'illegal-effect',
          stmt.source,
          `${stmt.kind} is not allowed in ${phase} behavior ${behavior.binding.id}.`
        );
    };
    if (stmt.kind === 'effect-slot') {
      needs(
        this.context.realized && slotDeclaration,
        'Effect slots must be declared at the entry of a realized behavior.'
      );
      effectful();
      if (typeof stmt.id !== 'string' || !stmt.id || typeof stmt.name !== 'string' || !stmt.name)
        this.fail('ir-shape', stmt.source, 'Effect slots require nonempty id and name.');
      if (this.effectSlots.has(stmt.id) || scope.locals.has(stmt.id))
        this.fail('ir-shape', stmt.source, `Duplicate effect slot ${stmt.id}.`);
      needs(Array.isArray(stmt.operands), 'Effect slot operands require a type list.');
      stmt.operands.forEach((type) => this.context.checkType(type, stmt.source));
      this.effectSlots.set(stmt.id, stmt.operands);
    } else if (stmt.kind === 'prepare') {
      needs(this.context.realized, 'Preparing an effect requires realized IR.');
      effectful();
      needs(Array.isArray(stmt.values), 'Prepared effects require a value list.');
      const operands =
        this.effectSlots.get(stmt.slot) ??
        this.fail('unknown-binding', stmt.source, `Unknown effect slot ${stmt.slot}.`);
      this.checkArity(stmt.values.length, operands.length, stmt.source, `Effect slot ${stmt.slot}`);
      this.requireArgs(stmt.values, operands, scope, stmt.source, phase, 'Prepared operand');
    } else if (stmt.kind === 'scope') {
      needs(
        this.context.expanded || this.context.realized,
        'Lexical helper scopes require expanded IR.'
      );
      effectful();
      if (typeof stmt.label !== 'string' || !stmt.label || this.activeScopes.has(stmt.label))
        this.fail('ir-shape', stmt.source, `Invalid or active helper scope ${stmt.label}.`);
      const exits: Scope[] = [];
      this.activeScopes.set(stmt.label, exits);
      const inner = this.childScope(scope);
      let terminates: boolean;
      try {
        terminates = this.checkBlock(stmt.body, inner, behavior);
      } finally {
        this.activeScopes.delete(stmt.label);
      }
      const live = [...exits, ...(terminates ? [] : [inner])];
      if (live.length) this.mergeLiveScopes(scope, live);
      return !live.length;
    } else if (stmt.kind === 'exit') {
      needs(
        this.context.expanded || this.context.realized,
        'Lexical helper exits require expanded IR.'
      );
      effectful();
      const target =
        this.activeScopes.get(stmt.label) ??
        this.fail('unknown-binding', stmt.source, `No active helper scope ${stmt.label}.`);
      target.push(this.childScope(scope));
      return true;
    } else if (stmt.kind === 'let') {
      this.context.checkBinding(stmt.binding);
      this.requireType(
        stmt.value,
        stmt.binding.type,
        scope,
        stmt.source,
        phase,
        `Local ${stmt.binding.name}`
      );
      this.bindLocal(stmt.binding, scope);
      if (stmt.value.kind === 'tag') {
        const reference = this.references.get(stmt.value.value);
        if (reference) scope.discriminants.set(stmt.binding.id, reference.key);
      } else if (stmt.value.kind === 'ref' && scope.discriminants.has(stmt.value.id))
        scope.discriminants.set(stmt.binding.id, scope.discriminants.get(stmt.value.id)!);
    } else if (stmt.kind === 'await') {
      if (this.activeScopes.size)
        this.fail('invalid-phase', stmt.source, 'An inline helper scope cannot suspend.');
      if (phase !== 'task') this.fail('invalid-phase', stmt.source, 'Await requires task phase.');
      needs(Array.isArray(stmt.args), 'Await requires an argument list.');
      if (stmt.binding) this.context.checkBinding(stmt.binding);
      const ext =
        this.context.externs.get(stmt.extern) ??
        this.fail('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
      this.checkArity(stmt.args.length, ext.params.length, stmt.source, ext.name);
      this.requireArgs(
        stmt.args,
        typesOf(ext.params),
        scope,
        stmt.source,
        phase,
        `Extern ${ext.name} argument`
      );
      if (stmt.binding) {
        if (stmt.binding.type !== ext.binding.type)
          this.fail('type-mismatch', stmt.source, 'Await result type mismatch.');
        this.bindLocal(stmt.binding, scope);
      }
    } else if (stmt.kind === 'set' || stmt.kind === 'emit') {
      effectful();
      if (stmt.kind === 'set' && this.context.domainStates.has(stmt.target))
        this.fail('illegal-effect', stmt.source, `Domain handle ${stmt.target} is read-only.`);
      const target =
        stmt.kind === 'set'
          ? this.context.states.get(stmt.target)
          : this.context.signals.get(stmt.target);
      if (!target)
        this.fail(
          'unknown-binding',
          stmt.source,
          `Unknown ${stmt.kind === 'set' ? 'state' : 'signal'} ${stmt.target}.`
        );
      this.requireType(
        stmt.value,
        target.type,
        scope,
        stmt.source,
        phase,
        `${stmt.kind} ${target.name}`
      );
    } else if (stmt.kind === 'commit') {
      needs(this.context.realized, 'Commit nodes require realized IR validation.');
      effectful();
      needs(Array.isArray(stmt.fields), 'Commit fields must be an array.');
      needs(Array.isArray(stmt.effects), 'Commit effects must be an array.');
      const fields = new Set<string>();
      for (const id of stmt.fields) {
        if (!this.context.states.has(id))
          this.fail('unknown-binding', stmt.source, `Unknown committed state ${id}.`);
        if (fields.has(id)) this.fail('ir-shape', stmt.source, `Duplicate committed state ${id}.`);
        fields.add(id);
      }
      const guards = new Set<string>();
      for (const effect of stmt.effects) {
        if (!effect || typeof effect !== 'object' || Array.isArray(effect))
          this.fail('ir-shape', stmtSource, 'Commit effects must be objects.');
        if (
          effect.kind !== 'emit' &&
          !(effect.kind === 'call' && ['start', 'cancel', 'cap'].includes(effect.effect ?? ''))
        ) {
          this.fail(
            'ir-shape',
            effect.source,
            'Commit effects must be signals, task operations or capability commands.'
          );
        }
        if (effect.guard !== undefined) {
          if (guards.has(effect.guard))
            this.fail(
              'ir-shape',
              effect.source,
              `Duplicate committed effect slot ${effect.guard}.`
            );
          guards.add(effect.guard);
        }
        this.checkStmt(effect, scope, behavior, 'commit-effect');
      }
    } else if (stmt.kind === 'return') {
      if (stmt.value)
        this.requireType(
          stmt.value,
          behavior.binding.type,
          scope,
          stmt.source,
          phase,
          `Return from ${behavior.binding.id}`
        );
      else if (behavior.binding.type !== 'unit')
        this.fail(
          'type-mismatch',
          stmt.source,
          `Return from ${behavior.binding.id} requires ${behavior.binding.type}.`
        );
      return true;
    } else if (stmt.kind === 'fail') {
      effectful();
      needs(isScalarText(stmt.reason), 'Failure reason requires text.');
      return true;
    } else if (stmt.kind === 'if') {
      this.requireType(stmt.test, 'bool', scope, stmt.source, phase, 'If condition');
      const thenScope = this.testScope(scope, stmt.test, true),
        elseScope = this.testScope(scope, stmt.test, false);
      const thenEnds = this.checkBlock(stmt.then, thenScope, behavior);
      const elseEnds = this.checkBlock(stmt.else, elseScope, behavior);
      const live = [...(thenEnds ? [] : [thenScope]), ...(elseEnds ? [] : [elseScope])];
      if (live.length) this.mergeLiveScopes(scope, live);
      return !live.length;
    } else if (stmt.kind === 'match') {
      const type = this.dataType(this.exprType(stmt.value, scope, stmt.source, phase));
      needs(Array.isArray(stmt.cases), 'Match requires a case list.');
      if (stmt.mode !== 'presence' && stmt.mode !== 'tagged')
        this.fail('ir-shape', stmt.source, `Unknown match mode ${stmt.mode}.`);
      if (type?.kind !== stmt.mode)
        this.fail(
          'type-mismatch',
          stmt.source,
          `Match ${stmt.mode} requires a ${stmt.mode} value.`
        );
      const tags =
        type.kind === 'presence' ? ['omitted', 'present'] : type.cases.map((arm) => arm.tag);
      const discriminant = type.kind === 'presence' ? 'kind' : type.discriminant;
      if (stmt.discriminant !== undefined && stmt.discriminant !== discriminant)
        this.fail('ir-shape', stmt.source, `Unknown match discriminant ${stmt.discriminant}.`);
      const seen = new Set<string>();
      const live: Scope[] = [];
      const reference = this.references.get(stmt.value);
      for (const arm of stmt.cases) {
        if (!arm || typeof arm !== 'object' || Array.isArray(arm))
          this.fail('ir-shape', stmtSource, 'Match cases must be objects.');
        if (!tags.includes(arm.tag) || seen.has(arm.tag))
          this.fail('ir-shape', stmt.source, `Invalid or duplicate match tag ${arm.tag}.`);
        seen.add(arm.tag);
        const armScope = this.childScope(scope);
        if (reference) armScope.tags.set(reference.key, new Set([arm.tag]));
        if (arm.binding) {
          this.context.checkBinding(arm.binding);
          const payload =
            type.kind === 'presence'
              ? arm.tag === 'present'
                ? type.value
                : undefined
              : type.cases.find((item) => item.tag === arm.tag)!.payload;
          if (!payload || arm.binding.type !== payload)
            this.fail('type-mismatch', stmt.source, `${arm.tag} payload type mismatch.`);
          this.bindLocal(arm.binding, armScope);
        }
        if (!this.checkBlock(arm.body, armScope, behavior)) live.push(armScope);
      }
      if (seen.size !== tags.length) {
        const unmatched = this.childScope(scope);
        if (reference)
          unmatched.tags.set(reference.key, new Set(tags.filter((tag) => !seen.has(tag))));
        live.push(unmatched);
      }
      if (live.length) this.mergeLiveScopes(scope, live);
      return !live.length;
    } else if (stmt.kind === 'call') {
      needs(Array.isArray(stmt.args), 'Statement call requires an argument list.');
      if (stmt.effect === 'cap') {
        effectful();
        const args = Array.from(stmt.args, (arg) => this.exprType(arg, scope, stmt.source, phase));
        if (stmt.cap === 'focus') {
          if (
            stmt.op !== 'focusSelf' ||
            !this.body.capabilities.some((cap) => cap.kind === 'focus') ||
            args.length > 1
          ) {
            this.fail('ir-shape', stmt.source, `Invalid focus call ${stmt.op}.`);
          }
          if (args.length === 1) {
            this.requireAssignable(stmt.args[0]!, args[0]!, 'text', stmt.source, 'Focus options');
          }
          return true;
        }
        if (stmt.cap === 'focusRoving') {
          if (
            ![
              'focusFirst',
              'focusLast',
              'focusNext',
              'focusPrev',
              'focusSelected',
              'configure',
            ].includes(stmt.op!) ||
            args.length !== (stmt.op === 'configure' ? 1 : 0)
          )
            this.fail('ir-shape', stmt.source, `Invalid focusRoving call ${stmt.op}.`);
          return true;
        }
        if (stmt.cap !== 'anatomy' || (stmt.op !== 'call' && stmt.op !== 'focusSelf'))
          this.fail('ir-shape', stmt.source, `Unknown capability call ${stmt.cap}.${stmt.op}.`);
        const receiver = this.dataType(args[0]);
        const role = receiver?.kind === 'part' ? this.roleOf(receiver) : undefined;
        if (!role)
          this.fail('type-mismatch', stmt.source, 'Anatomy call requires a part receiver.');
        if (stmt.op === 'focusSelf') {
          if (!role.focusSelf || args.length < 1 || args.length > 2)
            this.fail('ir-shape', stmt.source, 'Invalid anatomy focusSelf call.');
          if (args.length === 2)
            this.requireAssignable(stmt.args[1]!, args[1]!, 'text', stmt.source, 'Focus options');
        } else {
          const name = this.literalText(stmt.args[1], stmt.source);
          const action =
            role.actions.find((item) => item.name === name) ??
            this.fail('unknown-binding', stmt.source, `Unknown anatomy action ${name}.`);
          this.checkArity(args.length - 2, action.params.length, stmt.source, `anatomy.${name}`);
          action.params.forEach((type, index) =>
            this.requireAssignable(
              stmt.args[index + 2]!,
              args[index + 2]!,
              type,
              stmt.source,
              `Anatomy action ${name} argument ${index}`
            )
          );
        }
      } else {
        const callee = this.requireFn(stmt.fn, stmt.source);
        if (stmt.effect === 'start' || stmt.effect === 'cancel') {
          effectful();
          if (!this.body.tasks.some((task) => task.fn === stmt.fn) || callee.phase !== 'task')
            this.fail('unknown-binding', stmt.source, `Unknown task ${stmt.fn}.`);
          this.checkArity(
            stmt.args.length,
            stmt.effect === 'start' ? callee.params.length : 0,
            stmt.source,
            `Task ${stmt.effect} ${stmt.fn}`
          );
        } else {
          if (stmt.effect !== undefined && stmt.effect !== 'invoke')
            this.fail('ir-shape', stmt.source, `Unknown call effect ${stmt.effect}.`);
          if (callee.phase === 'task')
            this.fail('invalid-phase', stmt.source, `Task ${stmt.fn} requires start or cancel.`);
          if (callee.phase === 'action') {
            if (this.context.realized)
              this.fail(
                'ir-shape',
                stmt.source,
                'Realized IR cannot invoke an unexpanded action helper.'
              );
            effectful();
          }
          this.checkArity(stmt.args.length, callee.params.length, stmt.source, stmt.fn);
          this.recordCall(stmt.fn, stmt.source);
        }
        this.requireArgs(
          stmt.args,
          typesOf(callee.params),
          scope,
          stmt.source,
          phase,
          `Call ${stmt.fn} argument`
        );
      }
    } else
      this.fail(
        'ir-shape',
        stmtSource,
        `Unknown statement kind ${(stmt as { kind?: unknown }).kind}.`
      );
    return false;
  }

  validate(): void {
    for (const behavior of this.body.behaviors) {
      this.effectSlots.clear();
      this.activeScopes.clear();
      if (!['pure', 'init', 'action', 'task'].includes(behavior.phase))
        this.fail('invalid-phase', behavior.binding.source, `Unknown phase ${behavior.phase}.`);
      this.context.uniqueBindings(behavior.params);
      const scope: Scope = {
        locals: new Map(behavior.params.map((param) => [param.id, param.type])),
        paths: new Map(),
        tags: new Map(),
        discriminants: new Map(),
      };
      this.caller =
        behavior.phase === 'pure' || behavior.phase === 'init' ? behavior.binding.id : undefined;
      const terminates = this.checkBlock(behavior.body, scope, behavior, true);
      if (behavior.binding.type !== 'unit' && !terminates)
        this.fail(
          'type-mismatch',
          behavior.binding.source,
          `Behavior ${behavior.binding.id} may complete without returning ${behavior.binding.type}.`
        );
    }
    this.checkPureCycles();
  }
}

export function validateBehaviors(
  ir: ComponentIR,
  body: ComponentBody,
  context: BehaviorValidationContext
): void {
  new BehaviorValidator(ir, body, context).validate();
}
