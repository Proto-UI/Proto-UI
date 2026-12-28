/**
 * Instrumentation hooks for the golden manifest inventory.
 *
 * Loaded through `NODE_OPTIONS=--import <this file>` so every test process
 * (including the spawned CLI) records, as JSON lines in `$GOLDEN_INVENTORY`:
 *   - `program`  every `createProtoProgram` input, with the text of its roots;
 *   - `produce`  every `produceComponentIR` call, its status, the complete
 *                ComponentIR it produced, and the text of every file under a
 *                temporary directory that the compiler read while building or
 *                producing from the program. Those reads are exactly the extra
 *                inputs a manifest entry has to replay;
 *   - `emit`     every IR handed to one of the six target emitters.
 *
 * The compiler sources are patched in memory for the instrumented run only.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const compilerRoot = new URL('../../../', import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const replay = new AsyncLocalStorage();
const replayInputs = new Map();

const out = process.env.GOLDEN_INVENTORY;
const test = process.argv[1] ? process.argv[1].split('/').pop() : '?';
const pid = process.pid;
const programs = new WeakMap();
let seq = 0;

const collectors = [];
const readFileSync = fs.readFileSync;
fs.readFileSync = function patched(target, ...rest) {
  if (
    collectors.length &&
    typeof target === 'string' &&
    path.isAbsolute(target) &&
    !target.startsWith(repoRoot)
  ) {
    try {
      const text = readFileSync.call(this, target, 'utf8');
      for (const collector of collectors) collector.set(target, text);
    } catch {
      /* unreadable: the program cannot use it either */
    }
  }
  return readFileSync.call(this, target, ...rest);
};
syncBuiltinESMExports();

const log = (record) => {
  if (out) fs.appendFileSync(out, `${JSON.stringify({ test, pid, ...record })}\n`);
};

globalThis.__goldenInventory = {
  replay(call, entry) {
    if (!entry) return replay.run({}, call);
    const { id, origin, entry: selected, fileName, dir, publicName, exportName, ...input } = entry;
    const key = JSON.stringify(input);
    if (!replayInputs.has(key)) {
      const id = `${pid}:replay:${seq++}`;
      replayInputs.set(key, id);
      log({ t: 'replay-input', id, input });
    }
    return replay.run(
      {
        input: replayInputs.get(key),
        selection: {
          ...(selected ? { entry: selected } : {}),
          ...(fileName ? { fileName } : {}),
          ...(dir ? { dir } : {}),
          publicName,
          exportName,
        },
      },
      call
    );
  },
  program(input) {
    const id = `${pid}:${seq++}`;
    const cwd = input.currentDirectory ?? process.cwd();
    const files = {};
    for (const name of input.rootNames ?? []) {
      const abs = path.resolve(cwd, name);
      const override = input.sourceOverrides?.[abs] ?? input.sourceOverrides?.[name];
      if (typeof override === 'string') files[abs] = { text: override, override: true };
      else {
        try {
          files[abs] = { text: readFileSync(abs, 'utf8') };
        } catch {
          files[abs] = { text: null };
        }
      }
    }
    // Overrides may supply imported helpers or project files, not just roots.
    // Keep the complete input map so replay uses the same source closure.
    for (const [name, text] of Object.entries(input.sourceOverrides ?? {}))
      files[path.resolve(cwd, name)] = { text, override: true };
    const record = {
      id,
      replay: Boolean(replay.getStore()),
      rootNames: [...input.rootNames],
      currentDirectory: cwd,
      project: input.project ?? null,
      compilerOptions: input.compilerOptions ?? null,
      files,
      read: {},
    };
    return record;
  },
  begin() {
    collectors.push(new Map());
  },
  end() {
    return collectors.pop();
  },
  link(program, record) {
    if (program && typeof program === 'object') {
      // Effective parsed texts also cover TypeScript's source-file caches and
      // symlinked temporary projects, without reading a later disk revision.
      for (const source of program.getSourceFiles()) {
        const name = source.fileName;
        if (!name.startsWith(repoRoot)) record.read[name] = source.text;
        if (record.files[name]) record.files[name].text = source.text;
      }
      const options = program.getCompilerOptions();
      const resolve = (name) => {
        let ancestor = path.resolve(name);
        while (!fs.existsSync(ancestor) && path.dirname(ancestor) !== ancestor)
          ancestor = path.dirname(ancestor);
        try {
          return path.join(fs.realpathSync(ancestor), path.relative(ancestor, name));
        } catch {
          return path.resolve(name);
        }
      };
      const base = options.baseUrl ?? options.pathsBasePath ?? record.currentDirectory;
      record.replayCompilerOptions = {
        ...record.compilerOptions,
        ...(options.baseUrl ? { baseUrl: resolve(options.baseUrl) } : {}),
        ...(options.paths
          ? {
              paths: Object.fromEntries(
                Object.entries(options.paths).map(([key, values]) => [
                  key,
                  values.map((value) => resolve(path.resolve(base, value))),
                ])
              ),
              pathsBasePath: resolve(base),
            }
          : {}),
      };
      programs.set(program, record);
      log({ t: 'program', ...record });
    }
  },
  produce(program, entry, result, read) {
    const record = programs.get(program);
    if (record) {
      for (const [name, text] of read) record.read[name] = text;
      if (!record.closureLogged && result?.sourceClosure) {
        record.closureLogged = true;
        log({
          t: 'closure',
          program: record.id,
          files: result.sourceClosure.files,
          resolutions: result.sourceClosure.resolutions,
        });
      }
    }
    log({
      t: 'produce',
      program: record?.id ?? null,
      replay: Boolean(replay.getStore()),
      entry,
      replayInput: replay.getStore()?.input ?? null,
      replaySelection: replay.getStore()?.selection ?? null,
      status: result?.status ?? null,
      // Keep the observation itself: normalization must not discard a distinct
      // IR just because two calls happen to select the same public name.
      component: result?.status === 'produced' ? result.component : null,
      read: record?.read ?? {},
    });
  },
  emit(target) {
    // Emitters also receive deliberately malformed IR in negative tests. Do
    // not inspect it or serialize BigInt/accessors before native validation.
    log({ t: 'emit', target });
  },
};

