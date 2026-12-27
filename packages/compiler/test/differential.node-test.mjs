import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';

// Each case runs twice: as plain JavaScript against the reference authoring
// surface, and through the compiler to React. The first render must match, or
// the compiler must decline the source. An exception is never a refusal.
const head = `import { definePrototype, defineAsHook, type Definition, type Renderer } from '@proto.ui/core/authoring';\n`;
const proto = (setup, prelude = '') =>
  `${head}${prelude}\nexport default definePrototype({ name: 'p', rootSurface: {resolution: {kind: 'materialized'}, layout: {kind: 'neutral'}}, setup${setup} });\n`;
const CASES = [
  {
    name: 'state, props and derive feed the first render',
    source: proto(`(def) {
      const props = def.props.define({ label: { type: 'string', default: 'hi' }, size: { type: 'number', default: 1 } });
      const n = def.state.define<number>('n', { initialize: (r) => r.get(props.size) + 1 });
      const d = def.derive('d', (r) => r.get(props.label) + ':' + (r.get(n) > 2 ? 'big' : 'small'));
      return (view) => view.el('div', { tabIndex: 0 }, [view.get(d), view.el('span', {}, [view.get(props.label)])]);
    }`),
    props: [{}, { label: 'yo', size: 5 }],
  },
  {
    name: 'a pure helper and a hook read through their declarations',
    source: proto(
      `(def) {
      const t = useTitle();
      return (view) => view.el('section', {}, [shout(view.get(t), 2), icon(view)]);
    }`,
      `function shout(s: string, times: number): string { return times > 1 ? s + '!' + s : s; }
const icon = (v: Renderer) => v.svg.root({ viewBox: '0 0 4 4', width: 4 }, [v.svg.path({ d: 'M0 0h4', strokeWidth: 2 })]);
const useTitle = defineAsHook({ name: 'title', setup: (d: Definition) => d.derive<string>('title', () => 'ok') });`
    ),
  },
  {
    name: 'render helpers bind rest parameters',
    source: proto(
      `(def) {
      return (view) => view.el('div', {}, [row(view, 'a', 'b'), row(view, 'c')]);
    }`,
      `const row = (v: Renderer, ...kids: string[]) => v.el('i', {}, [kids.length === 2 ? 'two' : 'one']);`
    ),
  },
  {
    name: 'two closures of one helper keep their own captures',
    source: proto(
      `(def) {
      const a = A(), b = B();
      return (view) => view.el('div', {}, [view.get(a), view.get(b)]);
    }`,
      `function tagged(tag: string) { const fmt = (x: string) => tag + x; return defineAsHook({ name: tag, setup(d: Definition) { return d.derive<string>(tag, () => fmt('!')); } }); }
const A = tagged('a'), B = tagged('b');`
    ),
  },
  {
    name: 'a user type named ReadContext is a value, not the read context',
    source: proto(
      `(def) {
      const n = def.state.define<number>('n', { initialize: () => 1 });
      const d = def.derive('d', (r) => (f(mine) + r.get(n) > 5 ? 'six' : 'one'));
      return (view) => view.el('i', {}, [view.get(d)]);
    }`,
      `interface ReadContext { get(): number }
const mine: ReadContext = { get: () => 5 };
function f(c: ReadContext) { return c.get(); }`
    ),
    expect: 'declined',
  },
  {
    name: 'a default parameter fills a missing argument in a text helper',
    source: proto(
      `(def) {
      const props = def.props.define({ n: { type: 'number', default: 1 } });
      const d = def.derive('d', (r) => (add(r.get(props.n)) === 11 ? 'y' : 'n'));
      return (view) => view.el('span', {}, [view.get(d)]);
    }`,
      `function add(a: number, b: number = 10): number { return a + b; }`
    ),
  },
  {
    name: 'an undefined argument selects the default while false and zero remain values',
    source: proto(
      `(def) {
      const d = def.derive('d', () => label(undefined, false, 0));
      return (view) => view.el('span', {}, [view.get(d)]);
    }`,
      `function label(text: string = 'ok', off: boolean = true, count: number = 1): string {
        return off || count !== 0 ? 'wrong' : text;
      }`
    ),
  },
  {
    name: 'a setup with a this parameter reads its definition',
    source: proto(`(this: void, def) {
      const n = def.state.define<number>('n', { initialize: () => 2 });
      return (view) => view.el('i', {}, [view.get(n) > 1 ? 'big' : 'small']);
    }`),
  },
  {
    name: 'an erased this parameter does not displace the renderer binding',
    source: proto(`(def) {
      const n = def.state.define<number>('n', { initialize: () => 2 });
      return function(this: void, view: Renderer) {
        return view.el('span', {}, [view.get(n) > 1 ? 'two' : 'one']);
      };
    }`),
  },
  {
    name: 'a hook called through a helper parameter',
    source: proto(
      `(def) {
      const t = run(useTitle);
      return (view) => view.el('i', {}, [view.get(t)]);
    }`,
      `function run<R>(f: () => R): R { return f(); }
const useTitle = defineAsHook({ name: 'title', setup: (d: Definition) => d.derive<string>('title', () => 'ok') });`
    ),
  },
  {
    name: 'a tag read through a const',
    source: proto(
      `(def) {
      return (view) => view.el(TAG, {}, ['x']);
    }`,
      // Not button: printers add type="button" to it, which would hide whether the tag was read.
      `const TAG = 'section';`
    ),
  },
];

