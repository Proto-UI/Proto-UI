/**
 * Instrumentation hooks for the golden manifest inventory.
 *
 * Loaded through `NODE_OPTIONS=--import <this file>` so every test process
 * (including the spawned CLI) records, as JSON lines in `$GOLDEN_INVENTORY`:
 *   - `program`  every `createProtoProgram` input, with the text of its roots;
 *   - `produce`  every `produceComponentIR` call, its status, the sha256 of the
 *                ComponentIR it produced, and the text of every file under a
 *                temporary directory that the compiler read while building or
 *                producing from the program. Those reads are exactly the extra
 *                inputs a manifest entry has to replay;
 *   - `emit`     every IR handed to one of the six target emitters.
 *
 * The compiler sources are patched in memory for the instrumented run only.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';

const out = process.env.GOLDEN_INVENTORY;
const test = process.argv[1] ? process.argv[1].split('/').pop() : '?';
const pid = process.pid;
const programs = new WeakMap();
let seq = 0;

let recording = false;
let collector = null;
const readFileSync = fs.readFileSync;
fs.readFileSync = function patched(target, ...rest) {
  if (recording && collector && typeof target === 'string' && /^\/(tmp|var\/tmp)\//.test(target)) {
    try {
      collector.set(target, readFileSync.call(this, target, 'utf8'));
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
      rootNames: input.rootNames,
      currentDirectory: cwd,
      project: input.project ?? null,
      compilerOptions: input.compilerOptions ?? null,
      files,
      read: {},
    };
    log({ t: 'program', ...record });
    return record;
  },
  begin() {
    collector = new Map();
    recording = true;
  },
  end() {
    recording = false;
    const read = collector;
    collector = null;
    return read;
  },
  link(program, record) {
    if (program && typeof program === 'object') programs.set(program, record);
  },
  produce(program, entry, result, read) {
    const record = programs.get(program);
    if (record) for (const [name, text] of read) record.read[name] = text;
    // The program directory only ever shows up as a path in diagnostics, so the
    // digest is taken with that directory masked out.
    const cwd = record?.currentDirectory ?? process.cwd();
    log({
      t: 'produce',
      program: record?.id ?? null,
      entry,
      status: result?.status ?? null,
      digest:
        result?.status === 'produced' && result.component
          ? createHash('sha256')
              .update(JSON.stringify(result.component).split(cwd).join('<cwd>'))
              .digest('hex')
          : null,
      read: record?.read ?? {},
    });
  },
  emit(target, ir) {
    log({ t: 'emit', target, name: ir?.name ?? null, id: ir?.id ?? null });
  },
};

const WRAPPED = {
  '/src/frontend/program.ts': ['createProtoProgram', 'program'],
  '/src/producer.ts': ['produceComponentIR', 'produce'],
  '/src/targets/react.ts': ['emitReact', 'react'],
  '/src/targets/gpui.ts': ['emitGpui', 'gpui'],
  '/src/targets/vue3.ts': ['emitVue3', 'vue3'],
  '/src/targets/vue2.ts': ['emitVue2', 'vue2'],
  '/src/targets/web-components.ts': ['emitWebComponents', 'web-components'],
  '/src/targets/flutter.ts': ['emitFlutter', 'flutter'],
};

const wrapper = (name, kind) => {
  const call =
    kind === 'program'
      ? `const __rec = globalThis.__goldenInventory.program(arguments[0]); globalThis.__goldenInventory.begin(); let __p; try { __p = __golden_orig_${name}(...arguments); } finally { __rec.read = Object.fromEntries(globalThis.__goldenInventory.end()); } globalThis.__goldenInventory.link(__p, __rec); return __p;`
      : kind === 'produce'
        ? `globalThis.__goldenInventory.begin(); let __r; try { __r = __golden_orig_${name}(...arguments); } finally { globalThis.__goldenInventory.produce(arguments[0], arguments[1], __r, globalThis.__goldenInventory.end()); } return __r;`
        : `globalThis.__goldenInventory.emit(${JSON.stringify(kind)}, arguments[0]); return __golden_orig_${name}(...arguments);`;
  return `\nexport function ${name}(...args: any[]): any { ${call} }\n`;
};

registerHooks({
  load(url, context, nextLoad) {
    const hit = Object.entries(WRAPPED).find(([suffix]) => url.endsWith(suffix));
    if (!hit) return nextLoad(url, context);
    const result = nextLoad(url, context);
    const source =
      typeof result.source === 'string'
        ? result.source
        : Buffer.from(result.source).toString('utf8');
    const [name, kind] = hit[1];
    const declared = new RegExp(`export function ${name}\\(`);
    if (!declared.test(source)) throw new Error(`golden inventory: cannot find ${name} in ${url}`);
    return {
      ...result,
      source: source.replace(declared, `function __golden_orig_${name}(`) + wrapper(name, kind),
    };
  },
});
