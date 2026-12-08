/** Compact structural IR checks and extern reachability validator for HIR v6. */
import { CAPABILITY_REGISTRY, isSvgAttribute, isSvgTag, SVG_REQUIRED } from '../capabilities.ts';
import {
  componentBodies,
  lookupDataType,
  PROTO_TARGETS,
  viewNodes,
  walkReachable,
  type ComponentIR,
  type Expr,
  type ExternIR,
  type SourceSpan,
  type Stmt,
  type ValueType,
  type ViewNode,
} from '../ir.ts';

export type DiagnosticCategory =
  | 'extern-unbound'
  | 'invalid-ir'
  | 'source-invalid'
  | 'backend-missing'
  | 'compiler-missing';
export type DiagnosticCode = string;
export interface ValidateOptions {
  verifyGenerated?: boolean;
}
export interface ReachedExtern {
  extern: ExternIR;
  source: SourceSpan;
  callPath: readonly string[];
}

const categoryOf = (code: string): DiagnosticCategory =>
  code === 'extern-unbound'
    ? 'extern-unbound'
    : /host-|recursive|parent/.test(code)
      ? 'backend-missing'
      : /component-cycle|numeric/.test(code)
        ? 'compiler-missing'
        : /emit|effect|slot|text|anatomy|input|derived|trigger|init/.test(code)
          ? 'source-invalid'
          : 'invalid-ir';

export class ComponentIRDiagnostic extends Error {
  readonly code: DiagnosticCode;
  readonly category: DiagnosticCategory;
  readonly source?: SourceSpan;
  readonly bindings: readonly string[];

  constructor(
    code: DiagnosticCode,
    source: SourceSpan | undefined,
    detail: string,
    bindings: readonly string[] = []
  ) {
    super(source ? `${source.file}:${source.start}-${source.end}: ${detail}` : detail);
    this.name = 'ComponentIRDiagnostic';
    this.code = code;
    this.category = categoryOf(code);
    this.source = source;
    this.bindings = bindings;
  }
}

export function reject(...args: ConstructorParameters<typeof ComponentIRDiagnostic>): never {
  throw new ComponentIRDiagnostic(...args);
}

export function unsupportedHostName(
  target: string,
  name: string,
  source: SourceSpan,
  reason: string,
  bindings = [name]
): never {
  reject(
    'host-name',
    source,
    `${target} cannot expose ${JSON.stringify(name)}. ${reason}`,
    bindings
  );
}

