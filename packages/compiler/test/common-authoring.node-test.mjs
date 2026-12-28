import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import ts from 'typescript';
import { authoringTasks } from '../../adapters/base/src/authoring-tasks.ts';
import { AUTHORING_DECLARATIONS } from '@proto.ui/compiler/frontend';
import { emitReact } from '@proto.ui/compiler/targets/react';
import { authoredSource } from './fixtures/authoring-source.mjs';
import { measureEntry } from './benchmarks/official-library-inventory.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const tsconfig = path.join(root, 'tsconfig.json');
const adapterRequire = createRequire(path.join(root, 'packages/adapters/react/package.json'));
const installed = {
  react: adapterRequire.resolve('@proto.ui/adapter-react'),
  transformer: adapterRequire.resolve('@proto.ui/adapter-base/authoring-tasks'),
  core: adapterRequire.resolve('@proto.ui/core/authoring'),
  internal: adapterRequire.resolve('@proto.ui/core/internal'),
};
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function adapterSources(modules, main, transformer) {
  const files = new Map([['common-authoring', main]]);
  for (const { adapter } of modules.values())
    files.set(adapter.file, adapter.contents.toString('utf8'));
  const entry = (name) => path.join(import.meta.dirname, `${path.basename(name)}.tsx`);
  const sources = new Map([...files].map(([name, text]) => [entry(name), text]));
  assert.equal(sources.size, files.size);
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    verbatimModuleSyntax: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile;
  host.getSourceFile = (name, ...args) =>
    sources.has(name)
      ? ts.createSourceFile(name, sources.get(name), args[0], true)
      : original(name, ...args);
  const program = ts.createProgram([...sources.keys()], options, host);
  const transform = transformer(ts, program);
  for (const name of files.keys()) {
    const source = program.getSourceFile(entry(name));
    assert.ok(source);
    const errors = program.getSyntacticDiagnostics(source);
    assert.equal(errors.length, 0, ts.formatDiagnostics(errors, host));
    let output;
    const result = program.emit(
      source,
      (_file, text) => {
        output = text;
      },
      undefined,
      false,
      { before: [transform] }
    );
    assert.equal(result.emitSkipped, false);
    assert.equal(result.diagnostics.length, 0, ts.formatDiagnostics(result.diagnostics, host));
    assert.ok(output);
    files.set(name, output);
  }
  return files;
}

function examples(t) {
  const modules = new Map();
  for (const [file, name] of [
    ['readonly-badge.proto.ts.txt', 'AuthoringBadge'],
    ['controlled-toggle.proto.ts.txt', 'ControlledToggle'],
    ['context-owned-async-tabs.proto.ts.txt', 'AsyncTabsOwner'],
  ]) {
    const entry = path.join(root, 'internal/compiler/examples', file);
    const bytes = readFileSync(entry);
    const result = authoredSource(file, name);
    assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
    const closure = result.sourceClosure;
    assert.equal(closure.complete, true);
    assert.deepEqual(closure.rootNames, [entry]);
    // These examples currently keep all authored helpers in the entry. An additional
    // source must also be bound to the Adapter loader before claiming parity.
    const inputs = [
      entry,
      AUTHORING_DECLARATIONS,
      path.join(root, 'packages/core/src/target-ids.ts'),
    ];
    assert.deepEqual(
      closure.files
        .filter((item) => item.role === 'source')
        .map(({ path, sourceKind, sha256 }) => [path, sourceKind, sha256]),
      inputs
        .sort()
        .map((file) => [file, 'disk', digest(file === entry ? bytes : readFileSync(file))])
    );
    t.diagnostic(`${file} sha256=${digest(bytes)} closure=${closure.digest}`);
    modules.set(name, {
      adapter: { file: entry, contents: bytes, loader: 'ts' },
      generated: {
        file: path.join(import.meta.dirname, `${name}.tsx`),
        contents: emitReact(
          result.component,
          name === 'AsyncTabsOwner'
            ? {
                bindings: {
                  'authoring.load-tab': { module: './tabs-loader', export: 'loadTab' },
                },
              }
            : {}
        ),
        loader: 'tsx',
      },
    });
  }
  return modules;
}

