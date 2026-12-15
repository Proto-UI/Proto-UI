import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BASE_ROOT = join(ROOT_DIR, 'packages', 'prototypes', 'base');
const SHADCN_ROOT = join(ROOT_DIR, 'packages', 'prototypes', 'shadcn');
const BRUTALIST_ROOT = join(ROOT_DIR, 'packages', 'prototypes', 'brutalist');
const BASE_COMPONENT_FAMILIES = new Set([
  'button',
  'checkbox',
  'dialog',
  'dropdown',
  'hover-card',
  'select',
  'switch',
  'tabs',
  'toggle',
]);
const BASE_FAMILIES = new Set([
  'async-region',
  'button',
  'checkbox',
  'dialog',
  'dropdown',
  'hover-card',
  'live-region',
  'scroll-area',
  'select',
  'separator',
  'switch',
  'tabs',
  'textarea',
  'toggle',
  'tooltip',
  'transition',
]);
const SHADCN_FAMILIES = new Set([
  'button',
  'dialog',
  'dropdown',
  'hover-card',
  'select',
  'scroll-area',
  'switch',
  'tabs',
  'toggle',
  'tooltip',
]);
const SHADCN_PROTO_FAMILIES = new Set([
  'button',
  'checkbox',
  'dialog',
  'input',
  'select',
  'separator',
  'switch',
  'tabs',
  'textarea',
  'toggle',
  'scroll-area',
  'label',
  'collapsible',
  'drawer',
  'toggle-group',
  'number-field',
  'message-scroller',
  'data-table',
]);
const BRUTALIST_FAMILIES = new Set([
  'badge',
  'button',
  'checkbox',
  'card',
  'dialog',
  'dropdown',
  'hover-card',
  'scroll-area',
  'select',
  'separator',
  'skeleton',
  'switch',
  'tabs',
  'textarea',
  'toggle',
  'tooltip',
]);

test('prototype packages expose side-effect-free family entry points', () => {
  assertFamilyExports(
    BASE_ROOT,
    BASE_FAMILIES,
    Object.fromEntries(
      [...BASE_FAMILIES].map((family) => [family, './src/' + family + '/index.ts'])
    )
  );
  assertFamilyExports(
    SHADCN_ROOT,
    new Set([...SHADCN_FAMILIES, ...SHADCN_PROTO_FAMILIES]),
    Object.fromEntries(
      [...SHADCN_PROTO_FAMILIES].map((family) => [family, './src/' + family + '/index.ts'])
    )
  );
  assertFamilyExports(BRUTALIST_ROOT, BRUTALIST_FAMILIES);
});

test('Brutalist Tooltip exports only the reviewed root and family subpath', () => {
  const manifest = JSON.parse(readFileSync(join(BRUTALIST_ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.exports['./tooltip'], {
    types: './dist/tooltip/index.d.ts',
    import: './dist/tooltip/index.js',
    default: './dist/tooltip/index.js',
  });
  assert.equal(
    Object.keys(manifest.exports).some(
      (key) => key.includes('/src') || key.startsWith('./tooltip/')
    ),
    false
  );
});

test('built Brutalist Tooltip root and subpath expose the exact four entries', async () => {
  const { pathToFileURL } = await import('node:url');
  const { execSync } = await import('node:child_process');
  // Always rebuild to validate current source, never stale dist artifacts.
  execSync('corepack pnpm@10.32.1 --filter @proto.ui/prototypes-brutalist build', {
    cwd: ROOT_DIR,
    stdio: 'pipe',
    timeout: 180_000,
  });
  const distRoot = join(BRUTALIST_ROOT, 'dist');
  const rootModule = await import(pathToFileURL(join(distRoot, 'index.js')).href);
  const tooltipModule = await import(pathToFileURL(join(distRoot, 'tooltip', 'index.js')).href);
  const expected = [
    'BrutalistTooltipGroup',
    'BrutalistTooltipRoot',
    'BrutalistTooltipTrigger',
    'BrutalistTooltipContent',
  ];
  for (const name of expected) {
    assert.ok(rootModule[name], `root barrel must export ${name}`);
    assert.ok(tooltipModule[name], `./tooltip subpath must export ${name}`);
  }
  // Root barrel may export other Brutalist families; assert the four Tooltip entries are present.
  for (const name of expected) {
    assert.ok(rootModule[name], `root barrel must export ${name}`);
  }
  const tooltipKeys = Object.keys(tooltipModule).filter((k) => k.startsWith('Brutalist'));
  assert.deepEqual(
    tooltipKeys.sort(),
    expected.sort(),
    './tooltip subpath must expose only the four Tooltip entries'
  );
});

test('Base component families do not import sibling component families', () => {
  for (const file of listTypeScriptFiles(join(BASE_ROOT, 'src'))) {
    const sourceFamily = relative(join(BASE_ROOT, 'src'), file).split(sep)[0];
    if (!BASE_COMPONENT_FAMILIES.has(sourceFamily)) continue;

    for (const specifier of readImportSpecifiers(file)) {
      const match = specifier.match(/^\.\.\/([^/]+)/);
      if (!match || !BASE_COMPONENT_FAMILIES.has(match[1])) continue;
      assert.equal(
        match[1],
        sourceFamily,
        `${relative(ROOT_DIR, file)} imports sibling Base family ${match[1]}`
      );
    }
  }
});

test('Shadcn families depend only on their corresponding Base family', () => {
  for (const file of listTypeScriptFiles(join(SHADCN_ROOT, 'src'))) {
    const sourceFamily = relative(join(SHADCN_ROOT, 'src'), file).split(sep)[0];
    if (!SHADCN_FAMILIES.has(sourceFamily)) continue;

    for (const specifier of readImportSpecifiers(file)) {
      assert.notEqual(
        specifier,
        '@proto.ui/prototypes-base',
        `${relative(ROOT_DIR, file)} imports the Base root barrel`
      );
      assert.ok(
        !specifier.startsWith('@proto.ui/prototypes-shadcn'),
        `${relative(ROOT_DIR, file)} imports another Shadcn module: ${specifier}`
      );
      if (!specifier.startsWith('@proto.ui/prototypes-base/')) continue;
      assert.equal(
        specifier,
        `@proto.ui/prototypes-base/${sourceFamily}`,
        `${relative(ROOT_DIR, file)} imports a non-corresponding Base family: ${specifier}`
      );
    }
  }
});

test('packed Button boundary allows its shared style-selection support but rejects sibling families and other prototype packages', async () => {
  const { default: config, isButtonFamilyModule } =
    await import('../consumer-smoke/react-vite/vite.button-boundary.mjs');

  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-base', path: 'button/index.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'button/button.proto.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'style-scope/context.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'style-scope/ids.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'style-scope/selection.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'style-scope/ids.js' }),
    true
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'dialog/index.js' }),
    false
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-shadcn', path: 'style-scope/root.proto.js' }),
    false
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-base', path: 'style-scope/context.js' }),
    false
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-brutalist', path: 'button/index.js' }),
    false
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-brutalist', path: 'select/index.js' }),
    false
  );
  assert.equal(
    isButtonFamilyModule({ packageName: 'prototypes-lucide', path: 'icons/chevron-down.js' }),
    false
  );

  const plugin = config.plugins.find((entry) => entry.name === 'proto-ui-button-family-boundary');
  assert.ok(plugin, 'button boundary plugin must be registered');
  const makeBundle = (ids) => ({
    'assets/index.js': {
      type: 'chunk',
      modules: Object.fromEntries(ids.map((id) => [id, {}])),
    },
  });
  const baseValid = [
    '/tmp/app/node_modules/@proto.ui/prototypes-base/dist/button/index.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-shadcn/dist/button/button.proto.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-shadcn/dist/style-scope/context.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-shadcn/dist/style-scope/ids.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-shadcn/dist/style-scope/selection.js',
  ];
  assert.doesNotThrow(() => plugin.generateBundle({}, makeBundle(baseValid)));

  for (const leaked of [
    '/tmp/app/node_modules/@proto.ui/prototypes-shadcn/dist/select/index.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-brutalist/dist/select/index.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-brutalist/dist/button/index.js',
    '/tmp/app/node_modules/@proto.ui/prototypes-lucide/dist/icons/chevron-down.js',
    'C:\\app\\node_modules\\@proto.ui\\prototypes-liquid-glass\\dist\\button\\index.js?v=1',
  ]) {
    assert.throws(
      () => plugin.generateBundle({}, makeBundle([...baseValid, leaked])),
      /Button family boundary included unrelated prototype modules/,
      `bundle must fail closed when ${leaked} leaks into button boundary`
    );
  }
});