export function validateComponent(ir: ComponentIR, _options?: ValidateOptions): ReachedExtern[] {
  const families = new Map((ir.families ?? []).map((f) => [f.id, f]));
  const isText = (t: ValueType): boolean =>
    t === 'text' || lookupDataType(ir.types, t)?.kind === 'text-literal';
  const checkPrior = (t: ValueType, before: number, src: SourceSpan): void => {
    if (typeof t === 'string' && t.startsWith('data:') && !lookupDataType(ir.types, t, before)) {
      reject('ir-shape', src, `Invalid or forward type reference ${t}.`);
    }
  };
  ir.types.forEach((dt, i) => {
    if (dt.kind === 'presence') checkPrior(dt.value, i, dt.source);
    else if (dt.kind === 'record') {
      const seen = new Set<string>();
      for (const f of dt.fields) {
        if (seen.has(f.name)) reject('ir-shape', dt.source, `Duplicate field ${f.name}.`);
        seen.add(f.name);
        checkPrior(f.type, i, f.source);
      }
    } else if (dt.kind === 'tagged') {
      const tags = new Set<string>();
      for (const arm of dt.cases) {
        if (tags.has(arm.tag)) reject('ir-shape', arm.source, `Duplicate tag ${arm.tag}.`);
        tags.add(arm.tag);
        checkPrior(arm.payload, i, arm.source);
        if (lookupDataType(ir.types, arm.payload, i)?.kind !== 'record') {
          reject('ir-shape', arm.source, `Tagged arm ${arm.tag} requires record payload.`);
        }
      }
    }
  });

  const externs = new Map(ir.externs.map((ext) => [ext.binding.id, ext]));
  for (const ext of ir.externs) {
    if (ext.intrinsic !== undefined) {
      if (ext.intrinsic !== 'delay')
        reject('ir-shape', ext.binding.source, `Unknown intrinsic ${ext.intrinsic}.`);
      if (ext.binding.type !== 'unit' || ext.params.length > 0) {
        const rt = lookupDataType(ir.types, ext.binding.type);
        const errArm = rt?.kind === 'tagged' ? rt.cases.find((c) => c.tag === 'err') : undefined;
        const errRec = errArm ? lookupDataType(ir.types, errArm.payload) : undefined;
        const errLit =
          errRec?.kind === 'record'
            ? lookupDataType(ir.types, errRec.fields[0]?.type ?? 'unit')
            : undefined;
        if (
          ext.params.length !== 1 ||
          ext.params[0]!.type !== 'number' ||
          ext.targets.length !== PROTO_TARGETS.length ||
          rt?.kind !== 'tagged' ||
          !errArm ||
          errLit?.kind !== 'text-literal' ||
          errLit.value !== 'invalid-duration'
        ) {
          reject('ir-shape', ext.binding.source, 'Invalid intrinsic delay signature.');
        }
      }
    }
  }
  const reached = new Map<string, ReachedExtern>();
  const unwrapPres = (t: ValueType): ValueType => {
    const dt = lookupDataType(ir.types, t);
    return dt?.kind === 'presence' ? dt.value : t;
  };
  const containsPart = (t: ValueType): boolean => {
    const dt = lookupDataType(ir.types, t);
    if (!dt) return false;
    if (dt.kind === 'part' || dt.kind === 'parts') return true;
    if (dt.kind === 'presence') return containsPart(dt.value);
    if (dt.kind === 'record') return dt.fields.some((f) => containsPart(f.type));
    if (dt.kind === 'tagged') return dt.cases.some((c) => containsPart(c.payload));
    return false;
  };

  for (const body of componentBodies(ir)) {
    const fns = new Map(body.behaviors.map((b) => [b.binding.id, b]));
    const props = new Map(body.props.map((p) => [p.id, p]));
    const sigs = new Map(body.signals.map((s) => [s.id, s]));
    const states = new Map(
      body.fields.filter((f) => f.kind === 'state').map((f) => [f.binding.id, f])
    );
    const ctxs = new Map(body.consumes.map((c) => [c.binding.id, c.binding]));
    const caps = new Map(
      body.fields.filter((f) => f.kind === 'capture').map((f) => [f.binding.id, f])
    );
    const claimedFams = new Map<string, string>();
    if (body.connections && !body.connections.length)
      reject('ir-shape', body.source, 'Omit connections when empty.', [body.id]);

    for (const p of body.props) {
      if (containsPart(p.type))
        reject('type-mismatch', p.source, `Public prop ${p.name} cannot expose part.`, [body.id]);
      if (
        p.default &&
        !p.options &&
        ((p.type === 'text' && p.default.kind !== 'text') ||
          (p.type === 'bool' && p.default.kind !== 'bool') ||
          (p.type === 'number' && p.default.kind !== 'number'))
      )
        reject('type-mismatch', p.source, 'Default value mismatch.', [body.id]);
      if (p.options && p.default?.kind === 'text' && !p.options.includes(p.default.value))
        reject('ir-shape', p.source, `Invalid enum default ${p.default.value}.`, [body.id]);
    }
    for (const s of body.signals)
      if (containsPart(s.type))
        reject('type-mismatch', s.source, `Public signal ${s.name} cannot expose part.`, [body.id]);
    for (const proj of body.projections) {
      const fn = fns.get(proj.fn);
      if (fn && containsPart(fn.binding.type))
        reject(
          'type-mismatch',
          fn.binding.source,
          `Public projection ${proj.name} cannot expose part.`,
          [body.id]
        );
    }
    for (const act of body.actions) {
      const fn = fns.get(act.fn);
      if (fn && (containsPart(fn.binding.type) || fn.params.some((p) => containsPart(p.type)))) {
        reject(
          'type-mismatch',
          fn.binding.source,
          `Public action ${act.name} cannot expose part.`,
          [body.id]
        );
      }
    }
    for (const prov of body.provides) {
      const fn = fns.get(prov.fn);
      if (fn && containsPart(fn.binding.type))
        reject('type-mismatch', prov.source, 'Context provider cannot expose part.', [body.id]);
    }

    for (const obs of body.observers ?? []) {
      if (!obs.watched.length)
        reject('ir-shape', obs.source, 'Observer requires at least one watched binding.', [
          body.id,
        ]);
      for (const w of obs.watched) {
        const b =
          fns.get(w) ??
          reject('unknown-binding', obs.source, `Unknown watched binding ${w}.`, [body.id]);
        if (b.phase !== 'pure')
          reject('invalid-phase', obs.source, `Observer watched ${w} must be pure.`, [body.id]);
      }
      const fn =
        fns.get(obs.fn) ??
        reject('unknown-binding', obs.source, `Unknown observer action ${obs.fn}.`, [body.id]);
      if (fn.phase !== 'action')
        reject('invalid-phase', obs.source, `Observer callback ${obs.fn} must be action.`, [
          body.id,
        ]);
      if (fn.params.length)
        reject('wrong-arity', obs.source, `Observer callback ${obs.fn} takes no params.`, [
          body.id,
        ]);
    }
    for (const u of body.unmounted ?? []) {
      const fn =
        fns.get(u) ??
        reject('unknown-binding', body.source, `Unknown unmounted action ${u}.`, [body.id]);
      if (fn.phase !== 'action')
        reject('invalid-phase', body.source, `Unmounted ${u} must be action.`, [body.id]);
      if (fn.params.length)
        reject('wrong-arity', body.source, `Unmounted ${u} takes no params.`, [body.id]);
    }
    const controlledProps = new Set<string>();
    for (const pair of body.controlled ?? []) {
      const prop =
        props.get(pair.prop) ??
        reject('unknown-binding', pair.source, `Unknown controlled prop ${pair.prop}.`, [body.id]);
      if (!sigs.has(pair.signal))
        reject('unknown-binding', pair.source, `Unknown controlled signal ${pair.signal}.`, [
          body.id,
        ]);
      controlledProps.add(pair.prop);
      if (pair.local !== undefined) {
        const st =
          states.get(pair.local) ??
          reject('unknown-binding', pair.source, `Unknown controlled state ${pair.local}.`, [
            body.id,
          ]);
        if (st.binding.type !== unwrapPres(prop.type))
          reject('type-mismatch', pair.source, `Controlled state ${pair.local} type mismatch.`, [
            body.id,
          ]);
        if (prop.controlMode === 'fixed-instance')
          reject(
            'ir-shape',
            pair.source,
            'Fixed-instance controlled prop cannot declare local state.',
            [body.id]
          );
      } else if (prop.controlMode === 'dynamic') {
        reject('ir-shape', pair.source, 'Dynamic controlled prop requires local state.', [body.id]);
      }
    }
    const seenCaps = new Set<string>();
    for (const cap of body.capabilities) {
      const spec = Object.hasOwn(CAPABILITY_REGISTRY, cap.kind)
        ? CAPABILITY_REGISTRY[cap.kind]
        : reject('ir-shape', cap.source, `Unknown capability ${cap.kind}.`, [body.id]);
      if (spec.singleton && seenCaps.has(cap.kind))
        reject('ir-shape', cap.source, `Duplicate ${cap.kind} capability.`, [body.id]);
      seenCaps.add(cap.kind);
      if (cap.mode && (!spec.modes || !spec.modes.includes(cap.mode)))
        reject('ir-shape', cap.source, `Invalid ${cap.kind} mode ${cap.mode}.`, [body.id]);
      if (cap.policies)
        for (const [k, v] of Object.entries(cap.policies)) {
          if (!spec.policies?.[k]?.includes(v))
            reject('ir-shape', cap.source, `Invalid ${cap.kind} policy ${k}=${v}.`, [body.id]);
        }
      if (cap.kind === 'overlay' && cap.meta?.regions) {
        const reg = cap.meta.regions as { family?: unknown; trigger?: unknown };
        const fam = typeof reg.family === 'string' ? families.get(reg.family) : undefined;
        if (
          !fam ||
          typeof reg.trigger !== 'string' ||
          !fam.roles.some((r) => r.name === reg.trigger)
        ) {
          reject('ir-shape', cap.source, 'Invalid overlay region declaration.', [body.id]);
        }
      }
      if (cap.kind === 'boundary' && !cap.callback)
        reject('ir-shape', cap.source, 'Boundary capability requires callback.', [body.id]);
      if (cap.kind === 'axis' && !cap.callback)
        reject('ir-shape', cap.source, 'Axis capability requires callback.', [body.id]);
      if (cap.callback) {
        const cb =
          fns.get(cap.callback) ??
          reject('unknown-binding', cap.source, `Unknown capability callback ${cap.callback}.`, [
            body.id,
          ]);
        if (cb.phase !== 'action')
          reject(
            'invalid-phase',
            cap.source,
            `Capability callback ${cap.callback} must be action.`,
            [body.id]
          );
      }
      const seenIn = new Set<string>();
      for (const inp of cap.inputs) {
        if (!spec.inputs[inp.name])
          reject('type-mismatch', inp.source, `Unknown ${cap.kind} input ${inp.name}.`, [body.id]);
        if (seenIn.has(inp.name))
          reject('ir-shape', inp.source, `Duplicate ${cap.kind} input ${inp.name}.`, [body.id]);
        seenIn.add(inp.name);
        const fn =
          fns.get(inp.fn) ??
          reject('unknown-binding', inp.source, `Unknown capability input ${inp.fn}.`, [body.id]);
        const expType = spec.inputs[inp.name] === 'optional-text' ? 'text' : spec.inputs[inp.name];
        if (inp.name === 'when' && fn.binding.type !== 'bool')
          reject('type-mismatch', cap.source, 'Rule predicate must return bool.', [body.id]);
        else if (spec.inputs[inp.name] === 'optional-text') {
          const dt = lookupDataType(ir.types, fn.binding.type);
          if (dt?.kind !== 'presence' || dt.value !== 'text')
            reject(
              'type-mismatch',
              inp.source,
              `Capability input ${inp.name} requires optional-text.`,
              [body.id]
            );
        } else if (
          spec.inputs[inp.name] !== 'text-list' &&
          expType &&
          fn.binding.type !== expType &&
          !(expType === 'text' && isText(fn.binding.type))
        ) {
          reject('type-mismatch', inp.source, `Capability input ${inp.name} type mismatch.`, [
            body.id,
          ]);
        }
      }
      for (const req of spec.required ?? []) {
        if (!cap.inputs.some((i) => i.name === req))
          reject('ir-shape', cap.source, `${cap.kind} requires input ${req}.`, [body.id]);
      }
      if (cap.kind === 'image-view' && !cap.inputs.some((i) => i.name === 'src'))
        reject('ir-shape', cap.source, 'image-view requires src.', [body.id]);
      if (cap.kind === 'file-picker') {
        if (
          cap.meta &&
          'reset' in cap.meta &&
          (typeof cap.meta.reset !== 'string' ||
            !cap.meta.reset.trim() ||
            body.actions.some((a) => a.name === cap.meta!.reset))
        ) {
          reject('ir-shape', cap.source, 'Invalid file-picker reset command.', [body.id]);
        }
        const cb = cap.callback ? fns.get(cap.callback) : undefined;
        const rec = cb?.params[0] ? lookupDataType(ir.types, cb.params[0].type) : undefined;
        const nf = rec?.kind === 'record' ? rec.fields.find((f) => f.name === 'names') : undefined;
        if (cb && (!nf || lookupDataType(ir.types, nf.type)?.kind !== 'text-list'))
          reject('type-mismatch', cap.source, 'Invalid file-picker callback type.', [body.id]);
      }
      if (cap.kind === 'text-control' && cap.callback) {
        const cb = fns.get(cap.callback),
          rec = cb?.params[0] ? lookupDataType(ir.types, cb.params[0].type) : undefined;
        const selF =
          rec?.kind === 'record' ? rec.fields.find((f) => f.name === 'selection') : undefined;
        if (selF) {
          const selT = lookupDataType(ir.types, selF.type);
          if (!selT || selT.kind !== 'tagged' || !selT.cases.some((c) => c.tag === 'none'))
            reject('type-mismatch', cap.source, 'Invalid text-control callback type.', [body.id]);
        }
      }
      if (
        cap.kind === 'image-view' &&
        cap.callback &&
        fns.get(cap.callback)?.params[0]?.type !== 'text'
      ) {
        reject('type-mismatch', cap.source, 'Invalid image-view callback type.', [body.id]);
      }
      if (cap.kind === 'anatomy') {
        const famId = typeof cap.meta?.family === 'string' ? cap.meta.family : undefined;
        const role = typeof cap.meta?.role === 'string' ? cap.meta.role : undefined;
        const fam = famId ? families.get(famId) : undefined;
        const roleSpec = fam && role ? fam.roles.find((r) => r.name === role) : undefined;
        if (!fam || !roleSpec)
          reject('ir-shape', cap.source, 'Anatomy capability requires valid family and role.', [
            body.id,
          ]);
        if (claimedFams.has(famId!))
          reject('ir-shape', cap.source, `Duplicate anatomy claim for ${famId}.`, [body.id]);
        claimedFams.set(famId!, role!);
        for (const st of roleSpec.states) {
          const p = body.projections.find((x) => x.name === st.name);
          if (!p || fns.get(p.fn)?.binding.type !== st.type)
            reject('ir-shape', cap.source, `Missing role state ${st.name}.`, [body.id]);
        }
        for (const act of roleSpec.actions) {
          const a = body.actions.find((x) => x.name === act.name),
            b = a && fns.get(a.fn);
          if (
            !b ||
            b.params.length !== act.params.length ||
            b.params.some((p, i) => p.type !== act.params[i])
          )
            reject('ir-shape', cap.source, `Missing role action ${act.name}.`, [body.id]);
        }
        if (
          roleSpec.focusSelf &&
          !body.capabilities.some((c) => c.kind === 'focus' && c.meta?.command === 'focusSelf')
        ) {
          reject('ir-shape', cap.source, 'Role requires focusSelf capability.', [body.id]);
        }
        if (Array.isArray(cap.meta?.subscriptions)) {
          for (const sub of cap.meta.subscriptions as {
            role?: unknown;
            fn?: unknown;
            source?: SourceSpan;
          }[]) {
            const subFn = typeof sub.fn === 'string' ? fns.get(sub.fn) : undefined;
            const p0 = subFn?.params[0]
              ? lookupDataType(ir.types, subFn.params[0].type)
              : undefined;
            if (
              !subFn ||
              subFn.phase !== 'action' ||
              subFn.params.length > 1 ||
              typeof sub.role !== 'string' ||
              !fam.roles.some((r) => r.name === sub.role) ||
              (subFn.params.length === 1 &&
                (p0?.kind !== 'parts' || p0.family !== famId || p0.role !== sub.role))
            ) {
              reject('ir-shape', sub.source ?? cap.source, 'Invalid anatomy subscription.', [
                body.id,
              ]);
            }
          }
        }
      }
      if (cap.kind === 'focus' && typeof cap.meta?.publish === 'string') {
        const pub =
          fns.get(cap.meta.publish) ??
          reject('unknown-binding', cap.source, `Unknown focus publisher ${cap.meta.publish}.`, [
            body.id,
          ]);
        if (pub.phase !== 'action')
          reject('invalid-phase', cap.source, 'Focus publisher must be action.', [body.id]);
        if (pub.params.length !== 2)
          reject('wrong-arity', cap.source, 'Focus publisher expects 2 params.', [body.id]);
        const targets = pub.body
          .filter((s): s is Extract<Stmt, { target: string }> => s.kind === 'set')
          .map((s) => s.target);
        if (targets.some((t) => !states.has(t)))
          reject('unknown-binding', cap.source, 'Focus publisher writes unknown state.', [body.id]);
        if (targets.length === 2 && targets[0] === targets[1])
          reject('illegal-effect', cap.source, 'Focus publisher must write distinct states.', [
            body.id,
          ]);
      }
      if (cap.kind === 'window') {
        if (!body.capabilities.some((c) => c.kind === 'scroll'))
          reject('ir-shape', cap.source, 'Window capability requires scroll.', [body.id]);
        if (
          body.view.kind === 'element' &&
          body.view.children.length === 1 &&
          body.view.children[0]!.kind === 'slot'
        ) {
          reject('ir-shape', cap.source, 'Window capability does not allow slot children.', [
            body.id,
          ]);
        }
        const keysIn = cap.inputs.find((i) => i.name === 'keys'),
          extIn = cap.inputs.find((i) => i.name === 'itemExtent');
        const keysType = keysIn && fns.get(keysIn.fn)?.binding.type;
        if (
          keysType &&
          keysType !== 'tokens' &&
          lookupDataType(ir.types, keysType)?.kind !== 'text-list'
        ) {
          reject('type-mismatch', keysIn!.source, 'window.keys requires text-list.', [body.id]);
        }
        if (extIn && fns.get(extIn.fn)!.binding.type !== 'number')
          reject('type-mismatch', extIn.source, 'window.itemExtent requires number.', [body.id]);
      }
    }
    const firstPres = body.capabilities.find(
      (c) => CAPABILITY_REGISTRY[c.kind]?.category === 'presentation'
    );
    if (firstPres && body.view.kind === 'slot')
      reject('ir-shape', firstPres.source, 'Presentation capability requires element root.', [
        body.id,
      ]);
    const hasNativeCap = body.capabilities.some(
      (c) => CAPABILITY_REGISTRY[c.kind]?.category === 'native'
    );
    const activeNativeCap = body.capabilities.some(
      (c) =>
        CAPABILITY_REGISTRY[c.kind]?.category === 'native' && (c.inputs.length > 0 || c.callback)
    );
    const hasNativeNode = [...viewNodes(body.view)].some(
      (n) => n.kind === 'element' && n.tag === 'native-control'
    );
    const badNativeRoot =
      body.view.kind === 'element' &&
      body.view.tag === 'native-control' &&
      body.view.children.length > 0;
    if ((activeNativeCap && !hasNativeNode) || badNativeRoot)
      reject('ir-shape', body.view.source, 'Native control requires native-control view root.', [
        body.id,
      ]);
    if (!hasNativeCap && hasNativeNode) {
      reject('ir-shape', body.view.source, 'native-control view requires native capability.', [
        body.id,
      ]);
    }
    for (const cap of body.capabilities) {
      if (CAPABILITY_REGISTRY[cap.kind]?.category !== 'native') continue;
      for (const inp of cap.inputs) {
        const fn = fns.get(inp.fn);
        if (fn && fn.dependencies.length === 1) controlledProps.add(fn.dependencies[0]!);
      }
    }
    for (const prop of body.props) {
      if (prop.controlMode === 'dynamic' && !controlledProps.has(prop.id)) {
        reject(
          'ir-shape',
          prop.source,
          `Dynamic prop ${prop.name} must be bound by expose.controlled.`,
          [body.id]
        );
      }
    }
    for (const task of body.tasks) {
      if (!['latest', 'parallel', 'serial'].includes(task.policy))
        reject('ir-shape', task.source, `Invalid task policy ${task.policy}.`, [body.id]);
      const tf = fns.get(task.fn);
      if (!tf || tf.phase !== 'task')
        reject('unknown-binding', task.source, `Invalid task behavior ${task.fn}.`, [body.id]);
    }
    let slots = 0;
    for (const node of viewNodes(body.view)) {
      if (node.kind === 'slot' && ++slots > 1)
        reject('ir-shape', node.source, 'Duplicate slot node.', [body.id]);
      if (node.kind === 'svg') {
        if (!isSvgTag(node.tag))
          reject('ir-shape', node.source, `Invalid SVG tag ${node.tag}.`, [body.id]);
        if (node.tag !== 'svg' && node.tag !== 'g' && node.children.length > 0)
          reject('ir-shape', node.source, `SVG ${node.tag} cannot have children.`, [body.id]);
        for (const c of node.children)
          if (c.kind !== 'svg' && c.kind !== 'geometry-choice')
            reject(
              'ir-shape',
              (c as ViewNode).source,
              `Invalid SVG child ${(c as ViewNode).kind}.`,
              [body.id]
            );
        if (node.tag !== 'svg')
          for (const req of SVG_REQUIRED[node.tag])
            if (!node.attributes.some((a) => a.name === req))
              reject('ir-shape', node.source, `SVG ${node.tag} requires ${req}.`, [body.id]);
        for (const attr of node.attributes) {
          const fn = fns.get(attr.fn);
          if (
            fn &&
            !isSvgAttribute(node.tag, attr.name, isText(fn.binding.type) ? 'text' : fn.binding.type)
          )
            reject('type-mismatch', attr.source, `Invalid SVG attr ${attr.name}.`, [body.id]);
        }
      }
      if (node.kind === 'geometry-choice') {
        const keys = node.cases.map((c) => c.key);
        if (!keys.length || new Set(keys).size !== keys.length)
          reject('ir-shape', node.source, 'Duplicate or empty geometry choice case.', [body.id]);
        const selFn = fns.get(node.selector);
        const selProp =
          selFn?.dependencies.length === 1 ? props.get(selFn.dependencies[0]!) : undefined;
        if (
          !selProp?.options ||
          node.cases.length !== selProp.options.length ||
          keys.some((k) => !selProp.options!.includes(k))
        ) {
          reject('ir-shape', node.source, 'Geometry choice cases do not match prop options.', [
            body.id,
          ]);
        }
      }
    }

    const exprType = (
      e: Expr,
      locals: ReadonlyMap<string, ValueType>,
      src: SourceSpan,
      phase: string
    ): ValueType | undefined => {
      if (e.kind === 'lit')
        return e.value.kind === 'bool'
          ? 'bool'
          : e.value.kind === 'number'
            ? 'number'
            : e.value.kind === 'tokens'
              ? 'tokens'
              : 'text';
      if (e.kind === 'ref') return locals.get(e.id);
      if (e.kind === 'prop') return props.get(e.id)?.type;
      if (e.kind === 'state') return states.get(e.id)?.binding.type;
      if (e.kind === 'capture') return caps.get(e.id)?.binding.type;
      if (e.kind === 'context') return ctxs.get(e.id)?.type;
      if (e.kind === 'derived') return fns.get(e.id)?.binding.type;
      if (e.kind === 'literalText') return e.type;
      if (e.kind === 'widenText') return 'text';
      if (e.kind === 'hasValue') {
        const vt = exprType(e.value, locals, src, phase);
        if (vt && lookupDataType(ir.types, vt)?.kind !== 'presence')
          reject('type-mismatch', src, 'hasValue requires presence value.');
        return 'bool';
      }
      if (e.kind === 'record') {
        const rec = lookupDataType(ir.types, e.type);
        if (rec?.kind !== 'record' || rec.fields.length !== e.fields.length)
          reject('type-mismatch', src, 'Record field count mismatch.');
        const fmap = new Map(rec.fields.map((f) => [f.name, f.type]));
        const seen = new Set<string>();
        for (const f of e.fields) {
          if (seen.has(f.name) || !fmap.has(f.name))
            reject('type-mismatch', src, `Invalid record field ${f.name}.`);
          seen.add(f.name);
          const vt = exprType(f.value, locals, src, phase);
          const exp = fmap.get(f.name)!;
          if (vt && vt !== exp && !(isText(exp) && isText(vt)))
            reject('type-mismatch', src, `Record field ${f.name} type mismatch.`);
        }
        return e.type;
      }
      if (e.kind === 'capOp' && e.cap === 'clock') {
        if (phase === 'pure' || phase === 'init')
          reject(
            'illegal-effect',
            e.source ?? src,
            'Clock access is not allowed in pure/init phase.',
            [body.id]
          );
        return 'number';
      }
      if (e.kind === 'capOp' && e.cap === 'text') {
        const s = e.source ?? src;
        if (e.op === 'fold') {
          const vt = exprType(e.args[0]!, locals, s, phase);
          if (vt && !isText(vt)) reject('type-mismatch', s, 'text.fold requires text.', [body.id]);
          return 'text';
        }
        if (e.op === 'contains') {
          const l = exprType(e.args[0]!, locals, s, phase),
            r = exprType(e.args[1]!, locals, s, phase);
          if ((l && !isText(l)) || (r && !isText(r)))
            reject('type-mismatch', s, 'text.contains requires text.', [body.id]);
          return 'bool';
        }
      }
      if (e.kind === 'capOp' && e.cap === 'anatomy') {
        const s = e.source ?? src;
        if (e.op === 'partsOf' || e.op === 'indexOfSelf') {
          const famId =
            e.args[0]?.kind === 'lit' && e.args[0].value.kind === 'text'
              ? e.args[0].value.value
              : '';
          if (!claimedFams.has(famId))
            reject('ir-shape', s, `Unclaimed anatomy family ${famId}.`, [body.id]);
          if (e.op === 'partsOf') {
            const role =
              e.args[1]?.kind === 'lit' && e.args[1].value.kind === 'text'
                ? e.args[1].value.value
                : '';
            const ti = ir.types.findIndex(
              (dt) => dt.kind === 'parts' && dt.family === famId && dt.role === role
            );
            return ti >= 0 ? (`data:${ti}` as ValueType) : 'unit';
          }
          return 'number';
        }
        if (e.op === 'where') return exprType(e.args[0]!, locals, s, phase);
        if (e.op === 'indexOfState' || e.op === 'length') return 'number';
        if (e.op === 'at') {
          const pt = exprType(e.args[0]!, locals, s, phase),
            dt = pt ? lookupDataType(ir.types, pt) : undefined;
          const ti =
            dt?.kind === 'parts'
              ? ir.types.findIndex(
                  (x) => x.kind === 'part' && x.family === dt.family && x.role === dt.role
                )
              : -1;
          return ti >= 0 ? (`data:${ti}` as ValueType) : 'unit';
        }
        if (e.op === 'get') {
          const pt = exprType(e.args[0]!, locals, s, phase),
            dt = pt ? lookupDataType(ir.types, pt) : undefined;
          const stName =
            e.args[1]?.kind === 'lit' && e.args[1].value.kind === 'text'
              ? e.args[1].value.value
              : '';
          const stSpec =
            dt?.kind === 'part'
              ? families
                  .get(dt.family)
                  ?.roles.find((r) => r.name === dt.role)
                  ?.states.find((x) => x.name === stName)
              : undefined;
          if (!stSpec) reject('ir-shape', s, `Invalid anatomy get ${stName}.`, [body.id]);
          return stSpec.type;
        }
      }
      if (e.kind === 'field') {
        const bt = exprType(e.value, locals, src, phase),
          dt = bt ? lookupDataType(ir.types, bt) : undefined;
        return dt?.kind === 'record' ? dt.fields.find((f) => f.name === e.field)?.type : undefined;
      }
      if (e.kind === 'unary') {
        exprType(e.value, locals, src, phase);
        return e.op === 'not' ? 'bool' : 'number';
      }
      if (e.kind === 'tagged') {
        exprType(e.payload, locals, src, phase);
        return e.type;
      }
      if (e.kind === 'tag') {
        exprType(e.value, locals, src, phase);
        return 'text';
      }
      if (e.kind === 'list') {
        e.items.forEach((x) => exprType(x, locals, src, phase));
        return e.type;
      }
      if (e.kind === 'bin') {
        exprType(e.left, locals, src, phase);
        exprType(e.right, locals, src, phase);
        if (e.op === 'concat') return 'text';
        return ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'and', 'or'].includes(e.op)
          ? 'bool'
          : 'number';
      }
      if (e.kind === 'cond') {
        exprType(e.test, locals, src, phase);
        const tt = exprType(e.then, locals, src, phase),
          et = exprType(e.else, locals, src, phase);
        if (!tt || !et) return tt ?? et;
        if (tt === et) return tt;
        return isText(tt) && isText(et) ? 'text' : undefined;
      }
      if (e.kind === 'call') {
        const callee = fns.get(e.fn);
        if (callee) {
          if (e.args.length !== callee.params.length)
            reject('wrong-arity', src, `Call ${e.fn} arg count mismatch.`, [body.id]);
          e.args.forEach((a, i) => {
            const vt = exprType(a, locals, src, phase),
              exp = callee.params[i]!.type;
            if (vt && vt !== exp && !(exp === 'text' && isText(vt)))
              reject('type-mismatch', src, `Call ${e.fn} arg ${i} mismatch.`, [body.id]);
          });
        } else {
          e.args.forEach((a) => exprType(a, locals, src, phase));
        }
        return callee?.binding.type;
      }
      return undefined;
    };

    const checkStmt = (stmt: Stmt, locals: Map<string, ValueType>, phase: string): void => {
      if (stmt.kind === 'let') {
        const vt = exprType(stmt.value, locals, stmt.source, phase);
        if (vt && vt !== stmt.binding.type && !(stmt.binding.type === 'text' && isText(vt))) {
          reject('type-mismatch', stmt.source, `Local ${stmt.binding.name} type mismatch.`, [
            body.id,
          ]);
        }
        locals.set(stmt.binding.id, stmt.binding.type);
      } else if (stmt.kind === 'await') {
        const ext =
          externs.get(stmt.extern) ??
          reject('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
        if (stmt.args.length !== ext.params.length)
          reject('wrong-arity', stmt.source, `Extern ${ext.name} arg count mismatch.`);
        stmt.args.forEach((a, i) => {
          const vt = exprType(a, locals, stmt.source, phase);
          if (vt && vt !== ext.params[i]!.type)
            reject('type-mismatch', stmt.source, `Extern ${ext.name} arg type mismatch.`);
        });
        if (stmt.binding && stmt.binding.type !== ext.binding.type)
          reject('type-mismatch', stmt.source, `Await result type mismatch.`);
        if (stmt.binding) locals.set(stmt.binding.id, stmt.binding.type);
      } else if (stmt.kind === 'set' || stmt.kind === 'emit') {
        const vt = exprType(stmt.value, locals, stmt.source, phase);
        if (stmt.kind === 'set') {
          const st =
            states.get(stmt.target) ??
            reject('unknown-binding', stmt.source, `Unknown state ${stmt.target}.`, [body.id]);
          if (vt && vt !== st.binding.type && !(st.binding.type === 'text' && isText(vt))) {
            reject('type-mismatch', stmt.source, `State ${st.binding.name} set type mismatch.`, [
              body.id,
            ]);
          }
        }
      } else if (stmt.kind === 'return' && stmt.value) {
        exprType(stmt.value, locals, stmt.source, phase);
      } else if (stmt.kind === 'if') {
        exprType(stmt.test, locals, stmt.source, phase);
        stmt.then.forEach((s) => checkStmt(s, new Map(locals), phase));
        stmt.else.forEach((s) => checkStmt(s, new Map(locals), phase));
      } else if (stmt.kind === 'match') {
        const svt = exprType(stmt.value, locals, stmt.source, phase);
        const sdt = svt ? lookupDataType(ir.types, svt) : undefined;
        for (const arm of stmt.cases) {
          const armLocals = new Map(locals);
          if (stmt.mode === 'presence') {
            if (arm.tag === 'omitted' && arm.binding)
              reject('type-mismatch', stmt.source, 'Omitted arm cannot bind payload.', [body.id]);
            if (arm.tag === 'present' && arm.binding) {
              if (sdt?.kind === 'presence' && arm.binding.type !== sdt.value)
                reject('type-mismatch', stmt.source, 'Present payload type mismatch.', [body.id]);
              armLocals.set(arm.binding.id, arm.binding.type);
            }
          } else if (arm.binding) {
            armLocals.set(arm.binding.id, arm.binding.type);
          }
          arm.body.forEach((s) => checkStmt(s, armLocals, phase));
        }
      } else if (stmt.kind === 'call') {
        stmt.args.forEach((a) => exprType(a, locals, stmt.source, phase));
        if (stmt.effect === 'start' || stmt.effect === 'cancel') {
          const task =
            body.tasks.find((t) => t.fn === stmt.fn) ??
            reject('unknown-binding', stmt.source, `Unknown task ${stmt.fn}.`, [body.id]);
          const tf = fns.get(task.fn);
          if (stmt.effect === 'start' && tf) {
            if (stmt.args.length !== tf.params.length)
              reject('wrong-arity', stmt.source, 'Task start arg count mismatch.', [body.id]);
            stmt.args.forEach((a, i) => {
              const vt = exprType(a, locals, stmt.source, phase);
              if (vt && vt !== tf.params[i]!.type)
                reject('type-mismatch', stmt.source, 'Task start arg type mismatch.', [body.id]);
            });
          }
        }
        if (stmt.cap === 'anatomy') {
          const pt = stmt.args[0] ? exprType(stmt.args[0], locals, stmt.source, phase) : undefined;
          const dt = pt ? lookupDataType(ir.types, pt) : undefined;
          const rSpec =
            dt?.kind === 'part'
              ? families.get(dt.family)?.roles.find((r) => r.name === dt.role)
              : undefined;
          if (!rSpec)
            reject('ir-shape', stmt.source, 'Anatomy call requires part receiver.', [body.id]);
          if (stmt.op === 'focusSelf' && (!rSpec.focusSelf || stmt.args.length > 2))
            reject('ir-shape', stmt.source, 'Invalid anatomy focusSelf call.', [body.id]);
          if (stmt.op === 'call') {
            const an =
              stmt.args[1]?.kind === 'lit' && stmt.args[1].value.kind === 'text'
                ? stmt.args[1].value.value
                : '';
            const aSpec = rSpec.actions.find((a) => a.name === an);
            if (!aSpec || stmt.args.length - 2 !== aSpec.params.length)
              reject('ir-shape', stmt.source, `Invalid anatomy call ${an}.`, [body.id]);
          }
        }
      }
    };
    for (const beh of body.behaviors) {
      const locals = new Map(beh.params.map((p) => [p.id, p.type]));
      beh.body.forEach((s) => checkStmt(s, locals, beh.phase));
    }

    walkReachable(body, (stmt, callPath) => {
      if (stmt.kind !== 'await') return;
      const ext =
        externs.get(stmt.extern) ??
        reject('unknown-binding', stmt.source, `Unknown extern ${stmt.extern}.`);
      if (!ext.intrinsic && !reached.has(stmt.extern)) {
        reached.set(stmt.extern, {
          extern: ext,
          source: stmt.source,
          callPath: [...callPath, stmt.extern],
        });
      }
    });
  }
  return [...reached.values()];
}