const loader = `
  const cache = new Map<string, string>();
  export async function loadTab(selected: string, signal: AbortSignal) {
    const cached = cache.get(selected);
    if (cached !== undefined) return { kind: 'ok', value: cached } as const;
    const response = await fetch('/tab/' + encodeURIComponent(selected), { signal });
    const value = await response.text();
    if (response.status === 404) {
      return { kind: 'err', error: { kind: 'unavailable', message: value } } as const;
    }
    if (response.status !== 200) throw new Error(String(response.status));
    cache.set(selected, value);
    return { kind: 'ok', value } as const;
  }
`;

function checkPublicTypes(modules) {
  // Resolve the public package from the compiler's installed dependencies. Do not
  // inherit the examples' compiler prelude or the repository's source aliases.
  const files = new Map([
    [path.join(import.meta.dirname, 'tabs-loader.ts'), loader],
    [
      path.join(import.meta.dirname, 'tabs-host.ts'),
      `
      import { bindTaskExtern, type AuthoringHost } from '@proto.ui/core/authoring';
      import { loadTab } from './tabs-loader';
      const rejections: string[] = [];
      ${hostSource}
    `,
    ],
  ]);
  for (const [name, { adapter, generated }] of modules) {
    files.set(
      path.join(import.meta.dirname, `${name}.proto.ts`),
      adapter.contents.toString('utf8')
    );
    files.set(generated.file, generated.contents);
  }
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    types: [],
    allowImportingTsExtensions: true,
    strict: true,
    noEmit: true,
  };
  const host = ts.createCompilerHost(options);
  const exists = host.fileExists;
  host.fileExists = (file) => files.has(file) || exists(file);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (file, ...args) =>
    files.has(file)
      ? ts.createSourceFile(file, files.get(file), args[0], true)
      : getSourceFile(file, ...args);
  const program = ts.createProgram([...files.keys()], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, host));

  // Keep wrong calls outside the accepted program. Every erroneous line must
  // fail on its own, and the neighboring valid calls must remain accepted.
  const entry = path.join(import.meta.dirname, 'task-arguments.ts');
  const source = [
    `import { delay, type ActionContext, type TaskContext, type TaskHandle } from '@proto.ui/core/authoring';`,
    `declare const run: ActionContext, task: TaskContext, work: TaskHandle<[string], number>;`,
    `run.start(work, 'valid');`,
    `run.start(work, 12);`,
    `run.start(work);`,
    `task.await(delay, 10);`,
    `task.await(delay, 'invalid');`,
    `task.await(work, 'invalid');`,
    `import { bindTaskExtern } from '@proto.ui/core/authoring';`,
    `bindTaskExtern(delay, (_signal, ms) => ({ kind: 'ok' as const, value: ms }));`,
    `bindTaskExtern(delay, (_signal, ms: string) => ({ kind: 'ok' as const, value: ms.length }));`,
    `bindTaskExtern(delay, () => ({ kind: 'ok' as const, value: 'bad' }));`,
  ].join('\n');
  files.set(entry, source);
  const checks = ts.createProgram([entry], options, host);
  const errors = ts.getPreEmitDiagnostics(checks);
  assert.deepEqual(
    errors.map((error) => {
      assert.equal(error.file?.fileName, entry);
      return error.file.getLineAndCharacterOfPosition(error.start).line + 1;
    }),
    [4, 5, 7, 8, 11, 12],
    ts.formatDiagnostics(errors, host)
  );
}

const hostSource = `
  const host: AuthoringHost = {
    target: 'react',
    bind: bindTaskExtern('authoring.load-tab', (signal, selected: string) => loadTab(selected, signal)),
    onInputRejection: error => rejections.push(error.code),
  };
`;

