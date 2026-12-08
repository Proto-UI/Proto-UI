import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { createElement, act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import { createProtoProgram } from '@proto.ui/compiler/frontend';
import { AUTHORING_DECLARATIONS, produceComponentIR } from '@proto.ui/compiler/producer';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { validateComponent } from '@proto.ui/compiler/targets/validate';
import { measurePosition } from '../src/support/overlay-position.ts';

const require = createRequire(import.meta.url);
const compilerRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

async function createProject(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'proto-wave7b-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ type: 'module' }));
  await mkdir(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  await symlink(compilerRoot, path.join(root, 'node_modules/@proto.ui/compiler'), 'dir');
  for (const name of ['react', 'react-dom']) {
    await symlink(
      path.dirname(require.resolve(`${name}/package.json`)),
      path.join(root, 'node_modules', name),
      'dir'
    );
  }
  return {
    root,
    write: (name, text) => writeFile(path.join(root, name), text),
    produce(entry = 'entry.ts', publicName = 'Widget') {
      const program = createProtoProgram({
        currentDirectory: root,
        rootNames: [entry],
        compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
      });
      return produceComponentIR(program, { fileName: entry, publicName });
    },
  };
}

function strictTypecheckFiles(files) {
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    jsx: ts.JsxEmit.ReactJSX,
    baseUrl: repoRoot,
    paths: {
      '@proto.ui/compiler/*': [path.join(compilerRoot, 'src/*')],
      react: [path.join(repoRoot, 'packages/adapters/react/node_modules/@types/react/index.d.ts')],
      'react-dom': [
        path.join(repoRoot, 'packages/adapters/react/node_modules/@types/react-dom/index.d.ts'),
      ],
    },
  };
  const host = ts.createCompilerHost(options);
  const origGetSourceFile = host.getSourceFile.bind(host);
  const origFileExists = host.fileExists.bind(host);
  const origReadFile = host.readFile.bind(host);
  host.fileExists = (fileName) => Object.hasOwn(files, fileName) || origFileExists(fileName);
  host.readFile = (fileName) =>
    Object.hasOwn(files, fileName) ? files[fileName] : origReadFile(fileName);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (Object.hasOwn(files, fileName)) {
      return ts.createSourceFile(fileName, files[fileName], languageVersion, true);
    }
    return origGetSourceFile(fileName, languageVersion, onError, shouldCreate);
  };
  const program = ts.createProgram({
    rootNames: Object.keys(files),
    options,
    host,
  });
  return ts.getPreEmitDiagnostics(program);
}

test('per-instance anatomy family allocation via top-level helper inside setup() is rejected', async (t) => {
  const p = await createProject(t);
  await p.write(
    'entry.ts',
    `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
     function makeFamily() {
       return createAnatomyFamily('dyn', { roles: { root: {} } });
     }
     export default definePrototype({
       name: 'dyn-root',
       setup(def) {
         def.anatomy.claim(makeFamily(), { role: 'root' });
         return (r) => r.el('div');
       },
     });`
  );
  const bad = p.produce();
  assert.equal(bad.status, 'unavailable');
  assert.ok(
    bad.diagnostics.some((d) => d.capabilityKey === 'producer/anatomy-family-lifetime'),
    JSON.stringify(bad.diagnostics)
  );

  // Positive control: helper called at module initialization scope remains valid.
  await p.write(
    'entry.ts',
    `import { createAnatomyFamily, definePrototype } from '@proto.ui/core/authoring';
     function makeFamily() {
       return createAnatomyFamily('static-fam', { roles: { root: {} } });
     }
     const family = makeFamily();
     export default definePrototype({
       name: 'static-root',
       setup(def) {
         def.anatomy.claim(family, { role: 'root' });
         return (r) => r.el('div');
       },
     });`
  );
  const ok = p.produce();
  assert.equal(ok.status, 'produced', JSON.stringify(ok.diagnostics));
});

