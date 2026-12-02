import path from 'node:path';
import type { UnitDiagnostic } from './compile.ts';
import { ConfigError } from './config.ts';
import { loadProject, projectPath, type Project } from './project.ts';
import { build, type RemovedOutput, type UnitResult } from './session.ts';
import { watch, type WatchEvent } from './watch.ts';

const usage = `Usage: pui <command> [--root <dir>] [--config <file>]

Commands:
  build   Compile every unit of the manifest once and write the outputs that changed.
  dev     Build, then recompile a unit when a file of its source closure changes.

Options:
  --root <dir>     Project root. Default: the working directory.
  --config <file>  Manifest. Default: proto.config.ts in the project root.
  -h, --help       Show this text.

Exit status: 0 success; 1 a unit failed to compile; 2 compilation unavailable;
             64 invalid invocation or manifest.
`;

export interface CliIO {
  stdout: { write(text: string): unknown };
  stderr: { write(text: string): unknown };
  cwd: string;
}

interface Invocation {
  command: 'build' | 'dev' | 'help';
  root: string;
  config: string | undefined;
}

class UsageError extends Error {}

function parseArguments(args: readonly string[], cwd: string): Invocation {
  const options: { root?: string; config?: string } = {};
  let command: string | undefined;
  let help = false;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!;
    if (argument === '--help' || argument === '-h') {
      help = true;
      continue;
    }
    const [flag, inline] = argument.split(/=(.*)/s, 2) as [string, string | undefined];
    if (flag === '--root' || flag === '--config') {
      const key = flag === '--root' ? 'root' : 'config';
      if (options[key] !== undefined) throw new UsageError(`${flag} must be supplied once.`);
      const value = inline ?? args[++index];
      if (!value || (inline === undefined && value.startsWith('-'))) {
        throw new UsageError(`${flag} requires a value.`);
      }
      options[key] = value;
    } else if (argument.startsWith('-')) {
      throw new UsageError(`Unknown option: ${argument}`);
    } else if (command !== undefined) {
      throw new UsageError(`Unexpected argument: ${argument}`);
    } else {
      command = argument;
    }
  }
  if (help) return { command: 'help', root: cwd, config: undefined };
  if (command === undefined) throw new UsageError('A command is required.');
  if (command !== 'build' && command !== 'dev') throw new UsageError(`Unknown command: ${command}`);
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

function untilSignal(): Promise<void> {
  return new Promise((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
  });
}

/** Run one \`pui\` command and return its exit status. */
export async function runCli(
  args: readonly string[],
  io: CliIO = { stdout: process.stdout, stderr: process.stderr, cwd: process.cwd() }
): Promise<number> {
  let invocation: Invocation;
  let project: Project;
  try {
    invocation = parseArguments(args, io.cwd);
    if (invocation.command === 'help') {
      io.stdout.write(usage);
      return 0;
    }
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
  const stop = untilSignal();
  const watcher = await watch(project, { onEvent });
  await stop;
  await watcher.close();
  return 0;
}