const bindings = {
  adapter: `
    import { createReactAdapter } from '@proto.ui/adapter-react';
    import badge from 'example:AuthoringBadge';
    import toggle from 'example:ControlledToggle';
    import tabsPrototype from 'example:AsyncTabsOwner';
    import { bindAuthoring, bindTaskExtern, declareExtern, definePrototype, delay, type AuthoringHost } from '@proto.ui/core/authoring';
    import { loadTab } from './tabs-loader';
    const ordinary = { task(name, options, callback) { return callback(); } };
    window.unrelated = ordinary.task('other', { policy: 'latest' }, async () => (await Promise.resolve(20)) + 2);
    const adapt = createReactAdapter(React);
    ${hostSource}
    const Badge = adapt(badge), Toggle = adapt(bindAuthoring(toggle, host));
    const Owner = adapt(bindAuthoring(tabsPrototype, host));
    const expose = ref => ref.current.getExposes();
    const read = (ref, key) => expose(ref)[key].get();

    window.terminalReturns = async () => {
      const trace = [], ref = React.createRef(), pending = Promise.withResolvers();
      const external = declareExtern<[string], number>({ name: 'load-return', targets: ['react'], async: true,
        effect: 'after-state-commit', lifetime: 'task' });
      const spec = definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'terminal-returns', setup(def) {
        const first = def.state.define('first', { initialize: () => 1 });
        const second = def.state.define('second', { initialize: () => 2 });
        const selected = def.state.define('selected', { initialize: () => first });
        def.expose.state('selected', selected);
        def.observe(selected, def.action('changed', run => trace.push(run.get(run.get(selected)))));
        def.expose.action('select', def.action('select', run => run.set(selected, second)));
        const direct = def.task('direct', { policy: 'serial' }, async task => task.await(external, 'direct'));
        const guarded = def.task('guarded', { policy: 'serial' }, async task => {
          try { return task.await(external, 'guarded'); }
          catch { trace.push('caught'); }
          finally { trace.push('finally'); }
        });
        def.expose.action('start', def.action('start', run => {
          run.start(direct);
          run.start(guarded);
        }));
        return r => r.el('span');
      } });
      const Probe = adapt(bindAuthoring(spec, {
        target: 'react', onTaskError: error => trace.push('failed:' + error),
        bind: bindTaskExtern(external, (_signal, key) => {
          trace.push('issued:' + key);
          return key === 'direct' ? Promise.resolve(7) : pending.promise;
        }),
      }));
      const tree = createRoot(document.querySelector('main'));
      flushSync(() => tree.render(<Probe ref={ref} />));
      const before = read(ref, 'selected');
      expose(ref).select();
      expose(ref).select();
      trace.push(before !== read(ref, 'selected'));
      expose(ref).start();
      pending.reject('host');
      await new Promise(resolve => setTimeout(resolve, 0));
      flushSync(() => tree.unmount());
      return trace;
    };

    window.viewRace = async () => {
      const trace = [], ref = React.createRef(), pending = Promise.withResolvers();
      const external = declareExtern({ name: 'delay', targets: ['react'], async: true,
        effect: 'after-state-commit', lifetime: 'task' });
      const bound = bindAuthoring(definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'delay-lifetime', setup(def) {
        const label = def.state.define('label', { initialize: () => 'idle' });
        const declare = def.task;
        const work = declare('work', { policy: 'parallel' }, async (task, phase) => {
          if (phase === 'prior') {
            await task.await(external);
            task.set(label, 'stale');
            return;
          }
          const result = await task.await(delay, -1);
          window.nested = Promise.all([1, 2].map(async n => await Promise.resolve(2 * n)));
          task.set(label, result.error);
          queueMicrotask(() => {
            try { task.set(label, 'escaped'); }
            catch (error) { trace.push(error.message.includes('no active task segment') ? 'closed' : error.message); }
          });
        });
        def.expose.action('start', def.action('start', (run, phase) => run.start(work, phase)));
        def.expose.action('observe', def.action('observe', run => trace.push(run.get(label))));
        def.expose.state('label', label);
        return r => r.el('span', {}, [r.get(label)]);
      } }), {
        target: 'react', onTaskError: error => trace.push('failed: ' + error),
        bind: bindTaskExtern(external, signal => {
          trace.push('issued');
          signal.addEventListener('abort', () => {
            trace.push(signal.reason.status);
            trace.push(expose(ref).observe().status);
          });
          return pending.promise;
        }),
      });
      // React publishes its ref before the runtime finishes admitting the view.
      // Observe the real lifecycle on both mounts of the same logical owner.
      let mounted = Promise.withResolvers();
      const Probe = adapt({ ...bound, setup(def) {
        const render = bound.setup(def);
        def.lifecycle.onMounted(() => mounted.resolve());
        return render;
      } });
      const tree = createRoot(document.querySelector('main'));
      const mount = mode => flushSync(() => tree.render(<React.Activity mode={mode}><Probe ref={ref} /></React.Activity>));
      mount('visible');
      await mounted.promise;
      const original = ref.current;
      expose(ref).start('prior');
      mounted = Promise.withResolvers();
      mount('hidden');
      trace.push(ref.current === null);
      mount('visible');
      await mounted.promise;
      trace.push(ref.current === original);
      expose(ref).start('current');
      pending.reject('late');
      await new Promise(resolve => setTimeout(resolve, 0));
      trace.push(read(ref, 'label'));
      flushSync(() => tree.unmount());
      return trace;
    };
  `,
  generated: `
    import { AuthoringBadge as Badge } from 'example:AuthoringBadge';
    import { ControlledToggle as Toggle } from 'example:ControlledToggle';
    import { AsyncTabsOwner as Owner } from 'example:AsyncTabsOwner';
    import { InputRejectionContext } from '@proto.ui/compiler/support/react';
    const expose = ref => ref.current;
    const read = (ref, key) => expose(ref)[key];
  `,
};