test('sourceLiteral resolves unary -/+ over captured factory parameters and options', async (t) => {
  const p = await createProject(t);
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
     function make(step: number, opts: { offset: number }) {
       return definePrototype({
         name: 'neg-default',
         setup(def) {
           const props = def.props.define({
             neg: { type: 'number', default: -step },
             doubleNeg: { type: 'number', default: -(-step) },
             negOpt: { type: 'number', default: -opts.offset },
           });
           return (r) => r.el('span', {}, [r.get(props.neg) === -5 && r.get(props.doubleNeg) === 5 && r.get(props.negOpt) === -7 ? 'ok' : 'bad']);
         },
       });
     }
     export default make(5, { offset: 7 });`
  );
  const result = p.produce();
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const out = path.join(p.root, 'neg.ts');
  await writeFile(out, emitReact(result.component));
  const { Widget } = await import(pathToFileURL(out).href);
  assert.equal(renderToStaticMarkup(createElement(Widget, {})), '<span>ok</span>');
});

test('child enum props reject invalid/unconstrained values and emit strict-valid React for conditional enums', async (t) => {
  const p = await createProject(t);
  await p.write(
    'badge.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
     export const Badge = definePrototype({
       name: 'badge',
       setup(def) {
         const props = def.props.define({
           tone: { type: 'enum', options: ['info', 'warn'] },
         });
         return (r) => r.el('span', {}, [r.get(props.tone)]);
       },
     });`
  );

  // 1. Valid conditional enum passes produceComponentIR, validateComponent, strict tsc, and React rendering
  await p.write(
    'entry.ts',
    `import { definePrototype } from '@proto.ui/core/authoring';
     import { Badge } from './badge.ts';
     export default definePrototype({
       name: 'host-good-enum',
       setup(def) {
         const props = def.props.define({
           urgent: { type: 'boolean', default: false },
           label: { type: 'string', default: 'info' },
         });
         return (r) => r.el('div', {}, [
           r.child(Badge, { key: 'k', props: { tone: r.get(props.urgent) ? 'warn' : 'info' } }),
         ]);
       },
     });`
  );
  const good = p.produce();
  assert.equal(good.status, 'produced', JSON.stringify(good.diagnostics));
  validateComponent(good.component);
  const reactCode = emitReact(good.component);
  const virtualFile = path.join(p.root, 'host-good.ts');
  const diagnostics = strictTypecheckFiles({ [virtualFile]: reactCode });
  assert.equal(
    diagnostics.length,
    0,
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n')
  );
  await writeFile(virtualFile, reactCode);
  const { Widget } = await import(pathToFileURL(virtualFile).href);
  assert.equal(
    renderToStaticMarkup(createElement(Widget, { urgent: true })),
    '<div><span>warn</span></div>'
  );
  assert.equal(
    renderToStaticMarkup(createElement(Widget, { urgent: false })),
    '<div><span>info</span></div>'
  );

  // 2. Invalid literal ('bogus') supplied to child enum prop is rejected by validateComponent with child-input
  const childView = good.component.view.children[0];
  const toneFnId = childView.props.find((pr) => pr.name === 'tone').fn;
  const span = good.component.source;
  const withInvalidLiteral = structuredClone(good.component);
  const badLitBehavior = withInvalidLiteral.behaviors.find((b) => b.binding.id === toneFnId);
  badLitBehavior.dependencies = [];
  badLitBehavior.blocks = [
    {
      id: 'b0',
      params: [],
      instructions: [],
      end: { kind: 'return', value: { kind: 'text', value: 'bogus' }, source: span },
    },
  ];
  badLitBehavior.entry = 'b0';
  assert.throws(
    () => validateComponent(withInvalidLiteral),
    (error) => error?.code === 'child-input'
  );

  // 3. Unconstrained string prop supplied to child enum prop is rejected by validateComponent with child-input
  const labelProp = good.component.props.find((pr) => pr.name === 'label');
  const withUnconstrainedString = structuredClone(good.component);
  const badStrBehavior = withUnconstrainedString.behaviors.find((b) => b.binding.id === toneFnId);
  badStrBehavior.dependencies = [labelProp.id];
  badStrBehavior.blocks = [
    {
      id: 'b0',
      params: [],
      instructions: [],
      end: { kind: 'return', value: { kind: 'prop', id: labelProp.id }, source: span },
    },
  ];
  badStrBehavior.entry = 'b0';
  assert.throws(
    () => validateComponent(withUnconstrainedString),
    (error) => error?.code === 'child-input'
  );
});

