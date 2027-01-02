/**
 * Setup-time `def.*` authoring API handlers decomposed by capability family.
 */
import { OVERLAY_LAYOUT_INPUTS } from '../ir/overlay-layout.ts';
import ts from 'typescript';
import { internOptional } from './types-and-decls.ts';
import {
  AUTHORING_HIT_PARTICIPATION_MODES,
  AUTHORING_MOTION_INPUTS,
  motionInputError,
  AUTHORING_PROP_EMPTY_MODES,
  type AuthoringPropEmptyMode,
  numberConstraintViolation,
  numberListConstraintViolation,
  validateNumberConstraintsSpec,
  validateNumberListConstraintsSpec,
  type NumberConstraints,
  type NumberListConstraints,
} from '@proto.ui/core/internal';
import {
  CAPABILITY_REGISTRY,
  materialError,
  overlayLayoutIssue,
  PREFERENCE_KEYS,
  PRESENCE_CASES,
  presencePathIssue,
} from '../capabilities.ts';
import { defineCallbacks } from './callbacks.ts';
import { focusScopeViewHandle, overlayViewHandle } from './capabilities.ts';
import { DIAGNOSTIC_CODES } from '../diagnostic-catalog.ts';
import { scrollFacts, INPUT_EVENTS, inputFields, lookupDataType } from '../ir.ts';
import type * as IR from '../ir.ts';
import {
  DEF_FNS,
  DEF_NS,
  NATIVE_CAPS,
  ROVING_MOVES,
  bindCallArguments,
  fail,
  init,
  literal,
  paramsOf,
  pick,
  reads,
  rejectAnatomy,
  rejectSource,
  type CapabilityEntry,
  type CompBuilder,
  type Made,
  type ProducerHost,
} from './context.ts';

/** Declared payload tuple arity from the ActionHandle<A, R> type at a use site. */
function actionPayloadArity(host: ProducerHost, expr: ts.Expression): number | undefined {
  const type = host.typeOf(expr),
    signature = host.checker
      .getPropertiesOfType(type)
      .find((property) => String(property.escapedName).startsWith('__@inputType@')),
    signatureType =
      signature &&
      host.checker.getTypeOfSymbolAtLocation(signature, signature.valueDeclaration ?? expr),
    payload = signatureType?.getCallSignatures()[0]?.getReturnType();
  return payload && host.checker.isTupleType(payload)
    ? host.checker.getTypeArguments(payload as ts.TypeReference).length
    : undefined;
}

function defBehavior(
  host: ProducerHost,
  comp: CompBuilder,
  path: 'derive' | 'action' | 'task',
  a: unknown[],
  site: ts.CallExpression
): object {
  const derived = path === 'derive',
    task = path === 'task',
    name = host.declName(a[0], site.arguments[0] ?? site, path);
  if (task)
    host.setupOptions(a[1], ['policy', 'lifetime'], site.arguments[1] ?? site, 'task', false);
  const option = (key: 'policy' | 'lifetime') =>
      task ? host.dataOf(pick(a[1], key), `The task ${key}`, host.at(a[1], key, site)) : undefined,
    policy = option('policy'),
    lifetime = option('lifetime');
  if (task && (typeof policy !== 'string' || !['latest', 'serial', 'parallel'].includes(policy)))
    fail(
      'producer/task-policy',
      host.at(a[1], 'policy', site),
      'The task needs a declared latest, serial or parallel policy.'
    );
  if (task && lifetime !== undefined && lifetime !== 'view' && lifetime !== 'instance')
    fail(
      'producer/task-lifetime',
      host.at(a[1], 'lifetime', site),
      'The task lifetime is view or instance.'
    );
  const fnMsg = `${path} needs ${task ? 'a ' : ''}function.`;
  const fn =
    host.fnOf(a[task ? 2 : 1], site, `producer/${path}`, fnMsg) ??
    fail(`producer/${path}`, site, fnMsg);
  const t0 = path === 'action' && site.typeArguments?.[0];
  const defaulted = new Set<ts.TypeNode>();
  if (t0 && ts.isTupleTypeNode(t0)) {
    // The action context occupies the first runtime argument. Bind the remaining
    // tuple to actual parameters before deciding which omissions reach the body.
    bindCallArguments(
      paramsOf(fn.decl),
      [undefined, ...t0.elements],
      (parameter, element) => {
        if (element && parameter.initializer) defaulted.add(element);
      },
      () => {}
    );
  }
  const argTypes =
    t0 && ts.isTupleTypeNode(t0)
      ? t0.elements.map((el) => {
          const optional = ts.isNamedTupleMember(el)
            ? !!el.questionToken
            : ts.isOptionalTypeNode(el);
          const node = ts.isNamedTupleMember(el) || ts.isOptionalTypeNode(el) ? el.type : el;
          const type = host.lowerType(host.checker.getTypeFromTypeNode(node), el);
          if (!optional || defaulted.has(el)) return type;
          return internOptional(host, type, host.spanOf(el));
        })
      : undefined;
  const rt = derived
    ? host.lowerTypeArg(site, 0, () => host.returnType(fn.decl))
    : task
      ? 'unit'
      : host.lowerTypeArg(site, 1, () => host.returnType(fn.decl));
  const id = comp.nextId(`${derived ? 'drv' : task ? 'tsk' : 'act'}_${name}`);
  comp.behaviors.push(
    host.lowerBehavior(comp, id, name, derived ? 'pure' : task ? 'task' : 'action', fn.decl, rt, {
      argTypes,
      entry: path === 'action',
      ...fn,
      ctxSyms: host.callbackContext(fn.decl),
    })
  );
  if (task)
    comp.tasks.push({
      fn: id,
      policy: policy as IR.TaskIR['policy'],
      ...(lifetime === 'view' ? { lifetime: 'view' as const } : {}),
      source: host.spanOf(site),
    });
  if (derived)
    return host.handle({ kind: 'derived', id, type: rt, ...host.literalsOf(site, fn.decl) });
  return host.handle({
    kind: task ? 'task' : 'action',
    id,
    ...(argTypes ? { payload: argTypes } : {}),
  });
}

function defObserve(
  host: ProducerHost,
  comp: CompBuilder,
  a: unknown[],
  site: ts.CallExpression
): void {
  const act = host.asHandle(a[1]);
  if (act.kind !== 'action') fail('producer/observe', site, 'observe needs action.');
  const actFn = comp.behaviors.find((b) => b.binding.id === act.id),
    items = Array.isArray(a[0]) ? a[0] : [a[0]];
  if (actFn && actFn.params.length > 0)
    fail('producer/observe', site, 'observe action takes no arguments.');
  if (!items.length) fail('producer/observe', site, 'observe needs at least one target.');
  const arg = site.arguments[0],
    argAt = (i: number) =>
      (arg && ts.isArrayLiteralExpression(arg) ? arg.elements[i] : arg) ?? site;
  comp.observers.push({
    watched: items.map((x, i) => host.readOf(comp, `obs_${i}`, host.asHandle(x), 'text', argAt(i))),
    fn: act.id,
    source: host.spanOf(site),
  });
}

