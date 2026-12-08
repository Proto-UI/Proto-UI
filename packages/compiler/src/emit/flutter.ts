/** Tier-1 Flutter / Dart emitter over Structured HIR v6 + CodeWriter. */
import { bitsToNumber, componentBodies, hasSlot, lookupDataType, viewNodes } from '../ir.ts';
import type * as IR from '../ir.ts';
import { analyzeComponent } from '../middle.ts';
import { requireExternBinding, type FlutterExternBindings } from '../targets/extern-bindings.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { CodeWriter, IDENT_RE, NameAllocator } from './code-writer.ts';
import { eventPropName } from './ts-common.ts';

export type { FlutterExternBindings };
export interface EmitFlutterOptions {
  readonly support?: string;
  readonly bindings?: FlutterExternBindings;
}

const wordSet = (words: string, extra?: Iterable<string>) =>
  new Set([...(extra ?? []), ...words.split(' ')]);

const RESERVED = wordSet(
  'assert break case catch class const continue default do else enum extends false final finally for if in is new null rethrow return super switch this throw true try var void while with'
);
const KEYWORDS = wordSet(
  'abstract as async await covariant deferred dynamic export extension external factory Function get hide implements import interface late library mixin on operator part required sealed set show static sync typedef when yield',
  RESERVED
);
const OBJECT_MEMBERS = wordSet('hashCode runtimeType toString noSuchMethod');
const WIDGET_MEMBERS = wordSet(
  'key createState createElement toStringShort toDiagnosticsNode debugFillProperties debugDescribeChildren',
  OBJECT_MEMBERS
);
const DATA_MEMBERS = wordSet(
  'Object bool int double num String List Type Null Never sameTokens',
  OBJECT_MEMBERS
);
const CLASS_RESERVED = wordSet(
  'Error StateError ArgumentError Future Widget StatefulWidget State BuildContext Key ValueKey VoidCallback ValueChanged ProtoContextKey OwnedTaskGroup TaskPolicy TokenStyle ProtoActionFailure',
  new Set([...KEYWORDS, ...DATA_MEMBERS])
);
const LOCAL_RESERVED = [...KEYWORDS, ...OBJECT_MEMBERS, 'widget', 'context', 'mounted', 'setState'];

const BIN_OPS: Record<string, string> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
  mod: '%',
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  and: '&&',
  or: '||',
  concat: '+',
};
const PRIM_TYPES: Record<string, string> = {
  bool: 'bool',
  number: 'double',
  text: 'String',
  tokens: 'List<String>',
  part: 'Object?',
  parts: 'List<Object?>',
  'text-list': 'List<String>',
  'text-literal': 'String',
};
const SHRINK = 'const SizedBox.shrink()';

