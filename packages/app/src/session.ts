import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  emitPrepared,
  OUTPUT_EXTENSIONS,
  prepareSource,
  type Compilation,
  type FailureKind,
  type PreparedUnit,
  type Seen,
  type UnitDiagnostic,
} from './compile.ts';
import type { ProtoTarget } from './config.ts';
import {
  occupied,
  publish,
  readRecord,
  RECORD_FILE,
  writeRecord,
  type RecordEntry,
} from './outputs.ts';
import { projectPath, unitKey, type Project, type Unit } from './project.ts';

export interface UnitResult {
  /** Absolute source path. */
  source: string;
  exportName: string;
  target: ProtoTarget;
  /** A Context key or anatomy family that units import, not a unit of the project. */
  shared?: true;
  /** The unit's file in `outDir`: the one just produced, or the last good one a failed unit keeps. */
  output: string | null;
  status: 'written' | 'unchanged' | 'failed';
  /** Present when `status` is `failed`. */
  failure?: FailureKind;
  /** Why the unit failed, or the warnings of one that did not. */
  diagnostics: UnitDiagnostic[];
  /** Time spent compiling and writing this unit. */
  ms: number;
}

/** A unit that left the project, and the recorded output deleted for it. */
export interface RemovedOutput {
  source: string;
  output: string | null;
}

export interface UnitState {
  unit: Unit;
  /** Existing files the unit was last compiled from. */
  inputs: Set<string>;
  /** Every path whose change can alter the unit's result, with what the last compile saw there. */
  dependencies: Map<string, Seen>;
}

type Failure = {
  failure: FailureKind;
  diagnostics: UnitDiagnostic[];
  reason?: 'collision' | 'unmanaged';
};
type Compiled = Extract<Compilation, { ok: true }>;

interface PlannedUnit {
  unit: Unit;
  result: Compilation;
  output: string | null;
  previous: RecordEntry | undefined;
  respelled: string | undefined;
  failure: Failure | undefined;
  elapsed: number;
}

/** File names that differ only in case are one file on the default macOS and Windows volumes. */
const fold = (file: string) => file.toLowerCase();

function describe(root: string, unit: Unit): string {
  const exported = unit.exportName === 'default' ? '' : `#${unit.exportName}`;
  return `${projectPath(root, unit.source)}${exported} (${unit.target})`;
}

async function real(file: string): Promise<string> {
  try {
    return await realpath(file);
  } catch {
    return file;
  }
}

/** The name under which `directory` holds what is at the path of `file`: `file` itself, or
 * another spelling of it on a volume that ignores case. Nothing when no file is there. */
async function spelling(directory: string, file: string): Promise<string | undefined> {
  try {
    await lstat(path.join(directory, file));
    const names = await readdir(directory);
    return names.includes(file) ? file : (names.find((name) => fold(name) === fold(file)) ?? file);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : file;
  }
}

/** The units of one project, what each was compiled from, and the record of what was written. */
export class Session {
  readonly project: Project;
  /** Physical inputs behind logical paths in the latest output safety scan. */
  readonly aliases = new Map<string, string>();
  readonly #units = new Map<string, UnitState>();
  readonly #record: Map<string, RecordEntry>;
  /** All record keys for a case-folded output, including units awaiting pruning. */
  readonly #owners = new Map<string, Set<string>>();
  /** Units that compiled and were refused their output file. Every later batch plans each
   * again with the result it already has, because what stood in its way may be gone. */
  readonly #refused = new Map<string, { result: Compiled; reason: string }>();
  /** Modules of shared declarations, and the units whose last output imports each. */
  readonly #shared = new Map<string, { state: UnitState; users: Set<string> }>();
  readonly #imports = new Map<string, string[]>();
  /** A failed component may still import shared declarations through its last written output. */
  readonly #stale = new Set<string>();
  /** The record differs from the file on disk. A write that fails is tried again by the
   * next batch, or a later run would not know the files this one wrote. */
  #unsaved = false;

  private constructor(project: Project, record: Map<string, RecordEntry>) {
    this.project = project;
    this.#record = record;
    for (const [key, entry] of record) this.#claim(key, fold(entry.file));
    this.setUnits(project.units);
  }

  static async open(project: Project): Promise<Session> {
    const record = new Map<string, RecordEntry>();
    for (const entry of await readRecord(project.outDir)) {
      record.set(unitKey(entry.source, entry.export, entry.target, entry.shared), entry);
    }
    return new Session(project, record);
  }