function defRule(
  host: ProducerHost,
  comp: CompBuilder,
  a: unknown[],
  site: ts.CallExpression
): void {
  const r = a[0],
    rAt = host.run.objNode(r) ?? site,
    style = pick(r, 'style'),
    mv = pick(r, 'material'),
    sAt = init(host.at(r, 'style', site)),
    mAt = init(host.at(r, 'material', site));
  host.setupOptions(r, ['when', 'style', 'material', 'target'], rAt, 'rule', false);
  const target = comp.decorations?.get(pick(r, 'target'));
  if (Object.hasOwn(r as object, 'target') && (!target || style === undefined))
    rejectSource(
      DIAGNOSTIC_CODES.ruleTarget,
      'rule',
      rAt,
      'A style rule needs a target declared by its owner.'
    );
  const condition = host.asHandle(pick(r, 'when'));
  if (style !== undefined && mv !== undefined)
    rejectSource(
      DIAGNOSTIC_CODES.ruleTarget,
      'rule',
      rAt,
      'A rule must declare either style or material.'
    );
  let candidate: IR.MaterialCandidate | undefined;
  if (mv !== undefined) {
    if (!comp.capabilities.some((c) => c.kind === 'material'))
      rejectSource(
        DIAGNOSTIC_CODES.materialSlot,
        'material-slot',
        site,
        'Material rules require def.view.material().'
      );
    candidate = host.dataOf(mv, 'Material candidate', mAt) as IR.MaterialCandidate;
    const why = materialError('candidate', candidate);
    if (why) rejectSource(DIAGNOSTIC_CODES.materialCandidate, 'material-candidate', mAt, `${why}.`);
  } else if (style === undefined)
    rejectSource(
      DIAGNOSTIC_CODES.materialCandidate,
      'material-candidate',
      rAt,
      'A rule needs a style or a material candidate.'
    );
  let wid: string;
  if (style !== undefined && condition.kind === 'state' && condition.type === 'bool') {
    wid = host.readOf(comp, 'rule_when', condition, 'bool', init(host.at(r, 'when', site)));
  } else {
    const whenFn =
      host.optFn(r, 'when', site) ?? fail('producer/rule', rAt, 'Expected a rule predicate.');
    wid = comp.nextId('rule_when');
    host.lowerFn(comp, wid, 'when', 'pure', whenFn, 'bool');
  }
  const when: IR.CapabilityProp = { name: 'when', fn: wid, source: host.spanOf(rAt) };
  comp.capabilities.push(
    style !== undefined
      ? {
          kind: 'style-rule',
          ...(target ? { meta: { target } } : {}),
          source: host.spanOf(site),
          inputs: [
            when,
            {
              name: 'style',
              fn: host.readOf(comp, 'rule_style', host.asHandle(style), 'tokens', sAt),
              source: host.spanOf(sAt),
            },
          ],
        }
      : {
          kind: 'material-rule',
          source: host.spanOf(site),
          inputs: [when],
          meta: { candidate: candidate! },
        }
  );
}

function defStateDefine(
  host: ProducerHost,
  comp: CompBuilder,
  a: unknown[],
  site: ts.CallExpression
): object {
  host.setupOptions(
    a[1],
    ['initialize', 'constraints'],
    site.arguments[1] ?? site,
    'state.define',
    false
  );
  const name = host.declName(a[0], site.arguments[0] ?? site, 'State'),
    initFn =
      host.optFn(a[1], 'initialize', site) ?? fail('producer/state', site, 'Missing initialize.');
  const vt = host.lowerTypeArg(site, 0, () => host.returnType(initFn.decl)),
    id = comp.nextId(`st_${name}`),
    initId = comp.nextId(`init_${name}`);
  const rawConstraints = pick(a[1], 'constraints');
  let constraints: NumberConstraints | NumberListConstraints | undefined;
  if (rawConstraints !== undefined) {
    const cAt = host.at(a[1], 'constraints', site);
    const isNum = vt === 'number';
    const isNumList = lookupDataType(host.types, vt)?.kind === 'number-list';
    if (!isNum && !isNumList) {
      rejectSource(
        DIAGNOSTIC_CODES.stateConstraint,
        'state',
        cAt,
        `State ${name} constraints require a number or number-list state.`
      );
    }
    const data = host.dataOf(rawConstraints, `State ${name}.constraints`, cAt);
    try {
      constraints = isNum
        ? validateNumberConstraintsSpec(data, `State ${name}.constraints`)
        : validateNumberListConstraintsSpec(data, `State ${name}.constraints`);
    } catch (error) {
      rejectSource(DIAGNOSTIC_CODES.stateConstraint, 'state', cAt, (error as Error).message);
    }
  }
  host.lowerFn(comp, initId, `init_${name}`, 'init', initFn, vt);
  comp.fields.push({
    kind: 'state',
    binding: { id, name, type: vt, source: host.spanOf(site) },
    init: initId,
    ...(constraints ? { constraints } : {}),
  });
  return host.handle({ kind: 'state', id, type: vt, ...host.literalsOf(site, initFn.decl) });
}

