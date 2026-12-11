import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** How a host process ended: its exit status, or the signal that ended it. */
export interface HostEnd {
  status: number | null;
  signal: NodeJS.Signals | null;
}

export interface HostProcess {
  /** Settles when the command's shell has ended. */
  readonly ended: Promise<HostEnd>;
  /** Ask the host and every process it started to end, and wait until they have.
   * `now` kills what is left without waiting; it may follow a call that is still waiting. */
  stop(now?: boolean): Promise<void>;
}

/** A process that ignores the request to end is killed after this long. */
const STOP_GRACE_MS = 5000;
/** A killed process is gone at once. Waiting longer for one that stays listed would
 * never end. */
const KILLED_WAIT_MS = 1000;
const POLL_MS = 25;

/** Linux lists processes as files. Elsewhere `ps` and a null signal answer instead. */
const listed = existsSync('/proc/self/stat');

interface Listed {
  state: string;
  parent: number;
  session: number;
}

/** The state letter, the parent and the session of a listed process, or nothing when it
 * is gone. */
function stat(pid: number | string): Listed | undefined {
  try {
    // They follow the command name, which can hold spaces and brackets itself.
    const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const [state, parent, , session] = text.slice(text.lastIndexOf(')') + 2).split(' ');
    return { state: state!, parent: Number(parent), session: Number(session) };
  } catch {
    return undefined;
  }
}

function ps(...args: string[]): string[] {
  return (spawnSync('ps', args, { encoding: 'utf8' }).stdout ?? '').split('\n');
}

export interface ProcessSnapshotEntry {
  pid: number;
  parent: number;
  session: string;
}

/** Resolve same-session descendants of `shell` plus any marked stray processes.
 * Sessions are compared as raw strings so 64-bit kernel pointers (macOS/BSD `ps -o sess=`)
 * never collide via 53-bit float truncation. */
export function selectFamilyPids(options: {
  ownPid: number;
  shell: number | undefined;
  entries: readonly ProcessSnapshotEntry[];
  markedPids?: Iterable<number>;
}): number[] {
  const children = new Map<number, number[]>();
  const sessions = new Map<number, string>();
  for (const entry of options.entries) {
    children.set(entry.parent, [...(children.get(entry.parent) ?? []), entry.pid]);
    sessions.set(entry.pid, entry.session);
  }
  const own = sessions.get(options.ownPid);
  if (own === undefined) return [];

  const found: number[] = [];
  const known = new Set<number>();
  const expandFrom = (root: number) => {
    if (root === options.ownPid || known.has(root)) return;
    known.add(root);
    const queue = [root];
    for (let i = 0; i < queue.length; i += 1) {
      const pid = queue[i]!;
      if (sessions.get(pid) === own) found.push(pid);
      for (const child of children.get(pid) ?? []) {
        if (child === options.ownPid || known.has(child) || sessions.get(child) !== own) continue;
        known.add(child);
        queue.push(child);
      }
    }
  };
  if (
    options.shell !== undefined &&
    (sessions.get(options.shell) === own || !sessions.has(options.shell))
  ) {
    expandFrom(options.shell);
  }
  for (const pid of options.markedPids ?? []) {
    if (sessions.get(pid) === own) expandFrom(pid);
  }
  return found;
}

/** The host's processes that are there now: every process that descends from `shell`,
 * while it runs, and every process whose environment holds `mark`. The mark finds the ones a shell left
 * behind when it ended first, which no longer lead back to it. A process in another
 * session than this one is left out: the host detached it, as a development server
 * detaches the browser it opens, and what a host detaches is the host's to end. */
function family(shell: number | undefined, mark: string): number[] {
  const entries: ProcessSnapshotEntry[] = [];
  if (listed) {
    for (const name of readdirSync('/proc')) {
      const entry = /^\d+$/.test(name) ? stat(name) : undefined;
      if (entry)
        entries.push({ pid: Number(name), parent: entry.parent, session: String(entry.session) });
    }
  } else {
    for (const line of ps('-A', '-o', 'pid=,ppid=,sess=')) {
      const [pid, parent, session] = line.trim().split(/\s+/);
      // Some systems print the session as a 64-bit kernel address; keep the raw token intact.
      if (pid && parent && session) {
        entries.push({ pid: Number(pid), parent: Number(parent), session });
      }
    }
  }
  const own = entries.find((entry) => entry.pid === process.pid)?.session;
  if (own === undefined) return [];

  const markedPids: number[] = [];
  if (listed) {
    for (const entry of entries) {
      if (entry.session !== own) continue;
      try {
        if (readFileSync(`/proc/${entry.pid}/environ`, 'utf8').includes(mark)) {
          markedPids.push(entry.pid);
        }
      } catch {
        // Process ended or is unreadable.
      }
    }
  } else {
    // `e` prints each process's environment after its command.
    for (const line of ps('axeww', '-o', 'pid=,command=')) {
      const pid = Number.parseInt(line, 10);
      if (pid && line.includes(mark)) markedPids.push(pid);
    }
  }
  return selectFamilyPids({ ownPid: process.pid, shell, entries, markedPids });
}

/** Signal each process and return the ones that were there to take it. */
function signal(pids: readonly number[], name: NodeJS.Signals | 0): number[] {
  return pids.filter((pid) => {
    try {
      return process.kill(pid, name);
    } catch {
      return false;
    }
  });
}

/** The processes that still run. One that has ended and waits for its parent to collect
 * it does not, and where nothing collects it a signal would find it forever. */
function running(pids: readonly number[]): number[] {
  return listed ? pids.filter((pid) => (stat(pid)?.state ?? 'Z') !== 'Z') : signal(pids, 0);
}

/** Start the host's own command in the project root, as a package script would run:
 * through the shell, with the project's `node_modules/.bin` first on the path. The
 * process shares this one's terminal and its process group, so whatever ends the group
 * ends the host too. */
export function startHost(command: string, root: string, grace = STOP_GRACE_MS): HostProcess {
  const env = { ...process.env };
  // Windows spells the variable `Path`, and a second spelling would hide the first.
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = [path.join(root, 'node_modules', '.bin'), env[key]]
    .filter(Boolean)
    .join(path.delimiter);
  // Every process the host starts inherits this, so a later look finds them by it.
  env.PUI_HOST = randomUUID();
  const mark = `PUI_HOST=${env.PUI_HOST}`;
  const child = spawn(command, { cwd: root, env, shell: true, stdio: 'inherit' });
  const ended = new Promise<HostEnd>((resolve) => {
    child.once('error', () => resolve({ status: 127, signal: null }));
    child.once('exit', (status, signal) => resolve({ status, signal }));
  });

  let hurried = false;
  let stopped: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    if (child.pid === undefined) return;
    if (process.platform === 'win32') {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await ended;
      return;
    }
    // The shell stands between this process and the command, and the command may have
    // children of its own. A signal to the shell alone would leave them running. A shell
    // that has already ended, as after an interrupt typed in the terminal, can have left
    // some behind as well.
    const shell = child.exitCode === null && child.signalCode === null ? child.pid : undefined;
    let left = signal(family(shell, mark), 'SIGTERM');
    const patience = Date.now() + grace;
    while ((left = running(left)).length && !hurried && Date.now() < patience) {
      await delay(POLL_MS);
    }
    left = signal(left, 'SIGKILL');
    const last = Date.now() + KILLED_WAIT_MS;
    while ((left = running(left)).length && Date.now() < last) await delay(POLL_MS);
    await ended;
  };
  return {
    ended,
    stop(now = false) {
      hurried ||= now;
      return (stopped ??= stop());
    },
  };
}