  keys(): string[] {
    return [...this.#units.keys()];
  }

  states(): IterableIterator<UnitState> {
    return this.#units.values();
  }

  /** Replace the unit set. A unit that stays keeps what is known about it. */
  setUnits(units: readonly Unit[]): void {
    const next = new Map<string, UnitState>();
    for (const unit of units) {
      next.set(
        unit.key,
        this.#units.get(unit.key) ?? {
          unit,
          inputs: new Set([unit.source]),
          dependencies: new Map([[unit.source, {}]]),
        }
      );
    }
    this.#units.clear();
    for (const [key, state] of next) this.#units.set(key, state);
    const gone = (key: string) => !next.has(key);
    for (const key of this.#refused.keys())
      if (gone(key) && !this.#shared.has(key)) this.#refused.delete(key);
    for (const key of this.#stale) if (gone(key)) this.#stale.delete(key);
    for (const key of this.#imports.keys()) if (gone(key)) this.#releaseImports(key);
  }

  /** Marks the result of a shared declaration's module. */
  mark(unit: Unit): { shared?: true } {
    return this.#shared.has(unit.key) ? { shared: true } : {};
  }

  #state(key: string): UnitState | undefined {
    return this.#units.get(key) ?? this.#shared.get(key)?.state;
  }

  #releaseImports(key: string): void {
    const imports = this.#imports.get(key);
    if (!imports) return;
    for (const id of imports) this.#shared.get(id)!.users.delete(key);
    this.#imports.delete(key);
  }

  /** The modules that this unit's new output imports, each compiled once for all its users. */
  #share(unit: Unit, result: Compiled): Map<UnitState, Compiled> {
    this.#releaseImports(unit.key);
    const modules = new Map<UnitState, Compiled>();
    if (!result.shared?.length) return modules;
    const imports: string[] = [];
    this.#imports.set(unit.key, imports);
    for (const { source, exportName, name, text } of result.shared) {
      const key = unitKey(projectPath(this.project.root, source), exportName, unit.target, true);
      let shared = this.#shared.get(key);
      if (!shared) {
        const state: UnitState = {
          unit: { ...unit, key, source, exportName, name },
          inputs: new Set([source]),
          dependencies: new Map(),
        };
        this.#shared.set(key, (shared = { state, users: new Set() }));
      }
      imports.push(key);
      shared.users.add(unit.key);
      modules.set(shared.state, {
        ok: true,
        name,
        text,
        inputs: [source],
        dependencies: shared.state.dependencies,
      });
    }
    return modules;
  }

  #output(entry: RecordEntry): string {
    return path.join(this.project.outDir, entry.file);
  }

  async #save(): Promise<void> {
    if (!this.#unsaved) return;
    await writeRecord(this.project.outDir, [...this.#record.values()]);
    this.#unsaved = false;
  }

  #claim(key: string, name: string): void {
    let owners = this.#owners.get(name);
    if (!owners) this.#owners.set(name, (owners = new Set()));
    owners.add(key);
  }

  /** A successful write can free a name for a later unit in this same plan. */
  #setRecord(key: string, next?: RecordEntry): void {
    const previous = this.#record.get(key);
    const from = previous && fold(previous.file);
    const to = next && fold(next.file);
    if (from !== to) {
      if (from !== undefined) {
        const owners = this.#owners.get(from)!;
        owners.delete(key);
        if (!owners.size) this.#owners.delete(from);
      }
      if (to !== undefined) this.#claim(key, to);
    }
    if (next) this.#record.set(key, next);
    else this.#record.delete(key);
    this.#unsaved = true;
  }

  /** True when the record lists exactly this file name. Whether two units would write one
   * file is decided with case folded. Whether a file on disk is the tool's is not. */
  #lists(file: string, except?: string): boolean {
    const owners = this.#owners.get(fold(file));
    if (!owners) return false;
    for (const key of owners) {
      if (key !== except && this.#record.get(key)!.file === file) return true;
    }
    return false;
  }

  /** Delete a file that the record listed, unless an entry still lists it. On a volume that
   * ignores case its path can reach a file under another spelling, which is another unit's
   * or the application's, and that file stays. */
  async #discard(file: string, except?: string): Promise<'deleted' | 'kept' | 'failed'> {
    if (this.#lists(file, except)) return 'kept';
    try {
      const there = await spelling(this.project.outDir, file);
      if (there !== undefined && there !== file) return 'kept';
      await rm(path.join(this.project.outDir, file), { force: true });
      return 'deleted';
    } catch {
      return 'failed';
    }
  }

