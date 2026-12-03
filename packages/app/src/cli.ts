import path from 'node:path';
import type { UnitDiagnostic } from './compile.ts';
import { ConfigError } from './config.ts';
import { create, TEMPLATES } from './create.ts';
import { startHost } from './host.ts';
import { loadProject, projectPath, type Project } from './project.ts';
import { build, type RemovedOutput, type UnitResult } from './session.ts';
import { watch, type WatchEvent } from './watch.ts';

const usage = `Usage: pui build [--root <dir>] [--config <file>]
       pui dev [--root <dir>] [--config <file>]
       pui create <dir> [--template <name>]

Commands:
  build   Compile every unit of the manifest once and write the outputs that changed.
  dev     Build, then recompile a unit when a file of its source closure changes. With
          "host.dev" in the manifest, also run that command and end when it does.
  create  Write a new project from a template into a new or empty directory.

Options:
  --root <dir>       Project root. Default: the working directory.
  --config <file>    Manifest. Default: proto.config.ts in the project root.
  --template <name>  One of ${TEMPLATES.join(', ')}. Default: ${TEMPLATES[0]}.
  -h, --help         Show this text.

Exit status: 0 success; 1 a unit failed to compile, or the host command failed;
             2 compilation unavailable; 64 invalid invocation, manifest or directory.
`;

export interface CliIO {
  stdout: { write(text: string): unknown };
  stderr: { write(text: string): unknown };
  cwd: string;
}

type Invocation =
  | { command: 'help' }
  | { command: 'build' | 'dev'; root: string; config: string | undefined }
  | { command: 'create'; directory: string; template: string | undefined };

class UsageError extends Error {}

const flags = { '--root': 'root', '--config': 'config', '--template': 'template' } as const;

function parseArguments(args: readonly string[], cwd: string): Invocation {
  const options: { root?: string; config?: string; template?: string } = {};
  const words: string[] = [];
  let help = false;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!;
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    const [flag, inline] = argument.split(/=(.*)/s, 2) as [string, string | undefined];
    if (Object.hasOwn(flags, flag)) {
      const key = flags[flag as keyof typeof flags];
      if (options[key] !== undefined) throw new UsageError(`${flag} must be supplied once.`);
      const value = inline ?? args[++index];
      if (!value || (inline === undefined && value.startsWith('-'))) {
        throw new UsageError(`${flag} requires a value.`);
      }
      options[key] = value;
    } else if (argument.startsWith('-')) {
      throw new UsageError(`Unknown option: ${argument}`);
    } else {
      words.push(argument);
    }
  }
  if (help) return { command: 'help' };
  const [command, ...operands] = words;
  if (command === undefined) throw new UsageError('A command is required.');
  if (command === 'create') {
    const [directory, ...rest] = operands;
    if (directory === undefined) throw new UsageError('create requires a directory.');
    if (rest.length) throw new UsageError(`Unexpected argument: ${rest[0]}`);
    if (options.root !== undefined || options.config !== undefined) {
      throw new UsageError('create takes a directory and --template only.');
    }
    return { command, directory: path.resolve(cwd, directory), template: options.template };
  }
  if (command !== 'build' && command !== 'dev') throw new UsageError(`Unknown command: ${command}`);
  if (operands.length) throw new UsageError(`Unexpected argument: ${operands[0]}`);
  if (options.template !== undefined) throw new UsageError('--template belongs to create.');
  return {
    command,
    root: path.resolve(cwd, options.root ?? '.'),
    // `loadProject` resolves a relative config path against the project root.
    // Keeping it relative here makes `--root elsewhere --config local.config.ts`
    // name the file in that root rather than in the caller's working directory.
    config: options.config,
  };
}

function diagnosticLine(project: Project, diagnostic: UnitDiagnostic): string {
  const at = diagnostic.location;
  const location = at ? `${projectPath(project.root, at.file)}:${at.line}:${at.column}: ` : '';
  const capability = diagnostic.capabilityKey ? ` [${diagnostic.capabilityKey}]` : '';
  const chain = diagnostic.callChain?.length ? `\n    ${diagnostic.callChain.join(' -> ')}` : '';
  return `  ${location}[${diagnostic.code}] (${diagnostic.category})${capability} ${diagnostic.message}${chain}\n`;
}

function reportUnit(io: CliIO, project: Project, unit: UnitResult): void {
  const source = projectPath(project.root, unit.source);
  const output = unit.output === null ? null : projectPath(project.root, unit.output);
  if (unit.status === 'failed') {
    io.stderr.write(`failed ${source} (${unit.target}, ${unit.ms} ms)\n`);
    for (const diagnostic of unit.diagnostics) io.stderr.write(diagnosticLine(project, diagnostic));
    if (output !== null) io.stderr.write(`  kept ${output}\n`);
    return;
  }
  const unchanged = unit.status === 'unchanged' ? ', unchanged' : '';
  io.stdout.write(`built  ${source} -> ${output} (${unit.target}, ${unit.ms} ms${unchanged})\n`);
}

