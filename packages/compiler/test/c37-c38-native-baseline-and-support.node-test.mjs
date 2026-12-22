// Compiler 99 Stage 4 — C37 (Multi-Host Independent Handwritten Native Baselines) &
// C38 (Minimal Reachable Runtime Support & Closure Proofs) across all 5 official targets:
// React, Vue 3, Vue 2, Web Components, and GPUI (Rust).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const compilerRoot = fileURLToPath(new URL('../', import.meta.url));
const benchmarkDir = new URL('./benchmarks/', import.meta.url);
const examplesProject = path.join(repoRoot, 'internal/compiler/examples/tsconfig.json');
const toggleSource = path.join(
  repoRoot,
  'internal/compiler/examples/controlled-toggle.proto.ts.txt'
);
const badgeSource = path.join(repoRoot, 'internal/compiler/examples/readonly-badge.proto.ts.txt');
const tabsSource = path.join(
  repoRoot,
  'internal/compiler/examples/context-owned-async-tabs.proto.ts.txt'
);
const contextOwnerSource = fileURLToPath(
  new URL('./fixtures/authoring-context/owner.proto.ts.txt', import.meta.url)
);
const contextProject = fileURLToPath(
  new URL('./fixtures/authoring-context/tsconfig.json', import.meta.url)
);
const lucideActivitySource = path.join(
  repoRoot,
  'packages/prototypes/lucide/src/icons/activity.ts'
);
const lucideZoomOutSource = path.join(repoRoot, 'packages/prototypes/lucide/src/icons/zoom-out.ts');
const baseButtonSource = path.join(repoRoot, 'packages/prototypes/base/src/button/button.proto.ts');
const baseToggleSource = path.join(repoRoot, 'packages/prototypes/base/src/toggle/toggle.proto.ts');

const win = new Window({ url: 'http://localhost/' });
const domGlobals = [
  'window',
  'document',
  'HTMLElement',
  'Element',
  'SVGElement',
  'Event',
  'EventTarget',
  'MouseEvent',
  'PointerEvent',
  'KeyboardEvent',
  'FocusEvent',
  'CustomEvent',
  'Node',
  'Text',
  'DocumentFragment',
  'customElements',
  'navigator',
  'MutationObserver',
  'getComputedStyle',
];
const previousGlobals = new Map(
  domGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
);
const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
for (const name of domGlobals) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value: name === 'window' ? win : win[name],
  });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
});
test.after(async () => {
  await win.happyDOM.close();
  for (const [name, desc] of previousGlobals) {
    if (desc) Object.defineProperty(globalThis, name, desc);
    else delete globalThis[name];
  }
  if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
  else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

// Load framework runtimes AFTER installing happy-dom globals so @vue/runtime-dom binds `document`.
const React = require('react');
const { createRoot } = require('react-dom/client');
const Vue3 = require('vue');
const Vue2 = require('vue2');

// Preload compiler support ESM namespaces once for in-memory execution in happy-dom.
const supportModules = {
  '@proto.ui/compiler/support/actions': await import('../src/support/actions.ts'),
  '@proto.ui/compiler/support/context': await import('../src/support/context.ts'),
  '@proto.ui/compiler/support/elements': await import('../src/support/elements.ts'),
  '@proto.ui/compiler/support/owned-tasks': await import('../src/support/owned-tasks.ts'),
  '@proto.ui/compiler/support/react': await import('../src/support/react/index.ts'),
  '@proto.ui/compiler/support/react/earlier': await import('../src/support/react/earlier.ts'),
  '@proto.ui/compiler/support/react/retained': await import('../src/support/react/retained.ts'),
  '@proto.ui/compiler/support/values': await import('../src/support/values.ts'),
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const flush = () => new Promise((resolve) => setImmediate(resolve));
const gzipBytes = (buf) => gzipSync(buf, { level: 9 }).byteLength;
const brotliBytes = (buf) =>
  brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength;

function findTool(name) {
  for (const bin of [name, path.join(os.homedir(), '.cargo', 'bin', name)]) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return undefined;
}
const rustfmtBin = findTool('rustfmt');

const EMPTY_AUTHORED_SOURCE = `import { definePrototype } from '@proto.ui/core/authoring';
export default definePrototype({
  name: 'empty-box',
  setup() {
    return (view) => view.el('span', {}, []);
  },
});
`;

function produceAuthored(
  fileName,
  publicName,
  { exportName = 'default', project, sourceOverrides } = {}
) {
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: repoRoot,
    ...(project
      ? { project }
      : { compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } } }),
    ...(sourceOverrides ? { sourceOverrides } : {}),
  });
  const result = produceComponentIR(program, { fileName, exportName, publicName });
  assert.equal(result.status, 'produced', `${publicName}: ${JSON.stringify(result.diagnostics)}`);
  return result.component;
}

function emptyComponentIR(name = 'EmptyBox') {
  return produceAuthored(toggleSource, name, {
    project: examplesProject,
    sourceOverrides: { [toggleSource]: EMPTY_AUTHORED_SOURCE },
  });
}

function emitAllTargets(
  ir,
  { reactOptions = { minimumReact: '19.2' }, webBindings, gpuiBindings } = {}
) {
  return {
    react: emitReact(ir, { ...reactOptions, ...(webBindings ? { bindings: webBindings } : {}) }),
    vue3: emitVue3(ir, webBindings ? { bindings: webBindings } : {}),
    vue2: emitVue2(ir, webBindings ? { bindings: webBindings } : {}),
    'web-components': emitWebComponents(ir, webBindings ? { bindings: webBindings } : {}),
    gpui: emitGpui(ir, gpuiBindings ? { bindings: gpuiBindings } : {}),
  };
}

function loadTsModule(sourceText, extraDeps = {}) {
  const { outputText } = ts.transpileModule(sourceText, {
    fileName: 'module.ts',
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const deps = { ...supportModules, ...extraDeps };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', 'performance', outputText)(
    (name) => (Object.hasOwn(deps, name) ? deps[name] : require(name)),
    mod,
    mod.exports,
    performance
  );
  return mod.exports;
}

// ---------------------------------------------------------------------------
// TypeScript & Rust support import parsers / validators
// ---------------------------------------------------------------------------

const TS_SUPPORT_PREFIX = '@proto.ui/compiler/support/';

function parseTsSupportImports(sourceText, fileName = 'generated.tsx') {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.ESNext, true);
  const byModule = new Map();
  const runtimeBindings = [];
  const allBindings = [];
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const mod = stmt.moduleSpecifier.text;
    if (!mod.startsWith(TS_SUPPORT_PREFIX)) continue;
    const clause = stmt.importClause;
    if (!clause) continue;
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      const names = [];
      for (const el of bindings.elements) {
        const exported = (el.propertyName ?? el.name).text;
        const local = el.name.text;
        const typeOnly = Boolean(clause.isTypeOnly || el.isTypeOnly);
        allBindings.push({ module: mod, exported, local, typeOnly });
        if (!typeOnly) {
          names.push(exported);
          runtimeBindings.push({ module: mod, exported, local });
        }
      }
      if (names.length) byModule.set(mod, names.sort());
    }
  }
  return { byModule, runtimeBindings, allBindings };
}

