/**
 * Unified Vue 3 (`defineComponent` + `setup`) and Vue 2.6 (`Vue.extend` Options API)
 * emitter directly from Structured HIR v6 + CodeWriter + ts-common.
 */
import { capabilityReservedProps, capabilityTag, svgAttributeName } from '../capabilities.ts';
import {
  hasSlot,
  lookupDataType,
  viewNodes,
  type Behavior,
  type Binding,
  type CapabilityKind,
  type CapabilityUse,
  type ComponentBody,
  type ComponentIR,
  type DataRef,
  type InputBinding,
  type Stmt,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, analyzeComponent, type LoweredUnit } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import {
  CodeWriter,
  ImportBag,
  NameAllocator,
  memberAccessExpr as mem,
  propKey as pk,
  quoteStr as q,
} from './code-writer.ts';
import {
  anatomyThunk,
  buildAnatomyFamilies,
  checkRootConnections,
  emitAnatomyInterfaces,
  emitDataDecls,
  emitEquality,
  emitExpr,
  emitExternImports,
  emitLiteral,
  emitPartAliases,
  emitStmt,
  emitStmts,
  emitTsType,
  emitView,
  eventPropName,
  materialCandidateLit,
  materialSlotLit,
  type FamilyEmit,
  type HostHooks,
  type TsEmitContext,
  type TsEmitOptions,
} from './ts-common.ts';

export type VueTarget = 'vue3' | 'vue2';
export type EmitVueOptions = TsEmitOptions;

const SUP = '@proto.ui/compiler/support/';
const VUE3_RES = new Set(
  'key ref ref_for ref_key class style is slot onVnodeBeforeMount onVnodeMounted onVnodeBeforeUpdate onVnodeUpdated onVnodeBeforeUnmount onVnodeUnmounted'.split(
    ' '
  )
);
const VUE2_RES = new Set([
  'key',
  'ref',
  'slot',
  'slot-scope',
  'is',
  'class',
  'style',
  'handle',
  ...Object.getOwnPropertyNames(Object.prototype),
]);
const PRES = new Set<CapabilityKind>([
  'overlay',
  'positioning',
  'boundary',
  'focusScope',
  'geometry',
  'axis',
  'scroll',
  'window',
  'presence',
  'material',
]);
const NATIVE = new Set<CapabilityKind>(['text-control', 'image-view', 'file-picker']);
const SCALAR_READ: Record<string, string> = {
  bool: 'readBool',
  number: 'readNumber',
  unit: 'readUnit',
  text: 'readText',
  tokens: 'readTokens',
};
const TRAIT_TYPES: Record<string, [string, string]> = {
  instanceAssociations: ['control-label', 'InstanceAssociations'],
  puiTriggerParent: ['traits', 'TriggerRoute'],
  preferenceSource: ['preferences', 'WebPreferenceSource'],
  materialProvider: ['material', 'MaterialHostProvider'],
};
const CAP_CTORS: readonly [CapabilityKind, string, string, string][] = [
  ['overlay', 'overlay', 'OverlaySurface', '$overlay'],
  ['material', 'material', 'MaterialSurface', '$material'],
  ['window', 'viewport', 'WindowCoordinator', '$window'],
  ['presence', 'structural-presence', 'StructuralPresence', '$presence'],
  ['trigger', 'traits', 'TriggerRoute', '$triggerRoute'],
];

interface VueCell {
  member: string;
  type: string;
  fields: readonly string[];
}

const vueProp = (name: string) => name.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase());
const isComposite = (ir: ComponentIR, t: ValueType) =>
  t === 'tokens' || (lookupDataType(ir.types, t)?.kind ?? 'text-literal') !== 'text-literal';
const isTrustedScalar = (ir: ComponentIR, t: ValueType) =>
  t === 'bool' || t === 'number' || lookupDataType(ir.types, t)?.kind === 'text-literal';
const capInput = (cap: CapabilityUse | undefined, name: string) =>
  cap?.inputs.find((i) => i.name === name)?.fn;

function stmtHas(stmts: readonly Stmt[], pred: (s: Stmt) => boolean): boolean {
  return stmts.some(
    (s) =>
      pred(s) ||
      (s.kind === 'if' && (stmtHas(s.then, pred) || stmtHas(s.else, pred))) ||
      (s.kind === 'match' && s.cases.some((c) => stmtHas(c.body, pred)))
  );
}

function alwaysFails(stmts: readonly Stmt[]): boolean {
  for (const s of stmts) {
    if (s.kind === 'fail') return true;
    if (s.kind === 'return') return false;
    if (s.kind === 'if' && alwaysFails(s.then) && alwaysFails(s.else)) return true;
    if (s.kind === 'match' && s.cases.length > 0 && s.cases.every((c) => alwaysFails(c.body)))
      return true;
  }
  return false;
}

function withEnv<T>(
  ctx: TsEmitContext,
  hooks: Partial<HostHooks>,
  fnNames: Map<string, string> | undefined,
  run: () => T
): T {
  const prevHooks = ctx.hooks;
  const prevFns = ctx.fnNames;
  ctx.hooks = { ...prevHooks, ...hooks };
  if (fnNames) ctx.fnNames = fnNames;
  try {
    return run();
  } finally {
    ctx.hooks = prevHooks;
    ctx.fnNames = prevFns;
  }
}

/** Emit a runtime value validator/snapshot expression for a host-supplied value. */
function readValue(
  ctx: TsEmitContext,
  type: ValueType,
  raw: string,
  orig: string,
  trusted: boolean
): string {
  const val = (name: string) => ctx.imports.add(`${SUP}values`, name);
  if (SCALAR_READ[type])
    return trusted && (type === 'bool' || type === 'number')
      ? raw
      : `${val(SCALAR_READ[type]!)}(${raw}, ${orig})`;
  const dt = lookupDataType(ctx.ir.types, type);
  if (!dt) return raw;
  if (dt.kind === 'text-list') return `${val('readTextList')}(${raw}, ${orig})`;
  if (dt.kind === 'text-literal')
    return trusted ? raw : `${val('readEnum')}(${raw}, [${q(dt.value)}], ${orig})`;
  const ro = val('readObject');
  const ow = val('ownMember');
  const fields = (fs: readonly { name: string; type: ValueType }[]) =>
    fs
      .map(
        (f) =>
          `${pk(f.name)}: ${readValue(ctx, f.type, `${ow}($o, ${q(f.name)}, ${orig})`, `${orig} + ${q(`.${f.name}`)}`, false)}`
      )
      .join(', ');
  if (dt.kind === 'presence') {
    const inner = readValue(
      ctx,
      dt.value,
      `${ow}($o, "value", ${orig})`,
      `${orig} + ".value"`,
      false
    );
    return `(($x) => { const $o = ${ro}($x, ${orig}), $k = ${ow}($o, "kind", ${orig}); if ($k === "omitted") return ${val('omittedInput')}; if ($k === "present") return ${val('presentInput')}(${inner}); throw new (${val('HostValueError')})("present or omitted", ${orig}); })(${raw})`;
  }
  if (dt.kind === 'record')
    return `(($x) => { const $o = ${ro}($x, ${orig}); return Object.freeze({ ${fields(dt.fields)} }); })(${raw})`;
  if (dt.kind === 'tagged') {
    const arms = dt.cases
      .map((arm) => {
        const payload = lookupDataType(ctx.ir.types, arm.payload);
        const fs =
          payload?.kind === 'record' && payload.fields.length ? `, ${fields(payload.fields)}` : '';
        return `if ($k === ${q(arm.tag)}) return Object.freeze({ ${pk(dt.discriminant)}: ${q(arm.tag)} as const${fs} });`;
      })
      .join(' ');
    return `(($x) => { const $o = ${ro}($x, ${orig}), $k = ${ow}($o, ${q(dt.discriminant)}, ${orig}); ${arms} throw new (${val('HostValueError')})("a declared variant", ${orig}); })(${raw})`;
  }
  return raw;
}

/** Shared structured branch walker for if/match statements needing custom leaf lowering. */
function emitBranch(
  ctx: TsEmitContext,
  st: Extract<Stmt, { kind: 'if' | 'match' }>,
  w: CodeWriter,
  sc: NameAllocator,
  onBody: (stmts: readonly Stmt[], scope: NameAllocator) => void,
  forceElse = false,
  addBreak = true
): void {
  if (st.kind === 'if') {
    const hasElse = st.else.length > 0 || forceElse;
    w.block(
      `if (${emitExpr(ctx, st.test)}) {`,
      () => onBody(st.then, sc.scope()),
      hasElse ? '} else {' : '}'
    );
    if (hasElse) {
      w.indent(() => onBody(st.else, sc.scope()));
      w.line('}');
    }
    return;
  }
  const subj = st.value.kind === 'ref' ? emitExpr(ctx, st.value) : sc.take('matched');
  if (st.value.kind !== 'ref') w.line(`const ${subj} = ${emitExpr(ctx, st.value)};`);
  if (st.mode === 'presence') {
    const present = st.cases.find((c) => c.tag === 'present');
    const omitted = st.cases.find((c) => c.tag === 'omitted');
    const hasElse = Boolean(omitted?.body.length) || forceElse;
    w.block(
      `if (${subj}.kind === "present") {`,
      () => {
        const armScope = sc.scope();
        if (present?.binding) {
          const bind = armScope.take(present.binding.name);
          ctx.localNames.set(present.binding.id, bind);
          w.line(`const ${bind} = ${subj}.value;`);
        }
        onBody(present?.body ?? [], armScope);
      },
      hasElse ? '} else {' : '}'
    );
    if (hasElse) {
      w.indent(() => onBody(omitted?.body ?? [], sc.scope()));
      w.line('}');
    }
  } else {
    w.block(`switch (${mem(subj, st.discriminant ?? 'kind')}) {`, () => {
      for (const arm of st.cases) {
        w.block(`case ${q(arm.tag)}: {`, () => {
          const armScope = sc.scope();
          if (arm.binding) {
            const bind = armScope.take(arm.binding.name);
            ctx.localNames.set(arm.binding.id, bind);
            w.line(`const ${bind} = ${subj};`);
          }
          onBody(arm.body, armScope);
          if (addBreak) w.line('break;');
        });
      }
    });
  }
}

