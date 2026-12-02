import { spawn } from 'node:child_process';
import path from 'node:path';

/** How a host process ended: its exit status, or the signal that ended it. */
export interface HostEnd {
  status: number | null;
  signal: NodeJS.Signals | null;
}

export interface HostProcess {
  readonly ended: Promise<HostEnd>;
  /** Ask the process to end and wait until it has. */
  stop(): Promise<void>;
}

/** A process that ignores the request to end is killed after this long. */
const STOP_GRACE_MS = 5000;
/** A command without shell syntax replaces the shell that starts it, so that a signal
 * reaches the command itself and not a shell that would leave it running. */
const plain = /^[\w@%+=:,./-]+(?: +[\w@%+=:,./-]+)*$/;

/** Start the host's own command in the project root, as a package script would run:
 * through the shell, with the project's `node_modules/.bin` first on the path. The
 * process shares this one's terminal. */
export function startHost(command: string, root: string): HostProcess {
  const env = { ...process.env };
  // Windows spells the variable `Path`, and a second spelling would hide the first.
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = [path.join(root, 'node_modules', '.bin'), env[key]]
    .filter(Boolean)
    .join(path.delimiter);
  const child = spawn(
    process.platform !== 'win32' && plain.test(command) ? `exec ${command}` : command,
    { cwd: root, env, shell: true, stdio: 'inherit' }
  );
  const ended = new Promise<HostEnd>((resolve) => {
    child.once('error', () => resolve({ status: 127, signal: null }));
    child.once('exit', (status, signal) => resolve({ status, signal }));
  });
  return {
    ended,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      const kill = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
      await ended;
      clearTimeout(kill);
    },
  };
}
