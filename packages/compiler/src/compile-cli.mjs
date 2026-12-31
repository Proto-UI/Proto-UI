/** CLI entry point for `proto-compiler compile`. */
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { DIAGNOSTIC_CODES } from './diagnostic-catalog.ts';
import { normalizeCompileRequest, openCompileCache } from './entry/compile-cache.ts';
import { PROTO_TARGETS } from './ir.ts';
import { findSpanSourceFile, sourceTextsFromProgram } from './sourcemap.ts';
import { TARGET_DESCRIPTIONS } from './target-description.ts';
import { emitTargetSync, emitTargetWithSourceMap, hasTargetSourceMap } from './target-dispatch.ts';

const USAGE = `Usage: proto-compiler compile <file> --target T [--project F] [--bindings F] [--trusted-host-types] [--minimum-react V] [--export N] [--name N] [--out F] [--sourcemap] [--json] [--cache-dir D]\nTargets: ${PROTO_TARGETS.join(', ')}\nSet PROTO_COMPILER_CACHE_DIR to enable the persistent cache without --cache-dir.\n`;
const CATEGORY_POLICY = Object.freeze({
  'source-invalid': Object.freeze({ severity: 'error', exitCode: 1 }),
  'invalid-ir': Object.freeze({ severity: 'error', exitCode: 1 }),
  'configuration': Object.freeze({ severity: 'error', exitCode: 64 }),
  'compiler-missing': Object.freeze({ severity: 'info', exitCode: 2 }),
  'backend-missing': Object.freeze({ severity: 'info', exitCode: 2 }),
  'extern-unbound': Object.freeze({ severity: 'info', exitCode: 2 }),
  'host-unavailable': Object.freeze({ severity: 'info', exitCode: 2 }),
  // The component still compiles.
  'host-limit': Object.freeze({ severity: 'warning', exitCode: 0 }),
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

/** Same result as frontend `locationOf`, kept local so importing the CLI loads no TypeScript. */
function locateInSourceFile(sourceFile, start, length) {
  const position = sourceFile.getLineAndCharacterOfPosition(
    Math.min(start, sourceFile.text.length)
  );
  return {
    file: sourceFile.fileName,
    line: position.line + 1,
    column: position.character + 1,
    length,
  };
}

export function componentIRDiagnosticReport(err, { target, program, cwd = process.cwd() }) {
  const span = err.source;
  const sourceFile = span && program ? findSpanSourceFile(program, cwd, span.file) : undefined;
  const located =
    span && sourceFile
      ? locateInSourceFile(sourceFile, span.start, span.end - span.start)
      : undefined;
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
  '--cache-dir',
]);

async function cleanupFailures(operations) {
  const failures = [];
  for (const result of await Promise.allSettled(operations)) {
    if (result.status === 'rejected') failures.push(result.reason);
  }
  return failures;
}

async function writeAtomicOutputs(outputs) {
  const token = randomUUID();
  const staged = outputs.map(({ dest, chunks }) => ({
    dest,
    chunks,
    temp: path.join(path.dirname(dest), `.proto-${token}-${path.basename(dest)}.tmp`),
    backup: path.join(path.dirname(dest), `.proto-${token}-${path.basename(dest)}.bak`),
    hadOriginal: false,
    temporary: false,
    published: false,
  }));
  try {
    for (const output of staged) {
      const handle = await open(output.temp, 'wx');
      output.temporary = true;
      try {
        for (const chunk of output.chunks) await handle.writeFile(chunk, 'utf8');
      } catch (writeError) {
        try {
          await handle.close();
        } catch (closeError) {
          throw new AggregateError(
            [writeError, closeError],
            `${writeError}. Close failed: ${closeError}`
          );
        }
        throw writeError;
      }
      await handle.close();
    }
    for (const output of staged) {
      try {
        await rename(output.dest, output.backup);
        output.hadOriginal = true;
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    for (const output of staged) {
      await rename(output.temp, output.dest);
      output.temporary = false;
      output.published = true;
    }
  } catch (err) {
    // Restore each original once. Never discard a backup whose restore failed.
    const cleanup = [];
    for (const output of staged) {
      if (output.hadOriginal) {
        cleanup.push(rename(output.backup, output.dest));
      } else if (output.published) {
        cleanup.push(rm(output.dest, { force: true }));
      }
      if (output.temporary) cleanup.push(rm(output.temp, { force: true }));
    }
    const failures = await cleanupFailures(cleanup);
    if (failures.length) {
      throw new AggregateError(
        [err, ...failures],
        `${err}. Rollback failed: ${failures.join(', ')}`
      );
    }
    throw err;
  }
  // Both files are committed. Cleanup failure must not roll back a partial set of backups.
  const removals = [];
  for (const output of staged) {
    if (output.hadOriginal) removals.push(rm(output.backup, { force: true }));
  }
  const failures = await cleanupFailures(removals);
  if (failures.length) {
    throw new AggregateError(
      failures,
      `Outputs committed. Backup cleanup failed: ${failures.join(', ')}`
    );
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
  if (destStat.isDirectory()) throw new Error(`Compilation output is a directory: ${dest}`);
  const destKey = `${destStat.dev}:${destStat.ino}`;
  for (const inp of inputs) {
    const visited = new Set();
    collectTraversed(inp, visited);
    if (visited.has(destKey)) {
      throw new Error(`Compilation output would overwrite input file: ${inp}`);
    }
  }
}

function diagnosticLine({ code, category, severity, message, location: at }) {
  const where = at ? `${at.file}:${at.line}:${at.column}: ` : '';
  return `${where}${severity === 'warning' ? 'warning ' : ''}[${code}] (${category}) ${message}\n`;
}

function reportConfigurationError(
  io,
  options,
  message,
  code = DIAGNOSTIC_CODES.cliUsage
) {
  const policy = diagnosticPolicyFor('configuration');
  if (options.json) {
    io.stderr.write(
      `${JSON.stringify({ status: 'error', diagnostics: [{ code, category: 'configuration', severity: policy.severity, message }] }, null, 2)}\n`
    );
  } else {
    io.stderr.write(`${message}\n${USAGE}`);
  }
  return policy.exitCode;
}

function reportInternalError(io, options, err) {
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

function reportUnavailableDiagnostics(io, options, diagnostics) {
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

/** Write one produced artifact (fresh or cached) through the shared output contract. */
async function writeProducedArtifact(io, options, cwd, artifact, inputs) {
  const reported = artifact.warnings.length ? { diagnostics: artifact.warnings } : {};
  if (!options.json) {
    for (const warning of artifact.warnings) io.stderr.write(diagnosticLine(warning));
  }
  const chunks = [artifact.code];
  if (artifact.directive) chunks.push(artifact.directive);
  if (!options.out) {
    if (options.json) {
      io.stdout.write(
        `${JSON.stringify(
          {
            status: 'ok',
            target: options.target,
            code: artifact.code,
            ...reported,
            ...(artifact.hasSourceMap
              ? { sourceMap: artifact.sourceMap, origins: artifact.origins }
              : {}),
          },
          null,
          2
        )}\n`
      );
    } else {
      for (const chunk of chunks) io.stdout.write(chunk);
    }
    return 0;
  }
  const dest = path.resolve(cwd, options.out);
  const mapDest = artifact.hasSourceMap ? `${dest}.map` : undefined;
  assertNotOverwritingInput(dest, inputs);
  if (mapDest) assertNotOverwritingInput(mapDest, inputs);
  const outputs = [{ dest, chunks }];
  if (mapDest) {
    outputs.push({
      dest: mapDest,
      chunks: [JSON.stringify(artifact.sourceMap, null, 2), '\n'],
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
}

/** Validate the JSON cache record before trusting it; a damaged artifact falls back to a rebuild. */
function isCachedArtifact(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.kind === 'unavailable') {
    return (
      typeof value.exitCode === 'number' &&
      Array.isArray(value.diagnostics) &&
      value.diagnostics.every(
        (diag) =>
          diag &&
          typeof diag === 'object' &&
          typeof diag.code === 'string' &&
          typeof diag.category === 'string' &&
          typeof diag.severity === 'string' &&
          typeof diag.message === 'string'
      )
    );
  }
  if (value.kind !== 'produced') return false;
  if (typeof value.code !== 'string' || !Array.isArray(value.warnings)) return false;
  if (value.warnings.some((warning) => !warning || typeof warning !== 'object')) return false;
  if (typeof value.hasSourceMap !== 'boolean') return false;
  if (value.directive !== null && typeof value.directive !== 'string') return false;
  if (value.hasSourceMap) {
    if (!value.sourceMap || typeof value.sourceMap !== 'object' || Array.isArray(value.sourceMap))
      return false;
    if (!Array.isArray(value.origins)) return false;
  }
  return true;
}

function observationOf(closure, inputs) {
  return {
    digest: closure.digest,
    configurationHash: closure.configurationHash,
    complete: closure.complete,
    files: closure.files.map((file) => ({
      path: file.path,
      sha256: file.sha256,
      sourceKind: file.sourceKind,
    })),
    resolutionFiles: closure.resolutionFiles.map((file) => ({
      path: file.path,
      sha256: file.sha256,
      sourceKind: file.sourceKind,
    })),
    probes: closure.resolutionProbes.map((probe) => ({
      path: probe.path,
      kind: probe.kind,
      exists: probe.exists,
      ...(probe.resolvedPath === undefined ? {} : { resolvedPath: probe.resolvedPath }),
    })),
    inputs: [...inputs],
  };
}

function cacheInputs(closure, options, cwd) {
  return new Set([
    ...closure.rootNames,
    ...closure.files.map((file) => file.path),
    ...closure.resolutionFiles.map((file) => file.path),
    ...(closure.projectFile ? [closure.projectFile] : []),
    ...(options.bindings ? [path.resolve(cwd, options.bindings)] : []),
  ]);
}

export async function runCompileCli(args, io = process) {
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    io.stdout.write(USAGE);
    return 0;
  }
  const cwd = process.cwd();
  const options = {};
  let bindingsPath;
  let bindingsBytes;
  let bindingsDigest;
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
      bindingsPath = path.resolve(cwd, options.bindings);
      try {
        bindingsBytes = await readFile(bindingsPath);
      } catch (err) {
        throw new Error(`Bad --bindings ${options.bindings}: ${err.message}`, { cause: err });
      }
      bindingsDigest = createHash('sha256').update(bindingsBytes).digest('hex');
    }
  } catch (err) {
    return reportConfigurationError(io, options, err instanceof Error ? err.message : String(err));
  }

  const cacheDir =
    options['cache-dir'] !== undefined
      ? path.resolve(cwd, options['cache-dir'])
      : process.env.PROTO_COMPILER_CACHE_DIR
        ? path.resolve(cwd, process.env.PROTO_COMPILER_CACHE_DIR)
        : undefined;
  let cache;
  let cacheRequest;
  if (cacheDir) {
    try {
      cache = openCompileCache(cacheDir);
      cacheRequest = normalizeCompileRequest({
        cwd,
        file: options.file,
        project: options.project ?? null,
        target: options.target,
        exportName: options.export,
        publicName: options.name ?? null,
        trustedHostTypes: options.trustedHostTypes,
        minimumReact: options['minimum-react'] ?? null,
        bindingsPath: bindingsPath ?? null,
        bindingsDigest: bindingsDigest ?? null,
        sourcemap: options.sourcemap,
        outBase: options.out ? path.basename(options.out) : null,
        json: options.json,
      });
      const lookup = cache.lookup(cacheRequest);
      if (lookup.hit && isCachedArtifact(lookup.artifact)) {
        const artifact = lookup.artifact;
        try {
          if (artifact.kind === 'unavailable') {
            return reportUnavailableDiagnostics(io, options, artifact.diagnostics);
          }
          return await writeProducedArtifact(
            io,
            options,
            cwd,
            artifact,
            lookup.manifest.inputs
          );
        } catch (err) {
          return reportInternalError(io, options, err);
        }
      }
    } catch {
      cache = undefined;
    }
  }

  let program;
  let ProtoProjectError;
  let ComponentIRDiagnostic;
  let createProtoProgram;
  let produceComponentIR;
  let bindings;
  try {
    if (options.bindings !== undefined) {
      let doc;
      try {
        doc = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(bindingsBytes)
        );
      } catch (err) {
        return reportConfigurationError(
          io,
          options,
          `Bad --bindings ${options.bindings}: ${err.message}`
        );
      }
      const { selectExternBindings } = await import('./targets/extern-bindings.ts');
      try {
        bindings = selectExternBindings(doc, options.target, '--bindings');
      } catch (err) {
        return reportConfigurationError(
          io,
          options,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
    const [frontend, producer, validate] = await Promise.all([
      import('./frontend.ts'),
      import('./producer.ts'),
      import('./targets/validate.ts'),
    ]);
    ({ createProtoProgram, ProtoProjectError } = frontend);
    ({ produceComponentIR } = producer);
    ({ ComponentIRDiagnostic } = validate);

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
      const artifact = {
        kind: 'unavailable',
        diagnostics,
        exitCode: exitCodeForCategories(diagnostics.map((diag) => diag.category)),
      };
      // Resource-limit failures such as a setup timeout are not deterministic source
      // diagnostics; leave them uncached so a later invocation can retry under normal load.
      if (cache && cacheRequest && !result.transient) {
        cache.store(
          cacheRequest,
          observationOf(result.sourceClosure, cacheInputs(result.sourceClosure, options, cwd)),
          artifact
        );
      }
      return reportUnavailableDiagnostics(io, options, diagnostics);
    }

    const isTsTarget = TARGET_DESCRIPTIONS[options.target].language === 'typescript';
    const warnings = [];
    const onWarning = (warning) =>
      warnings.push(
        componentIRDiagnosticReport(warning, { target: options.target, program, cwd }).diagnostic
      );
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

    let directive = null;
    if (artifact && isTsTarget && (options.out || !options.json)) {
      const { printSourceMapDirective } = await import('./emit/typescript-ast.ts');
      const url = options.out
        ? encodeURIComponent(`${path.basename(options.out)}.map`)
        : `data:application/json;charset=utf-8;base64,${Buffer.from(JSON.stringify(artifact.sourceMap)).toString('base64')}`;
      directive = printSourceMapDirective(url);
    }
    const cachedArtifact = {
      kind: 'produced',
      code,
      warnings,
      hasSourceMap: Boolean(artifact),
      sourceMap: artifact ? artifact.sourceMap : null,
      origins: artifact ? artifact.origins : null,
      directive,
    };
    const inputs = cacheInputs(result.sourceClosure, options, cwd);
    const exitCode = await writeProducedArtifact(io, options, cwd, cachedArtifact, inputs);
    // Store only after the output contract succeeds, so a failed write never becomes a hit.
    if (exitCode === 0 && cache && cacheRequest) {
      cache.store(cacheRequest, observationOf(result.sourceClosure, inputs), cachedArtifact);
    }
    return exitCode;
  } catch (err) {
    if (ProtoProjectError && err instanceof ProtoProjectError) {
      return reportConfigurationError(io, options, err.message, DIAGNOSTIC_CODES.projectError);
    }
    if (ComponentIRDiagnostic && err instanceof ComponentIRDiagnostic) {
      const { diagnostic, exitCode } = componentIRDiagnosticReport(err, {
        target: options.target,
        program,
        cwd,
      });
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
    return reportInternalError(io, options, err);
  }
}
