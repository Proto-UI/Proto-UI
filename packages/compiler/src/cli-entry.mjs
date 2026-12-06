#!/usr/bin/env node
import { COMPILER_STATUS } from './index.ts';

const usage = `Usage: proto-compiler <command> [options]

Commands:
  compile <file> --target TARGET [...]  Generate one component from source.
  lint <source.proto.ts...> [...]       Analyze source without emitting output.
  --status                              Print compiler availability JSON.
  --help, -h                            Show this help message.
`;

const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  process.stdout.write(usage);
} else if (args.length === 1 && args[0] === '--status') {
  process.stdout.write(`${JSON.stringify(COMPILER_STATUS, null, 2)}\n`);
} else if (args[0] === 'lint') {
  const { runLintCli } = await import('./lint-cli.mjs');
  process.exitCode = runLintCli(args.slice(1));
} else if (args[0] === 'compile') {
  const { runCompileCli } = await import('./compile-cli.mjs');
  process.exitCode = await runCompileCli(args.slice(1));
} else {
  const detail = args.length === 0 ? 'A command is required.' : `Unknown command: ${args[0]}`;
  process.stderr.write(`${detail}\n${usage}`);
  process.exitCode = 64;
}
