/**
 * Web Components (Custom Elements) emitter over Structured HIR v6.
 * Emits standalone HTMLElement classes directly via CodeWriter + ts-common.ts
 * with pay-only-for-what-you-use runtime glue.
 */
import ts from 'typescript';
import { capabilityReservedProps, capabilityTag, svgAttributeName } from '../capabilities.ts';
import {
  capabilityActionIds,
  capabilityOf,
  lookupDataType,
  viewNodes,
  type Behavior,
  type CapabilityKind,
  type CapabilityUse,
  type ChildView,
  type ComponentBody,
  type ComponentIR,
  type ElementView,
  type Geometry,
  type InputBinding,
  type ValueType,
} from '../ir.ts';
import { affectedObservers, analyzeComponent, propPublication } from '../middle.ts';
import { reject, unsupportedHostName } from '../targets/validate.ts';
import { CodeWriter, NameAllocator, memberAccessExpr, propKey, quoteStr } from './code-writer.ts';
import {
  actionCompletion,
  anatomyThunk,
  buildAnatomyFamilies,
  capInputFn,
  capObjLiteral,
  checkRootConnections,
  collectAnatomyClaims,
  collectPresViewVals,
  collectWindowRenderers,
  bodyTsContext,
  createTsEmitContext,
  emitAnatomyClaimAttachments,
  emitAnatomyInterfaces,
  emitDataDecls,
  emitDispatchShell,
  emitDomEventConnection,
  emitEquality,
  emitEffectCallback,
  emitExpr,
  emitExternImports,
  emitPartAliases,
  emitPresentationAttachments,
  emitProjectionInterface,
  emitReadValue,
  emitStmt,
  emitStmtList,
  emitStmts,
  emitTaskCommitSelection,
  emitTaskPublication,
  emitTextOptions,
  emitTraitAttachments,
  emitTsType,
  inlinePredicateExpr,
  mergeStyleRulesExpr,
  observeDiff,
  overlayKeepsExpr,
  propPresence,
  rootA11yEntries,
  spanLit,
  bodyFacts,
  fieldsReadBy,
  triggerBodyIds,
  viewReadFns,
  type HostHooks,
  type StmtOps,
  type TsEmitOptions,
} from './ts-common.ts';

