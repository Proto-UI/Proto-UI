import { createHash } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  statSync,
  watch as watchDirectory,
  type FSWatcher,
} from 'node:fs';
import path from 'node:path';
import type { Seen } from './compile.ts';
import { discoveredUnits, projectPath, scanSources, type Project } from './project.ts';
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
  /** A batch could not finish, for example because the record could not be written, or a
   * directory could not be watched. */
  | { type: 'error'; error: unknown };

export interface WatchOptions {
  onEvent?: (event: WatchEvent) => void;
}

export interface Watcher {
  /** Stop watching. Until then the watcher keeps the process alive. */
  close(): Promise<void>;
}

/** Quiet time that ends a burst of file events. */
const QUIET_MS = 40;

function isWithin(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function entry(file: string) {
  try {
    return statSync(file, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

function linkEntry(file: string) {
  try {
    return lstatSync(file, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

const isDirectory = (file: string) => entry(file)?.isDirectory() ?? false;

/** True when `file` is still what a compile saw there. */
function unchanged(file: string, seen: Seen): boolean {
  const now = entry(file);
  if (seen.file !== undefined && seen.file !== (now?.isFile() ?? false)) return false;
  if (seen.directory !== undefined && seen.directory !== (now?.isDirectory() ?? false)) {
    return false;
  }
  if (seen.present !== undefined || seen.symbolicLink !== undefined) {
    const link = linkEntry(file);
    if (seen.present !== undefined && seen.present !== (link !== undefined)) return false;
    if (
      seen.symbolicLink !== undefined &&
      seen.symbolicLink !== (link?.isSymbolicLink() ?? false)
    ) {
      return false;
    }
  }
  if (seen.sha256 === undefined) return true;
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex') === seen.sha256;
  } catch {
    return false;
  }
}

/** Build once, then recompile the units whose source closure contains a changed file.
 * Resolves after the first build, when the `ready` event has been delivered. */
export async function watch(project: Project, options: WatchOptions = {}): Promise<Watcher> {
  const emit = (event: WatchEvent) => options.onEvent?.(event);
  const session = await Session.open(project);
  const watchers = new Map<string, FSWatcher>();
  const dirty = new Set<string>();
  /** Directories whose watch failed for a reason other than absence. Each is reported once. */
  const unwatchable = new Set<string>();
  let sourceDirectories = new Set<string>();
  /** Wanted directories that do not exist. The nearest directory above each is watched. */
  let awaited = new Set<string>();
  let rescan = false;
  /** A watched directory went away, or an awaited one may be there. */
  let moved = false;
  let ready = false;
  let closed = false;
  let timer: NodeJS.Timeout | undefined;
  let pendingSince: number | undefined;
  let chain: Promise<void> = Promise.resolve();
  // A watch handle keeps the process alive, and a project can have nothing to watch yet.
  const hold = setInterval(() => {}, 2 ** 30);

  const schedule = () => {
    if (!ready || closed) return;
    // A steady stream of events still flushes: the wait never exceeds ten quiet times.
    const now = performance.now();
    pendingSince ??= now;
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        pendingSince = undefined;
        chain = chain.then(flush).catch((error) => void emit({ type: 'error', error }));
      },
      Math.max(0, Math.min(QUIET_MS, pendingSince + QUIET_MS * 10 - now))
    );
  };

  /** Mark the units that read a path directly in `directory`, and the directory's own sources. */
  const touch = (directory: string) => {
    for (const { unit, dependencies } of session.states()) {
      for (const file of dependencies.keys()) {
        if (path.dirname(file) !== directory) continue;
        dirty.add(unit.key);
        break;
      }
    }
    if (project.discover && sourceDirectories.has(directory)) rescan = true;
  };

  /** The watch of a directory that went away sees nothing of one created again at its path.
   * The next batch watches what is there by then. */
  const drop = (directory: string) => {
    watchers.get(directory)?.close();
    watchers.delete(directory);
    moved = true;
    touch(directory);
    schedule();
  };

  const onChange = (directory: string, name: string | null) => {
    if (closed) return;
    // Linux reports the removal of a watched directory as an event with that directory's name.
    if (
      !isDirectory(directory) ||
      (name === path.basename(directory) && !linkEntry(path.join(directory, name)))
    ) {
      drop(directory);
      return;
    }
    if (name === null) {
      moved = true;
      touch(directory);
      schedule();
      return;
    }
    const changed = path.join(directory, name);
    for (const { unit, dependencies } of session.states()) {
      if (dependencies.has(changed)) dirty.add(unit.key);
    }
    if (
      project.discover &&
      sourceDirectories.has(directory) &&
      (changed.endsWith('.proto.ts') || sourceDirectories.has(changed) || isDirectory(changed))
    ) {
      rescan = true;
    }
    if (awaited.has(changed)) moved = true;
    if (dirty.size || rescan || moved) schedule();
  };

  /** Watch directories, not files: an editor that saves by rename replaces the file. */
  const sync = () => {
    // A batch that was running when close() was called must not watch again.
    if (closed) return;
    const wanted = new Set<string>();
    if (project.discover) {
      sourceDirectories = new Set(scanSources(project.root, project.outDir).directories);
      wanted.add(path.join(project.root, 'src'));
      for (const directory of sourceDirectories) wanted.add(directory);
    }
    for (const { inputs, dependencies } of session.states()) {
      for (const file of inputs) wanted.add(path.dirname(file));
      // A lookup that found nothing matters where the project can create the file.
      for (const file of dependencies.keys()) {
        if (isWithin(project.root, path.dirname(file))) wanted.add(path.dirname(file));
      }
    }
    // A project directory that does not exist is seen appearing from the nearest one above it.
    awaited = new Set();
    const present = new Set<string>();
    for (let directory of wanted) {
      while (
        directory !== project.root &&
        isWithin(project.root, directory) &&
        !isDirectory(directory)
      ) {
        awaited.add(directory);
        directory = path.dirname(directory);
      }
      present.add(directory);
    }
    for (const [directory, watcher] of watchers) {
      if (present.has(directory)) continue;
      watcher.close();
      watchers.delete(directory);
    }
    const added = new Set<string>();
    for (const directory of present) {
      if (watchers.has(directory)) continue;
      try {
        const watcher = watchDirectory(directory, (_event, name) => onChange(directory, name));
        watcher.on('error', () => void (closed || drop(directory)));
        watchers.set(directory, watcher);
        unwatchable.delete(directory);
        added.add(directory);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR' || unwatchable.has(directory)) continue;
        unwatchable.add(directory);
        const shown =
          directory !== project.root && isWithin(project.root, directory)
            ? projectPath(project.root, directory)
            : directory;
        emit({
          type: 'error',
          error: new Error(
            `Cannot watch ${shown}: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error }
          ),
        });
      }
    }
    if (!added.size) return;
    // What was read from a directory before its watch started may have changed since.
    for (const { unit, dependencies } of session.states()) {
      for (const [file, seen] of dependencies) {
        if (!added.has(path.dirname(file)) || unchanged(file, seen)) continue;
        dirty.add(unit.key);
        break;
      }
    }
    if (project.discover && [...added].some((directory) => sourceDirectories.has(directory))) {
      rescan = true;
    }
  };

  const report = (units: UnitResult[]) => {
    for (const unit of units) emit({ type: unit.status === 'failed' ? 'failed' : 'built', unit });
  };

  const flush = async () => {
    if (closed) return;
    // A directory that appeared is watched before anything is read from it.
    if (moved || rescan) sync();
    moved = false;
    let removed: Map<string, string> | undefined;
    if (rescan) {
      rescan = false;
      removed = new Map();
      for (const { unit } of session.states()) removed.set(unit.key, unit.source);
      const units = discoveredUnits(project);
      session.setUnits(units);
      for (const unit of units) if (!removed.delete(unit.key)) dirty.add(unit.key);
    }
    const keys = [...dirty];
    dirty.clear();
    report(await session.run(keys));
    // Deleting after the batch lets a moved source overwrite its file instead of losing it first.
    const pruned = await session.prune();
    if (removed?.size) {
      const outputs = new Map(pruned.map((item) => [item.key, item.output]));
      for (const [key, source] of removed) {
        emit({ type: 'removed', source, output: outputs.get(key) ?? null });
      }
    }
    sync();
    if (!closed && (dirty.size || rescan || moved)) schedule();
  };

  // The directory of every unit, and in discovery mode the source tree, is watched before
  // the first compile reads it. A directory that a compile reaches beyond those is watched
  // after the batch, and sync() then compares it with what the compile read.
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
    ready = true;
    if (!closed && (dirty.size || rescan || moved)) schedule();
  });
  const release = () => {
    clearTimeout(timer);
    clearInterval(hold);
    for (const watcher of watchers.values()) watcher.close();
    watchers.clear();
  };
  try {
    await chain;
  } catch (error) {
    closed = true;
    release();
    throw error;
  }

  return {
    async close() {
      closed = true;
      release();
      await chain;
    },
  };
}
