import { randomUUID } from 'node:crypto';
import { lstatSync, readlinkSync, statSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { createProtoProgram, PROTO_TARGETS, ProtoProjectError } from './frontend/index.ts';
import { produceComponentIR } from './producer/index.ts';
import { selectExternBindings } from './targets/extern-bindings.ts';
import { ComponentIRDiagnostic } from './targets/validation/diagnostic.ts';

const usage = `Usage: proto-compiler compile <file> --target TARGET [--project tsconfig.json] [--bindings bindings.json] [--trusted-host-types] [--minimum-react VERSION] [--export name] [--name PublicBinding] [--out file]

Generate one component from its selected source export. Output defaults to stdout.
By default, find the nearest tsconfig.json from the source file's directory upward.
An explicit --project path is resolved from the working directory.
The --bindings path is also relative to the working directory. Its JSON object
can contain one table per target, keyed by declared extern name.
A react, vue3, vue2 or web-components entry has string fields "module" and "export".
A gpui entry has a string "path".
Only the selected target's table is used. Module specifiers are emitted as supplied.
--trusted-host-types trusts typed TypeScript props while preserving Proto value domains and presence.
--minimum-react names the earliest React release the react output runs on, such as 19.2.
  From 19.2 the output leaves out the support for earlier React DOM releases.
Targets: ${PROTO_TARGETS.join(', ')}
Exit status: 0 for generated source, 1 for invalid source or a compilation error,
             2 for unavailable compilation, 64 for an invalid invocation.
`;

const flags = new Set([
  '--target',
  '--project',
  '--bindings',
  '--export',
  '--name',
  '--out',
  '--minimum-react',
]);
const emitters = {
  react: async (component, options) =>
    (await import('./targets/react.ts')).emitReact(component, options),
  gpui: async (component, options) =>
    (await import('./targets/gpui.ts')).emitGpui(component, options),
  vue2: async (component, options) =>
    (await import('./targets/vue2.ts')).emitVue2(component, options),
  vue3: async (component, options) =>
    (await import('./targets/vue3.ts')).emitVue3(component, options),
  'web-components': async (component, options) =>
    (await import('./targets/web-components.ts')).emitWebComponents(component, options),
};

async function readBindings(file, cwd, target) {
  let document;
  try {
    const bytes = await readFile(path.resolve(cwd, file));
    document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw new Error(`Cannot read --bindings file ${JSON.stringify(file)}: ${error.message}`, {
      cause: error,
    });
  }
  return selectExternBindings(document, target, '--bindings');
}

function parseArguments(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--trusted-host-types') {
      if (options.trustedHostTypes) throw new Error(`${argument} must be supplied once.`);
      options.trustedHostTypes = true;
    } else if (flags.has(argument)) {
      const key = argument.slice(2);
      if (Object.hasOwn(options, key)) throw new Error(`${argument} must be supplied once.`);
      const value = args[++index];
      if (!value || value.startsWith('-')) throw new Error(`${argument} requires a value.`);
      options[key] = value;
    } else if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`);
    } else if (options.file !== undefined) {
      throw new Error('Compile accepts exactly one source entry.');
    } else {
      options.file = path.resolve(argument);
    }
  }
  if (!options.file) throw new Error('A source entry is required.');
  if (!options.target) throw new Error('--target is required.');
  if (!PROTO_TARGETS.includes(options.target)) throw new Error(`Unknown target: ${options.target}`);
  if (options.trustedHostTypes && options.target === 'gpui')
    throw new Error('--trusted-host-types requires a TypeScript target.');
  if (options['minimum-react'] !== undefined && options.target !== 'react')
    throw new Error('--minimum-react requires the react target.');
  return options;
}

function showDiagnostic(stream, diagnostic) {
  const at = diagnostic.location;
  const location = at ? `${at.file}:${at.line}:${at.column}: ` : '';
  const capability = diagnostic.capabilityKey ? ` [${diagnostic.capabilityKey}]` : '';
  stream.write(
    `${location}[${diagnostic.code}] (${diagnostic.category})${capability} ${diagnostic.message}\n`
  );
  if (diagnostic.callChain?.length) stream.write(`  ${diagnostic.callChain.join(' -> ')}\n`);
}

async function publishFile(destination, source) {
  const temporary = path.join(path.dirname(destination), `.proto-compile-${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx');
  try {
    try {
      await file.writeFile(source, 'utf8');
    } finally {
      await file.close();
    }
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function* inputSymlinks(input, directory, options, pending = new Set()) {
  const { root } = path.parse(input);
  if (root) directory = path.resolve(directory, root);
  const separator = path.sep === '\\' ? /[\\/]/ : '/';
  for (const part of input.slice(root.length).split(separator)) {
    if (!part || part === '.') continue;
    if (part === '..') {
      directory = path.dirname(directory);
      continue;
    }
    const entryPath = path.join(directory, part);
    const entry = lstatSync(entryPath, options);
    if (!entry) return;
    if (!entry.isSymbolicLink()) {
      directory = entryPath;
      continue;
    }
    yield entry;
    if (pending.has(entryPath)) return;
    pending.add(entryPath);
    // Resolve the target before applying any following path components, including '..'.
    directory = yield* inputSymlinks(readlinkSync(entryPath), directory, options, pending);
    pending.delete(entryPath);
    if (!directory) return;
  }
  return directory;
}

function assertSeparateOutput(destination, closure, bindingsFile) {
  const options = { bigint: true, throwIfNoEntry: false };
  const output = lstatSync(destination, options);
  if (!output) return;

  const inputs = new Set(closure.rootNames);
  for (const file of [...closure.files, ...closure.resolutionFiles]) inputs.add(file.path);
  if (bindingsFile) inputs.add(bindingsFile);
  // Rename replaces a destination symlink itself. Only protect links the input traverses.
  const outputIsLink = output.isSymbolicLink();
  const directory = process.cwd();
  for (const input of inputs) {
    const entries = outputIsLink
      ? inputSymlinks(input, directory, options)
      : [statSync(input, options)];
    for (const entry of entries) {
      if (entry?.dev === output.dev && entry.ino === output.ino) {
        throw new Error(`Compilation output would overwrite input file: ${input}`);
      }
    }
  }
}

export async function runCompileCli(args, io = process) {
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    io.stdout.write(usage);
    return 0;
  }

  const cwd = process.cwd();
  let options;
  let bindings;
  try {
    options = parseArguments(args);
    if (options.bindings !== undefined) {
      bindings = await readBindings(options.bindings, cwd, options.target);
    }
  } catch (error) {
    io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n${usage}`);
    return 64;
  }

  const emit = emitters[options.target];
  try {
    const program = createProtoProgram({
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
      for (const diagnostic of result.diagnostics) showDiagnostic(io.stderr, diagnostic);
      return result.diagnostics.some((item) => item.category === 'source-invalid') ? 1 : 2;
    }
    const source = await emit(result.component, {
      bindings,
      trustedHostTypes: options.trustedHostTypes,
      minimumReact: options['minimum-react'],
    });
    if (options.out) {
      const destination = path.resolve(cwd, options.out);
      const bindingsFile = options.bindings ? path.resolve(cwd, options.bindings) : undefined;
      assertSeparateOutput(destination, result.sourceClosure, bindingsFile);
      await publishFile(destination, source);
    } else io.stdout.write(source);
    return 0;
  } catch (error) {
    if (error instanceof ProtoProjectError) {
      io.stderr.write(`${error.message}\n${usage}`);
      return 64;
    }
    if (error instanceof ComponentIRDiagnostic) {
      io.stderr.write(`[${error.code}] (${error.category}) ${error.message}\n`);
      if (error.category === 'extern-unbound') {
        if (error.bindings.length) {
          io.stderr.write(`  ${error.bindings.map((id) => JSON.stringify(id)).join(' -> ')}\n`);
        }
        return 2;
      }
      return error.category === 'backend-missing' ? 2 : 1;
    }
    io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