/** Validate Vue prop/model spellings and emit one Vue 3 or Vue 2.6 component body. */
function emitComponent(
  ctx: TsEmitContext,
  target: VueTarget,
  compName: string,
  keys: ReadonlyMap<string, string>,
  families: ReadonlyMap<string, FamilyEmit>,
  childNames: ReadonlyMap<string, string>,
  winKids: ReadonlySet<string>,
  externs: ReadonlyMap<string, string>,
  w: CodeWriter
): void {
  const { body, analysis } = ctx;
  const isVue3 = target === 'vue3';
  const evStyle = isVue3 ? 'camelCase' : 'kebab-case';
  const vue = (exp: string, typeOnly = false) => ctx.imports.add('vue', exp, exp, typeOnly);
  const sup = (mod: string, exp: string, typeOnly = false) =>
    ctx.imports.add(`${SUP}${mod}`, exp, exp, typeOnly);
  const tsType = (t: ValueType) => emitTsType(ctx, t);
  const cap = (kind: CapabilityKind) => body.capabilities.find((c) => c.kind === kind);
  const fnName = (id: string) => ctx.fnNames.get(id)!;

  // Validate Vue prop names, reserved keys, and controlled v-model bindings.
  if (!isVue3 && (body.controlled?.length ?? 0) > 1) {
    reject('host-lowering', body.controlled![1]!.source, 'Vue 2 has a single model option.', [
      body.id,
    ]);
  }
  const reserved = isVue3 ? VUE3_RES : VUE2_RES;
  const spellings = new Map<string, string>();
  for (const p of body.props) {
    const camel = vueProp(p.name);
    if (vueProp(camel) !== camel)
      unsupportedHostName(target, p.name, p.source, 'Vue normalizes this prop name again.', [p.id]);
    if (
      (isVue3 && p.name.startsWith('$')) ||
      (!isVue3 && /^[$_]/.test(camel)) ||
      reserved.has(p.name) ||
      reserved.has(camel)
    ) {
      unsupportedHostName(target, p.name, p.source, `${target} reserves prop ${q(p.name)}.`, [
        p.id,
      ]);
    }
    spellings.set(camel, p.id);
  }
  const sigByEvent = new Map(body.signals.map((s) => [eventPropName(s.name, evStyle), s]));
  if (isVue3) {
    const listenerNames = new Map<string, string>();
    for (const s of body.signals) {
      const evProp = vueProp(eventPropName(s.name, 'onCamelCase'));
      if (spellings.has(evProp))
        unsupportedHostName(
          target,
          evProp,
          ctx.propsById.get(spellings.get(evProp)!)!.source,
          `Prop ${q(evProp)} collides with signal ${q(s.name)}.`,
          [spellings.get(evProp)!, s.id]
        );
      const prev = listenerNames.get(evProp);
      if (prev)
        unsupportedHostName(target, evProp, s.source, `Two signals claim ${q(evProp)}.`, [
          prev,
          s.id,
        ]);
      listenerNames.set(evProp, s.id);
    }
  }
  const controlled = new Map<string, { declared: string; update: string }>();
  for (const pair of body.controlled ?? []) {
    const prop = ctx.propsById.get(pair.prop)!;
    const sig = ctx.signalsById.get(pair.signal)!;
    const update = `update:${vueProp(prop.name)}`;
    const declared = eventPropName(sig.name, evStyle);
    if (isVue3) {
      const clash = sigByEvent.get(update);
      if (clash && clash.id !== pair.signal) {
        unsupportedHostName(
          target,
          prop.name,
          pair.source,
          `Signal ${q(clash.name)} claims ${q(update)}.`,
          [pair.prop, clash.id]
        );
      }
      const listener = vueProp(eventPropName(update, 'onCamelCase'));
      if (spellings.has(listener)) {
        unsupportedHostName(
          target,
          prop.name,
          pair.source,
          `v-model listener ${q(listener)} collides with prop.`,
          [spellings.get(listener)!, pair.prop]
        );
      }
    }
    controlled.set(pair.signal, { declared, update });
  }

  // Derive body capabilities, reactive storage layout, and hygienic names.
  checkRootConnections(body, target);
  const behaviors = new Map(body.behaviors.map((b) => [b.binding.id, b]));
  const hasPres = body.capabilities.some((c) => PRES.has(c.kind));
  const nativeCap = body.capabilities.find((c) => NATIVE.has(c.kind));
  const traitNames = capabilityReservedProps(body.capabilities, target);
  const traitProps: [string, string][] = traitNames.map((n) => [
    n,
    sup(TRAIT_TYPES[n]![0], TRAIT_TYPES[n]![1], true),
  ]);
  const hasInputs = body.props.length > 0 || body.projections.length > 0 || traitProps.length > 0;
  const focusCmd = cap('focus')?.meta?.command;
  const resetCmd = nativeCap?.meta?.reset;
  const hasHandle =
    body.projections.length > 0 ||
    body.actions.length > 0 ||
    typeof focusCmd === 'string' ||
    typeof resetCmd === 'string';
  let hasActivate = false;
  for (const n of viewNodes(body.view)) if (n.kind === 'element' && n.activate) hasActivate = true;
  const allConns = body.connections ?? [];
  const plainRoot =
    !hasPres &&
    !nativeCap &&
    !body.unmounted?.length &&
    !body.tasks.some((t) => t.lifetime === 'view') &&
    !body.capabilities.some((c) =>
      ['focus', 'accessible', 'preferences', 'trigger', 'control-label', 'anatomy'].includes(c.kind)
    );
  const loneBtn =
    plainRoot &&
    body.view.kind === 'element' &&
    body.view.tag === 'button' &&
    allConns.length === 1 &&
    allConns[0]!.event === 'press.commit' &&
    !allConns[0]!.response
      ? allConns[0]!
      : undefined;
  const conns = loneBtn ? [] : allConns;
  if (loneBtn) hasActivate = true;
  const needsInputView =
    hasPres ||
    Boolean(nativeCap) ||
    body.tasks.some((t) => t.lifetime === 'view') ||
    conns.length > 0 ||
    Boolean(body.unmounted?.length) ||
    body.capabilities.some(
      (c) =>
        ['focus', 'preferences', 'trigger', 'control-label', 'anatomy'].includes(c.kind) ||
        (c.kind === 'accessible' && Boolean(c.callback))
    );
  const prefCap = cap('preferences'),
    matCap = cap('material'),
    labelCap = cap('control-label'),
    trigCap = cap('trigger');
  const matRules = body.capabilities.filter((c) => c.kind === 'material-rule');
  const prefItems = Array.isArray(prefCap?.meta?.items)
    ? (prefCap.meta.items as { key?: string }[]).map((x) => x.key ?? '').filter(Boolean)
    : [];
  const triggerBodies = new Set(
    [ctx.ir, ...ctx.ir.components]
      .filter((b) => b.capabilities.some((c) => c.kind === 'trigger'))
      .map((b) => b.id)
  );
  const hasTriggerChild = [...viewNodes(body.view)].some(
    (n) => n.kind === 'child' && triggerBodies.has(n.component)
  );
  const fixedProps = body.props.filter((p) => p.controlMode === 'fixed-instance');
  const hasActions = body.behaviors.some(
    (b) => b.phase === 'action' && analysis.reachedBehaviors.has(b.binding.id)
  );
  const needsOwner =
    hasActions ||
    body.tasks.length > 0 ||
    Boolean(body.observers?.length) ||
    Boolean(body.unmounted?.length) ||
    needsInputView ||
    fixedProps.length > 0 ||
    hasActivate;

  const projType = ctx.names.take(`${compName}Projection`);
  const handleType = ctx.names.take(`${compName}Handle`);
  const inputsType = ctx.names.take(`${compName}Inputs`);
  const checkFixed = ctx.names.take(`check${compName}Fixed`);
  const vmNames = new NameAllocator([
    ...VUE2_RES,
    ...body.props.map((p) => vueProp(p.name)),
    ...traitNames,
    ...(body.projections.length ? ['appearance'] : []),
  ]);
  const vue2DataKey = vmNames.take('proto');
  const vue2StateKey = vmNames.take('protoS');
  const fkScope = new NameAllocator();
  const tkScope = new NameAllocator();
  const claims = body.capabilities
    .filter(
      (c) =>
        c.kind === 'anatomy' &&
        typeof c.meta?.family === 'string' &&
        typeof c.meta?.role === 'string'
    )
    .map((c) => {
      const family = families.get(c.meta!.family as string)!,
        role = c.meta!.role as string;
      const subs = (Array.isArray(c.meta?.subscriptions) ? c.meta.subscriptions : []).filter(
        (x): x is { role: string; fn: string } =>
          Boolean(
            x &&
            typeof x === 'object' &&
            typeof (x as { role?: unknown }).role === 'string' &&
            typeof (x as { fn?: unknown }).fn === 'string'
          )
      );
      return {
        family,
        role,
        roleSpec: family.family.roles.find((r) => r.name === role)!,
        injected: (isVue3 ? ctx.names : vmNames).take(`puiInj_${family.slot}`),
        subs,
      };
    });
  const nonRootClaims = claims.filter((c) => c.role !== 'root');
  const rootClaims = claims.filter((c) => c.role === 'root');
  const fieldKeys = new Map(body.fields.map((f) => [f.binding.id, fkScope.take(f.binding.name)]));
  const cells: VueCell[] = [];
  const cellByField = new Map<string, VueCell>();
  for (const fields of analysis.publicationCells) {
    const cell: VueCell = {
      member: ctx.names.take('stateCell'),
      type: ctx.names.take(`${compName}State`),
      fields,
    };
    cells.push(cell);
    for (const fid of fields) cellByField.set(fid, cell);
  }
  const fieldMembers = new Map<string, string>();
  const ctxMembers = new Map<string, string>();
  for (const f of body.fields)
    if (!cellByField.has(f.binding.id))
      fieldMembers.set(f.binding.id, ctx.names.take(`st_${f.binding.name}`));
  for (const c of body.consumes)
    ctxMembers.set(c.binding.id, (isVue3 ? ctx.names : vmNames).take(`ctx_${c.binding.name}`));
  const taskKeys = new Map(
    body.tasks.map((t) => [t.fn, tkScope.take(behaviors.get(t.fn)!.binding.name)])
  );
  for (const a of body.actions)
    if (!ctx.fnNames.has(a.fn)) ctx.fnNames.set(a.fn, ctx.names.take(`act_${a.name}`));
  for (const b of body.behaviors)
    if (!ctx.fnNames.has(b.binding.id))
      ctx.fnNames.set(
        b.binding.id,
        ctx.names.take(`${b.phase === 'action' ? 'act' : 'fn'}_${b.binding.name}`)
      );

  const styleType = isVue3 ? vue('CSSProperties', true) : 'Partial<CSSStyleDeclaration>';
  const numCell = (fid: string) =>
    !isVue3 &&
    !cellByField.has(fid) &&
    analysis.writtenFields.has(fid) &&
    ctx.fieldsById.get(fid)!.binding.type === 'number';
  const hasReactive =
    cells.length > 0 ||
    body.fields.some(
      (f) => !cellByField.has(f.binding.id) && analysis.writtenFields.has(f.binding.id)
    );
  const simpleAlive = !needsOwner && hasHandle;
  const hasWatch = analysis.observers.inputDependencies.length > 0;
  const watchTraits = !isVue3 && Boolean(prefCap || matCap || labelCap);
  const hasMount = needsInputView || body.created.length > 0;
  const hasAct = needsInputView || hasActivate;
  const hasDispose = needsOwner || simpleAlive;
  const propsSrc = isVue3 ? '$props' : '$vm';
  const rootEl = isVue3
    ? '$inputRoot.value'
    : cap('overlay')
      ? '($vm.$refs.overlaySurface as HTMLElement)'
      : '$vm.$el';
  const refresh = isVue3 ? '$refresh' : '() => $vm.$forceUpdate()';
  const readCtx = (cid: string) =>
    isVue3 ? `${ctxMembers.get(cid)!}()` : `${mem('$vm', ctxMembers.get(cid)!)}()`;
  const cellExpr = (c: VueCell) => (isVue3 ? `${c.member}.value` : `$st.${c.member}`);
  const readField = (fid: string): string => {
    const c = cellByField.get(fid);
    if (c) return mem(cellExpr(c), fieldKeys.get(fid)!);
    const m = fieldMembers.get(fid)!;
    if (!analysis.writtenFields.has(fid)) return m;
    return isVue3 ? `${m}.value` : numCell(fid) ? `$st.${m}.value` : `$st.${m}`;
  };
  const writeField = (fid: string, val: string, sc: NameAllocator): void => {
    const m = fieldMembers.get(fid)!;
    if (isVue3) {
      w.line(`${m}.value = ${val};`);
      return;
    }
    if (!numCell(fid)) {
      w.line(`$st.${m} = ${val};`);
      return;
    }
    const nv = sc.take('nextNum');
    w.line(
      `const ${nv} = ${val}; if (!Object.is($st.${m}.value, ${nv})) $st.${m} = Object.freeze({ value: ${nv} });`
    );
  };
  const transitivePure = (roots: Iterable<string>, includeRoots = false): Behavior[] => {
    const seen = new Set<string>(),
      out: Behavior[] = [];
    const visit = (id: string, isRoot = true) => {
      if (seen.has(id)) return;
      seen.add(id);
      for (const dep of analysis.behaviors.get(id)?.calls ?? []) {
        const b = behaviors.get(dep);
        if (b && (b.phase === 'pure' || b.phase === 'init')) visit(dep, false);
      }
      const fn = behaviors.get(id);
      if ((!isRoot || includeRoots) && fn && (fn.phase === 'pure' || fn.phase === 'init'))
        out.push(fn);
    };
    for (const id of roots) visit(id, true);
    return out;
  };
  const emitPureFn = (
    fn: Behavior,
    name: string,
    hooks: Partial<HostHooks>,
    fnMap: Map<string, string>,
    sc: NameAllocator
  ) => {
    const ps = fn.params
      .map((p) => {
        const n = sc.take(p.name);
        ctx.localNames.set(p.id, n);
        return `${n}: ${tsType(p.type)}`;
      })
      .join(', ');
    const ret = tsType(fn.binding.type);
    withEnv(ctx, hooks, fnMap, () => {
      if (fn.body.length === 1 && fn.body[0]!.kind === 'return' && fn.body[0]!.value)
        w.line(`const ${name} = (${ps}): ${ret} => ${emitExpr(ctx, fn.body[0]!.value)};`);
      else
        w.block(`const ${name} = (${ps}): ${ret} => {`, () => emitStmts(ctx, fn.body, w, sc), '};');
    });
  };
  const emitStagedPures = (
    roots: string | readonly string[],
    staged: ReadonlySet<string>,
    hooks: Partial<HostHooks>,
    sc: NameAllocator,
    includeRoots = false
  ): Map<string, string> => {
    const fnMap = new Map(ctx.fnNames);
    if (!staged.size) return fnMap;
    for (const pf of transitivePure(typeof roots === 'string' ? [roots] : roots, includeRoots)) {
      if (![...(analysis.behaviors.get(pf.binding.id)?.reads ?? [])].some((r) => staged.has(r)))
        continue;
      const lp = sc.take(pf.binding.name);
      fnMap.set(pf.binding.id, lp);
      emitPureFn(pf, lp, hooks, fnMap, sc.scope());
    }
    return fnMap;
  };
  const emitObsBefore = (
    obs: ReturnType<typeof affectedObservers>,
    sc: NameAllocator,
    fnMap?: Map<string, string>
  ) => {
    const prior = new Map<string, string>();
    for (const o of obs)
      for (const id of o.watched)
        if (!prior.has(id)) {
          const pv = sc.take('prevObs');
          prior.set(id, pv);
          w.line(`const ${pv} = ${fnMap?.get(id) ?? fnName(id)}();`);
        }
    return prior;
  };
  const emitObsAfter = (
    obs: ReturnType<typeof affectedObservers>,
    prior: Map<string, string>,
    sc: NameAllocator,
    fnMap?: Map<string, string>
  ) => {
    if (!obs.length) return;
    const oc = sup('actions', 'observeCallback');
    const chg = new Map<string, string>();
    for (const [id, pv] of prior) {
      const cv = sc.take('chgObs');
      chg.set(id, cv);
      w.line(
        `const ${cv} = !${emitEquality(ctx, behaviors.get(id)!.binding.type, pv, `${fnMap?.get(id) ?? fnName(id)}()`, true)};`
      );
    }
    for (const o of obs)
      w.line(`if (${o.watched.map((id) => chg.get(id)!).join(' || ')}) ${oc}(${fnName(o.fn)}());`);
  };
  const emitPublish = (
    writes: readonly { field: string; value: string }[],
    sc: NameAllocator,
    skipObs = false
  ) => {
    if (!writes.length) return;
    const obs = skipObs
      ? []
      : affectedObservers(
          analysis.observers,
          writes.map((x) => x.field)
        );
    const prior = emitObsBefore(obs, sc);
    const doneCells = new Set<VueCell>();
    for (const item of writes) {
      const cell = cellByField.get(item.field);
      if (!cell) {
        const f = ctx.fieldsById.get(item.field)!;
        if (isComposite(ctx.ir, f.binding.type)) {
          const nv = sc.take('next');
          w.line(`const ${nv} = ${item.value};`);
          w.block(
            `if (!${emitEquality(ctx, f.binding.type, readField(item.field), nv, true)}) {`,
            () => writeField(item.field, nv, sc)
          );
        } else writeField(item.field, item.value, sc);
        continue;
      }
      if (doneCells.has(cell)) continue;
      doneCells.add(cell);
      const held = cellExpr(cell),
        vals: string[] = [],
        checks: string[] = [];
      for (const fid of cell.fields) {
        const own = writes.find((x) => x.field === fid);
        if (!own) continue;
        const k = fieldKeys.get(fid)!;
        checks.push(
          `!${emitEquality(ctx, ctx.fieldsById.get(fid)!.binding.type, mem(held, k), own.value, true)}`
        );
        vals.push(`${pk(k)}: ${own.value}`);
      }
      w.line(
        `if (${checks.join(' || ')}) ${held} = Object.freeze({ ${vals.length === cell.fields.length ? '' : `...${held}, `}${vals.join(', ')} });`
      );
    }
    emitObsAfter(obs, prior, sc);
    if (hasPres) w.line('$pubView();');
    if (nativeCap) w.line('$syncNative();');
  };

  // Emit component-scoped interfaces and fixed-instance presence validator.
  if (body.projections.length) {
    w.block(`interface ${projType} {`, () => {
      for (const p of body.projections)
        w.line(`readonly ${pk(p.name)}: ${tsType(behaviors.get(p.fn)!.binding.type)};`);
    });
  }
  if (hasHandle) {
    const AD = body.actions.length ? sup('actions', 'ActionDispatch', true) : '';
    w.block(
      `interface ${handleType}${body.projections.length ? ` extends ${projType}` : ''} {`,
      () => {
        for (const a of body.actions)
          w.line(
            `${pk(a.name)}(${behaviors
              .get(a.fn)!
              .params.map((p, i) => `a${i}: ${tsType(p.type)}`)
              .join(', ')}): ${AD};`
          );
        if (typeof focusCmd === 'string')
          w.line(`${pk(focusCmd)}(options?: ${sup('traits', 'FocusRequestOptions', true)}): void;`);
        if (typeof resetCmd === 'string') w.line(`${pk(resetCmd)}(): void;`);
      }
    );
  }
  if (hasInputs) {
    w.block(`interface ${inputsType} {`, () => {
      for (const p of body.props) w.line(`readonly ${pk(p.name)}: ${tsType(p.type)};`);
      for (const [n, tn] of traitProps) w.line(`readonly ${pk(n)}?: ${tn};`);
      if (body.projections.length)
        w.line(`readonly appearance?: (p: ${projType}) => ${styleType};`);
    });
  }
  for (const c of cells) {
    w.block(`interface ${c.type} {`, () => {
      for (const fid of c.fields)
        w.line(
          `readonly ${pk(fieldKeys.get(fid)!)}: ${tsType(ctx.fieldsById.get(fid)!.binding.type)};`
        );
    });
  }
  if (fixedProps.length) {
    const Err = sup('values', 'HostValueError');
    w.block(`function ${checkFixed}($b: ${inputsType}, $a: ${inputsType}): void {`, () => {
      for (const p of fixedProps) {
        w.line(
          `if (${mem('$b', p.name)}.kind !== ${mem('$a', p.name)}.kind) throw new ${Err}("the same input presence for this instance", ${q(`${compName}.${p.name}`)});`
        );
      }
    });
  }

  const readHostProp = (prop: InputBinding, raw: string): string => {
    const dt = lookupDataType(ctx.ir.types, prop.type);
    const payload = dt?.kind === 'presence' ? dt.value : undefined;
    const inner = payload ?? prop.type;
    const orig = q(`${compName}.${prop.name}`);
    const trusted = ctx.trustedHostTypes && !prop.options && isTrustedScalar(ctx.ir, inner);
    const val = prop.options
      ? `${sup('values', 'readEnum')}(${raw}, [${prop.options.map(q).join(', ')}], ${orig})`
      : readValue(ctx, inner, raw, orig, trusted);
    if (trusted && payload === undefined) return val;
    const present = payload === undefined ? val : `${sup('values', 'presentInput')}(${val})`;
    const omitted =
      payload !== undefined
        ? sup('values', 'omittedInput')
        : prop.default !== undefined
          ? emitLiteral(prop.default)
          : `${sup('values', 'missingInput')}(${orig})`;
    return `(((${raw}) as unknown) === undefined ? ${omitted} : ${present})`;
  };

  // Emit unified setup() (Vue 3) / data() (Vue 2) runtime closure.
  const emitBodyClosure = () => {
    if (!isVue3) w.line('const $vm = this;');
    const emits = new Map<string, string>();
    if (isVue3) {
      for (const s of body.signals) {
        const en = ctx.names.take(`emit_${s.name}`);
        emits.set(s.id, en);
        const dec = eventPropName(s.name, 'camelCase'),
          pair = controlled.get(s.id);
        const pm = s.type === 'unit' ? '' : `v: ${tsType(s.type)}`,
          ag = s.type === 'unit' ? '' : ', v';
        w.line(
          `const ${en} = (${pm}) => ${pair && pair.update !== dec ? `{ $emit(${q(dec)}${ag}); $emit(${q(pair.update)}${ag}); }` : `$emit(${q(dec)}${ag})`};`
        );
      }
    }
    const emitSig = (s: Binding, v: string) =>
      isVue3
        ? `${emits.get(s.id)!}(${s.type === 'unit' ? '' : v})`
        : `$vm.$emit(${q(eventPropName(s.name, 'kebab-case'))}${s.type === 'unit' ? '' : `, ${v}`})`;

    if (hasInputs) {
      const app = body.projections.length
        ? [
            `appearance: ${ctx.trustedHostTypes ? `${propsSrc}.appearance` : `${sup('values', 'readCallback')}(${propsSrc}.appearance, ${q(`${compName}.appearance`)})`}`,
          ]
        : [];
      const rec = [
        ...body.props.map(
          (p) => `${pk(p.name)}: ${readHostProp(p, mem(propsSrc, vueProp(p.name)))}`
        ),
        ...traitProps.map(([n]) => `${pk(n)}: ${mem(propsSrc, n)}`),
        ...app,
      ].join(', ');
      w.line(`const $read = (): ${inputsType} => ({ ${rec} });`);
      w.line(
        `const $published = ${fixedProps.length ? `${sup('values', 'acceptedInputs')}($read, ${checkFixed})` : '$read'}; let $inputs!: ${inputsType};`
      );
    }
    if (needsOwner)
      w.line(
        `const $owner = new (${sup('actions', 'LiveInputs')})(${hasInputs ? '$published' : '() => undefined'});`
      );
    else if (simpleAlive) w.line('let $alive = true;');
    if (hasActivate) w.line('let $viewActive = true;');
    if (hasPres)
      w.line(
        `const $geometry = new (${sup('view-geometry', 'ViewGeometry')})(${cap('geometry')?.mode ? q(cap('geometry')!.mode!) : ''});`
      );
    for (const [k, mod, ctor, local] of CAP_CTORS)
      if (cap(k)) w.line(`const ${local} = new (${sup(mod, ctor)})();`);
    if (prefCap)
      w.line(
        `const $preferences = new (${sup('preferences', 'PreferenceObserver')})([${prefItems.map(q).join(', ')}]);`
      );
    if (labelCap)
      w.line(`const $labelParticipant = ${sup('control-label', 'createLabelParticipant')}();`);
    if (cap('focus')) w.line(`const $focusTarget = ${sup('traits', 'createFocusTarget')}();`);
    for (const c of claims) {
      w.line(
        `const $${c.family.slot} = new (${sup('anatomy', 'PartParticipant')})<${c.family.table}, ${q(c.role)}>(${q(c.role)}, ${c.role === 'root'});`
      );
      if (c.role !== 'root') {
        if (isVue3)
          w.line(
            `const ${c.injected} = ${vue('inject')}(${c.family.channel}, undefined); $${c.family.slot}.bind(${c.injected});`
          );
        else w.line(`$${c.family.slot}.bind(${mem('$vm', c.injected)});`);
      }
    }
    if (isVue3) {
      if (labelCap)
        w.line(
          `${vue('watch')}(() => ${propsSrc}.instanceAssociations, (v) => $labelParticipant.update(v), { immediate: true });`
        );
      if (prefCap)
        w.line(
          `${vue('watch')}(() => ${propsSrc}.preferenceSource, (v) => $preferences.update(v), { immediate: true });`
        );
      if (matCap)
        w.line(
          `${vue('watch')}(() => [${propsSrc}.preferenceSource, ${propsSrc}.materialProvider] as const, ([ps, mp]) => $material.update(ps, mp));`
        );
    }
    if (nativeCap) {
      const factory =
        nativeCap.kind === 'text-control'
          ? 'createTextControl'
          : nativeCap.kind === 'image-view'
            ? 'createImageView'
            : 'createFilePicker';
      w.line(`const $nativeControl = ${sup('native-controls', factory)}();`);
    }
    if (isVue3) {
      for (const c of body.consumes) {
        const dbg = ctx.ir.keys.find((k) => k.binding.id === c.key)!.debugName;
        w.line(
          `const ${ctxMembers.get(c.binding.id)!} = ${sup('context', 'requireProvider')}(${vue('inject')}(${keys.get(c.key)!}, undefined), ${q(dbg)}, ${q(`${compName}.${c.binding.name}`)});`
        );
      }
    }

    // Initialize fields in declaration order, then construct reactive refs/cells.
    if (hasInputs && body.fields.some((f) => analysis.behaviors.get(f.init)?.readsInputs))
      w.line('$inputs = $published();');
    const initVars = new Map<string, string>(),
      initPures = new Map<string, string>();
    const initHooks: Partial<HostHooks> = {
      readProp: (p) => mem('$inputs', p.name),
      readState: (f) => initVars.get(f.binding.id)!,
      readCapture: (f) => initVars.get(f.binding.id)!,
      readContext: (c) => readCtx(c.binding.id),
    };
    for (const pf of transitivePure(body.fields.map((f) => f.init))) {
      const pn = ctx.names.take(`i_${pf.binding.name}`);
      initPures.set(pf.binding.id, pn);
      emitPureFn(pf, pn, initHooks, initPures, ctx.names.scope());
    }
    for (const f of body.fields) {
      const ft = tsType(f.binding.type),
        initFn = behaviors.get(f.init)!;
      const lv =
        !cellByField.has(f.binding.id) && !analysis.writtenFields.has(f.binding.id)
          ? fieldMembers.get(f.binding.id)!
          : ctx.names.take(`init_${f.binding.name}`);
      withEnv(ctx, initHooks, initPures, () => {
        if (initFn.body.length === 1 && initFn.body[0]!.kind === 'return' && initFn.body[0]!.value)
          w.line(`const ${lv}: ${ft} = ${emitExpr(ctx, initFn.body[0]!.value)};`);
        else
          w.block(
            `const ${lv}: ${ft} = (() => {`,
            () => emitStmts(ctx, initFn.body, w, ctx.names.scope()),
            '})();'
          );
      });
      initVars.set(f.binding.id, lv);
    }
    if (isVue3) {
      for (const c of cells)
        w.line(
          `const ${c.member} = ${vue('shallowRef')}<${c.type}>(Object.freeze({ ${c.fields.map((fid) => `${pk(fieldKeys.get(fid)!)}: ${initVars.get(fid)!}`).join(', ')} }));`
        );
      for (const f of body.fields) {
        if (!cellByField.has(f.binding.id) && analysis.writtenFields.has(f.binding.id)) {
          w.line(
            `const ${fieldMembers.get(f.binding.id)!} = ${vue('shallowRef')}<${tsType(f.binding.type)}>(${initVars.get(f.binding.id)!});`
          );
        }
      }
    } else if (hasReactive) {
      const tEntries: string[] = [],
        vEntries: string[] = [];
      for (const c of cells) {
        tEntries.push(`${c.member}: ${c.type}`);
        vEntries.push(
          `${c.member}: Object.freeze({ ${c.fields.map((fid) => `${pk(fieldKeys.get(fid)!)}: ${initVars.get(fid)!}`).join(', ')} })`
        );
      }
      for (const f of body.fields) {
        if (cellByField.has(f.binding.id) || !analysis.writtenFields.has(f.binding.id)) continue;
        const m = fieldMembers.get(f.binding.id)!,
          ft = tsType(f.binding.type),
          iv = initVars.get(f.binding.id)!;
        tEntries.push(numCell(f.binding.id) ? `${m}: { readonly value: number }` : `${m}: ${ft}`);
        vEntries.push(
          numCell(f.binding.id) ? `${m}: Object.freeze({ value: ${iv} })` : `${m}: ${iv}`
        );
      }
      w.line(`const $st: { ${tEntries.join('; ')} } = { ${vEntries.join(', ')} };`);
    }

    const liveHooks: Partial<HostHooks> = {
      readProp: (p) => mem('$inputs', p.name),
      readState: (f) => readField(f.binding.id),
      readCapture: (f) => readField(f.binding.id),
      readContext: (c) => readCtx(c.binding.id),
      anatomyPart: (famId) => `$${families.get(famId)!.slot}`,
    };
    for (const fn of body.behaviors) {
      if (fn.phase === 'pure' && analysis.reachedBehaviors.has(fn.binding.id))
        emitPureFn(fn, fnName(fn.binding.id), liveHooks, ctx.fnNames, ctx.names.scope());
    }
    if (hasPres) {
      w.block(
        'const $pubView = (): number => {',
        () =>
          withEnv(ctx, liveHooks, ctx.fnNames, () => {
            if (hasInputs) w.line('$inputs = $owner.read();');
            const g = cap('geometry');
            const ordered = g
              ? ['revision', 'request'].flatMap((n) => g.inputs.filter((i) => i.name === n))
              : body.capabilities.filter((c) => PRES.has(c.kind)).flatMap((c) => c.inputs);
            const vals = ordered.map((i) => `${fnName(i.fn)}()`);
            if (!g && matCap) {
              for (const r of matRules)
                if (capInput(r, 'when')) vals.push(`${fnName(capInput(r, 'when')!)}()`);
              const st =
                body.view.kind === 'element'
                  ? body.view.style
                    ? `${fnName(body.view.style)}()`
                    : undefined
                  : undefined;
              const rules =
                body.view.kind === 'element'
                  ? body.capabilities.filter((c) => c.kind === 'style-rule')
                  : [];
              const cls = rules.length
                ? `${sup('traits', 'mergeTwTokensV0')}([${[...(st ? [`...${st}`] : []), ...rules.map((r) => `...(${fnName(capInput(r, 'when')!)}() ? ${fnName(capInput(r, 'style')!)}() : [])`)].join(', ')}]).tokens`
                : st;
              if (cls) vals.push(`${cls}.join(" ")`);
              vals.push('$inputs.preferenceSource', '$inputs.materialProvider');
            }
            w.line(
              `const $rev = ${g ? (vals[0] ?? '0') : `$geometry.revisionFor(${vals.join(', ')})`};`
            );
            w.line(`$geometry.${g ? 'publish' : 'publishInputs'}(${vals.join(', ')});`);
            w.line('return $rev;');
          }),
        '};'
      );
    }
    if (nativeCap) {
      w.block(
        'const $syncNative = (): void => {',
        () =>
          withEnv(ctx, liveHooks, ctx.fnNames, () => {
            if (hasInputs) w.line('$inputs = $owner.read();');
            w.line(
              `$nativeControl.update({ ${nativeCap.inputs.map((i) => `${pk(i.name)}: ${fnName(i.fn)}()`).join(', ')} });`
            );
          }),
        '};'
      );
    }

    // Emit owned task runners and OwnedTaskGroup registry.
    if (body.tasks.length) {
      const TC = sup('owned-tasks', 'TaskControl', true),
        TE = sup('owned-tasks', 'TaskExit', true);
      const OTG = sup('owned-tasks', 'OwnedTaskGroup'),
        da = sup('actions', 'dispatchAction'),
        fa = sup('actions', 'finishAction');
      const chk = sup('owned-tasks', 'checkTaskResult');
      const taskDecls: {
        key: string;
        policy: string;
        lifetime?: string;
        wids: string[];
        vt: string;
        ret: string;
        needIn: boolean;
      }[] = [];
      withEnv(ctx, liveHooks, ctx.fnNames, () => {
        for (const task of body.tasks) {
          const fn = behaviors.get(task.fn)!,
            f = analysis.behaviors.get(task.fn)!,
            key = taskKeys.get(task.fn)!;
          const wids = body.fields.map((x) => x.binding.id).filter((id) => f.writes.has(id));
          const ret = tsType(fn.binding.type);
          const vt = wids.length
            ? `{ ${wids.map((id) => `${pk(fieldKeys.get(id)!)}: ${tsType(ctx.fieldsById.get(id)!.binding.type)}`).join('; ')} }`
            : 'undefined';
          const needIn =
            hasInputs &&
            (f.readsInputs ||
              affectedObservers(analysis.observers, wids).some((o) =>
                o.watched.some((id) => analysis.behaviors.get(id)?.readsInputs)
              ));
          taskDecls.push({
            key,
            policy: task.policy,
            lifetime: task.lifetime,
            wids,
            vt,
            ret,
            needIn,
          });
          const sc = ctx.names.scope();
          const ps = fn.params.map((p) => {
            const n = sc.take(p.name);
            ctx.localNames.set(p.id, n);
            return `${n}: ${tsType(p.type)}`;
          });
          w.block(
            `const $run_${key} = ($view: ${vt}, $task: ${TC}<${vt}, ${ret}>${ps.length ? `, ${ps.join(', ')}` : ''}): ${TE}<${vt}, ${ret}> => {`,
            () => {
              w.line('let $tv = $view;');
              const wSet = new Set(wids);
              const tHooks: Partial<HostHooks> = {
                readState: (x) =>
                  wSet.has(x.binding.id)
                    ? mem('$tv', fieldKeys.get(x.binding.id)!)
                    : readField(x.binding.id),
                writeState: (id, val) => `${mem('$tv', fieldKeys.get(id)!)} = ${val}`,
              };
              const fnMap = emitStagedPures(fn.binding.id, wSet, tHooks, sc);
              const seq = (
                stmts: readonly Stmt[],
                i: number,
                cur: NameAllocator,
                done: () => void
              ): void => {
                if (i >= stmts.length) {
                  done();
                  return;
                }
                const st = stmts[i]!,
                  rest = stmts.slice(i + 1);
                const mkCont = () => {
                  if (!rest.length) return done;
                  const cn = cur.take('cont');
                  w.block(
                    `const ${cn} = ($nv: ${vt}, $nt: ${TC}<${vt}, ${ret}>): ${TE}<${vt}, ${ret}> => {`,
                    () => {
                      w.line('$tv = $nv; $task = $nt;');
                      seq(rest, 0, cur.scope(), done);
                    },
                    '};'
                  );
                  return () => w.line(`return ${cn}($tv, $task);`);
                };
                if (st.kind === 'await') {
                  const ext = ctx.externsById.get(st.extern)!;
                  const avs = st.args.map((arg) => {
                    const v = cur.take('arg');
                    w.line(`const ${v} = ${emitExpr(ctx, arg)};`);
                    return v;
                  });
                  const cmd =
                    ext.intrinsic === 'delay'
                      ? `${sup('owned-tasks', 'ownedDelay')}(${avs[0]!}, $sig)`
                      : `${chk}(${externs.get(ext.binding.id)!}(${[...avs, '$sig'].join(', ')}), ($v) => ${readValue(ctx, ext.binding.type, '$v', q(ext.name), false)})`;
                  const rn = st.binding ? cur.take(st.binding.name) : '_r';
                  if (st.binding) ctx.localNames.set(st.binding.id, rn);
                  w.block(
                    `return $task.await(($sig) => ${cmd}, ($nv, $nt, ${rn}) => {`,
                    () => {
                      w.line('$tv = $nv; $task = $nt;');
                      seq(stmts, i + 1, cur, done);
                    },
                    '});'
                  );
                } else if (st.kind === 'return')
                  w.line(
                    `return $task.complete(${st.value ? emitExpr(ctx, st.value) : 'undefined'});`
                  );
                else if (st.kind === 'fail')
                  w.line(
                    `throw new (${sup('actions', 'ActionFailure')})(${q(st.reason)}, { file: ${q(st.source.file)}, start: ${st.source.start}, end: ${st.source.end} });`
                  );
                else if (
                  (st.kind === 'if' || st.kind === 'match') &&
                  stmtHas(
                    [st],
                    (x) => x.kind === 'await' || x.kind === 'return' || x.kind === 'fail'
                  )
                ) {
                  const isAsync = stmtHas([st], (x) => x.kind === 'await');
                  const end = isAsync ? mkCont() : () => {};
                  emitBranch(ctx, st, w, cur, (b, s) => seq(b, 0, s, end), isAsync, !isAsync);
                  if (isAsync && st.kind === 'match' && st.mode !== 'presence')
                    w.line(`return $task.complete(undefined as unknown as ${ret});`);
                  if (!isAsync) seq(stmts, i + 1, cur, done);
                } else {
                  emitStmt(ctx, st, w, cur);
                  seq(stmts, i + 1, cur, done);
                }
              };
              withEnv(ctx, tHooks, fnMap, () =>
                seq(fn.body, 0, sc.scope(), () =>
                  w.line(`return $task.complete(undefined as unknown as ${ret});`)
                )
              );
            },
            '};'
          );
        }
        w.block(
          'const $tasks = {',
          () => {
            for (const d of taskDecls) {
              w.block(
                `${pk(d.key)}: new ${OTG}<${d.vt}, ${d.ret}>(${q(d.policy)}, ($enter) => ${da}($owner, (${d.needIn ? `$in: ${inputsType}` : ''}) => $enter(($body) => {`,
                () => {
                  if (d.needIn) w.line('$inputs = $in;');
                  w.line(
                    `const $view: ${d.vt} = ${d.wids.length ? `{ ${d.wids.map((id) => `${pk(fieldKeys.get(id)!)}: ${readField(id)}`).join(', ')} }` : 'undefined'}; $body($view);`
                  );
                  emitPublish(
                    d.wids.map((id) => ({ field: id, value: mem('$view', fieldKeys.get(id)!) })),
                    ctx.names.scope()
                  );
                  w.line(`return ${fa}($owner);`);
                },
                `}))${d.lifetime ? ', true' : ''}),`
              );
            }
          },
          '};'
        );
      });
    }

    // Emit reached actions with pay-only-for-what-you-use staging and reentry.
    for (const fn of body.behaviors) {
      if (fn.phase !== 'action' || !analysis.reachedBehaviors.has(fn.binding.id)) continue;
      const sc = ctx.names.scope();
      const facts = analysis.behaviors.get(fn.binding.id);
      const isCln = body.unmounted?.includes(fn.binding.id) ?? false;
      const written = body.fields.map((f) => f.binding.id).filter((id) => facts?.writes.has(id));
      const eff = facts
        ? facts.emits.size + facts.starts.size + facts.cancels.size + facts.capOps.size
        : 0;
      const writeAfterEff = analysis.orderingDiagnostics.some(
        (d) => d.behaviorId === fn.binding.id
      );
      const staged = Boolean(
        facts &&
        ((facts.mayFail && (facts.writes.size > 0 || facts.hasEffects)) ||
          written.some((id) => cellByField.has(id)) ||
          writeAfterEff ||
          eff > 1 ||
          facts.starts.size + facts.cancels.size + facts.capOps.size > 0 ||
          (facts.writes.size > 1 && (Boolean(body.observers?.length) || eff > 0)))
      );
      const reenter =
        isCln ||
        staged ||
        (!alwaysFails(fn.body) &&
          Boolean(facts && (eff > 0 || written.some((id) => analysis.observedFields.has(id)))));
      const pNames = fn.params.map((p) => {
        const n = sc.take(p.name);
        ctx.localNames.set(p.id, n);
        return n;
      });
      const sigParams = fn.params.map((p, i) => `${pNames[i]!}: ${tsType(p.type)}`);
      if (isCln) sigParams.push(`$dispatch = ${sup('actions', 'dispatchAction')}`);

      withEnv(ctx, liveHooks, ctx.fnNames, () =>
        w.block(
          `const ${fnName(fn.binding.id)} = (${sigParams.join(', ')}): ${sup('actions', 'ActionDispatch', true)} => {`,
          () => {
            if (fn.params.length) {
              w.block('if ($owner.active()) {', () =>
                fn.params.forEach((p, i) => {
                  const chk = readValue(
                    ctx,
                    p.type,
                    pNames[i]!,
                    q(`${compName}.${fn.binding.name}.${p.name}`),
                    false
                  );
                  w.line(isComposite(ctx.ir, p.type) ? `${pNames[i]!} = ${chk};` : `${chk};`);
                })
              );
            }
            const needsIn =
              hasInputs &&
              (Boolean(facts?.readsInputs) ||
                affectedObservers(analysis.observers, written).some((o) =>
                  o.watched.some((id) => analysis.behaviors.get(id)?.readsInputs)
                ));
            const inParam = needsIn ? `$in: ${inputsType}` : '';
            const emitBody = () => {
              if (needsIn) w.line('$inputs = $in;');
              const stage = new Map<string, string>();
              if (staged)
                for (const fid of written) {
                  const sv = sc.take(`s_${ctx.fieldsById.get(fid)!.binding.name}`);
                  stage.set(fid, sv);
                  w.line(`let ${sv} = ${readField(fid)};`);
                }
              const fxVar = staged && eff > 0 ? sc.take('fx') : '';
              if (fxVar) w.line(`const ${fxVar}: (() => void)[] = [];`);
              const actHooks: Partial<HostHooks> = {
                readState: (f) => stage.get(f.binding.id) ?? readField(f.binding.id),
                writeState: (id, val) => `${stage.get(id)!} = ${val}`,
                emitSignal: (sig, val) =>
                  fxVar
                    ? `${fxVar}.push((($p) => () => { ${emitSig(sig, '$p')}; })(${val}))`
                    : isVue3
                      ? `return ${sup('actions', 'sendSignal')}((v) => { ${emitSig(sig, 'v')}; }, ${val})`
                      : emitSig(sig, val),
                startTask: (tid, args) => {
                  const obs = sup('owned-tasks', 'observeNativeTask'),
                    ps = args.map((_, i) => `$a${i}`).join(', ');
                  const run = `$tasks.${taskKeys.get(tid)!}.start(($e) => $e(), ($v, $t) => $run_${taskKeys.get(tid)!}($v, $t${ps ? `, ${ps}` : ''}), ${obs})`;
                  return fxVar
                    ? `${fxVar}.push(((${ps}) => () => { ${run}; })(${args.join(', ')}))`
                    : run;
                },
                cancelTask: (tid) => {
                  const run = `$tasks.${taskKeys.get(tid)!}.cancel(($e) => $e())`;
                  return fxVar ? `${fxVar}.push(() => { ${run}; })` : run;
                },
                callCapOp: (capName, op, cArgs, isStmt) => {
                  if (!isStmt || capName !== 'anatomy')
                    return `/* ${capName}.${op} */ (${cArgs.join(', ')})`;
                  const th = anatomyThunk(op, cArgs);
                  return fxVar ? `${fxVar}.push(${th})` : `(${th})()`;
                },
              };
              const fnMap = staged
                ? emitStagedPures(fn.binding.id, new Set(stage.keys()), actHooks, sc)
                : ctx.fnNames;
              const walkAct = (stmts: readonly Stmt[], cur: NameAllocator): void => {
                for (const st of stmts) {
                  if (st.kind === 'fail') {
                    const src = `{ file: ${q(st.source.file)}, start: ${st.source.start}, end: ${st.source.end} }`;
                    w.line(
                      staged
                        ? `throw new (${sup('actions', 'ActionFailure')})(${q(st.reason)}, ${src});`
                        : `return { status: "failed", reason: ${q(st.reason)}, source: ${src} } as const;`
                    );
                  } else if (st.kind === 'set' && !staged)
                    emitPublish([{ field: st.target, value: emitExpr(ctx, st.value) }], cur);
                  else if (
                    (st.kind === 'if' || st.kind === 'match') &&
                    stmtHas([st], (x) => x.kind === 'fail' || (!staged && x.kind === 'set'))
                  )
                    emitBranch(ctx, st, w, cur, walkAct);
                  else emitStmt(ctx, st, w, cur);
                }
              };
              if (staged) {
                const runStmts = () =>
                  withEnv(ctx, actHooks, fnMap, () => walkAct(fn.body, sc.scope()));
                if (stmtHas(fn.body, (x) => x.kind === 'return'))
                  w.block('(() => {', runStmts, '})();');
                else runStmts();
                emitPublish(
                  written.map((fid) => ({ field: fid, value: stage.get(fid)! })),
                  sc.scope()
                );
                const comm = sup('actions', 'committed');
                w.line(
                  fxVar
                    ? `return ${fxVar}.length ? ${sup('actions', 'sendSignals')}($owner, ...${fxVar}) : ${comm};`
                    : `return ${comm};`
                );
              } else withEnv(ctx, actHooks, fnMap, () => walkAct(fn.body, sc.scope()));
            };
            if (reenter)
              w.block(
                `return ${isCln ? '$dispatch' : sup('actions', 'dispatchAction')}($owner, (${inParam}) => {`,
                emitBody,
                '});'
              );
            else {
              const disp = sup('actions', 'disposed'),
                comm = sup('actions', 'committed'),
                def = sup('actions', 'deferAction');
              w.line(`if (!$owner.active()) return ${disp};`);
              w.block(`const $run = (${inParam}) => {`, emitBody, '};');
              w.line(`if (${def}) return ${def}($owner, $run);`);
              if (needsIn) w.line(`return $run($owner.read()) ?? ${comm};`);
              else {
                if (hasInputs) w.line('$owner.read();');
                w.line(`return $run() ?? ${comm};`);
              }
            }
          },
          '};'
        )
      );
    }

    // Emit prop/context observer watcher (inline in Vue 3 setup, deferred to Vue 2 created()).
    if (hasWatch || watchTraits) {
      const emitWatch = () =>
        withEnv(ctx, liveHooks, ctx.fnNames, () => {
          if (!isVue3) {
            if (labelCap)
              w.line(
                `$vm.$watch('instanceAssociations', (v: any) => $labelParticipant.update(v), { immediate: true });`
              );
            if (prefCap)
              w.line(
                `$vm.$watch('preferenceSource', (v: any) => $preferences.update(v), { immediate: true });`
              );
            if (matCap)
              w.line(
                `$vm.$watch(() => [$vm.preferenceSource, $vm.materialProvider], ([ps, mp]: any) => $material.update(ps, mp));`
              );
          }
          if (hasWatch) {
            const deps = analysis.observers.inputDependencies;
            const srcs = [...new Set([...deps, ...fixedProps.map((p) => p.id)])].map((id) =>
              ctx.propsById.has(id)
                ? mem(propsSrc, vueProp(ctx.propsById.get(id)!.name))
                : readCtx(id)
            );
            const ctxObs = body.consumes.filter((c) => deps.includes(c.binding.id));
            const snap = !ctxObs.length
              ? '$owner.read()'
              : `({ ${[...(hasInputs ? ['...$owner.read()'] : []), ...ctxObs.map((c) => `${pk(ctxMembers.get(c.binding.id)!)}: ${readCtx(c.binding.id)}`)].join(', ')} })`;
            const oc = sup('actions', 'observeCallback'),
              da = sup('actions', 'dispatchAction');
            const dyn = (body.controlled ?? []).filter((p) => p.local && deps.includes(p.prop));
            const obs = affectedObservers(analysis.observers, [
              ...deps,
              ...dyn.map((p) => p.local!),
            ]);
            w.line(`let $prevIn = ${snap};`);
            const hdr = isVue3
              ? `${vue('watch')}([${srcs.map((s) => `() => ${s}`).join(', ')}], () => {`
              : `$vm.$watch(() => [${srcs.join(', ')}], () => {`;
            w.block(
              hdr,
              () => {
                w.line(`const $before = $prevIn, $after = ${snap}; $prevIn = $after;`);
                w.block(
                  `${oc}(${da}($owner, () => {`,
                  () => {
                    const sc = ctx.names.scope();
                    const sh = (v: string): Partial<HostHooks> => ({
                      readProp: (p) => mem(v, p.name),
                      readContext: (c) =>
                        ctxObs.some((x) => x.binding.id === c.binding.id)
                          ? mem(v, ctxMembers.get(c.binding.id)!)
                          : readCtx(c.binding.id),
                    });
                    let prior = new Map<string, string>();
                    const obsIds = obs.flatMap((o) => o.watched),
                      ctxDeps = new Set(ctxObs.map((c) => c.binding.id));
                    if (obs.length) {
                      if (hasInputs) w.line('$inputs = $before;');
                      const bMap = ctxObs.length
                        ? emitStagedPures(obsIds, ctxDeps, sh('$before'), sc, true)
                        : undefined;
                      prior = withEnv(ctx, sh('$before'), bMap, () => emitObsBefore(obs, sc, bMap));
                    }
                    if (dyn.length)
                      emitPublish(
                        dyn.map((p) => {
                          const inp = mem('$after', ctx.propsById.get(p.prop)!.name);
                          return {
                            field: p.local!,
                            value: `(${inp}.kind === "present" ? ${inp}.value : ${readField(p.local!)})`,
                          };
                        }),
                        sc,
                        true
                      );
                    if (obs.length) {
                      if (hasInputs) w.line('$inputs = $after;');
                      const aMap = ctxObs.length
                        ? emitStagedPures(obsIds, ctxDeps, sh('$after'), sc, true)
                        : undefined;
                      withEnv(ctx, sh('$after'), aMap, () => emitObsAfter(obs, prior, sc, aMap));
                    }
                  },
                  '}));'
                );
              },
              '});'
            );
          }
        });
      if (isVue3) {
        if (hasWatch) emitWatch();
      } else w.block('const $init = () => {', emitWatch, '};');
    }

    const rendTick = isVue3 && Boolean(cap('window') || cap('presence'));
    if (rendTick)
      w.line(
        `const $refreshTick = ${vue('shallowRef')}(0), $refresh = () => { $refreshTick.value++; };`
      );
    if (cap('window'))
      w.line(`let $windowRequest: ${sup('viewport', 'WindowRequest', true)} | null = null;`);
    if (isVue3 && cap('overlay'))
      w.line(`const $portalOwner = ${vue('shallowRef')}<HTMLElement>();`);
    if (isVue3 && needsInputView)
      w.line(`const $inputRoot = ${vue('shallowRef')}<HTMLElement | null>(null);`);

    const rootStyleCls = (node: { kind: string; style?: string }) => {
      if (node.kind !== 'element') return undefined;
      const rules =
        node === body.view ? body.capabilities.filter((c) => c.kind === 'style-rule') : [];
      const base = node.style ? `${fnName(node.style)}()` : undefined;
      return rules.length
        ? `${sup('traits', 'mergeTwTokensV0')}([${[...(base ? [`...${base}`] : []), ...rules.map((r) => `...(${fnName(capInput(r, 'when')!)}() ? ${fnName(capInput(r, 'style')!)}() : [])`)].join(', ')}]).tokens`
        : base;
    };
    const syncPres = () => {
      if (!hasPres) return;
      w.line('const $rev = $pubView();');
      if (cap('overlay')) w.line('$overlay.project();');
      w.line('$geometry.commit($rev);');
      if (cap('window'))
        w.line(
          `$window.commitDOM($windowRequest, Boolean(${isVue3 ? '$slots.item' : '$vm.$scopedSlots.item'}));`
        );
    };
    if (isVue3 && hasPres) w.block('const $syncPres = () => {', syncPres, '};');

    // Emit view-epoch input & capability binding when needed.
    if (needsInputView) {
      withEnv(ctx, liveHooks, ctx.fnNames, () => {
        const obs = sup('actions', 'observeNativeAction');
        const hasCln = Boolean(body.unmounted?.length);
        const binder = sup('elements', hasCln ? 'bindViewEpoch' : 'bindInputView');
        const attach = () => {
          for (const t of body.tasks)
            if (t.lifetime === 'view') w.line(`$tasks.${taskKeys.get(t.fn)!}.bindView($signal);`);
          const presses = new Map<string, string[]>();
          for (const c of conns) {
            const fn = behaviors.get(c.fn)!,
              pred = c.response ? behaviors.get(c.response.when) : undefined,
              ls: string[] = [];
            const predSnaps: string[] = [];
            let predExpr = pred
              ? `${fnName(pred.binding.id)}(${pred.params.length ? '$facts' : ''})`
              : '';
            if (pred && c.payload) {
              const pInfo = analysis.behaviors.get(pred.binding.id);
              const snapVars = new Map<string, string>();
              const snSc = ctx.names.scope();
              if (pInfo?.readsInputs && hasInputs) predSnaps.push('$inputs = $owner.read();');
              for (const dep of pInfo?.reads ?? []) {
                const v = snSc.take('snap');
                snapVars.set(dep, v);
                if (ctx.propsById.has(dep))
                  predSnaps.push(`const ${v} = ${mem('$inputs', ctx.propsById.get(dep)!.name)};`);
                else if (ctx.fieldsById.has(dep)) predSnaps.push(`const ${v} = ${readField(dep)};`);
                else if (ctx.contextsById.has(dep)) predSnaps.push(`const ${v} = ${readCtx(dep)};`);
              }
              if (snapVars.size > 0) {
                predExpr = withEnv(
                  ctx,
                  {
                    readProp: (p) => snapVars.get(p.id) ?? mem('$inputs', p.name),
                    readState: (f) => snapVars.get(f.binding.id)!,
                    readCapture: (f) => snapVars.get(f.binding.id)!,
                    readContext: (cx) => snapVars.get(cx.binding.id)!,
                  },
                  ctx.fnNames,
                  () => {
                    pred.params.forEach((p) => ctx.localNames.set(p.id, '$facts'));
                    if (
                      pred.body.length === 1 &&
                      pred.body[0]!.kind === 'return' &&
                      pred.body[0]!.value
                    ) {
                      return `(${emitExpr(ctx, pred.body[0]!.value)})`;
                    }
                    const pw = new CodeWriter();
                    emitStmts(ctx, pred.body, pw, snSc);
                    return `(() => { ${pw.toString().trim().replace(/\n\s*/g, ' ')} })()`;
                  }
                );
              }
            }
            ls.push(...predSnaps);
            if (c.payload)
              ls.push(
                `const $facts = ${sup('elements', c.event.startsWith('key.') ? 'keyFacts' : 'pointerFacts')}($sample); if ($signal.aborted) return;`
              );
            if (pred)
              ls.push(
                `if (${predExpr} && $sample.cancelable) $sample.preventDefault(); if ($signal.aborted) return;`
              );
            ls.push(`${obs}(${fnName(c.fn)}(${fn.params.length ? '$facts' : ''}));`);
            const handler = `(${c.payload || pred ? '$sample: any' : ''}) => { ${ls.join(' ')} }`;
            if (c.event.startsWith('press.')) {
              const ph = c.event.slice(6);
              (presses.get(ph) ?? presses.set(ph, []).get(ph)!).push(handler);
            } else
              w.line(
                `${c.scope === 'global' ? '$root.ownerDocument.defaultView?.' : '$root.'}addEventListener(${q(c.event.replace('.', ''))}, ${handler}, ${c.scope === 'global' && (c.event === 'pointer.enter' || c.event === 'pointer.leave') ? '{ signal: $signal, capture: true }' : '{ signal: $signal }'});`
              );
          }
          const rDis = body.view.kind === 'element' ? body.view.disabled : undefined;
          const acc = cap('accessible'),
            guards = [
              ...new Set([rDis, capInput(acc, 'disabled')].filter((x): x is string => Boolean(x))),
            ];
          const en = guards.length
            ? `() => { ${hasInputs && guards.some((g) => analysis.behaviors.get(g)?.readsInputs) ? '$inputs = $owner.read(); ' : ''}return !(${guards.map((g) => `${fnName(g)}()`).join(' || ')}); }`
            : '';
          const rAct = body.view.kind === 'element' ? body.view.activate : undefined;
          for (const id of new Set([acc?.callback, ...(trigCap ? [rAct] : [])])) {
            if (id && !body.connections?.some((c) => c.event === 'press.commit' && c.fn === id))
              (presses.get('commit') ?? presses.set('commit', []).get('commit')!).push(
                `() => { ${obs}(${fnName(id)}()); }`
              );
          }
          if (presses.size || trigCap) {
            const cb = `{ ${[...presses].map(([k, v]) => `${k}: [${v.join(', ')}]`).join(', ')} }`;
            w.line(
              trigCap
                ? `$triggerRoute.attach($root, $signal, $owner.read().puiTriggerParent, ${!hasTriggerChild}, ${cb}${en ? `, ${en}` : ''});`
                : `${sup('elements', 'bindPress')}($root, $signal, ${cb}${en ? `, ${en}` : ''});`
            );
          }
          const foc = cap('focus');
          if (foc && typeof foc.meta?.publish === 'string') {
            const fg = [
              ...new Set([
                ...guards,
                ...(capInput(foc, 'disabled') ? [capInput(foc, 'disabled')!] : []),
              ]),
            ];
            w.line(
              `$focusTarget.attach($root, $signal, (f, v) => { ${obs}(${fnName(foc.meta.publish)}(f, v)); }, ${fg.length ? `() => !(${fg.map((g) => `${fnName(g)}()`).join(' || ')})` : 'undefined'}${trigCap ? ', $triggerRoute' : ''});`
            );
          }
          if (prefCap && typeof prefCap.meta?.publish === 'string') {
            w.line(
              `$preferences.attach($root, $signal, ($v) => { ${obs}(${fnName(prefCap.meta.publish)}(${prefItems.map((_, i) => `$v[${i}]`).join(', ')})); }, $owner.read().preferenceSource);`
            );
          }
          if (labelCap) {
            const isLbl = labelCap.meta?.kind === 'label',
              opts = `{ naming: ${Boolean(isLbl && labelCap.meta?.naming)}, activation: ${Boolean(isLbl && labelCap.meta?.activation)} }`;
            if (!isLbl && labelCap.callback) {
              const g = en ? `(cur() && (${en})())` : 'cur()';
              const st = [
                ...(foc
                  ? [
                      `if (${g}) $focusTarget.focusSelf({ reason: src === "pointer" ? "pointer" : "programmatic" });`,
                    ]
                  : []),
                `if (${g}) ${obs}(${fnName(labelCap.callback)}());`,
              ];
              w.line(
                `$labelParticipant.attach($root, $signal, ${opts}, (${foc ? 'cur, src' : 'cur'}) => { ${st.join(' ')} }${trigCap ? ', $triggerRoute' : ''});`
              );
            } else w.line(`$labelParticipant.attach($root, $signal, ${opts});`);
          }
          if (nativeCap)
            w.line(
              `$nativeControl.attach($root, $signal${nativeCap.callback ? `, ($f) => { ${obs}(${fnName(nativeCap.callback)}($f)); }` : ''}); $syncNative();`
            );
          if (hasPres) {
            const rep = (k: CapabilityKind) => {
              const f = cap(k)?.callback;
              return f ? `($f) => { ${obs}(${fnName(f)}($f)); }` : 'undefined';
            };
            const capObj = (c: CapabilityUse, ex: string[] = []) =>
              `{ ${[...c.inputs.map((i) => `${pk(i.name)}: ${fnName(i.fn)}()`), ...Object.entries(c.policies ?? {}).map(([k, v]) => `${pk(k)}: ${q(v)}`), ...ex].join(', ')} }`;
            const ro = (c: CapabilityUse, ex: string[] = []) =>
              `() => { ${hasInputs ? '$inputs = $owner.read(); ' : ''}return ${capObj(c, ex)}; }`;
            w.line(`$geometry.attach($root, $signal, ${rep('geometry')});`);
            w.line('const $rev = $pubView();');
            const ovOpen = capInput(cap('overlay'), 'open'),
              prPresent = capInput(cap('presence'), 'present');
            const keeps =
              ovOpen || prPresent
                ? [
                    ovOpen ? `${fnName(ovOpen)}()` : '',
                    prPresent ? `$presence.keepsContent(${fnName(prPresent)}())` : '',
                  ]
                    .filter(Boolean)
                    .join(' || ')
                : 'true';
            for (const c of body.capabilities) {
              if (c.kind === 'overlay') {
                const ex = [
                  `shown: ${keeps}`,
                  ...(
                    [
                      ['positioning', 'position'],
                      ['focusScope', 'scope'],
                      ['boundary', 'boundary'],
                    ] as const
                  ).flatMap(([k, f]) => (cap(k) ? [`${f}: ${capObj(cap(k)!)}`] : [])),
                ];
                const reg = c.meta?.regions as
                  | { family?: string; trigger?: string; anchor?: string }
                  | undefined;
                const regs =
                  reg?.family && families.has(reg.family)
                    ? (['trigger', 'anchor'] as const).flatMap((k) =>
                        reg[k]
                          ? [
                              `${k}: () => $${families.get(reg.family!)!.slot}.domain?.surfacesOf(${q(reg[k]!)}) ?? []`,
                            ]
                          : []
                      )
                    : [];
                w.line(
                  `$overlay.attach($geometry, $root, ${isVue3 ? '$overlay.owner' : '$vm.$el'} as HTMLElement, $signal, ${ro(c, ex)}, { ${regs.join(', ')} }, ${rep('boundary')}, ${rep('positioning')});`
                );
              } else if (c.kind === 'axis')
                w.line(
                  `${sup('axis-gesture', 'bindAxis')}($geometry, $root, $signal, ${q(c.mode ?? '')}, ${ro(c)}, ${rep('axis')});`
                );
              else if (c.kind === 'scroll')
                w.line(
                  `${sup('viewport', 'bindScroll')}($geometry, $root, $signal, ${q(c.mode ?? '')}, ${ro(c)}, ${rep('scroll')}${cap('window') ? ', true' : ''});`
                );
              else if (c.kind === 'window') {
                const pa = capInput(cap('scroll'), 'preserveAnchor');
                w.line(
                  `$window.attach($geometry, $root, $signal, ${q(cap('scroll')?.mode ?? 'vertical')}, ${ro(c, pa ? [`preserveAnchor: ${fnName(pa)}()`] : [])}, ${refresh}, ${rep('window')});`
                );
              } else if (c.kind === 'presence')
                w.line(
                  `$presence.attach($geometry, $signal, ${q(c.mode ?? '')}, ${ro(c)}, ${refresh}, ${rep('presence')});`
                );
              else if (c.kind === 'material') {
                const cT = sup('material', 'MaterialCandidate', true);
                const ps = matRules
                  .map(
                    (r) =>
                      `${capInput(r, 'when') ? `if (${fnName(capInput(r, 'when')!)}()) ` : ''}$c.push(${materialCandidateLit(r.meta?.candidate)});`
                  )
                  .join(' ');
                w.line(
                  `$material.attach($geometry, $root, $signal, ${materialSlotLit(c.meta?.material ?? c.meta?.slot)}, () => { ${hasInputs ? '$inputs = $owner.read(); ' : ''}const $c: ${cT}[] = []; ${ps} return $c; }, ${rep('material')}, $inputs.preferenceSource, $inputs.materialProvider);`
                );
              }
            }
            w.line(`${cap('overlay') ? '$overlay.project(); ' : ''}$geometry.commit($rev);`);
          }
          for (const c of claims) {
            const mems = [
              ...c.roleSpec.states.map((st) => {
                const fn = body.projections.find((p) => p.name === st.name)!.fn;
                return `${pk(st.name)}: () => { ${hasInputs && analysis.behaviors.get(fn)?.readsInputs ? '$inputs = $owner.read(); ' : ''}return ${fnName(fn)}(); }`;
              }),
              ...c.roleSpec.actions.map((a) => {
                const fn = body.actions.find((x) => x.name === a.name)!.fn;
                return `${pk(a.name)}: (${a.params.map((t, i) => `a${i}: ${tsType(t)}`).join(', ')}) => ${obs}(${fnName(fn)}(${a.params.map((_, i) => `a${i}`).join(', ')}))`;
              }),
              ...(c.roleSpec.focusSelf ? ['focusSelf: (o) => $focusTarget.focusSelf(o)'] : []),
            ];
            const extra = [
              ...(c.subs.length
                ? [
                    `($d) => [${c.subs
                      .map((s) => {
                        const p = behaviors.get(s.fn)!.params.length ? '$p' : '';
                        return `$d.subscribe(${q(s.role)}, (${p}) => ${obs}(${fnName(s.fn)}(${p})))`;
                      })
                      .join(', ')}]`,
                  ]
                : trigCap
                  ? ['undefined']
                  : []),
              ...(trigCap ? ['() => $triggerRoute.surface'] : []),
            ];
            w.line(
              `$${c.family.slot}.attach($root, $signal, { ${mems.join(', ')} }${extra.length ? `, ${extra.join(', ')}` : ''});`
            );
          }
        };
        if (hasCln) {
          const cs = sup('actions', 'dispatchViewCleanup'),
            calls = body.unmounted!.map((id) => `${fnName(id)}(${cs})`);
          w.block(
            `const $bindInputs = ${binder}(($root, $signal) => {`,
            attach,
            `}, () => { ${sup('actions', calls.length === 1 ? 'observeCallback' : 'observeNativeActions')}(${calls.join(', ')}); });`
          );
        } else w.block(`const $bindInputs = ${binder}(($root, $signal) => {`, attach, '});');
      });
    }

    // Emit exposed component handle.
    if (hasHandle) {
      w.block(
        `const $handle: ${handleType} = {`,
        () => {
          for (const p of body.projections)
            w.block(
              `get ${pk(p.name)}() {`,
              () => {
                const ri = Boolean(analysis.behaviors.get(p.fn)?.readsInputs);
                if (needsOwner)
                  w.line(hasInputs && ri ? '$inputs = $owner.read();' : '$owner.read();');
                else {
                  w.line(`if (!$alive) throw new (${sup('actions', 'DisposedInstanceError')})();`);
                  if (hasInputs && ri) w.line('$inputs = $published();');
                }
                w.line(`return ${fnName(p.fn)}();`);
              },
              '},'
            );
          for (const a of body.actions) {
            const ps = behaviors.get(a.fn)!.params;
            w.line(
              `${pk(a.name)}(${ps.map((p, i) => `a${i}: ${tsType(p.type)}`).join(', ')}) { return ${fnName(a.fn)}(${ps.map((_, i) => `a${i}`).join(', ')}); },`
            );
          }
          if (typeof focusCmd === 'string')
            w.line(`${pk(focusCmd)}(options) { $focusTarget.focusSelf(options); },`);
          if (typeof resetCmd === 'string')
            w.line(`${pk(resetCmd)}() { $nativeControl.reset(); },`);
        },
        '};'
      );
    }

    // Emit render function delegating node traversal to ts-common emitView.
    const h = isVue3 ? vue('h') : 'h';
    const spread = (nodes: readonly { kind: string }[], codes: readonly string[]) =>
      codes
        .map((c, i) =>
          nodes[i]!.kind === 'slot' || nodes[i]!.kind === 'geometry-choice' ? `...${c}` : c
        )
        .join(', ');
    const renderHooks: Partial<HostHooks> = {
      ...liveHooks,
      renderText: (expr) => expr,
      renderSlot: () => (isVue3 ? '($slots.default?.() ?? [])' : '($vm.$slots.default ?? [])'),
      renderChild: (node, key, props) => {
        const comp = childNames.get(node.component) ?? node.component,
          win = winKids.has(node.component);
        const trigProp =
          trigCap && triggerBodies.has(node.component)
            ? [`${pk('puiTriggerParent')}: $triggerRoute`]
            : [];
        const ps = [...props.map((p) => `${pk(vueProp(p.name))}: ${p.value}`), ...trigProp].join(
          ', '
        );
        return isVue3
          ? `${h}(${comp}, { key: ${key}${ps ? `, ${ps}` : ''} }${win ? ', { item: $slots.item }' : ''})`
          : `${h}(${comp}, { key: ":" + ${key}, props: { ${ps} }${win ? ', scopedSlots: { item: $vm.$scopedSlots.item }' : ''} })`;
      },
      renderGeometryChoice: (node, sel, cases) =>
        `(() => { switch (${sel}) { ${cases.map((arm, i) => `case ${q(arm.key)}: return [${spread(node.cases[i]!.children, arm.children)}];`).join(' ')} } throw new RangeError("Unknown geometry key"); })()`,
      renderSvg: (node, attrs, kids) => {
        const at = attrs.map((x) => `${pk(svgAttributeName(x.name))}: ${x.value}`).join(', ');
        return isVue3
          ? `${h}(${q(node.tag)}, ${at ? `{ ${at} }` : 'null'}, [${spread(node.children, kids)}])`
          : `${h}(${q(node.tag)}, { ${at ? `attrs: { ${at} }` : ''} }, [${spread(node.children, kids)}])`;
      },
      renderElement: (node, attrs, kids) => {
        const isRoot = node === body.view,
          at: [string, string][] = [];
        let sty: string | undefined, click: string | undefined, refAttr: string | undefined;
        if (node.tag === 'button') at.push(['type', '"button"']);
        if (attrs.disabled) at.push(['disabled', attrs.disabled]);
        if (attrs.tabIndex) at.push(['tabindex', `String(${attrs.tabIndex})`]);
        if (isRoot && !hasTriggerChild) {
          const foc = cap('focus'),
            acc = cap('accessible'),
            fDis = capInput(foc, 'disabled');
          if (!attrs.tabIndex && foc && (node.tag !== 'button' || fDis))
            at.push(['tabindex', fDis ? `(${fnName(fDis)}() ? "-1" : "0")` : '"0"']);
          if (typeof acc?.meta?.role === 'string') at.push(['role', q(acc.meta.role)]);
          if (capInput(acc, 'name')) at.push(['aria-label', `${fnName(capInput(acc, 'name')!)}()`]);
          for (const st of ['pressed', 'disabled'])
            if (capInput(acc, st))
              at.push([`aria-${st}`, `(${fnName(capInput(acc, st)!)}() ? "true" : "false")`]);
          if (acc?.callback) at.push(['data-pui-a11y-actions', '"activate"']);
        }
        if (isRoot) {
          if (body.projections.length)
            sty = `$inputs.appearance?.(Object.freeze({ ${body.projections.map((p) => `${pk(p.name)}: ${fnName(p.fn)}()`).join(', ')} }))`;
          if (isVue3 && needsInputView) refAttr = '$inputRoot';
          if (!isVue3 && cap('overlay')) refAttr = '"overlaySurface"';
        }
        const cls = rootStyleCls(node);
        const clickFn =
          attrs.activate && (!isRoot || !cap('trigger'))
            ? attrs.activate
            : isRoot && loneBtn
              ? fnName(loneBtn.fn)
              : undefined;
        if (clickFn) {
          const gs = ['if (!$viewActive || !$owner.active()) return;'];
          if (node.disabled) {
            if (analysis.behaviors.get(node.disabled)?.readsInputs)
              gs.push('$inputs = $owner.read();');
            gs.push(`if (${attrs.disabled}) return;`);
          }
          gs.push(`${sup('actions', 'observeNativeAction')}(${clickFn}());`);
          click = `() => { ${gs.join(' ')} }`;
        }
        const tag =
          node.tag === 'native-control' ? (capabilityTag(nativeCap!) ?? 'input') : node.tag;
        let kidExpr = `[${spread(node.children, kids)}]`;
        if (isRoot && hasPres) {
          if (cap('window')) {
            const sl = isVue3 ? '$slots.item' : '$vm.$scopedSlots.item';
            const rd = isVue3
              ? '{ key: $k, "data-window-key": $k, style: $window.rowStyle($req.start + $i) }'
              : '{ key: ":" + $k, attrs: { "data-window-key": $k }, style: $window.rowStyle($req.start + $i) }';
            kidExpr = `[${h}("div", { style: $window.trackStyle }, $req ? $req.keys.map(($k, $i) => ${h}("div", ${rd}, ${sl}?.({ key: $k }))) : [])]`;
          }
          const ov = capInput(cap('overlay'), 'open'),
            pr = capInput(cap('presence'), 'present');
          if (ov || pr) {
            const oe = ov ? `${fnName(ov)}()` : '',
              pe = pr ? `$presence.keepsContent(${fnName(pr)}())` : '';
            kidExpr = `(${oe && pe ? `(${oe} || ${pe})` : oe || pe} ? ${kidExpr} : [])`;
          }
        }
        const common = [
          ...(cls ? [`class: ${cls}`] : []),
          ...(sty ? [`style: ${sty}`] : []),
          ...(refAttr ? [`ref: ${refAttr}`] : []),
        ];
        if (isVue3) {
          const ps = [
            ...at.map(([k, v]) => `${pk(k)}: ${v}`),
            ...common,
            ...(click ? [`onClick: ${click}`] : []),
          ];
          return `${h}(${q(tag)}, ${ps.length ? `{ ${ps.join(', ')} }` : 'null'}, ${kidExpr})`;
        }
        const data = [
          ...common,
          ...(at.length ? [`attrs: { ${at.map(([k, v]) => `${pk(k)}: ${v}`).join(', ')} }`] : []),
          ...(click ? [`on: { click: ${click} }`] : []),
        ];
        return `${h}(${q(tag)}, { ${data.join(', ')} }, ${kidExpr})`;
      },
    };
    const rSig = isVue3
      ? 'const $render = () => {'
      : `const $render = (h: ${vue('CreateElement', true)}): ${vue('VNode', true)} => {`;
    w.block(
      rSig,
      () => {
        if (hasInputs) w.line('$inputs = $published();');
        if (rendTick) w.line('void $refreshTick.value;');
        if (cap('window')) w.line('const $req = $windowRequest = $window.request;');
        let v = withEnv(ctx, renderHooks, ctx.fnNames, () => emitView(ctx, body.view));
        if (cap('overlay')) {
          v = isVue3
            ? `${vue('h')}("span", { ref: $portalOwner, style: { display: "contents" } }, $portalOwner.value ? [${vue('h')}(${vue('Teleport')}, { to: $overlay.target($portalOwner.value) }, [${v}])] : [])`
            : `h("span", { style: { display: "contents" } }, [${v}])`;
        } else if (!isVue3 && body.view.kind === 'slot') {
          v = `(($s) => $s.length === 1 ? $s[0]! : h("span", { style: { display: "contents" } }, $s))(${v})`;
        }
        w.line(`return ${v};`);
      },
      '};'
    );

    // Wire shared lifecycle actions to Vue 3 Composition hooks or Vue 2 Options delegates.
    const mountStmts = [
      needsInputView ? `$bindInputs(${rootEl});` : '',
      ...body.created.map((id) => `${sup('actions', 'observeNativeAction')}(${fnName(id)}());`),
    ]
      .filter(Boolean)
      .join(' ');
    const disposeStmts = [
      needsInputView ? '$bindInputs(null);' : '',
      needsOwner ? '$owner.release();' : '$alive = false;',
      ...body.tasks.map((t) => `$tasks.${taskKeys.get(t.fn)!}.dispose();`),
    ]
      .filter(Boolean)
      .join(' ');
    const actStmts = (on: string) =>
      [
        hasActivate ? `$viewActive = ${on};` : '',
        needsInputView
          ? `$bindInputs(${on === 'true' ? rootEl : on === 'false' ? 'null' : `${on} ? ${rootEl} : null`});`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
    const provExpr = (prov: { key: string; fn: string }) =>
      hasInputs && analysis.behaviors.get(prov.fn)?.readsInputs
        ? `() => { $inputs = $published(); return ${fnName(prov.fn)}(); }`
        : `() => ${fnName(prov.fn)}()`;

    if (isVue3) {
      if (hasMount) {
        if (cap('overlay'))
          w.line(
            `${vue('watch')}($inputRoot, (el, prev) => { if (el !== prev) $bindInputs(el); }, { flush: 'post' });`
          );
        w.line(`${vue('onMounted')}(() => { ${mountStmts} });`);
      }
      if (hasPres || nativeCap)
        w.line(
          `${vue('onUpdated')}(() => { ${hasPres ? '$syncPres(); ' : ''}${nativeCap ? '$syncNative();' : ''} });`
        );
      if (hasAct) {
        w.line(`${vue('onActivated')}(() => { ${actStmts('true')} });`);
        w.line(`${vue('onDeactivated')}(() => { ${actStmts('false')} });`);
      }
      if (hasDispose) w.line(`${vue('onBeforeUnmount')}(() => { ${disposeStmts} });`);
      for (const prov of body.provides)
        w.line(`${vue('provide')}(${keys.get(prov.key)!}, ${provExpr(prov)});`);
      for (const c of rootClaims)
        w.line(`${vue('provide')}(${c.family.channel}, $${c.family.slot}.domain);`);
      if (hasHandle) w.line('$expose($handle);');
      w.line('return $render;');
    } else {
      if (hasPres) w.block('const $syncPres = () => {', syncPres, '};');
      const provideItems = [
        ...body.provides.map((p) => `[${keys.get(p.key)!}]: ${provExpr(p)}`),
        ...rootClaims.map((c) => `[${c.family.channel}]: $${c.family.slot}.domain`),
      ];
      const api = [
        'render: $render',
        ...(hasHandle ? ['handle: $handle'] : []),
        ...(provideItems.length
          ? [`provide: (): Record<PropertyKey, unknown> => ({ ${provideItems.join(', ')} })`]
          : []),
        ...(hasWatch || watchTraits ? ['init: $init'] : []),
        ...(hasMount ? [`mount() { ${mountStmts} }`] : []),
        ...(hasPres || nativeCap
          ? [`sync() { ${hasPres ? '$syncPres(); ' : ''}${nativeCap ? '$syncNative();' : ''} }`]
          : []),
        ...(hasAct ? [`act(on: boolean) { ${actStmts('on')} }`] : []),
        ...(hasDispose ? [`dispose() { ${disposeStmts} }`] : []),
      ];
      w.line(
        `return { ${hasReactive ? `${vue2StateKey}: $st, ` : ''}${vue2DataKey}: Object.freeze({ ${api.join(', ')} }) };`
      );
    }
  };

  const emitProps = () => {
    const PT = vue('PropType', true);
    w.block(
      'props: {',
      () => {
        for (const p of body.props) {
          const dt = lookupDataType(ctx.ir.types, p.type);
          const t = p.options
            ? p.options.map(q).join(' | ')
            : tsType(dt?.kind === 'presence' ? dt.value : p.type);
          const def =
            dt?.kind === 'presence'
              ? 'default: undefined'
              : p.default === undefined
                ? 'required: true'
                : `default: ${p.default.kind === 'tokens' ? `() => ${emitLiteral(p.default)}` : emitLiteral(p.default)}`;
          w.line(`${pk(vueProp(p.name))}: { type: null as unknown as ${PT}<${t}>, ${def} },`);
        }
        for (const [n, tn] of traitProps)
          w.line(`${pk(n)}: { type: Object as ${PT}<${tn}>, default: undefined },`);
        if (body.projections.length)
          w.line(
            `appearance: { type: Function as ${PT}<(p: ${projType}) => ${styleType}>, default: undefined },`
          );
      },
      '},'
    );
  };

  if (isVue3) {
    const sCtx = [
      ...(hasSlot(body.view) || winKids.has(body.id) ? ['slots: $slots'] : []),
      ...(body.signals.length ? ['emit: $emit'] : []),
      ...(hasHandle ? ['expose: $expose'] : []),
    ];
    w.block(
      `const ${compName} = ${vue('defineComponent')}({`,
      () => {
        w.line(`name: ${q(body.name)},`);
        if (hasInputs) emitProps();
        if (body.signals.length) {
          w.block(
            'emits: {',
            () => {
              for (const s of body.signals) {
                const arg = s.type === 'unit' ? '' : `_v: ${tsType(s.type)}`,
                  dec = eventPropName(s.name, 'camelCase'),
                  pair = controlled.get(s.id);
                w.line(`${pk(dec)}: (${arg}) => true,`);
                if (pair && pair.update !== dec) w.line(`${pk(pair.update)}: (${arg}) => true,`);
              }
            },
            '},'
          );
        }
        w.block(
          `setup(${hasInputs ? '$props' : '_props'}${sCtx.length ? `, { ${sCtx.join(', ')} }` : ''}) {`,
          emitBodyClosure,
          '},'
        );
      },
      '});'
    );
  } else {
    const Vue = ctx.imports.addDefault('vue', 'Vue');
    const injTypes = [
      ...body.consumes.map(
        (c) => `readonly ${pk(ctxMembers.get(c.binding.id)!)}: () => ${tsType(c.binding.type)}`
      ),
      ...nonRootClaims.map(
        (c) =>
          `readonly ${pk(c.injected)}?: ${sup('anatomy', 'PartDomain', true)}<${c.family.table}>`
      ),
    ];
    const vc = injTypes.length
      ? `(${Vue} as ${vue('VueConstructor', true)}<${Vue} & { ${injTypes.join('; ')} }>)`
      : Vue;
    w.block(
      `const ${compName} = ${vc}.extend({`,
      () => {
        w.line(`name: ${q(body.name)},`);
        if (body.controlled?.length) {
          const p = body.controlled[0]!;
          w.line(
            `model: { prop: ${q(vueProp(ctx.propsById.get(p.prop)!.name))}, event: ${q(eventPropName(ctx.signalsById.get(p.signal)!.name, 'kebab-case'))} },`
          );
        }
        if (hasInputs) emitProps();
        if (body.consumes.length || nonRootClaims.length) {
          const mp = sup('context', 'missingProvider');
          w.block(
            'inject: {',
            () => {
              for (const c of body.consumes) {
                const dbg = ctx.ir.keys.find((k) => k.binding.id === c.key)!.debugName;
                w.line(
                  `${pk(ctxMembers.get(c.binding.id)!)}: { from: ${keys.get(c.key)!}, default: () => ${mp}(${q(dbg)}, ${q(`${compName}.${c.binding.name}`)}) },`
                );
              }
              for (const c of nonRootClaims)
                w.line(`${pk(c.injected)}: { from: ${c.family.channel}, default: undefined },`);
            },
            '},'
          );
        }
        w.block('data() {', emitBodyClosure, '},');
        if (body.provides.length || rootClaims.length)
          w.line(
            `provide(): Record<PropertyKey, unknown> { return this.${vue2DataKey}.provide(); },`
          );
        if (hasHandle)
          w.line(`computed: { handle(): ${handleType} { return this.${vue2DataKey}.handle; } },`);
        if (hasWatch || watchTraits) w.line(`created(): void { this.${vue2DataKey}.init(); },`);
        if (hasMount) w.line(`mounted(): void { this.${vue2DataKey}.mount(); },`);
        if (hasPres || nativeCap) w.line(`updated(): void { this.${vue2DataKey}.sync(); },`);
        if (hasAct) {
          w.line(`activated(): void { this.${vue2DataKey}.act(true); },`);
          w.line(`deactivated(): void { this.${vue2DataKey}.act(false); },`);
        }
        if (hasDispose) w.line(`beforeDestroy(): void { this.${vue2DataKey}.dispose(); },`);
        w.line(
          `render(h: ${vue('CreateElement', true)}): ${vue('VNode', true)} { return this.${vue2DataKey}.render(h); },`
        );
      },
      '});'
    );
  }

  const exports = [
    compName === body.name ? compName : `${compName} as ${body.name}`,
    ...(body.projections.length ? [`type ${projType} as ${body.name}Projection`] : []),
    ...(hasHandle ? [`type ${handleType} as ${body.name}Handle`] : []),
  ];
  w.line(`export { ${exports.join(', ')} };`).blank();
}

/** Emit a complete TypeScript module for Vue 3 or Vue 2.6 from Structured HIR v6. */
export function emitVueModule(
  authored: ComponentIR,
  target: VueTarget,
  options: EmitVueOptions = {}
): string {
  const unit = analyzeComponent(authored, target);
  const names = new NameAllocator();
  const imports = new ImportBag(names);
  const dataUsage = new Map<
    DataRef,
    { alias: string; eqName: string; sameName: string; used: boolean; eq: boolean; same: boolean }
  >();
  unit.ir.types.forEach((_, i) => {
    const alias = names.take(`Data${i}`);
    dataUsage.set(`data:${i}`, {
      alias,
      eqName: names.take(`equal${alias}`),
      sameName: names.take(`same${alias}`),
      used: false,
      eq: false,
      same: false,
    });
  });
  const baseCtx: TsEmitContext = {
    unit,
    ir: unit.ir,
    body: unit.ir,
    analysis: unit.bodies.get(unit.ir.id)!,
    hooks: { target } as HostHooks,
    names,
    imports,
    trustedHostTypes: options.trustedHostTypes ?? false,
    bindings: options.bindings,
    propsById: new Map(),
    fieldsById: new Map(),
    signalsById: new Map(),
    contextsById: new Map(),
    externsById: new Map(unit.ir.externs.map((e) => [e.binding.id, e])),
    fnNames: new Map(),
    localNames: new Map(),
    dataUsage,
    needTextFold: false,
    needTextContains: false,
    needSameTokens: false,
  };
  const externs = emitExternImports(baseCtx, unit.reachedExterns);
  const keys = new Map(
    unit.ir.keys.map((k) => [k.binding.id, names.take(k.exportName ?? k.binding.name)])
  );
  const families = buildAnatomyFamilies(unit.ir, names);
  const bodies: ComponentBody[] = [...unit.ir.components, unit.ir];
  const childNames = new Map<string, string>();
  const winKids = new Set<string>();
  for (const b of bodies) {
    childNames.set(b.id, names.take(b === unit.ir ? (options.componentName ?? b.name) : b.name));
    if (b.capabilities.some((c) => c.kind === 'window')) winKids.add(b.id);
  }
  for (let ch = true; ch; ) {
    ch = false;
    for (const b of bodies)
      if (
        !winKids.has(b.id) &&
        [...viewNodes(b.view)].some((n) => n.kind === 'child' && winKids.has(n.component))
      ) {
        winKids.add(b.id);
        ch = true;
      }
  }

  const bodyWriter = new CodeWriter();
  for (const b of bodies) {
    const ctx: TsEmitContext = {
      ...baseCtx,
      body: b,
      analysis: unit.bodies.get(b.id)!,
      propsById: new Map(b.props.map((x) => [x.id, x])),
      fieldsById: new Map(b.fields.map((x) => [x.binding.id, x])),
      signalsById: new Map(b.signals.map((x) => [x.id, x])),
      contextsById: new Map(b.consumes.map((x) => [x.binding.id, x])),
      fnNames: new Map(),
      localNames: new Map(),
    };
    emitComponent(
      ctx,
      target,
      childNames.get(b.id)!,
      keys,
      families,
      childNames,
      winKids,
      externs,
      bodyWriter
    );
    baseCtx.needTextFold ||= ctx.needTextFold;
    baseCtx.needTextContains ||= ctx.needTextContains;
    baseCtx.needSameTokens ||= ctx.needSameTokens;
  }

  const keyWriter = new CodeWriter(),
    exKeys: string[] = [];
  for (const k of unit.ir.keys) {
    const loc = keys.get(k.binding.id)!;
    const decl =
      target === 'vue3'
        ? `const ${loc}: ${imports.add('vue', 'InjectionKey', 'InjectionKey', true)}<() => ${emitTsType(baseCtx, k.binding.type)}> = Symbol(${q(k.debugName)});`
        : `const ${loc} = Symbol(${q(k.debugName)});`;
    keyWriter.line(decl);
    if (k.exportName !== undefined)
      exKeys.push(loc === k.exportName ? loc : `${loc} as ${k.exportName}`);
  }
  if (exKeys.length) keyWriter.line(`export { ${exKeys.join(', ')} };`);
  emitAnatomyInterfaces(
    families,
    (t) => emitTsType(baseCtx, t),
    imports.add(`${SUP}traits`, 'FocusRequestOptions', 'FocusRequestOptions', true),
    keyWriter
  );
  for (const { table, channel, family } of families.values()) {
    const domT = imports.add(`${SUP}anatomy`, 'PartDomain', 'PartDomain', true);
    keyWriter.line(
      target === 'vue3'
        ? `const ${channel}: ${imports.add('vue', 'InjectionKey', 'InjectionKey', true)}<${domT}<${table}> | undefined> = Symbol(${q(family.debugName)});`
        : `const ${channel} = Symbol(${q(family.debugName)});`
    );
  }
  for (const item of unit.reachedExterns) {
    if (item.extern.intrinsic) continue;
    const nm = item.extern.binding.name;
    keyWriter.line(
      `export type ${nm[0]!.toUpperCase()}${nm.slice(1)}Result = ${emitTsType(baseCtx, item.extern.binding.type)};`
    );
  }

  // Propagate eq/same flags transitively so emitDataDecls emits helpers for nested types regardless of index order.
  for (let pass = 0; pass < unit.ir.types.length; pass++) {
    unit.ir.types.forEach((dt, idx) => {
      const u = dataUsage.get(`data:${idx}`)!;
      if (!u.eq && !u.same) return;
      const mark = (t: ValueType) => {
        const sub = dataUsage.get(t as DataRef);
        if (!sub) return;
        sub.used = true;
        if (u.eq) sub.eq = true;
        if (u.same) sub.same = true;
      };
      if (dt.kind === 'presence') mark(dt.value);
      else if (dt.kind === 'record') dt.fields.forEach((f) => mark(f.type));
      else if (dt.kind === 'tagged')
        dt.cases.forEach((c) => {
          const p = lookupDataType(unit.ir.types, c.payload);
          if (p?.kind === 'record') p.fields.forEach((f) => mark(f.type));
        });
    });
  }

  const out = new CodeWriter();
  imports.emit(out);
  out.blank();
  emitPartAliases(unit.ir, dataUsage, families, out);
  emitDataDecls(baseCtx, out);
  const kt = keyWriter.toString();
  if (kt) {
    out.blank();
    out.raw(kt.trimEnd());
  }
  out.blank();
  out.raw(bodyWriter.toString().trimEnd());
  return out.toString();
}
