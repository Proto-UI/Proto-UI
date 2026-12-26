import { createHash } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
  watch as watchDirectory,
  type FSWatcher,
} from 'node:fs';
import path from 'node:path';
import { isTrustedRuntimeImplementationSource } from '@proto.ui/compiler/frontend';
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

/** Observe each link, the directories reached through it and the target or first missing entry.
 * Resolve `..` only after expanding preceding links. A fresh scan is needed after registration. */
function linkRoutes() {
  const routes = new Map<string, string[] | null>();
  const entries = new Map<string, string | boolean>();
  const separator = path.sep === '\\' ? /[\\/]/ : '/';
  return (file: string): string[] | null => {
    const known = routes.get(file);
    if (known !== undefined) return known;
    let directory = path.parse(file).root;
    const pending = file.slice(directory.length).split(separator).reverse();
    let links: string[] | null = null;
    let hops = 0;
    while (pending.length) {
      const part = pending.pop()!;
      if (!part || part === '.') continue;
      if (part === '..') {
        directory = path.dirname(directory);
        continue;
      }
      const next = path.join(directory, part);
      let step = entries.get(next);
      if (step === undefined) {
        const info = linkEntry(next);
        step = info?.isDirectory() ?? false;
        if (info?.isSymbolicLink()) {
          try {
            step = readlinkSync(next);
          } catch {
            // The link disappeared or changed type. Keep watching its parent.
            step = false;
          }
        }
        entries.set(next, step);
      }
      if (typeof step !== 'string') {
        // A swap above the target's parent can leave that parent alive under another name.
        // Only follow the branch beyond the link, excluding common ancestors and volume roots.
        if (links && step && pending.length && !isWithin(next, file)) {
          if (directory !== path.dirname(directory)) links.push(next);
        }
        directory = next;
        if (!step) break;
        continue;
      }
      (links ??= []).push(next);
      // Also bound cycles that grow the unresolved suffix on every hop.
      if (++hops >= 64) {
        routes.set(file, links);
        return links;
      }
      const root = path.parse(step).root;
      if (root) directory = root;
      const parts = step.slice(root.length).split(separator);
      for (let index = parts.length - 1; index >= 0; index--) pending.push(parts[index]!);
    }
    links?.push(directory);
    routes.set(file, links);
    return links;
  };
}

/** Compare every unit's own observations against one synchronous scan of new watches. */
function unchanged(file: string, seen: Seen, observed: Map<string, Seen>): boolean {
  let now = observed.get(file);
  if (!now) observed.set(file, (now = {}));
  if (seen.trustedRuntime !== undefined) {
    now.trustedRuntime ??= isTrustedRuntimeImplementationSource(file);
    if (now.trustedRuntime !== seen.trustedRuntime) return false;
  }
  if (seen.file !== undefined || seen.directory !== undefined) {
    if (now.file === undefined) {
      const info = entry(file);
      now.file = info?.isFile() ?? false;
      now.directory = info?.isDirectory() ?? false;
    }
    if (seen.file !== undefined && seen.file !== now.file) return false;
    if (seen.directory !== undefined && seen.directory !== now.directory) return false;
  }
  if (seen.present !== undefined || seen.symbolicLink !== undefined) {
    if (now.present === undefined) {
      const link = linkEntry(file);
      now.present = link !== undefined;
      now.symbolicLink = link?.isSymbolicLink() ?? false;
    }
    if (seen.present !== undefined && seen.present !== now.present) return false;
    if (seen.symbolicLink !== undefined && seen.symbolicLink !== now.symbolicLink) return false;
  }
  if (seen.sha256 === undefined) return true;
  if (now.sha256 === undefined) {
    try {
      now.sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
    } catch {
      return false;
    }
  }
  return now.sha256 === seen.sha256;
}

/** Build once, then recompile the units whose source closure contains a changed file.
 * Resolves after the first build, when the `ready` event has been delivered. */
