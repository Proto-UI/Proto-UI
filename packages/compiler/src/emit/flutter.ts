/** Experimental Flutter / Dart probe over Structured HIR v6 + CodeWriter. */
import {
  bitsToNumber,
  capabilityOf,
  componentBodies,
  hasSlot,
  lookupDataType,
  viewNodes,
} from '../ir.ts';
import type * as IR from '../ir.ts';
import {
  affectedObservers,
  analyzeComponent,
  type BehaviorFacts,
  type TaskPlan,
} from '../middle.ts';
import { requireExternBinding, type FlutterExternBindings } from '../targets/extern-bindings.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { CodeWriter, IDENT_RE, NameAllocator } from './code-writer.ts';
import { emitFlow } from './flow.ts';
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
  'Error StateError ArgumentError FlutterError FlutterErrorDetails Future Widget StatefulWidget State BuildContext Key GlobalKey ValueKey VoidCallback ValueChanged ProtoContextKey ProtoViewEpoch OwnedTaskGroup TaskPolicy TokenStyle ProtoActionFailure ProtoActionDispatch ProtoActionDispatcher ProtoTaskInvocation ProtoPostCommitFailure',
  new Set([...KEYWORDS, ...DATA_MEMBERS])
);
const LOCAL_RESERVED = [...KEYWORDS, ...OBJECT_MEMBERS, 'widget', 'context', 'mounted', 'setState'];

const BIN_OPS: Record<string, string> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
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

const dartRecord = (values: readonly string[]) =>
  `(${values.join(', ')}${values.length === 1 ? ',' : ''})`;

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
  readonly slots: Map<string, { name?: string; operands: readonly IR.ValueType[] }>;
  readonly exits: ReadonlyMap<string, string>;
  readonly prepared?: ReadonlyMap<string, string>;
  readonly pending?: ReadonlyMap<string, string>;
  readonly discarded?: ReadonlySet<string>;
  readonly functions?: ReadonlyMap<string, string>;
}

interface TaskEmission {
  readonly invocation: string;
  readonly facts: BehaviorFacts;
  readonly plan: TaskPlan;
}

