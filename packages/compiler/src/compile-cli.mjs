/** CLI entry point for `proto-compiler compile`. */
import { randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { DIAGNOSTIC_CODES } from './diagnostic-catalog.ts';
import { createProtoProgram, locationOf, PROTO_TARGETS, ProtoProjectError } from './frontend.ts';
import { produceComponentIR } from './producer.ts';
import { canonicalSpanFileName, sourceTextsFromProgram } from './sourcemap.ts';
import { selectExternBindings } from './targets/extern-bindings.ts';
import { ComponentIRDiagnostic } from './targets/validate.ts';
import { TARGET_DESCRIPTIONS } from './target-description.ts';
import { emitTargetSync, emitTargetWithSourceMap, hasTargetSourceMap } from './target-dispatch.ts';

const USAGE = `Usage: proto-compiler compile <file> --target T [--project F] [--bindings F] [--trusted-host-types] [--minimum-react V] [--export N] [--name N] [--out F] [--sourcemap] [--json]\nTargets: ${PROTO_TARGETS.join(', ')}\n`;
const CATEGORY_POLICY = Object.freeze({
  'source-invalid': Object.freeze({ severity: 'error', exitCode: 1 }),
  'invalid-ir': Object.freeze({ severity: 'error', exitCode: 1 }),
  'configuration': Object.freeze({ severity: 'error', exitCode: 64 }),
  'compiler-missing': Object.freeze({ severity: 'info', exitCode: 2 }),
  'backend-missing': Object.freeze({ severity: 'info', exitCode: 2 }),
  'extern-unbound': Object.freeze({ severity: 'info', exitCode: 2 }),
  'host-unavailable': Object.freeze({ severity: 'info', exitCode: 2 }),
  'internal': Object.freeze({ severity: 'error', exitCode: 1 }),
});

const TARGET_DIAGNOSTIC_CRITERION = Object.freeze([
  'C-COMPILER-FOUNDATION-0001-LANGUAGE',
  'C-COMPILER-FOUNDATION-0001-DIAGNOSTICS',
]);

export function diagnosticPolicyFor(category) {
  return CATEGORY_POLICY[category] ?? CATEGORY_POLICY.internal;
}

function exitCodeForCategories(categories) {
  const codes = categories.map((category) => diagnosticPolicyFor(category).exitCode);
  if (codes.includes(64)) return 64;
  if (codes.includes(1)) return 1;
  return 2;
}

export function componentIRDiagnosticReport(err, { target, program, cwd = process.cwd() }) {
  const span = err.source;
  const sourceFile = span && program ? findSpanSourceFile(program, cwd, span.file) : undefined;
  const located =
    span && sourceFile ? locationOf(sourceFile, span.start, span.end - span.start) : undefined;
  const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
  const message =
    located && err.message.startsWith(prefix) ? err.message.slice(prefix.length) : err.message;
  const policy = diagnosticPolicyFor(err.category);
  const missingCapability =
    err.category === 'compiler-missing' || err.category === 'backend-missing';
  return {
    diagnostic: {
      code: err.code,
      ruleId: 'proto/target-lowering',
      criterion: err.criterion ? [...err.criterion] : [...TARGET_DIAGNOSTIC_CRITERION],
      category: err.category,
      severity: policy.severity,
      message,
      ...(located ? { location: located } : {}),
      ...(span ? { span } : {}),
      ...(err.bindings.length ? { callChain: [...err.bindings] } : {}),
      ...(missingCapability || err.capabilityKey !== undefined
        ? {
            capabilityKey: err.capabilityKey ?? `target/${target}/${err.code}`,
            trackingRef: err.trackingRef ?? null,
          }
        : {}),
    },
    exitCode: policy.exitCode,
    located,
    message,
  };
}

const VALUE_FLAGS = new Set([
  '--target',
  '--project',
  '--bindings',
  '--minimum-react',
  '--export',
  '--name',
  '--out',
]);

async function writeAtomicOutputs(outputs) {
  const token = randomUUID();
  const staged = outputs.map(({ dest, content }) => ({
    dest,
    content,
    temp: path.join(path.dirname(dest), `.proto-${token}-${path.basename(dest)}.tmp`),
    backup: path.join(path.dirname(dest), `.proto-${token}-${path.basename(dest)}.bak`),
    hadOriginal: false,
  }));
  try {
    for (const output of staged) {
      const handle = await open(output.temp, 'wx');
      try {
        await handle.writeFile(output.content, 'utf8');
      } finally {
        await handle.close();
      }
    }
    for (const output of staged) {
      try {
        await rename(output.dest, output.backup);
        output.hadOriginal = true;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    try {
      for (const output of staged) await rename(output.temp, output.dest);
    } catch (err) {
      for (const output of staged) await rm(output.dest, { force: true });
      for (const output of staged) {
        if (output.hadOriginal) await rename(output.backup, output.dest);
      }
      throw err;
    }
    for (const output of staged) await rm(output.backup, { force: true });
  } catch (err) {
    for (const output of staged) await rm(output.temp, { force: true });
    for (const output of staged) {
      if (output.hadOriginal) {
        await rm(output.dest, { force: true });
        await rename(output.backup, output.dest).catch(() => {});
      }
      await rm(output.backup, { force: true });
    }
    throw err;
  }
}

function assertNotOverwritingInput(dest, inputs) {
  const statOpts = { bigint: true, throwIfNoEntry: false };
  const collectTraversed = (target, inodes) => {
    let built = path.parse(path.resolve(target)).root;
    const queue = path.resolve(target).slice(built.length).split(/[\\/]/).filter(Boolean);
    for (let hops = 0; queue.length > 0 && hops < 40; ) {
      const seg = queue.shift();
      if (seg === '.') continue;
      if (seg === '..') {
        built = path.dirname(built);
        continue;
      }
      built = path.join(built, seg);
      const st = lstatSync(built, statOpts);
      if (!st) continue;
      inodes.add(`${st.dev}:${st.ino}`);
      if (st.isSymbolicLink()) {
        hops++;
        const linkTarget = readlinkSync(built);
        const linkSegs = linkTarget.split(/[\\/]/).filter(Boolean);
        built = path.isAbsolute(linkTarget) ? path.parse(linkTarget).root : path.dirname(built);
        queue.unshift(...linkSegs);
      }
    }
  };
  const destStat = lstatSync(dest, statOpts);
  if (!destStat) return;
  const destKey = `${destStat.dev}:${destStat.ino}`;
  for (const inp of inputs) {
    const visited = new Set();
    collectTraversed(inp, visited);
    if (visited.has(destKey)) {
      throw new Error(`Compilation output would overwrite input file: ${inp}`);
    }
  }
}

export async function runCompileCli(args, io = process) {
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    io.stdout.write(USAGE);
    return 0;
  }
  const cwd = process.cwd();
  const options = {};
  let bindings;
  try {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--trusted-host-types') {
        if (options.trustedHostTypes) throw new Error(`Duplicate ${arg}`);
        options.trustedHostTypes = true;
      } else if (arg === '--sourcemap') {
        if (options.sourcemap) throw new Error(`Duplicate ${arg}`);
        options.sourcemap = true;
      } else if (arg === '--json') {
        if (options.json) throw new Error(`Duplicate ${arg}`);
        options.json = true;
      } else if (VALUE_FLAGS.has(arg)) {
        const key = arg.slice(2),
          val = args[++i];
        if (Object.hasOwn(options, key) || !val || val.startsWith('-'))
          throw new Error(`Invalid ${arg}`);
        options[key] = val;
      } else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
      else if (options.file) throw new Error('One source entry allowed.');
      else options.file = path.resolve(arg);
    }
    if (!options.file || !options.target || !PROTO_TARGETS.includes(options.target))
      throw new Error('Valid source and --target required.');
    if (options.trustedHostTypes && TARGET_DESCRIPTIONS[options.target].language !== 'typescript')
      throw new Error('--trusted-host-types requires a TS target.');
    if (options['minimum-react'] !== undefined && options.target !== 'react')
      throw new Error('--minimum-react requires the react target.');
    if (options.sourcemap && !hasTargetSourceMap(options.target))
      throw new Error(`--sourcemap is not supported for target ${options.target}.`);
    if (options.bindings !== undefined) {
      let doc;
      try {
        doc = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(
            await readFile(path.resolve(cwd, options.bindings))
          )
        );
      } catch (err) {
        throw new Error(`Bad --bindings ${options.bindings}: ${err.message}`, { cause: err });
      }
      bindings = selectExternBindings(doc, options.target, '--bindings');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const policy = diagnosticPolicyFor('configuration');
    if (options.json) {
      io.stderr.write(
        `${JSON.stringify({ status: 'error', diagnostics: [{ code: DIAGNOSTIC_CODES.cliUsage, category: 'configuration', severity: policy.severity, message }] }, null, 2)}\n`
      );
    } else {
      io.stderr.write(`${message}\n${USAGE}`);
    }
    return policy.exitCode;
  }

  let program;
  try {
    program = createProtoProgram({
      rootNames: [options.file],
      currentDirectory: cwd,
      project: options.project,
    });
    const result = produceComponentIR(program, {
      fileName: options.file,
      exportName: options.export,
      publicName: options.name,
    });
    if (result.status === 'unavailable') {
      const diagnostics = result.diagnostics.map((diag) => ({
        ...diag,
        severity: diagnosticPolicyFor(diag.category).severity,
      }));
      if (options.json) {
        io.stderr.write(`${JSON.stringify({ status: 'error', diagnostics }, null, 2)}\n`);
      } else {
        for (const diag of diagnostics) {
          const loc = diag.location
            ? `${diag.location.file}:${diag.location.line}:${diag.location.column}: `
            : '';
          const cap = diag.capabilityKey ? `: ${diag.capabilityKey}` : '';
          io.stderr.write(`${loc}[${diag.code}] (${diag.category}${cap}) ${diag.message}\n`);
        }
      }
      return exitCodeForCategories(diagnostics.map((diag) => diag.category));
    }

    const isTsTarget = TARGET_DESCRIPTIONS[options.target].language === 'typescript';
    const warnings = [];
    const onWarning = (warning) => warnings.push(targetDiagnostic(warning, program, cwd));
    let code;
    let artifact;
    if (options.sourcemap) {
      artifact = emitTargetWithSourceMap(options.target, result.component, {
        bindings,
        trustedHostTypes: options.trustedHostTypes,
        minimumReact: options['minimum-react'],
        onWarning,
        file: options.out ? path.basename(options.out) : undefined,
        sources: sourceTextsFromProgram(program, cwd),
      });
      code = artifact.code;
    } else {
      code = emitTargetSync(options.target, result.component, {
        bindings,
        trustedHostTypes: options.trustedHostTypes,
        minimumReact: options['minimum-react'],
        onWarning,
      });
    }

    const reported = warnings.length ? { diagnostics: warnings } : {};
    if (!options.json) for (const warning of warnings) io.stderr.write(diagnosticLine(warning));

    if (!options.out) {
      if (options.json) {
        io.stdout.write(
          `${JSON.stringify(
            {
              status: 'ok',
              target: options.target,
              code,
              ...reported,
              ...(artifact ? { sourceMap: artifact.sourceMap, origins: artifact.origins } : {}),
            },
            null,
            2
          )}\n`
        );
      } else if (artifact && isTsTarget) {
        const inlineMap = Buffer.from(JSON.stringify(artifact.sourceMap), 'utf8').toString(
          'base64'
        );
        io.stdout.write(
          `${code}//# sourceMappingURL=data:application/json;charset=utf-8;base64,${inlineMap}\n`
        );
      } else {
        io.stdout.write(code);
      }
      return 0;
    }

    const dest = path.resolve(cwd, options.out);
    const mapDest = artifact ? `${dest}.map` : undefined;
    const cl = result.sourceClosure;
    const inputs = new Set([
      ...cl.rootNames,
      ...cl.files.map((f) => f.path),
      ...cl.resolutionFiles.map((f) => f.path),
      ...(cl.projectFile ? [cl.projectFile] : []),
      ...(options.bindings ? [path.resolve(cwd, options.bindings)] : []),
    ]);
    assertNotOverwritingInput(dest, inputs);
    if (mapDest) assertNotOverwritingInput(mapDest, inputs);

    const writtenCode =
      artifact && isTsTarget ? `${code}//# sourceMappingURL=${path.basename(mapDest)}\n` : code;
    const outputs = [{ dest, content: writtenCode }];
    if (artifact && mapDest) {
      outputs.push({
        dest: mapDest,
        content: `${JSON.stringify(artifact.sourceMap, null, 2)}\n`,
      });
    }
    await writeAtomicOutputs(outputs);
    if (options.json) {
      io.stdout.write(
        `${JSON.stringify(
          {
            status: 'ok',
            target: options.target,
            out: dest,
            ...reported,
            ...(mapDest ? { mapOut: mapDest, originsCount: artifact.origins.length } : {}),
          },
          null,
          2
        )}\n`
      );
    }
    return 0;
  } catch (err) {
    if (err instanceof ProtoProjectError) {
      const policy = diagnosticPolicyFor('configuration');
      if (options.json) {
        io.stderr.write(
          `${JSON.stringify({ status: 'error', diagnostics: [{ code: DIAGNOSTIC_CODES.projectError, category: 'configuration', severity: policy.severity, message: err.message }] }, null, 2)}\n`
        );
      } else {
        io.stderr.write(`${err.message}\n${USAGE}`);
      }
      return policy.exitCode;
    }
    if (err instanceof ComponentIRDiagnostic) {
      const diagnostic = targetDiagnostic(err, program, cwd);
      if (options.json) {
        io.stderr.write(
          `${JSON.stringify({ status: 'error', diagnostics: [diagnostic] }, null, 2)}\n`
        );
      } else {
        io.stderr.write(diagnosticLine(diagnostic));
        if (err.category === 'extern-unbound' && err.bindings.length) {
          io.stderr.write(`  ${err.bindings.map((x) => JSON.stringify(x)).join(' -> ')}\n`);
        }
      }
      return exitCode;
    }
    const message = err instanceof Error ? err.message : String(err);
    const policy = diagnosticPolicyFor('internal');
    if (options.json) {
      io.stderr.write(
        `${JSON.stringify({ status: 'error', diagnostics: [{ code: DIAGNOSTIC_CODES.compileError, category: 'internal', severity: policy.severity, message }] }, null, 2)}\n`
      );
    } else {
      io.stderr.write(`${message}\n`);
    }
    return policy.exitCode;
  }
}