function defPropsDefine(
  host: ProducerHost,
  comp: CompBuilder,
  a: unknown[],
  site: ts.CallExpression
): object {
  const badProp: (at: ts.Node, message: string) => never = (at, message) =>
    rejectSource(DIAGNOSTIC_CODES.propSchema, 'props', at, message);
  const spec = a[0];
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec) || !host.isData(spec))
    badProp(site.arguments[0] ?? site, 'props.define requires a plain property record.');
  const out: Record<string, object> = {};
  for (const [name, pv] of Object.entries(spec)) {
    const at = host.at(spec, name, site),
      source = host.spanOf(at);
    host.setupOptions(
      pv,
      ['type', 'optional', 'controlMode', 'default', 'options', 'constraints', 'empty', 'fields'],
      at,
      `Prop ${name}`,
      false
    );
    const {
      type: pt,
      fields,
      optional,
      controlMode: cm,
      default: d,
      options: o,
      constraints: rawConstraints,
      empty: rawEmpty,
    } = host.dataOf(pv, `Prop ${name}`, at) as {
      type?: string;
      fields?: Record<string, { type: string; optional?: boolean }>;
      optional?: boolean;
      controlMode?: IR.InputBinding['controlMode'];
      default?: unknown;
      options?: string[];
      constraints?: unknown;
      empty?: unknown;
    };
    if (fields !== undefined && pt !== 'object') badProp(at, 'Only record inputs declare fields.');
    if (
      pt === 'object' &&
      (optional !== true || !fields || typeof fields !== 'object' || Array.isArray(fields))
    )
      fail(
        'producer/record-input',
        at,
        'Record inputs require a typed field schema on component targets.'
      );
    if (
      !['boolean', 'number', 'string', 'string-list', 'number-list', 'enum', 'object'].includes(pt!)
    )
      rejectSource(
        DIAGNOSTIC_CODES.propType,
        'props',
        host.at(pv, 'type', at),
        `Unknown prop type ${String(pt)} for ${name}.`
      );
    if (optional !== undefined && typeof optional !== 'boolean')
      badProp(host.at(pv, 'optional', at), `Prop ${name}.optional must be boolean.`);
    if (cm !== undefined && (optional !== true || !['fixed-instance', 'dynamic'].includes(cm)))
      badProp(
        host.at(pv, 'controlMode', at),
        `Prop ${name}.controlMode requires an optional prop and a declared policy.`
      );
    if (
      pt === 'enum'
        ? !Array.isArray(o) || !o.length || o.some((x) => typeof x !== 'string')
        : o !== undefined
    )
      badProp(
        host.at(pv, 'options', at),
        `Prop ${name} requires enum options only for the enum type.`
      );
    if (optional && d !== undefined)
      badProp(host.at(pv, 'default', at), `Optional prop ${name} cannot declare a default.`);
    let constraints: NumberConstraints | NumberListConstraints | undefined;
    if (rawConstraints !== undefined) {
      const cAt = host.at(pv, 'constraints', at);
      if (pt !== 'number' && pt !== 'number-list') {
        badProp(cAt, `Prop ${name}.constraints requires a number or number-list prop.`);
      }
      try {
        constraints =
          pt === 'number'
            ? validateNumberConstraintsSpec(rawConstraints, `Prop ${name}.constraints`)
            : validateNumberListConstraintsSpec(rawConstraints, `Prop ${name}.constraints`);
      } catch (error) {
        badProp(cAt, (error as Error).message);
      }
    }
    if (constraints !== undefined && d !== undefined) {
      const err =
        pt === 'number'
          ? numberConstraintViolation(d, constraints)
          : numberListConstraintViolation(d, constraints);
      if (err) {
        badProp(host.at(pv, 'default', at), `Prop ${name} default violates constraints: ${err}.`);
      }
    }
    const isTextList =
      Array.isArray(d) &&
      d.every((item) => typeof item === 'string' && !/[\uD800-\uDFFF]/u.test(item));
    let empty: AuthoringPropEmptyMode | undefined;
    if (rawEmpty !== undefined) {
      const eAt = host.at(pv, 'empty', at);
      if (
        typeof rawEmpty !== 'string' ||
        !(AUTHORING_PROP_EMPTY_MODES as readonly string[]).includes(rawEmpty)
      ) {
        badProp(
          eAt,
          `Prop ${name}.empty must be one of: ${AUTHORING_PROP_EMPTY_MODES.join(', ')}.`
        );
      }
      if (cm === 'fixed-instance') badProp(eAt, fixedEmptyMessage(name));
      if (rawEmpty === 'accept' && (pt !== 'number' || constraints !== undefined))
        badProp(eAt, `Prop ${name} with empty: 'accept' requires a number without constraints.`);
      if (d === undefined && !optional) {
        badProp(eAt, `Prop ${name} with empty: '${rawEmpty}' requires a default.`);
      }
      const defaultAt = host.at(pv, 'default', at);
      if (pt === 'string-list' && !optional && !isTextList)
        badProp(defaultAt, `Prop ${name} with empty: 'fallback' requires a string list default.`);
      if (pt === 'number' && !optional && !Number.isFinite(d))
        badProp(
          defaultAt,
          `Prop ${name} with empty: '${rawEmpty}' requires a finite numeric default.`
        );
      if (pt === 'number-list' && !optional && !(Array.isArray(d) && d.every(Number.isFinite)))
        badProp(
          defaultAt,
          `Prop ${name} with empty: 'fallback' requires a finite numeric list default.`
        );
      if (pt === 'enum' && !optional && !o!.includes(d as string))
        badProp(defaultAt, `Prop ${name} default must be one of its declared enum options.`);
      empty = rawEmpty as AuthoringPropEmptyMode;
    }
    let vt: IR.ValueType =
      pt === 'boolean'
        ? 'bool'
        : pt === 'number'
          ? 'number'
          : pt === 'string-list'
            ? host.internTextList(source)
            : pt === 'number-list'
              ? host.internNumberList(source)
              : 'text';
    if (pt === 'object' && fields) {
      vt = host.internRecord(
        Object.keys(fields)
          .sort()
          .map((key): IR.DataField => {
            const field = fields[key]!;
            if (
              !field ||
              (field.optional !== undefined && typeof field.optional !== 'boolean') ||
              Object.keys(field).some((k) => k !== 'type' && k !== 'optional')
            )
              badProp(at, `Invalid field ${name}.${key}.`);
            const type =
              field.type === 'boolean'
                ? 'bool'
                : field.type === 'number'
                  ? 'number'
                  : field.type === 'string'
                    ? 'text'
                    : field.type === 'string-list'
                      ? host.internTextList(source)
                      : field.type === 'number-list'
                        ? host.internNumberList(source)
                        : badProp(at, `Invalid field type for ${name}.${key}.`);
            return { name: key, type, source, ...(field.optional ? { optional: true } : {}) };
          }),
        source
      );
    }
    const options = pt === 'enum' ? o : undefined;
    if (empty === 'accept') vt = host.internNullable(vt, source);
    if (optional) vt = host.internPresence(vt, source);
    if (pt === 'string-list' && d !== undefined && !isTextList)
      badProp(host.at(pv, 'default', at), `Prop ${name} default must be a string list.`);
    const defVal =
      d === undefined
        ? undefined
        : pt === 'string-list'
          ? ({ kind: 'texts', values: [...(d as readonly string[])] } as IR.LiteralValue)
          : (literal(d) ??
            fail('producer/props', at, `The compiler cannot carry the default of prop ${name}.`));
    const id = `prop:${name}`;
    comp.props.push({
      id,
      name,
      type: vt,
      source,
      ...(defVal ? { default: defVal } : {}),
      ...(options ? { options } : {}),
      ...(cm ? { controlMode: cm } : {}),
      ...(constraints ? { constraints } : {}),
      ...(empty ? { empty } : {}),
    });
    out[name] = host.handle({
      kind: 'prop',
      id,
      type: vt,
      ...(options ? { literals: options } : {}),
    });
  }
  return host.run.obj(out);
}

const fixedEmptyMessage = (name: string) =>
  `Fixed-instance prop ${name} cannot declare empty, because presence selects its owner. ` +
  'Drop empty, or declare a default instead of optional.';

