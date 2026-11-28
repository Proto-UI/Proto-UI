import type {
  Behavior,
  Block,
  ComponentBody,
  ComponentIR,
  Edge,
  ElementView,
  SourceSpan,
  Value,
  ViewNode,
} from '../component-ir.ts';

/**
 * Stage 1 structural verification for generated compositions.
 *
 * The checks read the admitted IR only. They never rewrite the program. Every
 * conditional edge is treated as reachable and every invoked helper, started
 * task or extern call counts as a possible consequence, so the graph
 * over-approximates runtime influence: a control reported as dead cannot affect
 * any view region, public projection, Context provider, task, extern or public
 * event on any execution.
 */
export type GeneratedFindingKind =
  | 'dead-control'
  | 'unobserved-branch'
  | 'dead-store'
  | 'snapshot-read'
  | 'unconnectable-control';

export interface GeneratedFinding {
  readonly kind: GeneratedFindingKind;
  readonly ruleId: `generated/${GeneratedFindingKind}`;
  readonly severity: 'error' | 'warning' | 'info';
  /** Component body that owns the finding. */
  readonly component: string;
  readonly source: SourceSpan;
  readonly message: string;
  /** Ordered steps of the counterexample or of the unobserved data path. */
  readonly witness: readonly string[];
}

export interface GeneratedVerification {
  readonly findings: readonly GeneratedFinding[];
  /** True when a control has no consequence on any path. */
  readonly rejected: boolean;
}

export class GeneratedVerificationError extends Error {
  readonly findings: readonly GeneratedFinding[];

  constructor(findings: readonly GeneratedFinding[]) {
    const first = findings.find((item) => item.severity === 'error') ?? findings[0];
    super(
      first ? `${first.ruleId}: ${first.message}` : 'Generated verification rejected the component.'
    );
    this.name = 'GeneratedVerificationError';
    this.findings = findings;
  }
}

interface ViewFacts {
  readonly regions: string[];
  readonly activations: ElementView[];
  /** Buttons rendered without an activation connection, with whether each is the root. */
  readonly unconnected: { element: ElementView; root: boolean }[];
}

function collectView(node: ViewNode, facts: ViewFacts, root = true): void {
  if (node.kind === 'text') {
    facts.regions.push(node.value);
  } else if (node.kind === 'child') {
    facts.regions.push(node.key, ...node.props.map((prop) => prop.fn));
  } else {
    if (node.style) facts.regions.push(node.style);
    if (node.disabled) facts.regions.push(node.disabled);
    if (node.activate) facts.activations.push(node);
    else if (node.tag === 'button') facts.unconnected.push({ element: node, root });
    for (const child of node.children) collectView(child, facts, false);
  }
}

type ImplicitParam =
  | { readonly kind: 'value'; readonly value: Value }
  | { readonly kind: 'extern'; readonly extern: string };

interface OutgoingEdge {
  readonly label: string;
  readonly edge: Edge;
  readonly guard?: Value;
  readonly implicit?: ImplicitParam;
}

interface ActionSummary {
  /** At least one entry-reachable path performs an observable consequence. */
  readonly mayAct: boolean;
  /** At least one entry-reachable path returns without any observable consequence. */
  readonly mayBeFree: boolean;
  /** Witness of an unexplained consequence-free path, or null when none exists. */
  readonly unexplained: readonly string[] | null;
}

function outgoingEdges(block: Block): OutgoingEdge[] {
  const end = block.end;
  switch (end.kind) {
    case 'jump':
      return [{ label: 'jump', edge: end.to }];
    case 'branch':
      return [
        { label: 'branch[true]', edge: end.yes, guard: end.condition },
        { label: 'branch[false]', edge: end.no, guard: end.condition },
      ];
    case 'presence':
      return [
        {
          label: 'presence[present]',
          edge: end.present,
          guard: end.value,
          implicit: { kind: 'value', value: end.value },
        },
        { label: 'presence[omitted]', edge: end.omitted, guard: end.value },
      ];
    case 'match':
      return end.cases.map((arm) => ({
        label: `match[${arm.tag}]`,
        edge: arm.to,
        guard: end.value,
        implicit: { kind: 'value', value: end.value },
      }));
    case 'await':
      return [
        {
          label: `await[${end.extern}]`,
          edge: end.resume,
          implicit: { kind: 'extern', extern: end.extern },
        },
      ];
    default:
      return [];
  }
}

