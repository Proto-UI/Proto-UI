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

/** The host's processes that are there now: every process that descends from `shell`,
 * while it runs, and every process whose environment holds `mark`. The mark finds the ones a shell left
 * behind when it ended first, which no longer lead back to it. A process in another
 * session than this one is left out: the host detached it, as a development server
 * detaches the browser it opens, and what a host detaches is the host's to end. */
function family(shell: number | undefined, mark: string): number[] {
  const children = new Map<number, number[]>();
  const sessions = new Map<number, number>();
  const found = shell === undefined ? [] : [shell];
  const add = (pid: number, parent: number, session: number) => {
    children.set(parent, [...(children.get(parent) ?? []), pid]);
    sessions.set(pid, session);
  };
  if (listed) {
    for (const name of readdirSync('/proc')) {
      const entry = /^\d+$/.test(name) ? stat(name) : undefined;
      if (entry) add(Number(name), entry.parent, entry.session);
    }
  } else {
    for (const line of ps('-A', '-o', 'pid=,ppid=,sess=')) {
      const [pid, parent, session] = line.trim().split(/\s+/);
      // Some systems print the session as an address. Only equality matters here.
      if (pid && parent && session) add(Number(pid), Number(parent), parseInt(session, 16));
    }
  }
  for (const parent of found) found.push(...(children.get(parent) ?? []));
  const own = sessions.get(process.pid);
  const marked = (pid: number): boolean => {
    try {
      return readFileSync(`/proc/${pid}/environ`, 'utf8').includes(mark);
    } catch {
      return false;
    }
  };
  const known = new Set(found);
  if (listed) {
    for (const [pid, session] of sessions) {
      if (session === own && !known.has(pid) && marked(pid)) found.push(pid);
    }
  } else {
    // `e` prints each process's environment after its command.
    for (const line of ps('axeww', '-o', 'pid=,command=')) {
      const pid = Number.parseInt(line, 10);
      if (pid && !known.has(pid) && line.includes(mark)) found.push(pid);
    }
  }
  return found.filter((pid) => pid !== process.pid && sessions.get(pid) === own);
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