/** Emit one self-contained Dart library of Flutter widgets from Structured HIR v6. */
export function emitFlutter(authored: IR.ComponentIR, options: EmitFlutterOptions = {}): string {
  const unit = analyzeComponent(authored, 'flutter');
  const ir = unit.ir;
  const allBodies = componentBodies(ir);
  let emitsUnionCasts = false;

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

  // Keep missing/invalid extern bindings distinct from unsupported probe semantics.
  const topNames = new NameAllocator([...CLASS_RESERVED, ...claimed.keys()]);
  const externNames = new Map<string, string>();
  const externImports = new Map<string, string>();
  for (const reached of unit.reachedExterns) {
    if (reached.extern.intrinsic === 'delay') continue;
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
    let prefix = externImports.get(binding.import);
    if (!prefix) {
      prefix = topNames.take(`extern${externImports.size}`);
      externImports.set(binding.import, prefix);
    }
    externNames.set(reached.extern.binding.id, `${prefix}.${binding.name}`);
  }

  // Track Dart imports on demand so minimal components stay self-contained.
  let needSupport = false;
  let needMaterial = false;
  let needServices = false;
  let needGestures = false;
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

  const memberEq = (name: string, type: IR.ValueType): string => {
    // The parameter of operator == can shadow a field of the receiver.
    const left = name === 'other' ? `this.${name}` : name;
    return listKindOf(type)
      ? `${useSupport('sameTokens')}(${left}, other.${name})`
      : `${left} == other.${name}`;
  };

  const memberHash = (name: string, type: IR.ValueType): string => {
    const lk = listKindOf(type);
    if (lk) return `Object.hashAll(${name}${lk === 'opt' ? ' ?? const []' : ''})`;
    if (type === 'number') return `(${name} == 0.0 ? 0.0 : ${name})`;
    return name;
  };

  const unmodifiableInit = (name: string, lk: 'req' | 'opt'): string =>
    `${name} = ${lk === 'opt' ? `${name} == null ? null : ` : ''}List<String>.unmodifiable(${name})`;

  const snapshotList = (value: string, type: IR.ValueType): string => {
    const kind = listKindOf(type);
    return kind
      ? `${kind === 'opt' ? `${value} == null ? null : ` : ''}List<String>.unmodifiable(${value})`
      : value;
  };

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

  const sameHelpers = new Map<IR.ValueType, string>();
  const sameHelperFor = (type: IR.ValueType): string => {
    if (type === 'number') return useSupport('sameNumber');
    if (listKindOf(type)) return useSupport('sameTokens');
    const dt = dataTypeOf(type);
    if (dt?.kind === 'presence' && dt.value === 'number') return useSupport('sameOptNumber');
    if (!dt || dt.kind === 'text-literal') return useSupport('sameValue');
    const existing = sameHelpers.get(type);
    if (existing) return existing;
    const helper = topNames.take(`same${ir.name}Data${type.slice(5)}`);
    sameHelpers.set(type, helper);
    const valueType = dartType(type, dt.source);
    let expression: string;
    if (dt.kind === 'presence') {
      expression = `left == null || right == null ? left == right : ${sameHelperFor(dt.value)}(left, right)`;
    } else if (dt.kind === 'record') {
      expression =
        dt.fields
          .map((field) => `${sameHelperFor(field.type)}(left.${field.name}, right.${field.name})`)
          .join(' && ') || 'true';
    } else if (dt.kind === 'tagged') {
      const payload = dt.discriminant === 'payload' ? 'data' : 'payload';
      expression = dt.cases
        .map((arm) => {
          const variant = variantClassOf(type, arm.tag, arm.source);
          return `(left is ${variant} && right is ${variant} && ${sameHelperFor(arm.payload)}(left.${payload}, right.${payload}))`;
        })
        .join(' || ');
    } else {
      return useSupport('sameValue');
    }
    dataWriter
      .line(`bool ${helper}(${valueType} left, ${valueType} right) => ${expression};`)
      .blank();
    return helper;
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
  const fnReserved = [...LOCAL_RESERVED, ...claimed.keys()];
  for (const body of allBodies) {
    const analysis = unit.bodies.get(body.id)!;
    for (const connection of body.connections ?? []) {
      if (
        connection.response ||
        (connection.scope &&
          !['pointer.down', 'pointer.move', 'pointer.up', 'pointer.cancel'].includes(
            connection.event
          ))
      ) {
        reject(
          'host-lowering',
          connection.source,
          'Flutter supports global pointer down/move/up/cancel; this global event or input response has no native lowering.',
          [body.id, connection.fn]
        );
      }
      if (connection.payload && connection.event.startsWith('key.')) {
        reject(
          'host-lowering',
          connection.source,
          'Flutter does not yet translate portable key and code facts from native keyboard input.',
          [body.id, connection.fn]
        );
      }
    }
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

    const stateCls = `${body.name}State`;
    const handleCls = `${body.name}Handle`;
    const behaviorsById = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    const usedBindings = new Set(
      [...analysis.behaviors.values()].flatMap((facts) => [...facts.usedLocals])
    );
    const exitedScopes = new Set(
      [...analysis.behaviors.values()].flatMap((facts) => [...facts.exitedScopes])
    );
    const connections = (body.connections ?? []).filter((connection) => !connection.scope);
    const globalConnections = (body.connections ?? []).filter((connection) => connection.scope);
    const fixedProps = body.props.filter((prop) => prop.controlMode === 'fixed-instance');
    const { controlled: dynamicControlled, bindings: inputBindings } = analysis.inputPublication;
    const capOf = <K extends IR.CapabilityKind>(kind: K) => capabilityOf(body.capabilities, kind);

    // Allocate private State member names without colliding with Flutter State APIs.
    const priv = new NameAllocator([]);
    const privName = (hint: string) => `_${priv.take(hint)}`;
    const memberOf = new Map<string, string>();
    const typeOfId = new Map<string, IR.ValueType>();
    const inputsRef = fixedProps.length ? privName('inputs') : 'widget';
    const createdFlag = body.created.length ? privName('created') : '';
    const reachedTasks = body.tasks.filter((task) => analysis.reachedBehaviors.has(task.fn));
    const viewTasks = reachedTasks.filter((task) => task.lifetime === 'view');
    const hasViewEpoch =
      viewTasks.length > 0 || (body.unmounted?.length ?? 0) > 0 || globalConnections.length > 0;
    const viewMounted = hasViewEpoch ? privName('viewMounted') : '';
    const beginView = hasViewEpoch ? privName('beginView') : '';
    const endView = hasViewEpoch ? privName('endView') : '';
    const viewKey = hasViewEpoch ? privName('viewKey') : '';
    const globalPointer = globalConnections.length ? privName('globalPointer') : '';
    const globalViewId = globalPointer ? privName('inputViewId') : '';
    const globalAttached = globalPointer ? privName('inputsAttached') : '';
    const detachInputs = globalPointer ? privName('detachInputs') : '';
    if (globalPointer) needGestures = true;
    const hasActions = body.behaviors.some(
      (fn) => fn.phase === 'action' && analysis.reachedBehaviors.has(fn.binding.id)
    );
    const dispatcher =
      (hasActions && !analysis.localOnly) || reachedTasks.length ? privName('actions') : '';
    const taskGroups = new Map(reachedTasks.map((task) => [task.fn, privName('tasks')]));
    const inputObservers = affectedObservers(analysis.observers, inputBindings);
    const observerCache = new Map(
      [...new Set(inputObservers.flatMap((observer) => observer.watched))].map((id) => [
        id,
        privName('observed'),
      ])
    );
    const observersReady = observerCache.size ? privName('observersReady') : '';
    const updateObservers = observerCache.size ? privName('observeInputs') : '';

    const register = (id: string, member: string, type: IR.ValueType) => {
      memberOf.set(id, member);
      typeOfId.set(id, type);
    };
    for (const fn of body.behaviors)
      register(fn.binding.id, privName(fn.binding.name), fn.binding.type);
    for (const prop of body.props) register(prop.id, `${inputsRef}.${prop.name}`, prop.type);
    for (const field of body.fields)
      register(field.binding.id, privName(field.binding.name), field.binding.type);
    for (const ctx of body.consumes)
      register(ctx.binding.id, privName(`ctx_${ctx.binding.name}`), ctx.binding.type);

    const focusCap = capOf('focus');
    const overlayCap = capOf('overlay');
    const textCap = capOf('text-control');
    const overlayCtrl = overlayCap ? privName('overlay') : '';
    const textCtrl = textCap ? privName('textCtrl') : '';
    const focusNode = focusCap ? privName('focusNode') : '';
    const syncFocus = typeof focusCap?.meta?.publish === 'string' ? privName('syncFocus') : '';
    const highlightChanged = syncFocus ? privName('highlightChanged') : '';
    const focusCommand =
      typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
    if (analysis.realizations.has('text-control')) needMaterial = true;
    if (connections.some((conn) => conn.event.startsWith('key.'))) needServices = true;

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
    const retiring =
      dispatcher &&
      (body.actions.length ||
        focusCommand ||
        globalPointer ||
        [...analysis.writtenFields].some((id) => renderedFields.has(id)))
        ? privName('viewRetiring')
        : '';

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
        case 'prepared':
          return env.slots.get(expr.slot)?.operands[expr.index];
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
        case 'prepared': {
          const snapshot = env.prepared?.get(expr.slot);
          if (!snapshot)
            reject('ir-shape', source, 'Prepared operand has no active Flutter effect guard.', [
              body.id,
              expr.slot,
            ]);
          return `${snapshot}.$${expr.index + 1}`;
        }
        case 'state':
          return env.pending?.get(expr.id) ?? memberOf.get(expr.id)!;
        case 'prop':
        case 'capture':
          return memberOf.get(expr.id)!;
        case 'context':
          return `${memberOf.get(expr.id)!}.read()`;
        case 'derived':
          return `${env.functions?.get(expr.id) ?? memberOf.get(expr.id)!}()`;
        case 'unary':
          return `${expr.op === 'not' ? '!' : '-'}(${sub(expr.value)})`;
        case 'hasValue':
          return `(${sub(expr.value)} != null)`;
        case 'list':
          return expr.items.length
            ? `List<String>.unmodifiable(<String>[${expr.items.map(sub).join(', ')}])`
            : 'const <String>[]';
        case 'call':
          return `${env.functions?.get(expr.fn) ?? memberOf.get(expr.fn)!}(${expr.args.map(sub).join(', ')})`;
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
            if (!promotedTag) emitsUnionCasts = true;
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
          if (expr.op === 'mod') return `(${sub(expr.left)}).remainder(${sub(expr.right)})`;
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
          if (expr.cap === 'clock') return `${useSupport('protoNow')}()`;
          if (expr.cap === 'text') {
            if (expr.op === 'fold')
              reject(
                'host-lowering',
                source,
                'Flutter does not yet bind Unicode NFKD folding and Mark removal.',
                [body.id]
              );
            return `(${args[0]!}).contains(${args[1]!})`;
          }
          if (expr.cap === 'preferences')
            return `${useSupport('protoPreference')}(context, ${dartString(expr.op)})`;
          return reject(
            'host-lowering',
            expr.source ?? body.source,
            `Unsupported Flutter capability operation ${expr.cap}.${expr.op}.`,
            [body.id]
          );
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

    const forkEnv = (env: StmtEnv): StmtEnv => ({
      ...env,
      locals: new Map(env.locals),
      types: new Map(env.types),
      promoted: new Map(env.promoted),
      nonNull: new Set(env.nonNull),
      slots: new Map(env.slots),
    });

    const emitPendingHelpers = (
      facts: BehaviorFacts,
      writer: CodeWriter,
      scope: NameAllocator,
      env: StmtEnv
    ): StmtEnv => {
      if (!env.pending?.size) return { ...env, functions: undefined };
      const selected = new Set<string>();
      const ordered: IR.Behavior[] = [];
      const visit = (id: string) => {
        if (selected.has(id)) return;
        const behavior = behaviorsById.get(id);
        const summary = analysis.behaviors.get(id);
        if (
          behavior?.phase !== 'pure' ||
          !summary ||
          ![...summary.reads].some((read) => env.pending!.has(read))
        )
          return;
        selected.add(id);
        summary.calls.forEach(visit);
        ordered.push(behavior);
      };
      facts.calls.forEach(visit);
      const functions = new Map(
        ordered.map((behavior) => [
          behavior.binding.id,
          scope.take(`read_${behavior.binding.name}`),
        ])
      );
      const current = { ...env, functions };
      for (const behavior of ordered) {
        const localScope = scope.scope();
        const helperEnv: StmtEnv = {
          ...current,
          locals: new Map(),
          types: new Map(),
          promoted: new Map(),
          nonNull: new Set(),
        };
        const params = behavior.params.map(
          (param) =>
            `${dartType(param.type, param.source)} ${bindLocal(localScope, helperEnv, param)}`
        );
        writer.block(
          `${dartType(behavior.binding.type, behavior.binding.source)} ${functions.get(behavior.binding.id)!}(${params.join(', ')}) {`,
          () => emitStmts(behavior.body, writer, localScope, helperEnv)
        );
      }
      return current;
    };

    const enterSegment = (
      facts: BehaviorFacts,
      writer: CodeWriter,
      scope: NameAllocator,
      outer: StmtEnv,
      statements: readonly IR.Stmt[]
    ): StmtEnv => {
      const pending = new Map<string, string>();
      const discarded = new Set<string>();
      if (facts.execution.stageWrites) {
        const fields = facts.task
          ? (facts.task.segmentFields.get(statements[0]!) ?? [])
          : facts.writes;
        for (const id of fields) {
          if (!facts.reads.has(id) && !facts.publishedFields.has(id)) {
            discarded.add(id);
            continue;
          }
          const field = body.fields.find((entry) => entry.binding.id === id)!;
          const name = scope.take(`pending_${field.binding.name}`);
          pending.set(id, name);
          writer.line(`var ${name} = ${memberOf.get(id)!};`);
        }
      }
      return emitPendingHelpers(facts, writer, scope, { ...forkEnv(outer), pending, discarded });
    };

    const emitCommit = (
      statement: Extract<IR.Stmt, { kind: 'commit' }>,
      writer: CodeWriter,
      scope: NameAllocator,
      env: StmtEnv,
      taskBoundary: boolean
    ) => {
      const affected = affectedObservers(analysis.observers, statement.fields);
      const before = new Map<string, string>();
      for (const observer of affected) {
        for (const watched of observer.watched) {
          if (before.has(watched)) continue;
          const value = scope.take('beforeCommit');
          before.set(watched, value);
          writer.line(`final ${value} = ${callNullary(watched)};`);
        }
      }
      const writes = statement.fields.flatMap((id) => {
        const pending = env.pending?.get(id);
        return pending ? [`${memberOf.get(id)!} = ${pending};`] : [];
      });
      writes.forEach((line) => writer.line(line));
      if (statement.fields.some((id) => renderedFields.has(id)))
        writer.line(`${retiring ? `if (!${retiring}) ` : ''}setState(() {});`);
      const after = new Map<string, string>();
      for (const watched of before.keys()) {
        const value = scope.take('afterCommit');
        after.set(watched, value);
        writer.line(`final ${value} = ${callNullary(watched)};`);
        if (observerCache.has(watched)) writer.line(`${observerCache.get(watched)!} = ${value};`);
      }
      const notifications = affected.map((observer) => {
        const changed = scope.take('observerChanged');
        const comparison = observer.watched
          .map((watched) => {
            const type = behaviorsById.get(watched)!.binding.type;
            return `!${sameHelperFor(type)}(${before.get(watched)!}, ${after.get(watched)!})`;
          })
          .join(' || ');
        writer.line(`final ${changed} = ${comparison};`);
        return { changed, fn: observer.fn };
      });
      // Reserve observer order before effects can enqueue host reentry. The dispatcher
      // executes this queue only after the current segment delivers every effect.
      for (const notification of notifications) {
        writer.line(`if (${notification.changed}) ${callNullary(notification.fn)};`);
      }
      for (const effect of statement.effects) {
        const deliver = (current: StmtEnv) => {
          const expr = (value: IR.Expr) => emitExpr(value, current, effect.source);
          let call: string;
          if (effect.kind === 'emit') {
            const signal = body.signals.find((entry) => entry.id === effect.target)!;
            call = `widget.${eventPropName(signal.name)}?.call(${signal.type === 'unit' ? '' : expr(effect.value)})`;
          } else if (effect.effect === 'start') {
            call = `${memberOf.get(effect.fn)!}(${effect.args.map(expr).join(', ')})`;
          } else if (effect.effect === 'cancel') {
            call = `${taskGroups.get(effect.fn)!}.cancel()`;
          } else {
            reject(
              'host-lowering',
              effect.source,
              `Flutter does not implement ${effect.cap}.${effect.op}.`,
              [body.id]
            );
          }
          writer.line(`${dispatcher}.effect(() { ${call}; });`);
        };
        if (!effect.guard) {
          deliver(env);
          continue;
        }
        const slot = env.slots.get(effect.guard);
        if (!slot?.name)
          reject('ir-shape', effect.source, 'Committed effect has no Flutter operand slot.', [
            body.id,
            effect.guard,
          ]);
        const snapshot = scope.take('effectSnapshot');
        const prepared = slot.operands.length ? scope.take('preparedEffect') : '';
        writer.line(`final ${snapshot} = ${slot.name};`);
        writer.line(`${slot.name} = null;`);
        const pattern = prepared
          ? `final ${dartRecord(slot.operands.map((type) => dartType(type, effect.source, true)))} ${prepared}`
          : '()';
        writer.block(`if (${snapshot} case ${pattern}) {`, () =>
          deliver({ ...env, prepared: new Map([[effect.guard!, prepared]]) })
        );
      }
      if (taskBoundary && statement.effects.length)
        writer.line(`${dispatcher}.checkpoint<void>();`);
    };

    const awaitOperation = (
      statement: Extract<IR.Stmt, { kind: 'await' }>,
      env: StmtEnv
    ): string => {
      const external = ir.externs.find((entry) => entry.binding.id === statement.extern)!;
      const args = statement.args.map((value) => emitExpr(value, env, statement.source));
      if (external.intrinsic !== 'delay')
        return `${externNames.get(statement.extern)!}(${args.join(', ')})`;
      const delay = `${useSupport('protoDelay')}(${args[0] ?? '0.0'})`;
      if (external.binding.type === 'unit') return `${delay}.map<void>((_) {})`;
      const schema = dataTypeOf(external.binding.type) as Extract<IR.DataType, { kind: 'tagged' }>;
      const ok = schema.cases.find((entry) => entry.tag === 'ok')!;
      const err = schema.cases.find((entry) => entry.tag === 'err')!;
      return `${delay}.map<${dartType(external.binding.type, statement.source)}>((time) => time == null ? ${variantClassOf(external.binding.type, 'err', statement.source)}(${dartType(err.payload, statement.source)}(error: 'invalid-duration')) : ${variantClassOf(external.binding.type, 'ok', statement.source)}(${dartType(ok.payload, statement.source)}(value: time)))`;
    };

    const emitStmts = (
      statements: readonly IR.Stmt[],
      writer: CodeWriter,
      scope: NameAllocator,
      env: StmtEnv,
      task?: TaskEmission
    ): void => {
      // Fresh segments may enumerate the same storage in a different order.
      // A continuation always accepts fields in its declaration's binding-ID order.
      const joinFields = new Map<string, readonly string[]>();
      type FlowContext = { env: StmtEnv; scope: NameAllocator };
      emitFlow<FlowContext, string>(
        statements,
        { env, scope },
        {
          scope: (statement, { env: current, scope: localScope }, emitBody) => {
            const referenced = exitedScopes.has(statement.label);
            const label = localScope.take('helperExit');
            const inner = {
              ...forkEnv(current),
              exits: new Map([...current.exits, [statement.label, label]]),
            };
            let terminal = false;
            writer.block(referenced ? `${label}: {` : '{', () => {
              terminal = emitBody(statement.body, { env: inner, scope: localScope.scope() });
            });
            return terminal && !referenced;
          },
          leaf: (statement, { env: current, scope: localScope }) => {
            const expr = (value: IR.Expr) => emitExpr(value, current, statement.source);
            if (statement.kind === 'let') {
              const value = expr(statement.value);
              const name = usedBindings.has(statement.binding.id)
                ? bindLocal(localScope, current, statement.binding)
                : '_';
              writer.line(name === '_' ? `{ final _ = ${value}; }` : `final ${name} = ${value};`);
            } else if (statement.kind === 'return') {
              if (task) {
                writer.line(
                  `${task.invocation}.complete(${statement.value ? emitExpr(statement.value, current, body.source) : ''});`
                );
                writer.line('return;');
              } else
                writer.line(
                  statement.value
                    ? `return ${emitExpr(statement.value, current, body.source)};`
                    : 'return;'
                );
            } else if (statement.kind === 'effect-slot') {
              const name = usedBindings.has(statement.id)
                ? localScope.take(statement.name)
                : undefined;
              current.slots.set(statement.id, { name, operands: statement.operands });
              if (name)
                writer.line(
                  `${dartRecord(statement.operands.map((type) => dartType(type, statement.source, true)))}? ${name};`
                );
            } else if (statement.kind === 'prepare') {
              const slot = current.slots.get(statement.slot);
              if (!slot)
                reject(
                  'ir-shape',
                  statement.source,
                  'Prepared effect has no Flutter operand slot.',
                  [body.id, statement.slot]
                );
              const values = statement.values.map(expr);
              if (slot.name) writer.line(`${slot.name} = ${dartRecord(values)};`);
              else values.forEach((value) => writer.line(`{ final _ = ${value}; }`));
            } else if (statement.kind === 'exit') {
              const label = current.exits.get(statement.label);
              if (!label)
                reject(
                  'ir-shape',
                  statement.source,
                  'Flutter exit has no enclosing helper scope.',
                  [body.id, statement.label]
                );
              writer.line(`break ${label};`);
            } else if (statement.kind === 'set') {
              writer.line(
                current.discarded?.has(statement.target)
                  ? `{ final _ = ${expr(statement.value)}; }`
                  : `${current.pending?.get(statement.target) ?? memberOf.get(statement.target)!} = ${expr(statement.value)};`
              );
            } else if (statement.kind === 'commit') {
              emitCommit(statement, writer, localScope, current, Boolean(task));
            } else if (statement.kind === 'fail') {
              writer.line(
                `throw const ${useSupport('ProtoActionFailure')}(${dartString(statement.reason)});`
              );
            } else {
              reject(
                'ir-shape',
                statement.source,
                `Unresolved ${statement.kind} in Flutter behavior.`,
                [body.id]
              );
            }
          },
          branch: (statement, { env: current, scope: localScope }, split, _join, arm) => {
            const expr = (value: IR.Expr) => emitExpr(value, current, statement.source);
            if (statement.kind === 'if') {
              const check = presenceTagTest(statement.test, current);
              const thenEnv = forkEnv(
                check?.isPresent ? withNonNull(current, check.value) : current
              );
              const elseEnv = forkEnv(
                check && !check.isPresent ? withNonNull(current, check.value) : current
              );
              let left = false,
                right = false;
              emitIf(
                writer,
                expr(statement.test),
                () => {
                  left = arm(statement.then, { env: thenEnv, scope: localScope.scope() });
                },
                statement.else.length || split
                  ? () => {
                      right = arm(statement.else, { env: elseEnv, scope: localScope.scope() });
                    }
                  : undefined
              );
              return left && right;
            }
            const subject =
              statement.value.kind === 'ref' ? expr(statement.value) : localScope.take('matched');
            if (statement.value.kind !== 'ref')
              writer.line(`final ${subject} = ${expr(statement.value)};`);
            if (statement.mode === 'presence') {
              const present = statement.cases.find((entry) => entry.tag === 'present');
              const omitted = statement.cases.find((entry) => entry.tag === 'omitted');
              let left = false,
                right = false;
              emitIf(
                writer,
                `${subject} != null`,
                () => {
                  const armScope = localScope.scope();
                  const armEnv = forkEnv(withNonNull(current, statement.value));
                  if (present?.binding && usedBindings.has(present.binding.id))
                    writer.line(
                      `final ${bindLocal(armScope, armEnv, present.binding)} = ${subject};`
                    );
                  left = arm(present?.body ?? [], { env: armEnv, scope: armScope });
                },
                () => {
                  right = arm(omitted?.body ?? [], {
                    env: forkEnv(current),
                    scope: localScope.scope(),
                  });
                }
              );
              return left && right;
            } else {
              const type = inferType(statement.value, current)!;
              const schema = dataTypeOf(type) as Extract<IR.DataType, { kind: 'tagged' }>;
              const payloadField = schema.discriminant === 'payload' ? 'data' : 'payload';
              let allTerminate = true;
              writer.block(`switch (${subject}) {`, () => {
                for (const variant of schema.cases) {
                  const selected = statement.cases.find((entry) => entry.tag === variant.tag);
                  writer
                    .line(`case ${variantClassOf(type, variant.tag, statement.source)}():`)
                    .indent(() => {
                      const armScope = localScope.scope();
                      const armEnv = forkEnv(current);
                      if (statement.value.kind === 'ref')
                        armEnv.promoted.set(statement.value.id, variant.tag);
                      if (selected?.binding && usedBindings.has(selected.binding.id)) {
                        const value =
                          selected.binding.type === variant.payload
                            ? `${subject}.${payloadField}`
                            : subject;
                        writer.line(
                          `final ${bindLocal(armScope, armEnv, selected.binding)} = ${value};`
                        );
                      }
                      if (!arm(selected?.body ?? [], { env: armEnv, scope: armScope })) {
                        allTerminate = false;
                        writer.line('break;');
                      }
                    });
                }
              });
              return allTerminate;
            }
          },
          ...(task
            ? {
                task: {
                  plan: task.plan,
                  join: (_continuation, { env: current, scope: localScope }, _outer, emitBody) => {
                    const name = localScope.take('continueTask');
                    const joinScope = localScope.scope();
                    const pending = new Map<string, string>();
                    const fields = [...(current.pending?.keys() ?? [])];
                    joinFields.set(name, fields);
                    const params = fields.map((id) => {
                      const name = joinScope.take(
                        `pending_${body.fields.find((field) => field.binding.id === id)!.binding.name}`
                      );
                      pending.set(id, name);
                      return `${dartType(typeOfId.get(id)!, body.source)} ${name}`;
                    });
                    writer.block(`void ${name}(${params.join(', ')}) {`, () => {
                      const joinEnv = emitPendingHelpers(task.facts, writer, joinScope, {
                        ...forkEnv(current),
                        pending,
                      });
                      emitBody({ env: joinEnv, scope: joinScope });
                    });
                    return name;
                  },
                  finish: ({ env: current }, name) => {
                    if (name) {
                      const fields = joinFields.get(name);
                      if (!fields)
                        reject(
                          'ir-shape',
                          body.source,
                          'Flutter continuation has no parameter layout.',
                          [body.id, name]
                        );
                      writer.line(
                        `${name}(${fields.map((id) => current.pending?.get(id) ?? memberOf.get(id)!).join(', ')});`
                      );
                    } else writer.line(`${task.invocation}.complete();`);
                    writer.line('return;');
                  },
                  suspend: (
                    statement,
                    continuation,
                    { env: current, scope: localScope },
                    _join,
                    resume
                  ) => {
                    const out = writer;
                    const operation = awaitOperation(statement, current);
                    const nextScope = localScope.scope();
                    const nextEnv = forkEnv(current);
                    const value = statement.binding
                      ? bindLocal(nextScope, nextEnv, statement.binding)
                      : '_';
                    const external = ir.externs.find(
                      (entry) => entry.binding.id === statement.extern
                    )!;
                    out.block(
                      `${task.invocation}.wait<${dartType(external.binding.type, statement.source)}>(() => ${operation}, (${value}) {`,
                      () => {
                        if (statement.binding && listKindOf(statement.binding.type)) {
                          const snapshot = nextScope.take(`${value}Snapshot`);
                          out.line(
                            `final ${snapshot} = ${snapshotList(value, statement.binding.type)};`
                          );
                          nextEnv.locals.set(statement.binding.id, snapshot);
                        }
                        resume({
                          env: enterSegment(task.facts, out, nextScope, nextEnv, continuation.body),
                          scope: nextScope,
                        });
                      },
                      '});'
                    );
                    writer.line('return;');
                  },
                },
              }
            : {}),
        }
      );
    };

    // Lower view nodes and native controls (`TextField`, `Image.network`, `TokenStyle`, `ValueKey`).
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
      if (node.tabIndex !== undefined) {
        reject('host-lowering', node.source, 'Focus tabIndex is not supported on Flutter.', [
          body.id,
        ]);
      }
      if (node.tag === 'native-control') {
        if (textCap && textCtrl) {
          const disabled = capInput(textCap, 'disabled');
          const placeholder = capInput(textCap, 'placeholder');
          const maxLength = capInput(textCap, 'maxLength');
          return `TextField(${namedArgs({
            controller: textCtrl,
            maxLines: textCap.mode === 'multiline' ? 'null' : '1',
            enabled: disabled && `!(${disabled})`,
            readOnly: capInput(textCap, 'readOnly'),
            maxLength: maxLength && `(${maxLength}).toInt()`,
            decoration: placeholder && `InputDecoration(hintText: ${placeholder})`,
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
        reject('host-lowering', node.source, 'Flutter has no widget for this native control.', [
          body.id,
        ]);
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
          ['move', 'onHover'],
        ],
        pointerHandler
      );
      if (listenerArgs) tree = wrapWidget('Listener', listenerArgs, tree);
      if (mouseArgs) tree = wrapWidget('MouseRegion', mouseArgs, tree);
      if (hasViewEpoch)
        tree = `${useSupport('ProtoViewEpoch')}(key: ${viewKey}, onMounted: ${beginView}, onUnmounted: ${endView}${globalPointer ? `, onDetached: ${detachInputs}` : ''}, child: ${tree})`;

      for (const cap of body.capabilities) {
        const input = (name: string) => capInput(cap, name);
        switch (cap.kind) {
          case 'scroll':
            tree = wrapWidget(
              'SingleChildScrollView',
              `scrollDirection: Axis.${cap.mode === 'horizontal' ? 'horizontal' : 'vertical'}`,
              tree
            );
            break;
          case 'presence':
            tree = wrapWidget(
              useSupport('ProtoPresenceTransition'),
              `present: ${input('present') ?? 'true'}, milliseconds: ${input('duration') ?? '0.0'}`,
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
        }
      }

      const keyDown = connections.filter((conn) => conn.event === 'key.down');
      const keyUp = connections.filter((conn) => conn.event === 'key.up');
      if (focusCap || keyDown.length || keyUp.length) {
        const focusDisabled = capInput(focusCap, 'disabled');
        const onKeyEvent =
          keyDown.length || keyUp.length
            ? `(_, e) { ${keyDown.length ? `if (e is KeyDownEvent || e is KeyRepeatEvent) { ${invokeAll(keyDown)} } ` : ''}${keyUp.length ? `if (e is KeyUpEvent) { ${invokeAll(keyUp)} } ` : ''}return KeyEventResult.ignored; }`
            : undefined;
        tree = wrapWidget(
          'Focus',
          namedArgs({
            canRequestFocus: focusDisabled && `!(${focusDisabled})`,
            focusNode: focusNode || undefined,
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
    const ctorInitializers: string[] = [];
    const fieldDecls: string[] = [];
    for (const prop of body.props) {
      checkDartName(prop.name, WIDGET_MEMBERS, 'Reserved Widget member.', prop.source, [prop.id]);
      widgetFields.add(prop.name);
      const parameter = listKindOf(prop.type)
        ? `${dartType(prop.type, prop.source)} ${prop.name}`
        : `this.${prop.name}`;
      ctorParams.push(
        dataTypeOf(prop.type)?.kind === 'presence'
          ? parameter
          : prop.default
            ? `${parameter} = ${dartLiteral(prop.default)}`
            : `required ${parameter}`
      );
      if (listKindOf(prop.type))
        ctorInitializers.push(`${prop.name} = ${snapshotList(prop.name, prop.type)}`);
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
    componentWriter.w`class ${body.name} extends StatefulWidget {\n  ${ctorInitializers.length ? '' : 'const '}${body.name}({${ctorParams.join(', ')}})${ctorInitializers.length ? ` : ${ctorInitializers.join(', ')}` : ''};${fieldDecls.length ? `\n${fieldDecls.join('\n')}` : ''}\n  @override State<${body.name}> createState() => ${stateCls}();\n}`.blank();

    // Emit State class with supported lifecycle hooks, behaviors, and build().
    const hasHandle = body.projections.length + body.actions.length > 0 || Boolean(focusCommand);
    componentWriter
      .block(`class ${stateCls} extends State<${body.name}> {`, () => {
        const line = (text: string) => componentWriter.line(text);
        const initLines: string[] = [];
        const nativeInitLines: string[] = [];
        const depLines: string[] = [];
        const updateLines: string[] = [];
        const nativeUpdateLines: string[] = [];
        const disposeLines: string[] = [];
        // Keep the cleanup operations concrete; one failed host delivery cannot skip
        // a later operation or the host's terminal State disposal.
        const emitCleanup = (operations: readonly string[]) => {
          for (const operation of operations) {
            componentWriter.block('try {', () => line(operation));
            componentWriter.block('catch (error, stack) {', () =>
              line(
                "errors.add(FlutterErrorDetails(exception: error, stack: stack, library: 'proto_ui'));"
              )
            );
          }
        };
        const reportCleanup = () =>
          componentWriter.block('for (final error in errors) {', () =>
            line('FlutterError.reportError(error);')
          );

        if (dispatcher) {
          line(
            `late final ${useSupport('ProtoActionDispatcher')} ${dispatcher} = ProtoActionDispatcher(() => mounted);`
          );
        }
        if (retiring) {
          line(`bool ${retiring} = false;`);
          disposeLines.push(`${retiring} = true;`);
        }
        if (globalPointer) {
          line(`late int ${globalViewId};`);
          line(`bool ${globalAttached} = false;`);
          depLines.push(`${globalViewId} = View.of(context).viewId;`);
          disposeLines.push(`${detachInputs}();`);
        }
        for (const task of reachedTasks) {
          const resultType = dartType(behaviorsById.get(task.fn)!.binding.type, task.source);
          line(
            `late final ${useSupport('OwnedTaskGroup')}<${resultType}> ${taskGroups.get(task.fn)!} = OwnedTaskGroup(${dispatcher}, TaskPolicy.${task.policy}${task.lifetime === 'view' ? ', ownerActive: false' : ''});`
          );
          disposeLines.push(`${taskGroups.get(task.fn)!}.dispose();`);
        }
        if (observersReady) {
          line(`bool ${observersReady} = false;`);
          for (const [id, name] of observerCache) {
            line(`late ${dartType(behaviorsById.get(id)!.binding.type, body.source)} ${name};`);
          }
        }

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
          nativeInitLines.push(sync);
          nativeUpdateLines.push(sync);
        }
        if (textCtrl) {
          const val = capInput(textCap, 'value');
          const defVal = capInput(textCap, 'defaultValue');
          const initialText = val && defVal ? `${val} ?? ${defVal}` : (val ?? defVal ?? "''");
          line(`late final TextEditingController ${textCtrl};`);
          nativeInitLines.push(`${textCtrl} = TextEditingController(text: ${initialText});`);
          if (val) {
            nativeUpdateLines.push(
              `final nextText = ${val}; if (nextText != null && ${textCtrl}.text != nextText) ${textCtrl}.text = nextText;`
            );
          }
          disposeLines.push(`${textCtrl}.dispose();`);
        }
        if (focusNode) {
          line(`final FocusNode ${focusNode} = FocusNode();`);
          if (syncFocus) {
            nativeInitLines.push(`FocusManager.instance.addListener(${syncFocus});`);
            nativeInitLines.push(
              `FocusManager.instance.addHighlightModeListener(${highlightChanged});`
            );
            disposeLines.push(`FocusManager.instance.removeListener(${syncFocus});`);
            disposeLines.push(
              `FocusManager.instance.removeHighlightModeListener(${highlightChanged});`
            );
          }
          disposeLines.push(`${focusNode}.dispose();`);
        }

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
          const isFinal = !analysis.writtenFields.has(field.binding.id);
          line(
            `late ${isFinal ? 'final ' : ''}${dartType(field.binding.type, field.binding.source)} ${m};`
          );
          initLines.push(`${m} = ${callNullary(field.init)};`);
        }
        // Capability inputs may read any initialized Context or state dependency.
        // Native resource construction follows that existing semantic order.
        initLines.push(...nativeInitLines);
        if (hasViewEpoch) {
          line(`final GlobalKey ${viewKey} = GlobalKey();`);
          line(`bool ${viewMounted} = false;`);
          disposeLines.push(`${endView}(errors);`);
        }
        if (dispatcher) disposeLines.push(`${dispatcher}.dispose();`);
        for (const pair of dynamicControlled) {
          const prop = body.props.find((entry) => entry.id === pair.prop)!;
          updateLines.push(
            `if (widget.${prop.name} != null && !${sameHelperFor(prop.type)}(widget.${prop.name}, oldWidget.${prop.name})) ${memberOf.get(pair.local)!} = widget.${prop.name}!;`
          );
        }
        updateLines.push(...nativeUpdateLines);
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
        if (updateObservers) {
          depLines.push(`${updateObservers}();`);
          updateLines.push(`${updateObservers}();`);
        }
        if (createdFlag) {
          const calls = body.created.map((fnId) => `${callNullary(fnId)};`).join(' ');
          depLines.push(
            `if (!${createdFlag}) { ${createdFlag} = true; WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) { ${calls} } }); }`
          );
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
              if (superAtEnd) {
                line('final errors = <FlutterErrorDetails>[];');
                emitCleanup([...lines, superCall]);
                reportCleanup();
              } else {
                line(superCall);
                lines.forEach(line);
              }
            });
        }

        if (hasViewEpoch) {
          componentWriter.blank().block(`void ${beginView}() {`, () => {
            line(`if (!mounted${retiring ? ` || ${retiring}` : ''}) return;`);
            if (globalPointer)
              componentWriter.block(`if (!${globalAttached}) {`, () => {
                line(`${globalAttached} = true;`);
                line(`GestureBinding.instance.pointerRouter.addGlobalRoute(${globalPointer});`);
              });
            line(`if (${viewMounted}) return;`);
            line(`${viewMounted} = true;`);
            viewTasks.forEach((task) => line(`${taskGroups.get(task.fn)!}.beginView();`));
          });
          componentWriter
            .blank()
            .block(`void ${endView}([List<FlutterErrorDetails>? parentErrors]) {`, () => {
              line(`if (!${viewMounted}) return;`);
              line(`${viewMounted} = false;`);
              line('final errors = parentErrors ?? <FlutterErrorDetails>[];');
              emitCleanup([
                ...(globalPointer ? [`${detachInputs}();`] : []),
                ...viewTasks.map((task) => `${taskGroups.get(task.fn)!}.endView();`),
                ...(body.unmounted ?? []).map((fnId) => `${callNullary(fnId)};`),
              ]);
              componentWriter.block('if (parentErrors == null) {', reportCleanup);
            });
        }

        if (globalPointer) {
          componentWriter.blank().block(`void ${detachInputs}() {`, () => {
            line(`if (!${globalAttached}) return;`);
            line(`${globalAttached} = false;`);
            line(`GestureBinding.instance.pointerRouter.removeGlobalRoute(${globalPointer});`);
          });
          componentWriter.blank().block(`void ${globalPointer}(PointerEvent event) {`, () => {
            line(
              `if (!mounted || ${retiring ? `${retiring} || ` : ''}!${globalAttached} || event.viewId != ${globalViewId}) return;`
            );
            for (const [event, type] of [
              ['pointer.down', 'event is PointerDownEvent'],
              ['pointer.move', 'event is PointerMoveEvent || event is PointerHoverEvent'],
              ['pointer.up', 'event is PointerUpEvent'],
              ['pointer.cancel', 'event is PointerCancelEvent'],
            ]) {
              const selected = globalConnections.filter((connection) => connection.event === event);
              if (!selected.length) continue;
              componentWriter.block(`if (${type}) {`, () => {
                for (const connection of selected) {
                  const argument = connection.payload
                    ? `${dartType(connection.payload, connection.source)}(pointerType: ${useSupport('protoPointerType')}(event.kind), pointerButtons: event.buttons == 0 ? 'none' : 'active')`
                    : '';
                  line(`${memberOf.get(connection.fn)!}(${argument});`);
                }
              });
            }
          });
        }

        if (focusCap && syncFocus) {
          const publisher = focusCap.meta!.publish as string;
          componentWriter.blank().block(`void ${syncFocus}() {`, () => {
            line('if (!mounted) return;');
            line(`final focused = ${focusNode}.hasPrimaryFocus;`);
            line(
              `${memberOf.get(publisher)!}(focused, focused && FocusManager.instance.highlightMode == FocusHighlightMode.traditional);`
            );
          });
          componentWriter.line(`void ${highlightChanged}(FocusHighlightMode _) => ${syncFocus}();`);
        }

        if (updateObservers) {
          componentWriter.blank().block(`void ${updateObservers}() {`, () => {
            componentWriter.block(`if (!${observersReady}) {`, () => {
              for (const [id, name] of observerCache) line(`${name} = ${callNullary(id)};`);
              line(`${observersReady} = true;`);
              line('return;');
            });
            componentWriter.block(
              `${dispatcher}.run<void>(() {`,
              () => {
                const next = new Map<string, string>();
                for (const id of observerCache.keys()) {
                  const local = `next${next.size}`;
                  next.set(id, local);
                  line(`final ${local} = ${callNullary(id)};`);
                }
                inputObservers.forEach((observer, index) => {
                  const tests = observer.watched
                    .map(
                      (id) =>
                        `!${sameHelperFor(behaviorsById.get(id)!.binding.type)}(${observerCache.get(id)!}, ${next.get(id)!})`
                    )
                    .join(' || ');
                  line(`final changed${index} = ${tests};`);
                });
                for (const [id, name] of observerCache) line(`${name} = ${next.get(id)!};`);
                inputObservers.forEach((observer, index) => {
                  line(`if (changed${index}) ${callNullary(observer.fn)};`);
                });
              },
              '});'
            );
          });
        }

        for (const fn of body.behaviors) {
          if (!analysis.reachedBehaviors.has(fn.binding.id)) continue;
          const scope = new NameAllocator([
            ...fnReserved,
            ...memberOf.values(),
            ...taskGroups.values(),
            ...observerCache.values(),
            dispatcher,
          ]);
          const locals = new Map<string, string>();
          const types = new Map<string, IR.ValueType>();
          const params: string[] = [];
          for (const param of fn.params) {
            const local = scope.take(param.name);
            locals.set(param.id, local);
            types.set(param.id, param.type);
            params.push(`${dartType(param.type, param.source)} ${local}`);
          }
          const retType = dartType(fn.binding.type, fn.binding.source);
          const resultType =
            fn.phase === 'action' && dispatcher
              ? `${useSupport('ProtoActionDispatch')}<${retType}>`
              : fn.phase === 'task'
                ? `${useSupport('ProtoTaskInvocation')}<${retType}>`
                : retType;
          componentWriter
            .blank()
            .block(`${resultType} ${memberOf.get(fn.binding.id)!}(${params.join(', ')}) {`, () => {
              if (fn.phase === 'action' || fn.phase === 'task') {
                for (const param of fn.params) {
                  if (!listKindOf(param.type)) continue;
                  const current = locals.get(param.id)!;
                  const snapshot = scope.take(`${current}Snapshot`);
                  line(`final ${snapshot} = ${snapshotList(current, param.type)};`);
                  locals.set(param.id, snapshot);
                }
              }
              const env: StmtEnv = {
                locals,
                types,
                promoted: new Map(),
                nonNull: new Set(),
                slots: new Map(),
                exits: new Map(),
              };
              const facts = analysis.behaviors.get(fn.binding.id)!;
              if (fn.phase === 'action' && dispatcher) {
                componentWriter.block(
                  `return ${dispatcher}.run<${retType}>(() {`,
                  () => {
                    emitStmts(
                      fn.body,
                      componentWriter,
                      scope,
                      enterSegment(facts, componentWriter, scope, env, fn.body)
                    );
                  },
                  '});'
                );
              } else if (fn.phase === 'task') {
                const invocation = scope.take('task');
                componentWriter.block(
                  `return ${taskGroups.get(fn.binding.id)!}.start((${invocation}) {`,
                  () => {
                    emitStmts(
                      fn.body,
                      componentWriter,
                      scope,
                      enterSegment(facts, componentWriter, scope, env, fn.body),
                      { invocation, facts, plan: facts.task! }
                    );
                  },
                  '});'
                );
              } else {
                emitStmts(fn.body, componentWriter, scope, env);
              }
            });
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
      const actionGuard = retiring
        ? `if (!_state.mounted || _state.${retiring}) throw StateError('Disposed.');`
        : guard;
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
              `${useSupport('ProtoActionDispatch')}<${dartType(fn.binding.type, fn.binding.source)}> ${act.name}(${sig}) { ${actionGuard} return _state.${memberOf.get(act.fn)!}(${args}); }`
            );
          }
          if (focusCommand) {
            checkHandle(focusCommand, body.id);
            const disabled = capInput(focusCap, 'disabled');
            componentWriter.block(`void ${focusCommand}({bool preventScroll = false}) {`, () => {
              componentWriter.line(actionGuard);
              if (disabled) componentWriter.line(`if (_state.${disabled}) return;`);
              componentWriter.line(`_state.${focusNode}.requestFocus();`);
              if (syncFocus) componentWriter.line(`_state.${syncFocus}();`);
            });
          }
        })
        .blank();
    }
  }

  // Assemble minimal Dart library header and emitted sections.
  const out = new CodeWriter();
  if (emitsUnionCasts)
    out
      .line('// Preserve explicit union casts; Dart can narrow some branches more than the IR.')
      .line('// ignore_for_file: unnecessary_cast')
      .blank();
  out.line(
    needMaterial
      ? "import 'package:flutter/material.dart';"
      : "import 'package:flutter/widgets.dart';"
  );
  if (needServices) out.line("import 'package:flutter/services.dart';");
  if (needGestures) out.line("import 'package:flutter/gestures.dart';");
  if (needSupport) out.line(`import ${dartString(options.support ?? 'proto_support.dart')};`);
  for (const [path, prefix] of externImports) out.line(`import ${dartString(path)} as ${prefix};`);
  out.blank();
  for (const section of [dataWriter, contextWriter, componentWriter]) {
    const text = section.toString().trimEnd();
    if (text) out.raw(text).blank();
  }
  return `${out.toString().trimEnd()}\n`;
}