const WRAPPED = {
  'src/frontend/program.ts': ['createProtoProgram', 'program'],
  'src/producer.ts': ['produceComponentIR', 'produce'],
  'src/targets/react.ts': ['emitReact', 'react'],
  'src/targets/gpui.ts': ['emitGpui', 'gpui'],
  'src/targets/vue3.ts': ['emitVue3', 'vue3'],
  'src/targets/vue2.ts': ['emitVue2', 'vue2'],
  'src/targets/web-components.ts': ['emitWebComponents', 'web-components'],
  'src/targets/flutter.ts': ['emitFlutter', 'flutter'],
  'test/golden/harness.mjs': ['loadProgram', 'replay'],
};

const wrapper = (name, kind) => {
  const call =
    kind === 'program'
      ? `const __rec = globalThis.__goldenInventory.program(arguments[0]); globalThis.__goldenInventory.begin(); let __p; try { __p = __golden_orig_${name}(...arguments); } finally { __rec.read = Object.fromEntries(globalThis.__goldenInventory.end()); } globalThis.__goldenInventory.link(__p, __rec); return __p;`
      : kind === 'produce'
        ? `globalThis.__goldenInventory.begin(); let __r; try { __r = __golden_orig_${name}(...arguments); } finally { globalThis.__goldenInventory.produce(arguments[0], arguments[1], __r, globalThis.__goldenInventory.end()); } return __r;`
        : `globalThis.__goldenInventory.emit(${JSON.stringify(kind)}); return __golden_orig_${name}(...arguments);`;
  return `\nexport function ${name}(...args: any[]): any { ${call} }\n`;
};

registerHooks({
  load(url, context, nextLoad) {
    const hit = Object.entries(WRAPPED).find(
      ([relative]) => url === new URL(relative, compilerRoot).href
    );
    if (!hit) return nextLoad(url, context);
    const result = nextLoad(url, context);
    const source =
      typeof result.source === 'string'
        ? result.source
        : Buffer.from(result.source).toString('utf8');
    const [name, kind] = hit[1];
    const parsed = ts.createSourceFile(url, source, ts.ScriptTarget.Latest, true);
    const declaration = parsed.statements.find(
      (node) =>
        ts.isFunctionDeclaration(node) &&
        node.name?.text === name &&
        node.body &&
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
        !node.modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
    );
    if (!declaration) throw new Error(`golden inventory: cannot find ${name} in ${url}`);
    const exported = declaration.modifiers.find(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword
    );
    const renamed =
      source.slice(0, declaration.name.getStart(parsed)) +
      `__golden_orig_${name}` +
      source.slice(declaration.name.end);
    const patched = renamed.slice(0, exported.getStart(parsed)) + renamed.slice(exported.end);
    return {
      ...result,
      source:
        patched +
        (kind === 'replay'
          ? `\nexport function ${name}(...args) { return globalThis.__goldenInventory.replay(() => __golden_orig_${name}(...args), MANIFEST.includes(args[0]) ? args[0] : null); }\n`
          : wrapper(name, kind)),
    };
  },
});