function defExpose(
  host: ProducerHost,
  comp: CompBuilder,
  method: string,
  a: unknown[],
  site: ts.CallExpression
): unknown {
  if (!['controlled', 'state', 'event', 'action', 'method', 'value'].includes(method))
    rejectSource(
      DIAGNOSTIC_CODES.exposeMethod,
      'expose',
      site,
      `Unknown expose operation ${method}.`
    );
  if (method === 'controlled') {
    const pr = host.asHandle(a[0]),
      sg = host.asHandle(a[1]),
      lc = a[2] === undefined ? undefined : host.asHandle(a[2]);
    if (pr.kind !== 'prop' || sg.kind !== 'event' || (lc && lc.kind !== 'state'))
      fail('producer/controlled', site, 'Invalid controlled binding.');
    const prop = comp.props.find((x) => x.id === pr.id),
      pd = lookupDataType(host.types, pr.type),
      pt = pd?.kind === 'presence' ? pd.value : pr.type;
    if (
      lc?.kind === 'state' &&
      comp.fields.find((f) => f.binding.id === lc.id)?.binding.type !== pt
    )
      fail('producer/controlled', site, 'Controlled local state type mismatch.');
    if (prop) {
      if (!prop.controlMode) prop.controlMode = lc ? 'dynamic' : 'fixed-instance';
      else if ((prop.controlMode === 'fixed-instance') !== !lc)
        fail(
          'producer/controlled',
          site,
          'Controlled prop controlMode conflicts with local state.'
        );
      if (prop.empty && prop.controlMode === 'fixed-instance')
        rejectSource(
          DIAGNOSTIC_CODES.propSchema,
          'props',
          site.arguments[0] ?? site,
          fixedEmptyMessage(prop.name)
        );
    }
    comp.controlled.push({
      prop: pr.id,
      signal: sg.id,
      ...(lc?.kind === 'state' ? { local: lc.id } : {}),
      source: host.spanOf(site),
    });
    return;
  }
  // An exposed key the runtime rejects (not a non-empty string, or exposed twice) is source-invalid.
  const name = a[0] as string,
    x = host.asHandle(a[1]);
  if (typeof name !== 'string' || !name || comp.exposed.has(name))
    rejectSource(
      DIAGNOSTIC_CODES.exposeKey,
      'expose',
      site.arguments[0] ?? site,
      comp.exposed.has(name)
        ? `${name} is already exposed.`
        : 'Exposed name must be a non-empty string.'
    );
  comp.exposed.add(name);
  if (method === 'value') {
    // A hook runs inside a component, but its exposed values are not component-target
    // ports. A component's expose.value has no public projection in the compiled ABI.
    if (host.hookDepth > 0) return;
    rejectSource(
      DIAGNOSTIC_CODES.exposeHandle,
      'expose',
      site,
      `expose.value ${JSON.stringify(name)} is not supported on component targets; expose it with expose.state, expose.action, or expose.method instead.`
    );
    return;
  }
  if (method === 'event') {
    const vt = host.lowerTypeArg(site, 0, () => 'unit'),
      id = comp.nextId(`ev_${name}`);
    const legacyCopy = pick(a[1], 'legacyCopy') === true;
    comp.signals.push({
      id,
      name,
      type: vt,
      source: host.spanOf(site),
      ...(legacyCopy ? { legacyCopy: true } : {}),
    });
    return host.handle({ kind: 'event', id, type: vt });
  }
  if (method === 'state' && 'id' in x)
    comp.projections.push({
      name,
      fn:
        x.kind === 'derived'
          ? x.id
          : host.readOf(comp, `proj_${name}`, x, 'text', site.arguments[1] ?? site),
    });
  else if ((method === 'action' || method === 'method') && x.kind === 'action') {
    if (method === 'method' && a[2] !== undefined)
      host.setupOptions(a[2], ['disposed'], site.arguments[2] ?? site, 'method', false);
    const fallback = method === 'method' ? pick(a[2], 'disposed') : undefined;
    comp.actions.push({
      name,
      fn: x.id,
      ...(method === 'method' ? { convention: 'synchronous' } : {}),
      ...(fallback === undefined
        ? {}
        : { disposed: host.dataOf(fallback, 'Method fallback', site.arguments[2] ?? site) }),
    });
  } else if (
    method === 'method' &&
    (x.kind === 'focus-cmd' ||
      x.kind === 'blur-cmd' ||
      x.kind === 'picker-reset' ||
      x.kind === 'text-reset' ||
      x.kind === 'text-select')
  ) {
    const m = (x.cap.meta ??= {}) as {
        command?: string;
        blurCommand?: string;
        reset?: string;
        select?: string;
      },
      k =
        x.kind === 'focus-cmd'
          ? 'command'
          : x.kind === 'blur-cmd'
            ? 'blurCommand'
            : x.kind === 'text-select'
              ? 'select'
              : 'reset';
    if (m[k] !== undefined) fail('producer/expose', site, 'One command exposed under two names.');
    m[k] = name;
  } else
    rejectSource(
      DIAGNOSTIC_CODES.exposeHandle,
      'expose',
      site,
      `Invalid handle for expose.${method}.`
    );
  return;
}

function defEvent(
  host: ProducerHost,
  comp: CompBuilder,
  method: 'on' | 'onGlobal',
  a: unknown[],
  site: ts.CallExpression
): void {
  const ev = a[0] as IR.InputEventType,
    act = host.asHandle(a[1]);
  if (!INPUT_EVENTS.includes(ev) || act.kind !== 'action')
    fail('producer/event', site, `Unsupported event ${String(ev)}.`);
  const source = host.spanOf(site),
    exp = inputFields(ev),
    actionBeh = comp.behaviors.find((b) => b.binding.id === act.id)!,
    resp = a[2];
  const declaredPayloadArity = actionPayloadArity(host, site.arguments[1]);
  if (
    ev.startsWith('host:') &&
    (method === 'onGlobal' ||
      actionBeh.params.length ||
      (act.payload && act.payload.length > 0) ||
      (declaredPayloadArity !== undefined && declaredPayloadArity > 0) ||
      resp !== undefined)
  )
    fail(
      'producer/event',
      site,
      `Host event ${String(ev)} is local, payload-free, and has no default response.`
    );
  let payload: IR.DataRef | undefined;
  if (exp && (actionBeh.params.length > 0 || resp !== undefined)) {
    payload = host.internRecord(
      Object.entries(exp)
        .sort(([x], [y]) => (x < y ? -1 : 1))
        .map(([n, t]) => ({ name: n, type: t, source })),
      source
    );
  }
  let response: IR.EventConnection['response'];
  const pfn = host.optFn(resp, 'preventDefault', site);
  if (pfn) {
    const wid = comp.nextId('resp_pd');
    host.lowerFn(comp, wid, 'preventDefault', 'pure', pfn, 'bool', {
      argTypes: payload ? [payload] : [],
    });
    response = { kind: 'prevent-default', when: wid };
  }
  comp.connections.push({
    event: ev,
    ...(method === 'onGlobal' ? { scope: 'global' } : {}),
    ...(payload ? { payload } : {}),
    fn: act.id,
    ...(response ? { response } : {}),
    source,
  });
}

