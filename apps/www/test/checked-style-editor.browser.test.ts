// @vitest-environment node
import { createServer } from 'node:http';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium, type Browser } from 'playwright-core';
import { expect, it } from 'vitest';
import { AUTHORING_DECLARATIONS, createProtoProgram } from '@proto.ui/compiler/frontend';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import type { MultiPartInput } from '@proto.ui/compiler/browser';
import type { createCheckedStyleEditor } from '../src/components/PrototypePreviewer/checked-style-editor';
import { chromeExecutable } from './helpers/browser-harness';

declare global {
  interface Window {
    createCheckedStyleEditor: typeof createCheckedStyleEditor;
  }
}

// The checked batch is made by the actual producer from ordinary typed declarations.
// Only the static style choice in the first part can be modified in the browser.
const authored = `
import { createContextKey, definePrototype, tw } from '@proto.ui/core/authoring';
const LABEL = createContextKey<{ label: string }>('preview-editor-label');
export const Label = definePrototype({
  name: 'preview-editor-label',
  setup(def) {
    const context = def.context.consume(LABEL);
    const text = def.derive('label', read => read.get(context).label);
    def.rule({ when: () => true, style: tw('text-sm font-medium text-foreground') });
    return r => r.el('span', {}, [r.get(text)]);
  },
});
export const Root = definePrototype({
  name: 'preview-editor-root',
  setup(def) {
    const props = def.props.define({ label: { type: 'string', default: 'Example' } });
    def.context.provide(LABEL, read => ({ label: read.get(props.label) }));
    return r => r.el('div', {}, [r.slot()]);
  },
});
export const Mirror = definePrototype({
  name: 'preview-editor-mirror',
  setup(def) {
    const context = def.context.consume(LABEL);
    const text = def.derive('label', read => read.get(context).label);
    return r => r.el('span', {}, [r.get(text)]);
  },
});
`;

function inputs() {
  const fileName = path.resolve('apps/www/test/__checked-style-editor-fixture.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: process.cwd(),
    compilerOptions: { paths: { '@proto.ui/core/authoring': [AUTHORING_DECLARATIONS] } },
    sourceOverrides: { [fileName]: authored },
  });
  const batch = ['Label', 'Root', 'Mirror'].map((name) => {
    const result = produceComponentIR(program, { fileName, publicName: name, exportName: name });
    if (result.status !== 'produced' || !result.component) {
      throw new Error(`Could not produce ${name}: ${JSON.stringify(result.diagnostics)}`);
    }
    return { component: result.component, declarations: result.declarations };
  }) satisfies MultiPartInput[];
  const label = batch[0]!.component;
  const style = label.capabilities.find((cap) => cap.kind === 'style-rule');
  const behaviorId = style?.inputs.find((input) => input.name === 'style')?.fn;
  if (!behaviorId) throw new Error('The authored Label needs one static style-rule.');
  return {
    batch: batch.map(({ component, declarations }) => ({
      component,
      declarations: [...(declarations ?? [])],
    })),
    field: {
      componentId: label.id,
      behaviorId,
      original: 'font-medium',
      choices: ['font-medium', 'font-bold'],
    },
  };
}

