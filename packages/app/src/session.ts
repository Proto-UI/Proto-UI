import { realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  compileUnit,
  OUTPUT_EXTENSIONS,
  type Compilation,
  type FailureKind,
  type UnitDiagnostic,
} from './compile.ts';
import type { ProtoTarget } from './config.ts';
import { publish, readRecord, writeRecord, type RecordEntry } from './outputs.ts';
import { projectPath, type Project, type Unit } from './project.ts';

export interface UnitResult {
  /** Absolute source path. */
  source: string;
  exportName: string;
  target: ProtoTarget;
  /** The unit's file in `outDir`: the one just produced, or the last good one a failed unit keeps. */
  output: string | null;
  status: 'written' | 'unchanged' | 'failed';
  /** Present when `status` is `failed`. */
  failure?: FailureKind;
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
  inputs: Set<string>;
  dependencies: Set<string>;
}

type Failure = { failure: FailureKind; diagnostics: UnitDiagnostic[] };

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

/** The units of one project, what each was compiled from, and the record of what was written. */
export class Session {
  readonly project: Project;
  readonly #units = new Map<string, UnitState>();
  readonly #record: Map<string, RecordEntry>;

  private constructor(project: Project, record: Map<string, RecordEntry>) {
    this.project = project;
    this.#record = record;
    this.setUnits(project.units);
  }

  static async open(project: Project): Promise<Session> {
    const record = new Map<string, RecordEntry>();
    for (const entry of await readRecord(project.outDir)) {
      record.set(`${entry.source}#${entry.export}@${entry.target}`, entry);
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
          dependencies: new Set([unit.source]),
        }
      );
    }
    this.#units.clear();
    for (const [key, state] of next) this.#units.set(key, state);
  }

  #output(entry: RecordEntry): string {
    return path.join(this.project.outDir, entry.file);
  }

  #owned(file: string): boolean {
    for (const entry of this.#record.values()) if (fold(entry.file) === fold(file)) return true;
    return false;
  }

  async #remove(file: string): Promise<boolean> {
    try {
      await rm(path.join(this.project.outDir, file), { force: true });
      return true;
    } catch {
      return false;
    }
  }

  /** Every file a unit was compiled from, by its path and by its real path. */
  async #sources(): Promise<Map<string, Unit>> {
    const sources = new Map<string, Unit>();
    for (const { unit, inputs } of this.#units.values()) {
      for (const input of inputs) {
        sources.set(fold(input), unit);
        sources.set(fold(await real(input)), unit);
      }
    }
    return sources;
  }

  /** Compile the named units, then write the outputs that are safe to write. A unit that
   * fails keeps its recorded output. */
  async run(keys: Iterable<string>): Promise<UnitResult[]> {
    const { root, outDir } = this.project;
    const batch = [...new Set(keys)]
      .map((key) => this.#units.get(key))
      .filter((state): state is UnitState => state !== undefined)
      .sort((a, b) => (a.unit.key < b.unit.key ? -1 : a.unit.key > b.unit.key ? 1 : 0));

    const compiled = new Map<string, Compilation>();
    const elapsed = new Map<string, number>();
    for (const state of batch) {
      const started = performance.now();
      const result = await compileUnit(this.project, state.unit);
      state.inputs = new Set(result.inputs);
      state.dependencies = new Set(result.dependencies);
      compiled.set(state.unit.key, result);
      elapsed.set(state.unit.key, performance.now() - started);
    }

    // A recorded output stays owned by a unit outside this batch, or by one that failed in it.
    const claims = new Map<string, Unit>();
    for (const [key, entry] of this.#record) {
      const state = this.#units.get(key);
      if (state && !compiled.get(key)?.ok) claims.set(fold(entry.file), state.unit);
    }
    const planned = new Map<string, Unit[]>();
    const files = new Map<string, string>();
    const failures = new Map<string, Failure>();
    const refuse = (unit: Unit, message: string) =>
      failures.set(unit.key, {
        failure: 'configuration',
        diagnostics: [{ code: 'output', category: 'configuration', message }],
      });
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
      planned.set(fold(file), [...(planned.get(fold(file)) ?? []), unit]);
    }
    const realOutDir = await real(outDir);
    const sources = await this.#sources();
    for (const { unit } of batch) {
      const file = files.get(unit.key);
      if (file === undefined) continue;
      const output = path.join(outDir, file);
      const other =
        planned.get(fold(file))!.find((candidate) => candidate !== unit) ?? claims.get(fold(file));
      if (other) {
        refuse(
          unit,
          `${describe(root, unit)} and ${describe(root, other)} would both write ${projectPath(root, output)}. Give one of them a "name" in the manifest.`
        );
        continue;
      }
      const source = sources.get(fold(output)) ?? sources.get(fold(path.join(realOutDir, file)));
      if (source) {
        refuse(
          unit,
          `${projectPath(root, output)} is a source file of ${describe(root, source)}. Change "outDir" or the unit's "name" so that generated source does not replace it.`
        );
      }
    }

    const results: UnitResult[] = [];
    const replaced: string[] = [];
    let recordChanged = false;
    for (const { unit } of batch) {
      const result = compiled.get(unit.key)!;
      const base = { source: unit.source, exportName: unit.exportName, target: unit.target };
      let failure = failures.get(unit.key) ?? (result.ok ? undefined : result);
      let status: 'written' | 'unchanged' | undefined;
      const started = performance.now();
      const file = files.get(unit.key);
      if (!failure && result.ok && file !== undefined) {
        try {
          status = await publish(path.join(outDir, file), result.text);
        } catch (error) {
          failure = {
            failure: 'compile',
            diagnostics: [
              {
                code: 'output',
                category: 'output',
                message: `Cannot write ${projectPath(root, path.join(outDir, file))}: ${error instanceof Error ? error.message : String(error)}`,
              },
            ],
          };
        }
      }
      const ms = Math.round(elapsed.get(unit.key)! + performance.now() - started);
      const previous = this.#record.get(unit.key);
      if (status === undefined || file === undefined) {
        results.push({
          ...base,
          output: previous ? this.#output(previous) : null,
          status: 'failed',
          failure: failure!.failure,
          diagnostics: failure!.diagnostics,
          ms,
        });
        continue;
      }
      if (previous?.file !== file) {
        if (previous) replaced.push(previous.file);
        this.#record.set(unit.key, {
          file,
          source: projectPath(root, unit.source),
          export: unit.exportName,
          target: unit.target,
        });
        recordChanged = true;
      }
      results.push({ ...base, output: path.join(outDir, file), status, diagnostics: [], ms });
    }
    for (const file of replaced) if (!this.#owned(file)) await this.#remove(file);
    if (recordChanged) await writeRecord(outDir, [...this.#record.values()]);
    return results;
  }

  /** Delete the recorded output of every unit that left the project. A file the record
   * does not list is never deleted. */
  async prune(): Promise<Array<RemovedOutput & { key: string }>> {
    const removed: Array<RemovedOutput & { key: string }> = [];
    for (const [key, entry] of [...this.#record]) {
      if (this.#units.has(key)) continue;
      this.#record.delete(key);
      const deleted = !this.#owned(entry.file) && (await this.#remove(entry.file));
      removed.push({
        key,
        source: path.resolve(this.project.root, entry.source),
        output: deleted ? this.#output(entry) : null,
      });
    }
    if (removed.length) await writeRecord(this.project.outDir, [...this.#record.values()]);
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
