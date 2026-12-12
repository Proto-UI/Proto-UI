/**
 * Unified Vue 3 (`defineComponent` + `setup`) and Vue 2.6 (`Vue.extend` Options API)
 * emitter directly from Structured HIR v6 + CodeWriter + ts-common.
 */
import { capabilityTag, svgAttributeName } from '../capabilities.ts';
import {
  capabilityOf,
  hasSlot,
  lookupDataType,
  viewNodes,
  type Behavior,
  type Binding,
  type CapabilityKind,
  type CapabilityUse,
  type ComponentBody,
  type ComponentIR,
  type InputBinding,
  type Stmt,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, analyzeComponent, runReadsInputs, type TaskPlan } from '../middle.ts';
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
  actionCompletion,
  allocDataUsage,
  bodyFacts,
  bodyTsContext,
  moduleTsContext,
  anatomyThunk,
  buildAnatomyFamilies,
  capInputFn,
  capObjLiteral,
  checkRootConnections,
  checkSignalEventCollisions,
  collectAnatomyClaims,
  collectPresViewVals,
  collectTraitPropTypes,
  collectWindowRenderers,
  emitAnatomyClaimAttachments,
  emitAnatomyInterfaces,
  emitBranch,
  emitDataDecls,
  emitDispatchShell,
  emitDomEventConnection,
  emitEquality,
  emitEffectCallback,
  emitExpr,
  emitExternImports,
  emitHandleInterface,
  emitLiteral,
  emitPartAliases,
  emitPresentationAttachments,
  emitProjectionInterface,
  emitReadValue,
  emitStmt,
  emitStmts,
  emitStmtList,
  emitTaskCommitSelection,
  emitTaskPublication,
  emitTextOptions,
  emitTraitAttachments,
  emitTsType,
  emitView,
  eventPropName,
  inlinePredicateExpr,
  mergeStyleRulesExpr,
  observeDiff,
  overlayKeepsExpr,
  propPresence,
  rootA11yEntries,
  spanLit,
  triggerBodyIds,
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
  const localOnly = analysis.localOnly;
  const evStyle = isVue3 ? 'camelCase' : 'kebab-case';
  const vue = (exp: string, typeOnly = false) => ctx.imports.add('vue', exp, exp, typeOnly);
  const vue2Constructor = () => ctx.imports.addDefault('vue', 'Vue');
  const sup = (mod: string, exp: string, typeOnly = false) =>
    ctx.imports.add(`${SUP}${mod}`, exp, exp, typeOnly);
  const tsType = (t: ValueType) => emitTsType(ctx, t);
  const cap = <K extends CapabilityKind>(kind: K) => capabilityOf(body.capabilities, kind);
  const fnName = (id: string) => ctx.fnNames.get(id)!;

  // Validate Vue prop names, reserved keys, and controlled v-model bindings.
  if (!isVue3 && (body.controlled?.length ?? 0) > 1) {
    reject('host-lowering', body.controlled![1]!.source, 'Vue 2 has a single model option.', [
      body.id,
    ]);
  }
  const reserved = isVue3 ? VUE3_RES : VUE2_RES;
  const spellings = new Map<string, string>();
  const propBySpelling = new Map<string, InputBinding>();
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
    propBySpelling.set(camel, p);
  }
  const sigByEvent = new Map(body.signals.map((s) => [eventPropName(s.name, evStyle), s]));
  if (isVue3) checkSignalEventCollisions(target, body.signals, propBySpelling, vueProp);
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
  const triggerBodies = triggerBodyIds([ctx.ir, ...ctx.ir.components]);
  const {
    hasPres,
    nativeCap,
    loneBtn,
    conns,
    focusCmd,
    resetCmd,
    hasHandle,
    composesTrigger: hasTriggerChild,
  } = bodyFacts(body, triggerBodies);
  const traitProps = collectTraitPropTypes(body.capabilities, target, sup);
  const hasInputs = body.props.length > 0 || body.projections.length > 0 || traitProps.length > 0;
  const readIn = hasInputs ? '$inputs = $owner.read(); ' : '';
  let hasActivate = false;
  for (const n of viewNodes(body.view)) if (n.kind === 'element' && n.activate) hasActivate = true;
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
  const prefItems = prefCap?.meta?.items?.map((item) => item.key) ?? [];
  const fixedProps = body.props.filter((p) => p.controlMode === 'fixed-instance');
  const hasActions = body.behaviors.some(
    (b) => b.phase === 'action' && analysis.reachedBehaviors.has(b.binding.id)
  );
  const hasWatch = analysis.observers.inputDependencies.length > 0;
  const needsOwner =
    !localOnly &&
    (hasActions ||
      hasWatch ||
      body.tasks.length > 0 ||
      Boolean(body.observers?.length) ||
      Boolean(body.unmounted?.length) ||
      needsInputView ||
      fixedProps.length > 0 ||
      hasActivate);

  const projType = ctx.names.take(`${compName}Projection`);
  const handleType = ctx.names.take(`${compName}Handle`);
  const inputsType = ctx.names.take(`${compName}Inputs`);
  const checkFixed = ctx.names.take(`check${compName}Fixed`);
  const vmNames = new NameAllocator([
    ...VUE2_RES,
    ...body.props.map((p) => vueProp(p.name)),
    ...traitProps.map(([n]) => n),
    ...(body.projections.length ? ['appearance'] : []),
  ]);
  const vue2Key = isVue3 ? '' : ctx.names.take(`${compName}Key`);
  const vue2Owner = isVue3 ? '' : ctx.names.take(`read${compName}Owner`);
  const fkScope = new NameAllocator();
  for (const reserved of ['$deliver', '$publication', '__proto__']) fkScope.take(reserved);
  const tkScope = new NameAllocator();
  const claims = collectAnatomyClaims(body, families, (family) =>
    (isVue3 ? ctx.names : vmNames).take(`puiInj_${family.slot}`)
  );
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
  const liveFnNames = new Map(ctx.fnNames);

  const styleType = isVue3 ? vue('CSSProperties', true) : 'Partial<CSSStyleDeclaration>';
  const numCell = (fid: string) =>
    !isVue3 &&
    !localOnly &&
    !cellByField.has(fid) &&
    analysis.writtenFields.has(fid) &&
    ctx.fieldsById.get(fid)!.binding.type === 'number';
  const hasReactive =
    !localOnly &&
    (cells.length > 0 ||
      body.fields.some(
        (f) => !cellByField.has(f.binding.id) && analysis.writtenFields.has(f.binding.id)
      ));
  const simpleAlive = !needsOwner && hasHandle;
  const watchTraits = !isVue3 && Boolean(prefCap || matCap || labelCap);
  const hasMount = needsInputView || body.created.length > 0;
  const hasAct = needsInputView || hasActivate;
  const hasDispose = needsOwner || simpleAlive || (localOnly && hasActivate);
  // Vue patches individual props in sequence. A synchronous consumer of an
  // exposed projection must see one complete parent update across getters.
  const propFrame =
    isVue3 &&
    body.props.length > 1 &&
    body.projections.some((p) => analysis.behaviors.get(p.fn)?.readsInputs)
      ? ctx.names.take('publishedProps')
      : undefined;
  const propsSrc = propFrame ? `${propFrame}.value!` : isVue3 ? '$props' : '$vm';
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
    if (localOnly && !isVue3) return m;
    if (!analysis.writtenFields.has(fid)) return m;
    return isVue3 ? `${m}.value` : numCell(fid) ? `$st.${m}.value` : `$st.${m}`;
  };
  const writeField = (fid: string, val: string, sc: NameAllocator): void => {
    const m = fieldMembers.get(fid)!;
    if (localOnly && !isVue3) {
      w.line(`${m} = ${val};`);
      return;
    }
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
  const obsDiff = (
    obs: ReturnType<typeof affectedObservers>,
    sc: NameAllocator,
    names?: ReadonlyMap<string, string>
  ) =>
    observeDiff(w, ctx, behaviors, obs, {
      name: (c) => sc.take(c ? 'chgObs' : 'prevObs'),
      read: (id) => `${(names ?? ctx.fnNames).get(id)!}()`,
      fire: (fn) => `${sup('actions', 'observeCallback')}(${(names ?? ctx.fnNames).get(fn)!}())`,
    });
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
    // Action expressions read staged state; publication observers compare the
    // live values before and after the complete write group is published.
    const diff = obsDiff(obs, sc, liveFnNames);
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
    diff();
    if (hasPres) w.line('$pubView();');
    if (nativeCap) w.line('$syncNative();');
  };

  // Emit component-scoped interfaces and fixed-instance presence validator.
  emitProjectionInterface(w, false, projType, body, (fn) =>
    tsType(behaviors.get(fn)!.binding.type)
  );
  if (hasHandle) {
    emitHandleInterface(
      w,
      false,
      handleType,
      projType,
      body,
      (fnId) => behaviors.get(fnId)!.params,
      tsType,
      (fnId) => {
        const type = behaviors.get(fnId)!.binding.type;
        return `${sup('actions', 'ActionDispatch', true)}${type === 'unit' ? '' : `<${tsType(type)}>`}`;
      },
      focusCmd,
      () => sup('traits', 'FocusRequestOptions', true),
      resetCmd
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
    const orig = q(`${compName}.${prop.name}`),
      { pres, inner, present, omitted } = propPresence(ctx.ir, prop, orig, (e) => sup('values', e));
    const trusted = ctx.trustedHostTypes && !prop.options && isTrustedScalar(ctx.ir, inner);
    const val = emitReadValue(ctx, inner, raw, orig, prop.options, trusted);
    return trusted && !pres
      ? val
      : `(((${raw}) as unknown) === undefined ? ${omitted()} : ${present(val)})`;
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
      if (propFrame) {
        // Setup runs the first effect immediately. Subsequent pre-flush runs
        // publish after prop patching and before this component renders.
        w.line(`const ${propFrame} = ${vue('shallowRef')}<typeof $props>();`);
        w.line(
          `${vue('watchEffect')}(() => { ${propFrame}.value = { ...$props }; }, { flush: 'pre' });`
        );
      }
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
      const localMutable = localOnly && !isVue3 && analysis.writtenFields.has(f.binding.id);
      const lv =
        localMutable ||
        (!cellByField.has(f.binding.id) && !analysis.writtenFields.has(f.binding.id))
          ? fieldMembers.get(f.binding.id)!
          : ctx.names.take(`init_${f.binding.name}`);
      withEnv(ctx, initHooks, initPures, () => {
        if (initFn.body.length === 1 && initFn.body[0]!.kind === 'return' && initFn.body[0]!.value)
          w.line(
            `${localMutable ? 'let' : 'const'} ${lv}: ${ft} = ${emitExpr(ctx, initFn.body[0]!.value)};`
          );
        else
          w.block(
            `${localMutable ? 'let' : 'const'} ${lv}: ${ft} = (() => {`,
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
      // Vue proxies data() onto the public instance. Observe the publication cells
      // in the closure so only the declared projections can read them from a ref.
      w.line(
        `const $st: { ${tEntries.join('; ')} } = ${vue2Constructor()}.observable({ ${vEntries.join(', ')} });`
      );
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
            const vals = collectPresViewVals(
              body,
              matCap,
              matRules,
              () => {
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
                return mergeStyleRulesExpr(
                  () => sup('traits', 'mergeTwTokensV0'),
                  st,
                  rules,
                  (id) => `${fnName(id)}()`
                );
              },
              (id) => `${fnName(id)}()`,
              '$inputs.preferenceSource',
              '$inputs.materialProvider'
            );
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
        effects: boolean;
        plan: TaskPlan;
      }[] = [];
      withEnv(ctx, liveHooks, ctx.fnNames, () => {
        for (const task of body.tasks) {
          const fn = behaviors.get(task.fn)!,
            f = analysis.behaviors.get(task.fn)!,
            key = taskKeys.get(task.fn)!;
          const wids = body.fields.map((x) => x.binding.id).filter((id) => f.writes.has(id));
          const ret = tsType(fn.binding.type);
          const viewFields = wids.map(
            (id) => `${pk(fieldKeys.get(id)!)}: ${tsType(ctx.fieldsById.get(id)!.binding.type)}`
          );
          if (f.execution.effects)
            viewFields.push(`$deliver?: () => ${sup('actions', 'ActionResult', true)}`);
          if (f.task!.publications.length > 1) viewFields.push('$publication?: number');
          const vt = viewFields.length ? `{ ${viewFields.join('; ')} }` : 'undefined';
          const needIn = hasInputs && runReadsInputs(analysis, f, wids);
          taskDecls.push({
            key,
            policy: task.policy,
            lifetime: task.lifetime,
            wids,
            vt,
            ret,
            needIn,
            effects: f.execution.effects,
            plan: f.task!,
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
              withEnv(ctx, tHooks, fnMap, () =>
                emitStmtList(ctx, w, fn.body, sc.scope(), {
                  commit: (boundary, scope) => {
                    emitTaskCommitSelection(w, f.task!, boundary, '$tv');
                    if (!boundary.effects.length) return;
                    const effects = boundary.effects.map((effect) =>
                      emitEffectCallback(ctx, effect, scope, () => {
                        if (effect.kind === 'emit')
                          return `${emitSig(ctx.signalsById.get(effect.target)!, emitExpr(ctx, effect.value))}`;
                        const args = effect.args.map((arg) => emitExpr(ctx, arg));
                        if (effect.effect === 'start') {
                          const key = taskKeys.get(effect.fn)!;
                          return `$tasks.${key}.start(($e) => $e(), ($v, $t) => $run_${key}($v, $t${args.length ? `, ${args.join(', ')}` : ''}), ${sup('owned-tasks', 'observeNativeTask')})`;
                        }
                        if (effect.effect === 'cancel')
                          return `$tasks.${taskKeys.get(effect.fn)!}.cancel(($e) => $e())`;
                        if (effect.cap === 'anatomy')
                          return `(${anatomyThunk(effect.op ?? effect.fn, args)})()`;
                        reject(
                          'host-lowering',
                          effect.source,
                          `Vue cannot deliver ${effect.cap}.${effect.op} from a task.`
                        );
                      })
                    );
                    w.line(
                      `$tv.$deliver = () => ${sup('actions', 'sendSignals')}($owner, ${effects.join(', ')});`
                    );
                  },
                  fail: (st) =>
                    w.line(
                      `throw new (${sup('actions', 'ActionFailure')})(${q(st.reason)}, ${spanLit(st.source)});`
                    ),
                  task: {
                    plan: f.task!,
                    view: '$tv',
                    rebind: true,
                    discard: '_r',
                    done: `undefined as unknown as ${ret}`,
                    joinSig: () => `($nv: ${vt}, $nt: ${TC}<${vt}, ${ret}>): ${TE}<${vt}, ${ret}>`,
                    command: (st, s) => {
                      const ext = ctx.externsById.get(st.extern)!;
                      const avs = st.args.map((arg) => {
                        const v = s.take('arg');
                        w.line(`const ${v} = ${emitExpr(ctx, arg)};`);
                        return v;
                      });
                      return `($sig) => ${
                        ext.intrinsic === 'delay'
                          ? `${sup('owned-tasks', 'ownedDelay')}(${avs[0]!}, $sig)`
                          : `${chk}(${externs.get(ext.binding.id)!}(${[...avs, '$sig'].join(', ')}), ($v) => ${emitReadValue(ctx, ext.binding.type, '$v', q(ext.name))})`
                      }`;
                    },
                  },
                })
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
                    `const $view: ${d.vt} = ${d.wids.length || d.effects ? `{ ${d.wids.map((id) => `${pk(fieldKeys.get(id)!)}: ${readField(id)}`).join(', ')} }` : 'undefined'}; $body($view);`
                  );
                  emitTaskPublication(w, d.plan, '$view', (fields) =>
                    emitPublish(
                      fields.map((id) => ({ field: id, value: mem('$view', fieldKeys.get(id)!) })),
                      ctx.names.scope()
                    )
                  );
                  w.line(
                    d.effects
                      ? `return $view.$deliver?.() ?? ${fa}($owner);`
                      : `return ${fa}($owner);`
                  );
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
      const staged = facts!.execution.stageWrites;
      const reenter = facts!.execution.reenter;
      const carriesValue = !localOnly && fn.binding.type !== 'unit';
      const pNames = fn.params.map((p) => {
        const n = sc.take(p.name);
        ctx.localNames.set(p.id, n);
        return n;
      });
      const sigParams = fn.params.map((p, i) => `${pNames[i]!}: ${tsType(p.type)}`);
      if (isCln) sigParams.push(`$dispatch = ${sup('actions', 'dispatchAction')}`);
      const resultType = localOnly
        ? 'void'
        : `${sup('actions', 'ActionDispatch', true)}${carriesValue ? `<${tsType(fn.binding.type)}>` : ''}`;

      withEnv(ctx, liveHooks, ctx.fnNames, () =>
        w.block(
          `const ${fnName(fn.binding.id)} = (${sigParams.join(', ')}): ${resultType} => {`,
          () => {
            if (fn.params.length) {
              w.block('if ($owner.active()) {', () =>
                fn.params.forEach((p, i) => {
                  const chk = emitReadValue(
                    ctx,
                    p.type,
                    pNames[i]!,
                    q(`${compName}.${fn.binding.name}.${p.name}`)
                  );
                  w.line(isComposite(ctx.ir, p.type) ? `${pNames[i]!} = ${chk};` : `${chk};`);
                })
              );
            }
            const needsIn = hasInputs && runReadsInputs(analysis, facts, written);
            const emitBody = () => {
              const completion = actionCompletion(
                w,
                carriesValue,
                (name) => sup('actions', name),
                localOnly ? undefined : () => sup('actions', 'committed')
              );
              if (needsIn) w.line('$inputs = $in;');
              const stage = new Map<string, string>();
              const previous = new Map<string, string>();
              // Vue 2's reactive number setter collapses signed zero. Keep proven local
              // scalars in the closure and ask Vue to render once after the commit.
              if (localOnly && !isVue3)
                for (const field of written) {
                  const before = sc.take(`before_${ctx.fieldsById.get(field)!.binding.name}`);
                  previous.set(field, before);
                  w.line(`const ${before} = ${readField(field)};`);
                }
              if (staged)
                for (const fid of written) {
                  const sv = sc.take(`s_${ctx.fieldsById.get(fid)!.binding.name}`);
                  stage.set(fid, sv);
                  w.line(`let ${sv} = ${readField(fid)};`);
                }
              const actHooks: Partial<HostHooks> = {
                readState: (field) => stage.get(field.binding.id) ?? readField(field.binding.id),
                writeState: (id, value) => `${stage.get(id)!} = ${value}`,
              };
              const fnMap = staged
                ? emitStagedPures(fn.binding.id, new Set(stage.keys()), actHooks, sc)
                : ctx.fnNames;
              const effectCode = (effect: import('../ir.ts').CommitEffect): string => {
                if (effect.kind === 'emit')
                  return emitSig(ctx.signalsById.get(effect.target)!, emitExpr(ctx, effect.value));
                const args = effect.args.map((arg) => emitExpr(ctx, arg));
                if (effect.effect === 'start') {
                  const key = taskKeys.get(effect.fn)!;
                  return `$tasks.${key}.start(($e) => $e(), ($v, $t) => $run_${key}($v, $t${args.length ? `, ${args.join(', ')}` : ''}), ${sup('owned-tasks', 'observeNativeTask')})`;
                }
                if (effect.effect === 'cancel')
                  return `$tasks.${taskKeys.get(effect.fn)!}.cancel(($e) => $e())`;
                if (effect.cap === 'anatomy')
                  return `(${anatomyThunk(effect.op ?? effect.fn, args)})()`;
                reject(
                  'host-lowering',
                  effect.source,
                  `Vue cannot deliver ${effect.cap}.${effect.op}.`
                );
              };
              withEnv(ctx, actHooks, fnMap, () =>
                emitStmtList(ctx, w, fn.body, sc, {
                  ret: (value) => completion.ret(value && emitExpr(ctx, value)),
                  leaf: (statement, scope) => {
                    if (statement.kind === 'set' && !staged)
                      emitPublish(
                        [{ field: statement.target, value: emitExpr(ctx, statement.value) }],
                        scope
                      );
                    else emitStmt(ctx, statement, w, scope);
                  },
                  fail: (statement) =>
                    w.line(
                      reenter
                        ? `throw new (${sup('actions', 'ActionFailure')})(${q(statement.reason)}, ${spanLit(statement.source)});`
                        : `return { status: "failed", reason: ${q(statement.reason)}, source: ${spanLit(statement.source)} } as const;`
                    ),
                  commit: (boundary, scope) => {
                    if (staged)
                      emitPublish(
                        boundary.fields.map((field) => ({ field, value: stage.get(field)! })),
                        scope
                      );
                    const effects = boundary.effects.map((effect) =>
                      emitEffectCallback(ctx, effect, scope, () => effectCode(effect))
                    );
                    if (localOnly && !isVue3 && boundary.fields.length)
                      w.line(
                        `if (${boundary.fields.map((field) => `!Object.is(${previous.get(field)!}, ${readField(field)})`).join(' || ')}) $vm.$forceUpdate();`
                      );
                    completion.commit(
                      effects.length
                        ? `${sup('actions', 'sendSignals')}($owner, ${effects.join(', ')})`
                        : undefined,
                      scope
                    );
                  },
                })
              );
            };
            const via = isCln && '$dispatch',
              param = needsIn ? `$in: ${inputsType}` : '';
            if (localOnly) emitBody();
            else
              emitDispatchShell(
                w,
                {
                  reenter,
                  sup: (n) => sup('actions', n),
                  via,
                  param,
                  touch: hasInputs,
                  ...(carriesValue && {
                    result: `${sup('actions', 'ActionResult', true)}<${tsType(fn.binding.type)}>`,
                  }),
                },
                emitBody
              );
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
            const { controlled: dyn, bindings } = analysis.inputPublication;
            const obs = affectedObservers(analysis.observers, bindings);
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
                    let diff = () => {};
                    const obsIds = obs.flatMap((o) => o.watched),
                      ctxDeps = new Set(ctxObs.map((c) => c.binding.id));
                    if (obs.length) {
                      if (hasInputs) w.line('$inputs = $before;');
                      const bMap = ctxObs.length
                        ? emitStagedPures(obsIds, ctxDeps, sh('$before'), sc, true)
                        : undefined;
                      diff = withEnv(ctx, sh('$before'), bMap, () => obsDiff(obs, sc));
                    }
                    if (dyn.length)
                      emitPublish(
                        dyn.map((p) => {
                          const inp = mem('$after', ctx.propsById.get(p.prop)!.name);
                          return {
                            field: p.local,
                            value: `(${inp}.kind === "present" ? ${inp}.value : ${readField(p.local)})`,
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
                      withEnv(ctx, sh('$after'), aMap, diff);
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
      return mergeStyleRulesExpr(
        () => sup('traits', 'mergeTwTokensV0'),
        node.style ? `${fnName(node.style)}()` : undefined,
        rules,
        (id) => `${fnName(id)}()`
      );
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
            const pred = c.response ? behaviors.get(c.response.when) : undefined,
              ls: string[] = [];
            let predExpr = pred
              ? `${fnName(pred.binding.id)}(${pred.params.length ? '$facts' : ''})`
              : '';
            if (pred && c.payload) {
              const res = inlinePredicateExpr(
                ctx,
                pred,
                ctx.names.scope(),
                '$facts',
                '$inputs',
                hasInputs ? '$inputs = $owner.read();' : undefined,
                readField,
                readCtx,
                predExpr
              );
              ls.push(...res.snaps);
              predExpr = res.expr;
            }
            emitDomEventConnection(
              w,
              ctx.imports,
              c,
              ls,
              predExpr,
              behaviors.get(c.fn),
              (a) => `${obs}(${fnName(c.fn)}(${a}))`,
              presses
            );
          }
          const rDis = body.view.kind === 'element' ? body.view.disabled : undefined;
          const acc = cap('accessible'),
            guards = [
              ...new Set(
                [rDis, capInputFn(acc, 'disabled')].filter((x): x is string => Boolean(x))
              ),
            ];
          const en = guards.length
            ? `() => { ${guards.some((g) => analysis.behaviors.get(g)?.readsInputs) ? readIn : ''}return !(${guards.map((g) => `${fnName(g)}()`).join(' || ')}); }`
            : '';
          const rAct = body.view.kind === 'element' ? body.view.activate : undefined;
          for (const id of new Set([acc?.callback, ...(trigCap ? [rAct] : [])])) {
            if (id && !body.connections?.some((c) => c.event === 'press.commit' && c.fn === id))
              (presses.get('commit') ?? presses.set('commit', []).get('commit')!).push(
                `() => { ${obs}(${fnName(id)}()); }`
              );
          }
          const foc = cap('focus');
          const fg = [
            ...new Set([
              ...guards,
              ...(capInputFn(foc, 'disabled') ? [capInputFn(foc, 'disabled')!] : []),
            ]),
          ];
          emitTraitAttachments(w, {
            presses,
            trigCap,
            trigParent: '$owner.read().puiTriggerParent',
            hasTriggerChild,
            bindPress: () => sup('elements', 'bindPress'),
            enabledExpr: en,
            focusCap: foc,
            focusEnabled: fg.length
              ? `() => !(${fg.map((g) => `${fnName(g)}()`).join(' || ')})`
              : undefined,
            prefCap,
            prefItems,
            prefSource: '$owner.read().preferenceSource',
            labelCap,
            nativeCap,
            nativeSuffix: ' $syncNative();',
            actionCall: (fn, args) => `${obs}(${fnName(fn)}(${args}))`,
          });
          if (hasPres) {
            const rep = (k: CapabilityKind) => {
              const f = cap(k)?.callback;
              return f ? `($f) => { ${obs}(${fnName(f)}($f)); }` : 'undefined';
            };
            const ro = (c: CapabilityUse, ex: string[] = []) =>
              `() => { ${readIn}return ${capObjLiteral(c, (id) => `${fnName(id)}()`, ex)}; }`;
            w.line(`$geometry.attach($root, $signal, ${rep('geometry')});`);
            w.line('const $rev = $pubView();');
            const keeps = overlayKeepsExpr(
              cap('overlay'),
              cap('presence'),
              '$presence',
              (id) => `${fnName(id)}()`,
              'true'
            );
            emitPresentationAttachments(w, body, matRules, {
              overlayOwner: `${isVue3 ? '$overlay.owner' : '$vm.$el'} as HTMLElement`,
              refresh,
              presKeeps: keeps,
              families,
              familyDomain: (slot) => `$${slot}.domain`,
              call: (id) => `${fnName(id)}()`,
              ro,
              rep,
              supImport: sup,
              wrapMatCands: (cT, ps) =>
                `() => { ${readIn}const $c: ${cT}[] = []; ${ps} return $c; }`,
            });
            w.line(`${cap('overlay') ? '$overlay.project(); ' : ''}$geometry.commit($rev);`);
          }
          emitAnatomyClaimAttachments(w, claims, {
            slotRef: (slot) => `$${slot}`,
            trigSurface: trigCap ? '$triggerRoute.surface' : undefined,
            tsType,
            projFn: (name) => body.projections.find((p) => p.name === name)!.fn,
            stateBody: (fn) =>
              `{ ${analysis.behaviors.get(fn)?.readsInputs ? readIn : ''}return ${fnName(fn)}(); }`,
            actionFn: (name) => body.actions.find((x) => x.name === name)!.fn,
            actionCall: (fn, args) => `${obs}(${fnName(fn)}(${args}))`,
            subHasParam: (fn) => behaviors.get(fn)!.params.length > 0,
          });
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
            fDis = capInputFn(foc, 'disabled');
          if (!attrs.tabIndex && foc && (node.tag !== 'button' || fDis))
            at.push(['tabindex', fDis ? `(${fnName(fDis)}() ? "-1" : "0")` : '"0"']);
          for (const { name, value } of rootA11yEntries(
            cap('accessible'),
            (id) => `${fnName(id)}()`
          ))
            at.push([name, value]);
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
          const gs = [
            localOnly
              ? 'if (!$viewActive) return;'
              : 'if (!$viewActive || !$owner.active()) return;',
          ];
          if (node.disabled) {
            if (analysis.behaviors.get(node.disabled)?.readsInputs)
              gs.push('$inputs = $owner.read();');
            gs.push(`if (${attrs.disabled}) return;`);
          }
          gs.push(
            localOnly ? `${clickFn}();` : `${sup('actions', 'observeNativeAction')}(${clickFn}());`
          );
          click = `() => { ${gs.join(' ')} }`;
        }
        const tag = node.tag === 'native-control' ? capabilityTag(nativeCap!) : node.tag;
        let kidExpr = `[${spread(node.children, kids)}]`;
        if (isRoot && hasPres) {
          if (cap('window')) {
            const sl = isVue3 ? '$slots.item' : '$vm.$scopedSlots.item';
            const rd = isVue3
              ? '{ key: $k, "data-window-key": $k, style: $window.rowStyle($req.start + $i) }'
              : '{ key: ":" + $k, attrs: { "data-window-key": $k }, style: $window.rowStyle($req.start + $i) }';
            kidExpr = `[${h}("div", { style: $window.trackStyle }, $req ? $req.keys.map(($k, $i) => ${h}("div", ${rd}, ${sl}?.({ key: $k }))) : [])]`;
          }
          const keeps = overlayKeepsExpr(
            cap('overlay'),
            cap('presence'),
            '$presence',
            (id) => `${fnName(id)}()`
          );
          if (keeps) kidExpr = `(${keeps} ? ${kidExpr} : [])`;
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
      needsOwner
        ? '$owner.release();'
        : localOnly
          ? hasActivate
            ? '$viewActive = false;'
            : ''
          : '$alive = false;',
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
      w.line(`Object.defineProperty($vm, ${vue2Key}, { value: { ${api.join(', ')} } });`);
      w.line('return {};');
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
            ? emitTextOptions(p.options)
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
    const Vue = vue2Constructor();
    const createElement = vue('CreateElement', true);
    const vnode = vue('VNode', true);
    const hasProvide = body.provides.length > 0 || rootClaims.length > 0;
    // The development render proxy and lifecycle hooks use different receivers.
    // A non-enumerable symbol on the VM resolves the same delegates through either.
    const owner = `${vue2Owner}(this)`;
    w.line(`const ${vue2Key} = Symbol();`);
    w.block(`const ${vue2Owner} = (vm: object) => (vm as { [${vue2Key}]: {`, () => {
      w.line(`render(h: ${createElement}): ${vnode};`);
      if (hasHandle) w.line(`readonly handle: ${handleType};`);
      if (hasProvide) w.line('provide(): Record<PropertyKey, unknown>;');
      if (hasWatch || watchTraits) w.line('init(): void;');
      if (hasMount) w.line('mount(): void;');
      if (hasPres || nativeCap) w.line('sync(): void;');
      if (hasAct) w.line('act(on: boolean): void;');
      if (hasDispose) w.line('dispose(): void;');
    }, `} })[${vue2Key}];`);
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
        if (hasProvide)
          w.line(`provide(): Record<PropertyKey, unknown> { return ${owner}.provide(); },`);
        if (hasHandle)
          w.line(`computed: { handle(): ${handleType} { return ${owner}.handle; } },`);
        if (hasWatch || watchTraits) w.line(`created(): void { ${owner}.init(); },`);
        if (hasMount) w.line(`mounted(): void { ${owner}.mount(); },`);
        if (hasPres || nativeCap) w.line(`updated(): void { ${owner}.sync(); },`);
        if (hasAct) {
          w.line(`activated(): void { ${owner}.act(true); },`);
          w.line(`deactivated(): void { ${owner}.act(false); },`);
        }
        if (hasDispose) w.line(`beforeDestroy(): void { ${owner}.dispose(); },`);
        w.line(`render(h: ${createElement}): ${vnode} { return ${owner}.render(h); },`);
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
  if (target === 'vue2') names.take('Symbol');
  const imports = new ImportBag(names);
  const dataUsage = allocDataUsage(unit.ir, names);
  const baseCtx = moduleTsContext(
    unit,
    names,
    imports,
    dataUsage,
    { target } as HostHooks,
    options
  );
  const externs = emitExternImports(baseCtx, unit.reachedExterns);
  const keys = new Map(
    unit.ir.keys.map((k) => [k.binding.id, names.take(k.exportName ?? k.binding.name)])
  );
  const families = buildAnatomyFamilies(unit.ir, names);
  const bodies: ComponentBody[] = [...unit.ir.components, unit.ir];
  const childNames = new Map(
    bodies.map((b) => [
      b.id,
      names.take(b === unit.ir ? (options.componentName ?? b.name) : b.name),
    ])
  );
  const winKids = collectWindowRenderers(bodies);

  const bodyWriter = new CodeWriter();
  for (const b of bodies) {
    const ctx = bodyTsContext(baseCtx, b);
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
    () => imports.add(`${SUP}traits`, 'FocusRequestOptions', 'FocusRequestOptions', true),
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
