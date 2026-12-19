import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { Window } from 'happy-dom';
import ts from 'typescript';
import { createProtoProgram, analyzeProtoProgram } from '../src/frontend.ts';
import { produceComponentIR } from '../src/producer.ts';
import { emitReact } from '../src/targets/react.ts';
import { emitVue2 } from '../src/targets/vue2.ts';
import { emitVue3 } from '../src/targets/vue3.ts';
import { emitWebComponents } from '../src/targets/web-components.ts';
import { emitGpui } from '../src/targets/gpui.ts';
import {
  discoverFamilies,
  measureEntry,
  planEntries,
} from './benchmarks/official-library-inventory.mjs';
import { typecheckNativeModule } from './fixtures/typecheck-native.mjs';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '../../..');
const { HostValueError } = require('@proto.ui/compiler/support/values');

function loadCompiledModule(generated) {
  const commonjs = ts.transpileModule(generated, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', commonjs)(require, mod, mod.exports);
  return mod.exports;
}

function readSvgSnapshot(svg) {
  assert.ok(svg, 'expected rendered <svg> element');
  return {
    viewBox: svg.getAttribute('viewBox'),
    width: svg.getAttribute('width'),
    height: svg.getAttribute('height'),
    fill: svg.getAttribute('fill'),
    stroke: svg.getAttribute('stroke'),
    strokeWidth: svg.getAttribute('stroke-width'),
    strokeLinecap: svg.getAttribute('stroke-linecap'),
    strokeLinejoin: svg.getAttribute('stroke-linejoin'),
    children: [...svg.children].map((child) => [
      child.tagName.toLowerCase(),
      Object.fromEntries(
        [...child.attributes]
          .map((attr) => [attr.name, attr.value])
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      ),
    ]),
  };
}

test('PU-2: Lucide fixed icons across all 7 SVG tags and dynamic lucide-icon pass official measureEntry and strict 4-Web typecheck', async () => {
  const inventory = discoverFamilies();
  const lucide = inventory.families.find((family) => family.family === 'lucide');
  assert.ok(lucide, 'lucide family present');
  assert.equal(lucide.prototypeCount, 1696);
  assert.equal(lucide.asHooks, 1696);
  assert.equal(lucide.prototypeFiles, 1);

  const plan = planEntries([lucide]);
  // Verify official per-entry measureEntry on both a fixed icon and the 1,695-case dynamic lucide-icon.
  for (const subpath of ['./icons/activity', '.']) {
    const entry = plan.entries.find((item) => item.subpath === subpath);
    assert.ok(entry, `missing planned entry for ${subpath}`);
    const measured = await measureEntry(entry, inventory);
    assert.equal(measured.frontend.sourceValid, true, `${entry.id}: sourceValid`);
    assert.equal(measured.frontend.analysisComplete, true, `${entry.id}: analysisComplete`);
    assert.equal(measured.producer.status, 'produced', `${entry.id}: producer status`);
    for (const target of ['react', 'vue3', 'vue2', 'web-components']) {
      assert.equal(measured.targets[target].sourceGenerated, true, `${entry.id}: ${target}`);
    }
    assert.equal(measured.targets.gpui.sourceGenerated, false, `${entry.id}: gpui fail-closed`);
    assert.equal(measured.targets.gpui.code, 'host-lowering');
    assert.match(measured.targets.gpui.message, /svg view nodes/);
    assert.equal(
      measured.experimentalTargets.flutter.sourceGenerated,
      false,
      `${entry.id}: flutter fail-closed`
    );
    assert.equal(measured.experimentalTargets.flutter.code, 'host-lowering');
    assert.match(measured.experimentalTargets.flutter.message, /Inline SVG/);
  }

  // Strict TypeScript verification of emitted 4-Web modules across all 7 supported SVG tags:
  // path (activity), circle+line (zoom-out), rect+polyline (album), ellipse (cone), polygon (navigation-2).
  const fixedSubpaths = [
    './icons/activity',
    './icons/zoom-out',
    './icons/album',
    './icons/cone',
    './icons/navigation-2',
  ];
  const fixedFiles = fixedSubpaths.map((subpath) => {
    const entry = plan.entries.find((item) => item.subpath === subpath);
    assert.ok(entry, `missing planned entry for ${subpath}`);
    return path.resolve(repoRoot, entry.entry);
  });
  const program = createProtoProgram({ rootNames: fixedFiles, currentDirectory: repoRoot });
  const analysis = analyzeProtoProgram(program);
  assert.equal(analysis.sourceValid, true);
  assert.equal(analysis.analysisComplete, true);
  const components = fixedFiles.map((fileName) => {
    const res = produceComponentIR(program, { fileName, exportName: 'default' });
    assert.equal(res.status, 'produced', JSON.stringify(res.diagnostics));
    return res.component;
  });
  for (const [target, emit] of [
    ['react', emitReact],
    ['vue3', emitVue3],
    ['vue2', emitVue2],
    ['web-components', emitWebComponents],
  ]) {
    typecheckNativeModule(
      components.map((component) => emit(component)),
      target
    );
  }

  // Fixed icon output retains only its own geometry and excludes other icons' geometry.
  const activityReact = emitReact(components[0]);
  assert.match(activityReact, /M22 12h-2\.48/);
  assert.doesNotMatch(activityReact, /16\.65/);
  assert.throws(() => emitGpui(components[0]), /svg view nodes/);
});

test('PU-2: same Lucide author source renders identically across React Adapter, compiled React, Web Component Adapter, and compiled Web Components', async (t) => {
  const win = new Window({ url: 'http://localhost/' });
  const names = [
    'window',
    'document',
    'HTMLElement',
    'SVGElement',
    'Element',
    'Node',
    'MutationObserver',
    'CustomEvent',
    'Event',
    'customElements',
    'navigator',
  ];
  const previous = new Map(
    names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: name === 'window' ? win : win[name],
    });
  }
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true,
    value: true,
  });
  t.after(async () => {
    await win.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct);
    else delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });

  // Compile fixed zoom-out and dynamic lucide-icon from the real package sources.
  const zoomOutFile = path.resolve(repoRoot, 'packages/prototypes/lucide/src/icons/zoom-out.ts');
  const iconFile = path.resolve(repoRoot, 'packages/prototypes/lucide/src/index.ts');
  const prog = createProtoProgram({
    rootNames: [zoomOutFile, iconFile],
    currentDirectory: repoRoot,
  });
  const zoomRes = produceComponentIR(prog, {
    fileName: zoomOutFile,
    exportName: 'default',
    publicName: 'CompiledZoomOut',
  });
  const iconRes = produceComponentIR(prog, {
    fileName: iconFile,
    exportName: 'lucideIcon',
    publicName: 'CompiledLucideIcon',
  });
  assert.equal(zoomRes.status, 'produced');
  assert.equal(iconRes.status, 'produced');

  const { CompiledZoomOut } = loadCompiledModule(emitReact(zoomRes.component));
  const { CompiledLucideIcon } = loadCompiledModule(emitReact(iconRes.component));
  const { CompiledZoomOut: CompiledZoomOutWc } = loadCompiledModule(
    emitWebComponents(zoomRes.component)
  );
  win.customElements.define('pui-compiled-zoom-out', CompiledZoomOutWc);

  require('tsx/cjs');
  const { lucideZoomOutIcon } = require(zoomOutFile);
  const { lucideIcon } = require(iconFile);
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { createReactAdapter } = require(
    path.resolve(repoRoot, 'packages/adapters/react/src/adapt.ts')
  );
  const { AdaptToWebComponent, setElementProps } = require(
    path.resolve(repoRoot, 'packages/adapters/web-component/src/index.ts')
  );

  const adapt = createReactAdapter(React);
  const AdaptedZoomOut = adapt(lucideZoomOutIcon);
  const AdaptedLucideIcon = adapt(lucideIcon);
  if (!win.customElements.get(lucideZoomOutIcon.name)) {
    AdaptToWebComponent(lucideZoomOutIcon);
  }

  // Mount all 4 zoom-out realizations and compare SVG output step by step.
  const adaptedReactHost = win.document.createElement('div');
  const compiledReactHost = win.document.createElement('div');
  const adaptedWcEl = win.document.createElement(lucideZoomOutIcon.name);
  const compiledWcEl = win.document.createElement('pui-compiled-zoom-out');
  win.document.body.append(adaptedReactHost, compiledReactHost, adaptedWcEl, compiledWcEl);
  const adaptedRoot = createRoot(adaptedReactHost);
  const compiledRoot = createRoot(compiledReactHost);

  const flushMicrotasks = async () => {
    for (let i = 0; i < 15; i++) await Promise.resolve();
  };

  try {
    const steps = [
      {},
      { size: 18, strokeWidth: 1.5, stroke: '#123', fill: '#abc' },
      { size: -5, strokeWidth: Number.POSITIVE_INFINITY, stroke: 'red', fill: 'blue' },
      {},
    ];

    for (const props of steps) {
      await React.act(() => {
        adaptedRoot.render(React.createElement(AdaptedZoomOut, props));
        compiledRoot.render(React.createElement(CompiledZoomOut, props));
      });
      setElementProps(adaptedWcEl, props);
      for (const key of ['size', 'strokeWidth', 'stroke', 'fill']) {
        if (Object.hasOwn(props, key)) compiledWcEl[key] = props[key];
        else compiledWcEl[key] = undefined;
      }
      await flushMicrotasks();

      const expected = readSvgSnapshot(adaptedReactHost.querySelector('svg'));
      assert.deepEqual(readSvgSnapshot(compiledReactHost.querySelector('svg')), expected);
      assert.deepEqual(readSvgSnapshot(adaptedWcEl.querySelector('svg')), expected);
      assert.deepEqual(readSvgSnapshot(compiledWcEl.querySelector('svg')), expected);
      assert.deepEqual(
        expected.children.map(([tag]) => tag),
        ['circle', 'line', 'line']
      );
    }

    // Verify dynamic lucide-icon switching across Adapted React & Compiled React.
    const iconSteps = [
      {},
      { name: 'chevron-down', size: 20, strokeWidth: 1.25, stroke: '#0a0' },
      { name: 'zoom-out', size: -1, strokeWidth: Number.POSITIVE_INFINITY, stroke: 'red' },
    ];
    for (const props of iconSteps) {
      await React.act(() => {
        adaptedRoot.render(React.createElement(AdaptedLucideIcon, props));
        compiledRoot.render(React.createElement(CompiledLucideIcon, props));
      });
      assert.deepEqual(
        readSvgSnapshot(compiledReactHost.querySelector('svg')),
        readSvgSnapshot(adaptedReactHost.querySelector('svg'))
      );
    }

    // Negative boundary: compiled React rejects invalid enum name / non-number visual props with HostValueError.
    assert.throws(
      () => renderToStaticMarkup(React.createElement(CompiledLucideIcon, { name: 'not-an-icon' })),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
    assert.throws(
      () => renderToStaticMarkup(React.createElement(CompiledZoomOut, { size: 'large' })),
      (error) => error instanceof HostValueError && error.code === 'invalid-host-value'
    );
  } finally {
    await React.act(() => {
      adaptedRoot.unmount();
      compiledRoot.unmount();
    });
  }
});