const SUPPORT = '@proto.ui/compiler/support/';
const SVG_NS = '"http://www.w3.org/2000/svg"';
const NOOP = () => '';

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
  const windowRenderers = collectWindowRenderers(bodies);
  const externs = emitExternImports(shared, unit.reachedExterns);
  const upgradeName = names.take('upgradeProperties');
  let hasUpgrade = false;

  const readHostValue = (
    type: ValueType,
    raw: string,
    origin: string,
    opts?: readonly string[],
    trusted = false
  ) => emitReadValue(shared, type, raw, quoteStr(origin), opts, trusted);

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
    if (nc && resetCmd !== undefined) check(resetCmd, nc.source, body.id, propNames.has(resetCmd));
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
    const cap = <K extends CapabilityKind>(kind: K) => capabilityOf(caps, kind);
    const triggerBodies = triggerBodyIds(bodies);
    const {
      hasPres,
      nativeCap,
      loneBtn,
      conns: activeConns,
      focusCmd,
      resetCmd,
      composesTrigger: hasTriggerChild,
    } = bodyFacts(body, triggerBodies);
    const fixedProps = props.filter((p) => p.controlMode === 'fixed-instance');
    const hasTasks = tasks.length > 0;
    const hasCreated = created.length > 0;
    const nodes = [...viewNodes(view)];
    const composes = nodes.some((n) => n.kind === 'child');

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

    const hasSnap =
      props.length > 0 ||
      projections.length > 0 ||
      traitProps.length > 0 ||
      provides.some((projection) => analysis.behaviors.get(projection.fn)?.readsInputs);
    const claims = collectAnatomyClaims(body, families, (family) => `#u_${family.slot}`);
    const emitClaimRebind = () => {
      for (const c of claims)
        if (c.role !== 'root') {
          out.line(`this.#u_${c.family.slot}?.();`);
          out.line(
            `this.#u_${c.family.slot} = ${useElements('requestContext')}(this, ${c.family.channel}, (read) => { this.#${c.family.slot}.bind(read()); });`
          );
        }
    };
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
      !analysis.localOnly &&
      (actionIds.size > 0 ||
        signals.length > 0 ||
        hasTasks ||
        fixedProps.length > 0 ||
        analysis.observers.observers.length > 0 ||
        claims.length > 0);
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

    const viewReads = viewReadFns(body, false);
    const rendered = fieldsReadBy(body, analysis, viewReads);

    // HostHooks connect ts-common.ts expression/statement lowering to element private fields.
    const hooks: HostHooks = {
      target: 'web-components',
      readProp: (p) => memberAccessExpr('this.#_in!', p.name),
      readState: (f) => `this.#${idOf(f.binding.id, 's')}`,
      readCapture: (f) => `this.#${idOf(f.binding.id, 's')}`,
      readContext: (c) => `this.#${idOf(c.binding.id, 'c')}()`,
      writeState: (id, valueExpr) => {
        const assign = `this.#${idOf(id, 's')} = ${valueExpr}`;
        return assign;
      },
      emitSignal: (sig, valueExpr) => {
        const detail = sig.type === 'unit' ? 'null' : valueExpr;
        const dispatch = `this.dispatchEvent(new CustomEvent(${quoteStr(sig.name)}, { detail: ${detail}, bubbles: true, cancelable: true }))`;
        return dispatch;
      },
      startTask: (id, args) => {
        const call = `this.#_st_${idOf(id, 't')}(${args.join(', ')})`;
        return call;
      },
      cancelTask: (id) => {
        const call = `this.#_tasks.${idOf(id, 't')}.cancel((cb) => cb())`;
        return call;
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
              return `(${th})()`;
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

    const ctx = Object.assign(bodyTsContext(shared, body), { hooks, fnNames });

    const emitType = (t: ValueType) => emitTsType(ctx, t);
    const callFn = (id: string) => `${fnNames.get(id) ?? id}()`;
    const obsFire = (fn: string) => `${useActions('observeCallback')}(${fnNames.get(fn)!}())`;
    /** Observer diffing on `$o`/`$oc`/`$n` temporaries. */
    const obsDiff = (obs: ReturnType<typeof affectedObservers>, roll?: boolean) =>
      observeDiff(out, ctx, byId, obs, {
        name: (c, _, i) => `$o${c ? 'c' : ''}${i}`,
        next: (i) => `$n${i}`,
        read: callFn,
        fire: obsFire,
        roll,
      });
    /** Observer diffing on the `$prev`/`$next` value tuples the caller printed. */
    const tupleDiff = (obs: ReturnType<typeof affectedObservers>) =>
      observeDiff(out, ctx, byId, obs, {
        name: (c, _, i) => (c ? `$ch${i}` : `$prev[${i}]`),
        read: (_, __, i) => `$next[${i}]`,
        fire: obsFire,
        held: true,
      })();
    const readsInputs = (id: string) => Boolean(analysis.behaviors.get(id)?.readsInputs);
    const readExpr = needsLease ? 'this.#_owner.read()' : 'this.#_read()';
    const withIn = (e: string, use = hasSnap) => (use ? `this.#_with(${readExpr}, () => ${e})` : e);
    const hostPropType = (p: InputBinding) => {
      if (p.options) return emitTextOptions(p.options);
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

    emitProjectionInterface(out, true, projType, body, (fn) =>
      emitType(byId.get(fn)!.binding.type)
    );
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
    const prefItems = prefCap?.meta?.items?.map((item) => item.key) ?? [];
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
        `${keep ? `this.#${name} = ` : `const ${name} = `}this.ownerDocument.createTextNode(""); ${parent}.append(${keep ? `this.#${name}` : name});`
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
      return `(() => { const ${lv} = this.ownerDocument.createElementNS(${SVG_NS}, ${quoteStr(shape.tag)}); ${attrs} ${append} return ${lv}; })()`;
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
        const tag = !isSvg && node.tag === 'native-control' ? capabilityTag(nativeCap!) : node.tag;
        build.push(
          `const ${loc} = this.ownerDocument.${isSvg ? `createElementNS(${SVG_NS}, ${quoteStr(node.tag)})` : `createElement(${quoteStr(tag)})`};`
        );
        if (!isSvg && node.tag === 'button') build.push(`${loc}.type = "button";`);
        if (isSvg)
          node.attributes.forEach((a) =>
            patch.push(setAttr(ref, svgAttributeName(a.name), `String(${callFn(a.fn)})`))
          );

        if (isRoot && styleRules.length) {
          const clsExpr = `${mergeStyleRulesExpr(
            () => useSupport('traits', 'mergeTwTokensV0'),
            !isSvg && node.style ? callFn(node.style) : undefined,
            styleRules,
            callFn
          )!}.join(" ")`;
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
          for (const { name, value, dynamic } of rootA11yEntries(accCap, callFn))
            (dynamic ? patch : build).push(setAttr(dynamic ? ref : loc, name, value));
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
              analysis.localOnly
                ? `${fnNames.get(activateFn)!}();`
                : `${useActions('observeNativeAction')}(${fnNames.get(activateFn)!}());`,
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
              `{ const $s = ${svgExpr(ch)}, $r = this.ownerDocument.createRange(); $r.setStartAfter(this.#${s}!); $r.setEndBefore(this.#${e}!); $r.deleteContents(); this.#${e}!.before(...$s); }`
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
            `const _track = this.ownerDocument.createElement("div"); this.#_track = _track; ${loc}.append(_track);`
          );
        }
        groups.forEach((g) => patch.push(`this.#${g}!.settle();`));
        runs.forEach(([anchor, vars]) =>
          patch.push(`${useElements('placeChildren')}(${ref}, ${anchor}, [${vars.join(', ')}]);`)
        );
        if (isRoot && gatePres) {
          const ke = overlayKeepsExpr(cap('overlay'), cap('presence'), 'this.#_pres', callFn);
          const kidPatches = patch.splice(childrenPatchStart).join(' ');
          patch.push(
            `{ const $k = ${ke}; if ($k) { if (!this.#_shown) { this.#_root!.append(this.#_park!); this.#_shown = true; } ${kidPatches} } else if (this.#_shown) { this.#_park!.append(...this.#_root!.childNodes); this.#_shown = false; } }`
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
        release.push('this.#_park?.replaceChildren();');
        retain('_park', 'DocumentFragment');
        decls.push('#_shown = true;');
        build.unshift('this.#_park = this.ownerDocument.createDocumentFragment();');
        release.push('this.#_shown = true;');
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
    const taskViewTypes = new Map(
      tasks.map((task) => [task.fn, names.take(`${className}TaskView`)])
    );
    for (const task of tasks) {
      const facts = analysis.behaviors.get(task.fn)!;
      const members = [...facts.writes].map(
        (field) =>
          `${propKey(idOf(field, 's'))}: ${emitType(ctx.fieldsById.get(field)!.binding.type)}`
      );
      if (facts.execution.effects)
        members.push(`$deliver?: () => ${useActions('ActionResult', true)}`);
      if (facts.task!.publications.length > 1) members.push('$publication?: number');
      out.line(`interface ${taskViewTypes.get(task.fn)!} { ${members.join('; ')} }`);
    }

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
            emitClaimRebind();
            if (fields.length) out.line('this.#_create();');
            out.line(`return ${withIn(callFn(pv.fn), hasSnap && readsInputs(pv.fn))};`);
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
                const groupCtor = `${useSupport('owned-tasks', 'OwnedTaskGroup')}<${taskViewTypes.get(t.fn)!}, ${emitType(fn.binding.type)}>`;
                out.block(
                  `${key}: new ${groupCtor}(${quoteStr(t.policy)}, ($enter) => ${useActions('dispatchAction')}(owner, ($inputs) => $enter(($body) => {`,
                  () => {
                    const inner = () => {
                      out.line(
                        `const $view: ${taskViewTypes.get(t.fn)!} = { ${written.map((field) => `${propKey(idOf(field, 's'))}: this.#${idOf(field, 's')}`).join(', ')} };`
                      );
                      out.line('$body($view);');
                      emitTaskPublication(out, facts.task!, '$view', (published) => {
                        const notify = obsDiff(affectedObservers(analysis.observers, published));
                        published.forEach((field, index) =>
                          out.line(`const $before${index} = this.#${idOf(field, 's')};`)
                        );
                        for (const field of published)
                          out.line(
                            `this.#${idOf(field, 's')} = ${memberAccessExpr('$view', idOf(field, 's'))};`
                          );
                        emitPublish(published, '$before', false);
                        notify();
                      });
                      out.line(
                        facts.execution.effects
                          ? `return $view.$deliver?.() ?? ${useActions('finishAction')}(owner);`
                          : `return ${useActions('finishAction')}(owner);`
                      );
                    };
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
          out.block(`#_st_${key}(${fmtParams(fn, sc)}): void {`, () => {
            out.block(
              `this.#_tasks.${key}.start((cb) => cb(), ($view, $task) => {`,
              () => {
                out.line('let $tv = $view;');
                const facts = analysis.behaviors.get(t.fn)!;
                const previousHooks = ctx.hooks,
                  previousFunctions = ctx.fnNames;
                ctx.hooks = {
                  ...previousHooks,
                  readState: (field) =>
                    facts.writes.has(field.binding.id)
                      ? memberAccessExpr('$tv', idOf(field.binding.id, 's'))
                      : previousHooks.readState(field),
                  writeState: (id, value) => `${memberAccessExpr('$tv', idOf(id, 's'))} = ${value}`,
                };
                ctx.fnNames = stagedPures([t.fn], facts.writes, sc);
                try {
                  emitStmtList(ctx, out, fn.body, sc, {
                    fail: (statement) =>
                      out.line(
                        `throw new ${useActions('ActionFailure')}(${quoteStr(statement.reason)}, ${spanLit(statement.source)});`
                      ),
                    commit: (boundary, scope) => {
                      emitTaskCommitSelection(out, facts.task!, boundary, '$tv');
                      if (!boundary.effects.length) return;
                      const effects = boundary.effects.map((effect) =>
                        emitEffectCallback(ctx, effect, scope, () => {
                          if (effect.kind === 'emit') {
                            const signal = ctx.signalsById.get(effect.target)!;
                            const detail =
                              signal.type === 'unit' ? 'null' : emitExpr(ctx, effect.value);
                            return `this.dispatchEvent(new CustomEvent(${quoteStr(signal.name)}, { detail: ${detail}, bubbles: true, cancelable: true }))`;
                          }
                          const args = effect.args.map((arg) => emitExpr(ctx, arg));
                          if (effect.effect === 'start')
                            return `this.#_st_${idOf(effect.fn, 't')}(${args.join(', ')})`;
                          if (effect.effect === 'cancel')
                            return `this.#_tasks.${idOf(effect.fn, 't')}.cancel((cb) => cb())`;
                          if (effect.cap === 'anatomy')
                            return `(${anatomyThunk(effect.op ?? effect.fn, args)})()`;
                          reject(
                            'host-lowering',
                            effect.source,
                            `Web Components cannot deliver ${effect.cap}.${effect.op} from a task.`
                          );
                        })
                      );
                      out.line(
                        `$tv.$deliver = () => ${useActions('sendSignals')}(this.#_owner, ${effects.join(', ')});`
                      );
                    },
                    task: {
                      plan: facts.task!,
                      view: '$tv',
                      rebind: true,
                      discard: '$_',
                      joinSig: () =>
                        `($nv: ${taskViewTypes.get(t.fn)!}, $nt: ${useSupport('owned-tasks', 'TaskControl', true)}<${taskViewTypes.get(t.fn)!}, any>)`,
                      command: (statement) => {
                        const external = ctx.externsById.get(statement.extern)!;
                        const raw = ctx.hooks.awaitExtern(
                          external,
                          statement.args.map((arg) => emitExpr(ctx, arg))
                        );
                        return external.intrinsic === 'delay'
                          ? `($signal) => ${raw}`
                          : `($signal) => ${useSupport('owned-tasks', 'checkTaskResult')}(${raw}, ($v) => ${readHostValue(external.binding.type, '$v', `${ctx.body.name}.${external.binding.name}`)})`;
                      },
                    },
                  });
                } finally {
                  ctx.hooks = previousHooks;
                  ctx.fnNames = previousFunctions;
                }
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
          ? `() => ${withIn(`!(${disabledFns.map(callFn).join(' || ')})`)}`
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
              const predSnaps: string[] = [];
              let predExpr = pred
                ? `${fnNames.get(pred.binding.id)!}(${pred.params.length ? 'facts' : ''})`
                : '';
              if (pred && conn.payload) {
                const res = inlinePredicateExpr(
                  ctx,
                  pred,
                  names.scope(),
                  'facts',
                  '$pin',
                  hasSnap ? `const $pin = ${readExpr};` : undefined,
                  (id) => `this.#${idOf(id, 's')}`,
                  (id) => `this.#${idOf(id, 'c')}()`,
                  predExpr
                );
                predSnaps.push(...res.snaps);
                predExpr = res.expr;
              }
              emitDomEventConnection(
                out,
                imports,
                conn,
                [
                  ...(ownFilter ? [`if (!${useElements('ownsInput')}(this, sample)) return;`] : []),
                  ...predSnaps,
                ],
                predExpr,
                byId.get(conn.fn),
                (a) => dispatch(conn.fn, [a]),
                presses,
                ''
              );
            }
            if (
              accCap?.callback &&
              !connections.some((c) => c.event === 'press.commit' && c.fn === accCap.callback)
            ) {
              (presses.get('commit') ?? presses.set('commit', []).get('commit')!).push(
                `() => { ${dispatch(accCap.callback)}; }`
              );
            }
            const focDisFns = focusCap
              ? [
                  ...new Set(
                    [...disabledFns, capInputFn(focusCap, 'disabled')].filter((x): x is string =>
                      Boolean(x)
                    )
                  ),
                ]
              : [];
            emitTraitAttachments(out, {
              root: 'root',
              signal: 'signal',
              presses,
              trigCap,
              trigParent: 'this.#_t_puiTriggerParent',
              hasTriggerChild,
              bindPress: () => useElements('bindPress'),
              enabledExpr: enabledExpr ?? '',
              trigVar: 'this.#_trig',
              focusCap,
              focusVar: 'this.#_foc',
              focusEnabled: focDisFns.length
                ? `() => ${withIn(`!(${focDisFns.map(callFn).join(' || ')})`)}`
                : undefined,
              prefCap,
              prefVar: 'this.#_pref',
              prefItems,
              prefSource: 'this.#_t_preferenceSource',
              prefArgSuffix: '!',
              labelCap,
              labelVar: 'this.#_lbl',
              nativeCap,
              nativeVar: 'this.#_nat',
              nativeArg: 'f',
              actionCall: (fn, args) => dispatch(fn, args ? args.split(', ') : []),
            });
            if (hasPres) {
              const capCb = (c?: CapabilityUse) =>
                c?.callback ? `(f) => { ${dispatch(c.callback, ['f'])}; }` : 'undefined';
              const ro = (c: CapabilityUse, ex: string[] = []) => {
                const lit = capObjLiteral(c, callFn, ex);
                return `() => ${withIn(`(${lit})`)}`;
              };
              const keeps = overlayKeepsExpr(
                cap('overlay'),
                cap('presence'),
                'this.#_pres',
                callFn,
                'true'
              );
              out.line(
                `const $g = this.#_geo; $g.attach(root, signal, ${capCb(cap('geometry'))}); this.#_pubView();`
              );
              emitPresentationAttachments(out, body, matRules, {
                geo: '$g',
                root: 'root',
                signal: 'signal',
                overlayVar: 'this.#_ov',
                overlayOwner: 'this',
                windowVar: 'this.#_win',
                presenceVar: 'this.#_pres',
                defaultPresenceMode: 'immediate',
                materialVar: 'this.#_mat',
                refresh: '() => this.#_inv()',
                prefSource: 'this.#_t_preferenceSource',
                matProvider: 'this.#_t_materialProvider',
                presKeeps: keeps,
                families,
                familyDomain: (slot) => `this.#${slot}.domain`,
                call: callFn,
                ro,
                rep: (k) => capCb(cap(k)),
                supImport: useSupport,
                wrapMatCands: (cT, cands) =>
                  `() => ${hasSnap ? `this.#_with(${readExpr}, () => { ` : '{ '}const $c: ${cT}[] = []; ${cands} return $c; }${hasSnap ? ')' : ''}`,
                beforeOverlay: () =>
                  out.line(`${useSupport('overlay', 'bridgePortal')}(root, this, signal);`),
              });
            }
            emitAnatomyClaimAttachments(out, claims, {
              root: 'root',
              signal: 'signal',
              slotRef: (slot) => `this.#${slot}`,
              focusTarget: 'this.#_foc',
              trigSurface: trigCap ? 'this.#_trig.surface' : undefined,
              tsType: emitType,
              projFn: (name) => projections.find((p) => p.name === name)!.fn,
              stateBody: (fn) => withIn(callFn(fn), hasSnap && readsInputs(fn)),
              actionFn: (name) => actions.find((x) => x.name === name)!.fn,
              actionCall: (fn, args) => dispatch(fn, args ? args.split(', ') : []),
              subHasParam: (fn) => byId.get(fn)!.params.length > 0,
              subCall: (fn, p) => `{ ${dispatch(fn, p ? [p] : [])}; }`,
            });
          },
          unmountedFooter
        );
      }

      // Helper methods (derived, init, view expressions, predicates, internal action helpers).
      for (const fn of helpers) {
        const sc = names.scope();
        out.block(
          `${fnNames.get(fn.binding.id)!.slice(5)}(${fmtParams(fn, sc)}): ${emitType(fn.binding.type)} {`,
          () => {
            if (fn.phase === 'action')
              reject(
                'host-lowering',
                fn.binding.source,
                'An action helper reached the Web Components printer without expansion.'
              );
            emitStmts(ctx, fn.body, out, sc);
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
        emitClaimRebind();
        if (fields.length) out.line('this.#_create();');
        out.line(`return ${withIn(callFn(fnId), needIn)};`);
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
        const { controlled: dyn, bindings } = propPublication(analysis.inputPublication, p.id);
        const propObs = affectedObservers(analysis.observers, bindings);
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
                  const lid = pair.local,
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
                  tupleDiff(propObs);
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
        const carriesValue = !analysis.localOnly && fn.binding.type !== 'unit';
        const retType = analysis.localOnly
          ? 'void'
          : `${useActions('ActionDispatch', true)}${carriesValue ? `<${emitType(fn.binding.type)}>` : ''}`;
        const written = [...facts.writes];
        const obsAff = affectedObservers(analysis.observers, written);
        const reenter = facts.execution.reenter;

        out.block(
          `${isPriv ? methodRef : propKey(pubNames[0]!)}(${paramSig}): ${retType} {`,
          () => {
            if (!analysis.localOnly)
              out.line(`if (!this.#_owner.active()) return ${useActions('disposed')};`);
            for (const { p, name } of rawParams) {
              const valVar = sc.take(`${p.name}V`);
              ctx.localNames.set(p.id, valVar);
              out.line(
                `const ${valVar} = ${readHostValue(p.type, name, `${body.name}.${fn.binding.name}.${p.name}`, undefined, false)};`
              );
            }
            const emitBody = () => {
              const completion = actionCompletion(
                out,
                carriesValue,
                useActions,
                analysis.localOnly ? undefined : () => useActions('committed')
              );
              if (fields.length) out.line('this.#_create();');
              const stageMap = new Map<string, string>(),
                beforeMap = new Map<string, string>();
              for (const field of written) {
                const before = sc.take('before');
                beforeMap.set(field, before);
                out.line(`const ${before} = this.#${idOf(field, 's')};`);
                if (facts.execution.stageWrites) {
                  const local = sc.take('pending');
                  stageMap.set(field, local);
                  out.line(`let ${local} = ${before};`);
                }
              }
              const previousHooks = ctx.hooks,
                previousFunctions = ctx.fnNames;
              ctx.hooks = {
                ...previousHooks,
                readState: (field) =>
                  stageMap.get(field.binding.id) ?? previousHooks.readState(field),
                writeState: (id, value) =>
                  stageMap.has(id)
                    ? `${stageMap.get(id)!} = ${value}`
                    : previousHooks.writeState(id, value),
              };
              ctx.fnNames = facts.execution.stageWrites
                ? stagedPures([id], new Set(written), sc)
                : previousFunctions;
              const effectCode = (effect: import('../ir.ts').CommitEffect): string => {
                if (effect.kind === 'emit') {
                  const signal = ctx.signalsById.get(effect.target)!;
                  const detail = signal.type === 'unit' ? 'null' : emitExpr(ctx, effect.value);
                  return `this.dispatchEvent(new CustomEvent(${quoteStr(signal.name)}, { detail: ${detail}, bubbles: true, cancelable: true }))`;
                }
                const args = effect.args.map((arg) => emitExpr(ctx, arg));
                if (effect.effect === 'start')
                  return `this.#_st_${idOf(effect.fn, 't')}(${args.join(', ')})`;
                if (effect.effect === 'cancel')
                  return `this.#_tasks.${idOf(effect.fn, 't')}.cancel((cb) => cb())`;
                if (effect.cap === 'anatomy')
                  return `(${anatomyThunk(effect.op ?? effect.fn, args)})()`;
                reject(
                  'host-lowering',
                  effect.source,
                  `Web Components cannot deliver ${effect.cap}.${effect.op}.`
                );
              };
              try {
                emitStmtList(ctx, out, fn.body, sc, {
                  ret: (value) => completion.ret(value && emitExpr(ctx, value)),
                  fail: (statement) =>
                    out.line(
                      reenter
                        ? `throw new ${useActions('ActionFailure')}(${quoteStr(statement.reason)}, ${spanLit(statement.source)});`
                        : `return { status: "failed", reason: ${quoteStr(statement.reason)}, source: ${spanLit(statement.source)} } as const;`
                    ),
                  commit: (boundary, scope) => {
                    const notify = obsDiff(affectedObservers(analysis.observers, boundary.fields));
                    boundary.fields.forEach((field, index) =>
                      out.line(`const $previous${index} = ${beforeMap.get(field)!};`)
                    );
                    if (facts.execution.stageWrites)
                      for (const field of boundary.fields)
                        out.line(`this.#${idOf(field, 's')} = ${stageMap.get(field)!};`);
                    emitPublish(boundary.fields, '$previous', false);
                    notify();
                    const effects = boundary.effects.map((effect) =>
                      emitEffectCallback(ctx, effect, scope, () => effectCode(effect))
                    );
                    completion.commit(
                      effects.length
                        ? `${useActions('sendSignals')}(this.#_owner, ${effects.join(', ')})`
                        : undefined,
                      scope
                    );
                  },
                });
              } finally {
                ctx.hooks = previousHooks;
                ctx.fnNames = previousFunctions;
              }
            };
            const via = unmounted.includes(id) && useActions('dispatchViewCleanup'),
              param = reenter ? '$inputs' : hasSnap ? `$inputs: ${inputsType}` : '';
            if (analysis.localOnly) emitBody();
            else
              emitDispatchShell(
                out,
                {
                  reenter,
                  owner: 'this.#_owner',
                  sup: useActions,
                  via,
                  param,
                  guarded: true,
                  ...(carriesValue && {
                    result: `${useActions('ActionResult', true)}<${emitType(fn.binding.type)}>`,
                  }),
                },
                () =>
                  hasSnap
                    ? out.block('return this.#_with($inputs, () => {', emitBody, '});')
                    : emitBody()
              );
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
                const raw = `this.#${idOf(p.id, 'p')}`;
                const origin = `${body.name}.${p.name}`;
                const { inner, present, omitted } = propPresence(
                  ir,
                  p,
                  quoteStr(origin),
                  useValues
                );
                const val = readHostValue(
                  inner,
                  raw,
                  origin,
                  p.options,
                  options.trustedHostTypes === true
                );
                out.line(
                  `${propKey(p.name)}: ${raw} === undefined ? ${omitted()} : ${present(val)},`
                );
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
                  tupleDiff(ctxObs);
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
        emitClaimRebind();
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
      const presInputs = () =>
        collectPresViewVals(
          body,
          matCap,
          matRules,
          () =>
            view.kind === 'element'
              ? mergeStyleRulesExpr(
                  () => useSupport('traits', 'mergeTwTokensV0'),
                  view.style ? callFn(view.style) : undefined,
                  styleRules,
                  callFn
                )
              : undefined,
          callFn,
          'this.#_t_preferenceSource',
          'this.#_t_materialProvider'
        );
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
    () => useSupport('traits', 'FocusRequestOptions', true),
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
