/**
 * Web Components (Custom Elements) emitter over Structured HIR v6.
 * Emits standalone HTMLElement classes directly via CodeWriter + ts-common.ts
 * with pay-only-for-what-you-use runtime glue.
 */
import ts from 'typescript';
import {
  CAPABILITY_REGISTRY,
  capabilityActionIds,
  capabilityReservedProps,
  capabilityTag,
  svgAttributeName,
} from '../capabilities.ts';
import {
  lookupDataType,
  viewNodes,
  type Behavior,
  type CapabilityKind,
  type CapabilityUse,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type DataRef,
  type ElementView,
  type Geometry,
  type InputBinding,
  type Stmt,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, analyzeComponent } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { CodeWriter, NameAllocator, memberAccessExpr, propKey, quoteStr } from './code-writer.ts';
import {
  anatomyThunk,
  buildAnatomyFamilies,
  checkRootConnections,
  createTsEmitContext,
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
  materialCandidateLit,
  materialSlotLit,
  type HostHooks,
  type TsEmitContext,
  type TsEmitOptions,
} from './ts-common.ts';

const SUPPORT = '@proto.ui/compiler/support/';
const SVG_NS = '"http://www.w3.org/2000/svg"';
const NOOP = () => '';

const capCategory = (kind: CapabilityKind) => CAPABILITY_REGISTRY[kind].category;
const capInputFn = (cap: CapabilityUse | undefined, name: string) =>
  cap?.inputs.find((item) => item.name === name)?.fn;

function hasAwait(stmts: readonly Stmt[]): boolean {
  return stmts.some(
    (stmt) =>
      stmt.kind === 'await' ||
      (stmt.kind === 'if' && (hasAwait(stmt.then) || hasAwait(stmt.else))) ||
      (stmt.kind === 'match' && stmt.cases.some((arm) => hasAwait(arm.body)))
  );
}

/** Declarative capability support-object fields initialized on custom element instances. */
const CAP_FIELDS: readonly [CapabilityKind, string, string, string][] = [
  ['focus', '_foc', 'traits', 'createFocusTarget()'],
  ['trigger', '_trig', 'traits', '+TriggerRoute()'],
  ['control-label', '_lbl', 'control-label', 'createLabelParticipant()'],
  ['preferences', '_pref', 'preferences', '+PreferenceObserver([])'],
  ['overlay', '_ov', 'overlay', '+OverlaySurface()'],
  ['presence', '_pres', 'structural-presence', '+StructuralPresence()'],
  ['material', '_mat', 'material', '+MaterialSurface()'],
];

let cachedDomMembers: Set<string> | undefined;

/** Collects built-in HTMLElement member names and Custom Element lifecycle callbacks. */
function htmlElementMembers(): ReadonlySet<string> {
  if (cachedDomMembers) return cachedDomMembers;
  const opts: ts.CompilerOptions = {
    lib: ['lib.dom.d.ts', 'lib.es2022.d.ts'],
    types: [],
    noEmit: true,
  };
  const host = ts.createCompilerHost(opts);
  const probe = '__pui_el__.ts';
  const origGet = host.getSourceFile.bind(host);
  host.getSourceFile = (name, ...rest) =>
    name === probe
      ? ts.createSourceFile(probe, 'declare const el: HTMLElement;', ts.ScriptTarget.ES2022)
      : origGet(name, ...rest);
  const program = ts.createProgram([probe], opts, host);
  const checker = program.getTypeChecker();
  const decl = (program.getSourceFile(probe)!.statements[0] as ts.VariableStatement).declarationList
    .declarations[0]!;
  cachedDomMembers = new Set([
    'constructor',
    'connectedCallback',
    'disconnectedCallback',
    'connectedMoveCallback',
    'adoptedCallback',
    'attributeChangedCallback',
    ...checker.getPropertiesOfType(checker.getTypeAtLocation(decl.name)).map((sym) => sym.name),
  ]);
  return cachedDomMembers;
}

type ExecMode =
  | { task: false; commit: boolean; post: boolean; reenter?: boolean; rollback?: readonly string[] }
  | { task: true; inputsType: string; cont?: string; tail: boolean };