function defLifecycle(
  host: ProducerHost,
  comp: CompBuilder,
  method: string,
  a: unknown[],
  site: ts.CallExpression
): void {
  if (
    method !== 'onCreated' &&
    method !== 'onMounted' &&
    method !== 'onUpdated' &&
    method !== 'onUnmounted' &&
    method !== 'onBeforeDispose'
  )
    rejectSource(
      DIAGNOSTIC_CODES.lifecycleMethod,
      'lifecycle',
      site,
      `Unknown lifecycle operation ${method}.`
    );
  const action = host.asHandle(a[0]);
  if (action.kind !== 'action')
    rejectSource(
      DIAGNOSTIC_CODES.lifecycleAction,
      'lifecycle',
      site,
      `${method} requires an action handle.`
    );
  if (method === 'onMounted' || method === 'onUpdated' || method === 'onBeforeDispose') {
    const fn = comp.behaviors.find((b) => b.binding.id === action.id);
    if (a.length !== 1 || !fn || fn.params.length || fn.binding.type !== 'unit')
      rejectSource(
        DIAGNOSTIC_CODES.lifecycleAction,
        'lifecycle',
        site,
        `${method} requires a nullary unit action.`
      );
  }
  if (method === 'onCreated') comp.created.push(action.id);
  else if (method === 'onMounted') comp.mounted.push(action.id);
  else if (method === 'onUpdated') comp.updated.push(action.id);
  else if (method === 'onUnmounted') comp.unmounted.push(action.id);
  else comp.beforeDispose.push(action.id);
}

function defContext(
  host: ProducerHost,
  comp: CompBuilder,
  method: string,
  a: unknown[],
  site: ts.CallExpression
): unknown {
  if (method !== 'consume' && method !== 'consumeOptional' && method !== 'provide')
    rejectSource(
      DIAGNOSTIC_CODES.contextMethod,
      'context',
      site,
      `Unknown context operation ${method}.`
    );
  const key = host.ctxKeyOf(a[0], site.arguments[0] ?? site);
  if (method === 'consume') {
    const id = comp.nextId(`ctx_${key.debugName}`);
    comp.consumes.push({
      key: key.binding.id,
      binding: { id, name: key.debugName, type: key.binding.type, source: host.spanOf(site) },
    });
    const { site: declared } = host.made.get(a[0] as object) as Extract<Made, { kind: 'key' }>;
    return host.handle({
      kind: 'context',
      id,
      type: key.binding.type,
      ...host.literalsOf(declared),
    });
  }
  if (method === 'consumeOptional') {
    const id = comp.nextId(`ctx_${key.debugName}`);
    const source = host.spanOf(site);
    const nonePayload = host.internRecord([], source);
    const somePayload = host.internRecord(
      [{ name: 'value', type: key.binding.type, source }],
      source
    );
    const optType = host.internTagged(
      'kind',
      [
        { tag: 'none', payload: nonePayload, source },
        { tag: 'some', payload: somePayload, source },
      ],
      source
    );
    comp.consumes.push({
      key: key.binding.id,
      binding: { id, name: key.debugName, type: optType, source },
      optional: true,
    });
    return host.handle({ kind: 'context', id, type: optType });
  }
  const pf =
    host.fnOf(a[1], site, 'producer/context', 'provide needs a function.') ??
    fail('producer/context', site, 'provide needs a function.');
  const id = comp.nextId(`prov_${key.debugName}`);
  host.lowerFn(comp, id, `provide_${key.debugName}`, 'pure', pf, key.binding.type);
  comp.provides.push({ key: key.binding.id, fn: id, source: host.spanOf(site) });
  return;
}

function defMetaPreference(
  host: ProducerHost,
  comp: CompBuilder,
  a: unknown[],
  site: ts.CallExpression
): object {
  const pk = a[0];
  if (typeof pk !== 'string' || !PREFERENCE_KEYS.includes(pk as (typeof PREFERENCE_KEYS)[number]))
    rejectSource(
      DIAGNOSTIC_CODES.preferenceKey,
      'preference-key',
      site,
      `Unsupported preference key ${typeof pk === 'string' ? pk : ''}.`
    );
  let domain = comp.domains.find(
    (decl): decl is Extract<IR.DomainDeclaration, { kind: 'preferences' }> =>
      decl.kind === 'preferences'
  );
  if (!domain) {
    domain = { kind: 'preferences', entries: [], source: host.spanOf(site) };
    comp.domains.push(domain);
    if (!comp.capabilities.some((cap) => cap.kind === 'preferences'))
      host.lowerCap(comp, 'preferences', site);
  }
  let entry = domain.entries.find((value) => value.key === pk);
  if (!entry) {
    const name = pk.replace(/[^A-Za-z0-9_]/g, '_');
    const binding: IR.Binding = {
      id: comp.nextId(`st_${name}`),
      name,
      type: 'text',
      source: host.spanOf(site),
    };
    entry = { key: pk, binding };
    domain.entries = [...domain.entries, entry];
  }
  return host.handle({ kind: 'state', id: entry.binding.id, type: 'text' });
}

function defScrollSurface(
  host: ProducerHost,
  comp: CompBuilder,
  site: ts.CallExpression,
  options: unknown
) {
  const source = host.spanOf(site);
  const chrome = pick(options, 'chrome');
  let meta: IR.CapabilityMetaByKind['scroll'] | undefined;
  if (chrome !== undefined) {
    const at = host.at(options, 'chrome', site);
    host.setupOptions(chrome, ['scope', 'anatomy'], at, 'scroll.chrome', false);
    const { id: family, scrollbars } = host.familyOf(pick(chrome, 'anatomy'), at);
    if (!scrollbars)
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'scroll',
        at,
        'scroll.chrome needs a family that declares its scrollbars.'
      );
    meta = {
      chrome: {
        scope: host.ctxKeyOf(pick(chrome, 'scope'), at).binding.id,
        family,
        scrollbarRole: scrollbars.scrollbar,
        thumbRole: scrollbars.thumb,
        orientationExpose: scrollbars.orientation,
      },
    };
  }
  const follow = pick(options, 'follow');
  if (follow !== undefined) {
    const mode = pick(options, 'mode');
    if (follow !== 'end' || (mode !== 'horizontal' && mode !== 'vertical'))
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'capability-input',
        host.at(options, 'follow', site),
        'scroll.follow is end and needs a mode that stays.'
      );
    meta = { follow: 'end' };
  }
  const cap = host.lowerCap(comp, 'scroll', site, options, meta);
  const result: Record<string, unknown> = {};
  const horizontal: Record<string, unknown> = {};
  const vertical: Record<string, unknown> = {};
  const entries = scrollFacts(cap).map(([key, type]) => {
    const name = key.replace('.', '_');
    const binding = { id: comp.nextId(`scroll_${name}`), name, type, source };
    const handle = host.handle({ kind: 'state', id: binding.id, type });
    const [axis, field] = key.split('.');
    if (field) (axis === 'horizontal' ? horizontal : vertical)[field] = handle;
    else result[key] = handle;
    return { key, binding };
  });
  comp.domains.push({ kind: 'scroll', entries, source });
  const facts = {
    ...result,
    horizontal: host.run.obj(horizontal),
    vertical: host.run.obj(vertical),
  };
  if (cap.mode === 'both') return host.run.obj(facts);
  const command = (op: IR.ScrollCommand) => {
    const setupOnly = (site: ts.CallExpression) =>
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'scroll-setup',
        site,
        `scroll.${op} is not supported during setup; use it from an action or event handler.`
      );
    return host.handle({ kind: 'scroll-command', op, cap }, host.authFn(`scroll.${op}`, setupOnly));
  };
  return host.run.obj({
    ...facts,
    moveTo: command('moveTo'),
    request: host.handle(
      { kind: 'scroll-request', cap },
      host.authFn('scroll.request', (at: ts.CallExpression) =>
        rejectSource(
          DIAGNOSTIC_CODES.capabilityInput,
          'scroll-setup',
          at,
          'scroll.request is not supported during setup; use it from an action.'
        )
      )
    ),
    ...(cap.meta?.follow
      ? { toEnd: command('toEnd'), pauseFollowing: command('pauseFollowing') }
      : {}),
  });
}

