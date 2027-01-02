import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { controlledSelection } from './fixtures/backend-programs.ts';

const require = createRequire(import.meta.url);
const compiler = fileURLToPath(new URL('../', import.meta.url));
const historical = /^(?:18\.3|19\.[01])\.\d+$/;

// Use the same installed package roots as react-previous-peer.node-test.mjs.
// PUI_PREVIOUS_REACT_DIR and PUI_PREVIOUS_REACT_DOM_DIR override both peers.
async function loadPeer(name, override) {
  const manifest = override ? path.resolve(override, 'package.json') : require.resolve(`${name}/package.json`);
  const { name: actual, version } = JSON.parse(await readFile(manifest, 'utf8'));
  assert.equal(actual, name, `Wrong package at ${manifest}`);
  return { directory: await realpath(path.dirname(manifest)), version };
}

test('previous React DOM server-renders and hydrates a generated retained component across physical detach', async (t) => {
  const { PUI_PREVIOUS_REACT_DIR: reactDir, PUI_PREVIOUS_REACT_DOM_DIR: domDir } = process.env;
  assert.equal(Boolean(reactDir), Boolean(domDir), 'Set both previous-peer package roots.');
  const [react, reactDOM] = await Promise.all([loadPeer('react', reactDir), loadPeer('react-dom', domDir)]);
  if (![react, reactDOM].every(peer => historical.test(peer.version))) {
    const message = `React ${react.version} and ReactDOM ${reactDOM.version} selected. This probe requires 18.3.x, 19.0.x or 19.1.x.`;
    if (reactDir) assert.fail(message);
    t.skip(`${message} Set PUI_PREVIOUS_REACT_DIR and PUI_PREVIOUS_REACT_DOM_DIR to select them.`);
    return;
  }
  assert.equal(react.version, reactDOM.version, 'Select matching historical React and ReactDOM releases.');
  const directory = await mkdtemp(path.join(tmpdir(), 'proto-previous-hydration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const modules = path.join(directory, 'node_modules');
  await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
  const program = controlledSelection();
  await Promise.all([
    symlink(compiler, path.join(modules, '@proto.ui', 'compiler'), 'dir'),
    symlink(react.directory, path.join(modules, 'pinned-peer-react'), 'dir'),
    symlink(reactDOM.directory, path.join(modules, 'pinned-peer-react-dom'), 'dir'),
    copyFile(new URL('./consumers/react/previous-peer-hydration.tsx.in', import.meta.url), path.join(directory, 'app.tsx')),
    writeFile(path.join(directory, `${program.name}.tsx`), emitReact(program)),
  ]);
  const options = {
    absWorkingDir: directory, entryPoints: ['app.tsx'], bundle: true, jsx: 'automatic',
    alias: { react: 'pinned-peer-react', 'react-dom': 'pinned-peer-react-dom' },
    define: { 'process.env.NODE_ENV': '"production"' },
  };
  const serverBundle = path.join(directory, 'server.cjs');
  await build({ ...options, platform: 'node', format: 'cjs', outfile: serverBundle });
  const browserBundle = await build({ ...options, platform: 'browser', format: 'iife', globalName: 'PeerHydration', write: false });
  assert.equal(typeof globalThis.document, 'undefined', 'The Node SSR observation requires a DOM-free process.');
  const server = require(serverBundle).serverSnapshot();
  const installed = { react: react.version, 'react-dom': reactDOM.version };
  assert.equal(server.refPublished, false);
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({ content: browserBundle.outputFiles[0].text });
  // A host can call ReactDOMServer with a real document in scope. Hydrate the
  // separate, actual Node server's bytes after independently exercising it here.
  const browserServer = await page.evaluate(() => window.PeerHydration.serverSnapshot());
  assert.deepEqual(browserServer, server);
  await page.evaluate(markup => { window.hydratedPeer = window.PeerHydration.hydrate(markup); }, server.html);
  await page.waitForFunction(() => window.hydratedPeer.ready(), undefined, { timeout: 10_000 });
  const hydrated = await page.evaluate(() => window.hydratedPeer.takeHandle());
  const detached = await page.evaluate(() => window.hydratedPeer.detach());
  const reattached = await page.evaluate(() => window.hydratedPeer.reattach());
  const terminal = await page.evaluate(() => window.hydratedPeer.unmount());
  t.diagnostic(JSON.stringify({ installed, runtime: server.versions, server: server.html, hydrated, detached, reattached, terminal, errors }));

  const original = { sameButton: true, attached: true, text: 'Local: A' };
  assert.deepEqual(hydrated, { dom: original, selection: 'A', attempts: 0, recoveries: [] });
  assert.deepEqual(detached, { dom: { ...original, attached: false }, refCleared: true,
    call: { action: 'committed', selection: 'B', attempts: 1, requests: ['B'] } });
  assert.deepEqual(reattached, { dom: { ...original, text: 'Local: B' }, sameHandle: true, selection: 'B', attempts: 1 });
  assert.deepEqual(terminal, { action: 'disposed', requests: [], empty: true, refCleared: true, recoveries: [] });
  assert.deepEqual(errors, []);
});

test('owned decorations are physically inert before and after hydration on React DOM peers', async (t) => {
  const { createProtoProgram } = await import('../src/frontend.ts');
  const { produceComponentIR } = await import('../src/producer.ts');
  const repo = path.resolve(compiler, '../..');
  const fileName = path.join(repo, 'packages/prototypes/base/src/inert-decoration-peer.proto.ts');
  const program = createProtoProgram({
    rootNames: [fileName],
    project: path.join(repo, 'tsconfig.json'),
    sourceOverrides: {
      [fileName]: `
        import { definePrototype, tw } from '@proto.ui/core/authoring';
        export default definePrototype({
          name: 'inert-decoration-peer',
          setup(def) {
            const decoration = def.declareDecoration();
            def.rule({ target: decoration, when: () => true, style: tw('bg-red-500') });
            return r => r.el('div', {}, [r.slot(), r.decoration(decoration)]);
          }
        });
      `,
    },
  });
  const produced = produceComponentIR(program, { fileName, publicName: 'DecorationPeer' });
  assert.equal(produced.status, 'produced', JSON.stringify(produced.diagnostics));
  const source = emitReact(produced.component);
  const modern = emitReact(produced.component, { minimumReact: '19.2' });
  assert.match(modern, /inert: true/);
  assert.doesNotMatch(modern, /ownedDecorationInert|support\/react\/earlier/);

  const pair = (reactDir, domDir) =>
    Promise.all([loadPeer('react', reactDir), loadPeer('react-dom', domDir)]);
  const pairs = [await pair()];
  const { PUI_PREVIOUS_REACT_DIR: reactDir, PUI_PREVIOUS_REACT_DOM_DIR: domDir } = process.env;
  assert.equal(Boolean(reactDir), Boolean(domDir));
  if (reactDir) {
    const previous = await pair(reactDir, domDir);
    assert.ok(previous.every((peer) => historical.test(peer.version)));
    if (previous[0].directory !== pairs[0][0].directory) pairs.push(previous);
  }
  const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
  t.after(() => browser.close());
  for (const [react, reactDOM] of pairs) {
    assert.equal(react.version, reactDOM.version);
    await t.test(react.version, async (peer) => {
      const directory = await mkdtemp(path.join(tmpdir(), 'proto-inert-decoration-peer-'));
      peer.after(() => rm(directory, { recursive: true, force: true }));
      const modules = path.join(directory, 'node_modules');
      await mkdir(path.join(modules, '@proto.ui'), { recursive: true });
      await Promise.all([
        symlink(compiler, path.join(modules, '@proto.ui', 'compiler'), 'dir'),
        symlink(react.directory, path.join(modules, 'pinned-peer-react'), 'dir'),
        symlink(reactDOM.directory, path.join(modules, 'pinned-peer-react-dom'), 'dir'),
        writeFile(path.join(directory, 'part.tsx'), source),
        writeFile(
          path.join(directory, 'app.tsx'),
          `
          import { createElement as h, useEffect } from 'react';
          import { renderToString } from 'react-dom/server';
          import { hydrateRoot } from 'react-dom/client';
          import { DecorationPeer } from './part';
          const App = () => {
            useEffect(() => { window.peerReady = true; }, []);
            return h(DecorationPeer, null, h('button', { id: 'caller' }, 'caller'));
          };
          export const render = () => renderToString(h(App));
          export const hydrate = () => hydrateRoot(document.getElementById('app'), h(App), {
            onRecoverableError: (e) => { window.peerErrors.push(e.message); }
          });
        `
        ),
      ]);
      const options = {
        absWorkingDir: directory,
        entryPoints: ['app.tsx'],
        bundle: true,
        jsx: 'automatic',
        tsconfig: path.join(repo, 'tsconfig.json'),
        alias: { react: 'pinned-peer-react', 'react-dom': 'pinned-peer-react-dom' },
        define: { 'process.env.NODE_ENV': '"development"' },
      };
      const serverBundle = path.join(directory, 'server.cjs');
      await build({ ...options, platform: 'node', format: 'cjs', outfile: serverBundle });
      const browserBundle = await build({
        ...options,
        platform: 'browser',
        format: 'iife',
        globalName: 'DecorationHydration',
        write: false,
      });
      const serverErrors = [];
      const report = console.error;
      let html;
      try {
        console.error = (...args) => {
          serverErrors.push(args.map(String).join(' '));
          report(...args);
        };
        html = require(serverBundle).render();
      } finally {
        console.error = report;
      }
      assert.deepEqual(serverErrors, []);
      const page = await browser.newPage();
      peer.after(() => page.close());
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text());
      });
      await page.route('**/*', (route) => route.abort());
      await page.setContent(`<main id="app">${html}</main>`);
      await page.addScriptTag({ content: browserBundle.outputFiles[0].text });
      const inspect = () =>
        page.evaluate(() => {
          const leaf = document.querySelector('#app span[aria-hidden="true"]');
          const caller = document.getElementById('caller');
          caller.focus();
          leaf.tabIndex = 0;
          leaf.focus();
          const focusStayed = document.activeElement === caller;
          leaf.removeAttribute('tabindex');
          return { attribute: leaf.getAttribute('inert'), inert: leaf.inert, focusStayed };
        });
      const expected = { attribute: '', inert: true, focusStayed: true };
      assert.deepEqual(await inspect(), expected, 'actual server markup must already be inert');
      await page.evaluate(() => {
        window.savedLeaf = document.querySelector('#app span[aria-hidden="true"]');
        window.peerErrors = [];
        window.DecorationHydration.hydrate();
      });
      await page.waitForFunction(() => window.peerReady === true);
      assert.deepEqual(await inspect(), expected, 'hydration must preserve physical inertness');
      assert.equal(
        await page.evaluate(
          () => window.savedLeaf === document.querySelector('#app span[aria-hidden="true"]')
        ),
        true
      );
      assert.deepEqual(await page.evaluate(() => window.peerErrors), []);
      assert.deepEqual(errors, []);
      peer.diagnostic(
        JSON.stringify({ React: react.version, html, server: expected, hydrated: expected, errors })
      );
    });
  }
});