function targetDiagnostic(err, program, cwd) {
  const span = err.source;
  const sourceFile = span && program ? findSpanSourceFile(program, cwd, span.file) : undefined;
  const located =
    span && sourceFile ? locationOf(sourceFile, span.start, span.end - span.start) : undefined;
  const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
  return {
    code: err.code,
    category: err.category,
    severity:
      err.severity === 'warning'
        ? 'warning'
        : err.category === 'source-invalid' || err.category === 'invalid-ir'
          ? 'error'
          : 'info',
    message:
      located && err.message.startsWith(prefix) ? err.message.slice(prefix.length) : err.message,
    ...(located ? { location: located } : {}),
    ...(span ? { span } : {}),
    ...(err.bindings.length ? { callChain: [...err.bindings] } : {}),
  };
}

function diagnosticLine({ code, category, severity, message, location: at }) {
  const where = at ? `${at.file}:${at.line}:${at.column}: ` : '';
  return `${where}${severity === 'warning' ? 'warning ' : ''}[${code}] (${category}) ${message}\n`;
}

/**
 * Resolve an IR SourceSpan file name back to the Program's SourceFile.
 * ModuleProducer records in-root files relative to the working directory and
 * external files by basename. Never attribute an ambiguous basename to one of
 * several loaded files.
 */
function findSpanSourceFile(program, cwd, name) {
  if (!name) return undefined;
  const matches = program
    .getSourceFiles()
    .filter((file) => canonicalSpanFileName(file.fileName, cwd) === name);
  return matches.length === 1 ? matches[0] : undefined;
}