class BodyVerifier {
  readonly #body: ComponentBody;
  readonly #fns: ReadonlyMap<string, Behavior>;
  readonly #view: ViewFacts = { regions: [], activations: [], unconnected: [] };
  readonly #reachableBlocksCache = new Map<string, readonly Block[]>();
  /** Action and task behaviors reachable from live component entrypoints. */
  readonly #reachableBehaviors = new Set<string>();
  /** Owned tasks that have at least one reachable `start` instruction. */
  readonly #startableTasks = new Set<string>();
  /** Read by a view region, public projection or Context provider: visible to the user or host. */
  readonly #visible = new Set<string>();
  /** Visible values plus values read by effective actions and tasks. */
  readonly #observed = new Set<string>();
  readonly #effective = new Set<string>();
  readonly #summaries = new Map<string, ActionSummary>();
  readonly #summarizing = new Set<string>();

  constructor(body: ComponentBody) {
    this.#body = body;
    this.#fns = new Map(body.behaviors.map((fn) => [fn.binding.id, fn]));
    collectView(body.view, this.#view);
    this.#computeReachability();
    this.#settle();
  }

  #name(id: string): string {
    return this.#fns.get(id)?.binding.name ?? id;
  }

  #deps(id: string): readonly string[] {
    return this.#fns.get(id)?.dependencies ?? [];
  }

  /** Entry-reachable CFG blocks of one behavior, following all terminator edges including await resume. */
  #reachableBlocks(fn: Behavior): readonly Block[] {
    const cached = this.#reachableBlocksCache.get(fn.binding.id);
    if (cached) return cached;
    const byId = new Map(fn.blocks.map((block) => [block.id, block]));
    const visited = new Set<string>();
    const order: Block[] = [];
    const queue: string[] = [];
    if (byId.has(fn.entry)) {
      visited.add(fn.entry);
      queue.push(fn.entry);
    }
    for (let i = 0; i < queue.length; i++) {
      const block = byId.get(queue[i]!)!;
      order.push(block);
      for (const next of outgoingEdges(block)) {
        if (!visited.has(next.edge.block) && byId.has(next.edge.block)) {
          visited.add(next.edge.block);
          queue.push(next.edge.block);
        }
      }
    }
    this.#reachableBlocksCache.set(fn.binding.id, order);
    return order;
  }

  /** Forward reachability from live action entrypoints to invoked helpers and startable tasks. */
  #computeReachability(): void {
    const queue: string[] = [
      ...this.#body.created,
      ...this.#body.actions.map((item) => item.fn),
      ...this.#view.activations.map((element) => element.activate!),
    ];
    for (const id of queue) this.#reachableBehaviors.add(id);
    for (let i = 0; i < queue.length; i++) {
      const fn = this.#fns.get(queue[i]!);
      if (!fn) continue;
      for (const block of this.#reachableBlocks(fn)) {
        for (const instruction of block.instructions) {
          if (instruction.kind === 'invoke') {
            if (!this.#reachableBehaviors.has(instruction.fn)) {
              this.#reachableBehaviors.add(instruction.fn);
              queue.push(instruction.fn);
            }
          } else if (instruction.kind === 'start') {
            this.#startableTasks.add(instruction.task);
            if (!this.#reachableBehaviors.has(instruction.task)) {
              this.#reachableBehaviors.add(instruction.task);
              queue.push(instruction.task);
            }
          }
        }
      }
    }
  }

  /** Sinks are view regions, public projections and Context providers; effective behaviors extend them. */
  #settle(): void {
    const sinks = [
      ...this.#view.regions,
      ...this.#body.projections.map((item) => item.fn),
      ...this.#body.provides.map((item) => item.fn),
    ];
    for (const fn of sinks) for (const id of this.#deps(fn)) this.#visible.add(id);
    for (const id of this.#visible) this.#observed.add(id);
    // Values are observed when they flow into an observable effect: a write to an
    // observed state, an emitted payload, extern or task arguments, or a condition
    // of an effective behavior. Iterate to a fixpoint over reachable blocks of
    // reachable actions and startable tasks.
    let changed = true;
    const observe = (value: Value, fn: Behavior) => {
      const sources = new Set<string>();
      this.#valueSources(value, fn, sources, new Set());
      for (const id of sources) {
        if (!this.#observed.has(id)) {
          this.#observed.add(id);
          changed = true;
        }
      }
    };
    while (changed) {
      changed = false;
      for (const fn of this.#body.behaviors) {
        if (fn.phase !== 'action' && fn.phase !== 'task') continue;
        if (!this.#reachableBehaviors.has(fn.binding.id)) continue;
        const blocks = this.#reachableBlocks(fn);
        let acts = false;
        for (const block of blocks) {
          for (const instruction of block.instructions) {
            switch (instruction.kind) {
              case 'write':
                if (this.#observed.has(instruction.target)) {
                  acts = true;
                  observe(instruction.value, fn);
                }
                break;
              case 'emit':
                acts = true;
                observe(instruction.value, fn);
                break;
              case 'start':
              case 'invoke': {
                const target = instruction.kind === 'start' ? instruction.task : instruction.fn;
                if (this.#effective.has(target)) {
                  acts = true;
                  for (const arg of instruction.args) observe(arg, fn);
                }
                break;
              }
              case 'cancel':
                if (
                  this.#startableTasks.has(instruction.task) &&
                  this.#effective.has(instruction.task)
                ) {
                  acts = true;
                }
                break;
              default:
                break;
            }
          }
          if (block.end.kind === 'await') {
            acts = true;
            for (const arg of block.end.args) observe(arg, fn);
          } else if (block.end.kind === 'fail') {
            acts = true;
          }
        }
        if (!acts) continue;
        for (const block of blocks) {
          for (const next of outgoingEdges(block)) if (next.guard) observe(next.guard, fn);
        }
        if (!this.#effective.has(fn.binding.id)) {
          this.#effective.add(fn.binding.id);
          changed = true;
        }
      }
    }
  }

  #guardObservable(guard: Value | undefined, fn: Behavior): boolean {
    if (!guard) return false;
    const sources = new Set<string>();
    this.#valueSources(guard, fn, sources, new Set());
    return sources.size > 0 && [...sources].every((id) => this.#visible.has(id));
  }

  #valueSources(value: Value, fn: Behavior, into: Set<string>, seen: Set<string>): void {
    switch (value.kind) {
      case 'prop':
      case 'state':
      case 'capture':
      case 'context':
        into.add(value.id);
        return;
      case 'local': {
        if (seen.has(value.id)) return;
        seen.add(value.id);
        const blocks = this.#reachableBlocks(fn);
        for (const block of blocks) {
          for (const instruction of block.instructions) {
            if (instruction.kind === 'let' && instruction.binding.id === value.id) {
              this.#valueSources(instruction.value, fn, into, seen);
            }
          }
          block.params.forEach((param, index) => {
            if (param.id !== value.id) return;
            for (const source of blocks) {
              for (const next of outgoingEdges(source)) {
                if (next.edge.block !== block.id) continue;
                // Follow the receiver's implicit-first-parameter convention: presence[present],
                // match arms and await resume bind param[0] to the implicit edge payload and
                // shift explicit edge.args by 1.
                if (next.implicit) {
                  if (index === 0) {
                    if (next.implicit.kind === 'value') {
                      this.#valueSources(next.implicit.value, fn, into, seen);
                    } else {
                      into.add(`await:${next.implicit.extern}`);
                    }
                  } else {
                    const arg = next.edge.args[index - 1];
                    if (arg) this.#valueSources(arg, fn, into, seen);
                  }
                } else {
                  const arg = next.edge.args[index];
                  if (arg) this.#valueSources(arg, fn, into, seen);
                }
              }
            }
          });
        }
        return;
      }
      case 'call':
        for (const id of this.#deps(value.fn)) into.add(id);
        for (const arg of value.args) this.#valueSources(arg, fn, into, seen);
        return;
      case 'widen-text':
      case 'tag':
      case 'has-value':
      case 'not':
        this.#valueSources(value.value, fn, into, seen);
        return;
      case 'member':
        this.#valueSources(value.value, fn, into, seen);
        return;
      case 'tagged':
        this.#valueSources(value.payload, fn, into, seen);
        return;
      case 'record':
        for (const field of value.fields) this.#valueSources(field.value, fn, into, seen);
        return;
      case 'binary':
        this.#valueSources(value.left, fn, into, seen);
        this.#valueSources(value.right, fn, into, seen);
        return;
      default:
        return;
    }
  }

  /** Summarize both may-act and consequence-free paths over entry-reachable blocks of an action. */
  #summarizeAction(fnId: string): ActionSummary {
    const cached = this.#summaries.get(fnId);
    if (cached) return cached;
    if (this.#summarizing.has(fnId)) {
      return { mayAct: false, mayBeFree: true, unexplained: null };
    }
    const fn = this.#fns.get(fnId);
    if (!fn) return { mayAct: true, mayBeFree: false, unexplained: null };
    this.#summarizing.add(fnId);
    try {
      const blocks = new Map(this.#reachableBlocks(fn).map((block) => [block.id, block]));
      if (!blocks.has(fn.entry)) {
        const empty: ActionSummary = { mayAct: false, mayBeFree: true, unexplained: null };
        this.#summaries.set(fnId, empty);
        return empty;
      }
      interface BlockEffect {
        readonly mayAct: boolean;
        readonly mustAct: boolean;
        readonly lastActingInvoke:
          | { readonly fn: string; readonly summary: ActionSummary }
          | undefined;
      }
      const effectCache = new Map<string, BlockEffect>();
      const blockEffect = (block: Block): BlockEffect => {
        const known = effectCache.get(block.id);
        if (known) return known;
        let mustAct = block.end.kind === 'await' || block.end.kind === 'fail';
        let mayAct = mustAct;
        let lastActingInvoke: { readonly fn: string; readonly summary: ActionSummary } | undefined;
        for (const instruction of block.instructions) {
          switch (instruction.kind) {
            case 'emit':
              mayAct = true;
              mustAct = true;
              break;
            case 'write':
              if (this.#observed.has(instruction.target)) {
                mayAct = true;
                mustAct = true;
              }
              break;
            case 'start':
              if (this.#effective.has(instruction.task)) {
                mayAct = true;
                mustAct = true;
              }
              break;
            case 'cancel':
              if (
                this.#startableTasks.has(instruction.task) &&
                this.#effective.has(instruction.task)
              ) {
                mayAct = true;
                mustAct = true;
              }
              break;
            case 'invoke': {
              const summary = this.#summarizeAction(instruction.fn);
              if (summary.mayAct) {
                mayAct = true;
                lastActingInvoke = { fn: instruction.fn, summary };
              }
              if (!summary.mayBeFree) mustAct = true;
              break;
            }
            default:
              break;
          }
        }
        const info: BlockEffect = { mayAct, mustAct, lastActingInvoke };
        effectCache.set(block.id, info);
        return info;
      };
      const some = new Map<string, boolean>();
      const canBeFree = new Map<string, boolean>();
      const free = new Map<string, readonly string[] | null>();
      const mayAct = (id: string): boolean => {
        const known = some.get(id);
        if (known !== undefined) return known;
        const block = blocks.get(id)!;
        const result =
          blockEffect(block).mayAct || outgoingEdges(block).some((next) => mayAct(next.edge.block));
        some.set(id, result);
        return result;
      };
      const mayBeFree = (id: string): boolean => {
        const known = canBeFree.get(id);
        if (known !== undefined) return known;
        const block = blocks.get(id)!;
        let result = false;
        if (!blockEffect(block).mustAct) {
          const nexts = outgoingEdges(block);
          result = nexts.length === 0 || nexts.some((next) => mayBeFree(next.edge.block));
        }
        canBeFree.set(id, result);
        return result;
      };
      const step = (block: Block, label: string, to: string) =>
        `${this.#name(fn.binding.id)}:${block.id} ${label} -> ${to}`;
      const toEnd = (id: string): string[] => {
        const block = blocks.get(id)!;
        const next = outgoingEdges(block)[0];
        return next
          ? [step(block, next.label, next.edge.block), ...toEnd(next.edge.block)]
          : [`${this.#name(fn.binding.id)}:${block.id} ${block.end.kind} without consequence`];
      };
      // The decision that makes a path consequence-free is the edge into a region where
      // no path can act. A visible condition at that decision explains the no-op.
      const unexplained = (id: string): readonly string[] | null => {
        if (free.has(id)) return free.get(id)!;
        const block = blocks.get(id)!;
        const info = blockEffect(block);
        let result: readonly string[] | null = null;
        if (!info.mustAct) {
          const nexts = outgoingEdges(block);
          const afterMayAct = nexts.some((next) => mayAct(next.edge.block));
          if (!afterMayAct) {
            if (info.lastActingInvoke) {
              const callee = info.lastActingInvoke.summary;
              if (callee.unexplained) {
                const suffix = nexts.length
                  ? [
                      step(block, nexts[0]!.label, nexts[0]!.edge.block),
                      ...toEnd(nexts[0]!.edge.block),
                    ]
                  : [
                      `${this.#name(fn.binding.id)}:${block.id} ${block.end.kind} without consequence`,
                    ];
                result = [
                  `${this.#name(fn.binding.id)}:${block.id} invoke ${JSON.stringify(this.#name(info.lastActingInvoke.fn))}`,
                  ...callee.unexplained,
                  ...suffix,
                ];
              }
            } else {
              result = toEnd(id);
            }
          } else {
            for (const next of nexts) {
              if (result) break;
              if (mayAct(next.edge.block)) {
                const rest = unexplained(next.edge.block);
                if (rest) result = [step(block, next.label, next.edge.block), ...rest];
              } else if (!this.#guardObservable(next.guard, fn)) {
                result = [step(block, next.label, next.edge.block), ...toEnd(next.edge.block)];
              }
            }
          }
        }
        free.set(id, result);
        return result;
      };
      const summary: ActionSummary = {
        mayAct: mayAct(fn.entry),
        mayBeFree: mayBeFree(fn.entry),
        unexplained: unexplained(fn.entry),
      };
      this.#summaries.set(fnId, summary);
      return summary;
    } finally {
      this.#summarizing.delete(fnId);
    }
  }

  findings(): GeneratedFinding[] {
    const body = this.#body;
    const found: GeneratedFinding[] = [];
    for (const { element, root } of this.#view.unconnected) {
      found.push(
        root
          ? {
              kind: 'dead-control',
              ruleId: 'generated/dead-control',
              severity: 'error',
              component: body.id,
              source: element.source,
              message:
                'The root button has no press connection, so pressing it has no consequence. Connect an action with def.event.on.',
              witness: ['button has no activation connection'],
            }
          : {
              kind: 'unconnectable-control',
              ruleId: 'generated/unconnectable-control',
              severity: 'info',
              component: body.id,
              source: element.source,
              message:
                'A nested raw button has no press connection in current source authoring (producer/component.ts wires def.event.on press.commit only to a root button, even though IR v5 ElementView.activate supports nested elements), and parent subscription to a ChildView public event is not yet defined in IR v5. This is a compiler-missing capability, not an author error.',
              witness: ['nested button has no activation connection'],
            }
      );
    }
    for (const element of this.#view.activations) {
      const fn = this.#fns.get(element.activate!);
      if (!fn) continue;
      const { mayAct: some, unexplained: witness } = this.#summarizeAction(fn.binding.id);
      const head = `${element.tag} activates ${JSON.stringify(fn.binding.name)}`;
      if (!some) {
        found.push({
          kind: 'dead-control',
          ruleId: 'generated/dead-control',
          severity: 'error',
          component: body.id,
          source: element.source,
          message: `The ${element.tag} activates ${JSON.stringify(fn.binding.name)}, which has no observable consequence on any path: no displayed or published state change, task, extern call, failure or public event.`,
          witness: [head, ...(witness ?? [])],
        });
      } else if (witness) {
        found.push({
          kind: 'unobserved-branch',
          ruleId: 'generated/unobserved-branch',
          severity: 'warning',
          component: body.id,
          source: element.source,
          message: `A path of ${JSON.stringify(fn.binding.name)} ends without an observable consequence, and no observable condition explains it.`,
          witness: [head, ...witness],
        });
      }
    }
    const written = new Map<string, string[]>();
    for (const fn of body.behaviors) {
      if (!this.#reachableBehaviors.has(fn.binding.id)) continue;
      for (const block of this.#reachableBlocks(fn)) {
        for (const instruction of block.instructions) {
          if (instruction.kind !== 'write') continue;
          const writers = written.get(instruction.target) ?? [];
          if (!writers.includes(fn.binding.id)) writers.push(fn.binding.id);
          written.set(instruction.target, writers);
        }
      }
    }
    for (const field of body.fields) {
      if (field.kind !== 'state') continue;
      const writers = written.get(field.binding.id);
      if (!writers || this.#observed.has(field.binding.id)) continue;
      found.push({
        kind: 'dead-store',
        ruleId: 'generated/dead-store',
        severity: 'warning',
        component: body.id,
        source: field.binding.source,
        message: `State ${JSON.stringify(field.binding.name)} is written but no view region, projection, Context provider or effective action/task reads it.`,
        witness: writers.map((id) => `${this.#name(id)} writes ${field.binding.name}`),
      });
    }
    const fieldById = new Map(body.fields.map((field) => [field.binding.id, field]));
    const viewReads = new Set(this.#view.regions.flatMap((fn) => this.#deps(fn)));
    const directlyMutable = (id: string): boolean =>
      body.props.some((prop) => prop.id === id) ||
      body.consumes.some((read) => read.binding.id === id) ||
      written.has(id);
    const snapshotCache = new Map<string, readonly string[]>();
    const snapshotWitness = (fieldId: string, seen = new Set<string>()): readonly string[] => {
      const cached = snapshotCache.get(fieldId);
      if (cached !== undefined) return cached;
      if (seen.has(fieldId)) return [];
      seen.add(fieldId);
      const field = fieldById.get(fieldId);
      if (!field || (field.kind === 'state' && written.has(field.binding.id))) return [];
      const steps: string[] = [];
      for (const dep of this.#deps(field.init)) {
        if (directlyMutable(dep)) {
          steps.push(`${field.binding.name} initialized from ${dep}`);
        } else {
          const upstream = snapshotWitness(dep, seen);
          if (upstream.length) {
            const depField = fieldById.get(dep);
            steps.push(`${field.binding.name} initialized from ${depField?.binding.name ?? dep}`);
            for (const step of upstream) {
              if (!steps.includes(step)) steps.push(step);
            }
          }
        }
      }
      snapshotCache.set(fieldId, steps);
      return steps;
    };
    for (const field of body.fields) {
      if (!viewReads.has(field.binding.id)) continue;
      if (field.kind === 'state' && written.has(field.binding.id)) continue;
      const witness = snapshotWitness(field.binding.id);
      if (!witness.length) continue;
      found.push({
        kind: 'snapshot-read',
        ruleId: 'generated/snapshot-read',
        severity: 'info',
        component: body.id,
        source: field.binding.source,
        message: `The view reads ${JSON.stringify(field.binding.name)}, which is fixed at creation from changing input; it will not follow later changes. Use a derivation to follow them.`,
        witness,
      });
    }
    return found;
  }
}

/** Read-only verification of an admitted unit; it never changes the IR. */
export function verifyGenerated(ir: ComponentIR): GeneratedVerification {
  const findings = [ir, ...ir.components].flatMap((body) => new BodyVerifier(body).findings());
  return { findings, rejected: findings.some((item) => item.severity === 'error') };
}