/** The entries of the authored `availableLayout` record under the names of their inputs. */
function layoutEntries(host: ProducerHost, options: unknown, site: ts.Node): CapabilityEntry[] {
  const layout = pick(options, 'availableLayout');
  if (layout === undefined) return [];
  const at = host.at(options, 'availableLayout', site);
  const paths = Object.entries(OVERLAY_LAYOUT_INPUTS) as [string, readonly [string, string?]][];
  const what = 'availableLayout';
  host.setupOptions(layout, [...new Set(paths.map(([, [key]]) => key))], at, what, false);
  return paths.flatMap(([name, [key, inner]]): CapabilityEntry[] => {
    let record: unknown = layout,
      leaf = key;
    if (inner !== undefined) {
      record = pick(layout, key);
      if (record === undefined) return [];
      const inners = paths.flatMap(([, path]) => (path[0] === key ? [path[1]!] : []));
      host.setupOptions(record, inners, host.at(layout, key, at), `${what}.${key}`, false);
      leaf = inner;
    }
    const node = host.at(record, leaf, at);
    const value = pick(record, leaf);
    if (typeof value === 'number') {
      const share = ['fraction', 'displacement', 'until'].includes(leaf);
      if (!Number.isFinite(value) || value < 0 || (share && value > 1))
        rejectSource(
          DIAGNOSTIC_CODES.capabilityInput,
          'overlay',
          node,
          `Invalid availableLayout ${leaf} ${value}.`
        );
    }
    return [[name, value, node]];
  });
}