function assertEveryTsSupportImportUsed(sourceText, label) {
  const sf = ts.createSourceFile(`${label}.tsx`, sourceText, ts.ScriptTarget.ESNext, true);
  const { runtimeBindings } = parseTsSupportImports(sourceText, `${label}.tsx`);
  if (!runtimeBindings.length) return;
  const usedIdentifiers = new Set();
  const visit = (node) => {
    if (ts.isImportDeclaration(node)) return;
    if (ts.isIdentifier(node)) usedIdentifiers.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  for (const binding of runtimeBindings) {
    assert.equal(
      usedIdentifiers.has(binding.local),
      true,
      `${label}: emitted unused support import ${binding.exported} from ${binding.module}`
    );
  }
}

function stripRustCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < source.length && source[i] !== '"') {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') out += '\n';
          i += 2;
          continue;
        }
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i++;
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function readGpuiSupportExports() {
  const supportUrl = new URL('../support/gpui/src/', import.meta.url);
  const topDecl =
    /^(?:#\[[^\]]*\]\s*)*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  const indentedDecl =
    /^ {4}(?:#\[[^\]]*\]\s*)*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|static)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  const lineExports = (src, pat) => {
    const set = new Set();
    for (const line of src.split('\n')) {
      const m = pat.exec(line);
      if (m) set.add(m[1]);
    }
    return set;
  };
  const libText = stripRustCommentsAndStrings(readFileSync(new URL('lib.rs', supportUrl), 'utf8'));
  const fileExports = new Map();
  for (const entry of readdirSync(supportUrl)) {
    if (!entry.endsWith('.rs') || entry === 'lib.rs') continue;
    fileExports.set(
      entry.slice(0, -3),
      lineExports(
        stripRustCommentsAndStrings(readFileSync(new URL(entry, supportUrl), 'utf8')),
        topDecl
      )
    );
  }
  const rootExports = lineExports(libText, topDecl);
  const modules = new Map();
  for (const m of libText.matchAll(/^pub\s+mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/gm)) {
    modules.set(m[1], fileExports.get(m[1]));
  }
  for (const m of libText.matchAll(/^pub\s+mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm)) {
    let depth = 0;
    let body = '';
    for (let i = m.index + m[0].length - 1; i < libText.length; i++) {
      if (libText[i] === '{') depth++;
      else if (libText[i] === '}' && --depth === 0) {
        body = libText.slice(m.index + m[0].length, i);
        break;
      }
    }
    modules.set(m[1], lineExports(body, indentedDecl));
  }
  for (const m of libText.matchAll(/^pub\s+use\s+([A-Za-z_][A-Za-z0-9_]*)::\{([^}]*)\}\s*;/gm)) {
    const src = fileExports.get(m[1]);
    for (const raw of m[2].split(',')) {
      const name = raw.trim();
      if (name && src?.has(name)) rootExports.add(name);
    }
  }
  for (const m of libText.matchAll(
    /^pub\s+use\s+([A-Za-z_][A-Za-z0-9_]*)::([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*;/gm
  )) {
    const src = fileExports.get(m[1]);
    if (src?.has(m[2])) rootExports.add(m[3] ?? m[2]);
  }
  return { rootExports, modules };
}

function parseGpuiSupportUses(rustSource) {
  const code = stripRustCommentsAndStrings(rustSource);
  const imports = [];
  const aliases = new Map();
  for (const m of code.matchAll(
    /use\s+(?:::)?proto_ui_gpui_support(?:::([^;]+)|\s+as\s+([A-Za-z_][A-Za-z0-9_]*));/g
  )) {
    if (m[2]) {
      imports.push(`self as ${m[2]}`);
      aliases.set(m[2], { kind: 'root' });
      continue;
    }
    const inner = m[1].trim().replace(/^\{|\}$/g, '');
    for (const raw of inner.split(',')) {
      const item = raw.trim();
      if (!item) continue;
      imports.push(item);
      const asMatch = /^(.*?)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(item);
      if (asMatch) {
        const target = asMatch[1].trim();
        const alias = asMatch[2];
        aliases.set(alias, target === 'self' ? { kind: 'root' } : { kind: 'module', name: target });
      } else {
        aliases.set(item, { kind: 'export', name: item });
      }
    }
  }
  return { code, imports, aliases };
}

function validateGpuiSupportAgainstModel(rustSource, model, label) {
  const { code, imports, aliases } = parseGpuiSupportUses(rustSource);
  const body = code.replace(/use\s+(?:::)?proto_ui_gpui_support[^;]*;/g, '');
  const referenced = new Set();

  for (const [alias, info] of aliases) {
    if (info.kind === 'export') {
      if (!model.rootExports.has(info.name)) {
        throw new Error(`[${label}] missing support helper ${info.name}`);
      }
      const re = new RegExp(`\\b${alias}\\b`);
      assert.ok(re.test(body), `${label}: unused GPUI support import ${alias}`);
      referenced.add(info.name);
      continue;
    }
    const re = new RegExp(
      `\\b${alias}::([A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)`,
      'g'
    );
    const hits = [...body.matchAll(re)];
    assert.ok(hits.length > 0, `${label}: unused GPUI support alias ${alias}`);
    for (const hit of hits) {
      const segs = hit[1].split('::');
      if (info.kind === 'module') {
        const modExports = model.modules.get(info.name);
        if (!modExports?.has(segs[0])) {
          throw new Error(`[${label}] missing support helper ${info.name}::${segs.join('::')}`);
        }
        referenced.add(`${info.name}::${segs[0]}`);
      } else if (model.modules.has(segs[0])) {
        if (segs.length > 1 && !model.modules.get(segs[0]).has(segs[1])) {
          throw new Error(`[${label}] missing support helper ${segs.join('::')}`);
        }
        referenced.add(segs.length > 1 ? `${segs[0]}::${segs[1]}` : segs[0]);
      } else {
        if (!model.rootExports.has(segs[0])) {
          throw new Error(`[${label}] missing support helper ${segs.join('::')}`);
        }
        referenced.add(segs[0]);
      }
    }
  }
  return { imports, referenced };
}

function assertStaticRustValid(rustSource, label) {
  const stripped = stripRustCommentsAndStrings(rustSource);
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
    else if (ch in pairs) {
      assert.equal(stack.pop(), pairs[ch], `${label}: unbalanced Rust delimiter ${ch}`);
    }
  }
  assert.equal(stack.length, 0, `${label}: unclosed Rust delimiters ${JSON.stringify(stack)}`);
  assert.match(stripped, /\bimpl\s+g::Render\s+for\s+\w+/, `${label}: missing g::Render impl`);
}

function measureRustFootprint(rustSource, structName) {
  const buf = Buffer.from(rustSource, 'utf8');
  const lines = rustSource.trimEnd().split('\n').length;
  const { imports } = parseGpuiSupportUses(rustSource);
  const structMatch = new RegExp(
    `pub\\s+struct\\s+${structName}(?:\\s*;|\\s*\\{([^}]*)\\})`,
    'm'
  ).exec(rustSource);
  const structFields = structMatch?.[1]
    ? structMatch[1]
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('//') && line.includes(':')).length
    : 0;
  const crateDeps = [
    ...new Set([...rustSource.matchAll(/use\s+::([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1])),
  ].sort();
  return {
    lines,
    sourceBytes: buf.byteLength,
    gzipBytes: gzipBytes(buf),
    brotliBytes: brotliBytes(buf),
    supportImports: imports,
    structFields,
    crateDeps,
  };
}

async function checkRustfmtIfAvailable(t, files) {
  if (!rustfmtBin) return false;
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pui-c37-rustfmt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    await writeFile(full, content);
    const res = spawnSync(rustfmtBin, ['--edition', '2021', '--check', full], { encoding: 'utf8' });
    assert.equal(res.status, 0, `rustfmt --check failed for ${name}:\n${res.stdout}${res.stderr}`);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Esbuild bundling & retained-support measurement
// ---------------------------------------------------------------------------

async function createBundleWorkspace(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pui-c37-c38-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const links = [
    ['@proto.ui/compiler', compilerRoot],
    ...['react', 'react-dom', 'vue'].map((pkg) => [
      pkg,
      path.dirname(require.resolve(`${pkg}/package.json`)),
    ]),
  ];
  for (const [name, target] of links) {
    const dest = path.join(dir, 'node_modules', name);
    await mkdir(path.dirname(dest), { recursive: true });
    await symlink(target, dest, 'dir');
  }
  return dir;
}

async function measureWebBundle(dir, entryFile, sourceText, { expectZeroSupport = false } = {}) {
  const fullEntry = path.join(dir, entryFile);
  await mkdir(path.dirname(fullEntry), { recursive: true });
  await writeFile(fullEntry, sourceText);
  const artifact = await build({
    absWorkingDir: dir,
    entryPoints: [entryFile],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    write: false,
    metafile: true,
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'vue', './loader.ts'],
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const bytes = artifact.outputFiles[0].contents;
  const text = artifact.outputFiles[0].text;
  const output = Object.values(artifact.metafile.outputs)[0];
  assert.ok(output.inputs[entryFile]?.bytesInOutput > 0, `${entryFile} must emit executable code`);
  const support = Object.entries(output.inputs)
    .filter(([file, info]) => file !== entryFile && info.bytesInOutput > 0)
    .map(([file, info]) => ({
      file: path.relative(repoRoot, path.resolve(dir, file)),
      bytes: info.bytesInOutput,
    }))
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const retainedSupportBytes = support.reduce((sum, item) => sum + item.bytes, 0);
  if (expectZeroSupport) {
    assert.deepEqual(
      support,
      [],
      `${entryFile} must retain zero external/support modules, retained: ${JSON.stringify(support)}`
    );
    assert.equal(retainedSupportBytes, 0);
  }
  return {
    sourceBytes: Buffer.byteLength(sourceText, 'utf8'),
    minifiedBytes: bytes.byteLength,
    gzipBytes: gzipBytes(bytes),
    brotliBytes: brotliBytes(bytes),
    retainedSupportBytes,
    retainedSupport: support,
    text,
  };
}

// ---------------------------------------------------------------------------
// Unified multi-host live test harness for EmptyBox & ControlledToggle
// ---------------------------------------------------------------------------

let wcTagCounter = 0;
const wcRegisteredTags = new WeakMap();

function ensureCustomElementTag(Component, prefix) {
  let tag = wcRegisteredTags.get(Component);
  if (!tag) {
    tag = `${prefix}-${wcTagCounter++}`;
    win.customElements.define(tag, Component);
    wcRegisteredTags.set(Component, tag);
  }
  return tag;
}

function readHandle(read) {
  try {
    return { value: read() };
  } catch (error) {
    return { name: error.name, code: error.code };
  }
}

async function mountEmptyHost(target, Component) {
  const host = win.document.body.appendChild(win.document.createElement('div'));
  if (target === 'react') {
    const root = createRoot(host);
    await React.act(async () => {
      root.render(React.createElement(Component));
    });
    return {
      tag: () => host.firstElementChild?.tagName,
      text: () => host.textContent,
      dispose: async () => {
        await React.act(async () => root.unmount());
        host.remove();
      },
    };
  }
  if (target === 'vue3') {
    const app = Vue3.createApp({ render: () => Vue3.h(Component) });
    app.mount(host);
    await Vue3.nextTick();
    await flush();
    return {
      tag: () => host.firstElementChild?.tagName,
      text: () => host.textContent,
      dispose: async () => {
        app.unmount();
        host.remove();
        await flush();
      },
    };
  }
  if (target === 'vue2') {
    const mountPoint = host.appendChild(win.document.createElement('div'));
    const vm = new Vue2({ render: (h) => h(Component) }).$mount(mountPoint);
    await Vue2.nextTick();
    await flush();
    return {
      tag: () => vm.$el?.tagName,
      text: () => vm.$el?.textContent ?? '',
      dispose: async () => {
        vm.$destroy();
        host.remove();
        await flush();
      },
    };
  }
  const tagName = ensureCustomElementTag(Component, 'c37-empty');
  const el = win.document.createElement(tagName);
  host.append(el);
  await flush();
  return {
    tag: () => el.firstElementChild?.tagName,
    text: () => el.textContent,
    dispose: async () => {
      el.remove();
      host.remove();
      await flush();
    },
  };
}

async function mountToggleHost(target, Component, initial) {
  const host = win.document.body.appendChild(win.document.createElement('div'));
  if (target === 'react') {
    let props = { ...initial };
    const ref = React.createRef();
    const root = createRoot(host);
    const render = () =>
      React.act(async () => {
        root.render(React.createElement(Component, { ...props, ref }));
      });
    await render();
    return {
      host,
      current: () => ref.current,
      async publish(patch) {
        props = { ...props, ...patch };
        await render();
      },
      async invoke(name) {
        let outcome;
        await React.act(async () => {
          outcome = ref.current[name]();
        });
        return outcome;
      },
      async click() {
        await React.act(async () => {
          host
            .querySelector('button')
            .dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
        });
      },
      async dispose() {
        const saved = ref.current;
        await React.act(async () => root.unmount());
        host.remove();
        return saved;
      },
    };
  }
  if (target === 'vue3') {
    let props = { ...initial };
    const handle = Vue3.ref();
    const inputs = Vue3.shallowRef(props);
    const settle = async () => {
      await Vue3.nextTick();
      await flush();
    };
    const app = Vue3.createApp({
      setup() {
        return () => Vue3.h(Component, { ...inputs.value, ref: handle });
      },
    });
    app.mount(host);
    await settle();
    return {
      host,
      current: () => handle.value,
      async publish(patch) {
        props = { ...props, ...patch };
        inputs.value = props;
        await settle();
      },
      async invoke(name) {
        const outcome = handle.value[name]();
        await settle();
        return outcome;
      },
      async click() {
        host.querySelector('button').click();
        await settle();
      },
      async dispose() {
        const saved = handle.value;
        app.unmount();
        host.remove();
        await settle();
        return saved;
      },
    };
  }
  if (target === 'vue2') {
    const { onActiveChange, ...rest } = initial;
    let props = { ...rest };
    const mountPoint = host.appendChild(win.document.createElement('div'));
    const settle = async () => {
      await Vue2.nextTick();
      await flush();
    };
    const vm = new Vue2({
      data: () => ({ frame: props }),
      render(h) {
        return h(Component, {
          props: this.frame,
          ref: 'toggle',
          on: { 'active-change': (payload) => onActiveChange?.(payload) },
        });
      },
    }).$mount(mountPoint);
    await settle();
    const current = () => vm.$refs.toggle?.handle;
    return {
      host,
      current,
      async publish(patch) {
        props = { ...props, ...patch };
        vm.frame = props;
        await settle();
      },
      async invoke(name) {
        const outcome = current()[name]();
        await settle();
        return outcome;
      },
      async click() {
        host.querySelector('button').click();
        await settle();
      },
      async dispose() {
        const saved = current();
        vm.$destroy();
        host.remove();
        await settle();
        return saved;
      },
    };
  }
  const tagName = ensureCustomElementTag(Component, 'c37-toggle');
  const el = win.document.createElement(tagName);
  const { onActiveChange, ...rest } = initial;
  if (onActiveChange) {
    el.addEventListener('activeChange', (ev) => {
      onActiveChange(ev.detail);
    });
  }
  for (const [k, v] of Object.entries(rest)) el[k] = v;
  host.append(el);
  await flush();
  return {
    host,
    current: () => el,
    async publish(patch) {
      for (const [k, v] of Object.entries(patch)) el[k] = v;
      await flush();
    },
    async invoke(name) {
      const outcome = el[name]();
      await flush();
      return outcome;
    },
    async click() {
      host
        .querySelector('button')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
      await flush();
    },
    async dispose() {
      el.remove();
      host.remove();
      await flush();
      return el;
    },
  };
}

const UNCONTROLLED_STEPS = [
  [
    'click',
    async (s) => {
      await s.click();
      return null;
    },
  ],
  ['activate', async (s) => (await s.invoke('activate')).status],
  [
    'disable-update',
    async (s) => {
      await s.publish({ disabled: true });
      return null;
    },
  ],
  ['disabled-activate', async (s) => (await s.invoke('activate')).status],
  [
    'enable-update',
    async (s) => {
      await s.publish({ disabled: false });
      return null;
    },
  ],
];

const CONTROLLED_STEPS = [
  ['request', async (s) => (await s.invoke('activate')).status],
  [
    'accept-update',
    async (s) => {
      await s.publish({ active: true });
      return null;
    },
  ],
  ['reject-request', async (s) => (await s.invoke('activate')).status],
  [
    'disable-update',
    async (s) => {
      await s.publish({ active: true, disabled: true });
      return null;
    },
  ],
  ['disabled-activate', async (s) => (await s.invoke('activate')).status],
  [
    'enable-update',
    async (s) => {
      await s.publish({ active: false, disabled: false });
      return null;
    },
  ],
];

const evSnap = (active, observedActive, observedDisabled = false) => ({
  active,
  frozen: true,
  observedActive,
  observedDisabled,
});
const snap = (active, disabled, text, renders, events) => ({
  active,
  disabled,
  text,
  type: 'button',
  className: 'authoring-toggle',
  renders,
  projection: { active, disabled, frozen: true },
  events,
});
const disposedSnap = {
  active: { name: 'DisposedInstanceError', code: 'disposed' },
  disabled: { name: 'DisposedInstanceError', code: 'disposed' },
  activate: 'disposed',
};

const EXPECTED_TOGGLE_TRACE = {
  uncontrolled: {
    initial: snap(true, false, 'On', 1, []),
    timeline: [
      {
        label: 'click',
        outcome: null,
        snapshot: snap(false, false, 'Off', 2, [evSnap(false, false)]),
      },
      {
        label: 'activate',
        outcome: 'committed',
        snapshot: snap(true, false, 'On', 3, [evSnap(false, false), evSnap(true, true)]),
      },
      {
        label: 'disable-update',
        outcome: null,
        snapshot: snap(true, true, 'On', 4, [evSnap(false, false), evSnap(true, true)]),
      },
      {
        label: 'disabled-activate',
        outcome: 'committed',
        snapshot: snap(true, true, 'On', 4, [evSnap(false, false), evSnap(true, true)]),
      },
      {
        label: 'enable-update',
        outcome: null,
        snapshot: snap(true, false, 'On', 5, [evSnap(false, false), evSnap(true, true)]),
      },
    ],
    disposed: disposedSnap,
  },
  controlled: {
    initial: snap(false, false, 'Off', 1, []),
    timeline: [
      {
        label: 'request',
        outcome: 'committed',
        snapshot: snap(false, false, 'Off', 1, [evSnap(true, false)]),
      },
      {
        label: 'accept-update',
        outcome: null,
        snapshot: snap(true, false, 'On', 2, [evSnap(true, false)]),
      },
      {
        label: 'reject-request',
        outcome: 'committed',
        snapshot: snap(true, false, 'On', 2, [evSnap(true, false), evSnap(false, true)]),
      },
      {
        label: 'disable-update',
        outcome: null,
        snapshot: snap(true, true, 'On', 3, [evSnap(true, false), evSnap(false, true)]),
      },
      {
        label: 'disabled-activate',
        outcome: 'committed',
        snapshot: snap(true, true, 'On', 3, [evSnap(true, false), evSnap(false, true)]),
      },
      {
        label: 'enable-update',
        outcome: null,
        snapshot: snap(false, false, 'Off', 4, [evSnap(true, false), evSnap(false, true)]),
      },
    ],
    disposed: disposedSnap,
  },
};

async function runToggleTrace(target, Component) {
  async function runOne(initial, steps) {
    const events = [];
    const renders = [];
    let session;
    session = await mountToggleHost(target, Component, {
      ...initial,
      styleProjection: (projection) => {
        renders.push({
          active: projection.active,
          disabled: projection.disabled,
          frozen: Object.isFrozen(projection),
        });
        return { borderLeftWidth: projection.active ? '3px' : '1px' };
      },
      onActiveChange: (payload) => {
        events.push({
          active: payload.active,
          frozen: Object.isFrozen(payload),
          observedActive: session.current().active,
          observedDisabled: session.current().disabled,
        });
      },
    });
    const capture = () => {
      const handle = session.current();
      const button = session.host.querySelector('button');
      const last = renders.at(-1);
      return {
        active: handle.active,
        disabled: handle.disabled,
        text: button.textContent,
        type: button.getAttribute('type'),
        className: button.getAttribute('class'),
        renders: renders.length,
        projection: last ? { ...last } : null,
        events: events.map((e) => ({ ...e })),
      };
    };
    const trace = { initial: capture(), timeline: [] };
    for (const [label, step] of steps) {
      const outcome = await step(session);
      trace.timeline.push({ label, outcome, snapshot: capture() });
    }
    const saved = await session.dispose();
    trace.disposed = {
      active: readHandle(() => saved.active),
      disabled: readHandle(() => saved.disabled),
      activate: saved.activate().status,
    };
    return trace;
  }
  return {
    uncontrolled: await runOne({ defaultActive: true, disabled: false }, UNCONTROLLED_STEPS),
    controlled: await runOne(
      { active: false, defaultActive: true, disabled: false },
      CONTROLLED_STEPS
    ),
  };
}

async function sampleToggleRuntime(target, Component) {
  const mountSamples = [];
  const updateSamples = [];
  const actionSamples = [];
  const iterations = 5;
  const heapBefore = process.memoryUsage().heapUsed;
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const session = await mountToggleHost(target, Component, {
      defaultActive: false,
      disabled: false,
      onActiveChange: () => {},
    });
    mountSamples.push(performance.now() - t0);

    const t1 = performance.now();
    await session.publish({ disabled: true });
    await session.publish({ disabled: false });
    updateSamples.push((performance.now() - t1) / 2);

    const t2 = performance.now();
    await session.invoke('activate');
    await session.invoke('activate');
    actionSamples.push((performance.now() - t2) / 2);

    await session.dispose();
  }
  const heapAfter = process.memoryUsage().heapUsed;
  return {
    medianMountMs: median(mountSamples),
    medianUpdateMs: median(updateSamples),
    medianActionMs: median(actionSamples),
    heapDeltaBytes: heapAfter - heapBefore,
  };
}

// ============================================================================
// Test 1: C37 — Empty Component Independent Handwritten Native Baselines (5 Targets)
// ============================================================================

test('C37: empty component matches independent handwritten native baselines across all 5 official targets with zero support', async (t) => {
  const emptyIr = emptyComponentIR('EmptyBox');
  const emitted = emitAllTargets(emptyIr);
  const workspace = await createBundleWorkspace(t);

  const webTargets = [
    ['react', 'handwritten-react-empty.tsx.in', 'tsx', { react: React }],
    ['vue3', 'handwritten-vue3-empty.ts.in', 'ts', { vue: Vue3 }],
    ['vue2', 'handwritten-vue2-empty.ts.in', 'ts', { vue: Vue2 }],
    ['web-components', 'handwritten-web-components-empty.ts.in', 'ts', {}],
  ];

  for (const [target, hwFile, ext, deps] of webTargets) {
    const hwSource = await readFile(new URL(hwFile, benchmarkDir), 'utf8');
    assert.doesNotMatch(
      hwSource,
      /@proto\.ui\/compiler|@proto\.ui\/core/,
      `${target} handwritten empty must be independent`
    );
    assert.equal(
      parseTsSupportImports(emitted[target]).runtimeBindings.length,
      0,
      `${target} empty must emit 0 support imports`
    );

    // Strict TypeScript typechecking for both generated and handwritten baselines.
    typecheckNativeModule([emitted[target]], target);
    typecheckNativeModule([hwSource], target);

    // Live behavioral parity in happy-dom.
    const GenComp = loadTsModule(emitted[target], deps).EmptyBox;
    const HwComp = loadTsModule(hwSource, deps).EmptyBox;
    const genMounted = await mountEmptyHost(target, GenComp);
    const hwMounted = await mountEmptyHost(target, HwComp);
    try {
      assert.equal(genMounted.tag(), 'SPAN', `${target} generated empty tag`);
      assert.equal(hwMounted.tag(), 'SPAN', `${target} handwritten empty tag`);
      assert.equal(genMounted.text(), hwMounted.text());
    } finally {
      await genMounted.dispose();
      await hwMounted.dispose();
    }

    // Production bundle footprint comparison (zero retained support for both).
    const genCost = await measureWebBundle(
      workspace,
      `empty-gen-${target}.${ext}`,
      emitted[target],
      {
        expectZeroSupport: true,
      }
    );
    const hwCost = await measureWebBundle(workspace, `empty-hw-${target}.${ext}`, hwSource, {
      expectZeroSupport: true,
    });
    assert.ok(
      genCost.gzipBytes <= hwCost.gzipBytes + 160,
      `${target} empty gzip (${genCost.gzipBytes} B) exceeds handwritten (${hwCost.gzipBytes} B) + 160 B`
    );
    t.diagnostic(
      `C37 empty/${target}: gen(src=${genCost.sourceBytes}B min=${genCost.minifiedBytes}B gzip=${genCost.gzipBytes}B support=${genCost.retainedSupportBytes}B) vs hw(src=${hwCost.sourceBytes}B min=${hwCost.minifiedBytes}B gzip=${hwCost.gzipBytes}B support=${hwCost.retainedSupportBytes}B)`
    );
  }

  // GPUI (Rust) empty component baseline comparison.
  const hwGpuiEmpty = await readFile(new URL('handwritten-gpui-empty.rs.in', benchmarkDir), 'utf8');
  assert.doesNotMatch(
    hwGpuiEmpty,
    /proto_ui_gpui_support/,
    'handwritten GPUI empty must be independent'
  );
  assertStaticRustValid(emitted.gpui, 'generated/gpui-empty');
  assertStaticRustValid(hwGpuiEmpty, 'handwritten/gpui-empty');
  const genGpuiEmpty = measureRustFootprint(emitted.gpui, 'EmptyBox');
  const hwGpuiEmptyMetrics = measureRustFootprint(hwGpuiEmpty, 'EmptyBox');
  assert.deepEqual(
    genGpuiEmpty.supportImports,
    [],
    'generated GPUI empty must emit 0 proto_ui_gpui_support imports'
  );
  assert.deepEqual(hwGpuiEmptyMetrics.supportImports, []);
  assert.deepEqual(genGpuiEmpty.crateDeps, ['gpui']);
  assert.deepEqual(hwGpuiEmptyMetrics.crateDeps, ['gpui']);
  await checkRustfmtIfAvailable(t, {
    'gen_empty.rs': emitted.gpui,
    'hw_empty.rs': hwGpuiEmpty,
  });
  t.diagnostic(
    `C37 empty/gpui: gen(lines=${genGpuiEmpty.lines} bytes=${genGpuiEmpty.sourceBytes}B gzip=${genGpuiEmpty.gzipBytes}B fields=${genGpuiEmpty.structFields} deps=${genGpuiEmpty.crateDeps.join(',')}) vs hw(lines=${hwGpuiEmptyMetrics.lines} bytes=${hwGpuiEmptyMetrics.sourceBytes}B gzip=${hwGpuiEmptyMetrics.gzipBytes}B fields=${hwGpuiEmptyMetrics.structFields} deps=${hwGpuiEmptyMetrics.crateDeps.join(',')})`
  );
});

// ============================================================================
// Test 2: C37 — ControlledToggle Multi-Host Handwritten Baselines (All 5 Targets)
// ============================================================================

test('C37: ControlledToggle matches independent handwritten native baselines across all 5 official targets (parity, bundle, timing, GPUI footprint)', async (t) => {
  // Cold (fresh Program) and warm (shared Program) compile timing across all 5 targets.
  const coldStart = performance.now();
  const program = createProtoProgram({
    rootNames: [toggleSource],
    currentDirectory: repoRoot,
    project: examplesProject,
  });
  const firstProduced = produceComponentIR(program, {
    fileName: toggleSource,
    exportName: 'default',
    publicName: 'ControlledToggle',
  });
  assert.equal(firstProduced.status, 'produced', JSON.stringify(firstProduced.diagnostics));
  const emitted = emitAllTargets(firstProduced.component);
  const freshProgramMs = performance.now() - coldStart;

  const warmSamples = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const res = produceComponentIR(program, {
      fileName: toggleSource,
      exportName: 'default',
      publicName: 'ControlledToggle',
    });
    assert.equal(res.status, 'produced');
    emitAllTargets(res.component);
    warmSamples.push(performance.now() - start);
  }
  const sharedProgramMedianMs = median(warmSamples);

  const workspace = await createBundleWorkspace(t);

  const webTargets = [
    ['react', 'handwritten-react-toggle.tsx.in', 'tsx', { react: React }, 4200],
    ['vue3', 'handwritten-vue3-toggle.ts.in', 'ts', { vue: Vue3 }, 4000],
    ['vue2', 'handwritten-vue2-toggle.ts.in', 'ts', { vue: Vue2 }, 4000],
    ['web-components', 'handwritten-web-components-toggle.ts.in', 'ts', {}, 4200],
  ];

  for (const [target, hwFile, ext, deps, maxRetainedSupportBytes] of webTargets) {
    const hwSource = await readFile(new URL(hwFile, benchmarkDir), 'utf8');
    assert.doesNotMatch(
      hwSource,
      /@proto\.ui\/compiler|@proto\.ui\/core/,
      `${target} handwritten toggle must have zero compiler/core imports`
    );

    // Strict TypeScript check on generated output.
    typecheckNativeModule([emitted[target]], target);

    // Apples-to-apples behavioral equivalence BEFORE comparing cost.
    const GenComp = loadTsModule(emitted[target], deps).ControlledToggle;
    const HwComp = loadTsModule(hwSource, deps).ControlledToggle;
    const genTrace = await runToggleTrace(target, GenComp);
    const hwTrace = await runToggleTrace(target, HwComp);
    assert.deepEqual(
      genTrace,
      EXPECTED_TOGGLE_TRACE,
      `${target} generated must match independent expected trace`
    );
    assert.deepEqual(
      hwTrace,
      EXPECTED_TOGGLE_TRACE,
      `${target} handwritten must match independent expected trace`
    );
    assert.deepEqual(
      genTrace,
      hwTrace,
      `${target} generated and handwritten traces must match identically`
    );

    // Production bundle footprint & retained support comparison.
    const genCost = await measureWebBundle(
      workspace,
      `toggle-gen-${target}.${ext}`,
      emitted[target]
    );
    const hwCost = await measureWebBundle(workspace, `toggle-hw-${target}.${ext}`, hwSource, {
      expectZeroSupport: true,
    });
    assert.ok(
      genCost.retainedSupportBytes <= maxRetainedSupportBytes,
      `${target} toggle retainedSupportBytes=${genCost.retainedSupportBytes} exceeds budget ${maxRetainedSupportBytes}`
    );

    // Runtime mount/update/action timing & heap delta.
    const genRuntime = await sampleToggleRuntime(target, GenComp);
    const hwRuntime = await sampleToggleRuntime(target, HwComp);
    assert.ok(
      Number.isFinite(genRuntime.medianMountMs) && Number.isFinite(hwRuntime.medianMountMs)
    );

    t.diagnostic(
      `C37 toggle/${target}: gen(src=${genCost.sourceBytes}B min=${genCost.minifiedBytes}B gzip=${genCost.gzipBytes}B brotli=${genCost.brotliBytes}B support=${genCost.retainedSupportBytes}B mount=${genRuntime.medianMountMs.toFixed(3)}ms upd=${genRuntime.medianUpdateMs.toFixed(3)}ms act=${genRuntime.medianActionMs.toFixed(3)}ms) vs hw(src=${hwCost.sourceBytes}B min=${hwCost.minifiedBytes}B gzip=${hwCost.gzipBytes}B brotli=${hwCost.brotliBytes}B support=0B mount=${hwRuntime.medianMountMs.toFixed(3)}ms upd=${hwRuntime.medianUpdateMs.toFixed(3)}ms act=${hwRuntime.medianActionMs.toFixed(3)}ms)`
    );
  }

  // Discriminating negative control: dropping the disabled guard from handwritten Vue 3 fails trace parity.
  const vue3Hw = await readFile(new URL('handwritten-vue3-toggle.ts.in', benchmarkDir), 'utf8');
  const unguardedVue3 = vue3Hw.replace(
    "      if (props.disabled === true) return { status: 'committed' };\n",
    ''
  );
  assert.notEqual(unguardedVue3, vue3Hw);
  const unguardedTrace = await runToggleTrace(
    'vue3',
    loadTsModule(unguardedVue3, { vue: Vue3 }).ControlledToggle
  );
  assert.notDeepEqual(unguardedTrace, EXPECTED_TOGGLE_TRACE);

  // GPUI (Rust) ControlledToggle & readonly AuthoringBadge baseline comparison
  // (behavioral equivalence in pinned GPUI TestAppContext is executed by gpui-target.node-test.mjs
  // via consumers/gpui/tests/handwritten_baseline/mod.rs).
  const hwGpuiToggle = await readFile(
    new URL('handwritten-gpui-toggle.rs.in', benchmarkDir),
    'utf8'
  );
  assert.doesNotMatch(
    hwGpuiToggle,
    /proto_ui_gpui_support/,
    'handwritten GPUI toggle must be independent'
  );
  assertStaticRustValid(emitted.gpui, 'generated/gpui-toggle');
  assertStaticRustValid(hwGpuiToggle, 'handwritten/gpui-toggle');
  for (const [label, src] of [
    ['generated/gpui-toggle', emitted.gpui],
    ['handwritten/gpui-toggle', hwGpuiToggle],
  ]) {
    assert.match(src, /pub struct ControlledToggleData1\b/, `${label}: Data1 payload struct`);
    assert.match(src, /pub struct ControlledToggleProps\b/, `${label}: Props struct`);
    assert.match(src, /pub defaultActive:\s*bool\b/, `${label}: defaultActive prop`);
    assert.match(src, /pub struct ControlledToggleProjection\b/, `${label}: Projection struct`);
    assert.match(src, /pub enum ControlledToggleSignal\b/, `${label}: Signal enum`);
    assert.match(src, /activeChange\(ControlledToggleData1\)/, `${label}: activeChange signal`);
    assert.match(
      src,
      /impl g::EventEmitter<ControlledToggleSignal> for ControlledToggle\b/,
      `${label}: EventEmitter`
    );
    assert.match(src, /pub struct ControlledToggleInputError\b/, `${label}: InputError struct`);
    assert.match(src, /pub struct ControlledToggleActions\b/, `${label}: Actions facade`);
    assert.match(src, /pub fn actions\b/, `${label}: actions(cx) accessor`);
    assert.match(src, /pub fn activate\b/, `${label}: activate action`);
    assert.match(src, /pub fn set_props\b/, `${label}: set_props`);
    assert.match(src, /g::Role::Button\b/, `${label}: Button role`);
    assert.match(src, /\.on_click\(/, `${label}: click listener`);
    assert.match(src, /cx\.emit\(/, `${label}: event emission`);
    assert.match(src, /cx\.notify\(/, `${label}: host notify`);
  }
  const genGpui = measureRustFootprint(emitted.gpui, 'ControlledToggle');
  const hwGpui = measureRustFootprint(hwGpuiToggle, 'ControlledToggle');
  assert.deepEqual(genGpui.supportImports, ['self as p', 'ActionOutcome']);
  assert.deepEqual(hwGpui.supportImports, []);
  assert.deepEqual(genGpui.crateDeps, ['gpui', 'proto_ui_gpui_support']);
  assert.deepEqual(hwGpui.crateDeps, ['gpui']);

  // GPUI readonly AuthoringBadge baseline comparison (ZERO support imports on both!).
  const badgeIrForGpui = produceAuthored(badgeSource, 'AuthoringBadge', {
    project: examplesProject,
  });
  const genGpuiBadgeSrc = emitGpui(badgeIrForGpui);
  const hwGpuiBadgeSrc = await readFile(
    new URL('handwritten-gpui-badge.rs.in', benchmarkDir),
    'utf8'
  );
  assert.doesNotMatch(
    hwGpuiBadgeSrc,
    /proto_ui_gpui_support/,
    'handwritten GPUI badge must be independent'
  );
  assertStaticRustValid(genGpuiBadgeSrc, 'generated/gpui-badge');
  assertStaticRustValid(hwGpuiBadgeSrc, 'handwritten/gpui-badge');
  for (const [label, src] of [
    ['generated/gpui-badge', genGpuiBadgeSrc],
    ['handwritten/gpui-badge', hwGpuiBadgeSrc],
  ]) {
    assert.match(src, /pub struct AuthoringBadgeProps\b/, `${label}: Props struct`);
    assert.match(src, /pub struct AuthoringBadgeProjection\b/, `${label}: Projection struct`);
    assert.match(src, /pub fn set_props\b/, `${label}: set_props`);
    assert.match(src, /pub fn projection\b/, `${label}: projection`);
  }
  const genGpuiBadge = measureRustFootprint(genGpuiBadgeSrc, 'AuthoringBadge');
  const hwGpuiBadge = measureRustFootprint(hwGpuiBadgeSrc, 'AuthoringBadge');
  assert.deepEqual(genGpuiBadge.supportImports, []);
  assert.deepEqual(hwGpuiBadge.supportImports, []);
  assert.deepEqual(genGpuiBadge.crateDeps, ['gpui']);
  assert.deepEqual(hwGpuiBadge.crateDeps, ['gpui']);

  // Verify the pinned GPUI Cargo TestAppContext harness binds both generated and handwritten modules.
  const gpuiBaselineHarness = await readFile(
    new URL('./consumers/gpui/tests/handwritten_baseline/mod.rs', import.meta.url),
    'utf8'
  );
  const gpuiTargetRunner = await readFile(
    new URL('./gpui-target.node-test.mjs', import.meta.url),
    'utf8'
  );
  assert.match(gpuiBaselineHarness, /trait ToggleSubject\b/);
  assert.match(gpuiBaselineHarness, /impl ToggleSubject for gen_toggle::ControlledToggle\b/);
  assert.match(gpuiBaselineHarness, /impl ToggleSubject for hw_toggle::ControlledToggle\b/);
  assert.match(gpuiBaselineHarness, /struct BrokenToggle\b/);
  assert.match(gpuiBaselineHarness, /trait BadgeSubject\b/);
  assert.match(
    gpuiBaselineHarness,
    /gpui_generated_and_handwritten_empty_views_mount_and_render_identically\b/
  );
  assert.match(gpuiTargetRunner, /handwritten-gpui-toggle\.rs\.in/);
  assert.match(gpuiTargetRunner, /handwritten-gpui-empty\.rs\.in/);
  assert.match(gpuiTargetRunner, /handwritten-gpui-badge\.rs\.in/);
  assert.match(
    gpuiTargetRunner,
    /handwritten_baseline::gpui_generated_and_handwritten_toggle_match_independent_uncontrolled_and_controlled_traces/
  );

  await checkRustfmtIfAvailable(t, {
    'gen_toggle.rs': emitted.gpui,
    'hw_toggle.rs': hwGpuiToggle,
    'gen_badge.rs': genGpuiBadgeSrc,
    'hw_badge.rs': hwGpuiBadgeSrc,
  });
  t.diagnostic(
    `C37 toggle/gpui: gen(lines=${genGpui.lines} bytes=${genGpui.sourceBytes}B gzip=${genGpui.gzipBytes}B fields=${genGpui.structFields} support=${JSON.stringify(genGpui.supportImports)}) vs hw(lines=${hwGpui.lines} bytes=${hwGpui.sourceBytes}B gzip=${hwGpui.gzipBytes}B fields=${hwGpui.structFields} support=[])`
  );
  t.diagnostic(
    `C37 badge/gpui: gen(lines=${genGpuiBadge.lines} bytes=${genGpuiBadge.sourceBytes}B gzip=${genGpuiBadge.gzipBytes}B fields=${genGpuiBadge.structFields} support=[]) vs hw(lines=${hwGpuiBadge.lines} bytes=${hwGpuiBadge.sourceBytes}B gzip=${hwGpuiBadge.gzipBytes}B fields=${hwGpuiBadge.structFields} support=[])`
  );
  t.diagnostic(
    `C37 compile (5 targets): fresh-program=${freshProgramMs.toFixed(2)}ms shared-program-median=${sharedProgramMedianMs.toFixed(2)}ms`
  );
});

// ============================================================================
// Test 3: C38 — Minimal Runtime Support Audit across All 5 Official Targets
// ============================================================================

test('C38: empty, static SVG/readonly, and minimal interactive components emit only strictly reached support with zero dead-code leaks', async (t) => {
  const workspace = await createBundleWorkspace(t);

  // --- Tier 0: Empty component + dormant unreached pure behavior -> ZERO support on ALL 5 targets ---
  const emptyIr = emptyComponentIR('EmptyBox');
  const dormantIr = {
    ...emptyIr,
    name: 'DormantBox',
    behaviors: [
      {
        binding: { id: 'fn:dormant', name: 'dormant', type: 'unit', source: emptyIr.source },
        phase: 'pure',
        params: [],
        dependencies: [],
        body: [{ kind: 'return', source: emptyIr.source }],
      },
    ],
  };
  for (const ir of [emptyIr, dormantIr]) {
    const out = emitAllTargets(ir);
    for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
      assert.equal(
        parseTsSupportImports(out[target]).allBindings.length,
        0,
        `${ir.name}/${target} must emit zero support imports`
      );
    }
    assert.deepEqual(
      parseGpuiSupportUses(out.gpui).imports,
      [],
      `${ir.name}/gpui must emit zero proto_ui_gpui_support imports`
    );
  }

  // --- Tier 1: Pure static/SVG view (real Lucide fixed icons on 4 Web targets + StatusBadge on GPUI) ---
  const forbiddenForPureSvg = [
    '@proto.ui/compiler/support/actions',
    '@proto.ui/compiler/support/owned-tasks',
    '@proto.ui/compiler/support/context',
    '@proto.ui/compiler/support/traits',
    '@proto.ui/compiler/support/overlay',
    '@proto.ui/compiler/support/view-geometry',
    '@proto.ui/compiler/support/viewport',
    '@proto.ui/compiler/support/hit-participation',
    '@proto.ui/compiler/support/anatomy',
    '@proto.ui/compiler/support/material',
    '@proto.ui/compiler/support/preferences',
    '@proto.ui/compiler/support/structural-presence',
    '@proto.ui/compiler/support/native-controls',
    '@proto.ui/compiler/support/axis-gesture',
    '@proto.ui/compiler/support/react',
    '@proto.ui/compiler/support/react/earlier',
    '@proto.ui/compiler/support/react/retained',
  ];
  const deadCodeTokensForSvg = [
    'OwnedTaskGroup',
    'MissingProviderError',
    'FieldStore',
    'LiveInputs',
    'dispatchAction',
    'ContextRequestEvent',
    'ElementProvider',
    'bindPress',
    'omitted',
    'OverlaySurface',
    'ViewGeometry',
  ];

  for (const [iconName, iconFile] of [
    ['LucideActivity', lucideActivitySource],
    ['LucideZoomOut', lucideZoomOutSource],
  ]) {
    const iconIr = produceAuthored(iconFile, iconName);
    const webOutputs = {
      react: emitReact(iconIr, { minimumReact: '19.2' }),
      vue3: emitVue3(iconIr),
      vue2: emitVue2(iconIr),
      'web-components': emitWebComponents(iconIr),
    };
    for (const [target, code] of Object.entries(webOutputs)) {
      const { byModule } = parseTsSupportImports(code);
      for (const forbidden of forbiddenForPureSvg) {
        assert.equal(
          byModule.has(forbidden),
          false,
          `${iconName}/${target} must not import ${forbidden}`
        );
      }
      assertEveryTsSupportImportUsed(code, `${iconName}/${target}`);
      const expectedModules =
        target === 'web-components'
          ? ['@proto.ui/compiler/support/elements', '@proto.ui/compiler/support/values']
          : ['@proto.ui/compiler/support/values'];
      assert.deepEqual(
        [...byModule.keys()].sort(),
        expectedModules,
        `${iconName}/${target} exact support modules`
      );
      assert.deepEqual(
        byModule.get('@proto.ui/compiler/support/values'),
        ['readNumber', 'readText'],
        `${iconName}/${target} values imports`
      );
      if (target === 'web-components') {
        assert.deepEqual(
          byModule.get('@proto.ui/compiler/support/elements'),
          ['upgradeProperties'],
          `${iconName}/web-components elements imports`
        );
      }

      const ext = target === 'react' ? 'tsx' : 'ts';
      const bundled = await measureWebBundle(workspace, `svg-${iconName}-${target}.${ext}`, code);
      for (const dead of deadCodeTokensForSvg) {
        assert.equal(
          bundled.text.includes(dead),
          false,
          `${iconName}/${target} bundle must not retain dead symbol ${dead}`
        );
      }
      assert.ok(
        bundled.retainedSupportBytes <= 900,
        `${iconName}/${target} retainedSupportBytes=${bundled.retainedSupportBytes} exceeds 900 B budget`
      );
      t.diagnostic(
        `C38 svg/${iconName}/${target}: min=${bundled.minifiedBytes}B gzip=${bundled.gzipBytes}B support=${bundled.retainedSupportBytes}B (${bundled.retainedSupport.map((s) => `${path.basename(s.file)}:${s.bytes}B`).join(', ')})`
      );
    }
  }

  // GPUI Lucide fixed SVG icons (unlocked by #2886) emit ONLY `self as p` (SvgBuilder) — ZERO ActionOutcome/context/tasks.
  const gpuiModelForSvg = readGpuiSupportExports();
  for (const [iconName, iconFile] of [
    ['LucideActivity', lucideActivitySource],
    ['LucideZoomOut', lucideZoomOutSource],
  ]) {
    const iconGpui = emitGpui(produceAuthored(iconFile, iconName));
    const checked = validateGpuiSupportAgainstModel(iconGpui, gpuiModelForSvg, `${iconName}/gpui`);
    assert.deepEqual(checked.imports, ['self as p'], `${iconName}/gpui must import only self as p`);
    assert.deepEqual(
      [...checked.referenced],
      ['SvgBuilder'],
      `${iconName}/gpui must reference only SvgBuilder`
    );
  }

  // GPUI readonly StatusBadge must also emit ZERO proto_ui_gpui_support imports!
  const badgeIr = produceAuthored(badgeSource, 'StatusBadge', { project: examplesProject });
  const badgeGpui = emitGpui(badgeIr);
  assert.deepEqual(
    parseGpuiSupportUses(badgeGpui).imports,
    [],
    'GPUI StatusBadge must emit zero proto_ui_gpui_support imports'
  );

  // --- Tier 2: Minimal interactive components (ControlledToggle + real Base Button & Toggle) ---
  const toggleIr = produceAuthored(toggleSource, 'ControlledToggle', { project: examplesProject });
  const toggleOut = emitAllTargets(toggleIr);
  const deadForToggle = [
    'OwnedTaskGroup',
    'MissingProviderError',
    'OverlaySurface',
    'ViewGeometry',
    'HitParticipationTarget',
    'TriggerRoute',
    'ContextRequestEvent',
    'ElementProvider',
    'bindPress',
    'FieldStore',
    'SignalQueue',
    '"none"',
  ];
  for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
    assertEveryTsSupportImportUsed(toggleOut[target], `ControlledToggle/${target}`);
    const ext = target === 'react' ? 'tsx' : 'ts';
    const bundled = await measureWebBundle(
      workspace,
      `audit-toggle-${target}.${ext}`,
      toggleOut[target]
    );
    for (const dead of deadForToggle) {
      assert.equal(
        bundled.text.includes(dead),
        false,
        `ControlledToggle/${target} bundle must not retain unrelated ${dead}`
      );
    }
  }

  // Real Base Button & Toggle must never import unused helpers or unrelated overlay/task/context/anatomy support.
  for (const [name, file] of [
    ['BaseButton', baseButtonSource],
    ['BaseToggle', baseToggleSource],
  ]) {
    const ir = produceAuthored(file, name);
    for (const [target, emit] of [
      ['react', (c) => emitReact(c, { minimumReact: '19.2' })],
      ['vue3', emitVue3],
      ['vue2', emitVue2],
      ['web-components', emitWebComponents],
    ]) {
      const code = emit(ir);
      assertEveryTsSupportImportUsed(code, `${name}/${target}`);
      const { byModule } = parseTsSupportImports(code);
      for (const unreached of [
        '@proto.ui/compiler/support/owned-tasks',
        '@proto.ui/compiler/support/context',
        '@proto.ui/compiler/support/overlay',
        '@proto.ui/compiler/support/view-geometry',
        '@proto.ui/compiler/support/viewport',
        '@proto.ui/compiler/support/anatomy',
        '@proto.ui/compiler/support/material',
        '@proto.ui/compiler/support/native-controls',
      ]) {
        assert.equal(
          byModule.has(unreached),
          false,
          `${name}/${target} must not import ${unreached}`
        );
      }
    }
  }
});

// ============================================================================
// Test 4: C38 — Positive & Negative Reachable Support Closure Proofs (5 Targets)
// ============================================================================

test('C38: positive and negative support closure proofs hold across all 5 official targets', async (t) => {
  const workspace = await createBundleWorkspace(t);
  const gpuiModel = readGpuiSupportExports();

  const corpus = [
    { name: 'EmptyBox', ir: emptyComponentIR('EmptyBox') },
    {
      name: 'StatusBadge',
      ir: produceAuthored(badgeSource, 'StatusBadge', { project: examplesProject }),
    },
    {
      name: 'ControlledToggle',
      ir: produceAuthored(toggleSource, 'ControlledToggle', { project: examplesProject }),
    },
    {
      name: 'LevelOwner',
      ir: produceAuthored(contextOwnerSource, 'LevelOwner', { project: contextProject }),
    },
    {
      name: 'TabsOwner',
      ir: produceAuthored(tabsSource, 'TabsOwner', { project: examplesProject }),
      webBindings: { 'authoring.load-tab': { module: './loader.ts', export: 'loadTab' } },
      gpuiBindings: { 'authoring.load-tab': { path: 'proto_externs::authoring_load_tab' } },
    },
  ];

  // --- Positive closure: every emitted support import across all 5 targets resolves and is referenced ---
  for (const item of corpus) {
    const out = emitAllTargets(item.ir, {
      webBindings: item.webBindings,
      gpuiBindings: item.gpuiBindings,
    });
    for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
      const code = out[target];
      assertEveryTsSupportImportUsed(code, `${item.name}/${target}`);
      const { runtimeBindings } = parseTsSupportImports(code);
      for (const binding of runtimeBindings) {
        const ns = await import(binding.module);
        assert.equal(
          Object.hasOwn(ns, binding.exported),
          true,
          `${item.name}/${target}: support export ${binding.exported} missing from ${binding.module}`
        );
      }
    }
    const gpuiResult = validateGpuiSupportAgainstModel(out.gpui, gpuiModel, `${item.name}/gpui`);
    if (item.name === 'EmptyBox' || item.name === 'StatusBadge') {
      assert.equal(gpuiResult.imports.length, 0);
    } else {
      assert.ok(gpuiResult.referenced.size > 0, `${item.name}/gpui must reference support symbols`);
    }
  }

  // --- Negative closure (4 Web targets): stripping any genuinely reached export fails bundling,
  //     while stripping an unreached export still bundles cleanly ---
  const toggleIr = corpus.find((c) => c.name === 'ControlledToggle').ir;
  const toggleOut = emitAllTargets(toggleIr);
  const webNegCases = [
    ['react', 'tsx', '@proto.ui/compiler/support/react', 'useFixedInputs', 'useOptionalContext'],
    ['vue3', 'ts', '@proto.ui/compiler/support/actions', 'LiveInputs', 'sendSignal'],
    ['vue2', 'ts', '@proto.ui/compiler/support/values', 'acceptedInputs', 'readNumberList'],
    [
      'web-components',
      'ts',
      '@proto.ui/compiler/support/elements',
      'upgradeProperties',
      'bindPress',
    ],
  ];

  for (const [target, ext, supportModule, reachedExport, unreachedExport] of webNegCases) {
    const code = toggleOut[target];
    const { byModule } = parseTsSupportImports(code);
    const importedNames = byModule.get(supportModule);
    assert.ok(
      importedNames?.includes(reachedExport),
      `${target} toggle must import ${reachedExport} from ${supportModule}`
    );
    assert.equal(
      importedNames.includes(unreachedExport),
      false,
      `${target} toggle must not import ${unreachedExport}`
    );

    const resolvedSupport = require.resolve(supportModule);
    const retainedWithoutReached = importedNames.filter((n) => n !== reachedExport);
    const shimReached = `stripped-reached-${target}.ts`;
    await writeFile(
      path.join(workspace, shimReached),
      retainedWithoutReached.length
        ? `export { ${retainedWithoutReached.join(', ')} } from ${JSON.stringify(resolvedSupport)};\n`
        : 'export {};\n'
    );
    const entryReached = `neg-reached-${target}.${ext}`;
    await writeFile(
      path.join(workspace, entryReached),
      code.replace(JSON.stringify(supportModule), JSON.stringify(`./${shimReached}`))
    );
    await assert.rejects(
      () =>
        build({
          absWorkingDir: workspace,
          entryPoints: [entryReached],
          bundle: true,
          write: false,
          logLevel: 'silent',
          external: ['react', 'react-dom', 'vue'],
          jsx: 'automatic',
        }),
      new RegExp(`No matching export.*${reachedExport}`),
      `${target}: stripping reached export ${reachedExport} must fail bundling`
    );

    // Control: keeping all reached exports while omitting an unreached export must succeed!
    const shimUnreached = `stripped-unreached-${target}.ts`;
    await writeFile(
      path.join(workspace, shimUnreached),
      `export { ${importedNames.join(', ')} } from ${JSON.stringify(resolvedSupport)};\n`
    );
    const entryUnreached = `neg-unreached-${target}.${ext}`;
    await writeFile(
      path.join(workspace, entryUnreached),
      code.replace(JSON.stringify(supportModule), JSON.stringify(`./${shimUnreached}`))
    );
    const ok = await build({
      absWorkingDir: workspace,
      entryPoints: [entryUnreached],
      bundle: true,
      write: false,
      external: ['react', 'react-dom', 'vue'],
      jsx: 'automatic',
    });
    assert.ok(ok.outputFiles[0].contents.byteLength > 0);
  }

  // --- Negative closure (GPUI Rust): stripping a reached export throws; stripping an unreached module does not ---
  const strippedDispatch = {
    rootExports: new Set([...gpuiModel.rootExports].filter((n) => n !== 'dispatch_action')),
    modules: gpuiModel.modules,
  };
  assert.throws(
    () => validateGpuiSupportAgainstModel(toggleOut.gpui, strippedDispatch, 'gpui-neg-dispatch'),
    /missing support helper dispatch_action/
  );
  const strippedOutcome = {
    rootExports: new Set([...gpuiModel.rootExports].filter((n) => n !== 'ActionOutcome')),
    modules: gpuiModel.modules,
  };
  assert.throws(
    () => validateGpuiSupportAgainstModel(toggleOut.gpui, strippedOutcome, 'gpui-neg-outcome'),
    /missing support helper ActionOutcome/
  );
  // Stripping unreached `owned_tasks` module does NOT break ControlledToggle!
  const strippedTasks = {
    rootExports: gpuiModel.rootExports,
    modules: new Map([...gpuiModel.modules].filter(([k]) => k !== 'owned_tasks')),
  };
  validateGpuiSupportAgainstModel(toggleOut.gpui, strippedTasks, 'gpui-ctrl-unreached-tasks');
  // But stripping `owned_tasks` DOES break TabsOwner!
  const tabsItem = corpus.find((c) => c.name === 'TabsOwner');
  const tabsGpui = emitGpui(tabsItem.ir, { bindings: tabsItem.gpuiBindings });
  assert.throws(
    () => validateGpuiSupportAgainstModel(tabsGpui, strippedTasks, 'gpui-neg-tabs-tasks'),
    /missing support helper owned_tasks::/
  );

  t.diagnostic('C38 closure proofs passed across all 5 official targets (positive + negative)');
});

// ============================================================================
// Test 5: C38 — Whole-Tree Compiler Source Inventory & base..head Net Delta
// ============================================================================

const SOURCE_SKIP_EXT = /\.(?:md|json|toml|lock)$/i;

function countBufferLines(buf) {
  if (buf.length === 0) return 0;
  let lines = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) lines++;
  }
  if (buf[buf.length - 1] !== 0x0a) lines++;
  return lines;
}