/** Emits a complete TypeScript Web Components module from Structured HIR v6. */
export function emitWebComponentsModule(
  authored: ComponentIR,
  options: TsEmitOptions = {}
): string {
  const unit = analyzeComponent(authored, 'web-components');
  const { ir } = unit;
  const bodies = [...ir.components, ir];
  const shared = createTsEmitContext(unit, ir, { target: 'web-components' } as HostHooks, options);
  const { names, imports, dataUsage } = shared;

  const useSupport = (sub: string, exported: string, typeOnly = false) =>
    imports.add(`${SUPPORT}${sub}`, exported, exported, typeOnly);
  const useElements = (name: string, typeOnly = false) => useSupport('elements', name, typeOnly);
  const useActions = (name: string, typeOnly = false) => useSupport('actions', name, typeOnly);
  const useValues = (name: string) => useSupport('values', name);

  const NATIVE_GLOBALS =
    'HTMLElement SVGElement Element Node Text Event CustomEvent EventTarget HTMLElementEventMap AddEventListenerOptions EventListenerOptions EventListener EventListenerOrEventListenerObject CSSStyleDeclaration HTMLButtonElement HTMLDivElement HTMLSpanElement HTMLInputElement HTMLImageElement HTMLTextAreaElement Document Window AbortController AbortSignal MutationObserver ResizeObserver Partial Record Object Array String Number Boolean Symbol Reflect Promise Map Set Error RangeError TypeError globalThis document window customElements queueMicrotask setTimeout clearTimeout console'.split(
      ' '
    );
  const NATIVE_GLOBAL_SET = new Set(NATIVE_GLOBALS);
  NATIVE_GLOBALS.forEach((g) => names.take(g));

  const pubCompNames = new Map(
    bodies.map((b) => [b.id, b === ir ? (options.componentName ?? b.name) : b.name])
  );
  const compNames = new Map(
    bodies.map((b) => {
      const pub = pubCompNames.get(b.id)!;
      return [b.id, b === ir && !NATIVE_GLOBAL_SET.has(pub) ? pub : names.take(pub)];
    })
  );
  const keyNames = new Map(
    ir.keys.map((key) => [key.binding.id, names.take(key.exportName ?? key.binding.name)])
  );
  const families = buildAnatomyFamilies(ir, names);
  const bodyById = new Map(bodies.map((b) => [b.id, b]));
  const windowRenderers = new Set(
    bodies.filter((b) => b.capabilities.some((c) => c.kind === 'window')).map((b) => b.id)
  );
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of bodies) {
      if (
        !windowRenderers.has(b.id) &&
        [...viewNodes(b.view)].some((n) => n.kind === 'child' && windowRenderers.has(n.component))
      ) {
        windowRenderers.add(b.id);
        changed = true;
      }
    }
  }
  const externs = emitExternImports(shared, unit.reachedExterns);
  const upgradeName = names.take('upgradeProperties');
  let hasUpgrade = false;

  /** Emits runtime host-value validation & normalization for a Proto ValueType. */
  function readHostValue(
    type: ValueType,
    raw: string,
    origin: string,
    opts?: readonly string[],
    trusted = false
  ): string {
    const qOrigin = quoteStr(origin);
    const readEnum = (v: string, choices: readonly string[], o = qOrigin) =>
      `${useValues('readEnum')}(${v}, [${choices.map(quoteStr).join(', ')}], ${o})`;
    if (opts) return readEnum(raw, opts);
    if (/^(bool|number|text|unit|tokens)$/.test(type)) {
      if (trusted && (type === 'bool' || type === 'number')) return raw;
      return `${useValues(`read${type[0]!.toUpperCase()}${type.slice(1)}`)}(${raw}, ${qOrigin})`;
    }
    const dt = lookupDataType(ir.types, type);
    if (!dt) return raw;
    if (dt.kind === 'text-list') return `${useValues('readTextList')}(${raw}, ${qOrigin})`;
    if (dt.kind === 'text-literal') return trusted ? raw : readEnum(raw, [dt.value]);
    const own = (name: string) => `${useValues('ownMember')}(o, ${quoteStr(name)}, ${qOrigin})`;
    const wrapObj = (expr: string) =>
      `((o) => ${expr})(${useValues('readObject')}(${raw}, ${qOrigin}))`;
    const readFields = (fields: readonly { name: string; type: ValueType }[]) =>
      fields.map(
        (f) => `${propKey(f.name)}: ${readHostValue(f.type, own(f.name), `${origin}.${f.name}`)}`
      );
    if (dt.kind === 'presence') {
      const kindCheck = readEnum(own('kind'), ['omitted', 'present'], quoteStr(`${origin}.kind`));
      const presentVal = readHostValue(dt.value, own('value'), `${origin}.value`);
      return wrapObj(
        `${kindCheck} === "omitted" ? ${useValues('omittedInput')} : ${useValues('presentInput')}(${presentVal})`
      );
    }
    if (dt.kind === 'record')
      return wrapObj(`Object.freeze({ ${readFields(dt.fields).join(', ')} })`);
    if (dt.kind !== 'tagged') return raw;
    const arms = dt.cases
      .map((arm) => {
        const rec = lookupDataType(ir.types, arm.payload);
        const entries = [
          `${propKey(dt.discriminant)}: ${quoteStr(arm.tag)} as const`,
          ...(rec?.kind === 'record' ? readFields(rec.fields) : []),
        ];
        return `case ${quoteStr(arm.tag)}: return Object.freeze({ ${entries.join(', ')} });`;
      })
      .join(' ');
    const discExpr = readEnum(
      own(dt.discriminant),
      dt.cases.map((c) => c.tag),
      quoteStr(`${origin}.${dt.discriminant}`)
    );
    return wrapObj(`{ switch (${discExpr}) { ${arms} } }`);
  }

  /** Emits action and CPS-lowered owned-task statements. */
  function emitExecStmts(
    ctx: TsEmitContext,
    stmts: readonly Stmt[],
    writer: CodeWriter,
    scope: NameAllocator,
    mode: ExecMode
  ): void {
    for (let i = 0; i < stmts.length; i++) {
      const stmt = stmts[i]!;
      const rest = stmts.slice(i + 1);
      if (stmt.kind === 'await' && mode.task) {
        const ext = ctx.externsById.get(stmt.extern)!;
        const raw = ctx.hooks.awaitExtern(
          ext,
          stmt.args.map((arg) => emitExpr(ctx, arg))
        );
        const cmd =
          ext.intrinsic === 'delay'
            ? `($signal) => ${raw}`
            : `($signal) => ${useSupport('owned-tasks', 'checkTaskResult')}(${raw}, ($v) => ${readHostValue(ext.binding.type, '$v', `${ctx.body.name}.${ext.binding.name}`)})`;
        const resultVar = stmt.binding ? scope.take(stmt.binding.name) : '$_';
        if (stmt.binding) ctx.localNames.set(stmt.binding.id, resultVar);
        writer.block(
          `return $task.await(${cmd}, ($inputs, $task, ${resultVar}) => {`,
          () => {
            emitExecStmts(ctx, rest, writer, scope, mode);
          },
          '});'
        );
        return;
      }
      if (stmt.kind === 'fail') {
        const span = JSON.stringify({
          file: stmt.source.file,
          start: stmt.source.start,
          end: stmt.source.end,
        });
        if (!mode.task && mode.reenter === false) {
          mode.rollback?.forEach((line) => writer.line(line));
          writer.line(
            `return { status: "failed", reason: ${quoteStr(stmt.reason)}, source: ${span} } as const;`
          );
          return;
        }
        writer.line(`throw new ${useActions('ActionFailure')}(${quoteStr(stmt.reason)}, ${span});`);
        if (mode.task && mode.tail) return;
      } else if (stmt.kind === 'return') {
        if (mode.task) {
          writer.line(
            `return $task.complete(${stmt.value ? emitExpr(ctx, stmt.value) : 'undefined'});`
          );
          if (mode.tail) return;
        } else {
          writer.line(
            `${mode.commit ? '$commit(); ' : ''}${mode.post ? '$flushPost(); ' : ''}return;`
          );
          if (mode.reenter === false) return;
        }
      } else if (stmt.kind === 'if' || stmt.kind === 'match') {
        const awaits =
          mode.task &&
          (stmt.kind === 'if'
            ? hasAwait(stmt.then) || hasAwait(stmt.else)
            : stmt.cases.some((arm) => hasAwait(arm.body)));
        const cont = awaits && rest.length ? scope.take('cont') : mode.task ? mode.cont : undefined;
        if (awaits && rest.length && mode.task) {
          const taskCtrl = useSupport('owned-tasks', 'TaskControl', true);
          writer.block(
            `const ${cont} = ($inputs: ${mode.inputsType}, $task: ${taskCtrl}<${mode.inputsType}, any>) => {`,
            () => {
              emitExecStmts(ctx, rest, writer, scope.scope(), mode);
            },
            '};'
          );
        }
        const subMode: ExecMode = mode.task ? { ...mode, cont, tail: awaits } : mode;
        if (stmt.kind === 'if') {
          const hasElse = stmt.else.length > 0 || awaits;
          writer.block(
            `if (${emitExpr(ctx, stmt.test)}) {`,
            () => {
              emitExecStmts(ctx, stmt.then, writer, scope.scope(), subMode);
            },
            hasElse ? '} else {' : '}'
          );
          if (hasElse) {
            writer.indent(() => emitExecStmts(ctx, stmt.else, writer, scope.scope(), subMode));
            writer.line('}');
          }
        } else {
          const subj =
            stmt.value.kind === 'ref' ? emitExpr(ctx, stmt.value) : scope.take('matched');
          if (stmt.value.kind !== 'ref')
            writer.line(`const ${subj} = ${emitExpr(ctx, stmt.value)};`);
          writer.block(`switch (${memberAccessExpr(subj, stmt.discriminant ?? 'kind')}) {`, () => {
            for (const arm of stmt.cases) {
              writer.block(`case ${quoteStr(arm.tag)}: {`, () => {
                const armScope = scope.scope();
                if (arm.binding) {
                  const bindVar = armScope.take(arm.binding.name);
                  ctx.localNames.set(arm.binding.id, bindVar);
                  writer.line(
                    `const ${bindVar} = ${stmt.mode === 'presence' ? `${subj}.value` : subj};`
                  );
                }
                emitExecStmts(ctx, arm.body, writer, armScope, subMode);
                if (!awaits) writer.line('break;');
              });
            }
          });
        }
        if (awaits) return;
      } else {
        emitStmt(ctx, stmt, writer, scope);
        if (
          !mode.task &&
          mode.commit &&
          stmt.kind === 'call' &&
          (!stmt.effect || stmt.effect === 'invoke') &&
          ctx.analysis.behaviors.get(stmt.fn)?.writes.size
        ) {
          writer.line('$dirty = true;');
        }
      }
    }
    if (mode.task && mode.tail) {
      writer.line(
        mode.cont ? `return ${mode.cont}($inputs, $task);` : 'return $task.complete(undefined);'
      );
    }
  }

  /** Validates custom element surface constraints (unique child parent & DOM member collisions). */
  function validateSurface(body: ComponentBody, byId: ReadonlyMap<string, Behavior>): void {
    checkRootConnections(body, 'web-components');
    if (body.view.kind !== 'slot') {
      const seenParents = new Map<string, ElementView>();
      const walk = (el: ElementView) => {
        for (const child of el.children) {
          if (child.kind === 'child') {
            if (seenParents.has(child.component) && seenParents.get(child.component) !== el) {
              reject(
                'host-lowering',
                body.source,
                `Web Components cannot compose ${JSON.stringify(child.component)} under two host elements.`,
                [body.id]
              );
            }
            seenParents.set(child.component, el);
          } else if (child.kind === 'element' || child.kind === 'svg') {
            walk(child);
          }
        }
      };
      walk(body.view);
    }
    const dom = htmlElementMembers();
    const reserved = new Set(capabilityReservedProps(body.capabilities, 'web-components'));
    const propNames = new Set(body.props.map((p) => p.name));
    const projNames = new Set(body.projections.map((p) => p.name));
    const msg =
      'HTMLElement member, lifecycle callback, or reserved property already uses this name.';
    const check = (name: string, src: ComponentBody['source'], id: string, conflict = false) => {
      if (conflict || dom.has(name) || name === 'appearance' || reserved.has(name)) {
        unsupportedHostName('web-components', name, src, msg, [id]);
      }
    };
    body.props.forEach((p) => check(p.name, p.source, p.id));
    body.projections.forEach((p) =>
      check(p.name, byId.get(p.fn)?.binding.source ?? body.source, p.fn)
    );
    body.actions.forEach((a) =>
      check(
        a.name,
        byId.get(a.fn)?.binding.source ?? body.source,
        a.fn,
        propNames.has(a.name) && !projNames.has(a.name)
      )
    );
    const nc = body.capabilities.find((c) => c.kind === 'file-picker');
    const resetCmd = nc?.meta?.reset;
    if (nc && typeof resetCmd === 'string')
      check(resetCmd, nc.source, body.id, propNames.has(resetCmd));
  }

  /** Emits one Custom Element class, supporting types, and event-map declaration merging. */
  function emitComponentBody(body: ComponentBody, out: CodeWriter): void {
    const {
      props,
      fields,
      consumes,
      provides,
      tasks,
      actions,
      projections,
      signals,
      controlled = [],
      capabilities: caps,
      behaviors,
      created,
      unmounted = [],
      connections = [],
      observers = [],
      view,
    } = body;
    const byId = new Map(behaviors.map((b) => [b.binding.id, b]));
    validateSurface(body, byId);

    const analysis = unit.bodies.get(body.id)!;
    const className = compNames.get(body.id)!;
    const pubClassName = pubCompNames.get(body.id)!;
    const isDirectExport = className === pubClassName;
    const cap = (kind: CapabilityKind) => caps.find((c) => c.kind === kind);
    const hasPres = caps.some((c) => capCategory(c.kind) === 'presentation');
    const nativeCap = caps.find((c) => capCategory(c.kind) === 'native');
    const fixedProps = props.filter((p) => p.controlMode === 'fixed-instance');
    const hasTasks = tasks.length > 0;
    const hasCreated = created.length > 0;
    const nodes = [...viewNodes(view)];
    const composes = nodes.some((n) => n.kind === 'child');
    const plainRoot =
      !hasPres &&
      !nativeCap &&
      !unmounted.length &&
      !tasks.some((t) => t.lifetime === 'view') &&
      !caps.some((c) =>
        ['focus', 'accessible', 'preferences', 'trigger', 'control-label', 'anatomy'].includes(
          c.kind
        )
      );
    const loneBtn =
      plainRoot &&
      view.kind === 'element' &&
      view.tag === 'button' &&
      connections.length === 1 &&
      connections[0]!.event === 'press.commit' &&
      !connections[0]!.response
        ? connections[0]!
        : undefined;
    const activeConns = loneBtn ? [] : connections;

    // Capability-reserved host properties (traits, preferences, material, window renderer).
    const matUpdate =
      'this.#_mat.update(this.#_t_preferenceSource, this.#_t_materialProvider); this.#_pubView(); this.#_inv();';
    const traitProps: [string, string, string?][] = [];
    if (cap('control-label'))
      traitProps.push([
        'instanceAssociations',
        useSupport('control-label', 'InstanceAssociations', true),
        'this.#_lbl.update(value);',
      ]);
    if (cap('trigger'))
      traitProps.push(['puiTriggerParent', useSupport('traits', 'TriggerRoute', true)]);
    if (cap('preferences') || cap('material')) {
      traitProps.push([
        'preferenceSource',
        useSupport('preferences', 'WebPreferenceSource', true),
        `${cap('preferences') ? 'this.#_pref.update(value); ' : ''}${cap('material') ? matUpdate : ''}`,
      ]);
    }
    if (cap('material'))
      traitProps.push([
        'materialProvider',
        useSupport('material', 'MaterialHostProvider', true),
        matUpdate,
      ]);
    if (cap('window') || windowRenderers.has(body.id)) {
      traitProps.push([
        'renderItem',
        '((key: string) => HTMLElement)',
        cap('window') ? 'this.#_rows.clear(); this.#_win.retry(); this.#_inv();' : 'this.#_inv();',
      ]);
    }

    const hasSnap = props.length > 0 || projections.length > 0 || traitProps.length > 0;
    const claims = caps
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
        return { family, role, roleSpec: family.family.roles.find((r) => r.name === role)!, subs };
      });
    const actionIds = new Set<string>([
      ...actions.map((a) => a.fn),
      ...created,
      ...unmounted,
      ...connections.map((c) => c.fn),
      ...observers.map((o) => o.fn),
      ...caps.flatMap(capabilityActionIds),
      ...nodes.flatMap((n) => (n.kind === 'element' && n.activate ? [n.activate] : [])),
    ]);
    const needsLease =
      actionIds.size > 0 ||
      signals.length > 0 ||
      hasTasks ||
      fixedProps.length > 0 ||
      analysis.observers.observers.length > 0 ||
      claims.length > 0;
    const trackRetired = !needsLease && (fields.length > 0 || projections.length > 0);

    // Allocate private field & method identifiers inside the Custom Element class.
    const priv = new NameAllocator();
    const idMap = new Map<string, string>();
    const idOf = (id: string, prefix: string) =>
      idMap.get(id) ?? (idMap.set(id, priv.take(prefix)), idMap.get(id)!);
    const provided = provides.map((p) => ({
      field: priv.take('pv'),
      key: keyNames.get(p.key)!,
      fn: p.fn,
      reads: analysis.behaviors.get(p.fn)?.reads ?? new Set<string>(),
    }));
    const pubOf = (id: string) => actions.filter((a) => a.fn === id).map((a) => a.name);
    const fnNames = new Map<string, string>();
    const helpers: Behavior[] = [];
    for (const id of actionIds) {
      const pub = pubOf(id);
      fnNames.set(
        id,
        pub.length === 1 && !unmounted.includes(id) ? `this.${pub[0]!}` : `this.#${idOf(id, 'a')}`
      );
    }
    const taskIds = new Set(tasks.map((t) => t.fn));
    for (const fn of behaviors) {
      if (
        !analysis.reachedBehaviors.has(fn.binding.id) ||
        fnNames.has(fn.binding.id) ||
        taskIds.has(fn.binding.id)
      )
        continue;
      fnNames.set(fn.binding.id, `this.#${idOf(fn.binding.id, 'm')}`);
      helpers.push(fn);
    }

    const viewReads = [
      ...projections.map((p) => p.fn),
      ...caps.flatMap((c) => c.inputs.map((i) => i.fn)),
      ...nodes.flatMap((n) =>
        n.kind === 'element'
          ? [n.style, n.disabled, n.tabIndex].filter((x): x is string => Boolean(x))
          : n.kind === 'text'
            ? [n.value]
            : n.kind === 'child'
              ? [n.key, ...n.props.map((p) => p.fn)]
              : n.kind === 'svg'
                ? n.attributes.map((a) => a.fn)
                : n.kind === 'geometry-choice'
                  ? [n.selector]
                  : []
      ),
    ];
    const fieldIds = new Set(fields.map((f) => f.binding.id));
    const rendered = new Set(
      viewReads
        .flatMap((id) => [...(analysis.behaviors.get(id)?.reads ?? [])])
        .filter((r) => fieldIds.has(r))
    );

    // HostHooks connect ts-common.ts expression/statement lowering to element private fields.
    let exec: ExecMode = { task: false, commit: false, post: false };
    const hooks: HostHooks = {
      target: 'web-components',
      readProp: (p) => memberAccessExpr('this.#_in!', p.name),
      readState: (f) => `this.#${idOf(f.binding.id, 's')}`,
      readCapture: (f) => `this.#${idOf(f.binding.id, 's')}`,
      readContext: (c) => `this.#${idOf(c.binding.id, 'c')}()`,
      writeState: (id, valueExpr) => {
        const assign = `this.#${idOf(id, 's')} = ${valueExpr}`;
        return exec.task ? assign : `(${assign}, $dirty = true)`;
      },
      emitSignal: (sig, valueExpr) => {
        const detail = sig.type === 'unit' ? 'null' : valueExpr;
        const dispatch = `this.dispatchEvent(new CustomEvent(${quoteStr(sig.name)}, { detail: ${detail}, bubbles: true, cancelable: true }))`;
        return !exec.task && exec.commit ? `($commit(), ${dispatch})` : dispatch;
      },
      startTask: (id, args) => {
        const call = `this.#_st_${idOf(id, 't')}(${args.join(', ')})`;
        return !exec.task && exec.post ? `$post.push(() => ${call})` : call;
      },
      cancelTask: (id) => {
        const call = `this.#_tasks.${idOf(id, 't')}.cancel((cb) => cb())`;
        return !exec.task && exec.post ? `$post.push(() => ${call})` : call;
      },
      anatomyPart: (famId) => `this.#${families.get(famId)!.slot}`,
      awaitExtern: (ext, args) =>
        ext.intrinsic === 'delay'
          ? `${useSupport('owned-tasks', 'ownedDelay')}(${args[0]!}, $signal)`
          : `${externs.get(ext.binding.id)!}(${[...args, '$signal'].join(', ')})`,
      callCapOp: (c, op, cArgs, isStmt) =>
        isStmt && c === 'anatomy'
          ? (() => {
              const th = anatomyThunk(op, cArgs);
              return !exec.task && exec.post ? `$post.push(${th})` : `(${th})()`;
            })()
          : c === 'focus'
            ? `this.#_foc.${op === 'focused' ? 'focused' : 'focusVisible'}`
            : c === 'preferences'
              ? `this.#_pref.get(${quoteStr(op)})`
              : 'undefined',
      renderElement: NOOP,
      renderSvg: NOOP,
      renderText: NOOP,
      renderSlot: NOOP,
      renderChild: NOOP,
    };

    const ctx = createTsEmitContext(unit, body, hooks, options);
    Object.assign(ctx, {
      names,
      imports,
      dataUsage,
      fnNames,
      needTextFold: shared.needTextFold,
      needTextContains: shared.needTextContains,
      needSameTokens: shared.needSameTokens,
    });

    const emitType = (t: ValueType) => emitTsType(ctx, t);
    const callFn = (id: string) => `${fnNames.get(id) ?? id}()`;
    const readsInputs = (id: string) => Boolean(analysis.behaviors.get(id)?.readsInputs);
    const readExpr = needsLease ? 'this.#_owner.read()' : 'this.#_read()';
    const hostPropType = (p: InputBinding) => {
      if (p.options) return p.options.map(quoteStr).join(' | ');
      const dt = lookupDataType(ir.types, p.type);
      return emitType(dt?.kind === 'presence' ? dt.value : p.type);
    };
    const projType = projections.length ? names.take(`${pubClassName}Projection`) : '';
    const inputsType = hasSnap ? names.take(`${pubClassName}Inputs`) : 'undefined';
    const checkFixed = fixedProps.length ? names.take(`checkFixed${className}`) : '';
    const appType = projections.length
      ? `((projection: ${projType}) => Partial<CSSStyleDeclaration>)`
      : '';
    const fmtParams = (fn: Behavior, sc: NameAllocator) =>
      fn.params
        .map((p) => {
          const local = sc.take(p.name);
          ctx.localNames.set(p.id, local);
          return `${local}: ${emitType(p.type)}`;
        })
        .join(', ');

    if (projections.length) {
      out.block(`export interface ${projType} {`, () => {
        projections.forEach((p) =>
          out.line(`readonly ${propKey(p.name)}: ${emitType(byId.get(p.fn)!.binding.type)};`)
        );
      });
    }
    if (hasSnap) {
      out.block(`interface ${inputsType} {`, () => {
        props.forEach((p) => out.line(`readonly ${propKey(p.name)}: ${emitType(p.type)};`));
        traitProps.forEach(([name, type]) => out.line(`readonly ${propKey(name)}?: ${type};`));
        if (projections.length) out.line(`readonly appearance?: ${appType};`);
      });
      if (fixedProps.length) {
        out.block(`function ${checkFixed}($b: ${inputsType}, $a: ${inputsType}): void {`, () => {
          for (const p of fixedProps) {
            out.line(
              `if (${memberAccessExpr('$b', p.name)}.kind !== ${memberAccessExpr('$a', p.name)}.kind) ` +
                `throw new ${useValues('HostValueError')}("the same input presence for this instance", ${quoteStr(`${body.name}.${p.name}`)});`
            );
          }
        });
      }
    }

    // Plan DOM/SVG mount, patch, and disconnect release statements.
    const decls: string[] = [];
    const build: string[] = [];
    const patch: string[] = [];
    const release: string[] = [];
    const styleRules = caps.filter((c) => c.kind === 'style-rule');
    const focusCap = cap('focus');
    const accCap = cap('accessible');
    const trigCap = cap('trigger');
    const labelCap = cap('control-label');
    const prefCap = cap('preferences');
    const matCap = cap('material');
    const matRules = caps.filter((c) => c.kind === 'material-rule');
    const prefItems = Array.isArray(prefCap?.meta?.items)
      ? (prefCap.meta.items as { key?: string }[]).map((x) => x.key ?? '').filter(Boolean)
      : [];
    const triggerBodies = new Set(
      bodies.filter((b) => b.capabilities.some((c) => c.kind === 'trigger')).map((b) => b.id)
    );
    const hasTriggerChild = nodes.some((n) => n.kind === 'child' && triggerBodies.has(n.component));
    const focusCmd =
      typeof focusCap?.meta?.command === 'string' ? focusCap.meta.command : undefined;
    const resetCmd = typeof nativeCap?.meta?.reset === 'string' ? nativeCap.meta.reset : undefined;
    const gatePres =
      view.kind !== 'slot' &&
      Boolean(capInputFn(cap('overlay'), 'open') || capInputFn(cap('presence'), 'present'));
    let slotMarkers: [string, string] | undefined;

    const retain = (name: string, type: string) => {
      decls.push(`#${name}: ${type} | undefined;`);
      release.push(`this.#${name} = undefined;`);
    };
    const setAttr = (target: string, attr: string, valExpr: string) =>
      `${target}.setAttribute(${quoteStr(attr)}, ${valExpr});`;
    const addTextMarker = (parent: string, keep = true) => {
      const name = priv.take('t');
      if (keep) retain(name, 'Text');
      build.push(
        `${keep ? `this.#${name} = ` : `const ${name} = `}document.createTextNode(""); ${parent}.append(${keep ? `this.#${name}` : name});`
      );
      return name;
    };
    const svgExpr = (shape: Geometry): string => {
      const kids = (list: readonly Geometry[]) =>
        list
          .map((c) => (c.kind === 'geometry-choice' ? `...${svgExpr(c)}` : svgExpr(c)))
          .join(', ');
      if (shape.kind === 'geometry-choice') {
        const cases = shape.cases
          .map((c) => `case ${quoteStr(c.key)}: return [${kids(c.children)}];`)
          .join(' ');
        return `(() => { switch (${callFn(shape.selector)}) { ${cases} default: return []; } })()`;
      }
      const lv = priv.take('g');
      const attrs = shape.attributes
        .map((a) => setAttr(lv, svgAttributeName(a.name), `String(${callFn(a.fn)})`))
        .join(' ');
      const append = shape.children.length ? `${lv}.append(${kids(shape.children)});` : '';
      return `(() => { const ${lv} = document.createElementNS(${SVG_NS}, ${quoteStr(shape.tag)}); ${attrs} ${append} return ${lv}; })()`;
    };

    const transparent = view.kind === 'slot';
    if (view.kind === 'slot') {
      retain('_root', 'HTMLElement');
      build.push('this.#_root = this;');
    } else {
      const visit = (node: ElementView, parent?: string) => {
        const isRoot = node === view;
        const isSvg = node.kind === 'svg';
        const loc = isRoot ? '_root' : priv.take('n');
        const ref = `this.#${loc}!`;
        const patchStart = patch.length;
        const tag =
          !isSvg && node.tag === 'native-control'
            ? (nativeCap && capabilityTag(nativeCap)) || 'input'
            : node.tag;
        build.push(
          `const ${loc} = ${isSvg ? `document.createElementNS(${SVG_NS}, ${quoteStr(node.tag)})` : `document.createElement(${quoteStr(tag)})`};`
        );
        if (!isSvg && node.tag === 'button') build.push(`${loc}.type = "button";`);
        if (isSvg)
          node.attributes.forEach((a) =>
            patch.push(setAttr(ref, svgAttributeName(a.name), `String(${callFn(a.fn)})`))
          );

        if (isRoot && styleRules.length) {
          const parts = [
            ...(!isSvg && node.style ? [`...${callFn(node.style)}`] : []),
            ...styleRules.map(
              (r) =>
                `...(${callFn(capInputFn(r, 'when')!)} ? ${callFn(capInputFn(r, 'style')!)} : [])`
            ),
          ];
          const clsExpr = `${useSupport('traits', 'mergeTwTokensV0')}([${parts.join(', ')}]).tokens.join(" ")`;
          patch.push(isSvg ? setAttr(ref, 'class', clsExpr) : `${ref}.className = ${clsExpr};`);
        } else if (!isSvg && node.style) {
          patch.push(`${ref}.className = ${callFn(node.style)}.join(" ");`);
        }

        if (!isSvg) {
          if (node.disabled)
            patch.push(`(${ref} as HTMLButtonElement).disabled = ${callFn(node.disabled)};`);
          if (node.tabIndex)
            patch.push(setAttr(ref, 'tabindex', `String(${callFn(node.tabIndex)})`));
        }
        if (isRoot && !hasTriggerChild) {
          if (focusCap && (isSvg || !node.tabIndex)) {
            const disFn = capInputFn(focusCap, 'disabled');
            if (disFn) patch.push(setAttr(ref, 'tabindex', `${callFn(disFn)} ? "-1" : "0"`));
            else if (isSvg || node.tag !== 'button') build.push(setAttr(loc, 'tabindex', '"0"'));
          }
          if (accCap) {
            if (typeof accCap.meta?.role === 'string')
              build.push(setAttr(loc, 'role', quoteStr(accCap.meta.role)));
            const nameFn = capInputFn(accCap, 'name');
            if (nameFn) patch.push(setAttr(ref, 'aria-label', callFn(nameFn)));
            for (const key of ['pressed', 'disabled']) {
              const fnId = capInputFn(accCap, key);
              if (fnId)
                patch.push(setAttr(ref, `aria-${key}`, `${callFn(fnId)} ? "true" : "false"`));
            }
            if (accCap.callback) build.push(setAttr(loc, 'data-pui-a11y-actions', '"activate"'));
          }
        }
        if (isRoot && projections.length) {
          const entries = projections.map((p) => `${propKey(p.name)}: ${callFn(p.fn)}`).join(', ');
          patch.push(
            `${ref}.removeAttribute("style"); Object.assign(${ref}.style, this.#_in!.appearance?.(Object.freeze({ ${entries} })));`
          );
        }
        if (isRoot || patch.length > patchStart || node.children.some((c) => c.kind === 'child')) {
          retain(loc, isSvg ? 'SVGElement' : 'HTMLElement');
          build.push(`this.#${loc} = ${loc};`);
        }
        if (!isSvg) {
          const activateFn =
            node.activate && (!isRoot || !trigCap)
              ? node.activate
              : isRoot
                ? loneBtn?.fn
                : undefined;
          if (activateFn) {
            const steps = [
              'if (this.#_root !== _root) return;',
              ...(composes ? [`if (!${useElements('ownsInput')}(this, $ev)) return;`] : []),
              ...(node.disabled ? [`if (${callFn(node.disabled)}) return;`] : []),
              `${useActions('observeNativeAction')}(${fnNames.get(activateFn)!}());`,
            ].join(' ');
            const bodyCode =
              node.disabled && readsInputs(node.disabled)
                ? `this.#_with(${readExpr}, () => { ${steps} });`
                : steps;
            build.push(
              `${loc}.addEventListener("click", (${composes ? '$ev' : ''}) => { ${bodyCode} });`
            );
          }
        }

        // Visit static children and collect keyed child runs for reconciliation.
        const childrenPatchStart = patch.length;
        const groups = new Map<string, string>();
        const runs: [string, string[]][] = [];
        for (let i = 0; i < node.children.length; ) {
          const ch = node.children[i]!;
          if (ch.kind === 'child') {
            const vars: string[] = [];
            while (i < node.children.length && node.children[i]!.kind === 'child') {
              const c = node.children[i++] as ChildView;
              const childCls = compNames.get(c.component)!;
              let group = groups.get(c.component);
              if (!group) {
                group = priv.take('k');
                groups.set(c.component, group);
                retain(group, `${useElements('KeyedChildren', true)}<${childCls}>`);
                build.push(
                  `this.#${group} = new ${useElements('KeyedChildren')}(() => ${useElements('createChild')}(${childCls}, ${quoteStr(childCls)}));`
                );
              }
              const childVar = priv.take('c');
              patch.push(`const ${childVar} = this.#${group}!.claim(${callFn(c.key)});`);
              if (
                trigCap &&
                bodyById.get(c.component)?.capabilities.some((k) => k.kind === 'trigger')
              ) {
                patch.push(`${childVar}.puiTriggerParent = this.#_trig;`);
              }
              if (windowRenderers.has(c.component)) {
                patch.push(`${childVar}.renderItem = this.#_t_renderItem;`);
              }
              c.props.forEach((p) =>
                patch.push(`${memberAccessExpr(childVar, p.name)} = ${callFn(p.fn)};`)
              );
              vars.push(childVar);
            }
            runs.push([i < node.children.length ? `this.#${addTextMarker(loc)}!` : 'null', vars]);
            continue;
          }
          i++;
          if (ch.kind === 'slot') {
            slotMarkers = [addTextMarker(loc, false), addTextMarker(loc, false)];
          } else if (ch.kind === 'geometry-choice') {
            const s = addTextMarker(loc);
            const e = addTextMarker(loc);
            patch.push(
              `{ const $s = ${svgExpr(ch)}, $r = document.createRange(); $r.setStartAfter(this.#${s}!); $r.setEndBefore(this.#${e}!); $r.deleteContents(); this.#${e}!.before(...$s); }`
            );
          } else if (ch.kind === 'element' || ch.kind === 'svg') {
            visit(ch, loc);
          } else {
            patch.push(`this.#${addTextMarker(loc)}!.data = ${callFn(ch.value)};`);
          }
        }
        if (isRoot && cap('window')) {
          retain('_track', 'HTMLDivElement');
          build.push(
            `const _track = document.createElement("div"); this.#_track = _track; ${loc}.append(_track);`
          );
        }
        groups.forEach((g) => patch.push(`this.#${g}!.settle();`));
        runs.forEach(([anchor, vars]) =>
          patch.push(`${useElements('placeChildren')}(${ref}, ${anchor}, [${vars.join(', ')}]);`)
        );
        if (isRoot && gatePres) {
          const oe = capInputFn(cap('overlay'), 'open')
            ? callFn(capInputFn(cap('overlay'), 'open')!)
            : '';
          const pe = capInputFn(cap('presence'), 'present')
            ? `this.#_pres.keepsContent(${callFn(capInputFn(cap('presence'), 'present')!)})`
            : '';
          const ke = oe && pe ? `(${oe} || ${pe})` : oe || pe;
          const kidPatches = patch.splice(childrenPatchStart).join(' ');
          patch.push(
            `{ const $k = ${ke}; if ($k) { if (!this.#_shown) { this.#_root!.append(this.#_park); this.#_shown = true; } ${kidPatches} } else if (this.#_shown) { this.#_park.append(...this.#_root!.childNodes); this.#_shown = false; } }`
          );
        }
        build.push(`${parent ?? 'this'}.append(${loc});`);
      };
      visit(view);
      if (slotMarkers) {
        const unslot = priv.take('u');
        retain(unslot, '(() => void)');
        build.push(
          `this.#${unslot} = ${useElements('bindContentSlot')}(this, _root, ${slotMarkers[0]}, ${slotMarkers[1]});`
        );
        release.unshift(`this.#${unslot}?.();`);
      }
      if (gatePres) {
        decls.push('#_park = document.createDocumentFragment(); #_shown = true;');
        release.push('this.#_park.replaceChildren(); this.#_shown = true;');
      }
    }

    const emitPublish = (written: readonly string[], prefix: string, updatePrev: boolean) => {
      const flags = written.map((id, idx) => {
        const sf = idOf(id, 's');
        const eq = emitEquality(
          ctx,
          ctx.fieldsById.get(id)!.binding.type,
          `${prefix}${idx}`,
          `this.#${sf}`,
          true
        );
        out.line(`const $c${idx} = !${eq};${updatePrev ? ` ${prefix}${idx} = this.#${sf};` : ''}`);
        return `$c${idx}`;
      });
      const renderedFlags = written.flatMap((id, idx) => (rendered.has(id) ? [flags[idx]!] : []));
      if (renderedFlags.length) out.line(`if (${renderedFlags.join(' || ')}) this.#_inv();`);
      if (hasPres && flags.length) out.line(`if (${flags.join(' || ')}) this.#_pubView();`);
      for (const pv of provided) {
        const hit = written.flatMap((id, idx) => (pv.reads.has(id) ? [flags[idx]!] : []));
        if (hit.length) out.line(`if (${hit.join(' || ')}) this.#${pv.field}.publish();`);
      }
    };

    const emitRollback = (
      mayFail: boolean,
      written: readonly string[],
      prefix: string,
      run: () => void
    ) => {
      if (!mayFail || !written.length) return run();
      out.block('try {', run, '} catch ($e) {');
      out.indent(() => {
        out.block(`if ($e instanceof ${useActions('ActionFailure')}) {`, () => {
          written.forEach((id, idx) => out.line(`this.#${idOf(id, 's')} = ${prefix}${idx};`));
        });
        out.line('throw $e;');
      });
      out.line('}');
    };

    const withInputs = (enabled: boolean, expr: string, run: () => void) => {
      if (!enabled) return run();
      out.block(`this.#_with(${expr}, () => {`, run, '});');
    };

    const upgradeList = [
      ...props.map((p) => p.name),
      ...traitProps.map(([name]) => name),
      ...(projections.length ? ['appearance'] : []),
    ];
    const needsBind = Boolean(
      activeConns.length ||
      unmounted.length ||
      tasks.some((t) => t.lifetime === 'view') ||
      hasPres ||
      nativeCap ||
      focusCap ||
      cap('preferences') ||
      trigCap ||
      cap('control-label') ||
      accCap?.callback ||
      claims.length
    );
    const deferDetach = Boolean(unmounted.length || focusCap || cap('preferences') || hasPres);

    // Emit the Custom Element class definition.
    out.block(`${isDirectExport ? 'export ' : ''}class ${className} extends HTMLElement {`, () => {
      if (upgradeList.length) {
        hasUpgrade = true;
        out.line(
          `constructor() { super(); ${upgradeName}(this, [${upgradeList.map(quoteStr).join(', ')}]); }`
        );
      }
      props.forEach((p) => out.line(`#${idOf(p.id, 'p')}: ${hostPropType(p)} | undefined;`));
      if (projections.length) out.line(`#_app: ${appType} | undefined;`);
      traitProps.forEach(([name, type]) => out.line(`#_t_${name}: ${type} | undefined;`));
      fields.forEach((f) => out.line(`#${idOf(f.binding.id, 's')}!: ${emitType(f.binding.type)};`));
      if (hasSnap) {
        out.line(`#_in: ${inputsType} | undefined;`);
        out.line(
          `#_with<T>(v: ${inputsType}, fn: () => T): T { const p = this.#_in; this.#_in = v; try { return fn(); } finally { this.#_in = p; } }`
        );
      }
      for (const c of consumes) {
        const cf = idOf(c.binding.id, 'c');
        const key = ir.keys.find((k) => k.binding.id === c.key)!;
        const missing = `${useSupport('context', 'missingProvider')}(${quoteStr(key.debugName)}, ${quoteStr(`${body.name}.${c.binding.name}`)})`;
        out.line(
          `#${cf}: () => ${emitType(c.binding.type)} = ${missing}; #u_${cf}: (() => void) | undefined;`
        );
        if (affectedObservers(analysis.observers, [c.binding.id]).length) {
          out.line(`#cv_${cf}: ${emitType(c.binding.type)} | undefined; #ci_${cf} = false;`);
        }
      }
      for (const c of claims) {
        out.line(
          `#${c.family.slot} = new (${useSupport('anatomy', 'PartParticipant')})<${c.family.table}, ${quoteStr(c.role)}>(${quoteStr(c.role)}, ${c.role === 'root'});`
        );
        if (c.role === 'root') {
          out.line(
            `readonly #_dom_${c.family.slot} = new ${useElements('ElementProvider')}(this, ${c.family.channel}, () => this.#${c.family.slot}.domain!);`
          );
        } else {
          out.line(`#u_${c.family.slot}: (() => void) | undefined;`);
        }
      }
      for (const pv of provided) {
        out.block(
          `readonly #${pv.field} = new ${useElements('ElementProvider')}(this, ${pv.key}, () => {`,
          () => {
            for (const c of claims)
              if (c.role !== 'root') {
                out.line(`this.#u_${c.family.slot}?.();`);
                out.line(
                  `this.#u_${c.family.slot} = ${useElements('requestContext')}(this, ${c.family.channel}, (read) => { this.#${c.family.slot}.bind(read()); });`
                );
              }
            if (fields.length) out.line('this.#_create();');
            out.line(
              hasSnap && readsInputs(pv.fn)
                ? `return this.#_with(${readExpr}, () => ${callFn(pv.fn)});`
                : `return ${callFn(pv.fn)};`
            );
          },
          '});'
        );
      }
      out.line(
        `#_stale = false; #_ver = 0;${fields.length ? ' #_created = false;' : ''}` +
          `${hasCreated ? ' #_act = false;' : ''}${trackRetired ? ' #_ret = false;' : ''}`
      );
      if (needsLease) {
        const reader = hasSnap
          ? fixedProps.length
            ? `${useValues('acceptedInputs')}(() => this.#_read(), ${checkFixed})`
            : '() => this.#_read()'
          : '() => undefined';
        out.line(
          `#_owner = this.#_newOwner(); #_newOwner() { return new ${useActions('LiveInputs')}<${inputsType}>(${reader}); }`
        );
      }
      if (hasTasks) {
        out.line('#_tasks = this.#_newTasks();');
        out.block('#_newTasks() {', () => {
          out.line('const owner = this.#_owner;');
          out.block(
            'return {',
            () => {
              for (const t of tasks) {
                const key = idOf(t.fn, 't');
                const fn = byId.get(t.fn)!;
                const facts = analysis.behaviors.get(t.fn)!;
                const written = [...facts.writes];
                const obsAff = affectedObservers(analysis.observers, written);
                const watched = [...new Set(obsAff.flatMap((o) => o.watched))];
                const groupCtor = `${useSupport('owned-tasks', 'OwnedTaskGroup')}<${inputsType}, ${emitType(fn.binding.type)}>`;
                out.block(
                  `${key}: new ${groupCtor}(${quoteStr(t.policy)}, ($enter) => ${useActions('dispatchAction')}(owner, ($inputs) => $enter(($body) => {`,
                  () => {
                    written.forEach((id, idx) =>
                      out.line(`const $b${idx} = this.#${idOf(id, 's')};`)
                    );
                    const inner = () =>
                      emitRollback(facts.mayFail, written, '$b', () => {
                        watched.forEach((wid, idx) => out.line(`const $o${idx} = ${callFn(wid)};`));
                        out.line('$body($inputs);');
                        emitPublish(written, '$b', false);
                        watched.forEach((wid, idx) => {
                          const eq = emitEquality(
                            ctx,
                            byId.get(wid)!.binding.type,
                            `$o${idx}`,
                            `$n${idx}`,
                            true
                          );
                          out.line(`const $n${idx} = ${callFn(wid)}, $oc${idx} = !${eq};`);
                        });
                        obsAff.forEach((o) => {
                          const cond = o.watched
                            .map((wid) => `$oc${watched.indexOf(wid)}`)
                            .join(' || ');
                          out.line(
                            `if (${cond}) ${useActions('observeCallback')}(${fnNames.get(o.fn)!}());`
                          );
                        });
                        out.line(`return ${useActions('finishAction')}(owner);`);
                      });
                    if (hasSnap) out.block('return this.#_with($inputs, () => {', inner, '});');
                    else inner();
                  },
                  `}))${t.lifetime === 'view' ? ', true' : ''}),`
                );
              }
            },
            '};'
          );
        });
        for (const t of tasks) {
          const fn = byId.get(t.fn)!;
          const key = idOf(t.fn, 't');
          const sc = names.scope();
          exec = { task: true, inputsType, tail: true };
          out.block(`#_st_${key}(${fmtParams(fn, sc)}): void {`, () => {
            out.block(
              `this.#_tasks.${key}.start((cb) => cb(), ($inputs, $task) => {`,
              () => {
                emitExecStmts(ctx, fn.body, out, sc, { task: true, inputsType, tail: true });
              },
              `}, ${useSupport('owned-tasks', 'observeNativeTask')});`
            );
          });
        }
      }

      // Capability support fields.
      for (const [kind, field, modSub, spec] of CAP_FIELDS) {
        if (cap(kind)) {
          const rhs =
            kind === 'preferences'
              ? `new ${useSupport(modSub, 'PreferenceObserver')}([${prefItems.map(quoteStr).join(', ')}])`
              : spec.replace(
                  /^(\+?)(\w+)/,
                  (_, isNew, sym) => (isNew ? 'new ' : '') + useSupport(modSub, sym)
                );
          out.line(`#${field} = ${rhs};`);
        }
      }
      if (nativeCap) {
        const factory =
          nativeCap.kind === 'image-view'
            ? 'createImageView'
            : nativeCap.kind === 'file-picker'
              ? 'createFilePicker'
              : 'createTextControl';
        out.line(
          `#_nat = ${useSupport('native-controls', factory)}(${nativeCap.kind === 'image-view' ? '' : 'true'});`
        );
      }
      if (hasPres) {
        const mode = cap('geometry')?.mode;
        out.line(
          `#_geo = new ${useSupport('view-geometry', 'ViewGeometry')}(${mode ? quoteStr(mode) : ''});`
        );
      }
      if (cap('window')) {
        out.line(
          `#_win = new ${useSupport('viewport', 'WindowCoordinator')}(); #_rows = new ${useSupport('viewport', 'ElementWindowRows')}();`
        );
      }
      decls.forEach((d) => out.line(d));

      // View-epoch input connections and capability attachment.
      if (needsBind) {
        const dispatch = (id: string, args: string[] = []) =>
          `${useActions('observeNativeAction')}(${fnNames.get(id)!}(${args.join(', ')}))`;
        const disabledFns = [
          ...new Set(
            [
              view.kind === 'element' ? view.disabled : undefined,
              capInputFn(accCap, 'disabled'),
            ].filter((x): x is string => Boolean(x))
          ),
        ];
        const enabledExpr = disabledFns.length
          ? `() => ${hasSnap ? `this.#_with(${readExpr}, () => !(${disabledFns.map(callFn).join(' || ')}))` : `!(${disabledFns.map(callFn).join(' || ')})`}`
          : undefined;
        const epochHelper = useElements(unmounted.length ? 'bindViewEpoch' : 'bindInputView');
        const unmountedFooter = unmounted.length
          ? `}, () => { ${useActions(unmounted.length === 1 ? 'observeCallback' : 'observeNativeActions')}(${unmounted.map((id) => `${fnNames.get(id)!}()`).join(', ')}); });`
          : '});';

        out.block(
          `#_bind = ${epochHelper}((root, signal) => {`,
          () => {
            tasks.forEach((t) => {
              if (t.lifetime === 'view')
                out.line(`this.#_tasks.${idOf(t.fn, 't')}.bindView(signal);`);
            });
            const presses = new Map<string, string[]>();
            for (const conn of activeConns) {
              const pred = conn.response ? byId.get(conn.response.when) : undefined;
              const ownFilter =
                composes && !conn.scope && !(trigCap && conn.event.startsWith('press.'));
              const needsEvent = Boolean(conn.payload || pred || ownFilter);
              const predSnaps: string[] = [];
              let predExpr = pred
                ? `${fnNames.get(pred.binding.id)!}(${pred.params.length ? 'facts' : ''})`
                : '';
              if (pred && conn.payload) {
                const predInfo = analysis.behaviors.get(pred.binding.id);
                const snapVars = new Map<string, string>();
                const snSc = names.scope();
                if (predInfo?.readsInputs && hasSnap) predSnaps.push(`const $pin = ${readExpr};`);
                for (const dep of predInfo?.reads ?? []) {
                  const v = snSc.take('snap');
                  snapVars.set(dep, v);
                  if (ctx.propsById.has(dep))
                    predSnaps.push(
                      `const ${v} = ${memberAccessExpr('$pin', ctx.propsById.get(dep)!.name)};`
                    );
                  else if (ctx.fieldsById.has(dep))
                    predSnaps.push(`const ${v} = this.#${idOf(dep, 's')};`);
                  else if (consumes.some((c) => c.binding.id === dep))
                    predSnaps.push(`const ${v} = this.#${idOf(dep, 'c')}();`);
                }
                if (snapVars.size > 0 || (predInfo?.readsInputs && hasSnap)) {
                  const pCtx: TsEmitContext = {
                    ...ctx,
                    localNames: new Map(),
                    hooks: {
                      ...hooks,
                      readProp: (p) => snapVars.get(p.id) ?? memberAccessExpr('$pin', p.name),
                      readState: (f) => snapVars.get(f.binding.id)!,
                      readCapture: (f) => snapVars.get(f.binding.id)!,
                      readContext: (c) => snapVars.get(c.binding.id)!,
                    },
                  };
                  pred.params.forEach((p) => pCtx.localNames.set(p.id, 'facts'));
                  if (
                    pred.body.length === 1 &&
                    pred.body[0]!.kind === 'return' &&
                    pred.body[0]!.value
                  ) {
                    predExpr = `(${emitExpr(pCtx, pred.body[0]!.value)})`;
                  } else {
                    const pw = new CodeWriter();
                    emitStmts(pCtx, pred.body, pw, snSc);
                    predExpr = `(() => { ${pw.toString().trim().replace(/\n\s*/g, ' ')} })()`;
                  }
                }
              }
              const parts = [
                ...(ownFilter ? [`if (!${useElements('ownsInput')}(this, sample)) return;`] : []),
                ...predSnaps,
                ...(conn.payload
                  ? [
                      `const facts = ${useElements(conn.event.startsWith('key.') ? 'keyFacts' : 'pointerFacts')}(sample as any); if (signal.aborted) return;`,
                    ]
                  : []),
                ...(pred
                  ? [
                      `if (${predExpr} && sample.cancelable) sample.preventDefault(); if (signal.aborted) return;`,
                    ]
                  : []),
                `${dispatch(conn.fn, (byId.get(conn.fn)?.params.length ?? 0) > 0 ? ['facts'] : [])};`,
              ].join(' ');
              const handler = `(${needsEvent ? 'sample' : ''}) => { ${parts} }`;
              if (conn.event.startsWith('press.')) {
                const phase = conn.event.slice(6);
                (presses.get(phase) ?? presses.set(phase, []).get(phase)!).push(handler);
              } else {
                const target = conn.scope === 'global' ? 'root.ownerDocument.defaultView?' : 'root';
                const capture =
                  conn.scope === 'global' &&
                  (conn.event === 'pointer.enter' || conn.event === 'pointer.leave');
                out.line(
                  `${target}.addEventListener(${quoteStr(conn.event.replace('.', ''))}, ${handler}, { signal${capture ? ', capture: true' : ''} });`
                );
              }
            }
            if (
              accCap?.callback &&
              !connections.some((c) => c.event === 'press.commit' && c.fn === accCap.callback)
            ) {
              (presses.get('commit') ?? presses.set('commit', []).get('commit')!).push(
                `() => { ${dispatch(accCap.callback)}; }`
              );
            }
            if (presses.size || trigCap) {
              const mapLit = `{ ${[...presses].map(([k, v]) => `${k}: [${v.join(', ')}]`).join(', ')} }`;
              out.line(
                trigCap
                  ? `this.#_trig.attach(root, signal, this.#_t_puiTriggerParent, ${!hasTriggerChild}, ${mapLit}${enabledExpr ? `, ${enabledExpr}` : ''});`
                  : `${useElements('bindPress')}(root, signal, ${mapLit}${enabledExpr ? `, ${enabledExpr}` : ''});`
              );
            }
            const publishCall = (c: CapabilityUse, args: string[]) =>
              typeof c.meta?.publish === 'string' ? `${dispatch(c.meta.publish, args)};` : '';
            if (focusCap) {
              const focDisFns = [
                ...new Set(
                  [...disabledFns, capInputFn(focusCap, 'disabled')].filter((x): x is string =>
                    Boolean(x)
                  )
                ),
              ];
              const focEnabled = focDisFns.length
                ? `() => ${hasSnap ? `this.#_with(${readExpr}, () => !(${focDisFns.map(callFn).join(' || ')}))` : `!(${focDisFns.map(callFn).join(' || ')})`}`
                : undefined;
              out.line(
                `this.#_foc.attach(root, signal, (f, v) => { ${publishCall(focusCap, ['f', 'v'])} }, ${focEnabled ?? 'undefined'}${trigCap ? ', this.#_trig' : ''});`
              );
            }
            if (prefCap) {
              out.line(
                `this.#_pref.attach(root, signal, ($v) => { ${publishCall(
                  prefCap,
                  prefItems.map((_, i) => `$v[${i}]!`)
                )} }, this.#_t_preferenceSource);`
              );
            }
            if (labelCap) {
              const isLbl = labelCap.meta?.kind === 'label',
                opts = `{ naming: ${Boolean(isLbl && labelCap.meta?.naming)}, activation: ${Boolean(isLbl && labelCap.meta?.activation)} }`;
              if (!isLbl && labelCap.callback) {
                const g = enabledExpr ? `(cur() && (${enabledExpr})())` : 'cur()';
                const st = [
                  ...(focusCap
                    ? [
                        `if (${g}) this.#_foc.focusSelf({ reason: src === "pointer" ? "pointer" : "programmatic" });`,
                      ]
                    : []),
                  `if (${g}) ${dispatch(labelCap.callback)};`,
                ];
                out.line(
                  `this.#_lbl.attach(root, signal, ${opts}, (${focusCap ? 'cur, src' : 'cur'}) => { ${st.join(' ')} }${trigCap ? ', this.#_trig' : ''});`
                );
              } else out.line(`this.#_lbl.attach(root, signal, ${opts});`);
            }
            if (nativeCap) {
              out.line(
                `this.#_nat.attach(root, signal${nativeCap.callback ? `, (f) => { ${dispatch(nativeCap.callback, ['f'])}; }` : ''});`
              );
            }
            if (hasPres) {
              const capCb = (c?: CapabilityUse) =>
                c?.callback ? `(f) => { ${dispatch(c.callback, ['f'])}; }` : 'undefined';
              const capObj = (c: CapabilityUse, ex: string[] = []) =>
                `{ ${[...c.inputs.map((i) => `${propKey(i.name)}: ${callFn(i.fn)}`), ...Object.entries(c.policies ?? {}).map(([k, v]) => `${propKey(k)}: ${quoteStr(v)}`), ...ex].join(', ')} }`;
              const ro = (c: CapabilityUse, ex: string[] = []) =>
                `() => ${hasSnap ? `this.#_with(${readExpr}, () => (${capObj(c, ex)}))` : `(${capObj(c, ex)})`}`;
              const ovOpen = capInputFn(cap('overlay'), 'open'),
                prPresent = capInputFn(cap('presence'), 'present');
              const keeps =
                ovOpen || prPresent
                  ? [
                      ovOpen ? callFn(ovOpen) : '',
                      prPresent ? `this.#_pres.keepsContent(${callFn(prPresent)})` : '',
                    ]
                      .filter(Boolean)
                      .join(' || ')
                  : 'true';
              out.line(
                `const $g = this.#_geo; $g.attach(root, signal, ${capCb(cap('geometry'))}); this.#_pubView();`
              );
              for (const c of caps) {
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
                                `${k}: () => this.#${families.get(reg.family!)!.slot}.domain?.surfacesOf(${quoteStr(reg[k]!)}) ?? []`,
                              ]
                            : []
                        )
                      : [];
                  out.line(`${useSupport('overlay', 'bridgePortal')}(root, this, signal);`);
                  out.line(
                    `this.#_ov.attach($g, root, this, signal, ${ro(c, ex)}, { ${regs.join(', ')} }, ${capCb(cap('boundary'))}, ${capCb(cap('positioning'))});`
                  );
                } else if (c.kind === 'axis') {
                  out.line(
                    `${useSupport('axis-gesture', 'bindAxis')}($g, root, signal, ${quoteStr(c.mode ?? '')}, ${ro(c)}, ${capCb(c)});`
                  );
                } else if (c.kind === 'scroll') {
                  out.line(
                    `${useSupport('viewport', 'bindScroll')}($g, root, signal, ${quoteStr(c.mode ?? '')}, ${ro(c)}, ${capCb(c)}${cap('window') ? ', true' : ''});`
                  );
                } else if (c.kind === 'window') {
                  const pa = capInputFn(cap('scroll'), 'preserveAnchor');
                  out.line(
                    `this.#_win.attach($g, root, signal, ${quoteStr(cap('scroll')?.mode ?? 'vertical')}, ${ro(c, pa ? [`preserveAnchor: ${callFn(pa)}`] : [])}, () => this.#_inv(), ${capCb(c)});`
                  );
                } else if (c.kind === 'presence') {
                  out.line(
                    `this.#_pres.attach($g, signal, ${quoteStr(c.mode ?? 'immediate')}, ${ro(c)}, () => this.#_inv(), ${capCb(c)});`
                  );
                } else if (c.kind === 'material') {
                  const matCfg = materialSlotLit(c.meta?.material ?? c.meta?.slot);
                  const cands = matRules
                    .map((r) => {
                      const wh = capInputFn(r, 'when');
                      return `${wh ? `if (${callFn(wh)}) ` : ''}$c.push(${materialCandidateLit(r.meta?.candidate)});`;
                    })
                    .join(' ');
                  const candsFn = `() => ${hasSnap ? `this.#_with(${readExpr}, () => { ` : '{ '}const $c: ${useSupport('material', 'MaterialCandidate', true)}[] = []; ${cands} return $c; }${hasSnap ? ')' : ''}`;
                  out.line(
                    `this.#_mat.attach($g, root, signal, ${matCfg}, ${candsFn}, ${capCb(c)}, this.#_t_preferenceSource, this.#_t_materialProvider);`
                  );
                }
              }
            }
            for (const c of claims) {
              const mems = [
                ...c.roleSpec.states.map((st) => {
                  const fn = byId.get(projections.find((p) => p.name === st.name)!.fn)!.binding.id;
                  const expr =
                    hasSnap && readsInputs(fn)
                      ? `this.#_with(${readExpr}, () => ${callFn(fn)})`
                      : callFn(fn);
                  return `${propKey(st.name)}: () => ${expr}`;
                }),
                ...c.roleSpec.actions.map((a) => {
                  const fn = actions.find((x) => x.name === a.name)!.fn;
                  return `${propKey(a.name)}: (${a.params.map((t, i) => `a${i}: ${emitType(t)}`).join(', ')}) => ${dispatch(
                    fn,
                    a.params.map((_, i) => `a${i}`)
                  )}`;
                }),
                ...(c.roleSpec.focusSelf ? ['focusSelf: (o) => this.#_foc.focusSelf(o)'] : []),
              ];
              const extra = [
                ...(c.subs.length
                  ? [
                      `($d) => [${c.subs
                        .map((s) => {
                          const p = byId.get(s.fn)!.params.length ? '$p' : '';
                          return `$d.subscribe(${quoteStr(s.role)}, (${p}) => { ${dispatch(s.fn, p ? [p] : [])}; })`;
                        })
                        .join(', ')}]`,
                    ]
                  : trigCap
                    ? ['undefined']
                    : []),
                ...(trigCap ? ['() => this.#_trig.surface'] : []),
              ];
              out.line(
                `this.#${c.family.slot}.attach(root, signal, { ${mems.join(', ')} }${extra.length ? `, ${extra.join(', ')}` : ''});`
              );
            }
          },
          unmountedFooter
        );
      }

      // Helper methods (derived, init, view expressions, predicates, internal action helpers).
      for (const fn of helpers) {
        const sc = names.scope();
        exec = { task: false, commit: false, post: false };
        out.block(
          `${fnNames.get(fn.binding.id)!.slice(5)}(${fmtParams(fn, sc)}): ${emitType(fn.binding.type)} {`,
          () => {
            if (fn.phase === 'action')
              emitExecStmts(ctx, fn.body, out, sc, { task: false, commit: false, post: false });
            else emitStmts(ctx, fn.body, out, sc);
          }
        );
      }

      // Property, projection, appearance, and trait accessors.
      const projMap = new Map(projections.map((p) => [p.name, p.fn]));
      const emitProjectionBody = (fnId: string) => {
        const needIn = hasSnap && readsInputs(fnId);
        if ((needsLease && !needIn) || trackRetired) {
          out.line(
            `if (${needsLease ? '!this.#_owner.active()' : 'this.#_ret'}) throw new ${useActions('DisposedInstanceError')}();`
          );
        }
        for (const c of claims)
          if (c.role !== 'root') {
            out.line(`this.#u_${c.family.slot}?.();`);
            out.line(
              `this.#u_${c.family.slot} = ${useElements('requestContext')}(this, ${c.family.channel}, (read) => { this.#${c.family.slot}.bind(read()); });`
            );
          }
        if (fields.length) out.line('this.#_create();');
        out.line(
          needIn
            ? `return this.#_with(${readExpr}, () => ${callFn(fnId)});`
            : `return ${callFn(fnId)};`
        );
      };
      for (const p of props) {
        const pf = idOf(p.id, 'p');
        const ht = `${hostPropType(p)} | undefined`;
        const shadow = projMap.get(p.name);
        if (shadow) {
          out.block(`get ${propKey(p.name)}(): ${emitType(byId.get(shadow)!.binding.type)} {`, () =>
            emitProjectionBody(shadow)
          );
          projMap.delete(p.name);
        } else {
          out.line(`get ${propKey(p.name)}(): ${ht} { return this.#${pf}; }`);
        }
        const pubNotify = provided
          .filter((pv) => pv.reads.has(p.id))
          .map((pv) => ` this.#${pv.field}.publish();`)
          .join('');
        const dyn = controlled.filter((c) => c.prop === p.id && c.local);
        const propObs = affectedObservers(analysis.observers, [p.id, ...dyn.map((d) => d.local!)]);
        if (!dyn.length && !propObs.length) {
          out.line(
            `set ${propKey(p.name)}(value: ${ht}) { this.#${pf} = value;${hasPres ? ' this.#_pubView();' : ''} this.#_inv();${pubNotify} }`
          );
        } else {
          out.block(`set ${propKey(p.name)}(value: ${ht}) {`, () => {
            out.line(
              `if (${fields.length ? '!this.#_created || ' : ''}!this.#_owner.active()) { this.#${pf} = value;${hasPres ? ' this.#_pubView();' : ''} this.#_inv();${pubNotify} return; }`
            );
            out.line('const $before = this.#_owner.read();');
            out.line(
              `this.#${pf} = value;${hasPres ? ' this.#_pubView();' : ''} this.#_inv();${pubNotify}`
            );
            out.line('const $after = this.#_owner.read();');
            out.block(
              `if (this.#_owner.active()) ${useActions('observeCallback')}(${useActions('dispatchAction')}(this.#_owner, () => {`,
              () => {
                const watched = [...new Set(propObs.flatMap((o) => o.watched))];
                if (watched.length)
                  out.line(
                    `const $prev = this.#_with($before, () => [${watched.map(callFn).join(', ')}] as const);`
                  );
                for (const pair of dyn) {
                  const lid = pair.local!,
                    sf = idOf(lid, 's'),
                    inp = memberAccessExpr('$after', p.name);
                  out.block(`if (${inp}.kind === "present") {`, () => {
                    out.line(`const $p0 = this.#${sf}; this.#${sf} = ${inp}.value;`);
                    emitPublish([lid], '$p', false);
                  });
                }
                if (watched.length) {
                  out.line(
                    `const $next = this.#_with($after, () => [${watched.map(callFn).join(', ')}] as const);`
                  );
                  watched.forEach((wid, idx) => {
                    const eq = emitEquality(
                      ctx,
                      byId.get(wid)!.binding.type,
                      `$prev[${idx}]`,
                      `$next[${idx}]`,
                      true
                    );
                    out.line(`const $ch${idx} = !${eq};`);
                  });
                  propObs.forEach((o) => {
                    const cond = o.watched.map((wid) => `$ch${watched.indexOf(wid)}`).join(' || ');
                    out.line(
                      `if (${cond}) ${useActions('observeCallback')}(${fnNames.get(o.fn)!}());`
                    );
                  });
                }
              },
              '}));'
            );
          });
        }
      }
      if (projections.length) {
        out.line(`get appearance(): ${appType} | undefined { return this.#_app; }`);
        out.line(
          `set appearance(value: ${appType} | undefined) { this.#_app = value; this.#_inv(); }`
        );
      }
      for (const [name, type, extra] of traitProps) {
        out.line(`get ${propKey(name)}(): ${type} | undefined { return this.#_t_${name}; }`);
        out.line(
          `set ${propKey(name)}(value: ${type} | undefined) { this.#_t_${name} = value;${extra ? ` ${extra}` : ''} }`
        );
      }
      for (const [name, fnId] of projMap) {
        out.block(`get ${propKey(name)}(): ${emitType(byId.get(fnId)!.binding.type)} {`, () =>
          emitProjectionBody(fnId)
        );
      }

      const stagedPures = (
        roots: readonly string[],
        stagedIds: ReadonlySet<string>,
        sc: NameAllocator,
        includeRoots = false
      ): Map<string, string> => {
        const fnMap = new Map(fnNames),
          seen = new Set<string>(),
          pures: Behavior[] = [];
        const visit = (fid: string, isRoot = true) => {
          if (seen.has(fid)) return;
          seen.add(fid);
          for (const dep of analysis.behaviors.get(fid)?.calls ?? []) {
            const b = byId.get(dep);
            if (b && (b.phase === 'pure' || b.phase === 'init')) visit(dep, false);
          }
          const b = byId.get(fid);
          if ((!isRoot || includeRoots) && b && (b.phase === 'pure' || b.phase === 'init'))
            pures.push(b);
        };
        roots.forEach((r) => visit(r, true));
        for (const pf of pures) {
          if (
            ![...(analysis.behaviors.get(pf.binding.id)?.reads ?? [])].some((r) => stagedIds.has(r))
          )
            continue;
          const prevFns = ctx.fnNames;
          ctx.fnNames = fnMap;
          const ln = sc.take(pf.binding.name);
          fnMap.set(pf.binding.id, ln);
          const lsc = sc.scope();
          try {
            out.block(
              `const ${ln} = (${fmtParams(pf, lsc)}): ${emitType(pf.binding.type)} => {`,
              () => emitStmts(ctx, pf.body, out, lsc),
              '};'
            );
          } finally {
            ctx.fnNames = prevFns;
          }
        }
        return fnMap;
      };
      // Action methods with retirement guard, synchronous argument validation, commit & rollback.
      for (const id of actionIds) {
        const fn = byId.get(id)!;
        const facts = analysis.behaviors.get(id)!;
        const pubNames = pubOf(id);
        const methodRef = fnNames.get(id)!.slice(5);
        const isPriv = methodRef.startsWith('#');
        const sc = names.scope();
        const rawParams = fn.params.map((p) => ({
          p,
          name: sc.take(p.name),
          type: emitType(p.type),
        }));
        const paramSig = rawParams.map((r) => `${r.name}: ${r.type}`).join(', ');
        const retType = useActions('ActionDispatch', true);
        const written = [...facts.writes];
        const obsAff = affectedObservers(analysis.observers, written);
        const watched = [...new Set(obsAff.flatMap((o) => o.watched))];
        const post = facts.starts.size > 0 || facts.cancels.size > 0 || facts.capOps.size > 0;
        const commit = written.length > 0;
        const hasTokenProp = props.some((p) => p.type === 'tokens');
        const reenter =
          unmounted.includes(id) ||
          facts.hasEffects ||
          obsAff.length > 0 ||
          provides.length > 0 ||
          (hasTokenProp && commit);

        out.block(
          `${isPriv ? methodRef : propKey(pubNames[0]!)}(${paramSig}): ${retType} {`,
          () => {
            out.line(`if (!this.#_owner.active()) return ${useActions('disposed')};`);
            for (const { p, name } of rawParams) {
              const valVar = sc.take(`${p.name}V`);
              ctx.localNames.set(p.id, valVar);
              out.line(
                `const ${valVar} = ${readHostValue(p.type, name, `${body.name}.${fn.binding.name}.${p.name}`, undefined, false)};`
              );
            }
            const emitBody = (inReenter: boolean) => {
              if (fields.length) out.line('this.#_create();');
              if (commit) {
                written.forEach((wid, idx) => out.line(`let $p${idx} = this.#${idOf(wid, 's')};`));
                watched.forEach((wid, idx) => out.line(`let $o${idx} = ${callFn(wid)};`));
                out.line('let $dirty = false;');
                out.block('const $commit = (): void => {', () => {
                  out.line('if (!$dirty) return; $dirty = false;');
                  emitPublish(written, '$p', true);
                  watched.forEach((wid, idx) => {
                    const eq = emitEquality(
                      ctx,
                      byId.get(wid)!.binding.type,
                      `$o${idx}`,
                      `$n${idx}`,
                      true
                    );
                    out.line(
                      `const $n${idx} = ${callFn(wid)}, $oc${idx} = !${eq}; $o${idx} = $n${idx};`
                    );
                  });
                  obsAff.forEach((o) => {
                    const cond = o.watched.map((wid) => `$oc${watched.indexOf(wid)}`).join(' || ');
                    out.line(
                      `if (${cond}) ${useActions('observeCallback')}(${fnNames.get(o.fn)!}());`
                    );
                  });
                });
              }
              if (post)
                out.line(
                  'const $post: (() => void)[] = [], $flushPost = (): void => { while ($post.length) $post.shift()!(); };'
                );
              const stage = commit && facts.hasEffects;
              const stageMap = new Map<string, string>();
              if (stage) {
                written.forEach((wid, idx) => {
                  const wv = `$w${idx}`;
                  stageMap.set(wid, wv);
                  out.line(`let ${wv} = $p${idx};`);
                });
                out.line(
                  `const $flush = (): void => { ${written.map((wid, idx) => `this.#${idOf(wid, 's')} = $w${idx};`).join(' ')} $dirty = true; };`
                );
              }
              const prevHooks = ctx.hooks,
                prevFns = ctx.fnNames;
              if (stage) {
                ctx.hooks = {
                  ...prevHooks,
                  readState: (f) => stageMap.get(f.binding.id) ?? prevHooks.readState(f),
                  readCapture: (f) => stageMap.get(f.binding.id) ?? prevHooks.readCapture(f),
                  writeState: (id, valueExpr) => `${stageMap.get(id)!} = ${valueExpr}`,
                  emitSignal: (sig, valueExpr) => {
                    const detail = sig.type === 'unit' ? 'null' : valueExpr;
                    return `(($p) => ($flush(), $commit(), this.dispatchEvent(new CustomEvent(${quoteStr(sig.name)}, { detail: $p, bubbles: true, cancelable: true }))))(${detail})`;
                  },
                };
                ctx.fnNames = stagedPures([id], new Set(stageMap.keys()), sc);
              }
              const rollback =
                !inReenter && facts.mayFail && written.length
                  ? written.map((wid, idx) => `this.#${idOf(wid, 's')} = $p${idx};`)
                  : undefined;
              exec = { task: false, commit, post, reenter: inReenter, rollback };
              const emitInner = () => {
                emitExecStmts(ctx, fn.body, out, sc, exec);
                if (stage) out.line('$flush();');
                if (commit) out.line('$commit();');
                if (post) out.line('$flushPost();');
              };
              try {
                if (inReenter) emitRollback(facts.mayFail, written, '$p', emitInner);
                else emitInner();
              } finally {
                ctx.hooks = prevHooks;
                ctx.fnNames = prevFns;
              }
            };
            if (reenter) {
              const dispatcher = useActions(
                unmounted.includes(id) ? 'dispatchViewCleanup' : 'dispatchAction'
              );
              out.block(
                `return ${dispatcher}(this.#_owner, ($inputs) => {`,
                () => {
                  withInputs(hasSnap, '$inputs', () => emitBody(true));
                },
                '});'
              );
            } else {
              out.block(
                `const $run = (${hasSnap ? `$inputs: ${inputsType}` : ''}) => {`,
                () => {
                  if (hasSnap)
                    out.block('return this.#_with($inputs, () => {', () => emitBody(false), '});');
                  else emitBody(false);
                },
                '};'
              );
              const defer = useActions('deferAction'),
                comm = useActions('committed');
              out.line(`if (${defer}) return ${defer}(this.#_owner, $run);`);
              out.line(`return $run(${hasSnap ? 'this.#_owner.read()' : ''}) ?? ${comm};`);
            }
          }
        );
        if (isPriv) {
          const callArgs = rawParams.map((r) => r.name).join(', ');
          for (const name of pubNames) {
            out.line(
              `${propKey(name)}(${paramSig}): ${retType} { return this.${methodRef}(${callArgs}); }`
            );
          }
        }
      }

      if (focusCmd) {
        out.line(
          `${propKey(focusCmd)}(options?: ${useSupport('traits', 'FocusRequestOptions', true)}): void { this.#_foc.focusSelf(options); }`
        );
      }
      if (resetCmd) {
        out.line(`${propKey(resetCmd)}(): void { this.#_nat.reset(); }`);
      }

      // Host input snapshot reader and lazy field initializer.
      if (hasSnap) {
        out.block(`#_read(): ${inputsType} {`, () => {
          out.block(
            'return {',
            () => {
              for (const p of props) {
                const dt = lookupDataType(ir.types, p.type);
                const raw = `this.#${idOf(p.id, 'p')}`;
                const origin = `${body.name}.${p.name}`;
                const val = readHostValue(
                  dt?.kind === 'presence' ? dt.value : p.type,
                  raw,
                  origin,
                  p.options,
                  options.trustedHostTypes === true
                );
                const omit =
                  dt?.kind === 'presence'
                    ? useValues('omittedInput')
                    : p.default !== undefined
                      ? emitLiteral(p.default)
                      : `${useValues('missingInput')}(${quoteStr(origin)})`;
                const present =
                  dt?.kind === 'presence' ? `${useValues('presentInput')}(${val})` : val;
                out.line(`${propKey(p.name)}: ${raw} === undefined ? ${omit} : ${present},`);
              }
              traitProps.forEach(([name]) => out.line(`${propKey(name)}: this.#_t_${name},`));
              if (projections.length) {
                const appVal = options.trustedHostTypes
                  ? 'this.#_app'
                  : `${useValues('readCallback')}(this.#_app, ${quoteStr(`${body.name}.appearance`)})`;
                out.line(`appearance: ${appVal},`);
              }
            },
            '};'
          );
        });
      }

      const readsInit = fields.some((f) => readsInputs(f.init));
      const readsRender =
        hasSnap && (projections.length > 0 || hasPres || viewReads.some(readsInputs));
      if (fields.length) {
        out.block('#_create(): void {', () => {
          out.line('if (this.#_created) return;');
          withInputs(hasSnap && readsInit, readExpr, () => {
            fields.forEach((f) =>
              out.line(`this.#${idOf(f.binding.id, 's')} = ${callFn(f.init)};`)
            );
            out.line('this.#_created = true;');
          });
        });
      }

      // Move-safe Custom Element lifecycle callbacks and render scheduler.
      const renderCall = hasPres ? 'this.#_inv();' : 'this.#_render();';
      out.block('connectedCallback(): void {', () => {
        out.line('if (!this.isConnected) return;');
        if (needsLease || trackRetired) {
          out.block(`if (${needsLease ? '!this.#_owner.active()' : 'this.#_ret'}) {`, () => {
            out.line(needsLease ? 'this.#_owner = this.#_newOwner();' : 'this.#_ret = false;');
            if (fields.length) out.line('this.#_created = false;');
            if (hasTasks) out.line('this.#_tasks = this.#_newTasks();');
            if (hasCreated) out.line('this.#_act = false;');
          });
        }
        for (const c of consumes) {
          const cf = idOf(c.binding.id, 'c');
          const key = ir.keys.find((k) => k.binding.id === c.key)!;
          const pubNotify = provided
            .filter((pv) => pv.reads.has(c.binding.id))
            .map((pv) => ` this.#${pv.field}.publish();`)
            .join('');
          const ctxObs = affectedObservers(analysis.observers, [c.binding.id]);
          out.line(`this.#u_${cf}?.();`);
          if (ctxObs.length) out.line(`this.#ci_${cf} = false;`);
          out.block(
            `this.#u_${cf} = ${useElements('requestContext')}(this, ${keyNames.get(c.key)!}, (read) => {`,
            () => {
              if (!ctxObs.length) {
                out.line(
                  `this.#${cf} = read;${hasPres ? ' this.#_pubView();' : ''} this.#_inv();${pubNotify}`
                );
                return;
              }
              const cWatched = [...new Set(ctxObs.flatMap((o) => o.watched))];
              const cSc = names.scope();
              out.line(`const $init = this.#ci_${cf}; this.#ci_${cf} = true;`);
              out.line(`const $pv = this.#cv_${cf}; this.#cv_${cf} = read();`);
              out.line(
                `this.#${cf} = read;${hasPres ? ' this.#_pubView();' : ''} this.#_inv();${pubNotify}`
              );
              out.block(
                `if ($init && this.#_owner.active()) ${useActions('observeCallback')}(${useActions('dispatchAction')}(this.#_owner, () => {`,
                () => {
                  const runObsEval = (fnExpr: string, outVar: string) => {
                    const prevH = ctx.hooks;
                    ctx.hooks = {
                      ...prevH,
                      readContext: (rc) =>
                        rc.binding.id === c.binding.id ? fnExpr : prevH.readContext(rc),
                    };
                    try {
                      const fMap = stagedPures(cWatched, new Set([c.binding.id]), cSc, true);
                      const callSt = (wid: string) => `${fMap.get(wid) ?? fnNames.get(wid)!}()`;
                      const vec = `[${cWatched.map(callSt).join(', ')}] as const`;
                      out.line(
                        `const ${outVar} = ${hasSnap ? `this.#_with(this.#_owner.read(), () => ${vec})` : vec};`
                      );
                    } finally {
                      ctx.hooks = prevH;
                    }
                  };
                  runObsEval('$pv!', '$prev');
                  runObsEval('read()', '$next');
                  cWatched.forEach((wid, idx) => {
                    const eq = emitEquality(
                      ctx,
                      byId.get(wid)!.binding.type,
                      `$prev[${idx}]`,
                      `$next[${idx}]`,
                      true
                    );
                    out.line(`const $ch${idx} = !${eq};`);
                  });
                  ctxObs.forEach((o) => {
                    const cond = o.watched.map((wid) => `$ch${cWatched.indexOf(wid)}`).join(' || ');
                    out.line(
                      `if (${cond}) ${useActions('observeCallback')}(${fnNames.get(o.fn)!}());`
                    );
                  });
                },
                '}));'
              );
            },
            '});'
          );
          out.line(
            `if (this.#u_${cf} === undefined) this.#${cf} = ${useSupport('context', 'missingProvider')}(${quoteStr(key.debugName)}, ${quoteStr(`${body.name}.${c.binding.name}`)});`
          );
        }
        for (const c of claims)
          if (c.role !== 'root') {
            out.line(`this.#u_${c.family.slot}?.();`);
            out.line(
              `this.#u_${c.family.slot} = ${useElements('requestContext')}(this, ${c.family.channel}, (read) => { this.#${c.family.slot}.bind(read()); });`
            );
          }
        if (fields.length) out.line('this.#_create();');
        out.block(
          'if (!this.#_root) {',
          () => {
            if (fixedProps.length && !readsInit && !readsRender) out.line(`${readExpr};`);
            build.forEach((line) => out.line(line));
            out.line(renderCall);
          },
          `} else if (!(${hasCreated ? 'this.#_stale && this.#_act' : 'this.#_stale'})) {`
        );
        out.indent(() => out.line(renderCall));
        out.line('}');
        if (needsBind) out.line('this.#_bind(this.#_root!);');
        if (hasCreated) {
          out.block('if (!this.#_act && this.isConnected) {', () => {
            out.line('this.#_act = true;');
            created.forEach((id) =>
              out.line(`${useActions('observeNativeAction')}(${fnNames.get(id)!}());`)
            );
          });
        }
      });

      const unsubAll = [
        ...consumes.map((c) => `this.#u_${idOf(c.binding.id, 'c')}?.();`),
        ...claims.filter((c) => c.role !== 'root').map((c) => `this.#u_${c.family.slot}?.();`),
      ].join(' ');
      out.block('disconnectedCallback(): void {', () => {
        if (needsBind && !deferDetach) out.line('this.#_bind(null);');
        out.line(`if (!this.#_root) { ${unsubAll} return; }`);
        out.line('const v = ++this.#_ver;');
        out.block(
          'queueMicrotask(() => {',
          () => {
            out.line('if (v !== this.#_ver || this.isConnected) return;');
            if (needsBind && deferDetach)
              out.line('this.#_bind(null); if (this.isConnected) return;');
            if (hasTasks) out.line('const $t = this.#_tasks;');
            if (needsLease) out.line('this.#_owner.release();');
            else if (trackRetired) out.line('this.#_ret = true;');
            if (consumes.length || claims.some((c) => c.role !== 'root')) {
              out.line(
                `${unsubAll} ${consumes.map((c) => `this.#u_${idOf(c.binding.id, 'c')} = undefined;`).join(' ')} ${claims
                  .filter((c) => c.role !== 'root')
                  .map(
                    (c) =>
                      `this.#u_${c.family.slot} = undefined; this.#${c.family.slot}.bind(undefined);`
                  )
                  .join(' ')}`
              );
            }
            if (!transparent) out.line('const root = this.#_root;');
            if (cap('window')) out.line('this.#_rows.clear();');
            release.forEach((line) => out.line(line));
            out.line('this.#_stale = false;');
            if (!transparent) out.line('root?.remove();');
            // Dispose tasks last so abort callbacks that reconnect synchronously see retired state.
            if (hasTasks) tasks.forEach((t) => out.line(`$t.${idOf(t.fn, 't')}.dispose();`));
          },
          '});'
        );
      });

      out.line(
        '#_inv(): void { if (this.#_stale || !this.#_root) return; this.#_stale = true; const r = this.#_root; queueMicrotask(() => { if (r === this.#_root) { this.#_stale = false; this.#_render(); } }); }'
      );
      const presInputs = () => {
        const g = cap('geometry');
        const ordered = g
          ? ['revision', 'request'].flatMap((n) => g.inputs.filter((i) => i.name === n))
          : caps.filter((c) => capCategory(c.kind) === 'presentation').flatMap((c) => c.inputs);
        const vals = ordered.map((i) => callFn(i.fn));
        if (!g && matCap) {
          for (const r of matRules) {
            const w = capInputFn(r, 'when');
            if (w) vals.push(callFn(w));
          }
          const clsExpr =
            view.kind === 'element'
              ? styleRules.length
                ? `${useSupport('traits', 'mergeTwTokensV0')}([${[...(view.style ? [`...${callFn(view.style)}`] : []), ...styleRules.map((r) => `...(${callFn(capInputFn(r, 'when')!)} ? ${callFn(capInputFn(r, 'style')!)} : [])`)].join(', ')}]).tokens.join(" ")`
                : view.style
                  ? `${callFn(view.style)}.join(" ")`
                  : undefined
              : undefined;
          if (clsExpr) vals.push(clsExpr);
          vals.push('this.#_t_preferenceSource', 'this.#_t_materialProvider');
        }
        return vals;
      };
      if (hasPres) {
        out.block('#_pubView(): void {', () => {
          out.line('if (!this.#_root) return;');
          withInputs(hasSnap, readExpr, () => {
            out.line(
              `this.#_geo.${cap('geometry') ? 'publish' : 'publishInputs'}(${presInputs().join(', ')});`
            );
          });
        });
      }
      out.block('#_render(): void {', () => {
        withInputs(readsRender, readExpr, () => {
          if (hasPres) {
            const ins = presInputs();
            out.line(
              `const $rev = ${cap('geometry') ? (ins[0] ?? '0') : `this.#_geo.revisionFor(${ins.join(', ')})`};`
            );
          }
          patch.forEach((line) => out.line(line));
          if (nativeCap) {
            const entries = nativeCap.inputs
              .map((i) => `${propKey(i.name)}: ${callFn(i.fn)}`)
              .join(', ');
            out.line(`this.#_nat.update({ ${entries} });`);
          }
          if (hasPres) {
            if (cap('window')) {
              out.line(
                'const $wr = this.#_win.request; this.#_rows.render(this.#_track!, this.#_win, this.#_t_renderItem);'
              );
              if (cap('overlay')) out.line('this.#_ov.project();');
              out.line('this.#_geo.commit($rev);');
              out.line('this.#_win.commitDOM($wr, Boolean(this.#_t_renderItem));');
            } else {
              if (cap('overlay')) out.line('this.#_ov.project();');
              out.line('this.#_geo.commit($rev);');
            }
          }
        });
      });
    });

    // Typed CustomEvent declaration merging for component signals.
    if (signals.length) {
      const eventMap = names.take(`${className}Events`);
      const eventKey = names.take(`${className}Key`);
      const eventType = `(K extends keyof ${eventMap} ? ${eventMap}[K] : never) | (K extends keyof globalThis.HTMLElementEventMap ? globalThis.HTMLElementEventMap[K] : never)`;
      out.block(`interface ${eventMap} {`, () => {
        signals.forEach((s) => {
          out.line(
            `readonly ${propKey(s.name)}: globalThis.CustomEvent<${s.type === 'unit' ? 'null' : emitType(s.type)}>;`
          );
        });
      });
      out.line(`type ${eventKey} = keyof ${eventMap} | keyof globalThis.HTMLElementEventMap;`);
      out.block(`${isDirectExport ? 'export ' : ''}interface ${className} {`, () => {
        for (const [verb, optType] of [
          ['add', 'AddEventListenerOptions'],
          ['remove', 'EventListenerOptions'],
        ]) {
          out.line(
            `${verb}EventListener<K extends ${eventKey}>(type: K, listener: ((this: ${className}, event: ${eventType}) => void) | { readonly handleEvent: (event: ${eventType}) => void } | null, options?: boolean | globalThis.${optType}): void;`
          );
          out.line(
            `${verb}EventListener<K extends string>(type: K extends ${eventKey} ? never : K, listener: globalThis.EventListenerOrEventListenerObject | null, options?: boolean | globalThis.${optType}): void;`
          );
          out.line(
            `${verb}EventListener(type: string, listener: globalThis.EventListener | { readonly handleEvent: (event: globalThis.Event) => void } | null, options?: boolean | globalThis.${optType}): void;`
          );
        }
      });
    }
    if (!isDirectExport) out.line(`export { ${className} as ${pubClassName} };`);

    shared.needTextFold ||= ctx.needTextFold;
    shared.needTextContains ||= ctx.needTextContains;
    shared.needSameTokens ||= ctx.needSameTokens;
  }

  const bodyOut = new CodeWriter();
  for (const item of unit.reachedExterns) {
    if (item.extern.intrinsic) continue;
    const nm = item.extern.binding.name;
    bodyOut.line(
      `export type ${nm[0]!.toUpperCase()}${nm.slice(1)}Result = ${emitTsType(shared, item.extern.binding.type)};`
    );
  }
  for (const key of ir.keys) {
    const loc = keyNames.get(key.binding.id)!;
    const decl = `${key.exportName === loc ? 'export ' : ''}const ${loc} = ${useElements('createElementContext')}<${emitTsType(shared, key.binding.type)}>(${quoteStr(key.debugName)});`;
    bodyOut.line(decl);
    if (key.exportName && key.exportName !== loc)
      bodyOut.line(`export { ${loc} as ${key.exportName} };`);
  }
  if (ir.keys.length) bodyOut.blank();
  emitAnatomyInterfaces(
    families,
    (t) => emitTsType(shared, t),
    useSupport('traits', 'FocusRequestOptions', true),
    bodyOut
  );
  for (const { table, channel, family } of families.values()) {
    bodyOut.line(
      `const ${channel} = ${useElements('createElementContext')}<${useSupport('anatomy', 'PartDomain', true)}<${table}>>(${quoteStr(family.debugName)});`
    );
  }
  if (families.size) bodyOut.blank();
  for (const body of bodies) {
    emitComponentBody(body, bodyOut);
    bodyOut.blank();
  }

  // Propagate transitive eq/same/sameTokens dependencies before emitDataDecls emits helpers.
  for (let changed = true; changed; ) {
    changed = false;
    ir.types.forEach((dt, idx) => {
      const usage = dataUsage.get(`data:${idx}`)!;
      if (!usage.eq && !usage.same) return;
      const markType = (vt: ValueType) => {
        if (vt === 'tokens') {
          if (!shared.needSameTokens) {
            shared.needSameTokens = true;
            changed = true;
          }
          return;
        }
        const inner = lookupDataType(ir.types, vt);
        if (!inner || inner.kind === 'text-literal') return;
        if (inner.kind === 'text-list') {
          if (!shared.needSameTokens) {
            shared.needSameTokens = true;
            changed = true;
          }
          return;
        }
        const innerUsage = dataUsage.get(vt as DataRef);
        if (!innerUsage) return;
        if (!innerUsage.used) {
          innerUsage.used = true;
          changed = true;
        }
        if (usage.eq && !innerUsage.eq) {
          innerUsage.eq = true;
          changed = true;
        }
        if (usage.same && !innerUsage.same) {
          innerUsage.same = true;
          changed = true;
        }
      };
      if (dt.kind === 'presence') markType(dt.value);
      else if (dt.kind === 'record') dt.fields.forEach((f) => markType(f.type));
      else if (dt.kind === 'tagged') {
        for (const arm of dt.cases) {
          markType(arm.payload);
          const rec = lookupDataType(ir.types, arm.payload);
          if (rec?.kind === 'record') rec.fields.forEach((f) => markType(f.type));
        }
      }
    });
  }

  const out = new CodeWriter();
  imports.emit(out);
  out.blank();
  emitPartAliases(ir, dataUsage, families, out);
  emitDataDecls(shared, out);
  if (hasUpgrade) {
    out.block(`function ${upgradeName}(host: object, props: readonly string[]): void {`, () => {
      out.block('for (const name of props) {', () => {
        out.line('const desc = Object.getOwnPropertyDescriptor(host, name);');
        out.block('if (desc?.configurable && "value" in desc) {', () => {
          out.line('Reflect.deleteProperty(host, name);');
          out.line('(host as Record<string, unknown>)[name] = desc.value;');
        });
      });
    });
  }
  out.blank();
  out.raw(bodyOut.toString().trimEnd());
  return out.toString();
}
