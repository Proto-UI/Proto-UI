import { spawn, spawnSync } from 'node:child_process';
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

/** The state letter and the parent of a listed process, or nothing when it is gone. */
function stat(pid: number | string): { state: string; parent: number } | undefined {
  try {
    // Both follow the command name, which can hold spaces and brackets itself.
    const text = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const [state, parent] = text.slice(text.lastIndexOf(')') + 2).split(' ');
    return { state: state!, parent: Number(parent) };
  } catch {
    return undefined;
  }
}

/** `pid` and every process that descends from it. */
function family(pid: number): number[] {
  const children = new Map<number, number[]>();
  const add = (child: number, parent: number) =>
    children.set(parent, [...(children.get(parent) ?? []), child]);
  if (listed) {
    for (const name of readdirSync('/proc')) {
      const parent = /^\d+$/.test(name) ? stat(name)?.parent : undefined;
      if (parent) add(Number(name), parent);
    }
  } else {
    const all = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).stdout ?? '';
    for (const line of all.split('\n')) {
      const [child, parent] = line.trim().split(/\s+/).map(Number);
      if (child && parent) add(child, parent);
    }
  }
  const found = [pid];
  for (const parent of found) found.push(...(children.get(parent) ?? []));
  return found;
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
  const child = spawn(command, { cwd: root, env, shell: true, stdio: 'inherit' });
  const ended = new Promise<HostEnd>((resolve) => {
    child.once('error', () => resolve({ status: 127, signal: null }));
    child.once('exit', (status, signal) => resolve({ status, signal }));
  });

  let hurried = false;
  let stopped: Promise<void> | undefined;
  const stop = async (): Promise<void> => {
    // A shell that has ended no longer leads to the processes it started.
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
      child.kill();
      await ended;
      return;
    }
    // The shell stands between this process and the command, and the command may have
    // children of its own. A signal to the shell alone would leave them running.
    let left = signal(family(child.pid), 'SIGTERM');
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