function defViewCapability(
  host: ProducerHost,
  comp: CompBuilder,
  method: string,
  a: unknown[],
  site: ts.CallExpression
): unknown {
  const o = a[0],
    val = (k: string) => host.dataOf(pick(o, k), `The ${k}`, host.at(o, k, site));
  if (method === 'positioning' && pick(o, 'targetAlignment') !== undefined) {
    const report = host.asHandle(pick(o, 'targetAlignment'));
    if (report.kind !== 'action')
      fail('producer/positioning', site, 'targetAlignment requires an action.');
    host.lowerCap(comp, method, site, o, { targetAlignment: report.id });
  } else if (method === 'overlay') {
    const fv = pick(o, 'family');
    let named: Record<string, string> | undefined;
    if (fv !== undefined) {
      named = { family: host.familyOf(fv, host.at(o, 'family', site)).id };
      for (const key of ['trigger', 'anchor']) {
        const role = val(key);
        if (role !== undefined) named[key] = host.declName(role, host.at(o, key, site), key);
      }
    }
    const meta: IR.CapabilityMetaByKind['overlay'] = {};
    if (named) meta.regions = named as { family: string };
    for (const key of ['modal', 'availableSpace'] as const) {
      const flag = val(key);
      if (flag === undefined || flag === false) continue;
      if (flag !== true)
        rejectSource(
          DIAGNOSTIC_CODES.capabilityInput,
          'overlay',
          host.at(o, key, site),
          `${key} requires a static boolean.`
        );
      meta[key] = true;
    }
    const stacked = val('boundaryStack');
    if (stacked !== undefined && typeof stacked !== 'boolean')
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'overlay',
        host.at(o, 'boundaryStack', site),
        'boundaryStack requires a static boolean.'
      );
    if (stacked === false) meta.boundaryStack = false;
    const role = val('layerRole');
    if (role !== undefined)
      meta.layerRole = host.declName(role, host.at(o, 'layerRole', site), 'layerRole');
    const cap = host.lowerCap(
      comp,
      'overlay',
      site,
      o,
      Object.keys(meta).length ? meta : undefined,
      layoutEntries(host, o, site)
    );
    const issue = overlayLayoutIssue(cap);
    if (issue)
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'overlay',
        host.at(o, 'availableLayout', site),
        issue
      );
    return overlayViewHandle(host, cap);
  } else if (method === 'focusScope') {
    const cap = host.lowerCap(comp, 'focusScope', site, o);
    return focusScopeViewHandle(host, cap);
  } else if (method === 'contextMenuInput') {
    const fv = pick(o, 'anatomy');
    if (fv === undefined)
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'capability-input',
        host.at(o, 'anatomy', site),
        'contextMenuInput requires an anatomy family.'
      );
    const family = host.familyOf(fv, host.at(o, 'anatomy', site));
    const role = val('inputRole');
    if (typeof role !== 'string' || !family.roles.some((item) => item.name === role))
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'capability-input',
        host.at(o, 'inputRole', site),
        'contextMenuInput inputRole must name a role of its anatomy family.'
      );
    host.lowerCap(comp, 'contextMenuInput', site, o, {
      regions: { family: family.id, inputRole: role },
    });
  } else if (method === 'axis') {
    const regions = ['inputRole', 'geometryRole', 'travelRole', 'originRole', 'deltaBasisRole'];
    const fv = pick(o, 'family');
    let named: Record<string, string> | undefined;
    if (fv !== undefined) {
      named = { family: host.familyOf(fv, host.at(o, 'family', site)).id };
      for (const key of regions) {
        const role = val(key);
        if (role !== undefined) named[key] = host.declName(role, host.at(o, key, site), key);
      }
    }
    host.lowerCap(comp, method, site, o, named && { regions: named as { family: string } });
  } else if (method === 'material') {
    const material = Object.fromEntries(
        ['source', 'content'].map((k) => [k, val(k)]).filter((e) => e[1] !== undefined)
      ) as IR.MaterialSlot,
      why = materialError('slot', material);
    // The one field whose absence makes the slot valid; anything else is about the source.
    const culprit = (['content'] as const).find(
      (k) => material[k] !== undefined && !materialError('slot', { ...material, [k]: undefined })
    );
    if (why)
      rejectSource(
        DIAGNOSTIC_CODES.materialSlot,
        'material-slot',
        host.at(o, culprit ?? 'source', site),
        `${why}.`
      );
    host.lowerCap(comp, 'material', site, o, { material });
  } else if (method === 'hitParticipation') {
    const mode = pick(o, 'mode'),
      handle = host.asHandle(mode),
      authored = typeof mode === 'string',
      allowed: readonly string[] = AUTHORING_HIT_PARTICIPATION_MODES;
    if (authored ? !allowed.includes(mode) : reads(handle) && !host.valuesIn(handle, allowed))
      rejectSource(
        DIAGNOSTIC_CODES.hitParticipationMode,
        'hit-participation',
        host.at(o, 'mode', site),
        authored
          ? `hitParticipation.mode must be one of: ${allowed.join(', ')}.`
          : `hitParticipation.mode requires values in ${allowed.join(' | ')}.`
      );
    const metaData = val('meta'),
      insetData = val('staticHitInset'),
      debugLabel = val('debugLabel');
    if (
      metaData !== undefined &&
      (metaData === null || typeof metaData !== 'object' || Array.isArray(metaData))
    )
      rejectSource(
        DIAGNOSTIC_CODES.hitParticipationMode,
        'hit-participation',
        host.at(o, 'meta', site),
        'hitParticipation.meta must be a plain JSON object.'
      );
    if (
      insetData !== undefined &&
      insetData !== null &&
      (typeof insetData !== 'object' || Array.isArray(insetData))
    )
      rejectSource(
        DIAGNOSTIC_CODES.hitParticipationMode,
        'hit-participation',
        host.at(o, 'staticHitInset', site),
        'hitParticipation.staticHitInset must be a plain object or null.'
      );
    const meta =
      metaData !== undefined || insetData !== undefined || debugLabel !== undefined
        ? {
            ...(metaData !== undefined ? { meta: metaData as Record<string, unknown> } : {}),
            ...(insetData !== undefined && insetData !== null
              ? { staticHitInset: insetData as Record<string, unknown> }
              : {}),
            ...(debugLabel !== undefined ? { debugLabel: String(debugLabel) } : {}),
          }
        : undefined;
    host.lowerCap(comp, 'hitParticipation', site, o, meta);
  } else if (method === 'presence') {
    const picks: CapabilityEntry[] = [];
    const path: object = Object.fromEntries(
      ['closed', 'entered', 'easing', 'channelEasing'].flatMap((name) => {
        const value = pick(o, name);
        if (value === undefined) return [];
        const translate = pick(value, 'translate');
        const source = pick(translate, 'source');
        if (source === undefined || !Object.hasOwn(PRESENCE_CASES, name)) return [[name, value]];
        picks.push([
          PRESENCE_CASES[name as keyof typeof PRESENCE_CASES],
          source,
          host.at(translate, 'source', site),
        ]);
        return [[name, { ...value, translate: { cases: pick(translate, 'cases') } }]];
      })
    );
    const hasPath = Object.keys(path).length > 0;
    const pathIssue = hasPath
      ? presencePathIssue(path, new Set(picks.map(([name]) => name)))
      : undefined;
    if (pathIssue) rejectSource(DIAGNOSTIC_CODES.capabilityInput, 'presence-path', site, pathIssue);
    const cap = host.lowerCap(
      comp,
      'presence',
      site,
      o,
      hasPath ? { path: structuredClone(path) as IR.PresencePath } : undefined,
      picks
    );
    const setupOnly = (op: string) => (site: ts.CallExpression) =>
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-setup',
        site,
        `presence.${op} is not supported during setup; configure the view.presence declaration instead.`
      );
    const setupOwner = (op: string) => (site: ts.CallExpression) =>
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-setup',
        site,
        `presence.${op} is not supported during setup; presence owner operations are not portable to compiled targets.`
      );
    const setupConfigure = (site: ts.CallExpression, patch?: unknown) => {
      if (patch !== null && typeof patch === 'object' && !Array.isArray(patch)) {
        for (const key of Reflect.ownKeys(patch)) {
          if (
            typeof key === 'string' &&
            ['duration', 'enterDuration', 'leaveDuration', 'interrupt'].includes(key)
          )
            continue;
          rejectSource(
            DIAGNOSTIC_CODES.unknownOption,
            'presence-setup',
            typeof key === 'string' ? host.at(patch, key, site) : site,
            `Invalid presence.configure option ${String(key)}: not supported during setup; configure the view.presence declaration instead.`
          );
        }
      }
      rejectSource(
        DIAGNOSTIC_CODES.capabilityInput,
        'presence-setup',
        site,
        'presence.configure is not supported during setup; configure the view.presence declaration instead.'
      );
    };
    const controls = host.handle(
      { kind: 'presence-controls', cap },
      host.run.obj({
        enter: host.authFn('presence.controls.enter', setupOnly('controls.enter')),
        leave: host.authFn('presence.controls.leave', setupOnly('controls.leave')),
        complete: host.authFn('presence.controls.complete', setupOnly('controls.complete')),
      })
    );
    const owner = host.handle(
      { kind: 'presence-owner', cap },
      host.run.obj({
        onCompletionRequest: host.authFn(
          'presence.owner.onCompletionRequest',
          setupOwner('owner.onCompletionRequest')
        ),
        publish: host.authFn('presence.owner.publish', setupOwner('owner.publish')),
        settle: host.authFn('presence.owner.settle', setupOwner('owner.settle')),
        isCurrent: host.authFn('presence.owner.isCurrent', setupOwner('owner.isCurrent')),
      })
    );
    return host.handle(
      { kind: 'presence-view', cap },
      host.run.obj({
        controls,
        configure: host.authFn('presence.configure', setupConfigure),
        interrupt: host.authFn('presence.interrupt', setupOnly('interrupt')),
        setPresent: host.authFn('presence.setPresent', setupOnly('setPresent')),
        owner: host.authFn('presence.owner', () => owner),
      })
    );
  } else if (method === 'motion') {
    for (const name of AUTHORING_MOTION_INPUTS) {
      const why = motionInputError(name, pick(o, name));
      if (why)
        rejectSource(
          DIAGNOSTIC_CODES.motionInput,
          'motion',
          host.at(o, name, site),
          `motion.${name} ${why}.`
        );
    }
    host.lowerCap(comp, 'motion', site, o);
  } else {
    host.lowerCap(comp, method as IR.CapabilityKind, site, o);
  }
}