const consumer = `
  import * as React from 'react';
  import { flushSync } from 'react-dom';
  import { createRoot } from 'react-dom/client';

  const root = createRoot(document.querySelector('main'));
  const badgeRef = React.createRef(), toggleRef = React.createRef();
  const events = [], rejections = [];
  const owner = React.createRef();
  let badgeProps = { label: 'Offline', tone: 'offline' };
  let toggleProps = { key: 'owner', active: false, defaultActive: true, disabled: false };
  let reenter = false, saved;
  function onActiveChange(payload) {
    events.push([payload, read(toggleRef, 'active')]);
    if (reenter) {
      reenter = false;
      expose(toggleRef).activate();
      events.push(['listener resumed', read(toggleRef, 'active')]);
    }
  }
  function render(mode = 'visible') {
    const { key, ...inputs } = toggleProps;
    const view = <>
      <section id="badge"><Badge {...badgeProps} ref={badgeRef} /></section>
      <React.Activity mode={mode}>
        <Toggle key={key} {...inputs} ref={toggleRef} onActiveChange={onActiveChange} />
      </React.Activity>
    </>;
    flushSync(() => root.render(wrap(view)));
  }
  window.trace = {
    badge(props) { badgeProps = props; render(); },
    toggle(props) { toggleProps = props; render(); },
    badgeState() { return [read(badgeRef, 'label'), read(badgeRef, 'tone')]; },
    toggleState() {
      return { active: read(toggleRef, 'active'), disabled: read(toggleRef, 'disabled'), events };
    },
    activate(again = false) { reenter = again; expose(toggleRef).activate(); },
    remember() { saved = expose(toggleRef).activate; },
    retired() { return saved().status; },
    replay() {
      const before = toggleRef.current;
      render('hidden');
      const detached = toggleRef.current === null;
      render();
      return [detached, toggleRef.current === before];
    },
    rejections,
    open(key, value) {
      flushSync(() => root.render(wrap(<Owner key={key} defaultValue={value} ref={owner} />)));
    },
    select(value) { return expose(owner).select(value).status; },
    ownerValue() { return read(owner, 'value'); },
    unmount() { flushSync(() => root.unmount()); return [badgeRef.current, toggleRef.current]; },
  };
  render();
`;

