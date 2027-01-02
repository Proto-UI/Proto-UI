import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { compileComponent, PROTO_TARGETS } from '@proto.ui/compiler/browser';
import {
  emitTargetSync,
  hasTargetSharedFunctions,
  loadTargetDeclarationEmitter,
  loadTargetSharedFunctionsEmitter,
  targetDeclarationModule,
} from '@proto.ui/compiler/target-dispatch';
import { planMultiPartSharing } from '../src/multi-part.ts';
import { planMultiPartSharingWith } from '../src/multi-part-planner.ts';
import { HTML_ELEMENT_MEMBERS } from '../src/hosts/web-components/html-element-members.generated.ts';
import { htmlElementMembers } from '../src/support/typescript-lib-members.ts';
import { contextProvider, contextReader, readonlyBadge } from './fixtures/backend-programs.ts';

test('portable Web Components names match the installed TypeScript DOM library', () => {
  assert.deepEqual(HTML_ELEMENT_MEMBERS, htmlElementMembers());
});

test('browser compiler lowers each official target through the shared checked pipeline', async () => {
  const component = readonlyBadge();
  const before = structuredClone(component);
  for (const target of PROTO_TARGETS) {
    const result = await compileComponent({ component, target });
    assert.equal(result.target, target);
    assert.equal(result.code, emitTargetSync(target, component, { trustedHostTypes: false }));
    assert.deepEqual(result.warnings, []);
  }
  assert.deepEqual(component, before, "emission does not mutate the caller's IR");
  await assert.rejects(
    compileComponent({ component, target: 'toString' }),
    /Unknown compiler target/
  );
  await assert.rejects(
    compileComponent({ component: { ...component, version: -1 }, target: 'react' }),
    (error) => error.name === 'ComponentIRDiagnostic' && error.category === 'invalid-ir'
  );
});

test('portable multipart planner accepts asynchronous host services without changing the Node plan', async () => {
  const badge = readonlyBadge();
  const components = [
    contextReader(),
    contextProvider(),
    badge,
    {
      ...structuredClone(badge),
      id: 'delivery-badge-again',
      name: 'DeliveryBadgeAgain',
    },
  ];
  const inputs = components.map((component) => ({
    component,
    declarations: new Map(
      component.keys.map((key) => [
        key.binding.id,
        { fileName: path.join('fixture', 'project', '.', 'keys.ts'), name: key.exportName },
      ])
    ),
  }));
  const environment = {
    normalizeFileName: (name) => path.normalize(name),
    async hashOf(value) {
      const bytes = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
      );
      return Array.from(bytes.slice(0, 4), (byte) => byte.toString(16).padStart(2, '0')).join('');
    },
    hasTargetSharedFunctions,
    loadTargetDeclarationEmitter,
    loadTargetSharedFunctionsEmitter,
    async targetDeclarationModule(target, name) {
      return targetDeclarationModule(target, name);
    },
  };

  for (const target of PROTO_TARGETS) {
    const expected = await planMultiPartSharing(inputs, target);
    const actual = await planMultiPartSharingWith(environment, inputs, target);
    assert.deepEqual(actual, expected, target);
    assert.equal(actual.modules.filter((m) => m.name.startsWith('LEVEL')).length, 1);
    assert.equal(
      actual.modules.filter((m) => m.name.startsWith('shared-pure-')).length,
      hasTargetSharedFunctions(target) ? 1 : 0
    );
    assert.equal(actual.parts[0].shared.get('levelKey'), actual.parts[1].shared.get('levelKey'));
    assert.deepEqual(
      await planMultiPartSharingWith(environment, inputs, target, {
        contextKeys: false,
        pureFunctions: false,
      }),
      { parts: inputs.map(() => ({ shared: new Map(), sharedFunctions: new Map() })), modules: [] }
    );
  }
});

test('portable multipart planner has no Node platform imports in a browser bundle', async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/multi-part-planner.ts', import.meta.url))],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    metafile: true,
    tsconfig: fileURLToPath(new URL('../../../tsconfig.json', import.meta.url)),
  });
  assert.equal(
    Object.values(bundle.metafile.outputs)
      .flatMap((output) => output.imports)
      .some((entry) => entry.path.startsWith('node:')),
    false
  );
});