test('observeReactInputs tracks presence<unit> kind so omitted <-> present(undefined) triggers observer', async (t) => {
  const span = { file: 'unit-watch.ts', start: 0, end: 1 };
  const ir = {
    version: 5,
    id: 'unit-watch',
    name: 'UnitWatch',
    source: span,
    types: [{ kind: 'presence', value: 'unit', source: span }],
    props: [{ id: 'p0', name: 'flag', type: 'data:0', source: span }],
    fields: [
      {
        kind: 'state',
        binding: { id: 'f0', name: 'changes', type: 'number', source: span },
        init: 'init0',
      },
    ],
    provides: [],
    consumes: [],
    signals: [],
    projections: [],
    actions: [],
    created: [],
    observers: [{ watched: ['w0'], fn: 'obs0', source: span }],
    tasks: [],
    behaviors: [
      {
        binding: { id: 'init0', name: 'initChanges', type: 'number', source: span },
        phase: 'init',
        params: [],
        dependencies: [],
        entry: 'b0',
        blocks: [
          {
            id: 'b0',
            params: [],
            instructions: [],
            end: {
              kind: 'return',
              value: { kind: 'number', bits: '0000000000000000' },
              source: span,
            },
          },
        ],
      },
      {
        binding: { id: 'w0', name: 'watchFlag', type: 'data:0', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['p0'],
        entry: 'b0',
        blocks: [
          {
            id: 'b0',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'prop', id: 'p0' }, source: span },
          },
        ],
      },
      {
        binding: { id: 'obs0', name: 'onFlagChange', type: 'unit', source: span },
        phase: 'action',
        params: [],
        dependencies: ['f0'],
        entry: 'b0',
        blocks: [
          {
            id: 'b0',
            params: [],
            instructions: [
              {
                kind: 'write',
                target: 'f0',
                value: {
                  kind: 'binary',
                  op: 'add',
                  left: { kind: 'state', id: 'f0' },
                  right: { kind: 'number', bits: '3ff0000000000000' },
                },
                source: span,
              },
            ],
            end: { kind: 'return', source: span },
          },
        ],
      },
      {
        binding: { id: 'v0', name: 'renderLabel', type: 'text', source: span },
        phase: 'pure',
        params: [],
        dependencies: ['f0'],
        entry: 'b0',
        blocks: [
          {
            id: 'b0',
            params: [],
            instructions: [],
            end: {
              kind: 'branch',
              condition: {
                kind: 'binary',
                op: 'equal',
                left: { kind: 'state', id: 'f0' },
                right: { kind: 'number', bits: '0000000000000000' },
              },
              yes: { block: 'b1', args: [] },
              no: { block: 'b2', args: [] },
              source: span,
            },
          },
          {
            id: 'b1',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: '0' }, source: span },
          },
          {
            id: 'b2',
            params: [],
            instructions: [],
            end: {
              kind: 'branch',
              condition: {
                kind: 'binary',
                op: 'equal',
                left: { kind: 'state', id: 'f0' },
                right: { kind: 'number', bits: '3ff0000000000000' },
              },
              yes: { block: 'b3', args: [] },
              no: { block: 'b4', args: [] },
              source: span,
            },
          },
          {
            id: 'b3',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: '1' }, source: span },
          },
          {
            id: 'b4',
            params: [],
            instructions: [],
            end: { kind: 'return', value: { kind: 'text', value: '2' }, source: span },
          },
        ],
      },
    ],
    view: {
      kind: 'element',
      tag: 'span',
      children: [{ kind: 'text', value: 'v0', source: span }],
      source: span,
    },
    components: [],
    keys: [],
    families: [],
    externs: [],
  };

  validateComponent(ir);
  const code = emitReact(ir);
  assert.match(code, /\$inputs\.flag\.kind/, 'emitted React deps must track presence<unit> kind');

  const p = await createProject(t);
  const modFile = path.join(p.root, 'unit-watch.ts');
  await writeFile(modFile, code);
  const { UnitWatch } = await import(pathToFileURL(modFile).href);

  const win = new Window();
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevActEnv = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  t.after(() => {
    globalThis.window = prevWindow;
    globalThis.document = prevDocument;
    globalThis.IS_REACT_ACT_ENVIRONMENT = prevActEnv;
    win.close();
  });

  const container = win.document.createElement('div');
  win.document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(createElement(UnitWatch, {}));
  });
  assert.equal(container.textContent, '0');

  // omitted -> present(undefined) MUST trigger observer!
  await act(async () => {
    root.render(createElement(UnitWatch, { flag: undefined }));
  });
  assert.equal(container.textContent, '1');

  // present(undefined) -> omitted MUST trigger observer again!
  await act(async () => {
    root.render(createElement(UnitWatch, {}));
  });
  assert.equal(container.textContent, '2');

  await act(async () => {
    root.unmount();
  });
});

