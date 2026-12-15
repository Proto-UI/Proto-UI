/** React host realization with a direct TypeScript AST path for proven local components. */
import ts from 'typescript';
import {
  bitsToNumber,
  capabilityActionIds,
  capabilityOf,
  componentBodies,
  hasSlot,
  lookupDataType,
  viewNodes,
  type CapabilityKind,
  type CapabilityUse,
  type CommitEffect,
  type ComponentBody,
  type ComponentIR,
  type DataRef,
  type ElementView,
  type Expr,
  type InputBinding,
  type ValueType,
} from '../ir.ts';
import {
  printExpression,
  printNode,
  factory as tsFactory,
  identifier,
  member,
  call,
  hostExpression,
} from './typescript-ast.ts';
import { tsVariable, tsBlock } from './typescript-flow.ts';
import { PREFERENCE_KEYS } from '../capabilities.ts';
import {
  affectedObservers,
  mapExpr,
  runReadsInputs,
  trivialPureValue,
  type LoweredUnit,
} from '../middle.ts';
import type { ReactExternBindings } from '../targets/extern-bindings.ts';
import { bindTaskExterns, moduleExports } from './typescript-extern.ts';
import { validateReactProps } from '../targets/host-props.ts';
import { controlledInputs, inputSelector, lowerInputRead } from './typescript-input.ts';
import { reactInputState } from '../hosts/react.ts';
import { moduleValueReader } from './typescript-data.ts';
import { reject } from '../targets/validate.ts';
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
  anatomyCallCode,
  bodyFacts,
  buildAnatomyFamilies,
  capInputFn,
  capObjLiteral,
  collectAnatomyClaims,
  collectPresViewVals,
  collectTraitPropTypes,
  emitAnatomyClaimAttachments,
  emitAnatomyInterfaces,
  emitDataDecls,
  emitDispatchShell,
  emitDomEventConnection,
  emitEquality,
  lowerEquality,
  emitCommitEffects,
  emitView,
  emitExprNode as emitTsExprNode,
  emitHandleInterface,
  emitPartAliases,
  emitPresentationAttachments,
  emitProjectionInterface,
  emitPropsInterface,
  emitTaskCommitSelection,
  emitTaskPublication,
  emitTraitAttachments,
  emitTsType,
  fieldsReadBy,
  eventPropName,
  mergeStyleRulesExpr,
  moduleTsContext,
  observeDiff,
  overlayKeepsExpr,
  rootA11yEntries,
  spanLit,
  emitStmtList,
  type StmtOps,
  triggerBodyIds,
  viewReadFns,
  type HostHooks,
} from './ts-common.ts';

export interface ReactEmitOptions {
  readonly bindings?: ReactExternBindings;
  readonly trustedHostTypes?: boolean;
  readonly componentName?: string;
  readonly minimumReact?: string;
}

const VERSIONED = /^use(?:PublishedInputs|ProvidedContext|Retained|TaskLifetime)/;
const SUP = '@proto.ui/compiler/support/';
const PRES_CTRLS = [
  ['overlay', 'overlay', 'OverlaySurface', '$overlay'],
  ['window', 'viewport', 'WindowCoordinator', '$window'],
  ['presence', 'structural-presence', 'StructuralPresence', '$presence'],
  ['material', 'material', 'MaterialSurface', '$material'],
] as const;

const isData = (t: ValueType): t is DataRef => t.startsWith('data:');
const cap1 = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

/** Return true when the target React floor still needs React 18.3-19.1 lifecycle shims. */
export function supportsEarlierReact(minimum?: string): boolean {
  if (minimum === undefined) return true;
  const m = /^(\d+)\.(\d+)$/.exec(minimum);
  if (!m)
    throw new TypeError(
      `minimumReact must be a major.minor release such as "19.2", not ${q(minimum)}.`
    );
  const maj = Number(m[1]),
    min = Number(m[2]);
  if (maj < 18 || (maj === 18 && min < 3))
    throw new RangeError(
      `minimumReact ${minimum} is before React 18.3, the earliest supported release.`
    );
  return maj < 19 || (maj === 19 && min < 2);
}

interface ExprHooks {
  prop: (p: InputBinding) => string;
  field: (id: string) => string;
  ctx: (id: string) => string;
  part?: (famId: string) => string;
  locals: Map<string, string>;
}
/** React's statement printing: leaves receive printed values; a return its printed value. */
type ReactOps = Pick<StmtOps, 'fail' | 'task' | 'commit'> & {
  set?: (t: string, v: ts.Expression, sc: NameAllocator) => readonly ts.Statement[];
  ret?: (v?: string) => void;
};