function runGit(args, { binary = false, input } = {}) {
  const res = spawnSync('git', args, {
    cwd: repoRoot,
    encoding: binary ? undefined : 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) return null;
  return res.stdout;
}

function collectWorkingTreeInventory(scopes) {
  const relFiles = new Set();
  const gitOut = runGit([
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    '--',
    ...scopes,
  ]);
  if (gitOut !== null) {
    for (const rel of gitOut.split('\0')) {
      if (rel && !SOURCE_SKIP_EXT.test(rel)) relFiles.add(rel);
    }
  } else {
    for (const scope of scopes) {
      const stack = [path.join(repoRoot, scope)];
      while (stack.length) {
        const cur = stack.pop();
        for (const ent of readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, ent.name);
          if (ent.isDirectory()) stack.push(full);
          else if (!SOURCE_SKIP_EXT.test(ent.name)) relFiles.add(path.relative(repoRoot, full));
        }
      }
    }
  }
  let lines = 0;
  let bytes = 0;
  for (const rel of relFiles) {
    const buf = readFileSync(path.join(repoRoot, rel));
    lines += countBufferLines(buf);
    bytes += buf.length;
  }
  return { files: relFiles.size, lines, bytes };
}

function collectGitTreeInventory(rev, scopes) {
  const out = runGit(['ls-tree', '-r', '-z', rev, '--', ...scopes]);
  if (out === null) return null;
  const oids = [];
  for (const entry of out.split('\0')) {
    if (!entry) continue;
    const tab = entry.indexOf('\t');
    if (tab === -1) continue;
    const rel = entry.slice(tab + 1);
    if (SOURCE_SKIP_EXT.test(rel)) continue;
    const oid = entry.slice(0, tab).split(' ')[2];
    if (oid) oids.push(oid);
  }
  if (oids.length === 0) return { files: 0, lines: 0, bytes: 0 };
  const batch = runGit(['cat-file', '--batch'], {
    binary: true,
    input: `${oids.join('\n')}\n`,
  });
  if (batch === null) return null;
  let offset = 0;
  let lines = 0;
  let bytes = 0;
  let parsed = 0;
  while (offset < batch.length) {
    const nl = batch.indexOf(0x0a, offset);
    assert.notEqual(nl, -1, `malformed git cat-file header at offset ${offset}`);
    const header = batch.subarray(offset, nl).toString('utf8');
    const size = Number(header.split(' ')[2]);
    assert.ok(Number.isInteger(size) && size >= 0, `invalid blob size in header: ${header}`);
    const start = nl + 1;
    const end = start + size;
    const content = batch.subarray(start, end);
    lines += countBufferLines(content);
    bytes += content.length;
    parsed++;
    offset = end + 1;
  }
  assert.equal(parsed, oids.length, 'git cat-file parsed every tree blob');
  return { files: oids.length, lines, bytes };
}