function defNativeCapability(
  host: ProducerHost,
  comp: CompBuilder,
  method: string,
  a: unknown[],
  site: ts.CallExpression
): object | undefined {
  const cap = host.lowerCap(comp, NATIVE_CAPS[method]!, site, a[0]);
  if (
    cap.kind === 'text-control' &&
    cap.mode === 'single' &&
    cap.inputs.some((inp) => inp.name === 'rows' || inp.name === 'cols' || inp.name === 'wrap')
  ) {
    rejectSource(
      DIAGNOSTIC_CODES.textControlOptions,
      'native',
      site,
      'native.textControl rows, cols, and wrap require lineMode "multiline".'
    );
  }
  return cap.kind === 'file-picker'
    ? host.run.obj({ reset: host.handle({ kind: 'picker-reset', cap }) })
    : cap.kind === 'text-control'
      ? host.run.obj({
          resetValue: host.handle({ kind: 'text-reset', cap }),
          setSelection: host.handle({ kind: 'text-select', cap }),
        })
      : undefined;
}

function defAnatomy(
  host: ProducerHost,
  comp: CompBuilder,
  method: 'claim' | 'subscribeParts',
  a: unknown[],
  site: ts.CallExpression
): unknown {
  const fam = host.familyOf(a[0], site.arguments[0] ?? site);
  const cap =
    comp.capabilities.find(
      (c): c is IR.CapabilityUse<'anatomy'> => c.kind === 'anatomy' && c.meta?.family === fam.id
    ) ?? host.lowerCap(comp, 'anatomy', site, undefined, { family: fam.id });
  const meta = cap.meta!;
  if (method === 'claim') {
    const role = pick(a[1], 'role');
    if (meta.role !== undefined)
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyClaim,
        site,
        `Duplicate claim for family ${fam.debugName}.`
      );
    if (typeof role !== 'string' || !fam.roles.some((r) => r.name === role))
      rejectAnatomy(
        DIAGNOSTIC_CODES.anatomyRole,
        site,
        `Unknown role ${typeof role === 'string' ? role : ''}.`
      );
    meta.role = role;
    (comp.capNodes ??= new Map()).set(cap, site);
    return;
  }
  const role = host.declName(a[1], site.arguments[1] ?? site, 'Anatomy role'),
    fn =
      host.run.fnInfo(a[2]) &&
      host.fnOf(a[2], site, 'producer/anatomy', 'subscribeParts needs a function.');
  let fnId: string | undefined;
  if (fn) {
    fnId = comp.nextId(`sub_${role}`);
    host.lowerFn(comp, fnId, `sub_${role}`, 'action', fn, 'unit', {
      argTypes: [host.internPart('parts', fam.id, role, site)],
    });
  } else {
    const ah = host.asHandle(a[2]);
    if (ah.kind === 'action') fnId = ah.id;
  }
  if (!fnId)
    rejectAnatomy(
      DIAGNOSTIC_CODES.anatomySubscription,
      site,
      'subscribeParts requires a callback or action handle.'
    );
  const subs = (meta.subscriptions ??= []),
    entry = { role, fn: fnId, source: host.spanOf(site) };
  subs.push(entry);
  return host.handle(
    { kind: 'sub-cancel', subs, entry },
    host.run.fn(() => {
      const i = subs.indexOf(entry);
      if (i >= 0) subs.splice(i, 1);
    })
  );
}

export function defOf(host: ProducerHost, comp: CompBuilder): object {
  const fns = new Map<string, (...a: unknown[]) => unknown>();
  const call = (path: string) =>
    fns.get(path) ??
    fns
      .set(
        path,
        host.authFn(`def.${path}`, (site, ...a) => defCall(host, comp, path, a, site))
      )
      .get(path)!;
  const ns = (n: string) =>
    new Proxy(host.run.obj(), {
      get: (_, m) => (typeof m === 'string' ? call(`${n}.${m}`) : undefined),
    });
  return host.run.obj(
    Object.fromEntries([...DEF_NS.map((n) => [n, ns(n)]), ...DEF_FNS.map((n) => [n, call(n)])])
  );
}

function defCall(
  host: ProducerHost,
  comp: CompBuilder,
  path: string,
  a: unknown[],
  site: ts.CallExpression
): unknown {
  const [ns, method] = path.includes('.') ? (path.split('.') as [string, string]) : ['', path];
  if (path === 'callbacks') return defineCallbacks(host, comp, a[0], site);
  if (path === 'derive' || path === 'action' || path === 'task')
    return defBehavior(host, comp, path, a, site);
  if (path === 'observe') return defObserve(host, comp, a, site);
  if (path === 'declareDecoration') {
    if (a.length) fail('producer/setup', site, 'declareDecoration takes no arguments.');
    const target = host.make({ kind: 'decoration' });
    (comp.decorations ??= new Map()).set(target, comp.nextId('decoration'));
    return target;
  }
  if (path === 'rule') return defRule(host, comp, a, site);
  if (path === 'state.define') return defStateDefine(host, comp, a, site);
  if (path === 'props.define') return defPropsDefine(host, comp, a, site);
  if (ns === 'expose') return defExpose(host, comp, method, a, site);
  if (ns === 'event' && (method === 'on' || method === 'onGlobal'))
    return defEvent(host, comp, method, a, site);
  if (ns === 'lifecycle') return defLifecycle(host, comp, method, a, site);
  if (ns === 'context') return defContext(host, comp, method, a, site);
  if (path === 'meta.preference') return defMetaPreference(host, comp, a, site);
  if (ns === 'view' && method === 'scroll') {
    const both = pick(a[0], 'mode') === 'both';
    for (const option of both ? ['preserveAnchor', 'follow'] : ['chrome']) {
      if (pick(a[0], option) !== undefined)
        rejectSource(
          DIAGNOSTIC_CODES.capabilityInput,
          'capability-input',
          host.at(a[0], option, site),
          both ? `scroll.${option} requires one axis.` : `scroll.${option} requires mode both.`
        );
    }
    return defScrollSurface(host, comp, site, a[0]);
  }
  if (ns === 'view' && method === 'focusRoving') {
    const cap = host.lowerCap(comp, 'focusRoving', site, a[0]);
    const roving = host.run.obj(
      Object.fromEntries(
        [...ROVING_MOVES, 'configure'].map((name) => [
          name,
          host.authFn(`focusRoving.${name}`, () => undefined),
        ])
      )
    );
    return host.handle({ kind: 'focus-roving', cap }, roving);
  }
  if (ns === 'view' && Object.hasOwn(CAPABILITY_REGISTRY, method))
    return defViewCapability(host, comp, method, a, site);
  if (ns === 'native' && Object.hasOwn(NATIVE_CAPS, method))
    return defNativeCapability(host, comp, method, a, site);
  if (ns === 'anatomy' && (method === 'claim' || method === 'subscribeParts'))
    return defAnatomy(host, comp, method, a, site);
  return fail('producer/setup', site, `The compiler does not know def.${path}.`);
}
