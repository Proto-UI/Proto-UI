/** Direct React (TS/TSX) emitter over Structured HIR v6 + CodeWriter + ts-common. */
import {
  bitsToNumber,
  componentBodies,
  hasSlot,
  lookupDataType,
  viewNodes,
  walkStmts,
  type Behavior,
  type Binding,
  type CapabilityKind,
  type CapabilityUse,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type DataRef,
  type ElementView,
  type Expr,
  type Geometry,
  type InputBinding,
  type SourceSpan,
  type Stmt,
  type ValueType,
  type ViewNode,
} from '../ir.ts';
import { capabilityTag, PREFERENCE_KEYS } from '../capabilities.ts';
import { affectedObservers, analyzeComponent } from '../middle.ts';
import { requireExternBinding, type ReactExternBindings } from '../targets/extern-bindings.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import {
  CodeWriter,
  IDENT_RE,
  ImportBag,
  NameAllocator,
  memberAccessExpr as mem,
  propKey as pk,
  quoteStr as q,
} from './code-writer.ts';
import {
  anatomyCallCode,
  emitDataDecls,
  emitEquality,
  emitExpr as emitTsExpr,
  emitLiteral,
  emitPropsInterface,
  emitTsType,
  eventPropName,
  materialCandidateLit,
  materialSlotLit,
  type HostHooks,
  type TsEmitContext,
} from './ts-common.ts';

export interface ReactEmitOptions {
  readonly bindings?: ReactExternBindings;
  readonly trustedHostTypes?: boolean;
  readonly componentName?: string;
  readonly minimumReact?: string;
}

const RESERVED = new Set(['key', 'ref', '__self', '__source', '__proto__']);
const VERSIONED = /^use(?:PublishedInputs|ProvidedContext|Retained|TaskLifetime)/;
const SUP = '@proto.ui/compiler/support/';
const TRIG_PROP = 'puiTriggerParent';
const READERS: Readonly<Record<string, string>> = {
  bool: 'readBool',
  number: 'readNumber',
  text: 'readText',
  unit: 'readUnit',
  tokens: 'readTokens',
};
const PRES_KINDS = new Set<CapabilityKind>([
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
const NATIVE_KINDS = new Set<CapabilityKind>(['text-control', 'image-view', 'file-picker']);
const PRES_CTRLS = [
  ['overlay', 'overlay', 'OverlaySurface', '$overlay'],
  ['window', 'viewport', 'WindowCoordinator', '$window'],
  ['presence', 'structural-presence', 'StructuralPresence', '$presence'],
  ['material', 'material', 'MaterialSurface', '$material'],
] as const;

const isData = (t: ValueType): t is DataRef => t.startsWith('data:');
const cap1 = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const spanLit = (s: SourceSpan) => `{ file: ${q(s.file)}, start: ${s.start}, end: ${s.end} }`;
const capIn = (c: CapabilityUse | undefined, name: string) =>
  c?.inputs.find((i) => i.name === name)?.fn;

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

/** Reject keyed child prototypes spanning different host element parents in React. */
function checkChildTopology(ir: ComponentIR): void {
  for (const body of componentBodies(ir)) {
    const seen = new Map<string, { parent: number; child: ChildView }>();
    let seq = 0;
    const visit = (node: ElementView): void => {
      const parent = seq++;
      for (const ch of node.children) {
        if (ch.kind === 'element') visit(ch);
        else if (ch.kind === 'child') {
          const prev = seen.get(ch.component);
          if (prev && prev.parent !== parent) {
            reject(
              'child-parent-topology',
              ch.source,
              `The React backend does not yet support logical keyed child identity for ${q(ch.component)} across different host element parents. This is a missing backend capability for valid component topology, even when the current keys are distinct.`,
              [body.id, ch.component, prev.child.key, ch.key]
            );
          }
          seen.set(ch.component, { parent, child: ch });
        }
      }
    };
    if (body.view.kind === 'element') visit(body.view);
  }
}

/** Reject root input listeners that would hear composed children, or incomplete trigger surfaces. */
function checkOwnedRootInput(ir: ComponentIR): void {
  const byId = new Map(componentBodies(ir).map((b) => [b.id, b]));
  const find = (b: ComponentBody, k: CapabilityKind) => b.capabilities.find((c) => c.kind === k);
  const sites = (v: ViewNode) =>
    [...viewNodes(v)].filter((n): n is ChildView => n.kind === 'child');
  for (const body of componentBodies(ir)) {
    if (!sites(body.view).length) continue;
    const nextTrig = (b: ComponentBody) =>
      find(b, 'trigger')
        ? sites(b.view)
            .map((s) => byId.get(s.component)!)
            .find((c) => find(c, 'trigger'))
        : undefined;
    const grouped = nextTrig(body);
    if (grouped) {
      let leaf = grouped;
      for (let n = nextTrig(leaf); n; n = nextTrig(leaf)) leaf = n;
      const acc = find(body, 'accessible'),
        proj = find(leaf, 'accessible');
      const bad =
        (body.view.kind === 'element' && body.view.tag === 'button') ||
        (Boolean(find(body, 'focus')) && !find(leaf, 'focus')) ||
        (Boolean(acc) &&
          ((acc!.meta?.role !== undefined && acc!.meta.role !== proj?.meta?.role) ||
            Boolean(capIn(acc, 'name') || capIn(acc, 'pressed')) ||
            (Boolean(capIn(acc, 'disabled')) && !capIn(proj, 'disabled')) ||
            (Boolean(acc!.callback) && !proj?.callback)));
      if (bad)
        reject(
          'host-lowering',
          acc?.source ?? find(body, 'trigger')!.source,
          'The react target needs a shared focus and accessibility projection for this trigger surface.',
          [body.id, leaf.id]
        );
    }
    const conn = body.connections?.find(
      ({ event, scope }) =>
        !scope &&
        (event === 'pointer.down' ||
          event.startsWith('key.') ||
          (event.startsWith('press.') && !grouped))
    );
    if (conn)
      reject(
        'host-lowering',
        conn.source,
        `The react target does not lower ${q(body.name)} yet: it connects ${conn.event} on a root that composes a child component, which would also hear the child's input.`,
        [body.id]
      );
  }
}

interface ExprHooks {
  prop: (p: InputBinding) => string;
  field: (id: string) => string;
  ctx: (id: string) => string;
  locals: Map<string, string>;
}
interface StmtOps {
  set?: (t: string, v: string, sc: NameAllocator) => void;
  emit?: (t: string, v: string, sc: NameAllocator) => void;
  call?: (st: Extract<Stmt, { kind: 'call' }>, args: string[], sc: NameAllocator) => void;
  await?: (st: Extract<Stmt, { kind: 'await' }>, rest: readonly Stmt[], sc: NameAllocator) => void;
  ret: (v?: string) => void;
  fail?: (r: string, src: SourceSpan) => void;
  afterParams?: string;
}

const isTrivialPure = (fn: Behavior) =>
  fn.params.length === 0 &&
  fn.body.length === 1 &&
  fn.body[0]!.kind === 'return' &&
  Boolean(fn.body[0]!.value) &&
  /^(lit|prop|state|capture|context)$/.test(fn.body[0]!.value!.kind);

const hasAwaitStmt = (stmts: readonly Stmt[]) => {
  let found = false;
  walkStmts(stmts, (s) => {
    if (s.kind === 'await') found = true;
  });
  return found;
};

/** Emit structured HIR statements, splitting branches into CPS continuations only when awaiting. */
function emitStmts(
  w: CodeWriter,
  stmts: readonly Stmt[],
  scope: NameAllocator,
  hooks: ExprHooks,
  ops: StmtOps,
  emitExpr: (e: Expr, h: ExprHooks) => string,
  fns: ReadonlyMap<string, Behavior>,
  tsType: (t: ValueType) => string
): boolean {
  const finish = (c?: string) =>
    c ? `return ${c}($view, $task);` : 'return $task.complete(undefined);';
  const walk = (
    list: readonly Stmt[],
    sc: NameAllocator,
    curOps: StmtOps,
    cont?: string
  ): boolean => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!,
        rest = list.slice(i + 1);
      if (s.kind === 'await' && curOps.await) {
        curOps.await(s, rest, sc);
        return true;
      }
      if (s.kind === 'let') {
        const v = sc.take(s.binding.name);
        hooks.locals.set(s.binding.id, v);
        w.line(`const ${v} = ${emitExpr(s.value, hooks)};`);
      } else if (s.kind === 'set') curOps.set?.(s.target, emitExpr(s.value, hooks), sc);
      else if (s.kind === 'emit') curOps.emit?.(s.target, emitExpr(s.value, hooks), sc);
      else if (s.kind === 'call') {
        const args = s.args.map((a) => emitExpr(a, hooks));
        if ((!s.effect || s.effect === 'invoke') && fns.has(s.fn)) {
          const callee = fns.get(s.fn)!,
            cs = sc.scope(),
            saved = new Map(hooks.locals);
          const ps = callee.params.map((p) => {
            const pn = cs.take(p.name);
            hooks.locals.set(p.id, pn);
            return `${pn}: ${tsType(p.type)}`;
          });
          w.block(
            `((${ps.join(', ')}) => {`,
            () =>
              walk(callee.body, cs, { ...curOps, await: undefined, ret: () => w.line('return;') }),
            `})(${args.join(', ')});`
          );
          hooks.locals = saved;
        } else curOps.call?.(s, args, sc);
      } else if (s.kind === 'fail') {
        curOps.fail?.(s.reason, s.source);
        return true;
      } else if (s.kind === 'return') {
        curOps.ret(s.value ? emitExpr(s.value, hooks) : undefined);
        return true;
      } else if (s.kind === 'if' || s.kind === 'match') {
        const split = Boolean(
          curOps.await &&
          (s.kind === 'if'
            ? hasAwaitStmt(s.then) || hasAwaitStmt(s.else)
            : s.cases.some((c) => hasAwaitStmt(c.body)))
        );
        const after = split && (rest.length > 0 || cont) ? sc.take('after') : undefined;
        if (after)
          w.block(
            `const ${after} = ${curOps.afterParams!} => {`,
            () => {
              if (!walk(rest, sc.scope(), curOps, cont)) curOps.ret();
            },
            '};'
          );
        const armCont = split ? (after ?? cont) : undefined;
        const arm = (body: readonly Stmt[], sw = false, bind?: Binding, val?: string) => {
          const as = sc.scope();
          if (bind && val) {
            const bv = as.take(bind.name);
            hooks.locals.set(bind.id, bv);
            w.line(`const ${bv} = ${val};`);
          }
          if (!walk(body, as, curOps, armCont)) {
            if (split) w.line(finish(armCont));
            else if (sw) w.line('break;');
          }
        };
        if (s.kind === 'if') {
          const hasElse = s.else.length > 0 || split;
          w.block(
            `if (${emitExpr(s.test, hooks)}) {`,
            () => arm(s.then),
            hasElse ? '} else {' : '}'
          );
          if (hasElse) {
            w.indent(() => arm(s.else));
            w.line('}');
          }
        } else {
          const subj = s.value.kind === 'ref' ? emitExpr(s.value, hooks) : sc.take('matched');
          if (s.value.kind !== 'ref') w.line(`const ${subj} = ${emitExpr(s.value, hooks)};`);
          if (s.mode === 'presence') {
            const pres = s.cases.find((c) => c.tag === 'present'),
              omit = s.cases.find((c) => c.tag === 'omitted');
            const hasOmit = Boolean(omit?.body.length) || split;
            w.block(
              `if (${subj}.kind === "present") {`,
              () => arm(pres?.body ?? [], false, pres?.binding, `${subj}.value`),
              hasOmit ? '} else {' : '}'
            );
            if (hasOmit) {
              w.indent(() => arm(omit?.body ?? []));
              w.line('}');
            }
          } else {
            w.block(`switch (${mem(subj, s.discriminant ?? 'kind')}) {`, () => {
              for (const c of s.cases)
                w.block(`case ${q(c.tag)}: {`, () => arm(c.body, true, c.binding, subj));
            });
          }
        }
        if (split) return true;
      }
    }
    if (cont) {
      w.line(finish(cont));
      return true;
    }
    return false;
  };
  return walk(stmts, scope, ops);
}

