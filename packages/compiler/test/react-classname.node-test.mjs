import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { createProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';

const require = createRequire(import.meta.url);
const entry = fileURLToPath(
  new URL('./fixtures/authoring-traits/controls.proto.ts.txt', import.meta.url)
);
const project = fileURLToPath(
  new URL('./fixtures/authoring-traits/tsconfig.json', import.meta.url)
);

function compileClassProbe(body, rootSurface, name = 'ClassProbe') {
  const source = `import { definePrototype, tw } from '@proto.ui/core/authoring';
    export default definePrototype({ rootSurface: ${JSON.stringify(rootSurface)}, name: 'class-probe', setup(def) {
      ${body}
    } });`;
  const program = createProtoProgram({
    rootNames: [entry],
    project,
    sourceOverrides: { [entry]: source },
  });
  const result = produceComponentIR(program, { fileName: entry, publicName: name });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  return result.component;
}

function loadReactModule(output) {
  const { outputText } = ts.transpileModule(output, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputText)(require, module, module.exports);
  return module.exports;
}

test('React element roots accept and merge a consumer className without leaking to children', () => {
  const component = compileClassProbe(
    `
    def.rule({ when: () => true, style: tw('probe-root') });
    return (renderer) => renderer.el('span', { style: tw('probe-child') }, ['child']);`,
    {
      resolution: { kind: 'declared', tag: 'section' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    }
  );
  const output = emitReact(component);
  assert.match(output, /readonly className\?: string;/);
  assert.match(output, /className: \[[^\]]+props\.className\]\.filter\(Boolean\)\.join\(" "\)/);
  const { ClassProbe } = loadReactModule(output);
  const merged = renderToStaticMarkup(createElement(ClassProbe, { className: 'consumer extra' }));
  assert.match(merged, /^<section[^>]*class="probe-root consumer extra"[^>]*>/);
  assert.match(merged, /<span class="probe-child">child<\/span>/);
  assert.doesNotMatch(merged, /probe-child[^<]*consumer/);
  const authoredOnly = renderToStaticMarkup(createElement(ClassProbe));
  assert.match(authoredOnly, /^<section[^>]*class="probe-root"[^>]*>/);
});

test('React roots without authored classes forward className directly', () => {
  const component = compileClassProbe(`return () => 'plain';`, {
    resolution: { kind: 'host' },
    layout: { kind: 'explicit', targets: { react: 'block' } },
  });
  const { ClassProbe } = loadReactModule(emitReact(component));
  const window = new Window();
  try {
    window.document.body.innerHTML = renderToStaticMarkup(
      createElement(ClassProbe, { className: 'consumer' })
    );
    const root = window.document.body.firstElementChild;
    assert.equal(root.tagName, 'DIV');
    assert.equal(root.className, 'consumer');
    assert.equal(root.textContent, 'plain');
    assert.equal(root.childElementCount, 0);
    window.document.body.innerHTML = renderToStaticMarkup(createElement(ClassProbe));
    assert.equal(window.document.body.firstElementChild.className, '');
    assert.equal(window.document.body.textContent, 'plain');
  } finally {
    window.happyDOM.abort();
  }
});

test('React keeps consumer className on the explicit surface above SVG children', () => {
  const component = compileClassProbe(
    `
    return (renderer) => renderer.svg.root(
      { viewBox: '0 0 10 10' },
      renderer.svg.path({ d: 'M0 0L10 10' })
    );`,
    {
      resolution: { kind: 'materialized' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    }
  );
  const output = emitReact(component);
  assert.match(output, /readonly className\?: string;/);
  const { ClassProbe } = loadReactModule(output);
  const withClass = renderToStaticMarkup(
    createElement(ClassProbe, { className: 'consumer extra' })
  );
  assert.match(withClass, /^<div[^>]*class="consumer extra"[^>]*><svg/);
  assert.doesNotMatch(withClass, /<svg[^>]*class=/);
  assert.match(withClass, /<path d="M0 0L10 10"><\/path>/);
  const withoutClass = renderToStaticMarkup(createElement(ClassProbe));
  assert.doesNotMatch(withoutClass, /\bclass=/);
});

test('React publishes SVG variables and consumer classes on the explicit surface', () => {
  const component = compileClassProbe(
    `
    const props = def.props.define({ alpha: { type: 'number', default: 1 } });
    def.expose.state('alpha', props.alpha);
    return (r) => r.svg.root(
      { viewBox: '0 0 10 10' },
      r.svg.path({ d: 'M0 0L10 10', opacity: 'var(--pui-alpha)' })
    );`,
    {
      resolution: { kind: 'materialized' },
      layout: { kind: 'explicit', targets: { react: 'block' } },
    }
  );
  const { ClassProbe } = loadReactModule(emitReact(component));
  const markup = renderToStaticMarkup(createElement(ClassProbe, { alpha: 0.5, className: 'icon' }));
  assert.match(markup, /^<div[^>]*class="icon"[^>]*><svg/);
  assert.doesNotMatch(markup, /<svg[^>]*class=/);
  assert.match(markup, /^<div[^>]*style="[^"]*--pui-alpha:0.5[^"]*"[^>]*>/);
  assert.match(markup, /<path d="M0 0L10 10" opacity="var\(--pui-alpha\)"><\/path>/);
});

test('an authored className prop cannot shadow the host root className', () => {
  const component = compileClassProbe(
    `
    const props = def.props.define({ className: { type: 'string', default: '' } });
    return (renderer) => renderer.get(props.className);`,
    { resolution: { kind: 'host' }, layout: { kind: 'explicit', targets: { react: 'block' } } }
  );
  assert.throws(() => emitReact(component), /Reserved React prop name/);
});
