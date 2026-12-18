import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, loadProject } from '@proto.ui/app';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const marker = "export const marker = '🙂'; ";

function createProject(t, manifest, sources, externalSources = {}) {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'pui-app-diagnostics-')));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'app');
  mkdirSync(path.join(root, 'node_modules/@proto.ui'), { recursive: true });
  for (const name of ['app', 'compiler']) {
    symlinkSync(
      path.join(repository, 'packages', name),
      path.join(root, 'node_modules/@proto.ui', name),
      'dir'
    );
  }
  const put = (base, file, text) => {
    const dest = path.join(base, file);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  put(
    root,
    'proto.config.ts',
    `import { defineConfig } from '@proto.ui/app';\n\nexport default defineConfig(${manifest});\n`
  );
  for (const [file, text] of Object.entries(sources)) put(root, file, text);
  for (const [file, text] of Object.entries(externalSources)) put(directory, file, text);
  return { root, external: (file) => path.join(directory, file) };
}

test('compile locates a target diagnostic in a uniquely named helper outside the project root', async (t) => {
  const { root, external } = createProject(
    t,
    `{ target: 'web-components' }`,
    {
      'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
import { activate } from '../../shared/helper';
export default definePrototype({ name: 'panel', setup(def) {
  const act = def.action('constructor', activate);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`,
    },
    { 'shared/helper.ts': `${marker}export function activate() {}\n` }
  );
  const checked = await check(await loadProject(root));
  assert.equal(checked.exitCode, 2, JSON.stringify(checked));
  const [diagnostic] = checked.units[0].diagnostics;
  assert.equal(diagnostic.code, 'host-name');
  assert.equal(diagnostic.category, 'backend-missing');
  assert.equal(
    diagnostic.message,
    'web-components cannot expose "constructor". HTMLElement member, lifecycle callback, or reserved property already uses this name.'
  );
  assert.deepEqual(diagnostic.location, {
    file: external('shared/helper.ts'),
    line: 1,
    column: marker.length + 1,
  });
});

test('compile does not attribute an ambiguous external target span to an in-root helper', async (t) => {
  const { root } = createProject(
    t,
    `{ target: 'web-components' }`,
    {
      'src/entry.proto.ts': `import { definePrototype } from '@proto.ui/core/authoring';
import { activate as localActivate } from '../helper';
import { activate as outsideActivate } from '../../shared/helper';
export default definePrototype({ name: 'panel', setup(def) {
  const local = def.action('local', localActivate);
  def.expose.action('local', local);
  const act = def.action('constructor', outsideActivate);
  def.expose.action('constructor', act);
  return view => view.el('div');
}});
`,
      'helper.ts': 'export function activate() {}\n',
    },
    { 'shared/helper.ts': `${marker}export function activate() {}\n` }
  );
  const checked = await check(await loadProject(root));
  assert.equal(checked.exitCode, 2, JSON.stringify(checked));
  const [diagnostic] = checked.units[0].diagnostics;
  assert.equal(diagnostic.code, 'host-name');
  assert.equal(diagnostic.location, undefined);
  assert.match(
    diagnostic.message,
    /^helper\.ts:\d+-\d+: web-components cannot expose "constructor"\./
  );
});