function dartString(value: string): string {
  const escaped = JSON.stringify(value)
    .slice(1, -1)
    .replace(/'/g, "\\'")
    .replace(/\\"/g, '"')
    .replace(/\$/g, '\\$');
  return `'${escaped}'`;
}

function dartNumber(bits: string): string {
  const num = bitsToNumber(bits);
  if (Number.isNaN(num)) return 'double.nan';
  if (!Number.isFinite(num)) return num > 0 ? 'double.infinity' : 'double.negativeInfinity';
  if (Object.is(num, -0)) return '-0.0';
  const text = `${num}`;
  return /[.eE]/.test(text) ? text : `${text}.0`;
}

function dartLiteral(lit: IR.LiteralValue): string {
  if (lit.kind === 'bool') return `${lit.value}`;
  if (lit.kind === 'text') return dartString(lit.value);
  if (lit.kind === 'number') return dartNumber(lit.bits);
  return `const <String>[${lit.values.map(dartString).join(', ')}]`;
}

function namedArgs(entries: Record<string, string | undefined>): string {
  return Object.entries(entries)
    .flatMap(([key, val]) => (val ? [`${key}: ${val}`] : []))
    .join(', ');
}

function wrapWidget(widget: string, args: string, child: string): string {
  return `${widget}(${args ? `${args}, ` : ''}child: ${child})`;
}

function checkDartName(
  name: string,
  blocked: ReadonlySet<string>,
  reason: string,
  source: IR.SourceSpan,
  bindings: string[]
): void {
  if (name[0] === '_' || !IDENT_RE.test(name) || RESERVED.has(name) || blocked.has(name)) {
    unsupportedHostName('Flutter', name, source, reason, bindings);
  }
}

interface StmtEnv {
  readonly locals: Map<string, string>;
  readonly types: Map<string, IR.ValueType>;
  readonly promoted: Map<string, string>;
  readonly nonNull: ReadonlySet<string>;
  readonly task?: readonly [group: string, gen: string];
}

/** Emit one self-contained Dart library of Flutter widgets from Structured HIR v6. */
export function emitFlutter(authored: IR.ComponentIR, options: EmitFlutterOptions = {}): string {
  const unit = analyzeComponent(authored, 'flutter');
  const ir = unit.ir;
  const allBodies = componentBodies(ir);

  // Validate all top-level Dart declarations independent of component order.
  const claimed = new Map<string, string>();
  const claimTop = (name: string, owner: string, source: IR.SourceSpan, ids: string[]) => {
    checkDartName(name, CLASS_RESERVED, 'Reserved Dart name.', source, ids);
    if (claimed.has(name)) {
      unsupportedHostName(
        'Flutter',
        name,
        source,
        `${claimed.get(name)!} already uses this top-level Dart name.`,
        ids
      );
    }
    claimed.set(name, owner);
  };
  for (const body of allBodies) {
    claimTop(body.name, 'Component', body.source, [body.id]);
    claimTop(`${body.name}State`, `State of ${body.name}`, body.source, [body.id]);
    claimTop(`${body.name}Handle`, `Handle of ${body.name}`, body.source, [body.id]);
  }
  for (const key of ir.keys) {
    if (key.exportName)
      claimTop(key.exportName, 'Context key', key.binding.source, [key.binding.id]);
  }

  // Resolve reached externs to prefixed Dart library imports.
  const topNames = new NameAllocator([...CLASS_RESERVED, ...claimed.keys()]);
  const extPrefixes = new Map<string, string>();
  const usedExtPrefixes = new Set<string>();
  const externMap = new Map<string, readonly [prefix: string, name: string]>();
  for (const reached of unit.reachedExterns) {
    const binding = requireExternBinding(
      reached.extern,
      'flutter',
      options.bindings,
      reached.source,
      reached.callPath
    );
    if (!IDENT_RE.test(binding.name) || KEYWORDS.has(binding.name)) {
      reject(
        'extern-unbound',
        reached.source,
        `Invalid Dart extern "${binding.name}".`,
        reached.callPath
      );
    }
    let prefix = extPrefixes.get(binding.import);
    if (!prefix) {
      prefix = topNames.take(`$ext${extPrefixes.size}`);
      extPrefixes.set(binding.import, prefix);
    }
    externMap.set(reached.extern.binding.id, [prefix, binding.name]);
  }

  // Track Dart imports on demand so minimal components stay self-contained.
  let needSupport = false;
  let needMaterial = false;
  let needServices = false;
  let needUi = false;
  const useSupport = <T>(sym: T): T => {
    needSupport = true;
    return sym;
  };

  // Emit immutable record and sealed tagged-union value classes on demand.
  const dataClasses = new Map<string, string>();
  const variantClasses = new Map<string, string>();
  const dataWriter = new CodeWriter();
  const contextWriter = new CodeWriter();
  const componentWriter = new CodeWriter();

  const dataTypeOf = (type?: IR.ValueType) => (type ? lookupDataType(ir.types, type) : undefined);
  const recordFieldsOf = (type?: IR.ValueType) => {
    const dt = dataTypeOf(type);
    return dt?.kind === 'record' ? dt.fields : undefined;
  };
  const listKindOf = (type: IR.ValueType): 'req' | 'opt' | false => {
    if (type === 'tokens') return 'req';
    const dt = dataTypeOf(type);
    if (dt?.kind === 'text-list') return 'req';
    if (dt?.kind === 'presence' && listKindOf(dt.value) === 'req') return 'opt';
    return false;
  };

  const memberEq = (name: string, type: IR.ValueType): string =>
    listKindOf(type)
      ? `${useSupport('sameTokens')}(${name}, other.${name})`
      : `${name} == other.${name}`;

  const memberHash = (name: string, type: IR.ValueType): string => {
    const lk = listKindOf(type);
    if (lk) return `Object.hashAll(${name}${lk === 'opt' ? ' ?? const []' : ''})`;
    if (type === 'number') return `(${name} == 0.0 ? 0.0 : ${name})`;
    return name;
  };

  const unmodifiableInit = (name: string, lk: 'req' | 'opt'): string =>
    `${name} = ${lk === 'opt' ? `${name} == null ? null : ` : ''}List<String>.unmodifiable(${name})`;

  const dartType = (type: IR.ValueType, source: IR.SourceSpan, generic = false): string => {
    if (PRIM_TYPES[type]) return PRIM_TYPES[type]!;
    if (type === 'unit') return generic ? 'Null' : 'void';
    const dt = dataTypeOf(type);
    if (!dt) return 'Object?';
    if (PRIM_TYPES[dt.kind]) return PRIM_TYPES[dt.kind]!;
    if (dt.kind === 'presence') {
      if (dataTypeOf(dt.value)?.kind === 'presence') {
        reject('host-lowering', source, 'Nested presence types are not supported on Flutter.', [
          type,
        ]);
      }
      return `${dartType(dt.value, source, true)}?`;
    }
    if (dataClasses.has(type)) return dataClasses.get(type)!;

    const cls = topNames.take(`${ir.name}Data${type.slice(5)}`);
    dataClasses.set(type, cls);

    if (dt.kind === 'record') {
      const params: string[] = [];
      const inits: string[] = [];
      const eqs = [`other is ${cls}`];
      const hashes = [cls];
      const fields = dt.fields.map((field) => {
        checkDartName(field.name, DATA_MEMBERS, 'Reserved data member.', field.source, [
          type,
          field.name,
        ]);
        const fType = dartType(field.type, field.source);
        const lk = listKindOf(field.type);
        const req = dataTypeOf(field.type)?.kind === 'presence' ? '' : 'required ';
        params.push(lk ? `${req}${fType} ${field.name}` : `${req}this.${field.name}`);
        if (lk) inits.push(unmodifiableInit(field.name, lk));
        eqs.push(memberEq(field.name, field.type));
        hashes.push(memberHash(field.name, field.type));
        return `  final ${fType} ${field.name};`;
      });
      const ctor =
        params.length === 0
          ? `const ${cls}();`
          : `${inits.length ? '' : 'const '}${cls}({${params.join(', ')}})${inits.length ? ` : ${inits.join(', ')}` : ''};`;
      dataWriter.w`final class ${cls} {\n  ${ctor}${fields.length ? `\n${fields.join('\n')}` : ''}\n  @override bool operator ==(Object other) => ${eqs.join(' && ')};\n  @override int get hashCode => Object.hashAll([${hashes.join(', ')}]);\n}`.blank();
    } else if (dt.kind === 'tagged') {
      checkDartName(dt.discriminant, DATA_MEMBERS, 'Reserved sealed member.', dt.source, [
        type,
        dt.discriminant,
      ]);
      const payloadField = dt.discriminant === 'payload' ? 'data' : 'payload';
      const payloadTypes = dt.cases.map((arm) => dartType(arm.payload, arm.source));
      dataWriter
        .line(`sealed class ${cls} { const ${cls}(); String get ${dt.discriminant}; }`)
        .blank();
      dt.cases.forEach((arm, idx) => {
        const vc = topNames.take(`${cls}_${arm.tag.replace(/\W+/g, '_') || 'case'}`);
        variantClasses.set(`${type}\0${arm.tag}`, vc);
        const lk = listKindOf(arm.payload);
        const pType = payloadTypes[idx]!;
        const ctor = lk
          ? `${vc}(${pType} ${payloadField}) : ${unmodifiableInit(payloadField, lk)};`
          : `const ${vc}(this.${payloadField});`;
        dataWriter.w`final class ${vc} extends ${cls} {\n  ${ctor}\n  final ${pType} ${payloadField};\n  @override String get ${dt.discriminant} => ${dartString(arm.tag)};\n  @override bool operator ==(Object other) => other is ${vc} && ${memberEq(payloadField, arm.payload)};\n  @override int get hashCode => Object.hash(${vc}, ${memberHash(payloadField, arm.payload)});\n}`.blank();
      });
    }
    return cls;
  };

  const variantClassOf = (type: IR.ValueType, tag: string, source: IR.SourceSpan) => {
    dartType(type, source);
    return variantClasses.get(`${type}\0${tag}`)!;
  };

  const sameHelperFor = (type: IR.ValueType): string => {
    if (type === 'number') return useSupport('sameNumber');
    if (listKindOf(type)) return useSupport('sameTokens');
    const dt = dataTypeOf(type);
    if (dt?.kind === 'presence' && dt.value === 'number') return useSupport('sameOptNumber');
    return useSupport('sameValue');
  };

  // Emit nominal InheritedWidget context keys with phantom marker classes.
  const bodiesById = new Map(allBodies.map((body) => [body.id, body]));
  const contextKeyNames = new Map<string, string>();
  const referencedKeys = new Set(
    allBodies.flatMap((body) => [...body.consumes, ...body.provides].map((entry) => entry.key))
  );
  ir.keys.forEach((key, idx) => {
    if (!key.exportName && !referencedKeys.has(key.binding.id)) return;
    const marker = key.exportName
      ? topNames.take(`${ir.name}Context${idx}`)
      : `_${topNames.take(`ContextMarker${idx}`)}`;
    const constName = key.exportName ?? `_${topNames.take(`contextKey${idx}`)}`;
    contextKeyNames.set(key.binding.id, constName);
    const valType = dartType(key.binding.type, key.binding.source, true);
    contextWriter.w`final class ${marker} { const ${marker}._(); }\nconst ${constName} = ${useSupport('ProtoContextKey')}<${marker}, ${valType}>(${dartString(key.debugName)}, ${sameHelperFor(key.binding.type)});`.blank();
  });

  // Lower each component body (root plus nested ChildView components).
  const fnReserved = [...LOCAL_RESERVED, ...claimed.keys(), ...extPrefixes.values()];
  for (const body of allBodies) {
    // Reject keyed ChildView instances split across distinct Flutter parent widgets.
    const seenParents = new Map<string, readonly [parent: number, key: string]>();
    let nextParent = 0;
    const checkTopology = (node: IR.ViewNode) => {
      if (node.kind !== 'element') return;
      const parentId = nextParent++;
      for (const child of node.children) {
        if (child.kind === 'element') {
          checkTopology(child);
        } else if (child.kind === 'child') {
          const prev = seenParents.get(child.component);
          if (prev && prev[0] !== parentId) {
            reject(
              'child-parent-topology',
              child.source,
              `Keyed child "${child.component}" spans distinct parent elements.`,
              [body.id, child.component, prev[1], child.key]
            );
          }
          seenParents.set(child.component, [parentId, child.key]);
        }
      }
    };
    checkTopology(body.view);

    const analysis = unit.bodies.get(body.id)!;
    const stateCls = `${body.name}State`;
    const handleCls = `${body.name}Handle`;
    const behaviorsById = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    const connections = body.connections ?? [];
    const fixedProps = body.props.filter((prop) => prop.controlMode === 'fixed-instance');
    const dynamicControlled = (body.controlled ?? []).filter((pair) => pair.local);
    const capOf = (kind: IR.CapabilityKind) => body.capabilities.find((cap) => cap.kind === kind);

    // Allocate private State member names without colliding with Flutter State APIs.
    const priv = new NameAllocator([]);
    const privName = (hint: string) => `_${priv.take(hint)}`;
    const memberOf = new Map<string, string>();
    const taskGroupOf = new Map<string, string>();
    const typeOfId = new Map<string, IR.ValueType>();
    const inputsRef = fixedProps.length ? privName('inputs') : 'widget';
    const createdFlag = body.created.length ? privName('created') : '';

    const register = (id: string, member: string, type: IR.ValueType) => {
      memberOf.set(id, member);
      typeOfId.set(id, type);
    };
    for (const fn of body.behaviors)
      register(fn.binding.id, privName(fn.binding.name), fn.binding.type);
    for (const task of body.tasks) {
      if (analysis.reachedBehaviors.has(task.fn) && behaviorsById.has(task.fn)) {
        taskGroupOf.set(task.fn, privName(`task_${behaviorsById.get(task.fn)!.binding.name}`));
      }
    }
    for (const prop of body.props) register(prop.id, `${inputsRef}.${prop.name}`, prop.type);
    for (const field of body.fields)
      register(field.binding.id, privName(field.binding.name), field.binding.type);
    for (const ctx of body.consumes)
      register(ctx.binding.id, privName(`ctx_${ctx.binding.name}`), ctx.binding.type);

    const focusCap = capOf('focus');
    const overlayCap = capOf('overlay');
    const posCap = capOf('positioning');
    const textCap = capOf('text-control');
    const overlayCtrl = overlayCap ? privName('overlay') : '';
    const layerLink = posCap ? privName('layer') : '';
    const textCtrl = textCap ? privName('textCtrl') : '';
    const focusedField = focusCap ? privName('focused') : '';
    if (textCap) needMaterial = true;
    if (connections.some((conn) => conn.event.startsWith('key.'))) needServices = true;
    if (capOf('material')) needUi = true;

    // Only fields read by the widget tree, provided contexts, or capabilities need setState.
    const renderedFields = new Set<string>();
    const addReads = (fnId?: string) => {
      if (!fnId) return;
      analysis.behaviors.get(fnId)?.reads.forEach((id) => renderedFields.add(id));
    };
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'element') {
        addReads(node.style);
        addReads(node.disabled);
        addReads(node.tabIndex);
      } else if (node.kind === 'text') {
        addReads(node.value);
      } else if (node.kind === 'child') {
        addReads(node.key);
        node.props.forEach((prop) => addReads(prop.fn));
      }
    }
    body.provides.forEach((prov) => addReads(prov.fn));
    body.capabilities.forEach((cap) => cap.inputs.forEach((inp) => addReads(inp.fn)));

    // Pay-only-for-what-you-use change observers (`body.observers`).
    const observers = analysis.observers.observers;
    const syncObserversFn = observers.length ? privName('syncObservers') : '';
    const obsSlots = observers.map((obs, obsIdx) =>
      obs.watched.map((fnId, watchIdx) => ({
        fnId,
        type: behaviorsById.get(fnId)!.binding.type,
        field: privName(`obs_${obsIdx}_${watchIdx}`),
      }))
    );

    const callNullary = (fnId: string) => `${memberOf.get(fnId)!}()`;
    const capInput = (cap: IR.CapabilityUse | undefined, name: string) => {
      const inp = cap?.inputs.find((entry) => entry.name === name);
      return inp ? callNullary(inp.fn) : undefined;
    };
    const bindLocal = (scope: NameAllocator, env: StmtEnv, binding: IR.Binding) => {
      const local = scope.take(binding.name);
      env.locals.set(binding.id, local);
      env.types.set(binding.id, binding.type);
      return local;
    };
    const matchingCases = (
      dt: Extract<IR.DataType, { kind: 'tagged' }>,
      fieldName: string,
      tag?: string
    ) =>
      dt.cases.filter(
        (arm) =>
          (!tag || arm.tag === tag) &&
          recordFieldsOf(arm.payload)?.some((f) => f.name === fieldName)
      );

    // Infer ValueType for expression narrowing, presence checks, and token equality.
    const inferType = (expr: IR.Expr, env: StmtEnv): IR.ValueType | undefined => {
      switch (expr.kind) {
        case 'lit':
          return expr.value.kind;
        case 'ref':
          return env.types.get(expr.id);
        case 'call':
          return typeOfId.get(expr.fn);
        case 'state':
        case 'prop':
        case 'capture':
        case 'context':
        case 'derived':
          return typeOfId.get(expr.id);
        case 'record':
        case 'tagged':
        case 'literalText':
          return expr.type;
        case 'cond':
          return inferType(expr.then, env) ?? inferType(expr.else, env);
        case 'field': {
          const dt = dataTypeOf(inferType(expr.value, env));
          if (dt?.kind === 'presence') return dt.value;
          if (dt?.kind === 'record') return dt.fields.find((f) => f.name === expr.field)?.type;
          if (dt?.kind === 'tagged') {
            const tag = expr.value.kind === 'ref' ? env.promoted.get(expr.value.id) : undefined;
            const hit = matchingCases(dt, expr.field, tag)[0];
            return recordFieldsOf(hit?.payload)?.find((f) => f.name === expr.field)?.type;
          }
          return undefined;
        }
        default:
          return undefined;
      }
    };

    const presenceTagTest = (
      expr: IR.Expr,
      env: StmtEnv
    ): { value: IR.Expr; isPresent: boolean } | undefined => {
      if (expr.kind === 'hasValue') return { value: expr.value, isPresent: true };
      if (expr.kind !== 'bin' || (expr.op !== 'eq' && expr.op !== 'neq')) return undefined;
      const [tagSide, litSide] =
        expr.left.kind === 'tag'
          ? [expr.left, expr.right]
          : expr.right.kind === 'tag'
            ? [expr.right, expr.left]
            : [];
      if (
        tagSide?.kind === 'tag' &&
        litSide?.kind === 'lit' &&
        litSide.value.kind === 'text' &&
        dataTypeOf(inferType(tagSide.value, env))?.kind === 'presence'
      ) {
        return {
          value: tagSide.value,
          isPresent: (litSide.value.value === 'present') === (expr.op === 'eq'),
        };
      }
      return undefined;
    };

    const withNonNull = (env: StmtEnv, value?: IR.Expr): StmtEnv =>
      value?.kind === 'ref' ? { ...env, nonNull: new Set([...env.nonNull, value.id]) } : env;

    const emitExpr = (expr: IR.Expr, env: StmtEnv, source: IR.SourceSpan): string => {
      const sub = (child: IR.Expr) => emitExpr(child, env, source);
      switch (expr.kind) {
        case 'lit':
          return dartLiteral(expr.value);
        case 'ref':
          return env.locals.get(expr.id) ?? expr.id;
        case 'state':
        case 'prop':
        case 'capture':
          return memberOf.get(expr.id)!;
        case 'context':
          return `${memberOf.get(expr.id)!}.read()`;
        case 'derived':
          return callNullary(expr.id);
        case 'unary':
          return `${expr.op === 'not' ? '!' : '-'}(${sub(expr.value)})`;
        case 'hasValue':
          return `(${sub(expr.value)} != null)`;
        case 'widenText':
          return sub(expr.value);
        case 'literalText': {
          const dt = dataTypeOf(expr.type);
          return dartString(dt?.kind === 'text-literal' ? dt.value : '');
        }
        case 'list':
          return expr.items.length
            ? `<String>[${expr.items.map(sub).join(', ')}]`
            : 'const <String>[]';
        case 'call':
          return `${memberOf.get(expr.fn) ?? expr.fn}(${expr.args.map(sub).join(', ')})`;
        case 'record':
          return `${dartType(expr.type, source)}(${expr.fields.map((f) => `${f.name}: ${sub(f.value)}`).join(', ')})`;
        case 'tagged': {
          if (dataTypeOf(expr.type)?.kind === 'presence') {
            return expr.tag === 'omitted' ? 'null' : sub(expr.payload);
          }
          return `${variantClassOf(expr.type, expr.tag, source)}(${sub(expr.payload)})`;
        }
        case 'tag': {
          const dt = dataTypeOf(inferType(expr.value, env));
          const target = sub(expr.value);
          if (dt?.kind === 'presence') return `(${target} != null ? 'present' : 'omitted')`;
          return `${target}.${dt?.kind === 'tagged' ? dt.discriminant : (expr.discriminant ?? 'kind')}`;
        }
        case 'field': {
          const baseType = inferType(expr.value, env);
          const dt = dataTypeOf(baseType);
          const target = sub(expr.value);
          if (dt?.kind === 'presence' && expr.field === 'value') {
            return expr.value.kind === 'ref' && env.nonNull.has(expr.value.id)
              ? target
              : `(${target})!`;
          }
          if (dt?.kind !== 'tagged' || expr.field === dt.discriminant)
            return `${target}.${expr.field}`;
          const payloadField = dt.discriminant === 'payload' ? 'data' : 'payload';
          const promotedTag =
            expr.value.kind === 'ref' ? env.promoted.get(expr.value.id) : undefined;
          const hits = matchingCases(dt, expr.field, promotedTag);
          if (hits.length === 1) {
            const narrowed = promotedTag
              ? target
              : `(${target} as ${variantClassOf(baseType!, hits[0]!.tag, source)})`;
            return `${narrowed}.${payloadField}.${expr.field}`;
          }
          const arms = hits
            .map(
              (arm) =>
                `${variantClassOf(baseType!, arm.tag, source)}(${payloadField}: final p) => p.${expr.field}`
            )
            .join(', ');
          return `(switch (${target}) { ${arms}, _ => throw StateError('Missing ${expr.field}') })`;
        }
        case 'cond': {
          const check = presenceTagTest(expr.test, env);
          const thenEnv = check?.isPresent ? withNonNull(env, check.value) : env;
          const elseEnv = check && !check.isPresent ? withNonNull(env, check.value) : env;
          return `(${sub(expr.test)} ? ${emitExpr(expr.then, thenEnv, source)} : ${emitExpr(expr.else, elseEnv, source)})`;
        }
        case 'bin': {
          if (expr.op === 'eq' || expr.op === 'neq') {
            const check = presenceTagTest(expr, env);
            if (check) return `(${sub(check.value)} ${check.isPresent ? '!=' : '=='} null)`;
            const isEq = expr.op === 'eq';
            const left = sub(expr.left);
            const right = sub(expr.right);
            const operandType = expr.operandType ?? inferType(expr.left, env);
            if (operandType && listKindOf(operandType)) {
              return `${isEq ? '' : '!'}${useSupport('sameTokens')}(${left}, ${right})`;
            }
            return `(${left} ${isEq ? '==' : '!='} ${right})`;
          }
          return `(${sub(expr.left)} ${BIN_OPS[expr.op]!} ${sub(expr.right)})`;
        }
        case 'capOp': {
          const args = expr.args.map(sub);
          if (expr.cap === 'clock') return '(DateTime.now().microsecondsSinceEpoch / 1000.0)';
          if (expr.cap === 'text') {
            return `(${args[0]!}).${expr.op === 'fold' ? 'toLowerCase()' : `contains(${args[1]!})`}`;
          }
          if (expr.cap === 'focus') return focusedField || 'false';
          if (expr.cap === 'preferences')
            return `${useSupport('protoPreference')}(context, ${dartString(expr.op)})`;
          return 'null';
        }
      }
    };

    const emitIf = (writer: CodeWriter, cond: string, onThen: () => void, onElse?: () => void) => {
      writer.block(`if (${cond}) {`, onThen, onElse ? '} else {' : '}');
      if (onElse) {
        writer.indent(onElse);
        writer.line('}');
      }
    };

    const emitStmts = (
      stmts: readonly IR.Stmt[],
      writer: CodeWriter,
      scope: NameAllocator,
      env: StmtEnv
    ): void => {
      for (let i = 0; i < stmts.length; i++) {
        const stmt = stmts[i]!;
        const expr = (node: IR.Expr) => emitExpr(node, env, stmt.source);
        switch (stmt.kind) {
          case 'set': {
            const writes: Array<readonly [target: string, value: string]> = [
              [stmt.target, expr(stmt.value)],
            ];
            while (stmts[i + 1]?.kind === 'set') {
              const next = stmts[++i] as Extract<IR.Stmt, { kind: 'set' | 'emit' }>;
              writes.push([next.target, emitExpr(next.value, env, next.source)]);
            }
            const lines = writes.map(([id, val]) => `${memberOf.get(id)!} = ${val};`);
            if (writes.some(([id]) => renderedFields.has(id))) {
              writer.block(
                'setState(() {',
                () => lines.forEach((line) => writer.line(line)),
                '});'
              );
            } else {
              lines.forEach((line) => writer.line(line));
            }
            if (
              syncObserversFn &&
              writes.some(([id]) => analysis.observers.fieldDependencies.has(id))
            ) {
              writer.line(`${syncObserversFn}();`);
            }
            break;
          }
          case 'let':
            writer.line(`final ${bindLocal(scope, env, stmt.binding)} = ${expr(stmt.value)};`);
            break;
          case 'return':
            writer.line(stmt.value ? `return ${expr(stmt.value)};` : 'return;');
            break;
          case 'fail':
            writer.line(
              `throw const ${useSupport('ProtoActionFailure')}(${dartString(stmt.reason)});`
            );
            break;
          case 'emit': {
            const sig = body.signals.find((entry) => entry.id === stmt.target)!;
            const arg = sig.type === 'unit' ? '' : expr(stmt.value);
            writer.line(`${inputsRef}.${eventPropName(sig.name)}?.call(${arg});`);
            break;
          }
          case 'call': {
            const args = stmt.args.map(expr);
            const group = taskGroupOf.get(stmt.fn);
            if (stmt.effect === 'start' && group) {
              writer.line(
                `${group}.start((g) => ${memberOf.get(stmt.fn)!}(${['g', ...args].join(', ')}));`
              );
            } else if (stmt.effect === 'cancel' && group) {
              writer.line(`${group}.cancel();`);
            } else if (!stmt.effect || stmt.effect === 'invoke') {
              writer.line(`${memberOf.get(stmt.fn) ?? stmt.fn}(${args.join(', ')});`);
            }
            break;
          }
          case 'await': {
            const ext = ir.externs.find((entry) => entry.binding.id === stmt.extern)!;
            const args = stmt.args.map(expr);
            const liveGuard = env.task ? `if (!${env.task[0]}.isLive(${env.task[1]})) return;` : '';
            if (ext.intrinsic === 'delay') {
              const elapsed = scope.take('ms');
              writer.line(`final ${elapsed} = await ${useSupport('protoDelay')}(${args[0]!});`);
              if (liveGuard) writer.line(liveGuard);
              if (stmt.binding) {
                const cases = (
                  dataTypeOf(ext.binding.type) as Extract<IR.DataType, { kind: 'tagged' }>
                ).cases;
                const payloadCls = (tag: string) =>
                  dartType(cases.find((arm) => arm.tag === tag)!.payload, stmt.source);
                const errExpr = `const ${variantClassOf(ext.binding.type, 'err', stmt.source)}(${payloadCls('err')}(error: 'invalid-duration'))`;
                const okExpr = `${variantClassOf(ext.binding.type, 'ok', stmt.source)}(${payloadCls('ok')}(value: ${elapsed}))`;
                writer.line(
                  `final ${bindLocal(scope, env, stmt.binding)} = ${elapsed} == null ? ${errExpr} : ${okExpr};`
                );
              }
            } else {
              const [prefix, name] = externMap.get(ext.binding.id)!;
              const callExpr = `Future.sync(() => ${prefix}.${name}(${args.join(', ')}))`;
              usedExtPrefixes.add(prefix);
              if (stmt.binding && ext.binding.type !== 'unit') {
                writer.line(`final ${bindLocal(scope, env, stmt.binding)} = await ${callExpr};`);
              } else {
                writer.line(`await ${callExpr};`);
              }
              if (liveGuard) writer.line(liveGuard);
            }
            break;
          }
          case 'if': {
            const check = presenceTagTest(stmt.test, env);
            const thenEnv = check?.isPresent ? withNonNull(env, check.value) : env;
            const elseEnv = check && !check.isPresent ? withNonNull(env, check.value) : env;
            emitIf(
              writer,
              expr(stmt.test),
              () => emitStmts(stmt.then, writer, scope.scope(), thenEnv),
              stmt.else.length
                ? () => emitStmts(stmt.else, writer, scope.scope(), elseEnv)
                : undefined
            );
            break;
          }
          case 'match': {
            const subject = stmt.value.kind === 'ref' ? expr(stmt.value) : scope.take('matched');
            if (stmt.value.kind !== 'ref') writer.line(`final ${subject} = ${expr(stmt.value)};`);
            if (stmt.mode === 'presence') {
              const present = stmt.cases.find((arm) => arm.tag === 'present');
              const omitted = stmt.cases.find((arm) => arm.tag === 'omitted');
              emitIf(
                writer,
                `${subject} != null`,
                () => {
                  const armScope = scope.scope();
                  const armEnv = withNonNull(env, stmt.value);
                  if (present?.binding) {
                    writer.line(
                      `final ${bindLocal(armScope, armEnv, present.binding)} = ${subject};`
                    );
                  }
                  if (present) emitStmts(present.body, writer, armScope, armEnv);
                },
                omitted?.body.length
                  ? () => emitStmts(omitted.body, writer, scope.scope(), env)
                  : undefined
              );
            } else {
              const baseType = inferType(stmt.value, env)!;
              const dt = dataTypeOf(baseType) as Extract<IR.DataType, { kind: 'tagged' }>;
              const payloadField = dt.discriminant === 'payload' ? 'data' : 'payload';
              const byTag = new Map(stmt.cases.map((arm) => [arm.tag, arm]));
              writer.block(`switch (${subject}) {`, () => {
                for (const spec of dt.cases) {
                  const arm = byTag.get(spec.tag);
                  writer
                    .line(`case ${variantClassOf(baseType, spec.tag, stmt.source)}():`)
                    .indent(() => {
                      const armScope = scope.scope();
                      const armEnv: StmtEnv = { ...env, promoted: new Map(env.promoted) };
                      if (stmt.value.kind === 'ref') armEnv.promoted.set(stmt.value.id, spec.tag);
                      if (arm?.binding) {
                        const rhs =
                          arm.binding.type === spec.payload
                            ? `${subject}.${payloadField}`
                            : subject;
                        writer.line(`final ${bindLocal(armScope, armEnv, arm.binding)} = ${rhs};`);
                      }
                      if (arm?.body.length) emitStmts(arm.body, writer, armScope, armEnv);
                      else writer.line('break;');
                    });
                }
              });
            }
            break;
          }
        }
      }
    };

    // Lower view nodes and native controls (`TextField`, `Image.network`, `TokenStyle`, `ValueKey`).
    const renderTextOnChanged = (cb: IR.Behavior | undefined): string | undefined => {
      if (!cb) return undefined;
      const param = cb.params[0];
      if (!param) return `(_) => ${callNullary(cb.binding.id)}`;
      if (param.type === 'text') return memberOf.get(cb.binding.id)!;
      const fields = recordFieldsOf(param.type);
      if (!fields) return undefined;
      const args = fields.map((f) => {
        if (f.name === 'value') return `${f.name}: v`;
        if (f.name === 'type') return `${f.name}: 'input'`;
        if (f.name === 'data') return `${f.name}: v`;
        if (f.name === 'inputType') return `${f.name}: 'insertText'`;
        if (dataTypeOf(f.type)?.kind === 'presence') return `${f.name}: null`;
        if (f.type === 'bool') return `${f.name}: false`;
        if (f.type === 'number') return `${f.name}: 0.0`;
        return `${f.name}: ''`;
      });
      return `(v) => ${memberOf.get(cb.binding.id)!}(${dartType(param.type, cb.binding.source)}(${args.join(', ')}))`;
    };

    const renderView = (node: IR.ViewNode, isRoot: boolean): string => {
      if (node.kind === 'text') return `Text(${callNullary(node.value)})`;
      if (node.kind === 'slot') return `widget.child ?? ${SHRINK}`;
      if (node.kind === 'child') {
        const targetName = bodiesById.get(node.component)?.name ?? node.component;
        const args = [
          `key: ValueKey<String>(${callNullary(node.key)})`,
          ...node.props.map((prop) => `${prop.name}: ${callNullary(prop.fn)}`),
        ];
        return `${targetName}(${args.join(', ')})`;
      }
      if (node.kind === 'svg' || node.kind === 'geometry-choice') {
        reject('host-lowering', node.source, 'Inline SVG is not supported on Flutter.', [body.id]);
      }
      if (node.tag === 'native-control') {
        if (textCap && textCtrl) {
          const disabled = capInput(textCap, 'disabled');
          const placeholder = capInput(textCap, 'placeholder');
          const maxLength = capInput(textCap, 'maxLength');
          const cb = textCap.callback ? behaviorsById.get(textCap.callback) : undefined;
          return `TextField(${namedArgs({
            controller: textCtrl,
            maxLines: textCap.mode === 'multiline' ? 'null' : '1',
            enabled: disabled && `!(${disabled})`,
            readOnly: capInput(textCap, 'readOnly'),
            maxLength: maxLength && `(${maxLength}).toInt()`,
            decoration: placeholder && `InputDecoration(hintText: ${placeholder})`,
            onChanged: renderTextOnChanged(cb),
          })})`;
        }
        const imageCap = capOf('image-view');
        if (imageCap) {
          const fit = capInput(imageCap, 'fit');
          const alt = capInput(imageCap, 'alt');
          const decorative = capInput(imageCap, 'decorative');
          const rest = namedArgs({
            fit: fit && `${useSupport('protoBoxFit')}(${fit})`,
            semanticLabel: alt && (decorative ? `${decorative} ? null : ${alt}` : alt),
            excludeFromSemantics: decorative,
          });
          return `Image.network(${capInput(imageCap, 'src') ?? "''"}${rest ? `, ${rest}` : ''})`;
        }
        return SHRINK;
      }

      const children = node.children.map((child) => renderView(child, false));
      const layout = node.tag === 'div' || node.tag === 'section' ? 'Column' : 'Row';
      let widget =
        children.length === 0
          ? SHRINK
          : children.length === 1
            ? children[0]!
            : `${layout}(mainAxisSize: MainAxisSize.min, children: [${children.join(', ')}])`;

      const styleRules = isRoot ? body.capabilities.filter((cap) => cap.kind === 'style-rule') : [];
      if (node.style || styleRules.length) {
        const tokensExpr = !styleRules.length
          ? callNullary(node.style!)
          : `<String>[${[
              ...(node.style ? [`...${callNullary(node.style)}`] : []),
              ...styleRules.map(
                (rule) =>
                  `if (${capInput(rule, 'when') ?? 'false'}) ...${capInput(rule, 'style') ?? 'const <String>[]'}`
              ),
            ].join(', ')}]`;
        widget = wrapWidget(useSupport('TokenStyle'), `tokens: ${tokensExpr}`, widget);
      }

      const disabled = node.disabled ? callNullary(node.disabled) : undefined;
      if (node.activate || (!isRoot && disabled)) {
        if (node.activate) {
          const onTap = `${disabled ? `${disabled} ? null : ` : ''}() => ${callNullary(node.activate)}`;
          widget = wrapWidget(
            'GestureDetector',
            `onTap: ${onTap}, behavior: HitTestBehavior.opaque`,
            widget
          );
        }
        widget = wrapWidget(
          'Semantics',
          `button: ${node.tag === 'button'}${disabled ? `, enabled: !(${disabled})` : ''}`,
          widget
        );
      }
      return widget;
    };

    // Wrap the root widget with event connections and Flutter capability bindings.
    const renderRoot = (): string => {
      const invokeAll = (list: IR.EventConnection[], arg = '') =>
        list.map((conn) => `${memberOf.get(conn.fn)!}(${conn.payload ? arg : ''});`).join(' ');
      const mapEvents = (
        prefix: string,
        pairs: readonly (readonly [event: string, prop: string])[],
        handler: (event: string, list: IR.EventConnection[]) => string
      ) =>
        pairs
          .flatMap(([event, prop]) => {
            const list = connections.filter((conn) => conn.event === `${prefix}.${event}`);
            return list.length ? [`${prop}: ${handler(event, list)}`] : [];
          })
          .join(', ');

      const rootDisabled =
        body.view.kind === 'element' && body.view.disabled
          ? callNullary(body.view.disabled)
          : undefined;
      let tree = renderView(body.view, true);

      const pressArgs = mapEvents(
        'press',
        [
          ['commit', 'onTap'],
          ['start', 'onTapDown'],
          ['end', 'onTapUp'],
          ['cancel', 'onTapCancel'],
        ],
        (event, list) => {
          const gate = event === 'commit' && rootDisabled ? `${rootDisabled} ? null : ` : '';
          const param = event === 'start' || event === 'end' ? '_' : '';
          return `${gate}(${param}) { ${invokeAll(list)} }`;
        }
      );
      if (pressArgs) {
        tree = wrapWidget(
          'GestureDetector',
          `behavior: HitTestBehavior.opaque, ${pressArgs}`,
          tree
        );
        if (
          body.view.kind === 'element' &&
          body.view.tag === 'button' &&
          !capOf('accessible') &&
          !body.view.activate
        ) {
          tree = wrapWidget(
            'Semantics',
            `button: true${rootDisabled ? `, enabled: !(${rootDisabled})` : ''}`,
            tree
          );
        }
      }

      const pointerHandler = (_event: string, list: IR.EventConnection[]) => {
        const payload = list.find((conn) => conn.payload)?.payload;
        const fact = payload
          ? `${dartType(payload, body.source)}(pointerType: ${useSupport('protoPointerType')}(e.kind), pointerButtons: e.buttons == 0 ? 'none' : 'active')`
          : '';
        return `(e) { ${invokeAll(list, fact)} }`;
      };
      const listenerArgs = mapEvents(
        'pointer',
        [
          ['down', 'onPointerDown'],
          ['move', 'onPointerMove'],
          ['up', 'onPointerUp'],
          ['cancel', 'onPointerCancel'],
        ],
        pointerHandler
      );
      const mouseArgs = mapEvents(
        'pointer',
        [
          ['enter', 'onEnter'],
          ['leave', 'onExit'],
        ],
        pointerHandler
      );
      if (listenerArgs) tree = wrapWidget('Listener', listenerArgs, tree);
      if (mouseArgs) tree = wrapWidget('MouseRegion', mouseArgs, tree);

      for (const cap of body.capabilities) {
        const input = (name: string) => capInput(cap, name);
        switch (cap.kind) {
          case 'axis': {
            const drag =
              cap.mode === 'horizontal'
                ? 'onHorizontalDragUpdate'
                : cap.mode === 'vertical'
                  ? 'onVerticalDragUpdate'
                  : 'onPanUpdate';
            tree = wrapWidget('GestureDetector', `${drag}: (_) {}`, tree);
            break;
          }
          case 'scroll':
            tree = wrapWidget(
              'SingleChildScrollView',
              `scrollDirection: Axis.${cap.mode === 'horizontal' ? 'horizontal' : 'vertical'}`,
              tree
            );
            break;
          case 'window':
            tree = `ListView.builder(itemCount: (${input('keys') ?? 'const []'}).length, itemExtent: ${input('itemExtent') ?? '0.0'}, itemBuilder: (_, __) => ${tree})`;
            break;
          case 'geometry':
            tree = `LayoutBuilder(builder: (_, __) => ${tree})`;
            break;
          case 'presence':
            tree = wrapWidget(
              'AnimatedSwitcher',
              `duration: Duration(milliseconds: (${input('duration') ?? '0.0'}).round())`,
              `${input('present') ?? 'true'} ? ${tree} : ${SHRINK}`
            );
            break;
          case 'material':
            tree = wrapWidget(
              'BackdropFilter',
              'filter: ImageFilter.blur(sigmaX: 8, sigmaY: 8)',
              tree
            );
            break;
          case 'accessible': {
            const disabled = input('disabled');
            tree = wrapWidget(
              'Semantics',
              namedArgs({
                button: cap.meta?.role === 'button' ? 'true' : undefined,
                label: input('name'),
                toggled: input('pressed'),
                enabled: disabled && `!(${disabled})`,
                onTap: cap.callback && `() => ${callNullary(cap.callback)}`,
              }),
              tree
            );
            break;
          }
          case 'focusScope':
            tree = wrapWidget('FocusScope', '', tree);
            break;
          case 'boundary': {
            const outside = input('closeOnOutsidePress');
            const cb = cap.callback ? behaviorsById.get(cap.callback) : undefined;
            const invoke = cb
              ? `(_) => ${memberOf.get(cb.binding.id)!}(${cb.params.length ? "'outside.press'" : ''})`
              : '(_) {}';
            tree = wrapWidget(
              'TapRegion',
              `onTapOutside: ${outside ? `${outside} ? ${invoke} : null` : invoke}`,
              tree
            );
            break;
          }
          case 'positioning':
            tree = wrapWidget(
              'CompositedTransformFollower',
              `link: ${layerLink}, offset: Offset(${input('x') ?? '0.0'}, ${input('y') ?? '0.0'})`,
              tree
            );
            break;
        }
      }

      const keyDown = connections.filter((conn) => conn.event === 'key.down');
      const keyUp = connections.filter((conn) => conn.event === 'key.up');
      if (focusCap || keyDown.length || keyUp.length) {
        const focusDisabled = capInput(focusCap, 'disabled');
        const keyCall = (list: IR.EventConnection[]) => {
          const payload = list.find((conn) => conn.payload)?.payload;
          const fact = payload
            ? `${dartType(payload, body.source)}(key: e.logicalKey.keyLabel, code: e.physicalKey.debugName ?? '', repeat: e is KeyRepeatEvent, altKey: HardwareKeyboard.instance.isAltPressed, ctrlKey: HardwareKeyboard.instance.isControlPressed, metaKey: HardwareKeyboard.instance.isMetaPressed, shiftKey: HardwareKeyboard.instance.isShiftPressed)`
            : '';
          return invokeAll(list, fact);
        };
        const onKeyEvent =
          keyDown.length || keyUp.length
            ? `(_, e) { ${keyDown.length ? `if (e is KeyDownEvent) { ${keyCall(keyDown)} } ` : ''}${keyUp.length ? `if (e is KeyUpEvent) { ${keyCall(keyUp)} } ` : ''}return KeyEventResult.ignored; }`
            : undefined;
        tree = wrapWidget(
          'Focus',
          namedArgs({
            canRequestFocus: focusDisabled && `!(${focusDisabled})`,
            onFocusChange: focusedField ? `(v) => setState(() => ${focusedField} = v)` : undefined,
            onKeyEvent,
          }),
          tree
        );
      }

      return overlayCtrl
        ? `OverlayPortal(controller: ${overlayCtrl}, overlayChildBuilder: (_) => ${tree}, child: ${SHRINK})`
        : tree;
    };

    // Emit StatefulWidget class.
    const widgetFields = new Set<string>();
    const ctorParams = ['super.key'];
    const fieldDecls: string[] = [];
    for (const prop of body.props) {
      checkDartName(prop.name, WIDGET_MEMBERS, 'Reserved Widget member.', prop.source, [prop.id]);
      widgetFields.add(prop.name);
      ctorParams.push(
        dataTypeOf(prop.type)?.kind === 'presence'
          ? `this.${prop.name}`
          : prop.default
            ? `this.${prop.name} = ${dartLiteral(prop.default)}`
            : `required this.${prop.name}`
      );
      fieldDecls.push(`  final ${dartType(prop.type, prop.source)} ${prop.name};`);
    }
    for (const sig of body.signals) {
      const cbName = eventPropName(sig.name);
      checkDartName(cbName, WIDGET_MEMBERS, 'Reserved Widget member.', sig.source, [sig.id]);
      if (widgetFields.has(cbName)) {
        unsupportedHostName(
          'Flutter',
          sig.name,
          sig.source,
          `Listener ${cbName} conflicts with Widget member.`,
          [sig.id]
        );
      }
      widgetFields.add(cbName);
      ctorParams.push(`this.${cbName}`);
      const cbType =
        sig.type === 'unit'
          ? 'VoidCallback'
          : `ValueChanged<${dartType(sig.type, sig.source, true)}>`;
      fieldDecls.push(`  final ${cbType}? ${cbName};`);
    }
    if (hasSlot(body.view) && !widgetFields.has('child')) {
      ctorParams.push('this.child');
      fieldDecls.push('  final Widget? child;');
    }
    componentWriter.w`class ${body.name} extends StatefulWidget {\n  const ${body.name}({${ctorParams.join(', ')}});${fieldDecls.length ? `\n${fieldDecls.join('\n')}` : ''}\n  @override State<${body.name}> createState() => ${stateCls}();\n}`.blank();

    // Emit State class with lifecycle hooks, behaviors, and build().
    const hasHandle = body.projections.length + body.actions.length > 0;
    componentWriter
      .block(`class ${stateCls} extends State<${body.name}> {`, () => {
        const line = (text: string) => componentWriter.line(text);
        const initLines: string[] = [];
        const depLines: string[] = [];
        const updateLines: string[] = [];
        const disposeLines: string[] = [];

        if (fixedProps.length) {
          line(`late ${body.name} ${inputsRef};`);
          initLines.push(`${inputsRef} = widget;`);
          for (const prop of fixedProps) {
            updateLines.push(
              `if ((oldWidget.${prop.name} == null) != (widget.${prop.name} == null)) throw ArgumentError(${dartString(`Fixed input "${prop.name}" cannot switch presence.`)});`
            );
          }
          updateLines.push(`${inputsRef} = widget;`);
        }
        if (hasHandle) line(`late final ${handleCls} handle = ${handleCls}._(this);`);
        if (createdFlag) line(`bool ${createdFlag} = false;`);
        if (overlayCtrl) {
          line(`final OverlayPortalController ${overlayCtrl} = OverlayPortalController();`);
          const sync = `${useSupport('syncOverlayPortal')}(this, ${overlayCtrl}, ${capInput(overlayCap, 'open') ?? 'false'});`;
          initLines.push(sync);
          updateLines.push(sync);
        }
        if (layerLink) line(`final LayerLink ${layerLink} = LayerLink();`);
        if (textCtrl) {
          const val = capInput(textCap, 'value');
          const defVal = capInput(textCap, 'defaultValue');
          const initialText = val && defVal ? `${val} ?? ${defVal}` : (val ?? defVal ?? "''");
          line(`late final TextEditingController ${textCtrl};`);
          initLines.push(`${textCtrl} = TextEditingController(text: ${initialText});`);
          if (val) {
            updateLines.push(
              `final nextText = ${val}; if (nextText != null && ${textCtrl}.text != nextText) ${textCtrl}.text = nextText;`
            );
          }
          disposeLines.push(`${textCtrl}.dispose();`);
        }
        if (focusedField) line(`bool ${focusedField} = false;`);

        for (const ctx of body.consumes) {
          const m = memberOf.get(ctx.binding.id)!;
          const keyConst = contextKeyNames.get(ctx.key)!;
          const origin = dartString(`${body.name}.${ctx.binding.name}`);
          line(
            `late ${useSupport('ProtoContextSource')}<${dartType(ctx.binding.type, ctx.binding.source, true)}> ${m};`
          );
          initLines.push(`${m} = ${keyConst}.readOnce(context, ${origin});`);
          depLines.push(`${m} = ${keyConst}.depend(context, ${origin});`);
        }
        for (const field of body.fields) {
          const m = memberOf.get(field.binding.id)!;
          const isFinal =
            !analysis.writtenFields.has(field.binding.id) &&
            !dynamicControlled.some((pair) => pair.local === field.binding.id);
          line(
            `late ${isFinal ? 'final ' : ''}${dartType(field.binding.type, field.binding.source)} ${m};`
          );
          initLines.push(`${m} = ${callNullary(field.init)};`);
        }
        for (const slots of obsSlots) {
          for (const slot of slots) {
            line(`late ${dartType(slot.type, body.source)} ${slot.field};`);
            initLines.push(`${slot.field} = ${callNullary(slot.fnId)};`);
          }
        }
        for (const task of body.tasks) {
          const group = taskGroupOf.get(task.fn);
          if (!group) continue;
          line(`late final ${useSupport('OwnedTaskGroup')} ${group};`);
          initLines.push(`${group} = OwnedTaskGroup(this, TaskPolicy.${task.policy});`);
          disposeLines.unshift(`${group}.dispose();`);
        }
        (body.unmounted ?? []).forEach((fnId) =>
          disposeLines.splice(taskGroupOf.size, 0, `${callNullary(fnId)};`)
        );
        for (const pair of dynamicControlled) {
          const prop = body.props.find((entry) => entry.id === pair.prop)!;
          updateLines.push(
            `if (widget.${prop.name} != null && widget.${prop.name} != oldWidget.${prop.name}) ${memberOf.get(pair.local!)!} = widget.${prop.name}!;`
          );
        }
        if (
          syncObserversFn &&
          analysis.observers.inputDependencies.some((id) => body.props.some((p) => p.id === id))
        ) {
          updateLines.push(`${syncObserversFn}();`);
        }
        const prefCap = capOf('preferences');
        if (
          prefCap &&
          typeof prefCap.meta?.publish === 'string' &&
          Array.isArray(prefCap.meta.items)
        ) {
          const pKeys = (prefCap.meta.items as { key?: string }[])
            .map((x) => x.key ?? '')
            .filter(Boolean);
          depLines.push(
            `${memberOf.get(prefCap.meta.publish)!}(${pKeys.map((k) => `${useSupport('protoPreference')}(context, ${dartString(k)})`).join(', ')});`
          );
        }
        if (
          syncObserversFn &&
          analysis.observers.inputDependencies.some((id) =>
            body.consumes.some((c) => c.binding.id === id)
          )
        ) {
          depLines.push(`${syncObserversFn}();`);
        }
        if (createdFlag) {
          const calls = body.created.map((fnId) => `${callNullary(fnId)};`).join(' ');
          depLines.push(`if (!${createdFlag}) { ${createdFlag} = true; ${calls} }`);
        }

        const lifecycles: readonly (readonly [
          sig: string,
          lines: string[],
          superCall: string,
          superAtEnd: boolean,
        ])[] = [
          ['void initState()', initLines, 'super.initState();', false],
          ['void didChangeDependencies()', depLines, 'super.didChangeDependencies();', false],
          [
            `void didUpdateWidget(covariant ${body.name} oldWidget)`,
            updateLines,
            'super.didUpdateWidget(oldWidget);',
            false,
          ],
          ['void dispose()', disposeLines, 'super.dispose();', true],
        ];
        for (const [sig, lines, superCall, superAtEnd] of lifecycles) {
          if (!lines.length) continue;
          componentWriter
            .blank()
            .line('@override')
            .block(`${sig} {`, () => {
              if (!superAtEnd) line(superCall);
              lines.forEach(line);
              if (superAtEnd) line(superCall);
            });
        }

        if (syncObserversFn) {
          componentWriter.blank().block(`void ${syncObserversFn}() {`, () => {
            observers.forEach((obs, idx) => {
              const slots = obsSlots[idx]!;
              const nexts = slots.map((slot, j) => {
                const name = `next${idx}_${j}`;
                line(`final ${name} = ${callNullary(slot.fnId)};`);
                return name;
              });
              const changed = slots
                .map((slot, j) => `!${sameHelperFor(slot.type)}(${slot.field}, ${nexts[j]!})`)
                .join(' || ');
              componentWriter.block(`if (${changed}) {`, () => {
                slots.forEach((slot, j) => line(`${slot.field} = ${nexts[j]!};`));
                line(`${callNullary(obs.fn)};`);
              });
            });
          });
        }

        for (const fn of body.behaviors) {
          if (!analysis.reachedBehaviors.has(fn.binding.id)) continue;
          if (fn.phase === 'task' && !taskGroupOf.has(fn.binding.id)) continue;
          const scope = new NameAllocator(fnReserved);
          const locals = new Map<string, string>();
          const types = new Map<string, IR.ValueType>();
          const params: string[] = [];
          let task: StmtEnv['task'];
          if (fn.phase === 'task') {
            const gen = scope.take('gen');
            params.push(`int ${gen}`);
            task = [taskGroupOf.get(fn.binding.id)!, gen];
          }
          for (const param of fn.params) {
            const local = scope.take(param.name);
            locals.set(param.id, local);
            types.set(param.id, param.type);
            params.push(`${dartType(param.type, param.source)} ${local}`);
          }
          const retType =
            fn.phase === 'task' ? 'Future<void>' : dartType(fn.binding.type, fn.binding.source);
          const asyncMod = fn.phase === 'task' ? ' async' : '';
          componentWriter
            .blank()
            .block(
              `${retType} ${memberOf.get(fn.binding.id)!}(${params.join(', ')})${asyncMod} {`,
              () => {
                emitStmts(fn.body, componentWriter, scope, {
                  locals,
                  types,
                  promoted: new Map(),
                  nonNull: new Set(),
                  task,
                });
              }
            );
        }

        componentWriter
          .blank()
          .line('@override')
          .block('Widget build(BuildContext context) {', () => {
            const provided = body.provides.map((prov, idx) => {
              const snap = `p${idx}`;
              const expr = callNullary(prov.fn);
              line(`final ${snap} = ${expr};`);
              return [contextKeyNames.get(prov.key)!, snap, expr] as const;
            });
            let tree = renderRoot();
            for (const [keyConst, snap, expr] of [...provided].reverse()) {
              tree = `${keyConst}.provideValue(sourceToken: this, value: ${snap}, read: () => mounted ? ${expr} : ${snap}, child: ${tree})`;
            }
            line(`return ${tree};`);
          });
      })
      .blank();

    // Emit Handle exposing projections and actions with disposal guard.
    if (hasHandle) {
      const seenHandle = new Set<string>();
      const guard = "if (!_state.mounted) throw StateError('Disposed.');";
      const checkHandle = (name: string, fnId: string) => {
        const source = behaviorsById.get(fnId)?.binding.source ?? body.source;
        checkDartName(name, OBJECT_MEMBERS, 'Reserved Object member.', source, [fnId]);
        if (seenHandle.has(name))
          unsupportedHostName('Flutter', name, source, 'Duplicate Handle member.', [fnId]);
        seenHandle.add(name);
      };
      componentWriter
        .block(`class ${handleCls} {`, () => {
          componentWriter.line(`${handleCls}._(this._state);`);
          componentWriter.line(`final ${stateCls} _state;`);
          for (const proj of body.projections) {
            checkHandle(proj.name, proj.fn);
            const fn = behaviorsById.get(proj.fn)!;
            const retType = dartType(fn.binding.type, fn.binding.source);
            componentWriter.line(
              `${retType} get ${proj.name} { ${guard} return _state.${callNullary(proj.fn)}; }`
            );
          }
          for (const act of body.actions) {
            checkHandle(act.name, act.fn);
            const fn = behaviorsById.get(act.fn)!;
            const params = fn.params.map((param, idx) => {
              const name =
                KEYWORDS.has(param.name) || param.name === '_state' ? `p${idx}` : param.name;
              return [dartType(param.type, param.source), name] as const;
            });
            const sig = params.map(([t, n]) => `${t} ${n}`).join(', ');
            const args = params.map(([, n]) => n).join(', ');
            componentWriter.line(
              `void ${act.name}(${sig}) { ${guard} _state.${memberOf.get(act.fn)!}(${args}); }`
            );
          }
        })
        .blank();
    }
  }

  // Assemble minimal Dart library header and emitted sections.
  const out = new CodeWriter();
  if (needUi) out.line("import 'dart:ui';").blank();
  out.line(
    needMaterial
      ? "import 'package:flutter/material.dart';"
      : "import 'package:flutter/widgets.dart';"
  );
  if (needServices) out.line("import 'package:flutter/services.dart';");
  if (needSupport) out.line(`import ${dartString(options.support ?? 'proto_support.dart')};`);
  for (const [uri, prefix] of extPrefixes) {
    if (usedExtPrefixes.has(prefix)) out.line(`import ${dartString(uri)} as ${prefix};`);
  }
  out.blank();
  for (const section of [dataWriter, contextWriter, componentWriter]) {
    const text = section.toString().trimEnd();
    if (text) out.raw(text).blank();
  }
  return `${out.toString().trimEnd()}\n`;
}
