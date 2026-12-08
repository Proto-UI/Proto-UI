/** CLI entry point for `proto-compiler lint`. */
import path from 'node:path';
import { analyzeProtoProgram, createProtoProgram, PROTO_TARGETS } from './frontend.ts';

const USAGE = `Usage: proto-compiler lint <source...> [--target T] [--project FILE] [--json]\nTargets: ${PROTO_TARGETS.join(', ')}\n`;

export function runLintCli(args, io = process) {
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    io.stdout.write(USAGE);
    return 0;
  }

  const options = { rootNames: [], json: false, target: undefined, project: undefined };
  let program;
  try {
    for (let index = 0; index < args.length; index++) {
      const arg = args[index];
      if (arg === '--json') {
        options.json = true;
      } else if (arg === '--target' || arg === '--project') {
        const value = args[++index];
        const key = arg.slice(2);
        if (!value || value.startsWith('--') || options[key]) throw new Error(`Invalid ${arg}.`);
        options[key] = value;
      } else if (arg.startsWith('-')) {
        throw new Error(`Unknown option: ${arg}`);
      } else {
        options.rootNames.push(path.resolve(arg));
      }
    }
    if (options.rootNames.length === 0) throw new Error('Source required.');
    if (options.target && !PROTO_TARGETS.includes(options.target)) {
      throw new Error(`Unknown target: ${options.target}`);
    }
    program = createProtoProgram({
      rootNames: options.rootNames,
      currentDirectory: process.cwd(),
      project: options.project,
    });
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : error}\n${USAGE}`);
    return 64;
  }

  const report = analyzeProtoProgram(program, { target: options.target });
  if (options.json) {
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const diag of report.diagnostics) {
      const prefix = diag.location
        ? `${diag.location.file}:${diag.location.line}:${diag.location.column}: `
        : '';
      io.stdout.write(
        `${prefix}${diag.severity} [${diag.ruleId}] (${diag.category}) ${diag.message}\n`
      );
    }
    const status =
      report.sourceValid === null ? 'undetermined' : report.sourceValid ? 'valid' : 'invalid';
    io.stdout.write(
      `Source: ${status}; analysis: ${report.analysisComplete ? 'complete' : 'incomplete'}\n`
    );
    for (const [target, readiness] of Object.entries(report.targets)) {
      io.stdout.write(`${target}: ${readiness.compilable ? 'compilable' : 'not compilable'}\n`);
    }
    io.stdout.write(
      `Source closure: ${report.sourceClosure.files.length} files; sha256 ${report.sourceClosure.digest}\n`
    );
  }

  if (report.sourceValid === false) return 1;
  if (!report.analysisComplete || report.sourceValid === null) return 2;
  if (options.target && !report.targets[options.target].compilable) return 2;
  return 0;
}
