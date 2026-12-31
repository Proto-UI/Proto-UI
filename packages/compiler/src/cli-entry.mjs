#!/usr/bin/env node
/** Top-level CLI dispatcher for proto-compiler. */
import { COMPILER_STATUS } from './index.ts';

const USAGE = 'Usage: proto-compiler <compile|lint|--status|--help>\n';
const [command, ...rest] = process.argv.slice(2);

if (rest.length === 0 && (command === '--help' || command === '-h')) {
  process.stdout.write(USAGE);
} else if (rest.length === 0 && command === '--status') {
  process.stdout.write(`${JSON.stringify(COMPILER_STATUS, null, 2)}\n`);
} else if (command === 'lint') {
  process.exitCode = (await import('./lint-cli.mjs')).runLintCli(rest);
} else if (command === 'compile') {
  process.exitCode = await (await import('./compile-cli.mjs')).runCompileCli(rest);
} else {
  process.stderr.write(
    `${command ? `Unknown command: ${command}` : 'Command required.'}\n${USAGE}`
  );
  process.exitCode = 64;
}