function reportRemoved(io: CliIO, project: Project, removed: RemovedOutput): void {
  const source = projectPath(project.root, removed.source);
  const output =
    removed.output === null ? '' : ` -> deleted ${projectPath(project.root, removed.output)}`;
  io.stdout.write(`removed ${source}${output}\n`);
}

/** 64 for a configuration failure, else 1 for a unit that failed to compile, else 2. */
function exitStatus(units: readonly UnitResult[]): number {
  const failures = new Set(units.map((unit) => unit.failure));
  return failures.has('configuration')
    ? 64
    : failures.has('compile')
      ? 1
      : failures.has('unavailable')
        ? 2
        : 0;
}

/** A path as one word of a shell command line. */
function shellWord(text: string): string {
  if (/^[\w@%+=:,./-]+$/.test(text)) return text;
  return process.platform === 'win32' ? `"${text}"` : `'${text.replaceAll("'", `'\\''`)}'`;
}

/** The requests to stop that reach this process as a signal. `first` settles with the
 * first one and `again` with the next. The handlers stay until `release`, so a repeated
 * signal cannot end this process ahead of the host it runs. */
function stopRequests() {
  let first!: () => void;
  let again!: () => void;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const requests = {
    asked: false,
    first: new Promise<void>((resolve) => (first = resolve)),
    again: new Promise<void>((resolve) => (again = resolve)),
    release: () => signals.forEach((signal) => process.off(signal, handle)),
  };
  const handle = () => {
    if (requests.asked) again();
    requests.asked = true;
    first();
  };
  signals.forEach((signal) => process.on(signal, handle));
  return requests;
}

/** Run one \`pui\` command and return its exit status. */
export async function runCli(
  args: readonly string[],
  io: CliIO = { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd() }
): Promise<number> {
  let invocation: Exclude<Invocation, { command: 'help' | 'create' }>;
  let project: Project;
  try {
    const parsed = parseArguments(args, io.cwd);
    if (parsed.command === 'help') {
      io.stdout.write(usage);
      return 0;
    }
    if (parsed.command === 'create') {
      const created = await create(parsed.directory, { template: parsed.template });
      const shown = path.relative(io.cwd, created.root) || '.';
      io.stdout.write(
        `created ${shown} (${created.template}, ${created.files.length} files)\n` +
          Object.entries(created.linked)
            .map(([name, directory]) => `linked  ${name} -> ${directory}\n`)
            .join('') +
          `\nThe two packages are not published yet, so the project links this checkout.\n` +
          `Next:\n${shown === '.' ? '' : `  cd ${shellWord(shown)}\n`}  pnpm install\n  pnpm dev\n`
      );
      return 0;
    }
    invocation = parsed;
    project = await loadProject(invocation.root, { config: invocation.config });
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr.write(`${error.message}\n${usage}`);
      return 64;
    }
    if (error instanceof ConfigError) {
      io.stderr.write(`${error.message}\n`);
      return 64;
    }
    throw error;
  }

  if (invocation.command === 'build') {
    const result = await build(project);
    for (const unit of result.units) reportUnit(io, project, unit);
    for (const removed of result.removed) reportRemoved(io, project, removed);
    if (!result.units.length)
      io.stdout.write('No units. Add *.proto.ts under src or list "components".\n');
    return exitStatus(result.units);
  }

  const onEvent = (event: WatchEvent) => {
    if (event.type === 'built' || event.type === 'failed') reportUnit(io, project, event.unit);
    else if (event.type === 'removed') reportRemoved(io, project, event);
    else if (event.type === 'ready')
      io.stdout.write(`ready  watching ${event.units} ${event.units === 1 ? 'unit' : 'units'}\n`);
    else
      io.stderr.write(
        `error  ${event.error instanceof Error ? event.error.message : String(event.error)}\n`
      );
  };
  const stop = stopRequests();
  try {
    const watcher = await watch(project, { onEvent });
    const command = project.host.dev;
    // A stop that arrived during the first build leaves the host unstarted.
    if (command === undefined || stop.asked) {
      await stop.first;
      await watcher.close();
      return 0;
    }
    // The host starts after the first build, so that it finds the generated source.
    io.stdout.write(`host   ${command}\n`);
    const host = startHost(command, project.root);
    const end = await Promise.race([stop.first.then(() => undefined), host.ended]);
    // A second signal stops the wait for a host that takes its time to close.
    void stop.again.then(() => host.stop(true));
    await host.stop();
    await watcher.close();
    // A terminal interrupt reaches the host too, and it may end before this process
    // notices. Its shell reports a signal as 128 plus the signal's number.
    const interrupted =
      end === undefined ||
      end.signal === 'SIGINT' ||
      end.signal === 'SIGTERM' ||
      end.status === 130 ||
      end.status === 143;
    if (interrupted || end.status === 0) return 0;
    io.stderr.write(
      `error  ${JSON.stringify(command)} ended with ${end.signal ?? `status ${end.status}`}\n`
    );
    return 1;
  } finally {
    stop.release();
  }
}