/** Emit a complete TypeScript/TSX React module for a Structured HIR v6 component unit. */
export function emitReactModule(authored: ComponentIR, options: ReactEmitOptions = {}): string {
  const earlier = supportsEarlierReact(options.minimumReact),
    trusted = options.trustedHostTypes ?? false;
  checkChildTopology(authored);
  checkOwnedRootInput(authored);

  const unit = analyzeComponent(authored, 'react'),
    ir = unit.ir,
    bodies = componentBodies(ir);
  const triggerBodies = new Set(
    bodies.filter((b) => b.capabilities.some((c) => c.kind === 'trigger')).map((b) => b.id)
  );
  const windowRenderers = new Set(
    bodies.filter((b) => b.capabilities.some((c) => c.kind === 'window')).map((b) => b.id)
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of bodies)
      if (
        !windowRenderers.has(b.id) &&
        [...viewNodes(b.view)].some((n) => n.kind === 'child' && windowRenderers.has(n.component))
      ) {
        windowRenderers.add(b.id);
        changed = true;
      }
  }

  const names = new NameAllocator();
  const reservedNames = [
    'Error',
    'RangeError',
    'Object',
    'Number',
    'String',
    'Symbol',
    'Promise',
    'ReturnType',
    'HTMLElement',
    'performance',
    '$props',
    '$ref',
    '$inputs',
    '$self',
    '$owner',
    '$handle',
    '$view',
    '$task',
    '$tasks',
    '$signal',
    '$effects',
    '$before',
    '$after',
    '$bindInputs',
    '$run',
    '$retireTasks',
    '$geometry',
    '$overlay',
    '$window',
    '$presence',
    '$material',
    '$preferences',
    '$nativeControl',
    '$focusTarget',
    '$triggerRoute',
    '$labelParticipant',
    '$portalOwner',
    '$setPortalOwner',
    '$refresh',
    '$revision',
    '$windowRequest',
    '$publishView',
    '$updateNativeControl',
    '$sample',
    '$facts',
  ];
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

  const claimed = new Map<string, string>();
  const claim = (n: string, owner: string, src: SourceSpan) => {
    const prev = claimed.get(n);
    if (prev !== undefined)
      unsupportedHostName('react', n, src, 'Two native exports require this module binding.', [
        prev,
        owner,
      ]);
    claimed.set(n, owner);
  };

  const dataUsage = new Map<
    DataRef,
    { alias: string; eqName: string; sameName: string; used: boolean; eq: boolean; same: boolean }
  >();
  const neededReaders = new Set<number>();
  ir.types.forEach((_, i) => {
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

  const usedKeys = new Set(
    bodies.flatMap((b) => [...b.consumes.map((c) => c.key), ...b.provides.map((p) => p.key)])
  );
  const keys = new Map<string, { key: ComponentIR['keys'][number]; name: string }>();
  for (const k of ir.keys) {
    if (k.exportName === undefined && !usedKeys.has(k.binding.id)) continue;
    if (k.exportName !== undefined) claim(k.exportName, k.binding.id, k.binding.source);
    keys.set(k.binding.id, { key: k, name: names.take(k.exportName ?? k.binding.name) });
  }

  const families = new Map(
    (ir.families ?? []).map((f) => {
      const base = cap1(f.debugName.replace(/[^a-zA-Z0-9_$]+/g, '_'));
      return [
        f.id,
        {
          family: f,
          table: names.take(`${base}Parts`),
          channel: names.take(`${base}Domain`),
          slot: `part_${f.id.replace(/[^a-zA-Z0-9_]/g, '_')}`,
        },
      ] as const;
    })
  );

  const externs = new Map<
    string,
    { extern: ComponentIR['externs'][number]; local: string; result: string; localResult: string }
  >();
  for (const { extern, source, callPath } of unit.reachedExterns) {
    const b =
      extern.intrinsic === 'delay'
        ? { module: `${SUP}owned-tasks`, export: 'ownedDelay' }
        : requireExternBinding(extern, 'react', options.bindings, source, callPath);
    if (!IDENT_RE.test(b.export) || !b.module.trim() || /[\u0000-\u001f\u007f]/u.test(b.module)) {
      unsupportedHostName(
        'react',
        extern.name,
        source,
        'Use a nonempty module specifier and a native export identifier.',
        [...callPath]
      );
    }
    const local =
      extern.intrinsic === 'delay'
        ? useMod('owned-tasks', 'ownedDelay')
        : imports.add(b.module, b.export, `${extern.binding.name}Extern`);
    const result = `${cap1(extern.binding.name)}Result`;
    claim(result, extern.binding.id, extern.binding.source);
    externs.set(extern.binding.id, { extern, local, result, localResult: names.take(result) });
  }

  const compNames = new Map(
    bodies.map((b) => {
      const pub = b === ir && options.componentName ? options.componentName : b.name;
      for (const p of b.props)
        if (RESERVED.has(p.name))
          unsupportedHostName('react', p.name, p.source, 'Reserved React prop name.', [p.id]);
      const propMap = new Map(b.props.map((p) => [p.name, p]));
      const evNames = new Map<string, string>();
      for (const s of b.signals) {
        const evProp = eventPropName(s.name, 'onCamelCase');
        const hit = propMap.get(evProp);
        if (hit)
          unsupportedHostName(
            'react',
            evProp,
            hit.source,
            `Prop ${q(hit.name)} collides with signal ${q(s.name)}.`,
            [hit.id, s.id]
          );
        const prev = evNames.get(evProp);
        if (prev)
          unsupportedHostName('react', evProp, s.source, `Two signals claim ${q(evProp)}.`, [
            prev,
            s.id,
          ]);
        evNames.set(evProp, s.id);
      }
      const hasHandle =
        b.projections.length > 0 ||
        b.actions.length > 0 ||
        typeof b.capabilities.find((c) => c.kind === 'focus')?.meta?.command === 'string' ||
        typeof b.capabilities.find((c) => NATIVE_KINDS.has(c.kind))?.meta?.reset === 'string';
      claim(pub, b.id, b.source);
      claim(`${pub}Props`, b.id, b.source);
      if (b.projections.length) claim(`${pub}Projection`, b.id, b.source);
      if (hasHandle) claim(`${pub}Handle`, b.id, b.source);
      return [b.id, { pub, local: names.take(pub) }] as const;
    })
  );

  const tsCtx: TsEmitContext = {
    unit,
    ir,
    body: ir,
    analysis: unit.bodies.get(ir.id)!,
    hooks: null as never,
    names,
    imports,
    trustedHostTypes: trusted,
    bindings: options.bindings,
    propsById: new Map(),
    fieldsById: new Map(),
    signalsById: new Map(),
    contextsById: new Map(),
    externsById: new Map(ir.externs.map((e) => [e.binding.id, e])),
    fnNames: new Map(),
    localNames: new Map(),
    dataUsage,
    needTextFold: false,
    needTextContains: false,
    needSameTokens: false,
  };
  const tsType = (t: ValueType) => emitTsType(tsCtx, t);
  const eqExpr = (t: ValueType | undefined, a: string, b: string, same = false) =>
    emitEquality(tsCtx, t, a, b, same);
  const readVal = (t: ValueType, raw: string, orig: string, trustS = false): string => {
    if (!isData(t))
      return trustS && (t === 'bool' || t === 'number')
        ? raw
        : `${useSup(READERS[t]!)}(${raw}, ${orig})`;
    const dt = lookupDataType(ir.types, t)!;
    if (dt.kind === 'text-literal' && trustS) return raw;
    if (dt.kind === 'text-list') return `${useSup('readTextList')}(${raw}, ${orig})`;
    if (dt.kind === 'part' || dt.kind === 'parts') return raw;
    dataUsage.get(t)!.used = true;
    const idx = Number(t.slice(5));
    neededReaders.add(idx);
    return `readData${idx}(${raw}, ${orig})`;
  };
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
  for (const { family, table, channel } of families.values()) {
    w.block(`interface ${table} {`, () => {
      for (const r of family.roles) {
        const mems = [
          ...r.states.map((s) => `readonly ${pk(s.name)}: () => ${tsType(s.type)}`),
          ...r.actions.map(
            (a) =>
              `readonly ${pk(a.name)}: (${a.params.map((t, i) => `a${i}: ${tsType(t)}`).join(', ')}) => void`
          ),
          ...(r.focusSelf
            ? [
                `readonly focusSelf: (options?: ${useMod('traits', 'FocusRequestOptions', true)}) => void`,
              ]
            : []),
        ];
        w.line(`readonly ${pk(r.name)}: { ${mems.join('; ')} };`);
      }
    });
    w.line(
      `const ${channel} = ${useR('createContext')}<${useMod('anatomy', 'PartDomain', true)}<${table}> | undefined>(undefined);`
    );
  }

  // Emit each component body in the compilation unit.
  for (const body of bodies) {
    const info = unit.bodies.get(body.id)!,
      { pub, local } = compNames.get(body.id)!;
    const propsT = names.take(`${pub}Props`),
      projT = names.take(`${pub}Projection`),
      handleT = names.take(`${pub}Handle`);

    const capMap = new Map<CapabilityKind, CapabilityUse>();
    for (const c of body.capabilities) if (!capMap.has(c.kind)) capMap.set(c.kind, c);
    const cap = (k: CapabilityKind) => capMap.get(k);
    const hasPres = body.capabilities.some((c) => PRES_KINDS.has(c.kind));
    const nativeCap = body.capabilities.find((c) => NATIVE_KINDS.has(c.kind));
    const focusCap = cap('focus'),
      accCap = cap('accessible'),
      trigCap = cap('trigger');
    const labelCap = cap('control-label'),
      prefCap = cap('preferences'),
      ovCap = cap('overlay');
    const winCap = cap('window'),
      presCap = cap('presence'),
      matCap = cap('material');
    const styleRules = body.capabilities.filter((c) => c.kind === 'style-rule');
    const matRules = body.capabilities.filter((c) => c.kind === 'material-rule');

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
          injected: `$inj_${family.slot}`,
          subs,
        };
      });

    const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
    const props = new Map(body.props.map((p) => [p.id, p]));
    const fields = new Map(body.fields.map((f) => [f.binding.id, f]));
    const sigs = new Map(body.signals.map((s) => [s.id, s]));

    // Single pass over view tree to collect read fields, trigger children, and activate handlers.
    const viewFields = new Set<string>(),
      activateIds: string[] = [];
    let hasTriggerChild = false;
    const markReads = (id?: string) => {
      if (id)
        for (const r of info.behaviors.get(id)?.reads ?? []) if (fields.has(r)) viewFields.add(r);
    };
    for (const n of viewNodes(body.view)) {
      if (n.kind === 'element') {
        markReads(n.style);
        markReads(n.disabled);
        markReads(n.tabIndex);
        if (n.activate) activateIds.push(n.activate);
      } else if (n.kind === 'text') markReads(n.value);
      else if (n.kind === 'child') {
        if (trigCap && triggerBodies.has(n.component)) hasTriggerChild = true;
        markReads(n.key);
        n.props.forEach((p) => markReads(p.fn));
      } else if (n.kind === 'svg') n.attributes.forEach((a) => markReads(a.fn));
      else if (n.kind === 'geometry-choice') markReads(n.selector);
    }
    body.provides.forEach((p) => markReads(p.fn));
    body.projections.forEach((p) => markReads(p.fn));
    body.capabilities.forEach((c) => c.inputs.forEach((i) => markReads(i.fn)));

    const focusCmd =
      typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
    const resetCmd = typeof nativeCap?.meta?.reset === 'string' ? nativeCap.meta.reset : undefined;
    const hasHandle =
      body.projections.length > 0 || body.actions.length > 0 || Boolean(focusCmd || resetCmd);

    // A lone press.commit on a plain native <button> lowers directly to React onClick.
    const allConns = body.connections ?? [];
    const plainRoot =
      !hasPres &&
      !nativeCap &&
      !focusCap &&
      !accCap &&
      !trigCap &&
      !labelCap &&
      !prefCap &&
      !claims.length &&
      !body.unmounted?.length &&
      !body.tasks.some((t) => t.lifetime === 'view');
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

    const hasAttachSteps =
      hasPres ||
      Boolean(nativeCap || focusCap || prefCap || trigCap || labelCap || accCap?.callback) ||
      body.tasks.some((t) => t.lifetime === 'view') ||
      conns.length > 0 ||
      claims.length > 0;
    const needsInputView = hasAttachSteps || Boolean(body.unmounted?.length);
    const endViewEarly =
      needsInputView && Boolean(body.unmounted?.length || focusCap || prefCap || hasPres);

    const traitProps: [string, string][] = [
      ...(labelCap
        ? [
            ['instanceAssociations', useMod('control-label', 'InstanceAssociations', true)] as [
              string,
              string,
            ],
          ]
        : []),
      ...(trigCap ? [[TRIG_PROP, useMod('traits', 'TriggerRoute', true)] as [string, string]] : []),
      ...(prefCap || matCap
        ? [
            ['preferenceSource', useMod('preferences', 'WebPreferenceSource', true)] as [
              string,
              string,
            ],
          ]
        : []),
      ...(matCap
        ? [
            ['materialProvider', useMod('material', 'MaterialHostProvider', true)] as [
              string,
              string,
            ],
          ]
        : []),
    ];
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
      hasHandle ||
      body.tasks.length > 0 ||
      body.provides.length > 0 ||
      body.created.length > 0 ||
      needsInputView ||
      info.observers.inputDependencies.length > 0 ||
      Boolean(loneBtn) ||
      activateIds.length > 0;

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
    const tasks = new Map(
      body.tasks.map((t) => {
        const b = fns.get(t.fn)!;
        return [
          t.fn,
          {
            key: b.binding.name,
            fnName: names.take(`task_${b.binding.name}`),
            viewT: names.take(`${pub}${cap1(b.binding.name)}View`),
          },
        ];
      })
    );

    const pureNames = new Map<string, string>(),
      actNames = new Map<string, string>(),
      captures = new Map<string, string[]>();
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
    const capExprs = (id: string): Expr[] =>
      (captures.get(id) ?? []).map((d) =>
        props.has(d)
          ? { kind: 'prop', id: d }
          : ctxs.has(d)
            ? { kind: 'context', id: d }
            : { kind: 'state', id: d }
      );
    const bindExpr = (e: Expr): Expr => {
      if (e.kind === 'lit' && e.value.kind === 'number') {
        const hex = e.value.bits.toLowerCase();
        if (Number.isNaN(bitsToNumber(hex)) && hex !== '7ff8000000000000')
          return { kind: 'ref', id: nanConst(hex) };
      }
      if (e.kind === 'derived' || (e.kind === 'call' && !e.args.length)) {
        const id = e.kind === 'call' ? e.fn : e.id,
          fn = fns.get(id);
        return fn && isTrivialPure(fn)
          ? bindExpr((fn.body[0] as Extract<Stmt, { kind: 'return' }>).value!)
          : { kind: 'call', fn: id, args: capExprs(id) };
      }
      if (e.kind === 'call')
        return { kind: 'call', fn: e.fn, args: [...capExprs(e.fn), ...e.args.map(bindExpr)] };
      if (e.kind === 'bin') return { ...e, left: bindExpr(e.left), right: bindExpr(e.right) };
      if (
        e.kind === 'unary' ||
        e.kind === 'field' ||
        e.kind === 'tag' ||
        e.kind === 'hasValue' ||
        e.kind === 'widenText'
      )
        return { ...e, value: bindExpr(e.value) };
      if (e.kind === 'record')
        return { ...e, fields: e.fields.map((f) => ({ ...f, value: bindExpr(f.value) })) };
      if (e.kind === 'tagged') return { ...e, payload: bindExpr(e.payload) };
      if (e.kind === 'list') return { ...e, items: e.items.map(bindExpr) };
      if (e.kind === 'cond')
        return { ...e, test: bindExpr(e.test), then: bindExpr(e.then), else: bindExpr(e.else) };
      if (e.kind === 'capOp') return { ...e, args: e.args.map(bindExpr) };
      return e;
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
    const emitExpr = (e: Expr, h: ExprHooks): string => {
      tsCtx.localNames = h.locals;
      tsCtx.hooks = {
        readProp: h.prop,
        readState: (f) => h.field(f.binding.id),
        readCapture: (f) => h.field(f.binding.id),
        readContext: (c) => h.ctx(c.binding.id),
        anatomyPart: (famId) => `$${families.get(famId)!.slot}`,
      } as HostHooks;
      return emitTsExpr(tsCtx, bindExpr(e));
    };
    const callPure = (id: string, h: ExprHooks, args: readonly Expr[] = []) =>
      emitExpr(args.length ? { kind: 'call', fn: id, args } : { kind: 'derived', id }, h);

    const readProp = (p: InputBinding): string => {
      const pres = lookupDataType(ir.types, p.type),
        inner = pres?.kind === 'presence' ? pres.value : p.type;
      const raw = mem('$props', p.name),
        orig = q(`${pub}.${p.name}`);
      const trustS =
        trusted &&
        (inner === 'bool' ||
          inner === 'number' ||
          (isData(inner) && lookupDataType(ir.types, inner)?.kind === 'text-literal'));
      let val = p.options
        ? `${useSup('readEnum')}(${raw}, [${p.options.map(q).join(', ')}], ${orig})`
        : readVal(inner, raw, orig, trustS);
      const own = p.controlMode === 'dynamic' ? undefined : `Object.hasOwn($props, ${q(p.name)})`;
      if (trusted && pres?.kind !== 'presence' && (!own || p.default === undefined)) return val;
      const miss = () => `${useSup('missingInput')}(${orig})`;
      if (own && trustS) val = `(${raw} ?? ${miss()})`;
      const present = pres?.kind === 'presence' ? `${useSup('presentInput')}(${val})` : val;
      const omitted =
        pres?.kind === 'presence'
          ? useSup('omittedInput')
          : p.default !== undefined
            ? emitLiteral(p.default)
            : miss();
      return own
        ? `(${own} ? ${present} : ${omitted})`
        : `(${raw} === undefined ? ${omitted} : ${present})`;
    };

    // Emit component public TypeScript interfaces and input reader.
    w.blank();
    if (body.projections.length)
      w.block(`export interface ${projT} {`, () =>
        body.projections.forEach(({ name, fn }) =>
          w.line(`readonly ${pk(name)}: ${tsType(fns.get(fn)!.binding.type)};`)
        )
      );
    emitPropsInterface(tsCtx, w, propsT, [
      ...(windowRenderers.has(body.id)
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
      w.block(
        `export interface ${handleT}${body.projections.length ? ` extends ${projT}` : ''} {`,
        () => {
          for (const { name, fn } of body.actions) {
            const b = fns.get(fn)!;
            w.line(
              `readonly ${pk(name)}: (${b.params.map((x, i) => `${pk(x.name || `a${i}`)}: ${tsType(x.type)}`).join(', ')}) => ${useSup('ActionDispatch', true)};`
            );
          }
          if (resetCmd) w.line(`readonly ${pk(resetCmd)}: () => void;`);
          if (focusCmd)
            w.line(
              `readonly ${pk(focusCmd)}: (options?: ${useMod('traits', 'FocusRequestOptions', true)}) => void;`
            );
        }
      );
    }
    if (hasHostIn) {
      const claimPs = claims.map(
        (c) =>
          `$${c.family.slot}: ${useMod('anatomy', 'PartParticipant', true)}<${c.family.table}, ${q(c.role)}>`
      );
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
        `type ${inputsT} = ${hasHostIn && hasCtx ? `ReturnType<typeof ${readInFn}> & ${ctxT}` : hasHostIn ? `ReturnType<typeof ${readInFn}>` : hasCtx ? ctxT : 'undefined'};`
      );
    }

    // Emit pure/init helpers and owned task CPS functions.
    for (const fn of body.behaviors) {
      if (
        !info.reachedBehaviors.has(fn.binding.id) ||
        (fn.phase !== 'pure' && fn.phase !== 'init') ||
        isTrivialPure(fn)
      )
        continue;
      const sc = names.scope(),
        locals = new Map<string, string>(),
        capN = new Map<string, string>(),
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
      for (const p of fn.params) {
        const pn = sc.take(p.name);
        locals.set(p.id, pn);
        ps.push(`${pn}: ${tsType(p.type)}`);
      }
      w.block(
        `function ${pureNames.get(fn.binding.id)!}(${ps.join(', ')}): ${tsType(fn.binding.type)} {`,
        () => {
          emitStmts(
            w,
            fn.body,
            sc,
            {
              locals,
              prop: (x) => capN.get(x.id)!,
              field: (id) => capN.get(id)!,
              ctx: (id) => capN.get(id)!,
            },
            { ret: (v) => w.line(v ? `return ${v};` : 'return;') },
            emitExpr,
            fns,
            tsType
          );
        }
      );
    }

    const taskSlots = (fnId: string, live?: ReadonlyMap<string, string>) => {
      const f = info.behaviors.get(fnId)!;
      return [
        ...(f.readsInputs && hasIn ? [['$in', inputsT, '$inputs'] as const] : []),
        ...[...ctxs.values()]
          .filter((c) => f.reads.has(c.binding.id))
          .map((c) => [c.val, tsType(c.binding.type), `$inputs.${c.src}.getSnapshot()`] as const),
        ...body.fields
          .filter((x) => f.reads.has(x.binding.id) || f.writes.has(x.binding.id))
          .map(
            (x) => [x.binding.name, tsType(x.binding.type), live?.get(x.binding.id) ?? ''] as const
          ),
      ];
    };
    for (const t of body.tasks) {
      const fn = fns.get(t.fn)!,
        tk = tasks.get(t.fn)!,
        retT = tsType(fn.binding.type);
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
        field: (id) => mem('$view', fields.get(id)!.binding.name),
        ctx: (id) => `$view.${ctxs.get(id)!.val}`,
      };
      const tOps: StmtOps = {
        afterParams: `($view: ${tk.viewT}, $task: ${ctrlT}): ${exitT}`,
        set: (tgt, val) => w.line(`${mem('$view', fields.get(tgt)!.binding.name)} = ${val};`),
        fail: (r, src) => w.line(`throw new ${useSup('ActionFailure')}(${q(r)}, ${spanLit(src)});`),
        ret: (val) => w.line(`return $task.complete(${val ?? 'undefined'});`),
        await: (st, rest, s) => {
          const extIr = ir.externs.find((e) => e.binding.id === st.extern)!;
          const cmd =
            extIr.intrinsic === 'delay'
              ? `${useMod('owned-tasks', 'ownedDelay')}(${[...st.args.map((a) => emitExpr(a, tH)), '$signal'].join(', ')})`
              : (() => {
                  const ext = externs.get(st.extern)!;
                  const raw = `${ext.local}(${[...st.args.map((a) => emitExpr(a, tH)), '$signal'].join(', ')})`;
                  return `${useSup('checkTaskResult')}(${raw}, ($v) => ${readVal(ext.extern.binding.type, '$v', q(ext.extern.name))})`;
                })();
          const rs = s.scope(),
            bn = st.binding ? rs.take(st.binding.name) : '_';
          if (st.binding) tH.locals.set(st.binding.id, bn);
          w.block(
            `return $task.await(($signal) => ${cmd}, ($view, $task, ${bn}) => {`,
            () => {
              if (!emitStmts(w, rest, rs, tH, tOps, emitExpr, fns, tsType))
                w.line('return $task.complete(undefined);');
            },
            '});'
          );
        },
      };
      w.block(`function ${tk.fnName}(${ps.join(', ')}): ${exitT} {`, () => {
        if (!emitStmts(w, fn.body, sc, tH, tOps, emitExpr, fns, tsType))
          w.line('return $task.complete(undefined);');
      });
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
        const items = Array.isArray(prefCap.meta?.items)
          ? (prefCap.meta.items as { key?: string }[]).map((x) => x.key ?? '').filter(Boolean)
          : [...PREFERENCE_KEYS];
        ctrl(
          '$preferences',
          `new (${useMod('preferences', 'PreferenceObserver')})([${items.map(q).join(', ')}])`
        );
      }
      if (nativeCap)
        ctrl(
          '$nativeControl',
          `${useMod('native-controls', nativeCap.kind === 'text-control' ? 'createTextControl' : nativeCap.kind === 'image-view' ? 'createImageView' : 'createFilePicker')}()`
        );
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
      const fieldPlan = body.fields.map((f) => {
        const id = f.binding.id,
          fk = f.binding.name,
          wr = info.writtenFields.has(id),
          vr = viewFields.has(id);
        const loc = lSc.take(fk),
          sl = wr && (vr || !needsSync) ? lSc.take(`set${cap1(fk)}`) : undefined;
        const rl = !needsSync && wr ? lSc.take(`${fk}Ref`) : undefined;
        lFld.set(id, needsSync ? mem('$self', fk) : rl ? `${rl}.current` : loc);
        if (sl) sets.set(id, sl);
        return { f, id, fk, loc, sl, rl };
      });
      const lH = makeHooks('pub', '$inputs', lFld);

      const styleExpr = (node: ElementView, h: ExprHooks): string | undefined => {
        if (node.kind !== 'element') return undefined;
        const base = node.style ? callPure(node.style, h) : undefined;
        if (node !== body.view || !styleRules.length) return base;
        const toks = [
          ...(base ? [`...${base}`] : []),
          ...styleRules.map(
            (r) =>
              `...(${callPure(capIn(r, 'when')!, h)} ? ${callPure(capIn(r, 'style')!, h)} : [])`
          ),
        ];
        return `${useMod('traits', 'mergeTwTokensV0')}([${toks.join(', ')}]).tokens`;
      };
      const keepsExpr = (h: ExprHooks): string => {
        const oe = capIn(ovCap, 'open') ? callPure(capIn(ovCap, 'open')!, h) : '';
        const pe = capIn(presCap, 'present')
          ? `$presence.keepsContent(${callPure(capIn(presCap, 'present')!, h)})`
          : '';
        return oe && pe ? `(${oe} || ${pe})` : oe || pe;
      };
      const presVals = (h: ExprHooks, inE: string): string[] => {
        const g = cap('geometry');
        const ordered = g
          ? ['revision', 'request'].flatMap((n) => g.inputs.filter((i) => i.name === n))
          : body.capabilities.filter((c) => PRES_KINDS.has(c.kind)).flatMap((c) => c.inputs);
        const vals = ordered.map((i) => callPure(i.fn, h));
        if (!g && matCap) {
          for (const r of matRules) if (capIn(r, 'when')) vals.push(callPure(capIn(r, 'when')!, h));
          const st = body.view.kind === 'element' ? styleExpr(body.view, h) : undefined;
          if (st) vals.push(`${st}.join(" ")`);
          vals.push(`${inE}.preferenceSource`, `${inE}.materialProvider`);
        }
        return vals;
      };
      const pubGeoCall = (vals: string[]) =>
        `$geometry.${cap('geometry') ? 'publish' : 'publishInputs'}(${vals.join(', ')});`;
      const nativeObj = (h: ExprHooks) =>
        `{ ${nativeCap!.inputs.map((i) => `${pk(i.name)}: ${callPure(i.fn, h)}`).join(', ')} }`;

      // 4. Bind view-epoch events and capabilities; end view before releasing $owner.
      if (needsInputView) {
        const obsCall = (fnId: string, args = '') =>
          `${useSup('observeNativeAction')}(${actNames.get(fnId)!}(${args}))`;
        const emitAttach = (): void => {
          for (const t of body.tasks)
            if (t.lifetime === 'view') w.line(`$tasks.${tasks.get(t.fn)!.key}.bindView($signal);`);
          const presses = new Map<string, string[]>(),
            addP = (ph: string, cb: string) =>
              (presses.get(ph) ?? presses.set(ph, []).get(ph)!).push(cb);
          for (const c of conns) {
            const fn = fns.get(c.fn)!,
              pred = c.response ? fns.get(c.response.when) : undefined,
              steps: string[] = [];
            const snap = new Map<string, string>(),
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
            if (c.payload)
              steps.push(
                `const $facts = ${useMod('elements', c.event.startsWith('key.') ? 'keyFacts' : 'pointerFacts')}($sample); if ($signal.aborted) return;`
              );
            if (pred) {
              const pH: ExprHooks = {
                locals: new Map(),
                prop: (p) => snap.get(p.id)!,
                field: (id) => snap.get(id)!,
                ctx: (id) => snap.get(id)!,
              };
              steps.push(
                `if (${callPure(pred.binding.id, pH, pred.params.length ? [{ kind: 'ref', id: '$facts' }] : [])} && $sample.cancelable) $sample.preventDefault(); if ($signal.aborted) return;`
              );
            }
            steps.push(`${obsCall(c.fn, fn.params.length ? '$facts' : '')};`);
            const handler = `(${c.payload || pred ? '$sample: any' : ''}) => { ${steps.join(' ')} }`;
            if (c.event.startsWith('press.')) addP(c.event.slice(6), handler);
            else {
              const gl = c.scope === 'global',
                capF = gl && (c.event === 'pointer.enter' || c.event === 'pointer.leave');
              w.line(
                `${gl ? '$root.ownerDocument.defaultView?.' : '$root.'}addEventListener(${q(c.event.replace('.', ''))}, ${handler}, ${capF ? '{ signal: $signal, capture: true }' : '{ signal: $signal }'});`
              );
            }
          }
          const elig = (ids: (string | undefined)[]) => {
            const gs = [...new Set(ids.filter((x): x is string => Boolean(x)))];
            if (!gs.length) return '';
            const pre = gs.some((g) => info.behaviors.get(g)?.readsInputs) ? readInStmt : '';
            return `() => { ${pre}return !(${gs.map((g) => callPure(g, lH)).join(' || ')}); }`;
          };
          const baseDis = [
              body.view.kind === 'element' ? body.view.disabled : undefined,
              capIn(accCap, 'disabled'),
            ],
            en = elig(baseDis);
          const rootAct = body.view.kind === 'element' ? body.view.activate : undefined;
          for (const id of new Set([accCap?.callback, ...(trigCap ? [rootAct] : [])])) {
            if (id && !conns.some((c) => c.event === 'press.commit' && c.fn === id))
              addP('commit', `() => { ${obsCall(id)}; }`);
          }
          if (presses.size || trigCap) {
            const cb = `{ ${[...presses].map(([k, v]) => `${k}: [${v.join(', ')}]`).join(', ')} }`;
            w.line(
              trigCap
                ? `$triggerRoute.attach($root, $signal, ${mem('$owner.read()', TRIG_PROP)}, ${!hasTriggerChild}, ${cb}${en ? `, ${en}` : ''});`
                : `${useMod('elements', 'bindPress')}($root, $signal, ${cb}${en ? `, ${en}` : ''});`
            );
          }
          if (focusCap && typeof focusCap.meta?.publish === 'string') {
            w.line(
              `$focusTarget.attach($root, $signal, (f, v) => { ${obsCall(focusCap.meta.publish, 'f, v')}; }, ${elig([...baseDis, capIn(focusCap, 'disabled')]) || 'undefined'}${trigCap ? ', $triggerRoute' : ''});`
            );
          }
          if (prefCap && typeof prefCap.meta?.publish === 'string') {
            const items = Array.isArray(prefCap.meta.items) ? prefCap.meta.items : PREFERENCE_KEYS;
            w.line(
              `$preferences.attach($root, $signal, ($v) => { ${obsCall(prefCap.meta.publish, items.map((_, i) => `$v[${i}]`).join(', '))}; }, $owner.read().preferenceSource);`
            );
          }
          if (labelCap) {
            const isLbl = labelCap.meta?.kind === 'label',
              opts = `{ naming: ${Boolean(isLbl && labelCap.meta?.naming)}, activation: ${Boolean(isLbl && labelCap.meta?.activation)} }`;
            if (!isLbl && labelCap.callback) {
              const g = en ? `(cur() && (${en})())` : 'cur()';
              const st = [
                ...(focusCap
                  ? [
                      `if (${g}) $focusTarget.focusSelf({ reason: src === "pointer" ? "pointer" : "programmatic" });`,
                    ]
                  : []),
                `if (${g}) ${obsCall(labelCap.callback)};`,
              ];
              w.line(
                `$labelParticipant.attach($root, $signal, ${opts}, (${focusCap ? 'cur, src' : 'cur'}) => { ${st.join(' ')} }${trigCap ? ', $triggerRoute' : ''});`
              );
            } else w.line(`$labelParticipant.attach($root, $signal, ${opts});`);
          }
          if (nativeCap)
            w.line(
              `$nativeControl.attach($root, $signal${nativeCap.callback ? `, ($f) => { ${obsCall(nativeCap.callback, '$f')}; }` : ''});`
            );
          if (hasPres) {
            const rep = (k: CapabilityKind) => {
              const cb = cap(k)?.callback;
              return cb ? `($f) => { ${obsCall(cb, '$f')}; }` : 'undefined';
            };
            const obj = (c: CapabilityUse, ex: string[] = []) =>
              `{ ${[...c.inputs.map((i) => `${pk(i.name)}: ${callPure(i.fn, lH)}`), ...Object.entries(c.policies ?? {}).map(([k, v]) => `${pk(k)}: ${q(v)}`), ...ex].join(', ')} }`;
            const rd = (c: CapabilityUse, ex: string[] = []) =>
              `() => { ${readInStmt}return ${obj(c, ex)}; }`;
            w.line(`$geometry.attach($root, $signal, ${rep('geometry')});`);
            if (hasIn) w.line('const $inputs = $owner.read();');
            w.line(pubGeoCall(presVals(lH, '$inputs')));
            for (const c of body.capabilities) {
              if (c.kind === 'overlay') {
                const ex = [
                  `shown: ${keepsExpr(lH)}`,
                  ...(
                    [
                      ['positioning', 'position'],
                      ['focusScope', 'scope'],
                      ['boundary', 'boundary'],
                    ] as const
                  ).flatMap(([k, f]) => (cap(k) ? [`${f}: ${obj(cap(k)!)}`] : [])),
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
                  `$overlay.attach($geometry, $root, $overlay.owner as HTMLElement, $signal, ${rd(c, ex)}, { ${regs.join(', ')} }, ${rep('boundary')}, ${rep('positioning')});`
                );
              } else if (c.kind === 'axis')
                w.line(
                  `${useMod('axis-gesture', 'bindAxis')}($geometry, $root, $signal, ${q(c.mode ?? '')}, ${rd(c)}, ${rep('axis')});`
                );
              else if (c.kind === 'scroll')
                w.line(
                  `${useMod('viewport', 'bindScroll')}($geometry, $root, $signal, ${q(c.mode ?? '')}, ${rd(c)}, ${rep('scroll')}${winCap ? ', true' : ''});`
                );
              else if (c.kind === 'window') {
                const pa = capIn(cap('scroll'), 'preserveAnchor');
                w.line(
                  `$window.attach($geometry, $root, $signal, ${q(cap('scroll')?.mode ?? 'vertical')}, ${rd(c, pa ? [`preserveAnchor: ${callPure(pa, lH)}`] : [])}, $refresh, ${rep('window')});`
                );
              } else if (c.kind === 'presence')
                w.line(
                  `$presence.attach($geometry, $signal, ${q(c.mode ?? '')}, ${rd(c)}, $refresh, ${rep('presence')});`
                );
              else if (c.kind === 'material') {
                const cT = useMod('material', 'MaterialCandidate', true);
                const ps = matRules
                  .map(
                    (r) =>
                      `${capIn(r, 'when') ? `if (${callPure(capIn(r, 'when')!, lH)}) ` : ''}$c.push(${materialCandidateLit(r.meta?.candidate)});`
                  )
                  .join(' ');
                w.line(
                  `$material.attach($geometry, $root, $signal, ${materialSlotLit(c.meta?.material ?? c.meta?.slot)}, () => { ${readInStmt}const $c: ${cT}[] = []; ${ps} return $c; }, ${rep('material')}, $inputs.preferenceSource, $inputs.materialProvider);`
                );
              }
            }
          }
          for (const c of claims) {
            const mems = [
              ...c.roleSpec.states.map((st) => {
                const fn = body.projections.find((p) => p.name === st.name)!.fn;
                return `${pk(st.name)}: () => { ${info.behaviors.get(fn)?.readsInputs ? readInStmt : ''}return ${callPure(fn, lH)}; }`;
              }),
              ...c.roleSpec.actions.map((a) => {
                const fn = body.actions.find((x) => x.name === a.name)!.fn;
                return `${pk(a.name)}: (${a.params.map((t, i) => `a${i}: ${tsType(t)}`).join(', ')}) => ${obsCall(fn, a.params.map((_, i) => `a${i}`).join(', '))}`;
              }),
              ...(c.roleSpec.focusSelf ? ['focusSelf: (o) => $focusTarget.focusSelf(o)'] : []),
            ];
            const extra = [
              ...(c.subs.length
                ? [
                    `($d) => [${c.subs
                      .map((s) => {
                        const p = fns.get(s.fn)!.params.length ? '$p' : '';
                        return `$d.subscribe(${q(s.role)}, (${p}) => ${obsCall(s.fn, p)})`;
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
      for (const { f, id, fk, loc, sl, rl } of fieldPlan) {
        const init = callPure(f.init, makeHooks('render', inVal, rFld));
        w.line(
          `const [${sl ? `${loc}, ${sl}` : loc}] = ${useR('useState')}<${tsType(f.binding.type)}>(() => ${init});`
        );
        if (needsSync) selfInit.push(loc === fk ? fk : `${pk(fk)}: ${loc}`);
        else if (rl) w.line(`const ${rl} = ${useR('useRef')}(${loc});`);
        rFld.set(id, loc);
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

      const emitWrite = (id: string, val: string, s: NameAllocator, cmp = false) => {
        const t = fields.get(id)!.binding.type,
          setter = sets.get(id),
          cur = lFld.get(id)!;
        const held = (setter || cmp) && !IDENT_RE.test(val) ? s.take('next') : val;
        if (held !== val) w.line(`const ${held} = ${val};`);
        if (cmp || (setter && (t === 'tokens' || isData(t))))
          w.block(`if (!${eqExpr(t, cur, held, true)}) {`, () => {
            w.line(`${cur} = ${held};`);
            if (setter) w.line(`${setter}(${held});`);
          });
        else {
          w.line(`${cur} = ${held};`);
          if (setter) w.line(`${setter}(${held});`);
        }
      };
      const emitObserve = (
        written: readonly string[],
        before: ExprHooks,
        after: ExprHooks,
        publish: () => void,
        s: NameAllocator
      ) => {
        const obs = affectedObservers(info.observers, written);
        if (!obs.length) {
          publish();
          return;
        }
        const priors = new Map<string, string>(),
          chgs = new Map<string, string>();
        for (const o of obs)
          for (const id of o.watched)
            if (!priors.has(id)) {
              const pn = s.take(`prev_${fns.get(id)!.binding.name}`);
              priors.set(id, pn);
              w.line(`const ${pn} = ${callPure(id, before)};`);
            }
        publish();
        for (const [id, pn] of priors) {
          const cn = s.take(`chg_${fns.get(id)!.binding.name}`);
          chgs.set(id, cn);
          w.line(
            `const ${cn} = !${eqExpr(fns.get(id)!.binding.type, pn, callPure(id, after), true)};`
          );
        }
        for (const o of obs)
          w.line(
            `if (${o.watched.map((id) => chgs.get(id)!).join(' || ')}) ${useSup('observeCallback')}(${actNames.get(o.fn)!}());`
          );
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
              const needIn =
                f.readsInputs ||
                affectedObservers(info.observers, [...f.writes]).some((o) =>
                  o.watched.some((id) => info.behaviors.get(id)?.readsInputs)
                );
              w.block(
                `${pk(tk.key)}: new ${useMod('owned-tasks', 'OwnedTaskGroup')}<${tk.viewT}, ${tsType(fn.binding.type)}>(${q(t.policy)}, ($enter) => ${useSup('dispatchAction')}($owner, (${needIn ? '$inputs' : ''}) => $enter(($body) => {`,
                () => {
                  w.line(
                    `const $view: ${tk.viewT} = { ${taskSlots(t.fn, lFld)
                      .map(([k, , e]) => `${pk(k)}: ${e}`)
                      .join(', ')} }; $body($view);`
                  );
                  const ts = names.scope();
                  emitObserve(
                    [...f.writes],
                    lH,
                    lH,
                    () => {
                      for (const id of f.writes)
                        emitWrite(id, mem('$view', fields.get(id)!.binding.name), ts, true);
                      if (f.writes.size && hasPres) w.line('$publishView();');
                      if (f.writes.size && nativeCap) w.line('$updateNativeControl();');
                    },
                    ts
                  );
                  w.line(`return ${useSup('finishAction')}($owner);`);
                },
                `}))${t.lifetime === 'view' ? ', true' : ''}),`
              );
            }
          },
          '}));'
        );
        ctrl(
          '$retireTasks',
          `() => { ${[...tasks.values()].map((t) => `$tasks.${t.key}.dispose();`).join(' ')} }`
        );
        w.line(`${useSup('useTaskLifetime')}($retireTasks);`);
      }

      // 7. Emit entry action functions closing over stable refs, setters, $owner, and $self.
      const entries = new Set<string>([
        ...body.actions.map((a) => a.fn),
        ...body.created,
        ...(body.unmounted ?? []),
        ...(body.observers?.map((o) => o.fn) ?? []),
        ...allConns.map((c) => c.fn),
        ...activateIds,
        ...body.capabilities.flatMap((c) => [
          ...(c.callback ? [c.callback] : []),
          ...(typeof c.meta?.publish === 'string' ? [c.meta.publish] : []),
          ...(Array.isArray(c.meta?.subscriptions)
            ? c.meta.subscriptions.flatMap((s) =>
                s && typeof s === 'object' && typeof (s as { fn?: unknown }).fn === 'string'
                  ? [(s as { fn: string }).fn]
                  : []
              )
            : []),
        ]),
      ]);
      for (const id of entries) {
        const fn = fns.get(id);
        if (fn?.phase !== 'action') continue;
        const f = info.behaviors.get(id)!,
          cleanup = body.unmounted?.includes(id) ?? false;
        const obs = affectedObservers(info.observers, [...f.writes]);
        const reenter = cleanup || f.hasEffects || obs.length > 0 || body.provides.length > 0;
        const stage = ((f.mayFail || f.hasEffects) && f.writes.size > 0) || obs.length > 0;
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
        const readsIn =
          f.readsInputs ||
          f.emits.size > 0 ||
          obs.some((o) => o.watched.some((x) => info.behaviors.get(x)?.readsInputs));

        const emitInner = () => {
          const staged = new Map<string, string>(),
            fMap = new Map(lFld);
          if (stage)
            for (const wid of f.writes) {
              const v = sc.take(`w_${fields.get(wid)!.binding.name}`);
              staged.set(wid, v);
              fMap.set(wid, v);
              w.line(`let ${v} = ${lFld.get(wid)!};`);
            }
          if (f.hasEffects)
            w.line(`const $effects: ((${hasIn ? `$i: ${inputsT}` : ''}) => void)[] = [];`);
          const aH: ExprHooks = { ...makeHooks('pub', '$inputs', fMap), locals },
            pH: ExprHooks = { ...lH, locals };
          const commit = (hasW: boolean) => {
            if (stage && hasW)
              emitObserve(
                [...f.writes],
                pH,
                pH,
                () => {
                  for (const wid of f.writes) emitWrite(wid, staged.get(wid)!, sc);
                  if (hasPres) w.line('$publishView();');
                  if (nativeCap) w.line('$updateNativeControl();');
                },
                sc
              );
            else if (hasW) {
              if (hasPres) w.line('$publishView();');
              if (nativeCap) w.line('$updateNativeControl();');
            }
            w.line(
              f.hasEffects
                ? `return $effects.length ? ${useSup('sendSignals')}($owner, ...$effects) : ${useSup('committed')};`
                : 'return;'
            );
          };
          const ops: StmtOps = {
            set: (t, v, s) => {
              if (stage) w.line(`${staged.get(t)!} = ${v};`);
              else emitWrite(t, v, s);
            },
            emit: (t, v, s) => {
              const pv = s.take('payload');
              w.line(
                `const ${pv} = ${v}; $effects.push(($i) => ${mem('$i', eventPropName(sigs.get(t)!.name, 'onCamelCase'))}?.(${pv}));`
              );
            },
            call: (st, args, s) => {
              if (st.effect === 'start') {
                const tk = tasks.get(st.fn)!,
                  capA = args.map((a) => {
                    const n = s.take('arg');
                    w.line(`const ${n} = ${a};`);
                    return n;
                  });
                w.line(
                  `$effects.push(() => $tasks.${tk.key}.start(($e) => $e(), ($view, $task) => ${tk.fnName}(${['$view', '$task', ...capA].join(', ')}), ${useSup('observeNativeTask')}));`
                );
              } else if (st.effect === 'cancel')
                w.line(
                  `$effects.push(() => $tasks.${tasks.get(st.fn)!.key}.cancel(($e) => $e()));`
                );
              else if (st.effect === 'cap' && st.cap === 'anatomy') {
                const callCode = anatomyCallCode(st.op ?? st.fn, args, (n, e) => {
                  const v = s.take(n);
                  w.line(`const ${v} = ${e};`);
                  return v;
                });
                w.line(`$effects.push(() => { ${callCode}; });`);
              }
            },
            ret: () => commit(true),
            fail: (r, src) =>
              w.line(
                reenter
                  ? `throw new ${useSup('ActionFailure')}(${q(r)}, ${spanLit(src)});`
                  : `return { status: "failed", reason: ${q(r)}, source: ${spanLit(src)} } as const;`
              ),
          };
          if (
            !emitStmts(w, fn.body, sc, aH, ops, emitExpr, fns, tsType) &&
            (stage || f.hasEffects || ((hasPres || nativeCap) && f.writes.size > 0))
          )
            commit(f.writes.size > 0);
        };

        w.block(
          `function ${actNames.get(id)!}(${ps.join(', ')}): ${useSup('ActionDispatch', true)} {`,
          () => {
            if (checks.length)
              w.block('if ($owner.active()) {', () => checks.forEach((c) => w.line(c)));
            if (reenter)
              w.block(
                `return ${cleanup ? sched : useSup('dispatchAction')}($owner, (${readsIn ? '$inputs' : ''}) => {`,
                emitInner,
                '});'
              );
            else {
              w.line(`if (!$owner.active()) return ${useSup('disposed')};`);
              w.block(
                `const $run = (${readsIn ? `$inputs: ${hasIn ? inputsT : 'undefined'}` : ''}) => {`,
                emitInner,
                '};'
              );
              const defer = useSup('deferAction');
              w.line(`if (${defer}) return ${defer}($owner, $run);`);
              w.line(`return $run(${readsIn ? '$owner.read()' : ''}) ?? ${useSup('committed')};`);
            }
          }
        );
      }

      // 8. Wire input-change observers, created actions, and render effects.
      if (info.observers.inputDependencies.length) {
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
          field: (id) => lFld.get(id)!,
          ctx: (id) => `${s}.${ctxs.get(id)!.snap ?? `${ctxs.get(id)!.src}.getSnapshot()`}`,
        });
        const dyn = (body.controlled ?? []).filter(
          (x) => x.local && info.observers.inputDependencies.includes(x.prop)
        );
        w.block(
          `${useSup('useInputPublication')}(${inVal}, ($before, $after) => ${useSup('observeCallback')}(${useSup('dispatchAction')}($owner, () => {`,
          () => {
            const os = names.scope();
            emitObserve(
              [...info.observers.inputDependencies, ...dyn.map((x) => x.local!)],
              sH('$before'),
              sH('$after'),
              () => {
                for (const pair of dyn) {
                  const inp = mem('$after', props.get(pair.prop)!.name);
                  w.block(`if (${inp}.kind === "present") {`, () =>
                    emitWrite(pair.local!, `${inp}.value`, os)
                  );
                }
              },
              os
            );
          },
          `})), [${deps.join(', ')}]);`
        );
      }
      if (body.created.length)
        w.line(
          `${useSup('useCreatedActions')}($owner, () => { ${body.created.map((id) => `${useSup('observeNativeAction')}(${actNames.get(id)!}());`).join(' ')} });`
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
      const renderGeo = (node: Geometry): string => {
        if (node.kind === 'geometry-choice') {
          const arms = node.cases
            .map(
              (arm) =>
                `case ${q(arm.key)}: return [${arm.children.map((ch) => (ch.kind === 'geometry-choice' ? `...${renderGeo(ch)}` : renderGeo(ch))).join(', ')}];`
            )
            .join(' ');
          return `(() => { switch (${callPure(node.selector, rH)}) { ${arms} } throw new RangeError("Unknown geometry key"); })()`;
        }
        const as = node.attributes.map((a) => `${pk(a.name)}: ${callPure(a.fn, rH)}`),
          ks = node.children.map((ch) =>
            ch.kind === 'geometry-choice' ? `...${renderGeo(ch)}` : renderGeo(ch)
          );
        return `${h}(${q(node.tag)}, ${as.length ? `{ ${as.join(', ')} }` : 'null'}${ks.length ? `, ${ks.join(', ')}` : ''})`;
      };
      const renderView = (node: ViewNode): string => {
        if (node.kind === 'slot')
          return node === body.view
            ? `${h}(${useR('Fragment')}, null, $props.children)`
            : '$props.children';
        if (node.kind === 'text') return callPure(node.value, rH);
        if (node.kind === 'child') {
          const ps = [
            `key: ${callPure(node.key, rH)}`,
            ...node.props.map((p) => `${pk(p.name)}: ${callPure(p.fn, rH)}`),
            ...(windowRenderers.has(node.component) ? ['renderItem: $props.renderItem'] : []),
            ...(trigCap && triggerBodies.has(node.component)
              ? [`${TRIG_PROP}: $triggerRoute`]
              : []),
          ];
          return `${h}(${compNames.get(node.component)!.local}, { ${ps.join(', ')} })`;
        }
        if (node.kind === 'svg' || node.kind === 'geometry-choice') return renderGeo(node);
        const isRoot = node === body.view,
          a: string[] = [],
          tag = node.tag === 'native-control' ? (capabilityTag(nativeCap!) ?? 'input') : node.tag;
        if (node.tag === 'button') a.push('type: "button"');
        if (node.tag === 'native-control' && nativeCap?.kind === 'file-picker')
          a.push('type: "file"');
        if (node.tabIndex) a.push(`tabIndex: Number(${callPure(node.tabIndex, rH)})`);
        else if (
          isRoot &&
          !hasTriggerChild &&
          focusCap &&
          (node.tag !== 'button' || capIn(focusCap, 'disabled'))
        ) {
          const fd = capIn(focusCap, 'disabled');
          a.push(fd ? `tabIndex: ${callPure(fd, rH)} ? -1 : 0` : 'tabIndex: 0');
        }
        if (isRoot && !hasTriggerChild && accCap) {
          if (typeof accCap.meta?.role === 'string') a.push(`role: ${q(accCap.meta.role)}`);
          if (capIn(accCap, 'name'))
            a.push(`"aria-label": ${callPure(capIn(accCap, 'name')!, rH)}`);
          for (const st of ['pressed', 'disabled'] as const)
            if (capIn(accCap, st))
              a.push(`"aria-${st}": ${callPure(capIn(accCap, st)!, rH)} ? "true" : "false"`);
          if (accCap.callback) a.push('"data-pui-a11y-actions": "activate"');
        }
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
          node.activate && (!isRoot || !trigCap) ? node.activate : isRoot ? loneBtn?.fn : undefined;
        if (clickFn) {
          const ls = node.disabled
            ? [
                ...(info.behaviors.get(node.disabled)?.readsInputs && hasIn
                  ? ['const $inputs = $owner.read();']
                  : []),
                `if (${callPure(node.disabled, lH)}) return;`,
              ]
            : [];
          a.push(
            `onClick: () => { ${[...ls, `${useSup('observeNativeAction')}(${actNames.get(clickFn)!}());`].join(' ')} }`
          );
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
        let ks = node.children.map((ch) =>
          ch.kind === 'geometry-choice' ? `...${renderGeo(ch)}` : renderView(ch)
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
      };

      // 10. Wrap context/anatomy providers and return view or retained handle.
      let view = renderView(body.view);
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
        view = `${h}(${kn}.Provider, { value: ${vn} }, ${view})`;
      for (const c of claims)
        if (c.role === 'root')
          view = `${h}(${c.family.channel}.Provider, { value: $${c.family.slot}.domain }, ${view})`;

      if (hasHandle) {
        w.line(`const $view = ${view};`);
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
            ? `return ${useSup('useRetainedView')}($owner, ${view});`
            : `return ${view};`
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
    readW = new CodeWriter(),
    constW = new CodeWriter();
  for (const { extern, result, localResult } of externs.values()) {
    headW.line(
      localResult === result
        ? `export type ${result} = ${tsType(extern.binding.type)};`
        : `type ${localResult} = ${tsType(extern.binding.type)}; export type { ${localResult} as ${result} };`
    );
  }
  ir.types.forEach((dt, i) => {
    const u = dataUsage.get(`data:${i}`)!;
    if (!u.used || (dt.kind !== 'part' && dt.kind !== 'parts')) return;
    const lease = `() => ${families.get(dt.family)!.table}[${q(dt.role)}]`;
    headW.line(`type ${u.alias} = ${dt.kind === 'part' ? lease : `readonly (${lease})[]`};`);
    u.used = false;
  });
  for (let i = ir.types.length - 1; i >= 0; i--) {
    if (!neededReaders.has(i)) continue;
    const ref: DataRef = `data:${i}`,
      dt = lookupDataType(ir.types, ref)!;
    const rf = (n: string, t: ValueType) =>
      readVal(t, `${useSup('ownMember')}($r, ${q(n)}, $o)`, `$o + ${q(`[${q(n)}]`)}`);
    readW.block(`function readData${i}($v: unknown, $o: string): ${tsType(ref)} {`, () => {
      if (dt.kind === 'text-literal')
        readW.line(
          `if ($v === ${q(dt.value)}) return $v; throw new ${useSup('HostValueError')}(${q(q(dt.value))}, $o);`
        );
      else if (dt.kind === 'record')
        readW.line(
          `const $r = ${useSup('readObject')}($v, $o); return Object.freeze({ ${dt.fields.map((f) => `${pk(f.name)}: ${rf(f.name, f.type)}`).join(', ')} });`
        );
      else if (dt.kind === 'presence') {
        readW.line(
          `const $r = ${useSup('readObject')}($v, $o), $k = ${useSup('ownMember')}($r, "kind", $o);`
        );
        readW.line(`if ($k === "omitted") return ${useSup('omittedInput')};`);
        readW.line(
          `if ($k === "present") return ${useSup('presentInput')}(${rf('value', dt.value)});`
        );
        readW.line(
          `throw new ${useSup('HostValueError')}("a present or omitted input value", $o);`
        );
      } else if (dt.kind === 'tagged') {
        readW.line(`const $r = ${useSup('readObject')}($v, $o);`);
        readW.block(`switch (${useSup('ownMember')}($r, ${q(dt.discriminant)}, $o)) {`, () => {
          for (const c of dt.cases) {
            const pl = lookupDataType(ir.types, c.payload),
              fs =
                pl?.kind === 'record'
                  ? pl.fields.map((f) => `${pk(f.name)}: ${rf(f.name, f.type)}`)
                  : [];
            readW.line(
              `case ${q(c.tag)}: return Object.freeze({ ${[`${pk(dt.discriminant)}: ${q(c.tag)} as const`, ...fs].join(', ')} });`
            );
          }
        });
        readW.line(
          `throw new ${useSup('HostValueError')}(${q(`a declared ${q(dt.discriminant)} tag`)}, $o);`
        );
      }
    });
  }
  for (const [hex, c] of nans)
    constW.line(
      `const ${c} = ${useSup('numberFromBits')}(0x${hex.slice(0, 8)}, 0x${hex.slice(8)});`
    );

  // Propagate eq/same usage down to nested data types before ts-common emits in ascending order.
  for (let pass = 0; pass < ir.types.length; pass++) {
    ir.types.forEach((dt, i) => {
      const u = dataUsage.get(`data:${i}`)!;
      if (!u.eq && !u.same) return;
      const mark = (t: ValueType) => {
        if (isData(t)) {
          const d = dataUsage.get(t)!;
          d.used = true;
          if (u.eq) d.eq = true;
          if (u.same) d.same = true;
        }
      };
      if (dt.kind === 'presence') mark(dt.value);
      else if (dt.kind === 'record') dt.fields.forEach((f) => mark(f.type));
      else if (dt.kind === 'tagged')
        dt.cases.forEach((c) => {
          mark(c.payload);
          const pl = lookupDataType(ir.types, c.payload);
          if (pl?.kind === 'record') pl.fields.forEach((f) => mark(f.type));
        });
    });
  }

  const out = new CodeWriter();
  imports.emit(out);
  out.blank();
  emitDataDecls(tsCtx, out);
  for (const sec of [readW, headW, constW]) {
    const txt = sec.toString();
    if (txt) out.raw(txt.trimEnd());
  }
  out.blank();
  out.raw(w.toString().trimEnd());
  return out.toString();
}