export async function watch(project: Project, options: WatchOptions = {}): Promise<Watcher> {
  const emit = (event: WatchEvent) => options.onEvent?.(event);
  const session = await Session.open(project);
  const watchers = new Map<string, FSWatcher>();
  /** A directory may be traversable to a watched child even when its own watch failed. */
  const requestedDirectories = new Set<string>();
  const linkUsers = new Map<string, Set<string>>();
  const watchedRoutes = new WeakMap<Seen, string[] | null>();
  const dirty = new Set<string>();
  /** Report a failed watch once while its directory remains requested. */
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

  const touchLink = (file: string, users: Set<string>) => {
    for (const key of users) dirty.add(key);
    if (!requestedDirectories.has(file)) return;
    // Reopen the whole affected branch before compiling, even if all pathnames still exist.
    // A watch on the displaced directory's inode would miss the next edit.
    for (const [directory, watcher] of watchers) {
      if (!isWithin(file, directory)) continue;
      watcher.close();
      watchers.delete(directory);
    }
    moved = true;
  };

  /** Mark the units that read a path directly in `directory`, and the directory's own sources. */
  const touch = (directory: string) => {
    for (const [file, users] of linkUsers) {
      if (path.dirname(file) === directory) touchLink(file, users);
    }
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
    const users = linkUsers.get(changed);
    if (users) touchLink(changed, users);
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
    const outside = new Set<string>();
    const checkLinks = new Set<string>();
    const routeFor = linkRoutes();
    linkUsers.clear();
    const follow = (file: string, key: string) => {
      wanted.add(path.dirname(file));
      let users = linkUsers.get(file);
      if (!users) linkUsers.set(file, (users = new Set()));
      users.add(key);
    };
    for (const { unit, inputs, dependencies } of session.states()) {
      for (const [file, seen] of dependencies) {
        const directory = path.dirname(file);
        // Resolved package entries can live outside the project alongside speculative probes.
        if (
          seen.resolvedPath === undefined &&
          !inputs.has(file) &&
          (outside.has(directory) || !isWithin(project.root, directory))
        ) {
          outside.add(directory);
          continue;
        }
        let route = watchedRoutes.get(seen);
        if (route === undefined) {
          route = routeFor(file);
          watchedRoutes.set(seen, route);
          if (
            route ||
            seen.linkedRuntime ||
            seen.resolvedPath !== undefined ||
            session.aliases.has(file)
          )
            checkLinks.add(file);
        }
        // Watching a lexical directory through a link would pin its old inode after a move.
        if (route) {
          for (const step of route) follow(step, unit.key);
        } else wanted.add(directory);
      }
    }
    // A project directory that does not exist is seen appearing from the nearest one above it.
    awaited = new Set();
    requestedDirectories.clear();
    for (let directory of wanted) {
      while (
        directory !== project.root &&
        isWithin(project.root, directory) &&
        !isDirectory(directory)
      ) {
        awaited.add(directory);
        directory = path.dirname(directory);
      }
      requestedDirectories.add(directory);
    }
    for (const [directory, watcher] of watchers) {
      if (requestedDirectories.has(directory)) continue;
      watcher.close();
      watchers.delete(directory);
    }
    for (const directory of unwatchable) {
      if (!requestedDirectories.has(directory)) unwatchable.delete(directory);
    }
    const added = new Set<string>();
    for (const directory of requestedDirectories) {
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
    if (!added.size && !checkLinks.size) return;
    // What was read from a directory before its watch started may have changed since.
    const observed = new Map<string, Seen>();
    const registeredRoute = linkRoutes();
    const resolved = new Map<string, string | null>();
    for (const { unit, inputs, dependencies } of session.states()) {
      for (const [file, seen] of dependencies) {
        if (!checkLinks.has(file) && !added.has(path.dirname(file))) continue;
        const before = watchedRoutes.get(seen);
        if (before === undefined) continue;
        const after = registeredRoute(file);
        if (before?.length !== after?.length || before?.some((step, i) => step !== after?.[i])) {
          dirty.add(unit.key);
          break;
        }
        // Resolution and the later output safety scan can observe different targets. Compare
        // both snapshots when present, even if the link was replaced by a regular file.
        const checkInput =
          inputs.has(file) && ((after && seen.sha256 !== undefined) || session.aliases.has(file));
        if (seen.resolvedPath !== undefined || checkInput) {
          let physical = resolved.get(file);
          if (physical === undefined) {
            try {
              physical = realpathSync.native(file);
            } catch {
              physical = null;
            }
            resolved.set(file, physical);
          }
          if (
            (seen.resolvedPath !== undefined && physical !== seen.resolvedPath) ||
            (checkInput && physical !== (session.aliases.get(file) ?? file))
          ) {
            dirty.add(unit.key);
            break;
          }
        }
        if (unchanged(file, seen, observed)) continue;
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