test('packed Button bundle guard admits style IDs while retaining exact family exclusions', async () => {
  const { default: config } = await import('../consumer-smoke/react-vite/vite.button-boundary.mjs');
  const guard = config.plugins.find((plugin) => plugin.name === 'proto-ui-button-family-boundary');
  const moduleId = (packageName, path) =>
    `/consumer/node_modules/@proto.ui/${packageName}/dist/${path}`;
  const buttonModules = [
    ['prototypes-base', 'button/index.js'],
    ['prototypes-shadcn', 'button/button.proto.js'],
    ['prototypes-shadcn', 'style-scope/context.js'],
    ['prototypes-shadcn', 'style-scope/selection.js'],
    ['prototypes-shadcn', 'style-scope/ids.js'],
  ];
  const check = (modules) =>
    guard.generateBundle(
      {},
      {
        'button.js': {
          type: 'chunk',
          modules: Object.fromEntries(modules.map(([name, path]) => [moduleId(name, path), {}])),
        },
      }
    );

  // The installed Button consumes the shared ID leaf after #1862 extracted it
  // from context.js. Exercise the actual emitted-chunk guard, not only its predicate.
  assert.doesNotThrow(() => check(buttonModules));
  for (const unexpected of [
    ['prototypes-shadcn', 'dialog/index.js'],
    ['prototypes-shadcn', 'style-scope/root.proto.js'],
    ['prototypes-shadcn', 'style-scope/index.js'],
    ['prototypes-shadcn', 'style-scope/unreviewed.js'],
    ['prototypes-base', 'style-scope/ids.js'],
    ['prototypes-base', 'behaviors/command-substrate.js'],
  ]) {
    assert.throws(
      () => check([...buttonModules, unexpected]),
      /Button family boundary included unrelated prototype modules/
    );
  }
  for (const missing of ['prototypes-base', 'prototypes-shadcn']) {
    assert.throws(
      () => check(buttonModules.filter(([name]) => name !== missing)),
      new RegExp(`Button family boundary did not consume @proto.ui/${missing}`)
    );
  }
});

function assertFamilyExports(packageRoot, families, protoSources = {}) {
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.sideEffects, false, `${manifest.name} must declare sideEffects=false`);
  for (const family of families) {
    assert.deepEqual(manifest.exports[`./${family}`], {
      ...(Object.hasOwn(protoSources, family) ? { proto: protoSources[family] } : {}),
      types: `./dist/${family}/index.d.ts`,
      import: `./dist/${family}/index.js`,
      default: `./dist/${family}/index.js`,
    });
  }
}

function listTypeScriptFiles(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => join(entry.parentPath, entry.name));
}

function readImportSpecifiers(file) {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
}
