/** CLI entry point for `proto-compiler compile`. */
import { randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  createProtoProgram,
  locationOf,
  PROTO_TARGETS,
  ProtoProjectError,
} from './frontend.ts';
import { produceComponentIR } from './producer.ts';
import { selectExternBindings } from './targets/extern-bindings.ts';
import { ComponentIRDiagnostic } from './targets/validate.ts';
import { TARGET_DESCRIPTIONS } from './target-description.ts';

const USAGE = `Usage: proto-compiler compile <file> --target T [--project F] [--bindings F] [--trusted-host-types] [--minimum-react V] [--export N] [--name N] [--out F]\nTargets: ${PROTO_TARGETS.join(', ')}\n`;
const VALUE_FLAGS = new Set([
  '--target',
  '--project',
  '--bindings',
  '--minimum-react',
  '--export',
  '--name',
  '--out',
]);
const EMITTERS = {
  react: 'emitReact',
  gpui: 'emitGpui',
  vue2: 'emitVue2',
  vue3: 'emitVue3',
  'web-components': 'emitWebComponents',
  flutter: 'emitFlutter',
};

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
    io.stderr.write(`${err instanceof Error ? err.message : err}\n${USAGE}`);
    return 64;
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
      for (const diag of result.diagnostics) {
        const loc = diag.location
          ? `${diag.location.file}:${diag.location.line}:${diag.location.column}: `
          : '';
        const cap = diag.capabilityKey ? `: ${diag.capabilityKey}` : '';
        io.stderr.write(`${loc}[${diag.code}] (${diag.category}${cap}) ${diag.message}\n`);
      }
      return result.diagnostics.some((diag) => diag.category === 'source-invalid') ? 1 : 2;
    }
    const output = (await import(`./targets/${options.target}.ts`))[EMITTERS[options.target]](
      result.component,
      {
        bindings,
        trustedHostTypes: options.trustedHostTypes,
        minimumReact: options['minimum-react'],
      }
    );
    if (!options.out) {
      io.stdout.write(output);
      return 0;
    }

    const dest = path.resolve(cwd, options.out);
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
    if (destStat) {
      const destKey = `${destStat.dev}:${destStat.ino}`;
      const cl = result.sourceClosure;
      const inputs = new Set([
        ...cl.rootNames,
        ...cl.files.map((f) => f.path),
        ...cl.resolutionFiles.map((f) => f.path),
        ...(cl.projectFile ? [cl.projectFile] : []),
        ...(options.bindings ? [path.resolve(cwd, options.bindings)] : []),
      ]);
      for (const inp of inputs) {
        const visited = new Set();
        collectTraversed(inp, visited);
        if (visited.has(destKey)) {
          throw new Error(`Compilation output would overwrite input file: ${inp}`);
        }
      }
    }
    const tempPath = path.join(path.dirname(dest), `.proto-${randomUUID()}.tmp`);
    const handle = await open(tempPath, 'wx');
    try {
      try {
        await handle.writeFile(output, 'utf8');
      } finally {
        await handle.close();
      }
      await rename(tempPath, dest);
    } catch (err) {
      await rm(tempPath, { force: true });
      throw err;
    }
    return 0;
  } catch (err) {
    if (err instanceof ProtoProjectError) {
      io.stderr.write(`${err.message}\n${USAGE}`);
      return 64;
    }
    if (err instanceof ComponentIRDiagnostic) {
      const span = err.source;
      const sourceFile = span && program ? findSpanSourceFile(program, cwd, span.file) : undefined;
      const located = span && sourceFile
        ? locationOf(sourceFile, span.start, span.end - span.start)
        : undefined;
      const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
      const message =
        located && err.message.startsWith(prefix)
          ? err.message.slice(prefix.length)
          : err.message;
      const at = located ? `${located.file}:${located.line}:${located.column}: ` : '';
      io.stderr.write(`${at}[${err.code}] (${err.category}) ${message}\n`);
      if (err.category === 'extern-unbound') {
        if (err.bindings.length)
          io.stderr.write(`  ${err.bindings.map((x) => JSON.stringify(x)).join(' -> ')}\n`);
        return 2;
      }
      return err.category === 'backend-missing' ? 2 : 1;
    }
    io.stderr.write(`${err instanceof Error ? err.message : err}\n`);
    return 1;
  }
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
    .filter((file) => {
      const relative = path.relative(cwd, file.fileName);
      const recorded =
        relative && !relative.startsWith('..') && !path.isAbsolute(relative)
          ? relative.split(path.sep).join('/')
          : path.basename(file.fileName);
      return recorded === name;
    });
  return matches.length === 1 ? matches[0] : undefined;
}