async function bundle(route, modules, published) {
  const wrap =
    route === 'adapter'
      ? 'const wrap = view => view;'
      : `const wrap = view => <InputRejectionContext.Provider value={error => rejections.push(error.code)}>
         {view}
       </InputRejectionContext.Provider>;`;
  const main = bindings[route] + wrap + consumer;
  const transformer = published
    ? (await import(installed.transformer)).authoringTasks
    : authoringTasks;
  const transformed = route === 'adapter' ? adapterSources(modules, main, transformer) : undefined;
  const result = await build({
    absWorkingDir: root,
    ...(published
      ? { tsconfigRaw: {}, alias: { '@proto.ui/adapter-react': installed.react } }
      : { tsconfig }),
    stdin: {
      contents: transformed ? transformed.get('common-authoring') : main,
      resolveDir: import.meta.dirname,
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    metafile: true,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    plugins: [
      {
        name: 'common-authoring',
        setup(builder) {
          builder.onResolve({ filter: /^\.\/tabs-loader$/ }, () => ({
            path: 'loader',
            namespace: 'tabs',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'tabs' }, () => ({
            contents: loader,
            loader: 'ts',
          }));
          builder.onResolve({ filter: /^example:/ }, ({ path: specifier }) => {
            const input = modules.get(specifier.slice('example:'.length))[route];
            return { path: input.file, namespace: 'example', pluginData: input };
          });
          builder.onLoad({ filter: /.*/, namespace: 'example' }, ({ pluginData: input }) => ({
            contents: transformed ? transformed.get(input.file) : input.contents,
            loader: input.loader,
            resolveDir: published ? import.meta.dirname : path.dirname(input.file),
          }));
        },
      },
    ],
  });
  for (const file of ['packages/core/src/authoring.ts', 'packages/adapters/react/src/index.ts']) {
    assert.equal(
      Object.hasOwn(result.metafile.inputs, file),
      route === 'adapter' && !published,
      `${route}: ${file}`
    );
  }
  if (published) {
    for (const entry of [installed.react, installed.core, installed.internal]) {
      assert.ok(Object.hasOwn(result.metafile.inputs, path.relative(root, entry)), entry);
    }
    assert.deepEqual(
      Object.keys(result.metafile.inputs).filter((file) => /^packages\/.*\/src\//.test(file)),
      []
    );
  }
  return result.outputFiles[0].text;
}

async function exercise(t, page, route, pending, requests) {
  const observations = [];
  const badge = page.locator('#badge span');
  for (const [label, tone, tokens] of [
    ['Offline', 'offline', ['shenko-status-chip']],
    ['Connected', 'online', ['shenko-status-chip', 'shenko-status-online']],
    ['Other 東京', 'unknown-tone', ['shenko-status-chip']],
  ]) {
    if (tone !== 'offline')
      await page.evaluate((props) => window.trace.badge(props), { label, tone });
    try {
      await page.waitForFunction(
        (text) => document.querySelector('#badge span')?.innerText === text,
        label
      );
    } catch (cause) {
      const dom = await page.locator('main').innerHTML();
      const state = await page
        .evaluate(() => window.trace.badgeState())
        .catch((error) => error.message);
      throw new Error(JSON.stringify({ route, label, state, dom }), { cause });
    }
    const state = await badge.evaluate((span) => ({
      projection: window.trace.badgeState(),
      label: span.innerText,
      // The React Adapter realizes root rule tokens on `data-pui-style` (see
      // rule-props-style.test.ts), while the compiler-generated component puts
      // them on `className`; read both so the same logical tokens are observed
      // across the adapter, installed and generated routes.
      tokens: [
        ...new Set([
          ...span.classList,
          ...(span.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean),
        ]),
      ].sort(),
      dot: [...span.querySelector(':scope > i').classList],
    }));
    assert.deepEqual(state, {
      projection: [label, tone],
      label,
      tokens,
      dot: ['shenko-status-dot'],
    });
    observations.push(state);
  }

  const events = [];
  const button = page.getByRole('button');
  const publish = (props) => page.evaluate((props) => window.trace.toggle(props), props);
  async function check(active, disabled = false) {
    const label = active ? 'On' : 'Off';
    await page.getByRole('button', { name: label, exact: true }).waitFor();
    assert.equal(await button.innerText(), label);
    assert.equal(
      await button.evaluate(
        (node) =>
          node.classList.contains('authoring-toggle') ||
          (node.getAttribute('data-pui-style') ?? '').split(/\s+/).includes('authoring-toggle')
      ),
      true
    );
    const state = await page.evaluate(() => window.trace.toggleState());
    assert.deepEqual(state, { active, disabled, events });
    observations.push(state);
  }

  await check(false);
  for (let i = 0; i < 2; i++) {
    await button.click();
    events.push([{ active: true }, false]);
    await check(false);
  }
  await publish({ key: 'owner', active: false, defaultActive: false });
  await check(false);
  await publish({ key: 'owner', active: true });
  await check(true);
  await button.click();
  events.push([{ active: false }, true]);
  await check(true);
  await publish({ key: 'owner', active: true, disabled: true });
  await check(true, true);
  await button.click({ force: true });
  await page.evaluate(() => window.trace.activate());
  await check(true, true);

  // Withdrawing the input on the same key must retain the last accepted owner.
  await publish({ key: 'owner', active: false });
  await check(false);
  await publish({ key: 'owner', defaultActive: true });
  await page.evaluate(() => window.trace.activate());
  events.push([{ active: true }, false]);
  await check(false);
  await page.evaluate(() => window.trace.remember());
  await publish({ key: 'local', defaultActive: true });
  await check(true);
  if (route === 'adapter') {
    await assert.rejects(
      page.evaluate(() => window.trace.retired()),
      /terminal disposal/
    );
  } else {
    assert.equal(await page.evaluate(() => window.trace.retired()), 'disposed');
  }
  await check(true);
  await publish({ key: 'local', defaultActive: false });
  await check(true);
  await button.click();
  events.push([{ active: false }, false]);
  await check(false);
  await publish({ key: 'local', defaultActive: true });
  await check(false);
  assert.deepEqual(await page.evaluate(() => window.trace.replay()), [true, true]);
  await check(false);

  // The first listener must finish before the second local commit is observable.
  await page.evaluate(() => window.trace.activate(true));
  events.push([{ active: true }, true], ['listener resumed', true], [{ active: false }, false]);
  await page.waitForFunction(
    (count) => window.trace.toggleState().events.length >= count,
    events.length
  );
  await check(false);
  await publish({ key: 'local', active: true });
  await check(false);
  await button.click();
  events.push([{ active: true }, true]);
  await check(true);
  assert.deepEqual(await page.evaluate(() => window.trace.rejections), [
    'invalid-host-value',
    'invalid-host-value',
  ]);
  await tabs(t, page, observations, pending, requests);
  assert.deepEqual(await page.evaluate(() => window.trace.unmount()), [null, null]);
  assert.equal(await page.locator('main').innerHTML(), '');
  return observations;
}

async function tabs(t, page, observations, pending, requests) {
  const open = (key, value) =>
    page.evaluate(([key, value]) => window.trace.open(key, value), [key, value]);
  const sample = async (value, label) => {
    await page.waitForFunction(
      (expected) => document.querySelector('main section')?.textContent === expected,
      label
    );
    const state = await page.evaluate(() => [
      window.trace.ownerValue(),
      document.querySelector('main section').textContent,
    ]);
    assert.deepEqual(state, [value, label]);
    observations.push(state);
  };
  const issued = (key) => new Promise((resolve) => pending.set(key, resolve));
  const before = requests.length;
  const first = issued('alpha');
  await open(1, 'alpha');
  const response = await first;
  await sample('alpha', 'Loading');
  assert.equal(await page.evaluate(() => window.trace.select('beta')), 'committed');
  await sample('beta', 'Loading');
  response.end('A');
  await sample('beta', 'Selection changed; reload requested content');
  const second = issued('beta');
  await open(2, 'beta');
  (await second).end('B');
  await sample('beta', 'B');
  await open('cached', 'beta');
  await sample('beta', 'B');
  assert.deepEqual(requests.slice(before), ['alpha', 'beta']);
  const failure = issued('missing');
  await open(3, 'missing');
  (await failure).writeHead(404).end('Unavailable');
  await sample('missing', 'Unavailable');
  const old = issued('retired');
  await open(4, 'retired');
  const oldResponse = await old;
  const closed = new Promise((resolve) => oldResponse.once('close', resolve));
  const current = issued('current');
  await open(5, 'current');
  (await current).end('Current');
  await sample('current', 'Current');
  await closed;
  assert.equal(oldResponse.writableEnded, false);
  await sample('current', 'Current');
  assert.deepEqual(requests.slice(before), ['alpha', 'beta', 'missing', 'retired', 'current']);
  t.diagnostic(
    'A provider change kept the loading request alive. Replacing the owner closed the pending HTTP response.'
  );
}

test(
  'unchanged authoring examples in the React Adapter and generated React DOM',
  { timeout: 75_000 },
  async (t) => {
    const modules = examples(t);
    // Exercise the measured bytes through the same real DOM trace. This example
    // remains separate from the official public export count.
    const toggle = modules.get('ControlledToggle');
    const measured = await measureEntry({
      id: 'example:ControlledToggle',
      entry: path.relative(root, toggle.adapter.file),
      entrySha256: digest(toggle.adapter.contents),
      exportName: 'default',
      publicName: 'ControlledToggle',
      project: path.join(path.dirname(toggle.adapter.file), 'tsconfig.json'),
    });
    assert.equal(measured.producer.status, 'produced');
    assert.equal(measured.targets.react.outputSha256, digest(toggle.generated.contents));
    const dart = readFileSync(
      new URL(
        './golden/baseline/snapshots/source/examples/controlled-toggle.ControlledToggle/flutter.dart.golden',
        import.meta.url
      )
    );
    assert.equal(measured.targets.flutter.outputSha256, digest(dart));
    assert.equal(measured.targets.react.independentTraceVerified, false);
    await t.test('reports unsupported lexical task captures before changing their meaning', () => {
      const capture = `
        import { definePrototype } from '@proto.ui/core/authoring';
        definePrototype({ rootSurface: {resolution:{kind:'host'},layout:{kind:'neutral'}}, name: 'captured', setup(def) {
          def.task('read', { policy: 'latest' }, async () => await Promise.resolve(READ));
          return r => r.el('span');
        } });
      `;
      for (const read of ['this', 'arguments[0]']) {
        assert.throws(
          () => adapterSources(new Map(), capture.replace('READ', read), authoringTasks),
          /lexical (this|arguments) requires Adapter task capture/
        );
      }
    });
    await t.test('public Core authoring and emitted React modules type-check', () =>
      checkPublicTypes(modules)
    );
    t.diagnostic(`Adapter resolution tsconfig.json sha256=${digest(readFileSync(tsconfig))}`);
    const browser = await chromium.launch({ executablePath: process.env.PUI_CHROMIUM_EXECUTABLE });
    t.after(() => browser.close());
    const traces = {};
    const pending = new Map(),
      requests = [];
    const server = createServer((request, response) => {
      if (request.url === '/')
        return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<main></main>');
      if (!request.url.startsWith('/tab/')) return response.writeHead(204).end();
      const key = decodeURIComponent(request.url.slice(5));
      requests.push(key);
      const resolve = pending.get(key);
      if (!resolve) return response.writeHead(500).end('Unexpected request');
      pending.delete(key);
      resolve(response);
    });
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(0, '127.0.0.1', resolve)
    );
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    for (const route of ['adapter', 'installed', 'generated']) {
      await t.test(
        `${route} satisfies Badge, Toggle and owned Tabs`,
        { timeout: 30000 },
        async (t) => {
          const target = route === 'installed' ? 'adapter' : route;
          const script = await bundle(target, modules, route === 'installed');
          const page = await browser.newPage();
          t.after(() => page.close());
          page.setDefaultTimeout(5000);
          const errors = [];
          page.on('pageerror', (error) => {
            errors.push(error.message);
            t.diagnostic(error.stack ?? error.message);
          });
          page.on('console', (message) => {
            if (message.type() === 'error') t.diagnostic(message.text());
          });
          t.after(() => assert.deepEqual(errors, []));
          await page.goto(`http://127.0.0.1:${server.address().port}/`);
          await page.addScriptTag({ content: script });
          assert.deepEqual(errors, [], `${route} initialization: ${errors.join(', ')}`);
          traces[route] = await exercise(t, page, target, pending, requests);
          if (target === 'adapter') {
            assert.equal(await page.evaluate(() => window.unrelated), 22);
            assert.deepEqual(await page.evaluate(() => window.terminalReturns()), [
              2,
              true,
              'issued:direct',
              'finally',
              'issued:guarded',
              'failed:host',
            ]);
            assert.deepEqual(await page.evaluate(() => window.viewRace()), [
              'issued',
              true,
              true,
              'owner-ended',
              'queued',
              'idle',
              'closed',
              'invalid-duration',
            ]);
            assert.deepEqual(await page.evaluate(() => window.nested), [2, 4]);
          }
        }
      );
    }
    assert.ok(traces.adapter && traces.generated, 'both browser routes must complete');
    assert.deepEqual(traces.adapter, traces.generated);
    assert.deepEqual(traces.installed, traces.generated);
  }
);