/** Emit a complete TypeScript/TSX React module for a Structured HIR v6 component unit. */
export function emitReactModule(unit: LoweredUnit, options: ReactEmitOptions = {}): string {
  const earlier = supportsEarlierReact(options.minimumReact),
    trusted = options.trustedHostTypes ?? false;
  const ir = unit.ir,
    bodies = componentBodies(ir);
  const triggerBodies = triggerBodyIds(bodies);

  const names = new NameAllocator();
  const reservedNames =
    'Error RangeError Object Number String Symbol Promise ReturnType HTMLElement performance $props $ref $inputs $self $owner $handle $tasks $signal $effects $before $after $bindInputs $run $retireTasks $geometry $overlay $window $presence $material $preferences $nativeControl $focusTarget $triggerRoute $labelParticipant $portalOwner $setPortalOwner $refresh $revision $windowRequest $publishView $updateNativeControl $sample $facts'.split(
      ' '
    );
  for (const r of reservedNames) names.take(r);

  const imports = new ImportBag(names);
  const useR = (n: string, t = false) => imports.add('react', n, n, t);
  const useDom = (n: string) => imports.add('react-dom', n, n);
  const useMod = (mod: string, n: string, t = false) => imports.add(`${SUP}${mod}`, n, n, t);
  const useSup = (n: string, t = false) =>
    VERSIONED.test(n)
      ? useMod(
          earlier
            ? 'react/earlier'
            : n === 'usePublishedInputs' || n === 'useProvidedContext'
              ? 'react'
              : 'react/retained',
          n,
          t
        )
      : useMod(n === 'useCreatedActions' ? 'react/retained' : 'react', n, t);

  const claim = moduleExports(unit);

  const compNames = new Map(
    bodies.map((b) => {
      const pub = b === ir && options.componentName ? options.componentName : b.name;
      validateReactProps(b, unit.bodies.get(b.id)!);
      const facts = bodyFacts(b, triggerBodies);
      claim(pub, b.id, b.source);
      claim(`${pub}Props`, b.id, b.source);
      if (b.projections.length) claim(`${pub}Projection`, b.id, b.source);
      if (facts.hasHandle) claim(`${pub}Handle`, b.id, b.source);
      return [
        b.id,
        {
          pub,
          local: names.take(pub),
          facts,
          propsT: names.take(`${pub}Props`),
          projT: b.projections.length ? names.take(`${pub}Projection`) : '',
          handleT: facts.hasHandle ? names.take(`${pub}Handle`) : '',
        },
      ] as const;
    })
  );

  const dataUsage = allocDataUsage(ir, names);

  const usedKeys = new Set(
    bodies.flatMap((b) => [...b.consumes.map((c) => c.key), ...b.provides.map((p) => p.key)])
  );
  const keys = new Map<string, { key: ComponentIR['keys'][number]; name: string }>();
  for (const k of ir.keys) {
    if (k.exportName === undefined && !usedKeys.has(k.binding.id)) continue;
    keys.set(k.binding.id, { key: k, name: names.take(k.exportName ?? k.binding.name) });
  }

  const families = buildAnatomyFamilies(ir, names);

  const tsCtx = moduleTsContext(unit, names, imports, dataUsage, null as never, {
    trustedHostTypes: trusted,
  });
  const externs = bindTaskExterns(unit, tsCtx, names, imports, options.bindings, claim, true);

  const tsType = (t: ValueType) => emitTsType(tsCtx, t);
  const eqExpr = (t: ValueType | undefined, a: string, b: string, same = false) =>
    emitEquality(tsCtx, t, a, b, same);
  const support = (name: string) => identifier(useSup(name));
  const readValue = moduleValueReader(tsCtx, support);
  const readVal = (type: ValueType, raw: string, origin: string) =>
    printExpression(readValue(type, hostExpression(raw), hostExpression(origin)));
  const nans = new Map<string, string>();
  const nanConst = (hex: string) =>
    nans.get(hex) ?? nans.set(hex, names.take(`nan_${hex}`)).get(hex)!;

  // Emit module-level context keys and anatomy channels.
  const w = new CodeWriter();
  for (const { key, name } of keys.values()) {
    const id = names.take(`${name}Id`),
      orig = q(`Context ${q(key.debugName)}`);
    w.line(`const ${id} = Symbol();`);
    w.line(
      `${key.exportName === name ? 'export ' : ''}const ${name} = ${useSup('createNativeContext')}<${tsType(key.binding.type)}, typeof ${id}>(${id}, ${q(key.debugName)}, ($v) => ${readVal(key.binding.type, '$v', orig)}, ($a, $b) => ${eqExpr(key.binding.type, '$a', '$b', true)});`
    );
    if (key.exportName && key.exportName !== name)
      w.line(`export { ${name} as ${key.exportName} };`);
  }
  emitAnatomyInterfaces(families, tsType, () => useMod('traits', 'FocusRequestOptions', true), w);
  for (const { table, channel } of families.values()) {
    w.line(
      `const ${channel} = ${useR('createContext')}<${useMod('anatomy', 'PartDomain', true)}<${table}> | undefined>(undefined);`
    );
  }

  // Emit each component body in the compilation unit.
  for (const body of bodies) {
    const info = unit.bodies.get(body.id)!,
      { pub, local, propsT, projT, handleT, facts: component } = compNames.get(body.id)!;
    const cap = <K extends CapabilityKind>(k: K) => capabilityOf(body.capabilities, k);
    const {
      hasPres,
      nativeCap,
      nativeControl,
      nativeTag,
      styleRules,
      matRules,
      loneBtn,
      conns,
      focusCmd,
      resetCmd,
      hasHandle,
      composesTrigger,
    } = component;
    const focusCap = cap('focus'),
      accCap = cap('accessible'),
      trigCap = cap('trigger');
    const labelCap = cap('control-label'),
      prefCap = cap('preferences'),
      ovCap = cap('overlay');
    const winCap = cap('window'),
      presCap = cap('presence'),
      matCap = cap('material');

    const claims = collectAnatomyClaims(body, families, (family) => `$inj_${family.slot}`);

    const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
    const props = new Map(body.props.map((p) => [p.id, p]));
    const fields = new Map(body.fields.map((f) => [f.binding.id, f]));
    const sigs = new Map(body.signals.map((s) => [s.id, s]));

    const viewFields = fieldsReadBy(body, info, viewReadFns(body, true));
    const activateIds = [...viewNodes(body.view)].flatMap((n) =>
      n.kind === 'element' && n.activate ? [n.activate] : []
    );
    const hasTriggerChild = Boolean(trigCap) && composesTrigger;

    const hasAttachSteps =
      hasPres ||
      Boolean(nativeCap || focusCap || prefCap || trigCap || labelCap || accCap?.callback) ||
      body.tasks.some((t) => t.lifetime === 'view') ||
      conns.length > 0 ||
      claims.length > 0;
    const needsInputView = hasAttachSteps || Boolean(body.unmounted?.length);
    const endViewEarly =
      needsInputView && Boolean(body.unmounted?.length || focusCap || prefCap || hasPres);

    const traitProps = collectTraitPropTypes(info.reservedProps, useMod);
    const hasHostIn =
      body.props.length > 0 ||
      body.signals.length > 0 ||
      traitProps.length > 0 ||
      claims.length > 0;
    const hasCtx = body.consumes.length > 0,
      hasIn = hasHostIn || hasCtx,
      needsSync = info.needsSyncRecord;
    const fixedProps = body.props.filter(
      (p) =>
        p.controlMode === 'fixed-instance' && lookupDataType(ir.types, p.type)?.kind === 'presence'
    );
    const hasOwner =
      !info.localOnly &&
      (hasHandle ||
        body.tasks.length > 0 ||
        body.provides.length > 0 ||
        body.created.length > 0 ||
        needsInputView ||
        info.observers.inputDependencies.length > 0 ||
        Boolean(loneBtn) ||
        activateIds.length > 0);

    const obsInputIds = new Set(info.observers.inputDependencies);
    const ctxs = new Map(
      body.consumes.map((c, i) => [
        c.binding.id,
        {
          binding: c.binding,
          keyId: c.key,
          src: `$c${i}`,
          val: `$v${i}`,
          ...(obsInputIds.has(c.binding.id) ? { snap: `$s${i}` } : {}),
        },
      ])
    );
    // Semantic IDs select tasks; authored labels only suggest their internal member names.
    const tasks = new Map(
      body.tasks.map((t) => {
        const b = fns.get(t.fn)!;
        return [
          t.fn,
          {
            key: names.take(`$task_${b.binding.name}`),
            fnName: names.take(`task_${b.binding.name}`),
            viewT: names.take(`${pub}${cap1(b.binding.name)}View`),
          },
        ];
      })
    );

    const pureNames = new Map<string, string>(),
      actNames = new Map<string, string>(),
      captures = new Map<string, string[]>();
    const fnParts = (id: string) =>
      claims.filter((c) => info.behaviors.get(id)?.capOps.has(`anatomy:${c.family.family.id}`));
    const partT = (c: (typeof claims)[number]) =>
      `${useMod('anatomy', 'PartParticipant', true)}<${c.family.table}, ${q(c.role)}>`;
    const depOrder = [
      ...body.props.map((p) => p.id),
      ...body.consumes.map((c) => c.binding.id),
      ...body.fields.map((f) => f.binding.id),
    ];
    const actSc = names.scope();
    for (const fn of body.behaviors) {
      if (!info.reachedBehaviors.has(fn.binding.id)) continue;
      if (fn.phase === 'pure' || fn.phase === 'init') {
        const prov = body.provides.find((p) => p.fn === fn.binding.id);
        pureNames.set(fn.binding.id, names.take(prov ? keys.get(prov.key)!.name : fn.binding.name));
        const reads = info.behaviors.get(fn.binding.id)?.reads ?? new Set<string>();
        captures.set(
          fn.binding.id,
          depOrder.filter((id) => reads.has(id))
        );
      } else if (fn.phase === 'action') actNames.set(fn.binding.id, actSc.take(fn.binding.name));
    }

    Object.assign(tsCtx, {
      body,
      analysis: info,
      propsById: props,
      fieldsById: fields,
      signalsById: sigs,
      contextsById: new Map(body.consumes.map((c) => [c.binding.id, c])),
      fnNames: pureNames,
    });

    const inputsT = names.take(`${pub}Inputs`),
      readInFn = names.take(`read${pub}Inputs`);
    let curPart: ExprHooks['part'];
    const capExprs = (id: string): Expr[] => [
      ...(captures.get(id) ?? []).map(
        (d): Expr =>
          props.has(d)
            ? { kind: 'prop', id: d }
            : ctxs.has(d)
              ? { kind: 'context', id: d }
              : { kind: 'state', id: d }
      ),
      ...fnParts(id).map(
        (c): Expr => ({ kind: 'ref', id: curPart?.(c.family.family.id) ?? `$${c.family.slot}` })
      ),
    ];
    const bindExpr = (e: Expr): Expr => {
      if (e.kind === 'lit' && e.value.kind === 'number') {
        const hex = e.value.bits.toLowerCase();
        if (Number.isNaN(bitsToNumber(hex)) && hex !== '7ff8000000000000')
          return { kind: 'ref', id: nanConst(hex) };
      }
      if (e.kind === 'derived' || (e.kind === 'call' && !e.args.length)) {
        const id = e.kind === 'call' ? e.fn : e.id,
          value = trivialPureValue(fns.get(id));
        return value ? bindExpr(value) : { kind: 'call', fn: id, args: capExprs(id) };
      }
      if (e.kind === 'call')
        return { kind: 'call', fn: e.fn, args: [...capExprs(e.fn), ...e.args.map(bindExpr)] };
      return mapExpr(e, bindExpr);
    };

    const makeHooks = (
      mode: 'render' | 'pub',
      inE: string,
      flds: ReadonlyMap<string, string>
    ): ExprHooks => ({
      locals: new Map(),
      prop: (p) => mem(inE, p.name),
      field: (id) => flds.get(id)!,
      ctx: (id) =>
        mode === 'render' ? ctxs.get(id)!.val : `${inE}.${ctxs.get(id)!.src}.getSnapshot()`,
    });
    const emitNode = (e: Expr, h: ExprHooks) => {
      curPart = h.part;
      tsCtx.localNames = h.locals;
      tsCtx.hooks = {
        readProp: h.prop,
        readState: (f) => h.field(f.binding.id),
        readCapture: (f) => h.field(f.binding.id),
        readContext: (c) => h.ctx(c.binding.id),
        anatomyPart: (famId) => h.part?.(famId) ?? `$${families.get(famId)!.slot}`,
      } as HostHooks;
      return emitTsExprNode(tsCtx, bindExpr(e));
    };
    const emitExpr = (e: Expr, h: ExprHooks): string => printExpression(emitNode(e, h));
    const callPure = (id: string, h: ExprHooks, args: readonly Expr[] = []) =>
      emitExpr(args.length ? { kind: 'call', fn: id, args } : { kind: 'derived', id }, h);
    /** {@link StmtOps} over `h`; shared structured flow retains these local bindings. */
    const stmtOps = (h: ExprHooks, o: ReactOps): StmtOps => {
      tsCtx.localNames = h.locals;
      return {
        ...o,
        evalNode: (e) => emitNode(e, h),
        bindLocal: (b, v) => h.locals.set(b.id, v),
        ret: (v) => o.ret?.(v && emitExpr(v, h)),
        leaf: (s, sc) => {
          if (s.kind === 'set') {
            if (!o.set) reject('host-lowering', s.source, 'React write has no host realization.');
            return o.set(s.target, emitNode(s.value, h), sc);
          } else if (s.kind === 'call') {
            reject(
              'host-lowering',
              s.source,
              'An action helper reached the React printer without middle-end expansion.',
              [s.fn]
            );
          }
        },
      };
    };
    const commitEffects = (
      effects: readonly CommitEffect[],
      h: ExprHooks,
      scope: NameAllocator,
      task = false
    ): string[] => {
      tsCtx.localNames = h.locals;
      return emitCommitEffects(
        tsCtx,
        effects,
        scope,
        {
          expression: (value) => emitExpr(value, h),
          signal: (signal, value) =>
            `${mem('$i', eventPropName(signal.name, 'onCamelCase'))}?.(${value()})`,
          start: (id, args) => {
            const target = tasks.get(id)!;
            return task
              ? `${mem('$view', `$start_${target.key}`)}(${args.join(', ')})`
              : `${mem('$tasks', target.key)}.start(($e) => $e(), ($view, $task) => ${target.fnName}(${['$view', '$task', ...args].join(', ')}), ${useSup('observeNativeTask')})`;
          },
          cancel: (id) =>
            task
              ? `${mem('$view', `$cancel_${tasks.get(id)!.key}`)}()`
              : `${mem('$tasks', tasks.get(id)!.key)}.cancel(($e) => $e())`,
          anatomy: anatomyCallCode,
          host: 'React',
        },
        task,
        `$i: ${hasIn ? inputsT : 'undefined'}`
      );
    };

    const readProp = (p: InputBinding): string => {
      const props = identifier('$props');
      const raw = member(props, p.name);
      const own = call(member(identifier('Object'), 'hasOwn'), [
        props,
        tsFactory.createStringLiteral(p.name),
      ]);
      return printExpression(
        lowerInputRead(
          ir,
          p,
          raw,
          tsFactory.createStringLiteral(`${pub}.${p.name}`),
          support,
          trusted,
          'own-property',
          own,
          readValue
        )
      );
    };

    // Emit component public TypeScript interfaces and input reader.
    w.blank();
    emitProjectionInterface(w, true, projT, body, (fn) => tsType(fns.get(fn)!.binding.type));
    emitPropsInterface(tsCtx, w, propsT, [
      ...(info.rendersWindow
        ? [`readonly renderItem: (key: string) => ${useR('ReactNode', true)};`]
        : []),
      ...(hasSlot(body.view) ? [`readonly children?: ${useR('ReactNode', true)};`] : []),
      ...traitProps.map(([k, t]) => `readonly ${pk(k)}?: ${t};`),
      ...(body.projections.length
        ? [`readonly appearance?: (projection: ${projT}) => ${useR('CSSProperties', true)};`]
        : []),
      ...(hasHandle ? [`readonly ref?: ${useR('Ref', true)}<${handleT}>;`] : []),
    ]);
    if (hasHandle) {
      emitHandleInterface(
        w,
        true,
        handleT,
        projT,
        body,
        (fnId) => fns.get(fnId)!.params,
        tsType,
        (fnId) => {
          const type = fns.get(fnId)!.binding.type;
          return `${useSup('ActionDispatch', true)}${type === 'unit' ? '' : `<${tsType(type)}>`}`;
        },
        focusCmd,
        () => useMod('traits', 'FocusRequestOptions', true),
        resetCmd,
        true
      );
    }
    if (hasHostIn) {
      const claimPs = claims.map((c) => `$${c.family.slot}: ${partT(c)}`);
      w.block(`function ${readInFn}(${[`$props: ${propsT}`, ...claimPs].join(', ')}) {`, () => {
        const items = [
          ...body.props.map((p) => `${pk(p.name)}: ${readProp(p)}`),
          ...body.signals.map((s) => {
            const cb = eventPropName(s.name, 'onCamelCase'),
              raw = mem('$props', cb);
            return `${pk(cb)}: ${trusted ? raw : `${useSup('readCallback')}(${raw}, ${q(`${pub}.${cb}`)})`}`;
          }),
          ...traitProps.map(([k]) => `${pk(k)}: ${mem('$props', k)}`),
          ...claims.map((c) => `${pk(c.family.slot)}: $${c.family.slot}`),
          ...(fixedProps.length && body.projections.length
            ? [
                `appearance: ${trusted ? '$props.appearance' : `${useSup('readCallback')}($props.appearance, ${q(`${pub}.appearance`)})`}`,
              ]
            : []),
        ];
        w.line(`return { ${items.join(', ')} };`);
      });
    }
    if (hasIn) {
      const ctxT = `{ ${[...ctxs.values()].flatMap((c) => [`readonly ${c.src}: ${useSup('ContextValue', true)}<${tsType(c.binding.type)}>`, ...(c.snap ? [`readonly ${c.snap}: ${tsType(c.binding.type)}`] : [])]).join('; ')} }`;
      w.line(
        `type ${inputsT} = ${hasHostIn && hasCtx ? `ReturnType<typeof ${readInFn}> & ${ctxT}` : hasHostIn ? `ReturnType<typeof ${readInFn}>` : ctxT};`
      );
    }

    // Emit pure/init helpers and owned task CPS functions.
    for (const fn of body.behaviors) {
      if (
        !info.reachedBehaviors.has(fn.binding.id) ||
        (fn.phase !== 'pure' && fn.phase !== 'init') ||
        trivialPureValue(fn)
      )
        continue;
      const sc = names.scope(),
        locals = new Map<string, string>(),
        capN = new Map<string, string>(),
        capP = new Map<string, string>(),
        ps: string[] = [];
      for (const id of captures.get(fn.binding.id) ?? []) {
        const pn = sc.take(
          props.get(id)?.name ?? ctxs.get(id)?.binding.name ?? fields.get(id)!.binding.name
        );
        capN.set(id, pn);
        ps.push(
          `${pn}: ${tsType(props.get(id)?.type ?? ctxs.get(id)?.binding.type ?? fields.get(id)!.binding.type)}`
        );
      }
      for (const c of fnParts(fn.binding.id)) {
        const pn = sc.take(`$${c.family.slot}`);
        capP.set(c.family.family.id, pn);
        ps.push(`${pn}: ${partT(c)}`);
      }
      for (const p of fn.params) {
        const pn = sc.take(p.name);
        locals.set(p.id, pn);
        ps.push(`${pn}: ${tsType(p.type)}`);
      }
      w.block(
        `function ${pureNames.get(fn.binding.id)!}(${ps.join(', ')}): ${tsType(fn.binding.type)} {`,
        () => {
          emitStmtList(
            tsCtx,
            w,
            fn.body,
            sc,
            stmtOps(
              {
                locals,
                prop: (x) => capN.get(x.id)!,
                field: (id) => capN.get(id)!,
                ctx: (id) => capN.get(id)!,
                part: (famId) => capP.get(famId)!,
              },
              { ret: (v) => w.line(v ? `return ${v};` : 'return;') }
            )
          );
        }
      );
    }

    const taskFieldKeys = new Map(
      body.fields.map((field) => [field.binding.id, names.take(`task_${field.binding.name}`)])
    );
    const taskSlots = (fnId: string, live?: ReadonlyMap<string, string>) => {
      const f = info.behaviors.get(fnId)!;
      return [
        ...(f.task!.publications.length > 1
          ? [['$publication', 'number | undefined', 'undefined'] as const]
          : []),
        ...(f.execution.effects
          ? [
              [
                '$owner',
                `${useSup('InputLease', true)}<${hasIn ? inputsT : 'undefined'}>`,
                '$owner',
              ] as const,
              [
                '$deliver',
                `(() => ${useSup('ActionResult', true)}) | undefined`,
                'undefined',
              ] as const,
            ]
          : []),
        ...[...f.starts].map((id) => {
          const target = tasks.get(id)!;
          const params = fns
            .get(id)!
            .params.map((p, i) => `arg${i}: ${tsType(p.type)}`)
            .join(', ');
          const args = fns
            .get(id)!
            .params.map((_, i) => `arg${i}`)
            .join(', ');
          return [
            `$start_${target.key}`,
            `(${params}) => void`,
            `(${params}) => ${mem('$tasks', target.key)}.start(($e) => $e(), ($v, $t) => ${target.fnName}($v, $t${args ? `, ${args}` : ''}), ${useSup('observeNativeTask')})`,
          ] as const;
        }),
        ...[...f.cancels].map(
          (id) =>
            [
              `$cancel_${tasks.get(id)!.key}`,
              '() => void',
              `() => ${mem('$tasks', tasks.get(id)!.key)}.cancel(($e) => $e())`,
            ] as const
        ),
        ...(f.readsInputs && hasIn ? [['$in', inputsT, '$inputs'] as const] : []),
        ...fnParts(fnId).map((c) => [c.family.slot, partT(c), `$${c.family.slot}`] as const),
        ...[...ctxs.values()]
          .filter((c) => f.reads.has(c.binding.id))
          .map((c) => [c.val, tsType(c.binding.type), `$inputs.${c.src}.getSnapshot()`] as const),
        ...body.fields
          .filter((x) => f.reads.has(x.binding.id) || f.writes.has(x.binding.id))
          .map(
            (x) =>
              [
                taskFieldKeys.get(x.binding.id)!,
                tsType(x.binding.type),
                live?.get(x.binding.id) ?? '',
              ] as const
          ),
      ];
    };
    for (const t of body.tasks) {
      const fn = fns.get(t.fn)!,
        tk = tasks.get(t.fn)!,
        retT = tsType(fn.binding.type);
      const plan = info.behaviors.get(t.fn)!.task!;
      w.line(
        `type ${tk.viewT} = { ${taskSlots(t.fn)
          .map(([k, ty]) => `${pk(k)}: ${ty}`)
          .join('; ')} };`
      );
      const sc = names.scope(),
        locals = new Map<string, string>();
      const ctrlT = `${useMod('owned-tasks', 'TaskControl', true)}<${tk.viewT}, ${retT}>`,
        exitT = `${useMod('owned-tasks', 'TaskExit', true)}<${tk.viewT}, ${retT}>`;
      const ps = [
        `$view: ${tk.viewT}`,
        `$task: ${ctrlT}`,
        ...fn.params.map((p) => {
          const pn = sc.take(p.name);
          locals.set(p.id, pn);
          return `${pn}: ${tsType(p.type)}`;
        }),
      ];
      const tH: ExprHooks = {
        locals,
        prop: (p) => mem('$view.$in', p.name),
        field: (id) => mem('$view', taskFieldKeys.get(id)!),
        ctx: (id) => `$view.${ctxs.get(id)!.val}`,
        part: (famId) => mem('$view', families.get(famId)!.slot),
      };
      const tOps = stmtOps(tH, {
        commit: (boundary, scope) => {
          emitTaskCommitSelection(w, plan, boundary, '$view');
          if (!boundary.effects.length) return;
          const effects = commitEffects(boundary.effects, tH, scope, true);
          w.line(
            `$view.$deliver = () => ${useSup('sendSignals')}($view.$owner, ${effects.join(', ')});`
          );
        },
        set: (tgt, val) => [
          tsFactory.createExpressionStatement(
            tsFactory.createAssignment(member(identifier('$view'), taskFieldKeys.get(tgt)!), val)
          ),
        ],
        fail: (st) =>
          w.line(`throw new ${useSup('ActionFailure')}(${q(st.reason)}, ${spanLit(st.source)});`),
        task: {
          plan: info.behaviors.get(t.fn)!.task!,
          view: '$view',
          joinTypes: () => [tk.viewT, ctrlT, exitT],
          command: externs.command(),
        },
      });
      w.block(`function ${tk.fnName}(${ps.join(', ')}): ${exitT} {`, () =>
        emitStmtList(tsCtx, w, fn.body, sc, tOps)
      );
    }

    // Emit the React host-state component function body.
    const emitBody = (): void => {
      const ctrl = (v: string, init: string) =>
        w.line(`const [${v}] = ${useR('useState')}(() => ${init});`);
      const readInStmt = hasIn ? 'const $inputs = $owner.read(); ' : '';

      // 1. Initialize trait, presentation, native-control, and anatomy controllers.
      if (hasPres) {
        const gm = cap('geometry')?.mode;
        ctrl('$geometry', `new (${useMod('view-geometry', 'ViewGeometry')})(${gm ? q(gm) : ''})`);
        for (const [k, mod, ctor, v] of PRES_CTRLS)
          if (cap(k)) ctrl(v, `new (${useMod(mod, ctor)})()`);
      }
      if (prefCap) {
        const items = prefCap.meta?.items?.map((item) => item.key) ?? PREFERENCE_KEYS;
        ctrl(
          '$preferences',
          `new (${useMod('preferences', 'PreferenceObserver')})([${items.map(q).join(', ')}])`
        );
      }
      if (nativeControl)
        ctrl('$nativeControl', `${useMod('native-controls', nativeControl.factory)}()`);
      for (const c of claims)
        ctrl(
          `$${c.family.slot}`,
          `new (${useMod('anatomy', 'PartParticipant')})<${c.family.table}, ${q(c.role)}>(${q(c.role)}, ${c.role === 'root'})`
        );
      if (focusCap) ctrl('$focusTarget', `${useMod('traits', 'createFocusTarget')}()`);
      if (trigCap) ctrl('$triggerRoute', `new (${useMod('traits', 'TriggerRoute')})()`);
      if (labelCap)
        ctrl('$labelParticipant', `${useMod('control-label', 'createLabelParticipant')}()`);
      if (ovCap)
        w.line(
          `const [$portalOwner, $setPortalOwner] = ${useR('useState')}<HTMLElement | null>(null);`
        );
      if (winCap || presCap)
        w.line(`const [, $refresh] = ${useR('useReducer')}((v: number) => v + 1, 0);`);
      for (const c of claims)
        if (c.role !== 'root') {
          w.line(`const ${c.injected} = ${useR('useContext')}(${c.family.channel});`);
          w.line(
            `${useR('useLayoutEffect')}(() => $${c.family.slot}.bind(${c.injected}), [${c.injected}]);`
          );
        }
      if (labelCap)
        w.line(
          `${useR('useLayoutEffect')}(() => $labelParticipant.update($props.instanceAssociations), [$props.instanceAssociations, $props.instanceAssociations?.controlLabel]);`
        );
      if (prefCap)
        w.line(
          `${useR('useLayoutEffect')}(() => $preferences.update($props.preferenceSource), [$props.preferenceSource]);`
        );
      if (matCap)
        w.line(
          `${useR('useLayoutEffect')}(() => $material.update($props.preferenceSource, $props.materialProvider), [$props.preferenceSource, $props.materialProvider]);`
        );

      // 2. Snapshot consumed contexts and validate host props.
      const inVal = hasIn ? '$inputs' : 'undefined',
        claimArgs = claims.map((c) => `$${c.family.slot}`);
      const readCall = claimArgs.length
        ? `${readInFn}($props, ${claimArgs.join(', ')})`
        : `${readInFn}($props)`;
      const fixedRd = claimArgs.length
        ? `(p: ${propsT}) => ${readInFn}(p, ${claimArgs.join(', ')})`
        : readInFn;
      const hostExpr = fixedProps.length
        ? `${useSup('useFixedInputs')}($props, ${fixedRd}, ($a, $b) => { ${fixedProps.map((p) => `if (${mem('$a', p.name)}.kind !== ${mem('$b', p.name)}.kind) throw new ${useSup('HostValueError')}("the same input presence for this instance", ${q(`${pub}.${p.name}`)});`).join(' ')} })`
        : readCall;
      for (const c of ctxs.values()) {
        w.line(
          `const ${c.src} = ${useSup('useRequiredContext')}(${keys.get(c.keyId)!.name}, ${q(`${pub}.${c.binding.name}`)});`
        );
        w.line(`const ${c.val} = ${useSup('useContextSnapshot')}(${c.src});`);
      }
      if (hasHostIn && !hasCtx) w.line(`const $inputs = ${hostExpr};`);
      else if (hasCtx)
        w.line(
          `const $inputs: ${inputsT} = { ${[...(hasHostIn ? [`...${hostExpr}`] : []), ...[...ctxs.values()].flatMap((c) => [c.src, ...(c.snap ? [`${c.snap}: ${c.val}`] : [])])].join(', ')} };`
        );

      // 3. Plan live field refs so view-epoch attachment can register cleanup before owner release.
      const rFld = new Map<string, string>(),
        lFld = new Map<string, string>(),
        sets = new Map<string, string>();
      const lSc = actSc.scope(),
        selfInit: string[] = [];
      const dynamic = controlledInputs(body, info);
      const prior = new Map<string, string>();
      const fieldPlan = body.fields.map((f) => {
        const id = f.binding.id,
          hint = f.binding.name,
          wr = info.writtenFields.has(id),
          vr = viewFields.has(id);
        const loc = lSc.take(hint),
          inputs = dynamic.get(id),
          cell = inputs && lSc.take(`${hint}Cell`),
          sl = !cell && wr && (vr || !needsSync) ? lSc.take(`set${cap1(hint)}`) : undefined;
        const rl = !needsSync && wr ? lSc.take(`${hint}Ref`) : undefined;
        // The allocated local also identifies record storage, including equal labels from hooks.
        lFld.set(
          id,
          cell ? `${cell}.current` : needsSync ? mem('$self', loc) : rl ? `${rl}.current` : loc
        );
        if (cell && info.observers.fieldDependencies.has(id))
          prior.set(id, lSc.take(`${hint}Before`));
        if (sl) sets.set(id, sl);
        return { f, id, loc, sl, rl, inputs, cell };
      });
      const lH = makeHooks('pub', '$inputs', lFld);

      const styleExpr = (node: ElementView, h: ExprHooks): string | undefined => {
        if (node.kind !== 'element') return undefined;
        const base = node.style ? callPure(node.style, h) : undefined;
        if (node !== body.view) return base;
        return mergeStyleRulesExpr(
          () => useMod('traits', 'mergeTwTokensV0'),
          base,
          styleRules,
          (fnId) => callPure(fnId, h)
        );
      };
      const keepsExpr = (h: ExprHooks): string =>
        overlayKeepsExpr(ovCap, presCap, '$presence', (fnId) => callPure(fnId, h));
      const presVals = (h: ExprHooks, inE: string): string[] =>
        collectPresViewVals(
          body,
          matCap,
          matRules,
          () => (body.view.kind === 'element' ? styleExpr(body.view, h) : undefined),
          (fnId) => callPure(fnId, h),
          `${inE}.preferenceSource`,
          `${inE}.materialProvider`
        );
      const pubGeoCall = (vals: string[]) =>
        `$geometry.${cap('geometry') ? 'publish' : 'publishInputs'}(${vals.join(', ')});`;
      const nativeObj = (h: ExprHooks) =>
        `{ ${nativeCap!.inputs.map((i) => `${pk(i.name)}: ${callPure(i.fn, h)}`).join(', ')} }`;

      // 4. Bind view-epoch events and capabilities; end view before releasing $owner.
      const obsCall = (fnId: string, args = '') =>
        `${useSup('observeNativeAction')}(${actNames.get(fnId)!}(${args}))`;
      if (needsInputView) {
        const emitAttach = (): void => {
          for (const t of body.tasks)
            if (t.lifetime === 'view')
              w.line(`${mem('$tasks', tasks.get(t.fn)!.key)}.bindView($signal);`);
          const presses = new Map<string, string[]>(),
            addP = (ph: string, cb: string) =>
              (presses.get(ph) ?? presses.set(ph, []).get(ph)!).push(cb);
          for (const c of conns) {
            const pred = c.response ? fns.get(c.response.when) : undefined,
              steps: string[] = [];
            const snap = new Map<string, string>(),
              at = (id: string) => snap.get(id)!,
              sc = names.scope();
            if (pred) {
              if (info.behaviors.get(pred.binding.id)?.readsInputs && hasIn)
                steps.push('const $inputs = $owner.read();');
              for (const d of captures.get(pred.binding.id) ?? []) {
                const v = sc.take(
                  props.get(d)?.name ?? ctxs.get(d)?.binding.name ?? fields.get(d)!.binding.name
                );
                snap.set(d, v);
                steps.push(
                  `const ${v} = ${props.has(d) ? lH.prop(props.get(d)!) : ctxs.has(d) ? lH.ctx(d) : lH.field(d)};`
                );
              }
            }
            const pH: ExprHooks = { locals: new Map(), prop: (p) => at(p.id), field: at, ctx: at };
            emitDomEventConnection(
              w,
              imports,
              c,
              steps,
              pred &&
                callPure(
                  pred.binding.id,
                  pH,
                  pred.params.length ? [{ kind: 'ref', id: '$facts' }] : []
                ),
              fns.get(c.fn),
              (a) => obsCall(c.fn, a),
              presses
            );
          }
          const elig = (ids: (string | undefined)[]) => {
            const gs = [...new Set(ids.filter((x): x is string => Boolean(x)))];
            if (!gs.length) return '';
            const pre = gs.some((g) => info.behaviors.get(g)?.readsInputs) ? readInStmt : '';
            return `() => { ${pre}return !(${gs.map((g) => callPure(g, lH)).join(' || ')}); }`;
          };
          const baseDis = [
              body.view.kind === 'element' ? body.view.disabled : undefined,
              capInputFn(accCap, 'disabled'),
            ],
            en = elig(baseDis);
          const rootAct = body.view.kind === 'element' ? body.view.activate : undefined;
          for (const id of new Set([accCap?.callback, ...(trigCap ? [rootAct] : [])])) {
            if (id && !conns.some((c) => c.event === 'press.commit' && c.fn === id))
              addP('commit', `() => { ${obsCall(id)}; }`);
          }
          emitTraitAttachments(w, {
            presses,
            trigCap,
            trigParent: mem('$owner.read()', 'puiTriggerParent'),
            hasTriggerChild,
            bindPress: () => useMod('elements', 'bindPress'),
            enabledExpr: en,
            focusCap,
            focusEnabled: elig([...baseDis, capInputFn(focusCap, 'disabled')]),
            prefCap,
            prefItems: prefCap?.meta?.items?.map((item) => item.key) ?? PREFERENCE_KEYS,
            prefSource: '$owner.read().preferenceSource',
            labelCap,
            nativeCap,
            actionCall: obsCall,
          });
          if (hasPres) {
            const rep = (k: CapabilityKind) => {
              const cb = cap(k)?.callback;
              return cb ? `($f) => { ${obsCall(cb, '$f')}; }` : 'undefined';
            };
            const rd = (c: CapabilityUse, ex: string[] = []) =>
              `() => { ${readInStmt}return ${capObjLiteral(c, (fnId) => callPure(fnId, lH), ex)}; }`;
            w.line(`$geometry.attach($root, $signal, ${rep('geometry')});`);
            if (hasIn) w.line('const $inputs = $owner.read();');
            w.line(pubGeoCall(presVals(lH, '$inputs')));
            emitPresentationAttachments(w, body, matRules, {
              overlayOwner: '$overlay.owner as HTMLElement',
              presKeeps: keepsExpr(lH),
              families,
              familyDomain: (slot) => `$${slot}.domain`,
              call: (fnId) => callPure(fnId, lH),
              ro: rd,
              rep,
              supImport: useMod,
              wrapMatCands: (cT, ps) =>
                `() => { ${readInStmt}const $c: ${cT}[] = []; ${ps} return $c; }`,
            });
          }
          emitAnatomyClaimAttachments(w, claims, {
            slotRef: (slot) => `$${slot}`,
            trigSurface: trigCap ? '$triggerRoute.surface' : undefined,
            tsType,
            projFn: (name) => body.projections.find((p) => p.name === name)!.fn,
            stateBody: (fn) =>
              `{ ${info.behaviors.get(fn)?.readsInputs ? readInStmt : ''}return ${callPure(fn, lH)}; }`,
            actionFn: (name) => body.actions.find((x) => x.name === name)!.fn,
            actionCall: obsCall,
            subHasParam: (fn) => fns.get(fn)!.params.length > 0,
          });
        };

        if (body.unmounted?.length) {
          const calls = body.unmounted.map(
            (id) => `${actNames.get(id)!}(${useSup('dispatchViewCleanup')})`
          );
          const obs = useSup(calls.length === 1 ? 'observeCallback' : 'observeNativeActions');
          if (hasAttachSteps)
            w.block(
              `const [$bindInputs] = ${useR('useState')}(() => ${useMod('elements', 'bindViewEpoch')}(($root: HTMLElement, $signal: AbortSignal) => {`,
              emitAttach,
              `}, () => ${obs}(${calls.join(', ')})));`
            );
          else
            ctrl(
              '$bindInputs',
              `${useMod('elements', 'bindViewEpoch')}(undefined, () => ${obs}(${calls.join(', ')}))`
            );
        } else
          w.block(
            `const [$bindInputs] = ${useR('useState')}(() => ${useMod('elements', 'bindInputView')}(($root: HTMLElement, $signal: AbortSignal) => {`,
            emitAttach,
            '}));'
          );
        if (endViewEarly)
          w.line(`${useR('useInsertionEffect')}(() => () => $bindInputs(null), [$bindInputs]);`);
      }

      // 5. Register owner lease, state fields, and optional sync record.
      if (hasOwner)
        w.line(
          `const $owner = ${useSup(hasHandle || body.tasks.length ? 'useRetainedInputs' : 'usePublishedInputs')}(${inVal});`
        );
      for (const { f, id, loc, sl, rl, inputs, cell } of fieldPlan) {
        const init = callPure(f.init, makeHooks('render', inVal, rFld));
        rFld.set(id, loc);
        if (inputs && cell) {
          const select = inputSelector(inputs, (a, b) =>
            lowerEquality(tsCtx, f.binding.type, a, b, true)
          );
          w.line(
            printNode(
              reactInputState(
                identifier(useSup('useInputState')),
                cell,
                loc,
                prior.get(id),
                identifier(inVal),
                hostExpression(init),
                select
              )
            )
          );
          continue;
        }
        w.line(
          `const [${sl ? `${loc}, ${sl}` : loc}] = ${useR('useState')}<${tsType(f.binding.type)}>(() => ${init});`
        );
        if (needsSync) selfInit.push(loc);
        else if (rl) w.line(`const ${rl} = ${useR('useRef')}(${loc});`);
      }
      if (needsSync && selfInit.length) ctrl('$self', `({ ${selfInit.join(', ')} })`);
      if (hasPres)
        w.block('function $publishView(): void {', () => {
          if (hasIn) w.line('const $inputs = $owner.read();');
          w.line(pubGeoCall(presVals(lH, '$inputs')));
        });
      if (nativeCap)
        w.block('function $updateNativeControl(): void {', () => {
          if (hasIn) w.line('const $inputs = $owner.read();');
          w.line(`$nativeControl.update(${nativeObj(lH)});`);
        });

      const writeNodes = (
        id: string,
        value: ts.Expression,
        scope: NameAllocator,
        compare = false
      ): ts.Statement[] => {
        const type = fields.get(id)!.binding.type,
          setter = sets.get(id),
          current = hostExpression(lFld.get(id)!);
        const nodes: ts.Statement[] = [];
        const simple =
          ts.isIdentifier(value) ||
          value.kind === ts.SyntaxKind.TrueKeyword ||
          value.kind === ts.SyntaxKind.FalseKeyword;
        let held = value;
        if ((setter || compare) && !simple) {
          const name = scope.take('next');
          nodes.push(tsVariable(name, value));
          held = identifier(name);
        }
        const writes = [
          tsFactory.createExpressionStatement(tsFactory.createAssignment(current, held)),
        ];
        if (setter)
          writes.push(tsFactory.createExpressionStatement(call(identifier(setter), [held])));
        if (compare || (setter && (type === 'tokens' || isData(type))))
          nodes.push(
            tsFactory.createIfStatement(
              tsFactory.createPrefixUnaryExpression(
                ts.SyntaxKind.ExclamationToken,
                lowerEquality(tsCtx, type, current, held, true)
              ),
              tsBlock(writes)
            )
          );
        else nodes.push(...writes);
        return nodes;
      };
      const emitWrite = (id: string, value: string, scope: NameAllocator, compare = false) => {
        for (const node of writeNodes(id, hostExpression(value), scope, compare))
          for (const line of printNode(node).split('\n')) w.line(line);
      };
      const emitObserve = (
        observed: ReturnType<typeof affectedObservers>,
        before: ExprHooks,
        after: ExprHooks,
        publish: (() => void) | undefined,
        s: NameAllocator
      ) => {
        const diff = observeDiff(w, tsCtx, fns, observed, {
          name: (c, f) => s.take(`${c ? 'chg' : 'prev'}_${f.binding.name}`),
          read: (id, a) => callPure(id, a ? after : before),
          fire: (fn) => `${useSup('observeCallback')}(${actNames.get(fn)!}())`,
        });
        publish?.();
        diff();
      };

      // 6. Instantiate owned task groups and lifetime retirement.
      if (body.tasks.length) {
        w.block(
          `const [$tasks] = ${useR('useState')}(() => ({`,
          () => {
            for (const t of body.tasks) {
              const fn = fns.get(t.fn)!,
                f = info.behaviors.get(t.fn)!,
                tk = tasks.get(t.fn)!;
              const needIn = runReadsInputs(info, f, [...f.writes]);
              w.block(
                `${pk(tk.key)}: new ${useMod('owned-tasks', 'OwnedTaskGroup')}<${tk.viewT}, ${tsType(fn.binding.type)}>(${q(t.policy)}, ($enter) => ${useSup('dispatchAction')}($owner, (${needIn ? '$inputs' : ''}) => $enter(($body) => {`,
                () => {
                  w.line(
                    `const $view: ${tk.viewT} = { ${taskSlots(t.fn, lFld)
                      .map(([k, , e]) => `${pk(k)}: ${e}`)
                      .join(', ')} }; $body($view);`
                  );
                  const ts = names.scope();
                  emitTaskPublication(w, f.task!, '$view', (published) =>
                    emitObserve(
                      affectedObservers(info.observers, published),
                      lH,
                      lH,
                      () => {
                        for (const id of published)
                          emitWrite(id, mem('$view', taskFieldKeys.get(id)!), ts, true);
                        if (hasPres) w.line('$publishView();');
                        if (nativeCap) w.line('$updateNativeControl();');
                      },
                      ts
                    )
                  );
                  w.line(
                    f.execution.effects
                      ? `return $view.$deliver?.() ?? ${useSup('finishAction')}($owner);`
                      : `return ${useSup('finishAction')}($owner);`
                  );
                },
                `}))${t.lifetime === 'view' ? ', true' : ''}),`
              );
            }
          },
          '}));'
        );
        ctrl(
          '$retireTasks',
          `() => { ${[...tasks.values()].map((t) => `${mem('$tasks', t.key)}.dispose();`).join(' ')} }`
        );
        w.line(`${useSup('useTaskLifetime')}($retireTasks);`);
      }

      // 7. Emit entry action functions closing over stable refs, setters, $owner, and $self.
      const entries = new Set<string>([
        ...body.actions.map((a) => a.fn),
        ...body.created,
        ...(body.unmounted ?? []),
        ...(body.observers?.map((o) => o.fn) ?? []),
        ...(body.connections ?? []).map((c) => c.fn),
        ...activateIds,
        ...body.capabilities.flatMap(capabilityActionIds),
      ]);
      for (const id of entries) {
        const fn = fns.get(id);
        if (fn?.phase !== 'action') continue;
        const f = info.behaviors.get(id)!,
          cleanup = body.unmounted?.includes(id) ?? false;
        const reenter = f.execution.reenter;
        const stage = f.execution.stageWrites;
        const carriesValue = !info.localOnly && fn.binding.type !== 'unit';
        const sc = names.scope(),
          locals = new Map<string, string>(),
          checks: string[] = [],
          ps: string[] = [];
        for (const p of fn.params) {
          const pn = sc.take(p.name);
          locals.set(p.id, pn);
          ps.push(`${pn}: ${tsType(p.type)}`);
          const chk = readVal(p.type, pn, q(`${pub}.${fn.binding.name}.${p.name}`));
          checks.push(p.type === 'tokens' || isData(p.type) ? `${pn} = ${chk};` : `${chk};`);
        }
        const sched = cleanup ? sc.take('dispatch') : '';
        if (cleanup) ps.push(`${sched} = ${useSup('dispatchAction')}`);
        const readsIn = f.emits.size > 0 || runReadsInputs(info, f, [...f.writes]);

        const emitInner = () => {
          const staged = new Map<string, string>();
          if (stage)
            for (const wid of f.writes) {
              const v = sc.take(`w_${fields.get(wid)!.binding.name}`);
              staged.set(wid, v);
              w.line(`let ${v} = ${lFld.get(wid)!};`);
            }
          const pH: ExprHooks = { ...lH, locals },
            aH: ExprHooks = stage ? { ...pH, field: (id) => staged.get(id) ?? lH.field(id) } : pH;
          const completion = actionCompletion(w, carriesValue, useSup);
          const ops = stmtOps(aH, {
            set: (target, value, scope) =>
              stage
                ? [
                    tsFactory.createExpressionStatement(
                      tsFactory.createAssignment(identifier(staged.get(target)!), value)
                    ),
                  ]
                : writeNodes(target, value, scope),
            commit: (boundary, scope) => {
              if (boundary.fields.length) {
                const publish = () => {
                  if (stage)
                    for (const field of boundary.fields)
                      emitWrite(field, staged.get(field)!, scope);
                  if (hasPres) w.line('$publishView();');
                  if (nativeCap) w.line('$updateNativeControl();');
                };
                if (stage)
                  emitObserve(
                    affectedObservers(info.observers, boundary.fields),
                    pH,
                    pH,
                    publish,
                    scope
                  );
                else publish();
              }
              const effects = commitEffects(boundary.effects, aH, scope);
              completion.commit(
                effects.length
                  ? `${useSup('sendSignals')}($owner, ${effects.join(', ')})`
                  : undefined,
                scope
              );
            },
            ret: completion.ret,
            fail: ({ reason, source }) =>
              w.line(
                reenter
                  ? `throw new ${useSup('ActionFailure')}(${q(reason)}, ${spanLit(source)});`
                  : `return { status: "failed", reason: ${q(reason)}, source: ${spanLit(source)} } as const;`
              ),
          });
          emitStmtList(tsCtx, w, fn.body, sc, ops);
        };

        const resultType = info.localOnly
          ? 'void'
          : `${useSup('ActionDispatch', true)}${carriesValue ? `<${tsType(fn.binding.type)}>` : ''}`;
        w.block(`function ${actNames.get(id)!}(${ps.join(', ')}): ${resultType} {`, () => {
          if (checks.length)
            w.block('if ($owner.active()) {', () => checks.forEach((c) => w.line(c)));
          const param = !readsIn
            ? ''
            : reenter
              ? '$inputs'
              : `$inputs: ${hasIn ? inputsT : 'undefined'}`;
          if (info.localOnly) emitInner();
          else
            emitDispatchShell(
              w,
              {
                reenter,
                sup: useSup,
                via: sched,
                param,
                ...(carriesValue && {
                  result: `${useSup('ActionResult', true)}<${tsType(fn.binding.type)}>`,
                }),
              },
              emitInner
            );
        });
      }

      // 8. Wire input-change observers, created actions, and render effects.
      const { bindings } = info.inputPublication;
      const inputObservers = affectedObservers(info.observers, bindings);
      if (inputObservers.length) {
        const deps = info.observers.inputDependencies.map((id) => {
          const c = ctxs.get(id);
          if (c) return c.val;
          const p = props.get(id)!,
            v = mem('$inputs', p.name);
          return lookupDataType(ir.types, p.type)?.kind === 'presence'
            ? `(${v}.kind === "present" ? ${v}.value : undefined)`
            : v;
        });
        const sH = (s: string): ExprHooks => ({
          locals: new Map(),
          prop: (p) => mem(s, p.name),
          field: (id) =>
            dynamic.has(id) ? (s === '$before' ? prior : rFld).get(id)! : lFld.get(id)!,
          ctx: (id) => `${s}.${ctxs.get(id)!.snap ?? `${ctxs.get(id)!.src}.getSnapshot()`}`,
        });
        w.block(
          `${useSup('useInputPublication')}(${inVal}, ($before, $after) => ${useSup('observeCallback')}(${useSup('dispatchAction')}($owner, () => {`,
          () => emitObserve(inputObservers, sH('$before'), sH('$after'), undefined, names.scope()),
          `})), [${deps.join(', ')}]);`
        );
      }
      if (body.created.length)
        w.line(
          `${useSup('useCreatedActions')}($owner, () => { ${body.created.map((id) => `${obsCall(id)};`).join(' ')} });`
        );

      const rH = makeHooks('render', inVal, rFld);
      if (hasPres) {
        const vals = presVals(rH, '$inputs'),
          g = cap('geometry');
        w.line(`const $revision = ${g ? vals[0]! : `$geometry.revisionFor(${vals.join(', ')})`};`);
        if (winCap) w.line('const $windowRequest = $window.request;');
        w.line(`${useR('useInsertionEffect')}(() => { ${pubGeoCall(vals)} });`);
        const lay = [
          ...(ovCap ? ['$overlay.project();'] : []),
          '$geometry.commit($revision);',
          ...(winCap ? ['$window.commitDOM($windowRequest, Boolean($props.renderItem));'] : []),
        ];
        w.line(`${useR('useLayoutEffect')}(() => { ${lay.join(' ')} });`);
      }
      if (nativeCap)
        w.line(`${useR('useLayoutEffect')}(() => { $nativeControl.update(${nativeObj(rH)}); });`);

      // 9. Render view tree directly to React.createElement calls.
      const h = useR('createElement');
      const view = emitView(body.view, {
        read: (id) => callPure(id, rH),
        action: (id) => actNames.get(id)!,
        renderText: (value) => value,
        renderSlot: (node) =>
          node === body.view
            ? `${h}(${useR('Fragment')}, null, $props.children)`
            : '$props.children',
        renderChild: (node, key, props) => {
          const ps = [
            `key: ${key}`,
            ...props.map((p) => `${pk(p.name)}: ${p.value}`),
            ...(unit.bodies.get(node.component)!.rendersWindow
              ? ['renderItem: $props.renderItem']
              : []),
            ...(trigCap && triggerBodies.has(node.component)
              ? ['puiTriggerParent: $triggerRoute']
              : []),
          ];
          return `${h}(${compNames.get(node.component)!.local}, { ${ps.join(', ')} })`;
        },
        renderSvg: (node, attrs, children) => {
          const as = attrs.map((a) => `${pk(a.name)}: ${a.value}`),
            ks = children.map((code, i) =>
              node.children[i]!.kind === 'geometry-choice' ? `...${code}` : code
            );
          return `${h}(${q(node.tag)}, ${as.length ? `{ ${as.join(', ')} }` : 'null'}${ks.length ? `, ${ks.join(', ')}` : ''})`;
        },
        renderElement: (node, _attrs, renderChildren) => {
          const isRoot = node === body.view,
            a: string[] = [],
            tag = nativeTag ?? node.tag;
          if (node.tag === 'button') a.push('type: "button"');
          if (node.tag === 'native-control' && nativeCap?.kind === 'file-picker')
            a.push('type: "file"');
          if (node.tabIndex) a.push(`tabIndex: Number(${callPure(node.tabIndex, rH)})`);
          else if (
            isRoot &&
            !hasTriggerChild &&
            focusCap &&
            (node.tag !== 'button' || capInputFn(focusCap, 'disabled'))
          ) {
            const fd = capInputFn(focusCap, 'disabled');
            a.push(fd ? `tabIndex: ${callPure(fd, rH)} ? -1 : 0` : 'tabIndex: 0');
          }
          if (isRoot && !hasTriggerChild)
            for (const { name, value } of rootA11yEntries(accCap, (id) => callPure(id, rH)))
              a.push(`${pk(name)}: ${value}`);
          const cls = styleExpr(node, rH);
          if (cls) {
            const sFn = node.style ? fns.get(node.style) : undefined,
              rv =
                !styleRules.length && sFn?.body.length === 1 && sFn.body[0]!.kind === 'return'
                  ? sFn.body[0]!.value
                  : undefined;
            a.push(
              rv?.kind === 'lit' && rv.value.kind === 'tokens'
                ? `className: ${q(rv.value.values.join(' '))}`
                : `className: ${cls}.join(" ")`
            );
          }
          if (node.disabled) a.push(`disabled: ${callPure(node.disabled, rH)}`);
          const clickFn =
            node.activate && (!isRoot || !trigCap)
              ? node.activate
              : isRoot
                ? loneBtn?.fn
                : undefined;
          if (clickFn) {
            // A descendant can synchronously replace this owner after React collects listeners.
            const steps = hasOwner ? ['if (!$owner.active()) return;'] : [];
            if (node.disabled) {
              if (info.behaviors.get(node.disabled)?.readsInputs && hasIn)
                steps.push('const $inputs = $owner.read();');
              steps.push(`if (${callPure(node.disabled, lH)}) return;`);
            }
            steps.push(info.localOnly ? `${actNames.get(clickFn)!}();` : `${obsCall(clickFn)};`);
            a.push(`onClick: () => { ${steps.join(' ')} }`);
          }
          if (isRoot && needsInputView) a.push('ref: $bindInputs');
          if (isRoot && body.projections.length) {
            const cb = fixedProps.length
              ? '$inputs.appearance'
              : trusted
                ? '$props.appearance'
                : `${useSup('readCallback')}($props.appearance, ${q(`${pub}.appearance`)})`;
            a.push(
              `style: ${cb}?.(Object.freeze({ ${body.projections.map(({ name, fn }) => `${pk(name)}: ${callPure(fn, rH)}`).join(', ')} }))`
            );
          }
          let ks = renderChildren().map((code, i) =>
            node.children[i]!.kind === 'geometry-choice' ? `...${code}` : code
          );
          if (isRoot && winCap) {
            const row = `${h}("div", { key: $k, "data-window-key": $k, style: $window.rowStyle($windowRequest.start + $i) }, $props.renderItem?.($k))`;
            ks = [
              `${h}("div", { style: $window.trackStyle }, $windowRequest ? $windowRequest.keys.map(($k, $i) => ${row}) : [])`,
            ];
          }
          const kArg =
            isRoot && (presCap || ovCap)
              ? `...(${keepsExpr(rH)} ? [${ks.join(', ')}] : [])`
              : ks.join(', ');
          const el = `${h}(${q(tag)}, ${a.length ? `{ ${a.join(', ')} }` : 'null'}${kArg ? `, ${kArg}` : ''})`;
          return isRoot && ovCap
            ? `${h}(${useR('Fragment')}, null, ${h}("span", { ref: $setPortalOwner, style: { display: "contents" } }), $portalOwner ? ${useDom('createPortal')}(${el}, $overlay.target($portalOwner)) : null)`
            : el;
        },
      });

      // 10. Wrap context/anatomy providers and return view or retained handle.
      let wrapped = view;
      const provs: [string, string][] = [];
      for (const pr of body.provides) {
        const kn = keys.get(pr.key)!.name,
          vn = lSc.take(`prov_${kn}`);
        const live = info.behaviors.get(pr.fn)?.readsInputs
          ? `() => { const $inputs = $owner.read(); return ${callPure(pr.fn, lH)}; }`
          : `() => ${callPure(pr.fn, lH)}`;
        w.line(
          `const ${vn} = ${useSup('useProvidedContext')}(${kn}, ${callPure(pr.fn, rH)}, ${live});`
        );
        provs.push([kn, vn]);
      }
      for (const [kn, vn] of provs.reverse())
        wrapped = `${h}(${kn}.Provider, { value: ${vn} }, ${wrapped})`;
      for (const c of claims)
        if (c.role === 'root')
          wrapped = `${h}(${c.family.channel}.Provider, { value: $${c.family.slot}.domain }, ${wrapped})`;

      if (hasHandle) {
        w.line(`const $view = ${wrapped};`);
        w.line(`const $handle = ${useR('useRef')}<${handleT} | null>(null);`);
        w.block(
          `return ${useSup('useRetainedHandle')}($owner, $ref, () => ($handle.current ??= Object.freeze({`,
          () => {
            for (const { name, fn } of body.projections)
              w.line(
                `get ${pk(name)}() { ${info.behaviors.get(fn)?.readsInputs ? 'const $inputs = $owner.read();' : '$owner.read();'} return ${callPure(fn, lH)}; },`
              );
            for (const { name, fn } of body.actions) {
              const b = fns.get(fn)!,
                ps = b.params.map((x, i) => x.name || `a${i}`);
              w.line(
                `${pk(name)}(${b.params.map((x, i) => `${ps[i]!}: ${tsType(x.type)}`).join(', ')}) { return ${actNames.get(fn)!}(${ps.join(', ')}); },`
              );
            }
            if (resetCmd) w.line(`${pk(resetCmd)}() { $nativeControl.reset(); },`);
            if (focusCmd)
              w.line(
                `${pk(focusCmd)}(options?: ${useMod('traits', 'FocusRequestOptions', true)}) { $focusTarget.focusSelf(options); },`
              );
          },
          `})), [$owner], $view${body.tasks.length ? ', true' : ''});`
        );
      } else
        w.line(
          body.tasks.length
            ? `return ${useSup('useRetainedView')}($owner, ${wrapped});`
            : `return ${wrapped};`
        );
    };

    if (hasHandle)
      w.block(
        `const ${local} = ${useR('forwardRef')}<${handleT}, ${propsT}>(function ${local}($props, $ref) {`,
        emitBody,
        '});'
      );
    else w.block(`function ${local}($props: ${propsT}) {`, emitBody);
    if (local !== pub) w.line(`${local}.displayName = ${q(pub)};`);
    w.line(`export { ${local === pub ? local : `${local} as ${pub}`} };`);
  }

  // Emit extern result aliases, anatomy part aliases, runtime host-value readers, and NaN constants.
  const headW = new CodeWriter(),
    constW = new CodeWriter();
  for (const node of externs.declarations) headW.line(printNode(node));
  emitPartAliases(ir, dataUsage, families, headW);
  for (const [hex, c] of nans)
    constW.line(
      `const ${c} = ${useSup('numberFromBits')}(0x${hex.slice(0, 8)}, 0x${hex.slice(8)});`
    );

  const out = new CodeWriter();
  imports.emit(out);
  out.blank();
  emitDataDecls(tsCtx, out);
  for (const sec of [headW, constW]) {
    const txt = sec.toString();
    if (txt) out.raw(txt.trimEnd());
  }
  out.blank();
  out.raw(w.toString().trimEnd());
  return out.toString();
}