it('loads only the selected checked compiler on the first edit and publishes only the latest valid batch', async () => {
  const fixture = inputs();
  const built = await build({
    entryPoints: { editor: 'apps/www/src/components/PrototypePreviewer/checked-style-editor.ts' },
    outdir: path.resolve('.unused-checked-style-editor-test-output'),
    write: false,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    splitting: true,
    metafile: true,
    tsconfig: 'tsconfig.json',
  });
  const modules = new Map(
    built.outputFiles.map((file) => ['/' + path.basename(file.path), file.contents])
  );
  const metadata = new Map(
    Object.entries(built.metafile.outputs).map(([file, data]) => ['/' + path.basename(file), data])
  );
  expect(
    Object.values(built.metafile.outputs)
      .flatMap((output) => output.imports)
      .every((item) => !item.path.startsWith('node:'))
  ).toBe(true);

  const requested: string[] = [];
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    if (pathname === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end(
        '<!doctype html><script type="module">import {createCheckedStyleEditor} from "/editor.js"; window.createCheckedStyleEditor=createCheckedStyleEditor;</script>'
      );
      return;
    }
    const module = modules.get(pathname);
    if (!module) {
      response.writeHead(404).end();
      return;
    }
    requested.push(pathname);
    response.setHeader('Content-Type', 'text/javascript');
    response.end(module);
  });
  let browser: Browser | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No isolated test origin.');
    const origin = `http://127.0.0.1:${address.port}`;
    browser = await chromium.launch({
      executablePath: await chromeExecutable(),
      chromiumSandbox: true,
      headless: true,
    });
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    await page.goto(origin);
    await page.waitForFunction(() => typeof window.createCheckedStyleEditor === 'function');
    expect(requested).toContain('/editor.js');
    const targetChunk = /^\/(react|gpui|vue2|vue3|web-components|flutter)-/;
    expect(requested.filter((file) => targetChunk.test(file))).toEqual([]);
    for (const file of requested) {
      const output = metadata.get(file);
      expect(output).toBeDefined();
      expect(
        Object.keys(output!.inputs).every(
          (input) => !input.includes('packages/compiler/') && !input.includes('@proto.ui/compiler/')
        )
      ).toBe(true);
    }
    const result = await page.evaluate(async ({ batch, field }) => {
      const parts = batch.map(({ component, declarations }) => ({
        component,
        declarations: new Map(declarations),
      }));
      const editor = window.createCheckedStyleEditor(parts, 'web-components', field);
      const original = await editor.reset();
      const changed = await editor.apply('font-bold');
      if (original.kind !== 'ready' || changed.kind !== 'ready') {
        throw new Error('The checked batch did not compile.');
      }
      const previous = original.publication.output;
      const next = changed.publication.output;
      const lease = editor.preparePreview(changed.publication)!;
      const unrelated = window.createCheckedStyleEditor(parts, 'web-components', field);
      const other = await unrelated.reset();
      const outputBeforeMutation = JSON.stringify(next);
      const immutableOutput =
        [
          next,
          next.parts,
          next.modules,
          ...next.parts,
          ...next.modules,
          ...next.parts.map((part) => part.warnings),
        ].every(Object.isFrozen) &&
        !Reflect.set(next.parts[0]!, 'code', 'replacement') &&
        !Reflect.set(next.modules[0]!, 'text', 'replacement') &&
        JSON.stringify(next) === outputBeforeMutation;
      const identityBound =
        other.kind === 'ready' &&
        editor.canPublishPreview(lease) &&
        !editor.canPublishPreview({ ...lease }) &&
        !unrelated.canPublishPreview(lease) &&
        unrelated.preparePreview(changed.publication) === undefined &&
        editor.preparePreview(other.publication) === undefined;
      const invalid = await editor.apply('outside-list');
      const stillGood = editor.lastGood() === changed.publication;
      const expired = !editor.canPublishPreview(lease);
      const fallback = editor.preparePreview(changed.publication)!;
      const nextIntent = editor.reset();
      const revokedImmediately = !editor.canPublishPreview(fallback);
      await nextIntent;
      const oldRejected = editor.preparePreview(changed.publication) === undefined;
      const latestGood = editor.lastGood()!;
      const fresh = editor.preparePreview(latestGood)!;
      const stillValid = editor.canPublishPreview(fresh);
      // Do not execute generated code. This checks the publication boundary a
      // future trusted renderer will need before committing its view.
      editor.dispose();
      const disposalRevoked =
        !editor.canPublishPreview(fresh) && editor.preparePreview(latestGood) === undefined;
      unrelated.dispose();
      // Continue the independent edit/result assertions in a new session.
      const session = window.createCheckedStyleEditor(parts, 'web-components', field);
      const sessionOriginal = await session.reset();
      if (sessionOriginal.kind !== 'ready') throw new Error('the edit baseline did not compile');
      const sessionEdited = await session.apply('font-bold');
      if (sessionEdited.kind !== 'ready') throw new Error('the second editor did not compile');
      const reset = await session.reset();
      if (reset.kind !== 'ready') throw new Error('the reset did not publish');
      const latest = await Promise.all([session.apply('font-bold'), session.reset()]);
      session.dispose();
      const badInputs = [
        {
          ...parts[0]!,
          declarations: new Map([['ghost', { fileName: '/fixture/keys.ts', name: 'Ghost' }]]),
        },
        ...parts.slice(1),
      ];
      const bad = await window.createCheckedStyleEditor(badInputs, 'web-components', field).reset();
      return {
        parts: next.parts.length,
        modules: next.modules.length,
        changedOnly:
          previous.parts[0]!.code.includes('font-medium') &&
          next.parts[0]!.code.includes('font-bold') &&
          !next.parts[0]!.code.includes('font-medium') &&
          next.parts[0]!.code.includes('text-sm') &&
          next.parts[0]!.code.includes('text-foreground') &&
          JSON.stringify(previous.parts.slice(1)) === JSON.stringify(next.parts.slice(1)) &&
          JSON.stringify(previous.modules) === JSON.stringify(next.modules),
        immutableOutput,
        identityBound,
        expired,
        revokedImmediately,
        oldRejected,
        stillValid,
        disposalRevoked,
        invalid: invalid.kind,
        stillGood,
        rolledBack: JSON.stringify(reset.publication) === JSON.stringify(original.publication),
        reusedReset:
          !sessionOriginal.reused &&
          reset.reused &&
          reset.publication !== sessionOriginal.publication &&
          reset.publication.output === sessionOriginal.publication.output &&
          !original.reused &&
          !changed.reused,
        latest: latest.map((value) => value.kind),
        diagnostic:
          bad.kind === 'rejected' ? (bad.error as { category?: unknown }).category : 'missing',
        nodeGlobals: [
          typeof globalThis.process,
          typeof globalThis.Buffer,
          typeof (globalThis as Record<string, unknown>).require,
        ],
      };
    }, fixture);
    expect(result.modules).toBeGreaterThan(0);
    expect(result).toEqual({
      parts: 3,
      modules: result.modules,
      changedOnly: true,
      immutableOutput: true,
      identityBound: true,
      expired: true,
      revokedImmediately: true,
      oldRejected: true,
      stillValid: true,
      disposalRevoked: true,
      invalid: 'rejected',
      stillGood: true,
      rolledBack: true,
      reusedReset: true,
      latest: ['superseded', 'ready'],
      diagnostic: 'invalid-ir',
      nodeGlobals: ['undefined', 'undefined', 'undefined'],
    });
    expect(requested.filter((file) => targetChunk.test(file))).toEqual([
      expect.stringMatching(/^\/web-components-/),
    ]);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 60_000);