const nodeOf = (tag, attrs, children) => {
  const kept = Object.entries(attrs).filter(
    ([key, v]) => v !== undefined && v !== false && key !== 'class' && key !== 'style'
  );
  const kids = [];
  for (const child of children) {
    if (typeof child !== 'object') {
      const s = String(child);
      if (s && typeof kids.at(-1) === 'string') kids[kids.length - 1] += s;
      else if (s) kids.push(s);
    } else kids.push(child);
  }
  return {
    tag,
    attrs: Object.fromEntries(
      kept.map(([key, v]) => [key.toLowerCase().replaceAll('-', ''), v === true ? '' : String(v)])
    ),
    children: kids,
  };
};
const normalize = (n) =>
  typeof n === 'object' ? nodeOf(n.tag, n.attrs, n.children.map(normalize)) : n;
const decode = (s) =>
  s.replace(
    /&(amp|lt|gt|quot|#x27|#39);/g,
    (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" })[e]
  );

function parseMarkup(html) {
  const root = { children: [] },
    stack = [root];
  for (const [, text, close, tag, attrs, self] of html.matchAll(
    /([^<]+)|<(\/?)([\w:-]+)([^>]*?)(\/?)>/g
  )) {
    const top = stack.at(-1);
    if (text) top.children.push(decode(text));
    else if (close) stack.pop();
    else {
      const el = {
        tag,
        attrs: Object.fromEntries(
          [...attrs.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, k, v]) => [k, decode(v ?? '')])
        ),
        children: [],
      };
      top.children.push(el);
      if (!self) stack.push(el);
    }
  }
  assert.equal(root.children.length, 1, html);
  return normalize(root.children[0]);
}

async function workspace(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'proto-differential-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const modules = path.join(dir, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  await symlink(
    fileURLToPath(new URL('../', import.meta.url)),
    path.join(modules, '@proto.ui', 'compiler'),
    'dir'
  );
  await symlink(
    fileURLToPath(new URL('../../modules/feedback/', import.meta.url)),
    path.join(modules, '@proto.ui', 'module-feedback'),
    'dir'
  );
  await symlink(
    path.dirname(createRequire(import.meta.url).resolve('react/package.json')),
    path.join(modules, 'react'),
    'dir'
  );
  return dir;
}

const reference = new URL('./fixtures/reference-authoring.mjs', import.meta.url).href;
const { renderReference } = await import(reference);

async function outcome(dir, index, { source, props = [{}] }) {
  const caseDir = path.join(dir, `case${index}`);
  await mkdir(caseDir);
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  await writeFile(
    path.join(caseDir, 'ref.mjs'),
    js.replace(`'@proto.ui/core/authoring'`, JSON.stringify(reference))
  );
  const proto = (await import(pathToFileURL(path.join(caseDir, 'ref.mjs')).href)).default;
  const expected = props.map((values) => normalize(renderReference(proto, values)));

  const entry = path.join(caseDir, 'main.ts');
  await writeFile(entry, source);
  const program = createProtoProgram({
    currentDirectory: caseDir,
    rootNames: [entry],
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
  });
  try {
    const produced = produceComponentIR(program, { fileName: entry, publicName: 'P' });
    if (produced.status !== 'produced') {
      const kind = produced.diagnostics.every((d) => d.category === 'compiler-missing')
        ? 'declined'
        : 'rejected';
      return `${kind}: ${produced.diagnostics.map((d) => d.message).join(' ')}`;
    }
    // The emitted module sits beside the workspace's node_modules.
    const file = path.join(dir, `P${index}.mts`);
    await writeFile(file, emitReact(produced.component));
    const { P } = await import(pathToFileURL(file).href);
    const actual = props.map((values) =>
      parseMarkup(renderToStaticMarkup(createElement(P, values)))
    );
    const [got, want] = [actual, expected].map((trees) => JSON.stringify(trees));
    return got === want ? 'same' : `differs: compiled ${got}, reference ${want}`;
  } catch (error) {
    return `throws: ${error.message}`;
  }
}

test('the compiled first render matches the reference run, or the compiler declines', async (t) => {
  const dir = await workspace(t);
  const seen = {},
    wanted = {};
  for (const [index, c] of CASES.entries()) {
    const got = (seen[c.name] = await outcome(dir, index, c)),
      want = c.expect ?? 'same';
    // A row pins only the kind of outcome; a mismatch prints the whole account.
    wanted[c.name] = got.split(':')[0] === want ? got : want;
  }
  assert.deepEqual(seen, wanted);
});