test('measurePosition handles cross-realm iframe HTMLElement offsetParent and viewless documents', () => {
  class ForeignHTMLElement {
    scrollLeft = 10;
    scrollTop = 20;
    clientLeft = 2;
    clientTop = 3;
    getBoundingClientRect() {
      return { left: 100, top: 80, right: 500, bottom: 480, width: 400, height: 400 };
    }
  }
  const offsetParent = new ForeignHTMLElement();
  const body = new ForeignHTMLElement();
  const foreignDoc = {
    body,
    documentElement: { clientWidth: 800, clientHeight: 600 },
    defaultView: {
      HTMLElement: ForeignHTMLElement,
      innerWidth: 800,
      innerHeight: 600,
      scrollX: 999,
      scrollY: 999,
      getComputedStyle: () => ({ position: 'relative' }),
    },
  };
  const root = {
    ownerDocument: foreignDoc,
    offsetParent,
    style: { position: '', left: '', top: '' },
  };
  const anchorRect = { left: 200, top: 150, right: 240, bottom: 170, width: 40, height: 20 };
  const anchor = {
    getClientRects: () => [anchorRect],
    getBoundingClientRect: () => anchorRect,
  };
  const frame = {
    root,
    bounds: { left: 0, top: 0, right: 50, bottom: 20, width: 50, height: 20 },
    measurable: true,
    generation: 1,
    revision: 1,
  };

  const result = measurePosition(frame, anchor, {
    placement: 'bottom',
    align: 'start',
    sideOffset: 4,
    alignOffset: 0,
    avoidCollisions: false,
    collisionPadding: 0,
    strategy: 'absolute',
  });
  // Base viewport coords: x = 200, y = 174
  // Adjusted by foreign offsetParent: x += 10 - 100 - 2 = 108; y += 20 - 80 - 3 = 111
  assert.equal(result.x, 108);
  assert.equal(result.y, 111);
  assert.equal(root.style.left, '108px');
  assert.equal(root.style.top, '111px');

  // Viewless document (defaultView === null) must not throw.
  const viewlessDoc = {
    body: null,
    documentElement: { clientWidth: 800, clientHeight: 600 },
    defaultView: null,
  };
  const viewlessRoot = {
    ownerDocument: viewlessDoc,
    offsetParent: null,
    style: { position: '', left: '', top: '' },
  };
  const viewless = measurePosition({ ...frame, root: viewlessRoot }, anchor, {
    placement: 'bottom',
    align: 'start',
    sideOffset: 4,
    alignOffset: 0,
    avoidCollisions: false,
    collisionPadding: 0,
    strategy: 'absolute',
  });
  assert.equal(viewless.x, 200);
  assert.equal(viewless.y, 174);
});