function collectGitNumstat(baseRev, headRev, scopes) {
  const out = runGit([
    'diff',
    '--numstat',
    '-z',
    '--no-renames',
    `${baseRev}..${headRev}`,
    '--',
    ...scopes,
  ]);
  if (out === null) return null;
  let added = 0;
  let deleted = 0;
  for (const entry of out.split('\0')) {
    if (!entry) continue;
    const [addStr, delStr, rel] = entry.split('\t');
    if (!rel || SOURCE_SKIP_EXT.test(rel)) continue;
    if (addStr !== '-') added += Number(addStr);
    if (delStr !== '-') deleted += Number(delStr);
  }
  return { added, deleted, netLines: added - deleted };
}

function resolveInventoryBase(headSha) {
  const explicit = process.env.PROTO_UI_INVENTORY_BASE;
  if (explicit) {
    const resolved = runGit(['rev-parse', '--verify', `${explicit}^{commit}`]);
    if (resolved) return resolved.trim();
  }
  for (const ref of ['origin/main', 'main']) {
    const mb = runGit(['merge-base', headSha, ref]);
    if (mb && mb.trim() && mb.trim() !== headSha) return mb.trim();
  }
  const parent = runGit(['rev-parse', '--verify', `${headSha}~1^{commit}`]);
  if (parent) return parent.trim();
  return null;
}