test('browser bundle emits six targets in Chromium without Node globals and loads printers on demand', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-browser-compiler-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const bundle = await build({
    entryPoints: { browser: fileURLToPath(new URL('../src/browser.ts', import.meta.url)) },
    bundle: true,
    platform: 'browser',
    format: 'esm',
    splitting: true,
    metafile: true,
    outdir: directory,
    tsconfig: fileURLToPath(new URL('../../../tsconfig.json', import.meta.url)),
  });
  assert.equal(
    Object.values(bundle.metafile.outputs)
      .flatMap((output) => output.imports)
      .some((entry) => entry.path.startsWith('node:')),
    false
  );

  const requested = [];
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(
        '<!doctype html><script type="module">import * as compiler from "/browser.js"; window.compiler = compiler;</script>'
      );
      return;
    }
    if (!/^\/[\w.-]+\.js$/.test(pathname)) {
      res.writeHead(404).end();
      return;
    }
    try {
      requested.push(pathname);
      const code = await readFile(path.join(directory, pathname.slice(1)));
      res.setHeader('Content-Type', 'text/javascript');
      res.end(code);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => typeof window.compiler?.compileComponent === 'function');
  assert.deepEqual(await page.evaluate(() => [typeof process, typeof Buffer, typeof require]), [
    'undefined',
    'undefined',
    'undefined',
  ]);
  const targetRequests = () =>
    requested.filter((name) => /^\/(react|gpui|vue2|vue3|web-components|flutter)-/.test(name));
  assert.deepEqual(targetRequests(), [], 'entry load leaves every target printer unloaded');
  const plannerRequests = () => requested.filter((name) => /^\/multi-part-planner-/.test(name));
  assert.deepEqual(plannerRequests(), [], 'entry load leaves batch planning unloaded');

  const component = readonlyBadge();
  const batchComponents = [
    contextReader(),
    contextProvider(),
    component,
    { ...structuredClone(component), id: 'delivery-badge-again', name: 'DeliveryBadgeAgain' },
  ];
  const inputs = batchComponents.map((part) => ({
    component: part,
    declarations: new Map(
      part.keys.map((key) => [
        key.binding.id,
        { fileName: path.normalize('/fixture/project/keys.ts'), name: key.binding.name },
      ])
    ),
  }));
  const serialized = inputs.map((input) => ({ ...input, declarations: [...input.declarations] }));
  const compileBatch = (inputs, target) =>
    page.evaluate(
      async ({ inputs, target }) => {
        try {
          const result = await window.compiler.compileComponents({
            target,
            inputs: inputs.map((input) => ({
              ...input,
              declarations: new Map(input.declarations),
            })),
          });
          return {
            target: result.target,
            modules: result.modules,
            parts: result.parts.map((part) => ({
              code: part.code,
              warnings: part.warnings.map((warning) => warning.message),
            })),
          };
        } catch (error) {
          return { name: error.name, category: error.category, message: error.message };
        }
      },
      { inputs, target }
    );
  const outputs = new Map();
  for (const target of PROTO_TARGETS) {
    const result = await page.evaluate(
      async (request) => {
        const result = await window.compiler.compileComponent(request);
        return {
          target: result.target,
          code: result.code,
          warnings: result.warnings.map((warning) => warning.message),
        };
      },
      { component, target }
    );
    assert.equal(result.code, emitTargetSync(target, component, { trustedHostTypes: false }));
    assert.deepEqual(result.warnings, []);
    outputs.set(target, result.code);
    assert.equal(targetRequests().length, outputs.size, 'each selected printer loads once');
    if (outputs.size === 1)
      assert.deepEqual(plannerRequests(), [], 'single part does not load batch planning');
    const plan = await planMultiPartSharing(inputs, target);
    const expectedParts = inputs.map((input, index) => {
      const warnings = [];
      const code = emitTargetSync(target, input.component, {
        ...plan.parts[index],
        trustedHostTypes: false,
        onWarning: (warning) => warnings.push(warning.message),
      });
      return { code, warnings };
    });
    assert.deepEqual(
      await compileBatch(serialized, target),
      {
        target,
        modules: plan.modules,
        parts: expectedParts,
      },
      `whole checked-IR batch matches Node on ${target}`
    );
    assert.equal(targetRequests().length, outputs.size, 'batch reuses the selected target only');
    assert.equal(plannerRequests().length, 1, 'batch loads only one planner module');
  }
  const again = await page.evaluate((request) => window.compiler.compileComponent(request), {
    component,
    target: 'react',
  });
  assert.equal(again.code, outputs.get('react'));
  assert.equal(targetRequests().length, PROTO_TARGETS.length);
  const diagnostic = (request) =>
    page.evaluate(async (request) => {
      try {
        await window.compiler.compileComponent(request);
      } catch (error) {
        return {
          name: error.name,
          category: error.category,
          code: error.code,
          source: error.source,
        };
      }
    }, request);
  const invalid = await diagnostic({ component: { ...component, version: -1 }, target: 'react' });
  assert.equal(invalid.name, 'ComponentIRDiagnostic');
  assert.equal(invalid.category, 'invalid-ir');
  const collision = structuredClone(component);
  collision.props[0].name = 'title';
  const reserved = await diagnostic({ component: collision, target: 'web-components' });
  assert.equal(reserved.code, 'host-name');
  const unknownDeclaration = structuredClone(serialized);
  unknownDeclaration[0].declarations[0][0] = 'missing-key';
  const unknown = await compileBatch(unknownDeclaration, 'react');
  assert.equal(unknown.category, 'invalid-ir');
  assert.match(unknown.message, /existing key or family/);

  const mixed = structuredClone(serialized);
  const different = mixed[1].component;
  different.keys[0].binding.type = 'number';
  different.props[0].type = 'number';
  different.behaviors[0].binding.type = 'number';
  const inconsistent = await compileBatch(mixed, 'react');
  assert.equal(inconsistent.category, 'invalid-ir');
  assert.match(inconsistent.message, /disagree on the shared declaration/);
  assert.deepEqual(errors, []);
});
