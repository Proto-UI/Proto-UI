/** Typed behavior admission and flow scopes shared by every lowering pass. */
import {
  lookupDataType,
  type AnatomyFamilyIR,
  type Behavior,
  type Binding,
  type ComponentBody,
  type ComponentIR,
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

class BehaviorValidator {
  private readonly ir: ComponentIR;
  private readonly body: ComponentBody;
  private readonly context: BehaviorValidationContext;
  private readonly references = new WeakMap<Expr, CheckedPath>();
  private readonly effectSlots = new Map<string, readonly ValueType[]>();
  private readonly activeScopes = new Map<string, Scope[]>();
  private readonly pureCalls = new Map<string, Map<string, SourceSpan>>();
  private caller: string | undefined;

  constructor(ir: ComponentIR, body: ComponentBody, context: BehaviorValidationContext) {
    this.ir = ir;
    this.body = body;
    this.context = context;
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
      this.context.functions.get(id) ??
      this.context.fail('unknown-binding', src, `Unknown behavior ${id}.`)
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
          this.context.fail(
            'pure-cycle',
            source,
            `Pure dependency cycle: ${cycle.join(' -> ')}.`,
            cycle
          );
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
      this.context.fail(
        'type-mismatch',
        src,
        `${detail}: expected ${expected}, received ${actual}.`
      );
  }

  private literalText(value: Expr | undefined, src: SourceSpan): string {
    if (value?.kind !== 'lit' || value.value.kind !== 'text')
      this.context.fail('ir-shape', src, 'This operation requires a literal text name.');
    return value.value.value;
  }

  private checkArity(actual: number, expected: number, src: SourceSpan, name: string): void {
    if (actual !== expected)
      this.context.fail(
        'wrong-arity',
        src,
        `${name} expects ${expected} arguments, received ${actual}.`
      );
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
    if (!e || typeof e !== 'object') this.context.fail('ir-shape', src, 'Expected an expression.');
    if (e.kind === 'lit') {
      const litKind =
        literalType(e.value) ?? this.context.fail('ir-shape', src, 'Invalid literal value.');
      if (litKind === 'numbers') {
        const idx = this.ir.types.findIndex((dt) => dt.kind === 'number-list');
        if (idx < 0)
          this.context.fail('ir-shape', src, 'Numbers literal requires a number-list data type.');
        return `data:${idx}`;
      }
      if (litKind === 'texts') {
        const idx = this.ir.types.findIndex((dt) => dt.kind === 'text-list');
        if (idx < 0)
          this.context.fail('ir-shape', src, 'Texts literal requires a text-list data type.');
        return `data:${idx}`;
      }
      return litKind;
    }
    if (e.kind === 'ref')
      return (
        scope.locals.get(e.id) ??
        this.context.fail('unknown-binding', src, `Unknown local ${e.id}.`)
      );
    if (e.kind === 'prepared') {
      if (!this.context.realized || scope.preparedSlot !== e.slot)
        this.context.fail(
          'ir-shape',
          src,
          'Prepared operands require the matching guarded commit effect.'
        );
      const operands =
        this.effectSlots.get(e.slot) ??
        this.context.fail('unknown-binding', src, `Unknown effect slot ${e.slot}.`);
      if (!Number.isInteger(e.index) || e.index < 0 || e.index >= operands.length)
        this.context.fail('ir-shape', src, `Invalid operand ${e.index} of effect slot ${e.slot}.`);
      return operands[e.index]!;
    }
    if (e.kind === 'prop')
      return (
        this.context.props.get(e.id)?.type ??
        this.context.fail('unknown-binding', src, `Unknown prop ${e.id}.`)
      );
    if (e.kind === 'state')
      return (
        this.context.states.get(e.id)?.type ??
        this.context.domainStates.get(e.id)?.type ??
        this.context.fail('unknown-binding', src, `Unknown state ${e.id}.`)
      );
    if (e.kind === 'capture')
      return (
        this.context.captures.get(e.id)?.type ??
        this.context.fail('unknown-binding', src, `Unknown capture ${e.id}.`)
      );
    if (e.kind === 'context')
      return (
        this.context.consumes.get(e.id)?.type ??
        this.context.fail('unknown-binding', src, `Unknown context ${e.id}.`)
      );
    if (e.kind === 'derived') {
      const fn = this.requireFn(e.id, src);
      if (fn.phase !== 'pure')
        this.context.fail('invalid-phase', src, `Derived read ${e.id} requires a pure behavior.`);
      this.checkArity(0, fn.params.length, src, e.id);
      this.recordCall(e.id, src);
      return fn.binding.type;
    }
    if (e.kind === 'hasValue') {
      if (this.dataType(this.exprType(e.value, scope, src, phase))?.kind !== 'presence')
        this.context.fail('type-mismatch', src, 'hasValue requires presence value.');
      return 'bool';
    }
    if (e.kind === 'record') {
      if (!Array.isArray(e.fields))
        this.context.fail('ir-shape', src, 'Record construction requires a field list.');
      const rec = this.dataType(e.type);
      if (rec?.kind !== 'record' || rec.fields.length !== e.fields.length)
        this.context.fail('type-mismatch', src, 'Record field count mismatch.');
      const fmap = new Map(rec.fields.map((f) => [f.name, f.type]));
      const seen = new Set<string>();
      for (const field of e.fields) {
        if (!field || typeof field !== 'object' || Array.isArray(field))
          this.context.fail('ir-shape', src, 'Record field must be an object.');
        if (seen.has(field.name) || !fmap.has(field.name))
          this.context.fail('type-mismatch', src, `Invalid record field ${field.name}.`);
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
    if (e.kind === 'capOp') {
      const source = e.source ?? src;
      if (!Array.isArray(e.args))
        this.context.fail('ir-shape', source, 'Capability operation requires an argument list.');
      const args = Array.from(e.args, (arg) => this.exprType(arg, scope, source, phase));
      if (e.cap === 'clock' && e.op === 'now') {
        this.checkArity(args.length, 0, source, 'clock.now');
        if (phase === 'pure' || phase === 'init')
          this.context.fail(
            'illegal-effect',
            source,
            'Clock access is not allowed in pure/init phase.'
          );
        return 'number';
      }
      if (e.cap === 'text' && (e.op === 'fold' || e.op === 'contains')) {
        this.checkArity(args.length, e.op === 'fold' ? 1 : 2, source, `text.${e.op}`);
        if (args.some((type) => !this.isText(type)))
          this.context.fail('type-mismatch', source, `text.${e.op} requires text arguments.`);
        return e.op === 'fold' ? 'text' : 'bool';
      }
      if (e.cap === 'anatomy') {
        if (e.op === 'partsOf' || e.op === 'indexOfSelf' || e.op === 'idOfSelf') {
          this.checkArity(args.length, e.op === 'partsOf' ? 2 : 1, source, `anatomy.${e.op}`);
          const family = this.literalText(e.args[0], source);
          if (!this.context.claimedFamilies.has(family))
            this.context.fail('ir-shape', source, `Unclaimed anatomy family ${family}.`);
          if (e.op === 'indexOfSelf') return 'number';
          if (e.op === 'idOfSelf') return 'text';
          const role = this.literalText(e.args[1], source);
          if (!this.context.families.get(family)?.roles.some((item) => item.name === role))
            this.context.fail('ir-shape', source, `Unknown anatomy role ${role}.`);
          const index = this.ir.types.findIndex(
            (type) => type.kind === 'parts' && type.family === family && type.role === role
          );
          if (index < 0)
            this.context.fail(
              'ir-shape',
              source,
              `Missing anatomy parts type for ${family}.${role}.`
            );
          return `data:${index}`;
        }
        if (e.op === 'tableCell') {
          this.checkArity(args.length, 7, source, 'anatomy.tableCell');
          const family = this.literalText(e.args[0], source);
          if (!this.context.claimedFamilies.has(family))
            this.context.fail('ir-shape', source, `Unclaimed anatomy family ${family}.`);
          const fam = this.context.families.get(family);
          const rowRole = this.literalText(e.args[1], source);
          const cellRole = this.literalText(e.args[2], source);
          const rowIdState = this.literalText(e.args[3], source);
          const rowSpanState = this.literalText(e.args[4], source);
          const columnSpanState = this.literalText(e.args[5], source);
          if (!fam?.roles.some((item) => item.name === rowRole))
            this.context.fail('ir-shape', source, `Unknown anatomy role ${rowRole}.`);
          const cellSpec = fam?.roles.find((item) => item.name === cellRole);
          if (!cellSpec) this.context.fail('ir-shape', source, `Unknown anatomy role ${cellRole}.`);
          const rowIdField = cellSpec?.states.find((field) => field.name === rowIdState);
          if (!rowIdField || rowIdField.type !== 'text')
            this.context.fail('ir-shape', source, `Invalid tableCell rowIdState ${rowIdState}.`);
          if (rowSpanState) {
            const field = cellSpec?.states.find((item) => item.name === rowSpanState);
            if (!field || field.type !== 'number')
              this.context.fail(
                'ir-shape',
                source,
                `Invalid tableCell rowSpanState ${rowSpanState}.`
              );
          }
          if (columnSpanState) {
            const field = cellSpec?.states.find((item) => item.name === columnSpanState);
            if (!field || field.type !== 'number')
              this.context.fail(
                'ir-shape',
                source,
                `Invalid tableCell columnSpanState ${columnSpanState}.`
              );
          }
          this.requireAssignable(e.args[6]!, args[6]!, 'number', source, 'Table cell index');
          const expectedFields = [
            ['columnCount', 'number'],
            ['columnIndex', 'number'],
            ['columnSpan', 'number'],
            ['rowCount', 'number'],
            ['rowIndex', 'number'],
            ['rowSpan', 'number'],
            ['valid', 'bool'],
          ] as const;
          const index = this.ir.types.findIndex(
            (type) =>
              type.kind === 'record' &&
              type.fields.length === expectedFields.length &&
              expectedFields.every(
                ([name, fieldType], i) =>
                  type.fields[i]?.name === name && type.fields[i]?.type === fieldType
              )
          );
          if (index < 0)
            this.context.fail('ir-shape', source, 'Missing TableCoordinates record type.');
          return `data:${index}`;
        }
        const receiver = this.dataType(args[0]);
        if (
          e.op === 'where' ||
          e.op === 'indexOfState' ||
          e.op === 'indexOfId' ||
          e.op === 'step' ||
          e.op === 'matchPrefix' ||
          e.op === 'length' ||
          e.op === 'at'
        ) {
          if (receiver?.kind !== 'parts')
            this.context.fail('type-mismatch', source, `anatomy.${e.op} requires parts.`);
          if (e.op === 'length') {
            this.checkArity(args.length, 1, source, 'anatomy.length');
            return 'number';
          }
          if (e.op === 'at') {
            this.checkArity(args.length, 2, source, 'anatomy.at');
            this.requireAssignable(e.args[1]!, args[1]!, 'number', source, 'Anatomy index');
            const index = this.ir.types.findIndex(
              (type) =>
                type.kind === 'part' &&
                type.family === receiver.family &&
                type.role === receiver.role
            );
            if (index < 0)
              this.context.fail(
                'ir-shape',
                source,
                `Missing anatomy part type for ${receiver.family}.${receiver.role}.`
              );
            return `data:${index}`;
          }
          if (e.op === 'indexOfId') {
            this.checkArity(args.length, 2, source, 'anatomy.indexOfId');
            this.requireAssignable(e.args[1]!, args[1]!, 'text', source, 'Anatomy part id');
            return 'number';
          }
          if (e.op === 'step') {
            this.checkArity(args.length, 4, source, 'anatomy.step');
            this.requireAssignable(e.args[1]!, args[1]!, 'number', source, 'Anatomy step index');
            this.requireAssignable(e.args[2]!, args[2]!, 'number', source, 'Anatomy step delta');
            this.requireAssignable(e.args[3]!, args[3]!, 'bool', source, 'Anatomy step wrap');
            return 'number';
          }
          if (e.op === 'matchPrefix') {
            this.checkArity(args.length, 4, source, 'anatomy.matchPrefix');
            const stateName = this.literalText(e.args[1], source);
            const state = this.context.families
              .get(receiver.family)
              ?.roles.find((role) => role.name === receiver.role)
              ?.states.find((field) => field.name === stateName);
            if (!state || state.type !== 'text')
              this.context.fail(
                'ir-shape',
                source,
                `Invalid anatomy matchPrefix state ${stateName}.`
              );
            this.requireAssignable(
              e.args[2]!,
              args[2]!,
              'text',
              source,
              'Anatomy matchPrefix query'
            );
            this.requireAssignable(
              e.args[3]!,
              args[3]!,
              'number',
              source,
              'Anatomy matchPrefix index'
            );
            return 'number';
          }
          this.checkArity(args.length, 3, source, `anatomy.${e.op}`);
          const stateName = this.literalText(e.args[1], source);
          const state = this.context.families
            .get(receiver.family)
            ?.roles.find((role) => role.name === receiver.role)
            ?.states.find((field) => field.name === stateName);
          if (!state) this.context.fail('ir-shape', source, `Invalid anatomy state ${stateName}.`);
          this.requireAssignable(
            e.args[2]!,
            args[2]!,
            state.type,
            source,
            `Anatomy state ${stateName}`
          );
          return e.op === 'where' ? args[0]! : 'number';
        }
        if (e.op === 'partId') {
          this.checkArity(args.length, 1, source, 'anatomy.partId');
          if (receiver?.kind !== 'part')
            this.context.fail('type-mismatch', source, 'anatomy.partId requires part.');
          return 'text';
        }
        if (e.op === 'get') {
          this.checkArity(args.length, 2, source, 'anatomy.get');
          const stateName = this.literalText(e.args[1], source);
          const state =
            receiver?.kind === 'part'
              ? this.context.families
                  .get(receiver.family)
                  ?.roles.find((role) => role.name === receiver.role)
                  ?.states.find((field) => field.name === stateName)
              : undefined;
          if (!state) this.context.fail('ir-shape', source, `Invalid anatomy get ${stateName}.`);
          return state.type;
        }
      }
      return this.context.fail(
        'ir-shape',
        source,
        `Unknown capability operation ${e.cap}.${e.op}.`
      );
    }
    if (e.kind === 'field') {
      const type = this.dataType(this.exprType(e.value, scope, src, phase));
      if (type?.kind === 'record')
        return (
          type.fields.find((field) => field.name === e.field)?.type ??
          this.context.fail('unknown-binding', src, `Unknown record field ${e.field}.`)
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
      return this.context.fail(
        'type-mismatch',
        src,
        `Field ${e.field} requires a record or a narrowed tagged value.`
      );
    }
    if (e.kind === 'unary') {
      if (e.op !== 'not' && e.op !== 'neg')
        this.context.fail('ir-shape', src, `Unknown unary operator ${e.op}.`);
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
        else this.context.fail('ir-shape', src, `Unknown presence tag ${e.tag}.`);
      } else if (type?.kind === 'tagged') {
        const arm =
          type.cases.find((item) => item.tag === e.tag) ??
          this.context.fail('ir-shape', src, `Unknown tag ${e.tag}.`);
        this.requireType(e.payload, arm.payload, scope, src, phase, `${e.tag} payload`);
      } else
        this.context.fail(
          'type-mismatch',
          src,
          'Tagged construction requires a tagged or presence type.'
        );
      return e.type;
    }
    if (e.kind === 'tag') {
      const type = this.dataType(this.exprType(e.value, scope, src, phase));
      if (type?.kind !== 'tagged' && type?.kind !== 'presence')
        this.context.fail('type-mismatch', src, 'Tag access requires a tagged or presence value.');
      const discriminant = type.kind === 'tagged' ? type.discriminant : 'kind';
      if (e.discriminant !== undefined && e.discriminant !== discriminant)
        this.context.fail('ir-shape', src, `Unknown discriminant ${e.discriminant}.`);
      return 'text';
    }
    if (e.kind === 'list') {
      const listKind = e.type ? this.dataType(e.type)?.kind : undefined;
      if (!e.type || (listKind !== 'text-list' && listKind !== 'number-list'))
        this.context.fail(
          'type-mismatch',
          src,
          'List requires a text-list or number-list result type.'
        );
      if (!Array.isArray(e.items))
        this.context.fail('ir-shape', src, 'List construction requires an item list.');
      const itemType = listKind === 'number-list' ? 'number' : 'text';
      for (let i = 0; i < e.items.length; i++) {
        if (!Object.hasOwn(e.items, i))
          this.context.fail('ir-shape', src, `Missing list item ${i}.`);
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
          this.context.fail('type-mismatch', src, 'Composite equality requires an operand type.');
        else if (left !== right && !(this.isText(left) && this.isText(right)))
          this.context.fail(
            'type-mismatch',
            src,
            `Equality requires operands from one domain: received ${left} and ${right}.`
          );
        return 'bool';
      }
      if (e.op === 'concat') {
        if (!this.isText(left) || !this.isText(right))
          this.context.fail('type-mismatch', src, 'Concatenation requires text operands.');
        return 'text';
      }
      if (['lt', 'lte', 'gt', 'gte'].includes(e.op)) {
        if (
          !(left === 'number' && right === 'number') &&
          !(this.isText(left) && this.isText(right))
        )
          this.context.fail(
            'type-mismatch',
            src,
            'Comparison requires operands from one ordered domain.'
          );
        return 'bool';
      }
      if (!['add', 'sub', 'mul', 'div', 'mod'].includes(e.op))
        this.context.fail('ir-shape', src, `Unknown binary operator ${e.op}.`);
      if (left !== 'number' || right !== 'number')
        this.context.fail('type-mismatch', src, `Arithmetic ${e.op} requires number operands.`);
      return 'number';
    }
    if (e.kind === 'cond') {
      this.requireType(e.test, 'bool', scope, src, phase, 'Conditional test');
      const thenType = this.exprType(e.then, this.testScope(scope, e.test, true), src, phase),
        elseType = this.exprType(e.else, this.testScope(scope, e.test, false), src, phase);
      if (thenType === elseType) return thenType;
      if (this.isText(thenType) && this.isText(elseType)) return 'text';
      return this.context.fail(
        'type-mismatch',
        src,
        `Conditional arms disagree: ${thenType} and ${elseType}.`
      );
    }
    if (e.kind === 'call') {
      if (!Array.isArray(e.args))
        this.context.fail('ir-shape', src, 'Expression call requires an argument list.');
      const callee = this.requireFn(e.fn, src);
      if (callee.phase !== 'pure' && callee.phase !== 'init')
        this.context.fail('invalid-phase', src, `Expression call ${e.fn} must be pure.`);
      this.checkArity(e.args.length, callee.params.length, src, e.fn);
      this.recordCall(e.fn, src);
      e.args.forEach((arg, index) =>
        this.requireType(
          arg,
          callee.params[index]!.type,
          scope,
          src,
          phase,
          `Call ${e.fn} argument ${index}`
        )
      );
      return callee.binding.type;
    }
    return this.context.fail(
      'ir-shape',
      src,
      `Unknown expression kind ${(e as { kind?: unknown }).kind}.`
    );
  }

  private bindLocal(binding: Binding, scope: Scope): void {
    this.context.checkBinding(binding);
    if (scope.locals.has(binding.id) || this.effectSlots.has(binding.id))
      this.context.fail('ir-shape', binding.source, `Duplicate local ${binding.id}.`);
    scope.locals.set(binding.id, binding.type);
  }

  private checkBlock(
    statements: readonly Stmt[],
    scope: Scope,
    behavior: Behavior,
    entry = false
  ): boolean {
    if (!Array.isArray(statements))
      this.context.fail(
        'ir-shape',
        behavior.binding.source ?? this.body.source,
        'Behavior body must be an array of statements.'
      );
    let terminates = false;
    let slotPrefix = entry;
    const caller = this.caller;
    for (const statement of statements) {
      if (!statement || typeof statement !== 'object' || Array.isArray(statement))
        this.context.fail(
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
    if (!stmt || typeof stmt !== 'object' || Array.isArray(stmt))
      this.context.fail('ir-shape', this.body.source, 'Statement must be an object.');
    const stmtSource = stmt.source ?? this.body.source;
    const phase = behavior.phase;
    const guard = 'guard' in stmt ? stmt.guard : undefined;
    if (guard !== undefined) {
      if (!this.context.realized || effectScope !== 'commit-effect')
        this.context.fail('ir-shape', stmt.source, 'Effect guards require a realized commit.');
      if (typeof guard !== 'string' || !this.effectSlots.has(guard))
        this.context.fail('unknown-binding', stmt.source, `Unknown effect slot ${String(guard)}.`);
      scope = { ...scope, preparedSlot: guard };
    }
    if (
      this.context.realized &&
      effectScope === 'body' &&
      (stmt.kind === 'emit' ||
        (stmt.kind === 'call' &&
          (stmt.effect === 'start' || stmt.effect === 'cancel' || stmt.effect === 'cap')))
    )
      this.context.fail('ir-shape', stmt.source, 'Realized effects must occur inside a commit.');
    const effectful = (): void => {
      if (phase === 'pure' || phase === 'init')
        this.context.fail(
          'illegal-effect',
          stmt.source,
          `${stmt.kind} is not allowed in ${phase} behavior ${behavior.binding.id}.`
        );
    };
    if (stmt.kind === 'effect-slot') {
      if (!this.context.realized || !slotDeclaration)
        this.context.fail(
          'ir-shape',
          stmt.source,
          'Effect slots must be declared at the entry of a realized behavior.'
        );
      effectful();
      if (typeof stmt.id !== 'string' || !stmt.id || typeof stmt.name !== 'string' || !stmt.name)
        this.context.fail('ir-shape', stmt.source, 'Effect slots require nonempty id and name.');
      if (this.effectSlots.has(stmt.id) || scope.locals.has(stmt.id))
        this.context.fail('ir-shape', stmt.source, `Duplicate effect slot ${stmt.id}.`);
      if (!Array.isArray(stmt.operands))
        this.context.fail('ir-shape', stmt.source, 'Effect slot operands require a type list.');
      stmt.operands.forEach((type) => this.context.checkType(type, stmt.source));
      this.effectSlots.set(stmt.id, stmt.operands);
    } else if (stmt.kind === 'prepare') {
      if (!this.context.realized)
        this.context.fail('ir-shape', stmt.source, 'Preparing an effect requires realized IR.');
      effectful();
      if (!Array.isArray(stmt.values))
        this.context.fail('ir-shape', stmtSource, 'Prepared effects require a value list.');
      const operands =
        this.effectSlots.get(stmt.slot) ??
        this.context.fail('unknown-binding', stmt.source, `Unknown effect slot ${stmt.slot}.`);
      this.checkArity(stmt.values.length, operands.length, stmt.source, `Effect slot ${stmt.slot}`);
      stmt.values.forEach((value, index) =>
        this.requireType(
          value,
          operands[index]!,
          scope,
          stmt.source,
          phase,
          `Prepared operand ${index}`
        )
      );
    } else if (stmt.kind === 'scope') {
      if (!this.context.expanded && !this.context.realized)
        this.context.fail('ir-shape', stmt.source, 'Lexical helper scopes require expanded IR.');
      effectful();
      if (typeof stmt.label !== 'string' || !stmt.label || this.activeScopes.has(stmt.label))
        this.context.fail('ir-shape', stmt.source, `Invalid or active helper scope ${stmt.label}.`);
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
      if (!this.context.expanded && !this.context.realized)
        this.context.fail('ir-shape', stmt.source, 'Lexical helper exits require expanded IR.');
      effectful();
      const target =
        this.activeScopes.get(stmt.label) ??
        this.context.fail('unknown-binding', stmt.source, `No active helper scope ${stmt.label}.`);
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
        this.context.fail('invalid-phase', stmt.source, 'An inline helper scope cannot suspend.');
      if (phase !== 'task')
        this.context.fail('invalid-phase', stmt.source, 'Await requires task phase.');
      if (!Array.isArray(stmt.args))
        this.context.fail('ir-shape', stmtSource, 'Await requires an argument list.');
      if (stmt.binding) this.context.checkBinding(stmt.binding);
      const ext =
        this.context.externs.get(stmt.extern) ??
        this.context.fail('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
      this.checkArity(stmt.args.length, ext.params.length, stmt.source, ext.name);
      stmt.args.forEach((arg, index) =>
        this.requireType(
          arg,
          ext.params[index]!.type,
          scope,
          stmt.source,
          phase,
          `Extern ${ext.name} argument ${index}`
        )
      );
      if (stmt.binding) {
        if (stmt.binding.type !== ext.binding.type)
          this.context.fail('type-mismatch', stmt.source, 'Await result type mismatch.');
        this.bindLocal(stmt.binding, scope);
      }
    } else if (stmt.kind === 'set' || stmt.kind === 'emit') {
      effectful();
      if (stmt.kind === 'set' && this.context.domainStates.has(stmt.target))
        this.context.fail(
          'illegal-effect',
          stmt.source,
          `Domain handle ${stmt.target} is read-only.`
        );
      const target =
        stmt.kind === 'set'
          ? this.context.states.get(stmt.target)
          : this.context.signals.get(stmt.target);
      if (!target)
        this.context.fail(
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
      if (!this.context.realized)
        this.context.fail('ir-shape', stmt.source, 'Commit nodes require realized IR validation.');
      effectful();
      if (!Array.isArray(stmt.fields))
        this.context.fail('ir-shape', stmtSource, 'Commit fields must be an array.');
      if (!Array.isArray(stmt.effects))
        this.context.fail('ir-shape', stmtSource, 'Commit effects must be an array.');
      const fields = new Set<string>();
      for (const id of stmt.fields) {
        if (!this.context.states.has(id))
          this.context.fail('unknown-binding', stmt.source, `Unknown committed state ${id}.`);
        if (fields.has(id))
          this.context.fail('ir-shape', stmt.source, `Duplicate committed state ${id}.`);
        fields.add(id);
      }
      const guards = new Set<string>();
      for (const effect of stmt.effects) {
        if (!effect || typeof effect !== 'object' || Array.isArray(effect))
          this.context.fail('ir-shape', stmtSource, 'Commit effects must be objects.');
        if (
          effect.kind !== 'emit' &&
          !(effect.kind === 'call' && ['start', 'cancel', 'cap'].includes(effect.effect ?? ''))
        ) {
          this.context.fail(
            'ir-shape',
            effect.source,
            'Commit effects must be signals, task operations or capability commands.'
          );
        }
        if (effect.guard !== undefined) {
          if (guards.has(effect.guard))
            this.context.fail(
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
        this.context.fail(
          'type-mismatch',
          stmt.source,
          `Return from ${behavior.binding.id} requires ${behavior.binding.type}.`
        );
      return true;
    } else if (stmt.kind === 'fail') {
      effectful();
      if (!isScalarText(stmt.reason))
        this.context.fail('ir-shape', stmt.source, 'Failure reason requires text.');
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
      if (!Array.isArray(stmt.cases))
        this.context.fail('ir-shape', stmtSource, 'Match requires a case list.');
      if (stmt.mode !== 'presence' && stmt.mode !== 'tagged')
        this.context.fail('ir-shape', stmt.source, `Unknown match mode ${stmt.mode}.`);
      if (type?.kind !== stmt.mode)
        this.context.fail(
          'type-mismatch',
          stmt.source,
          `Match ${stmt.mode} requires a ${stmt.mode} value.`
        );
      const tags =
        type.kind === 'presence' ? ['omitted', 'present'] : type.cases.map((arm) => arm.tag);
      const discriminant = type.kind === 'presence' ? 'kind' : type.discriminant;
      if (stmt.discriminant !== undefined && stmt.discriminant !== discriminant)
        this.context.fail(
          'ir-shape',
          stmt.source,
          `Unknown match discriminant ${stmt.discriminant}.`
        );
      const seen = new Set<string>();
      const live: Scope[] = [];
      const reference = this.references.get(stmt.value);
      for (const arm of stmt.cases) {
        if (!arm || typeof arm !== 'object' || Array.isArray(arm))
          this.context.fail('ir-shape', stmtSource, 'Match cases must be objects.');
        if (!tags.includes(arm.tag) || seen.has(arm.tag))
          this.context.fail('ir-shape', stmt.source, `Invalid or duplicate match tag ${arm.tag}.`);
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
            this.context.fail('type-mismatch', stmt.source, `${arm.tag} payload type mismatch.`);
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
      if (!Array.isArray(stmt.args))
        this.context.fail('ir-shape', stmtSource, 'Statement call requires an argument list.');
      if (stmt.effect === 'cap') {
        effectful();
        const args = Array.from(stmt.args, (arg) => this.exprType(arg, scope, stmt.source, phase));
        if (stmt.cap === 'focus') {
          if (
            stmt.op !== 'focusSelf' ||
            !this.body.capabilities.some((cap) => cap.kind === 'focus') ||
            args.length > 1
          ) {
            this.context.fail('ir-shape', stmt.source, `Invalid focus call ${stmt.op}.`);
          }
          if (args.length === 1) {
            this.requireAssignable(stmt.args[0]!, args[0]!, 'text', stmt.source, 'Focus options');
          }
          return true;
        }
        if (stmt.cap === 'focusRoving') {
          const operations = new Set([
            'focusFirst',
            'focusLast',
            'focusNext',
            'focusPrev',
            'focusSelected',
            'configure',
          ]);
          if (typeof stmt.op !== 'string' || !operations.has(stmt.op))
            this.context.fail('ir-shape', stmt.source, `Invalid focusRoving call ${stmt.op}.`);
          const arity = stmt.op === 'configure' ? 1 : 0;
          if (args.length !== arity)
            this.context.fail('ir-shape', stmt.source, `Invalid focusRoving call ${stmt.op}.`);
          return true;
        }
        if (stmt.cap !== 'anatomy' || (stmt.op !== 'call' && stmt.op !== 'focusSelf'))
          this.context.fail(
            'ir-shape',
            stmt.source,
            `Unknown capability call ${stmt.cap}.${stmt.op}.`
          );
        const receiver = this.dataType(args[0]);
        const role =
          receiver?.kind === 'part'
            ? this.context.families
                .get(receiver.family)
                ?.roles.find((item) => item.name === receiver.role)
            : undefined;
        if (!role)
          this.context.fail('type-mismatch', stmt.source, 'Anatomy call requires a part receiver.');
        if (stmt.op === 'focusSelf') {
          if (!role.focusSelf || args.length < 1 || args.length > 2)
            this.context.fail('ir-shape', stmt.source, 'Invalid anatomy focusSelf call.');
          if (args.length === 2)
            this.requireAssignable(stmt.args[1]!, args[1]!, 'text', stmt.source, 'Focus options');
        } else {
          const name = this.literalText(stmt.args[1], stmt.source);
          const action =
            role.actions.find((item) => item.name === name) ??
            this.context.fail('unknown-binding', stmt.source, `Unknown anatomy action ${name}.`);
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
            this.context.fail('unknown-binding', stmt.source, `Unknown task ${stmt.fn}.`);
          this.checkArity(
            stmt.args.length,
            stmt.effect === 'start' ? callee.params.length : 0,
            stmt.source,
            `Task ${stmt.effect} ${stmt.fn}`
          );
        } else {
          if (stmt.effect !== undefined && stmt.effect !== 'invoke')
            this.context.fail('ir-shape', stmt.source, `Unknown call effect ${stmt.effect}.`);
          if (callee.phase === 'task')
            this.context.fail(
              'invalid-phase',
              stmt.source,
              `Task ${stmt.fn} requires start or cancel.`
            );
          if (callee.phase === 'action') {
            if (this.context.realized)
              this.context.fail(
                'ir-shape',
                stmt.source,
                'Realized IR cannot invoke an unexpanded action helper.'
              );
            effectful();
          }
          this.checkArity(stmt.args.length, callee.params.length, stmt.source, stmt.fn);
          this.recordCall(stmt.fn, stmt.source);
        }
        stmt.args.forEach((arg, index) =>
          this.requireType(
            arg,
            callee.params[index]!.type,
            scope,
            stmt.source,
            phase,
            `Call ${stmt.fn} argument ${index}`
          )
        );
      }
    } else
      this.context.fail(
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
        this.context.fail(
          'invalid-phase',
          behavior.binding.source,
          `Unknown phase ${behavior.phase}.`
        );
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
        this.context.fail(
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