test('C38: whole-tree compiler source inventory reports packages/compiler/src, support, and prelude with reproducible base..head net deltas', (t) => {
  const rows = [
    { label: 'packages/compiler/src', scopes: ['packages/compiler/src'] },
    { label: 'packages/compiler/src/support', scopes: ['packages/compiler/src/support'] },
    { label: 'packages/compiler/support', scopes: ['packages/compiler/support'] },
    { label: 'packages/compiler/prelude', scopes: ['packages/compiler/prelude'] },
    {
      label: 'combined(src+support+prelude)',
      scopes: ['packages/compiler/src', 'packages/compiler/support', 'packages/compiler/prelude'],
    },
  ];

  const current = new Map();
  for (const row of rows) {
    const inv = collectWorkingTreeInventory(row.scopes);
    assert.ok(inv.files > 0, `${row.label} must contain tracked source files`);
    assert.ok(inv.lines > 0 && inv.bytes > 0, `${row.label} must have positive line/byte counts`);
    current.set(row.label, inv);
  }
  // Subtree accounting invariant: src/support is strictly a subset of src, and combined equals src + support + prelude.
  assert.ok(
    current.get('packages/compiler/src/support').bytes < current.get('packages/compiler/src').bytes
  );
  assert.equal(
    current.get('combined(src+support+prelude)').bytes,
    current.get('packages/compiler/src').bytes +
      current.get('packages/compiler/support').bytes +
      current.get('packages/compiler/prelude').bytes
  );
  assert.equal(
    current.get('combined(src+support+prelude)').lines,
    current.get('packages/compiler/src').lines +
      current.get('packages/compiler/support').lines +
      current.get('packages/compiler/prelude').lines
  );

  const headSha = runGit(['rev-parse', 'HEAD'])?.trim() ?? null;
  const baseSha = headSha ? resolveInventoryBase(headSha) : null;

  for (const row of rows) {
    const cur = current.get(row.label);
    if (headSha && baseSha) {
      const baseInv = collectGitTreeInventory(baseSha, row.scopes);
      const headInv = collectGitTreeInventory(headSha, row.scopes);
      const numstat = collectGitNumstat(baseSha, headSha, row.scopes);
      assert.ok(baseInv && headInv && numstat, `git inventory failed for ${row.label}`);
      const netFiles = headInv.files - baseInv.files;
      const netLines = headInv.lines - baseInv.lines;
      const netBytes = headInv.bytes - baseInv.bytes;
      assert.equal(
        netLines,
        numstat.netLines,
        `${row.label}: tree line delta (${netLines}) must match git diff --numstat (${numstat.netLines})`
      );
      t.diagnostic(
        `C38 inventory ${row.label} (${baseSha.slice(0, 10)}..${headSha.slice(0, 10)}): cur=${cur.files}f/${cur.lines}L/${cur.bytes}B | head=${headInv.files}f/${headInv.lines}L/${headInv.bytes}B | delta=${netFiles >= 0 ? '+' : ''}${netFiles}f +${numstat.added}/-${numstat.deleted} (${netLines >= 0 ? '+' : ''}${netLines}L, ${netBytes >= 0 ? '+' : ''}${netBytes}B)`
      );
    } else {
      t.diagnostic(
        `C38 inventory ${row.label} (head=${headSha ? headSha.slice(0, 10) : 'none'}, base=unavailable): cur=${cur.files}f/${cur.lines}L/${cur.bytes}B`
      );
    }
  }
});
