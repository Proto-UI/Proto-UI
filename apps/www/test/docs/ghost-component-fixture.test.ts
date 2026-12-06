import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { createGhostDemo as actualGhostDemo } from '../../src/content/docs/demo_components/button/demo-button-ghost.demo';

const fixturePath = 'apps/www/src/pages/en/test/button-ghost/[runtime].astro';
const fixture = readFileSync(fixturePath, 'utf8');
const script = fixture.match(/<script>([\s\S]*?)<\/script>/)?.[1];
if (!script) throw new Error('Missing actual component fixture client script.');
const ast = ts.createSourceFile(fixturePath, script, ts.ScriptTarget.Latest, true);
const client = ts.transpileModule(
  ast.statements
    .filter((node) => !ts.isImportDeclaration(node))
    .map((node) => node.getText(ast))
    .join('\n'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
).outputText;
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
// Execute the authored fixture owner, not a copied lifecycle. Controlled loader
// promises verify fixture cleanup only; production input/paint remains native CI.
function owner(profile = 'new-york') {
  const loaded = deferred<void>();
  const mounted = deferred<{ destroy(): void | Promise<void> }>();
  const host = document.createElement('div');
  host.dataset.ghostComponentHost = 'react';
  host.dataset.mountState = 'pending';
  const error = document.createElement('p');
  const handlers: Array<() => void> = [];
  const renderDemo = vi.fn((_options: unknown) => mounted.promise),
    loadPrototypes = vi.fn(() => loaded.promise),
    report = vi.fn();
  const createGhostDemo = vi.fn(actualGhostDemo);
  runInNewContext(client, {
    URL,
    location: {
      href: `https://fixture.invalid/en/test/button-ghost/react/?styleProfile=${profile}`,
    },
    document: {
      querySelector: (selector: string) =>
        selector === '[data-ghost-component-host]' ? host : error,
    },
    window: {
      addEventListener: (name: string, callback: () => void, options: { once: boolean }) => {
        expect(name).toBe('pagehide');
        expect(options.once).toBe(true);
        handlers.push(callback);
      },
    },
    createGhostDemo,
    renderDemo,
    loadPrototypes,
    console: { error: report },
  });
  return {
    createGhostDemo,
    loaded,
    mounted,
    host,
    error,
    renderDemo,
    loadPrototypes,
    report,
    retire: () => handlers[0](),
  };
}
it('passes the unchanged real DemoSpec to the runtime and retires a settled mount once', async () => {
  const f = owner(),
    destroy = vi.fn();
  f.loaded.resolve();
  await flush();
  expect(f.loadPrototypes).toHaveBeenCalledWith(['shadcn-button']);
  const options = f.renderDemo.mock.calls[0][0] as unknown as {
    runtime: string;
    demo: unknown;
    host: HTMLElement;
    isCurrent(): boolean;
  };
  expect(options.runtime).toBe('react');
  expect(f.createGhostDemo).toHaveBeenCalledTimes(1);
  expect(f.createGhostDemo).toHaveBeenCalledWith('new-york');
  expect(options.demo).toBe(f.createGhostDemo.mock.results[0].value);
  expect(options.host).toBe(f.host);
  expect(options.isCurrent()).toBe(true);
  f.mounted.resolve({ destroy });
  await flush();
  expect(f.host.dataset.mountState).toBe('ready');
  f.retire();
  f.retire();
  await flush();
  expect(f.host.dataset.mountState).toBe('retired');
  expect(options.isCurrent()).toBe(false);
  expect(destroy).toHaveBeenCalledTimes(1);
});
it('does not start a renderer after retirement during prototype loading', async () => {
  const f = owner();
  f.retire();
  f.loaded.resolve();
  await flush();
  expect(f.renderDemo).not.toHaveBeenCalled();
  expect(f.host.dataset.mountState).toBe('retired');
});
it('destroys a late mount instead of publishing stale ready', async () => {
  const f = owner(),
    destroy = vi.fn();
  f.loaded.resolve();
  await flush();
  f.retire();
  f.mounted.resolve({ destroy });
  await flush();
  expect(destroy).toHaveBeenCalledTimes(1);
  expect(f.host.dataset.mountState).toBe('retired');
});
it.each(['throw', 'reject'] as const)('marks retired before cleanup can %s', async (kind) => {
  const f = owner();
  let stateDuringCleanup: string | undefined;
  const destroy = vi.fn(() => {
    stateDuringCleanup = f.host.dataset.mountState;
    if (kind === 'throw') throw new Error('cleanup');
    return Promise.reject(new Error('cleanup'));
  });
  f.loaded.resolve();
  await flush();
  f.mounted.resolve({ destroy });
  await flush();
  f.retire();
  await flush();
  expect(stateDuringCleanup).toBe('retired');
  expect(f.host.dataset.mountState).toBe('retired');
  expect(f.report).toHaveBeenCalledTimes(1);
  expect(destroy).toHaveBeenCalledTimes(1);
});
it('uses four static public faces and the existing production theme/reset/generated CSS chain', () => {
  expect(fixture).toContain("['wc', 'react', 'vue', 'vue2'].map");
  expect(fixture).toContain('params: { runtime }');
  expect(fixture).toContain('<ThemeProvider />');
  expect(fixture).toContain("import '../../../../styles/global.css'");
  expect(fixture).toContain(
    "import { createGhostDemo } from '../../../../content/docs/demo_components/button/demo-button-ghost.demo'"
  );
  expect(fixture).toContain('Independent component acceptance');
  expect(fixture).toContain('Header navigation excluded');
  for (const forbidden of [
    'PrototypePreviewer.astro',
    'RuntimePreviewSurface',
    'setProps(',
    'localStorage.setItem',
    'document.documentElement.dataset.theme =',
    '--pui-accent:',
    '[data-pui-root]',
  ])
    expect(fixture).not.toContain(forbidden);
  const global = readFileSync('apps/www/src/styles/global.css', 'utf8');
  expect(global).toContain("@import './tailwindcss.css'");
  expect(global).toContain("@import './proto-ui-style.css'");
});

it.each(['new-york', 'rhea'] as const)(
  'constructs the actual %s fixture before mounting without paint overrides',
  async (profile) => {
    const f = owner(profile);
    f.loaded.resolve();
    await flush();
    expect(f.createGhostDemo).toHaveBeenCalledTimes(1);
    expect(f.createGhostDemo).toHaveBeenCalledWith(profile);
    const spec = f.createGhostDemo.mock.results[0].value;
    expect(f.host.dataset.styleProfile).toBe(profile);
    expect(JSON.stringify(spec)).toContain(`"styleProfile":"${profile}"`);
    expect(f.renderDemo).toHaveBeenCalledWith(expect.objectContaining({ demo: spec }));
  }
);
it('rejects an unrecognized profile instead of silently admitting a false source identity', () => {
  expect(() => owner('unknown')).toThrow('Unsupported ghost acceptance profile');
});