  /** Every file a unit was compiled from, by its path and by its real path. */
  async #sources(): Promise<Map<string, Unit>> {
    const sources = new Map<string, Unit>();
    const resolved = new Map<string, string>();
    this.aliases.clear();
    for (const { unit, inputs } of this.#units.values()) {
      for (const input of inputs) {
        let canonical = resolved.get(input);
        if (canonical === undefined) {
          const physical = await real(input);
          if (physical !== input) this.aliases.set(input, physical);
          canonical = fold(physical);
          resolved.set(input, canonical);
        }
        sources.set(fold(input), unit);
        sources.set(canonical, unit);
      }
    }
    return sources;
  }

  async plan<T>(
    keys: Iterable<string>,
    processUnit: (plan: PlannedUnit) => Promise<{ value: T; outputFailure?: Failure }>,
    audit = false
  ): Promise<T[]> {
    const { root, outDir } = this.project;
    const requested = new Set(keys);
    let batch = [...new Set([...requested, ...this.#refused.keys()])]
      .map((key) => this.#state(key))
      .filter((state): state is UnitState => state !== undefined)
      .sort((a, b) => (a.unit.key < b.unit.key ? -1 : a.unit.key > b.unit.key ? 1 : 0));

    const inBatch = new Set(batch);
    const shared: UnitState[] = [];
    const compiled = new Map<string, Compilation>();
    const elapsed = new Map<string, number>();
    for (let index = 0; index < batch.length; ) {
      const source = batch[index]!.unit.source;
      const prepare = prepareSource(this.project, source, batch[index + 1]?.unit.source === source);
      const pending: { state: UnitState; job: PreparedUnit; prepared: number }[] = [];
      do {
        const state = batch[index++]!;
        const key = state.unit.key;
        if (compiled.has(key)) continue;
        const kept = requested.has(key) ? undefined : this.#refused.get(key);
        if (kept) {
          compiled.set(key, kept.result);
          elapsed.set(key, 0);
          continue;
        }
        const started = performance.now();
        const job = prepare(state.unit);
        state.inputs = new Set(job.inputs);
        state.dependencies = job.dependencies;
        pending.push({ state, job, prepared: performance.now() - started });
      } while (batch[index]?.unit.source === source);

      for (const { state, job, prepared } of pending) {
        // A shared module may already have been produced by an earlier unit in this group.
        if (compiled.has(state.unit.key)) continue;
        const started = performance.now();
        const result = await emitPrepared(this.project, state.unit, job, audit);
        compiled.set(state.unit.key, result);
        elapsed.set(state.unit.key, prepared + performance.now() - started);
        if (!result.ok) continue;
        for (const [module, text] of this.#share(state.unit, result)) {
          if (!compiled.has(module.unit.key) && !inBatch.has(module)) shared.push(module);
          compiled.set(module.unit.key, text);
          elapsed.set(module.unit.key, 0);
          requested.add(module.unit.key);
        }
      }
    }
    batch.push(...shared);

    // A previously blocked declaration may have lost its last importer in this
    // batch. Its cached bytes can no longer claim a newly adoptable file.
    if (this.#refused.size) {
      batch = batch.filter(({ unit: { key } }) => {
        const module = this.#shared.get(key);
        if (!module || module.users.size) return true;
        this.#refused.delete(key);
        compiled.delete(key);
        return false;
      });
    }

    // Only the first other unit can appear in the collision diagnostic.
    type Rivals = { first: Unit; second?: Unit; holder?: Unit; secondHolder?: Unit };
    const planned = new Map<string, Rivals>();
    const files = new Map<string, string>();
    const failures = new Map<string, Failure>();
    const refuse = (unit: Unit, message: string, reason?: Failure['reason']) =>
      failures.set(unit.key, {
        failure: 'configuration',
        reason,
        diagnostics: [{ code: 'output', category: 'configuration', message }],
      });
    const contested = (unit: Unit, other: Unit, file: string) =>
      refuse(
        unit,
        `${describe(root, unit)} and ${describe(root, other)} would both write ${projectPath(root, path.join(outDir, file))}. Give one of them a "name" in the manifest.`,
        'collision'
      );
    for (const { unit } of batch) {
      const result = compiled.get(unit.key)!;
      if (!result.ok) continue;
      const file = `${result.name}.${OUTPUT_EXTENSIONS[unit.target]}`;
      if (file !== path.basename(file) || path.dirname(path.join(outDir, file)) !== outDir) {
        refuse(
          unit,
          `The component name ${JSON.stringify(result.name)} is not a file name in "outDir".`
        );
        continue;
      }
      files.set(unit.key, file);
      const name = fold(file);
      let group = planned.get(name);
      if (!group) planned.set(name, (group = { first: unit }));
      else group.second ??= unit;
      if (this.#owners.get(name)?.has(unit.key)) {
        if (!group.holder) group.holder = unit;
        else group.secondHolder ??= unit;
      }
    }
    const realOutDir = files.size ? await real(outDir) : outDir;
    // Failed units also need their physical watch paths to recover from an edit.
    const sources = await this.#sources();
    /** The tool's file under another spelling of a unit's file name, on a volume that ignores case. */
    const respelled = new Map<string, string>();
    for (const { unit, dependencies } of batch) {
      const result = compiled.get(unit.key)!;
      const file = files.get(unit.key);
      if (file === undefined || !result.ok) continue;
      const output = path.join(outDir, file);
      // Among units that plan one file, the one whose record already lists it keeps it.
      const name = fold(file);
      const group = planned.get(name)!;
      const rival = this.#owners.get(name)?.has(unit.key)
        ? group.holder === unit
          ? group.secondHolder
          : group.holder
        : group.first === unit
          ? group.second
          : group.first;
      if (rival) {
        contested(unit, rival, file);
        continue;
      }
      const source = sources.get(fold(output)) ?? sources.get(fold(path.join(realOutDir, file)));
      if (source) {
        refuse(
          unit,
          `${projectPath(root, output)} is a source file of ${describe(root, source)}. Change "outDir" or the unit's "name" so that generated source does not replace it.`,
          'collision'
        );
        continue;
      }
      // A file the record does not list is the application's, unless it already holds
      // these bytes: then the record was lost and the file is adopted. The record has to
      // list the file by the name it has on disk: where a volume tells case apart,
      // badge.ts is not the recorded Badge.ts.
      const there = await spelling(outDir, file);
      if (there === undefined) continue;
      const held = path.join(outDir, there);
      const blocked = this.#lists(there) ? undefined : await occupied(held, result.text);
      if (blocked) {
        refuse(
          unit,
          `${projectPath(root, held)} exists and ${RECORD_FILE} does not list it, so it is not replaced. Move or delete it, or give ${describe(root, unit)} a "name" in the manifest.`,
          'unmanaged'
        );
        // A shared declaration is emitted through its importers. Only those
        // real units can be watched and compiled again when the obstruction leaves.
        const module = this.#shared.get(unit.key);
        if (module) {
          for (const key of module.users) this.#units.get(key)!.dependencies.set(held, blocked);
        } else dependencies.set(held, blocked);
      } else if (there !== file) respelled.set(unit.key, held);
    }

    /** The other unit that the record lists for a file. None when the unit itself is listed. */
    const holder = (unit: Unit, file: string): Unit | undefined => {
      const owners = this.#owners.get(fold(file));
      if (!owners || owners.has(unit.key)) return undefined;
      for (const key of owners) {
        const state = this.#state(key);
        if (state) return state.unit;
      }
      return undefined;
    };
    // A unit that takes the file of another unit in the batch is written after it.
    const order: UnitState[] = [];
    const visited = new Set<UnitState>();
    const visit = (state: UnitState) => {
      if (visited.has(state)) return;
      visited.add(state);
      const file = files.get(state.unit.key);
      const first = file === undefined ? undefined : holder(state.unit, file);
      if (first && compiled.has(first.key)) visit(this.#state(first.key)!);
      order.push(state);
    };
    // A shared module is written before the outputs that import it.
    for (const state of shared) visit(state);
    for (const state of batch) visit(state);

    const results = new Map<string, T>();
    for (const { unit } of order) {
      const result = compiled.get(unit.key)!;
      const file = files.get(unit.key);
      // A recorded output stays its unit's until that unit has written its own file under
      // another name. It does not move while the unit is outside the batch, fails or is
      // refused. Two units that take each other's file are both written.
      const keeper = file === undefined || failures.has(unit.key) ? undefined : holder(unit, file);
      if (keeper && file !== undefined) {
        if (!files.has(keeper.key)) contested(unit, keeper, file);
        else if (failures.has(keeper.key)) {
          refuse(
            unit,
            `${projectPath(root, path.join(outDir, file))} is still the output of ${describe(root, keeper)}, whose new file was not written. ${describe(root, unit)} is built once it is.`,
            'collision'
          );
        }
      }
      const refusal = failures.get(unit.key);
      const reason = refusal?.diagnostics[0]?.message;
      const earlier = this.#refused.get(unit.key)?.reason;
      if (result.ok && reason !== undefined) this.#refused.set(unit.key, { result, reason });
      else this.#refused.delete(unit.key);
      // Still refused for the reason that was reported.
      if (reason !== undefined && reason === earlier && !requested.has(unit.key)) continue;
      const { value, outputFailure } = await processUnit({
        unit,
        result,
        output: file === undefined ? null : path.join(outDir, file),
        previous: this.#record.get(unit.key),
        respelled: respelled.get(unit.key),
        failure: refusal ?? (result.ok ? undefined : result),
        elapsed: elapsed.get(unit.key)!,
      });
      results.set(unit.key, value);
      if (outputFailure) failures.set(unit.key, outputFailure);
    }
    return batch
      .filter(({ unit }) => results.has(unit.key))
      .map(({ unit }) => results.get(unit.key)!);
  }

  async run(keys: Iterable<string>): Promise<UnitResult[]> {
    const replaced: string[] = [];
    const results = await this.plan<UnitResult>(keys, async (plan) => {
      const { unit, result, output, previous, elapsed } = plan;
      const base = {
        source: unit.source,
        exportName: unit.exportName,
        target: unit.target,
        ...this.mark(unit),
      };
      let failure = plan.failure;
      const started = performance.now();
      if (!failure && result.ok && output !== null) {
        try {
          const status = await publish(output, result.text, plan.respelled);
          const file = path.basename(output);
          if (previous?.file !== file) {
            if (previous) replaced.push(previous.file);
            this.#setRecord(unit.key, {
              file,
              source: projectPath(this.project.root, unit.source),
              export: unit.exportName,
              target: unit.target,
              ...this.mark(unit),
            });
          }
          this.#stale.delete(unit.key);
          return {
            value: {
              ...base,
              output,
              status,
              diagnostics: result.warnings ?? [],
              ms: Math.round(elapsed + performance.now() - started),
            },
          };
        } catch (error) {
          failure = {
            failure: 'compile',
            diagnostics: [
              {
                code: 'output',
                category: 'output',
                message: `Cannot write ${projectPath(this.project.root, output)}: ${error instanceof Error ? error.message : String(error)}`,
              },
            ],
          };
        }
      }
      if (!base.shared) this.#stale.add(unit.key);
      return {
        value: {
          ...base,
          output: previous ? this.#output(previous) : null,
          status: 'failed' as const,
          failure: failure!.failure,
          diagnostics: failure!.diagnostics,
          ms: Math.round(elapsed + performance.now() - started),
        },
        outputFailure: failure,
      };
    });
    for (const file of replaced) await this.#discard(file);
    await this.#save();
    return results;
  }

  /** Delete the recorded output of every unit that left the project. A file the record
   * does not list is never deleted. */
  async prune(): Promise<Array<RemovedOutput & { key: string }>> {
    const removed: Array<RemovedOutput & { key: string }> = [];
    for (const [key, entry] of this.#record) {
      if (this.#units.has(key)) continue;
      if (entry.shared && (this.#shared.get(key)?.users.size || this.#stale.size)) continue;
      // Another unit may already own the same file after a rename. Otherwise
      // keep the record when deletion fails so a later batch can retry it.
      const outcome = await this.#discard(entry.file, key);
      if (outcome !== 'failed') this.#setRecord(key);
      removed.push({
        key,
        source: path.resolve(this.project.root, entry.source),
        output: outcome === 'deleted' ? this.#output(entry) : null,
      });
    }
    // A declaration whose first write failed may never have had a record to prune.
    for (const [key, module] of this.#shared) {
      if (!module.users.size && !this.#record.has(key) && !this.#refused.has(key))
        this.#shared.delete(key);
    }
    await this.#save();
    return removed;
  }
}

export interface BuildResult {
  /** True when no unit failed. */
  ok: boolean;
  units: UnitResult[];
  removed: RemovedOutput[];
}

/** Compile every unit once, write what changed and delete the recorded output of removed units. */
export async function build(project: Project): Promise<BuildResult> {
  const session = await Session.open(project);
  const units = await session.run(session.keys());
  const removed = (await session.prune()).map(({ source, output }) => ({ source, output }));
  return { ok: units.every((unit) => unit.status !== 'failed'), units, removed };
}
