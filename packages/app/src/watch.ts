import { statSync, watch as watchDirectory, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { discoveredUnits, scanSources, type Project } from './project.ts';
import { Session, type UnitResult } from './session.ts';

export type WatchEvent =
  /** A unit compiled. `unit.status` tells whether its file changed. */
  | { type: 'built'; unit: UnitResult }
  /** A unit failed and keeps its last good output. */
  | { type: 'failed'; unit: UnitResult }
  /** A source left the project. `output` is the recorded file deleted for it, if any. */
  | { type: 'removed'; source: string; output: string | null }
  /** The first build finished and changes are being watched. */
  | { type: 'ready'; ok: boolean; units: number }
  /** A batch could not finish, for example because the record could not be written. */
  | { type: 'error'; error: unknown };

export interface WatchOptions {
  onEvent?: (event: WatchEvent) => void;
  /** Quiet time that ends a burst of file events. Default: 40 ms. */
  debounceMs?: number;
}

export interface Watcher {
  close(): Promise<void>;
}

function isWithin(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Build once, then recompile the units whose source closure contains a changed file.
 * Resolves after the first build, when the `ready` event has been delivered. */
export async function watch(project: Project, options: WatchOptions = {}): Promise<Watcher> {
  const debounceMs = options.debounceMs ?? 40;
  const emit = (event: WatchEvent) => options.onEvent?.(event);
  const session = await Session.open(project);
  const watchers = new Map<string, FSWatcher>();
  const dirty = new Set<string>();
  let sourceDirectories = new Set<string>();
  let rescan = false;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let pendingSince: number | undefined;
  let chain: Promise<void> = Promise.resolve();

  const schedule = () => {
    // A steady stream of events still flushes: the wait never exceeds ten quiet times.
    const now = performance.now();
    pendingSince ??= now;
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        pendingSince = undefined;
        chain = chain.then(flush).catch((error) => void emit({ type: 'error', error }));
      },
      Math.max(0, Math.min(debounceMs, pendingSince + debounceMs * 10 - now))
    );
  };

  const onChange = (directory: string, name: string | null) => {
    if (closed) return;
    const changed = name === null ? null : path.join(directory, name);
    for (const { unit, dependencies } of session.states()) {
      const affected =
        changed === null
          ? [...dependencies].some((file) => path.dirname(file) === directory)
          : dependencies.has(changed);
      if (affected) dirty.add(unit.key);
    }
    if (
      project.discover &&
      sourceDirectories.has(directory) &&
      (changed === null ||
        changed.endsWith('.proto.ts') ||
        sourceDirectories.has(changed) ||
        statSync(changed, { throwIfNoEntry: false })?.isDirectory())
    ) {
      rescan = true;
    }
    if (dirty.size || rescan) schedule();
  };

  /** Watch directories, not files: an editor that saves by rename replaces the file. */
  const sync = () => {
    // A batch that was running when close() was called must not watch again.
    if (closed) return;
    const wanted = new Set<string>();
    if (project.discover) {
      sourceDirectories = new Set(scanSources(project.root, project.outDir).directories);
      for (const directory of sourceDirectories) wanted.add(directory);
    }
    for (const { inputs, dependencies } of session.states()) {
      for (const file of inputs) wanted.add(path.dirname(file));
      // A lookup that found nothing matters where the project can create the file.
      for (const file of dependencies) {
        if (isWithin(project.root, path.dirname(file))) wanted.add(path.dirname(file));
      }
    }
    for (const [directory, watcher] of watchers) {
      if (wanted.has(directory)) continue;
      watcher.close();
      watchers.delete(directory);
    }
    for (const directory of wanted) {
      if (watchers.has(directory)) continue;
      try {
        const watcher = watchDirectory(directory, (_event, name) => onChange(directory, name));
        watcher.on('error', () => {
          watcher.close();
          watchers.delete(directory);
        });
        watchers.set(directory, watcher);
      } catch {
        // The directory does not exist. Its parent reports when it appears.
      }
    }
  };

  const report = (units: UnitResult[]) => {
    for (const unit of units) emit({ type: unit.status === 'failed' ? 'failed' : 'built', unit });
  };

  const flush = async () => {
    if (closed) return;
    const before = new Map([...session.states()].map(({ unit }) => [unit.key, unit]));
    if (rescan) {
      rescan = false;
      const units = discoveredUnits(project);
      session.setUnits(units);
      for (const unit of units) if (!before.has(unit.key)) dirty.add(unit.key);
    }
    const keys = [...dirty];
    dirty.clear();
    report(await session.run(keys));
    // Deleting after the batch lets a moved source overwrite its file instead of losing it first.
    const pruned = new Map((await session.prune()).map((item) => [item.key, item.output]));
    const current = new Set(session.keys());
    for (const [key, unit] of before) {
      if (!current.has(key)) {
        emit({ type: 'removed', source: unit.source, output: pruned.get(key) ?? null });
      }
    }
    sync();
  };

  // The source tree is watched before the first compile reads it, so no edit is missed.
  sync();
  chain = chain.then(async () => {
    const units = await session.run(session.keys());
    report(units);
    for (const { source, output } of await session.prune())
      emit({ type: 'removed', source, output });
    sync();
    emit({
      type: 'ready',
      ok: units.every((unit) => unit.status !== 'failed'),
      units: units.length,
    });
  });
  try {
    await chain;
  } catch (error) {
    for (const watcher of watchers.values()) watcher.close();
    throw error;
  }

  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
      await chain;
    },
  };
}
