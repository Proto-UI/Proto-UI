import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
import { produceComponentIR } from '@proto.ui/compiler/producer';
import { lowerReference } from './reference/lower.mjs';
import {
  analyzeProtoFiles,
  analyzeProtoProgram,
  A11Y_RUNTIME_SOURCE_ROOT,
  ANATOMY_RUNTIME_SOURCE_ROOT,
  BASE_RUNTIME_SOURCE_ROOT,
  COLLECTION_RUNTIME_SOURCE_ROOT,
  CORE_RUNTIME_SOURCE_ROOT,
  createProtoProgram,
  EXPOSE_RUNTIME_SOURCE_ROOT,
  HOOKS_RUNTIME_SOURCE_ROOT,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
  PRELUDE_PATH,
  PROTO_TARGETS,
  STATE_RUNTIME_SOURCE_ROOT,
  TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT,
} from '../src/frontend.ts';
import { getAuthoringLookup, sourceBinding } from '../src/frontend/ast-utils.ts';

const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';

function fixture(t, files = { 'entry.ts': 'export const value = 1;' }) {
  const directory = mkdtempSync(path.join(tmpdir(), 'proto-frontend-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(directory, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return {
    directory,
    file: (name = 'entry.ts') => path.join(directory, name),
    analyze: (options = {}) =>
      analyzeProtoFiles({ rootNames: ['entry.ts'], currentDirectory: directory, ...options }),
  };
}

const errors = (result, rule) =>
  result.diagnostics.filter(
    (item) => item.category === 'source-invalid' && (!rule || item.ruleId === rule)
  );

test('canonical TypeScript paths compare Windows and POSIX separators symmetrically', () => {
  assert.equal(
    isCanonicalTsPath(
      'C:/repo/packages/core/src/index.ts',
      'C:\\repo\\packages\\core\\src\\index.ts'
    ),
    true
  );
  assert.equal(
    isCanonicalTsPath(
      'C:\\repo\\packages\\core\\src\\index.ts',
      'C:/repo/packages/core/src/index.ts'
    ),
    true
  );
});

test('Core, hooks, a11y, anatomy, base, collection, and expose runtime implementations are trusted while authored composite operations remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@core-task';
      import '@hooks-accessible';
      import '@a11y-create';
      import '@anatomy-error';
      import '@anatomy-impl';
      import '@base-runtime';
      import '@collection-runtime';
      import '@expose-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const taskSource = path.join(CORE_RUNTIME_SOURCE_ROOT, 'authoring-task.ts');
  const hookSource = path.join(HOOKS_RUNTIME_SOURCE_ROOT, 'as-accessible.ts');
  const a11ySource = path.join(A11Y_RUNTIME_SOURCE_ROOT, 'create.ts');
  const anatomyErrorSource = path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'error.ts');
  const anatomyImplSource = path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'impl.ts');
  const baseIndexSource = path.join(BASE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const collectionIndexSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'index.ts');
  const collectionCreateSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'create.ts');
  const collectionTypesSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'types.ts');
  const exposeIndexSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const exposeCreateSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'create.ts');
  const exposeErrorSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'error.ts');
  const exposeImplSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'impl.ts');
  const exposeKernelSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'kernel.ts');
  const exposeTypesSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'types.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@core-task': [taskSource],
        '@hooks-accessible': [hookSource],
        '@a11y-create': [a11ySource],
        '@anatomy-error': [anatomyErrorSource],
        '@anatomy-impl': [anatomyImplSource],
        '@base-runtime': [baseIndexSource],
        '@collection-runtime': [collectionIndexSource],
        '@expose-runtime': [exposeIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
        '@proto.ui/module-expose': [
          path.resolve(import.meta.dirname, '../../modules/expose/src/index.ts'),
        ],
        '@proto.ui/module-state': [
          path.resolve(import.meta.dirname, '../../modules/state/src/index.ts'),
        ],
        '@proto.ui/module-anatomy': [
          path.resolve(import.meta.dirname, '../../modules/anatomy/src/index.ts'),
        ],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === taskSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === hookSource));
  assert.equal(isTrustedRuntimeImplementationSource(taskSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(hookSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(a11ySource), true);
  assert.equal(isTrustedRuntimeImplementationSource(anatomyErrorSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(anatomyImplSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(baseIndexSource), true);
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionTypesSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeErrorSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeImplSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeKernelSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeTypesSource));
  assert.equal(isTrustedRuntimeImplementationSource(collectionIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(collectionCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(collectionTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeErrorSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeImplSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeKernelSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(CORE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(HOOKS_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(A11Y_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(ANATOMY_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(BASE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(COLLECTION_RUNTIME_SOURCE_ROOT), false);
  assert.equal(isTrustedRuntimeImplementationSource(EXPOSE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(CORE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(HOOKS_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(A11Y_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(
      path.join(ANATOMY_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')
    ),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(BASE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(
      path.join(COLLECTION_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')
    ),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(EXPOSE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(isTrustedRuntimeImplementationSource(f.file('helper.ts')), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(`${CORE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${HOOKS_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${A11Y_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${ANATOMY_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${BASE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${COLLECTION_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${EXPOSE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      [
        CORE_RUNTIME_SOURCE_ROOT,
        HOOKS_RUNTIME_SOURCE_ROOT,
        A11Y_RUNTIME_SOURCE_ROOT,
        ANATOMY_RUNTIME_SOURCE_ROOT,
        BASE_RUNTIME_SOURCE_ROOT,
        COLLECTION_RUNTIME_SOURCE_ROOT,
        EXPOSE_RUNTIME_SOURCE_ROOT,
      ].some((root) => item.location?.file.startsWith(`${root}${path.sep}`))
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('retargeting a runtime link to identical authored bytes changes trust only for new Programs', (t) => {
  const runtime = path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'error.ts');
  const f = fixture(t, { 'copy/error.ts': readFileSync(runtime) });
  const link = f.file('linked');
  const entry = path.join(link, 'error.ts');
  const load = () => createProtoProgram({ rootNames: [entry], currentDirectory: f.directory });
  symlinkSync(ANATOMY_RUNTIME_SOURCE_ROOT, link, directoryLink);
  const original = load();
  assert.equal(isTrustedRuntimeImplementationSource(entry), true);

  rmSync(link);
  symlinkSync(f.file('copy'), link, directoryLink);
  const replacement = load();
  assert.equal(isTrustedRuntimeImplementationSource(entry), false);
  assert.equal(isTrustedRuntimeImplementationSource(original.getSourceFile(entry)), true);
  assert.equal(isTrustedRuntimeImplementationSource(replacement.getSourceFile(entry)), false);

  // First analyze the original after the link has moved, so no cached result can mask a reread.
  const before = analyzeProtoProgram(original).sourceClosure;
  const after = analyzeProtoProgram(replacement).sourceClosure;
  assert.equal(
    before.files.find((file) => file.path === entry).sha256,
    after.files.find((file) => file.path === entry).sha256
  );
  assert.notEqual(before.digest, after.digest);
});

test('Anatomy runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@anatomy-error';
      import '@anatomy-impl';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const anatomyErrorSource = path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'error.ts');
  const anatomyImplSource = path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'impl.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@anatomy-error': [anatomyErrorSource],
        '@anatomy-impl': [anatomyImplSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
        '@proto.ui/module-expose': [
          path.resolve(import.meta.dirname, '../../modules/expose/src/index.ts'),
        ],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === anatomyErrorSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === anatomyImplSource));
  assert.equal(isTrustedRuntimeImplementationSource(anatomyErrorSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(anatomyImplSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(ANATOMY_RUNTIME_SOURCE_ROOT), false);
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${ANATOMY_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('Base runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@base-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const baseIndexSource = path.join(BASE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const baseModuleSource = path.join(BASE_RUNTIME_SOURCE_ROOT, 'module-base.ts');
  const baseVaultSource = path.join(BASE_RUNTIME_SOURCE_ROOT, 'caps-vault', 'vault.ts');
  const baseJsonSource = path.join(BASE_RUNTIME_SOURCE_ROOT, 'json-value.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@base-runtime': [baseIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === baseIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === baseModuleSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === baseVaultSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === baseJsonSource));
  assert.equal(isTrustedRuntimeImplementationSource(baseIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(baseModuleSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(baseVaultSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(baseJsonSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(BASE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(BASE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${BASE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${BASE_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('Collection runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@collection-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const collectionIndexSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'index.ts');
  const collectionCreateSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'create.ts');
  const collectionTypesSource = path.join(COLLECTION_RUNTIME_SOURCE_ROOT, 'types.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@collection-runtime': [collectionIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
        '@proto.ui/module-anatomy': [
          path.resolve(import.meta.dirname, '../../modules/anatomy/src/index.ts'),
        ],
        '@proto.ui/module-expose': [
          path.resolve(import.meta.dirname, '../../modules/expose/src/index.ts'),
        ],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === collectionTypesSource));
  assert.equal(isTrustedRuntimeImplementationSource(collectionIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(collectionCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(collectionTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(COLLECTION_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(
      path.join(COLLECTION_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')
    ),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${COLLECTION_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${COLLECTION_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('Expose runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@expose-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const exposeIndexSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const exposeCreateSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'create.ts');
  const exposeErrorSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'error.ts');
  const exposeImplSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'impl.ts');
  const exposeKernelSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'kernel.ts');
  const exposeTypesSource = path.join(EXPOSE_RUNTIME_SOURCE_ROOT, 'types.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@expose-runtime': [exposeIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeErrorSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeImplSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeKernelSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === exposeTypesSource));
  assert.equal(isTrustedRuntimeImplementationSource(exposeIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeErrorSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeImplSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeKernelSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(exposeTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(EXPOSE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(EXPOSE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${EXPOSE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(EXPOSE_RUNTIME_SOURCE_ROOT, '..', 'expose.ts')),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${EXPOSE_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('State runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@state-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const stateIndexSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const stateCreateSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'create.ts');
  const stateImplSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'impl.ts');
  const stateKernelSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'kernel.ts');
  const stateTypesSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'types.ts');
  const stateValidateSource = path.join(STATE_RUNTIME_SOURCE_ROOT, 'validate.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@state-runtime': [stateIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
        '@proto.ui/types': [path.resolve(import.meta.dirname, '../../types/src/index.ts')],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateImplSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateKernelSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateTypesSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === stateValidateSource));
  assert.equal(isTrustedRuntimeImplementationSource(stateIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(stateCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(stateImplSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(stateKernelSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(stateTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(stateValidateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(STATE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(path.dirname(STATE_RUNTIME_SOURCE_ROOT)),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(path.join(STATE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${STATE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${STATE_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('Table-structure runtime implementations are admitted while authored equivalents remain invalid', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      import '@table-structure-runtime';
      import { definePrototype } from '@proto.ui/core/authoring';
      const value = { count: 0 };
      value.count = 1;
      if (value === value) {}
      if (1) {}
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const tableStructureIndexSource = path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, 'index.ts');
  const tableStructureCreateSource = path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, 'create.ts');
  const tableStructureFamilySource = path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, 'family.ts');
  const tableStructureProjectionSource = path.join(
    TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT,
    'projection.ts'
  );
  const tableStructureTypesSource = path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, 'types.ts');
  const result = f.analyze({
    compilerOptions: {
      baseUrl: f.directory,
      paths: {
        '@table-structure-runtime': [tableStructureIndexSource],
        '@proto.ui/core': [path.resolve(import.meta.dirname, '../../core/src/index.ts')],
        '@proto.ui/module-a11y': [
          path.resolve(import.meta.dirname, '../../modules/a11y/src/index.ts'),
        ],
        '@proto.ui/module-anatomy': [
          path.resolve(import.meta.dirname, '../../modules/anatomy/src/index.ts'),
        ],
        '@proto.ui/module-base': [
          path.resolve(import.meta.dirname, '../../modules/base/src/index.ts'),
        ],
        '@proto.ui/module-expose': [
          path.resolve(import.meta.dirname, '../../modules/expose/src/index.ts'),
        ],
        '@proto.ui/module-state': [
          path.resolve(import.meta.dirname, '../../modules/state/src/index.ts'),
        ],
        '@proto.ui/types': [path.resolve(import.meta.dirname, '../../types/src/index.ts')],
      },
    },
  });
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  assert.ok(result.sourceClosure.files.some((file) => file.path === tableStructureIndexSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === tableStructureCreateSource));
  assert.ok(result.sourceClosure.files.some((file) => file.path === tableStructureFamilySource));
  assert.ok(
    result.sourceClosure.files.some((file) => file.path === tableStructureProjectionSource)
  );
  assert.ok(result.sourceClosure.files.some((file) => file.path === tableStructureTypesSource));
  assert.equal(isTrustedRuntimeImplementationSource(tableStructureIndexSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(tableStructureCreateSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(tableStructureFamilySource), true);
  assert.equal(isTrustedRuntimeImplementationSource(tableStructureProjectionSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(tableStructureTypesSource), true);
  assert.equal(isTrustedRuntimeImplementationSource(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT), false);
  assert.equal(
    isTrustedRuntimeImplementationSource(path.dirname(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT)),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(
      path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, '..', 'outside.ts')
    ),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(
      path.join(TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT, '..', 'table-structure.ts')
    ),
    false
  );
  assert.equal(
    isTrustedRuntimeImplementationSource(`${TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT}-adjacent.ts`),
    false
  );
  assert.deepEqual(
    errors(result).filter((item) =>
      item.location?.file.startsWith(`${TABLE_STRUCTURE_RUNTIME_SOURCE_ROOT}${path.sep}`)
    ),
    []
  );
  assert.deepEqual(
    errors(result)
      .filter((item) => item.location?.file === f.file())
      .map((item) => item.code)
      .sort(),
    ['PUI_BOOL_CONDITION', 'PUI_COMPOSITE_MUTATION', 'PUI_COMPOSITE_OPERATOR_EQUALITY']
  );
});

test('module sources stay in the closure without leaking runtime or global diagnostics', (t) => {
  const modules = path.resolve(import.meta.dirname, '../../modules');
  const src = path.join(modules, 'text-control/src');
  const index = path.join(src, 'index.ts');
  const f = fixture(t, {
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        paths: {
          '@proto.ui/module-text-control': [index],
          '@proto.ui/module-*': [path.join(modules, '*/src/index.ts')],
          '@proto.ui/core': [path.join(CORE_RUNTIME_SOURCE_ROOT, 'index.ts')],
          '@proto.ui/types': [path.resolve(import.meta.dirname, '../../types/src/index.ts')],
        },
      },
    }),
    'entry.ts': `
      import { declareTextControl } from '@proto.ui/module-text-control';
      import '@proto.ui/module-anatomy';
      import { definePrototype } from '@proto.ui/core/authoring';
      export const control = declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' });
      export default definePrototype({ name: 'owner', setup() {
        return view => view.el('div', {}, []);
      } });
    `,
  });
  const program = createProtoProgram({ rootNames: [f.file()], project: f.file('tsconfig.json') });
  const result = analyzeProtoProgram(program);
  assert.equal(result.sourceClosure.complete, true, JSON.stringify(result.sourceClosure.missing));
  for (const file of [
    index,
    path.join(src, 'impl.ts'),
    path.join(ANATOMY_RUNTIME_SOURCE_ROOT, 'impl.ts'),
  ]) {
    assert.ok(
      result.sourceClosure.files.some((item) => item.path === file),
      file
    );
    assert.equal(isTrustedRuntimeImplementationSource(file), true);
    assert.equal(isTrustedRuntimeImplementationSource(program.getSourceFile(file)), true);
  }
  assert.deepEqual(result.diagnostics, []);
  for (const file of [
    src,
    `${src}-adjacent.ts`,
    path.join(modules, 'text-control.ts'),
    path.join(modules, 'text-control/test/src/entry.ts'),
    path.join(modules, '../src/entry.ts'),
  ])
    assert.equal(isTrustedRuntimeImplementationSource(file), false, file);
});

test('an authored generator still reports a missing global alongside runtime imports', (t) => {
  const f = fixture(t, {
    'entry.ts': `import '@proto.ui/module-anatomy'; export function* values() { yield 1; }`,
  });
  const result = f.analyze({
    project: path.resolve(import.meta.dirname, '../../../tsconfig.json'),
  });
  assert.equal(result.sourceClosure.complete, true);
  assert.equal(result.analysisComplete, false);
  assert.ok(
    result.diagnostics.some(
      (item) => item.code === 'PUI_TYPESCRIPT_2318' && item.message.includes('IterableIterator')
    )
  );
});

test('authored iteration, array methods and Set still report their source locations', (t) => {
  const f = fixture(t, {
    'entry.ts': `import './modules/sample/src/helper';`,
    'modules/sample/src/helper.ts': `export const values = [1, 2];
      for (const value of values) {}
      values.slice(1);
      new Set(values);`,
  });
  const file = f.file('modules/sample/src/helper.ts');
  assert.equal(isTrustedRuntimeImplementationSource(file), false);
  const { diagnostics } = f.analyze();
  assert.deepEqual(
    diagnostics.map(({ code, location }) => [code, location?.file, location?.line]),
    [
      ['PUI_TYPESCRIPT_2488', file, 2],
      ['PUI_TYPESCRIPT_2339', file, 3],
      ['PUI_TYPESCRIPT_2583', file, 4],
    ]
  );
});

test('Base Tabs uses the production selection helper for controlled and pending inputs', (t) => {
  const file = path.resolve(import.meta.dirname, '../../prototypes/base/src/tabs/selection.ts');
  const f = fixture(t);
  const module = path.relative(f.directory, file).split(path.sep).join('/');
  writeFileSync(
    f.file(),
    `
    import { definePrototype } from '@proto.ui/core/authoring';
    import { matchesTab, resolveTabSelection } from ${JSON.stringify(module)};
    export default definePrototype({ name: 'tab-selection', setup(def) {
      const p = def.props.define({
        selected: { type: 'string', default: 'b' },
        controlled: { type: 'boolean', default: true },
        enabled: { type: 'boolean', default: false },
        first: { type: 'string', default: 'a' },
        pending: { type: 'string', default: '' },
      });
      const selection = def.derive('selection', read => resolveTabSelection(
        read.get(p.selected), read.get(p.controlled), read.get(p.enabled),
        read.get(p.first), read.get(p.pending)
      ));
      const matches = def.derive('matches', read =>
        matchesTab(read.get(p.selected), read.get(selection).preferredActive));
      def.expose.state('selection', selection);
      def.expose.state('matches', matches);
      return render => render.el('div', {}, [render.get(selection).value]);
    }});
  `
  );
  const program = createProtoProgram({ rootNames: [f.file()], currentDirectory: f.directory });
  const result = produceComponentIR(program, {
    fileName: f.file(),
    publicName: 'TabSelection',
    exportName: 'default',
  });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  const member = result.sourceClosure.files.find((source) => source.path === file);
  assert.equal(member?.sha256, createHash('sha256').update(readFileSync(file)).digest('hex'));
  const owner = lowerReference(result.component)();
  t.after(() => owner.dispose());
  const { controlled, selected, enabled, first, pending } = Object.fromEntries(
    result.component.props.map(({ name, id }) => [name, id])
  );
  const read = () => [
    owner.handle.selection.value,
    owner.handle.selection.preferredActive,
    owner.handle.matches,
  ];
  assert.deepEqual(read(), ['b', 'a', false]);
  owner.updateProps({ [controlled]: false });
  assert.deepEqual(read(), ['a', 'a', false]);
  owner.updateProps({ [controlled]: false, [selected]: 'a', [enabled]: true, [pending]: 'late' });
  assert.deepEqual(read(), ['late', 'late', false]);
  owner.updateProps({ [controlled]: true, [selected]: 'b', [enabled]: true, [pending]: '' });
  assert.deepEqual(read(), ['b', 'b', true]);
  owner.updateProps({ [selected]: '', [first]: '', [enabled]: false });
  assert.deepEqual(read(), ['', '', false]);
});

test('only the last bound setup owns persistent writes through reexports and shorthand', (t) => {
  const f = fixture(t, {
    'surface.ts': `export { definePrototype as make } from '@proto.ui/core/authoring';`,
    'entry.ts': `import * as surface from './surface';
      import type { Definition, Renderer } from '@proto.ui/core/authoring';
      const { make } = surface;
      function setup(d: Definition) {
        let value = 0;
        d.action('increment', () => { value++; });
        return (view: Renderer) => view.el('div');
      }
      const clean = { setup: () => (view: Renderer) => view.el('div') };
      const dirty = { setup };
      export default make({ name: 'owner', ...clean, ...dirty });`,
  });
  const changed = f.analyze();
  assert.deepEqual(
    errors(changed).map((d) => [d.code, d.location.line]),
    [['PUI_PERSISTENT_CAPTURE', 6]]
  );
  const ordinary = f.analyze({
    sourceOverrides: {
      [f.file('surface.ts')]: 'export function make(value: unknown) { return value; }',
    },
  });
  assert.equal(ordinary.sourceValid, true, JSON.stringify(ordinary.diagnostics));
  const original = readFileSync(f.file(), 'utf8');
  const clean = f.analyze({
    sourceOverrides: { [f.file()]: original.replace('...clean, ...dirty', '...dirty, ...clean') },
  });
  assert.equal(clean.sourceValid, true, JSON.stringify(clean.diagnostics));
});

test('a typed derivation and an overload use their concrete bodies across module aliases', (t) => {
  const f = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      import { compute } from './barrel';
      export default definePrototype({ name: 'owner', setup(def) {
        def.derive('value', compute);
        return view => view.el('span');
      } });`,
    'barrel.ts': `export { selected as compute } from './helper';`,
    'helper.ts': `import type { ActionContext } from '@proto.ui/core/authoring';
      declare const run: ActionContext;
      function helper(): number;
      function helper() { return run.now(); }
      const handlers: { read(): number } = { read: helper };
      export const selected: () => number = () => handlers.read();`,
  });
  const result = f.analyze();
  assert.deepEqual(
    errors(result).map((d) => [d.code, path.basename(d.location.file), d.location.line]),
    [['PUI_PURE_DERIVATION', 'helper.ts', 4]]
  );
  const helper = f.file('helper.ts');
  const pure = f.analyze({
    sourceOverrides: { [helper]: readFileSync(helper, 'utf8').replace('run.now()', '7') },
  });
  assert.equal(pure.sourceValid, true, JSON.stringify(pure.diagnostics));
});

test('real cross-file aliases and reexports bind a transitive helper and invalidate its digest', (t) => {
  const f = fixture(t, {
    'entry.ts': 'import { flag as predicate } from "./public.ts"; if (predicate) {}',
    'public.ts': 'export { ready as flag } from "./helper.ts";',
    'helper.ts': 'export const ready: boolean = true;',
  });
  const first = f.analyze();
  assert.deepEqual(errors(first), []);
  assert.equal(first.sourceClosure.complete, true);
  assert.deepEqual(
    first.sourceClosure.files
      .filter((item) => item.role === 'source')
      .map((item) => path.basename(item.path))
      .sort(),
    ['entry.ts', 'helper.ts', 'public.ts']
  );
  const second = f.analyze({
    sourceOverrides: { [f.file('helper.ts')]: 'export const ready: number = 1;' },
  });
  const diagnostic = errors(second, 'proto/explicit-bool-condition')[0];
  assert.ok(diagnostic);
  assert.equal(diagnostic.location.file, f.file());
  assert.ok(diagnostic.relatedLocations.some((item) => item.file === f.file('helper.ts')));
  assert.notEqual(first.sourceClosure.digest, second.sourceClosure.digest);
  assert.equal(
    first.sourceClosure.files.find((item) => item.path === f.file()).sha256,
    second.sourceClosure.files.find((item) => item.path === f.file()).sha256
  );
  assert.equal(second.sourceValid, false);
});

test('TypeScript paths resolution checks the actual imported helper', (t) => {
  const f = fixture(t, {
    'entry.ts': 'import { predicate } from "@values/check"; if (predicate) {}',
    'shared/check.ts': 'export const predicate = 7;',
  });
  const result = f.analyze({ compilerOptions: { paths: { '@values/*': ['shared/*'] } } });
  assert.equal(result.sourceClosure.complete, true);
  assert.equal(errors(result, 'proto/explicit-bool-condition').length, 1);
  assert.equal(
    result.sourceClosure.resolutions.find((item) => item.specifier === '@values/check')
      .resolvedPath,
    f.file('shared/check.ts')
  );
});

test('the same package name binds to the nearest declaration in each importer directory', (t) => {
  const source = 'import { flag } from "choice"; if (flag) {}';
  const declaration = 'node_modules/choice/index.d.ts';
  const f = fixture(t, {
    'entry.ts': source,
    'nested/entry.ts': source,
    [declaration]: 'export declare const flag: boolean;',
    [`nested/${declaration}`]: 'export declare const flag: number;',
  });
  const options = { rootNames: ['entry.ts', 'nested/entry.ts'] };
  const result = f.analyze(options);
  assert.equal(result.sourceClosure.complete, true);
  const resolutions = result.sourceClosure.resolutions.filter(
    (edge) => edge.specifier === 'choice'
  );
  assert.deepEqual(
    new Map(resolutions.map(({ from, resolvedPath }) => [from, resolvedPath])),
    new Map([
      [f.file(), f.file(declaration)],
      [f.file('nested/entry.ts'), f.file(`nested/${declaration}`)],
    ])
  );
  assert.deepEqual(
    errors(result, 'proto/explicit-bool-condition').map((d) => d.location.file),
    [f.file('nested/entry.ts')]
  );
});

test('NodeNext resolves each import/require use and retains its mode even for the same target file', (t) => {
  const f = fixture(t, {
    'entry.mts': `
      import { flag } from 'chooser';
      import required = require('chooser');
      import { shared } from 'shared-choice';
      import sharedRequired = require('shared-choice');
      if (flag) {}
      const count: number = required.flag;
      const same: boolean = shared && sharedRequired.shared;
    `,
    'node_modules/chooser/package.json': JSON.stringify({
      name: 'chooser',
      type: 'module',
      exports: { import: './import.d.mts', require: './require.d.cts' },
    }),
    'node_modules/chooser/import.d.mts': 'export declare const flag: boolean;',
    'node_modules/chooser/require.d.cts': 'export declare const flag: number;',
    'node_modules/shared-choice/package.json': JSON.stringify({
      name: 'shared-choice',
      exports: { import: './shared.d.ts', require: './shared.d.ts' },
    }),
    'node_modules/shared-choice/shared.d.ts': 'export declare const shared: boolean;',
  });
  const result = f.analyze({
    rootNames: ['entry.mts'],
    compilerOptions: {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    },
  });
  assert.deepEqual(errors(result), []);
  assert.equal(result.sourceClosure.complete, true);
  const choices = result.sourceClosure.resolutions.filter((item) => item.specifier === 'chooser');
  assert.deepEqual(
    choices.map((item) => [item.resolutionMode, path.basename(item.resolvedPath)]).sort(),
    [
      ['import', 'import.d.mts'],
      ['require', 'require.d.cts'],
    ]
  );
  const shared = result.sourceClosure.resolutions.filter(
    (item) => item.specifier === 'shared-choice'
  );
  assert.equal(new Set(shared.map((item) => item.resolvedPath)).size, 1);
  assert.deepEqual(shared.map((item) => item.resolutionMode).sort(), ['import', 'require']);
});

test('setup uses the checked import and require branches of one package', (t) => {
  const project = fixture(t, {
    'entry.mts': `
      import { definePrototype } from '@proto.ui/core/authoring';
      import type { Label } from 'chooser' with { 'resolution-mode': 'require' };
      import { label } from 'chooser';
      import required = require('chooser');
      const fromImport: Label = label;
      const fromRequire: Label = required.label;
      export default definePrototype({ name: 'entry', setup(def) {
        def.expose.event<string>(fromImport);
        def.expose.event<string>(fromRequire);
        return view => view.el('div');
      } });`,
    'node_modules/chooser/package.json': JSON.stringify({
      name: 'chooser',
      exports: { import: './import.mts', require: './require.cts' },
    }),
    'node_modules/chooser/import.mts': "export const label = 'imported';",
    'node_modules/chooser/require.cts':
      "export type Label = string; export const label = 'required';",
  });
  const fileName = project.file('entry.mts');
  const program = createProtoProgram({
    rootNames: [fileName],
    currentDirectory: project.directory,
    compilerOptions: {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
    },
  });
  const result = produceComponentIR(program, { fileName, publicName: 'Chooser' });
  assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
  assert.deepEqual(
    result.component.signals.map((signal) => signal.name),
    ['imported', 'required']
  );
});

test('analysis never imports or executes a top-level author module', (t) => {
  const key = '__proto_author_execution_probe__';
  delete globalThis[key];
  const f = fixture(t, {
    'entry.ts': `globalThis.${key} = true; throw new Error('MUST NOT EXECUTE'); export {};`,
  });
  const result = f.analyze();
  assert.equal(globalThis[key], undefined);
  assert.equal(result.analysisComplete, false);
  assert.ok(result.diagnostics.some((item) => item.category === 'compiler-missing'));
});

test('boolean checks cover control flow, negation and the short-circuit predicate', (t) => {
  const f = fixture(t, {
    'entry.ts': `
    if (1) {}
    while (0) {}
    do {} while (NaN);
    for (; 2;) {}
    const choice = 3 ? true : false;
    const inverse = !4;
    const guarded = 5 && true;
    const fallback = 6 || false;
  `,
  });
  const result = f.analyze();
  assert.equal(errors(result, 'proto/explicit-bool-condition').length, 8);
  for (const diagnostic of errors(result, 'proto/explicit-bool-condition')) {
    assert.deepEqual(diagnostic.criterion, ['C-COMPILER-FOUNDATION-0001-VALUES']);
    assert.ok(diagnostic.location.length > 0);
    assert.match(diagnostic.message, /explicit predicate/);
  }
});

test('boolean flags and numeric comparisons including NaN do not require a truthiness rewrite', (t) => {
  const f = fixture(t, {
    'entry.ts': `
    declare const flag: boolean;
    declare const n: number;
    if (flag) {} if (n > 0) {} if (n == n) {} if (NaN == NaN) {}
    const bool = !flag;
    const logical = flag && !flag;
    const conditionalValue = flag && 'kept';
  `,
  });
  const before = readFileSync(f.file(), 'utf8');
  const result = f.analyze();
  assert.deepEqual(errors(result, 'proto/explicit-bool-condition'), []);
  assert.deepEqual(errors(result, 'proto/no-implicit-coercion'), []);
  assert.equal(readFileSync(f.file(), 'utf8'), before);
  assert.equal(result.sourceValid, null);
});

test('number arithmetic and same-domain equality are distinct from implicit conversion', (t) => {
  const f = fixture(t, {
    'entry.ts': `
    declare const n: number; declare const text: string;
    const a = n + 1; const b = text + 'x'; const c = n == n;
    const mixed = n + text;
    const subtract = text - n;
    const unary = +text;
  `,
  });
  const result = f.analyze();
  const coercions = errors(result, 'proto/no-implicit-coercion');
  assert.equal(coercions.length, 3);
  assert.ok(coercions.some((item) => /number and string/.test(item.message)));
  assert.equal(result.sourceValid, false);
});

test('bitwise and shift operators check both operand domains, including compound assignments', (t) => {
  const ops = ['&', '|', '^', '<<', '>>', '>>>'];
  const invalid = [
    '~flag',
    ...ops.flatMap((op) => [`flag ${op} n`, `n ${op} text`, `flag ${op}= n`, `n ${op}= text`]),
  ];
  const unknown = ['~x', ...ops.flatMap((op) => [`x ${op} n`, `n ${op}= x`])];
  const valid = ['~n', ...ops.flatMap((op) => [`n ${op} 1`, `n ${op}= 1`])];
  const f = fixture(t, {
    'entry.ts': [
      'declare let n: number, flag: boolean, text: string, x: any',
      ...invalid,
      ...unknown,
      ...valid,
    ].join(';\n'),
  });
  const result = f.analyze();
  assert.deepEqual(
    errors(result, 'proto/no-implicit-coercion').map((item) => item.location.line),
    invalid.map((_, i) => i + 2)
  );
  assert.deepEqual(
    result.diagnostics
      .filter((item) => item.capabilityKey === 'frontend/numeric-operand-domain')
      .map((item) => item.location.line),
    unknown.map((_, i) => i + 2 + invalid.length)
  );
});

test('== and != are admitted only where both operands have one common scalar type', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      declare const n: number; declare const text: string; declare const flag: boolean;
      declare const a: string | number; declare const b: string | number;
      export const sameNumber = n == n;
      export const differentText = text != 'x';
      export const sameFlag = flag == true;
      export const overlapping = a == b;
      export const mixed = a != n;
      export const absent = text == null;
    `,
  });
  const result = f.analyze();
  const coercions = errors(result, 'proto/no-implicit-coercion');
  assert.deepEqual(
    coercions.map((item) => item.location.line),
    [7, 8, 9]
  );
  for (const diagnostic of coercions) {
    assert.equal(diagnostic.code, 'PUI_IMPLICIT_COERCION');
    assert.deepEqual(diagnostic.criterion, [
      'C-COMPILER-FOUNDATION-0001-VALUES',
      'C-COMPILER-FOUNDATION-0001-EQUALITY',
    ]);
    assert.match(diagnostic.message, /one common scalar type/);
  }
  assert.equal(result.sourceValid, false);
});

test('a nullable scalar compares strictly with null and with its own scalar alone', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      declare const n: number | null;
      declare const other: number | null;
      declare const wide: string | number | null;
      declare const late: number | undefined;
      export const placed = [n === null, n !== null, n === 1, n === other];
      export const open = [
        wide === n,
        late === null,
      ];
    `,
  });
  const lines = f
    .analyze()
    .diagnostics.filter((item) => item.capabilityKey === 'frontend/equality-domain-compatibility')
    .map((item) => item.location.line);
  assert.deepEqual(lines, [8, 9]);
});

test('strict equality across scalar types is defined and awaits lowering instead of being rejected', (t) => {
  const f = fixture(t, {
    'entry.ts':
      'declare const a: string | number; declare const b: string | number; export const same = a === b;',
  });
  const result = f.analyze();
  assert.deepEqual(errors(result, 'proto/no-implicit-coercion'), []);
  assert.ok(
    result.diagnostics.some(
      (item) => item.capabilityKey === 'frontend/equality-domain-compatibility'
    )
  );
  assert.equal(result.sourceValid, null);
});

test('union arithmetic and comparisons remain correlation analysis debt, not invented coercion errors', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      export function duplicate(x: number | string) { return x + x; }
      export function numeric(x: number | string) { return x - 1; }
      export function compare(x: number | string, y: number | string) { return x < y; }
    `,
  });
  const result = f.analyze();
  assert.deepEqual(errors(result), []);
  for (const capabilityKey of [
    'frontend/addition-domains',
    'frontend/numeric-operand-domain',
    'frontend/comparison-domains',
  ]) {
    assert.ok(result.diagnostics.some((item) => item.capabilityKey === capabilityKey));
  }
  assert.equal(result.sourceValid, null);
});

test('text checks resolve the actual String receiver without matching unrelated length or charAt fields', (t) => {
  const f = fixture(t, {
    'entry.ts': `
    const record = { length: 3, charAt(index: number) { return index; } };
    const length = record.length; const number = record.charAt(0);
    const values = [1, 2]; const size = values.length;
    declare const text: string;
    const units = text.length;
    const broken = text.charAt(0);
    const keys = [text[0], text['length'], text['charAt']];
  `,
  });
  const result = f.analyze();
  const textErrors = errors(result, 'proto/text-api');
  assert.equal(textErrors.length, 5);
  assert.ok(textErrors.every((item) => item.location.line >= 6));
  assert.equal(errors(result).filter((item) => item.code.startsWith('PUI_TYPESCRIPT')).length, 0);
});

test('explicit scalar operations stay implementation work instead of an invented text ban', (t) => {
  const f = fixture(t, {
    'entry.ts':
      'declare function scalars(text: string): readonly number[]; for (const scalar of scalars("A🙂")) { const same = scalar == scalar; }',
  });
  const result = f.analyze();
  assert.deepEqual(errors(result, 'proto/text-api'), []);
  assert.equal(result.analysisComplete, false);
  assert.equal(result.sourceValid, null);
});

test('undeclared text methods are not rejected solely by spelling when their semantic effect is unproved', (t) => {
  const f = fixture(t, {
    'entry.ts': `
      declare const text: string;
      text.split(','); text.slice(0, 1); text.substr(0, 1); text.substring(0, 1); text.charCodeAt(0);
    `,
  });
  const result = f.analyze();
  assert.deepEqual(errors(result), []);
  assert.equal(result.sourceValid, null);
  assert.ok(result.diagnostics.filter((item) => item.code === 'PUI_TYPESCRIPT_2339').length >= 5);
});

test('well-formed Unicode literal checks distinguish scalar pairs from lone surrogates', (t) => {
  const f = fixture(t, {
    'entry.ts': String.raw`
    const badHigh = '\uD800';
    const badLow = '\uDC00';
    const scalar = '\uD83D\uDE42';
    const actual = 'A🙂';
  `,
  });
  const result = f.analyze();
  assert.equal(errors(result).filter((item) => item.code === 'PUI_UNICODE_LITERAL').length, 2);
});

test('setup links retain key and value types without admitting arbitrary Map methods', (t) => {
  const source = `
    const links = new Map<string, boolean>();
    links.set('open', true);
    const visible = links.has('open') && Object.is(links.get('open'), Boolean(1));
  `;
  assert.deepEqual(fixture(t, { 'entry.ts': source }).analyze().diagnostics, []);
  const invalid = fixture(t, {
    'entry.ts': `${source} links.set('open', 1); links.get(1); links.clear();`,
  }).analyze();
  assert.equal(errors(invalid).filter((item) => item.code === 'PUI_TYPESCRIPT_2345').length, 2);
  assert.ok(invalid.diagnostics.some((item) => item.code === 'PUI_TYPESCRIPT_2339'));
});

test('anatomy relation maps infer role names and preserve the projected type', (t) => {
  const source = `
    const roles = ['item', 'all'] as const;
    const children = roles.map((child) => ({ kind: 'contains' as const, child }));
    const names: string[] = children.map((relation) => relation.child);
  `;
  assert.deepEqual(fixture(t, { 'entry.ts': source }).analyze().diagnostics, []);
  const invalid = fixture(t, {
    'entry.ts': `${source} const missing: 'missing' = children[0].child;`,
  }).analyze();
  assert.ok(errors(invalid).some((item) => item.code === 'PUI_TYPESCRIPT_2322'));
});

test('public type projections keep their selected keys and readonly modifiers', (t) => {
  const source = `
    type State = { value: string; pending?: boolean; internal: number };
    type Public = Readonly<Pick<State, 'value' | 'pending'>>;
    const state: Public = { value: 'ready' };
  `;
  assert.deepEqual(fixture(t, { 'entry.ts': source }).analyze().diagnostics, []);
  const invalid = fixture(t, {
    'entry.ts': `${source} state.value = 'other'; state.internal;`,
  }).analyze();
  assert.ok(invalid.diagnostics.some((item) => item.code === 'PUI_TYPESCRIPT_2540'));
  assert.ok(errors(invalid).some((item) => item.code === 'PUI_TYPESCRIPT_2339'));
});

test('ReturnType preserves the inferred result of a setup function', (t) => {
  const result = fixture(t, {
    'entry.ts': `
      function setup(input: string) { return { label: input }; }
      declare const result: ReturnType<typeof setup>;
      const label: string = result.label;
      const mistake: number = result.label;
    `,
  }).analyze();
  assert.deepEqual(
    result.diagnostics.map((item) => item.code),
    ['PUI_TYPESCRIPT_2322']
  );
});

test('known user type violations are errors; absent authoring APIs and prelude members are capability debt', (t) => {
  const broken = fixture(t, {
    'entry.ts': 'const name: string = 1; const record = { value: 1 }; record.misspelled;',
  }).analyze();
  assert.equal(broken.sourceValid, false);
  assert.ok(errors(broken).some((item) => item.code === 'PUI_TYPESCRIPT_2322'));
  assert.ok(errors(broken).some((item) => item.code === 'PUI_TYPESCRIPT_2339'));
  const author = fixture(t, {
    'entry.ts': `
    import { definePrototype } from '@proto.ui/core/authoring';
    export const sample = definePrototype({ setup(def) { return def.derive('label', read => read.get('name')); } });
    declare const text: string; text.someFutureScalarOperation();
  `,
  });
  const bound = author.analyze();
  assert.equal(bound.sourceClosure.complete, true);
  assert.equal(bound.sourceValid, false);
  assert.ok(errors(bound).some((item) => item.code === 'PUI_TYPESCRIPT_2322'));
  const absent = author.analyze({
    compilerOptions: { paths: { '@proto.ui/core/authoring': ['./unavailable.d.ts'] } },
  });
  assert.deepEqual(errors(absent), []);
  assert.equal(absent.sourceValid, null);
  assert.equal(absent.sourceClosure.complete, false);
});

for (const type of [
  'number[]',
  'readonly number[]',
  '[number, number]',
  'readonly [number, number]',
  'readonly number[] | readonly string[]',
  'readonly [number] | readonly [number, number]',
  'readonly number[] | readonly [number]',
]) {
  test(`array and tuple prelude members remain capability debt: ${type}`, (t) => {
    const result = fixture(t, {
      'entry.ts': `declare const values: ${type}; values.slice(0, 1);`,
    }).analyze();
    const diagnostics = result.diagnostics.filter((item) => item.code === 'PUI_TYPESCRIPT_2339');
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].category, 'compiler-missing');
    assert.equal(diagnostics[0].ruleId, 'proto/typescript-capability');
    assert.equal(diagnostics[0].severity, 'info');
    assert.deepEqual(errors(result), []);
    assert.equal(result.sourceValid, null);
    assert.equal(result.analysisComplete, false);
  });
}

for (const type of [
  'readonly number[] | { readonly known: number }',
  '{ readonly left: number } | { readonly right: number }',
]) {
  test(`union record member typos remain source-invalid: ${type}`, (t) => {
    const result = fixture(t, {
      'entry.ts': `declare const values: ${type}; values.slice(0, 1);`,
    }).analyze();
    const diagnostics = errors(result);
    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].code, 'PUI_TYPESCRIPT_2339');
    assert.equal(diagnostics[0].ruleId, 'proto/typescript-type');
    assert.equal(result.sourceValid, false);
  });
}

test('declared record member typos remain source-invalid with and without a spelling suggestion', (t) => {
  const result = fixture(t, {
    'entry.ts': `
      declare const value: { known: number };
      const present: number = value.known;
      value.typo;
      value.knwon;
    `,
  }).analyze();
  assert.deepEqual(
    errors(result)
      .map((item) => item.code)
      .sort(),
    ['PUI_TYPESCRIPT_2339', 'PUI_TYPESCRIPT_2551']
  );
  assert.ok(errors(result).every((item) => item.ruleId === 'proto/typescript-type'));
  assert.equal(result.sourceValid, false);
});

test('complete frontend analysis reports analysisComplete: true and all six targets including flutter', (t) => {
  const result = fixture(t).analyze({ target: 'flutter' });
  assert.equal(result.analysisComplete, true);
  assert.equal(result.sourceValid, true);
  assert.equal(result.selectedTarget, 'flutter');
  assert.deepEqual(Object.keys(result.targets), [...PROTO_TARGETS]);
  assert.ok(PROTO_TARGETS.includes('flutter'));
  assert.ok(Object.values(result.targets).every((target) => target.compilable === true));
  const impure = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({ name: 'bad', setup(def) {
        const s = def.state.define<number>('s', { initialize: () => 0 });
        def.derive('d', (r: any) => { r.set(s, 1); return 1; });
        return (v) => v.el('span', {}, ['x']);
      } });`,
  }).analyze();
  assert.ok(
    impure.diagnostics.some(
      (d) => d.ruleId === 'proto/pure-derivation' && d.category === 'source-invalid'
    )
  );
  const capCast = fixture(t, {
    'entry.ts': `import type { StateHandle } from '@proto.ui/core/authoring';
      const fake = ({} as unknown) as StateHandle<number>;
      export { fake };`,
  }).analyze();
  assert.ok(
    capCast.diagnostics.some(
      (d) => d.ruleId === 'proto/no-capability-assertion' && d.category === 'source-invalid'
    )
  );
});

test('missing transitive source and missing roots cannot yield a complete closure', (t) => {
  const f = fixture(t, { 'entry.ts': 'import { value } from "./missing.ts"; export { value };' });
  const result = f.analyze();
  assert.equal(result.sourceClosure.complete, false);
  assert.ok(result.sourceClosure.missing.some((item) => item.specifier === './missing.ts'));
  assert.equal(result.sourceValid, null);
  const unavailable = f.analyze({ rootNames: ['absent.ts'] });
  assert.equal(unavailable.sourceClosure.complete, false);
  assert.ok(unavailable.sourceClosure.missing.some((item) => item.path === f.file('absent.ts')));
});

test('finding an author error before an unavailable dependency retains false/incomplete', (t) => {
  const f = fixture(t, { 'entry.ts': 'import "./absent.ts"; if (7) {}' });
  const result = f.analyze();
  assert.equal(result.sourceValid, false);
  assert.equal(result.analysisComplete, false);
  assert.equal(result.sourceClosure.complete, false);
});

test('client options cannot inject ambient Node or DOM declarations', (t) => {
  const f = fixture(t, { 'entry.ts': 'document.body; process.exit(0); export {};' });
  const program = createProtoProgram({
    rootNames: [f.file()],
    currentDirectory: f.directory,
    compilerOptions: {
      noLib: false,
      types: ['node'],
      lib: ['lib.dom.d.ts'],
      typeRoots: ['/ambient/types'],
    },
  });
  assert.equal(program.getCompilerOptions().noLib, true);
  assert.deepEqual(program.getCompilerOptions().types, []);
  assert.deepEqual(program.getCompilerOptions().typeRoots, []);
  assert.equal(program.getCompilerOptions().lib, undefined);
  assert.deepEqual(
    program
      .getSourceFiles()
      .map((file) => file.fileName)
      .sort(),
    [PRELUDE_PATH, f.file()].sort()
  );
  const result = analyzeProtoProgram(program);
  assert.deepEqual(errors(result), []);
  assert.ok(result.diagnostics.some((item) => /Cannot find name 'document'/.test(item.message)));
});

test('individual strict flags cannot weaken the controlled checking semantics', (t) => {
  const f = fixture(t, {
    'entry.ts':
      'declare const maybe: boolean | null; if (maybe) {} function forward(value) { return value; }',
  });
  const flags = [
    'strictNullChecks',
    'noImplicitAny',
    'noImplicitThis',
    'strictFunctionTypes',
    'strictBindCallApply',
    'strictPropertyInitialization',
    'strictBuiltinIteratorReturn',
    'alwaysStrict',
    'useUnknownInCatchVariables',
  ];
  const program = createProtoProgram({
    rootNames: [f.file()],
    currentDirectory: f.directory,
    compilerOptions: Object.fromEntries(flags.map((flag) => [flag, false])),
  });
  for (const flag of flags) assert.equal(program.getCompilerOptions()[flag], true, flag);
  const result = analyzeProtoProgram(program);
  assert.equal(errors(result, 'proto/explicit-bool-condition').length, 1);
  assert.ok(result.diagnostics.some((item) => item.code === 'PUI_TYPESCRIPT_7006'));
});

test('noCheck cannot suppress the controlled frontend type diagnostics', (t) => {
  const f = fixture(t, { 'entry.ts': 'export const label: string = 1;' });
  const program = createProtoProgram({
    rootNames: [f.file()],
    currentDirectory: f.directory,
    compilerOptions: { noCheck: true },
  });
  assert.equal(program.getCompilerOptions().noCheck, false);
  const result = analyzeProtoProgram(program);
  assert.equal(result.sourceValid, false);
  assert.ok(errors(result).some((item) => item.code === 'PUI_TYPESCRIPT_2322'));
  assert.equal(result.sourceClosure.compilerOptions.noCheck, false);
});

test('explicit ambient reference directives remain unresolved and do not import declarations', (t) => {
  const f = fixture(t, { 'entry.ts': '/// <reference types="node" />\nprocess.exit(0);' });
  const result = f.analyze();
  assert.equal(result.sourceClosure.complete, false);
  assert.ok(result.sourceClosure.missing.some((item) => item.specifier === 'node'));
  assert.ok(result.sourceClosure.files.every((item) => !item.path.includes('@types/node')));
});

test('reference paths and lib directives cannot bypass the controlled environment or hide missing dependencies', (t) => {
  const ambient = path.join(
    path.dirname(ts.getDefaultLibFilePath({ target: ts.ScriptTarget.ESNext })),
    'lib.dom.d.ts'
  );
  const f = fixture(t, {
    'entry.ts': `/// <reference path="${ambient}" />\n/// <reference path="./absent.d.ts" />\n/// <reference lib="dom" />\ndocument.body;`,
  });
  const result = f.analyze();
  assert.equal(result.sourceClosure.complete, false);
  assert.ok(result.sourceClosure.missing.some((item) => item.path === f.file('absent.d.ts')));
  assert.ok(result.sourceClosure.missing.some((item) => item.specifier === 'dom'));
  assert.ok(result.sourceClosure.files.every((item) => item.path !== ambient));
  assert.equal(result.sourceValid, null);
});

test('a Program snapshots nested resolution options instead of accepting later client mutation', (t) => {
  const f = fixture(t, {
    'entry.ts': 'import { value } from "@helper"; export { value };',
    'good.ts': 'export const value = true;',
    'other.ts': 'export const value = 1;',
  });
  const paths = { '@helper': ['good.ts'] };
  const program = createProtoProgram({
    rootNames: [f.file()],
    currentDirectory: f.directory,
    compilerOptions: { paths },
  });
  const before = analyzeProtoProgram(program);
  paths['@helper'][0] = 'other.ts';
  const after = analyzeProtoProgram(program);
  assert.equal(after.sourceClosure.digest, before.sourceClosure.digest);
  assert.equal(
    after.sourceClosure.resolutions.find((entry) => entry.specifier === '@helper').resolvedPath,
    f.file('good.ts')
  );
});

test('source hashes bind original bytes and identical disk/editor snapshots share the semantic digest', (t) => {
  const source = 'export const value = "A🙂";\r\n';
  const f = fixture(t, { 'entry.ts': source });
  const disk = f.analyze();
  const hash = createHash('sha256').update(readFileSync(f.file())).digest('hex');
  assert.equal(disk.sourceClosure.files.find((item) => item.path === f.file()).sha256, hash);
  const editor = f.analyze({ sourceOverrides: { [f.file()]: source } });
  assert.equal(editor.sourceClosure.digest, disk.sourceClosure.digest);
  const changed = f.analyze({ sourceOverrides: { [f.file()]: source.replace('\r\n', '\n') } });
  assert.notEqual(changed.sourceClosure.digest, disk.sourceClosure.digest);
  assert.equal(changed.sourceClosure.configurationHash, disk.sourceClosure.configurationHash);
  const react = f.analyze({ target: 'react' });
  const gpui = f.analyze({ target: 'gpui' });
  assert.equal(react.sourceClosure.digest, gpui.sourceClosure.digest);
  assert.notEqual(react.analysisConfigurationHash, gpui.analysisConfigurationHash);
});

test('linked package edits follow the resolved declaration while preserving lexical probes', (t) => {
  const original = 'export declare const flag: boolean;';
  const edited = 'export declare const flag: number;';
  const f = fixture(t, {
    'entry.ts': 'import { flag } from "choice"; if (flag) {}',
    'vendor/choice/package.json': JSON.stringify({ name: 'choice', types: './index.d.ts' }),
    'vendor/choice/index.d.ts': original,
  });
  mkdirSync(f.file('node_modules'));
  symlinkSync(f.file('vendor/choice'), f.file('node_modules/choice'), directoryLink);
  const link = f.file('node_modules/choice/index.d.ts');
  const target = f.file('vendor/choice/index.d.ts');
  const disk = f.analyze();
  assert.deepEqual(errors(disk), []);
  const linked = f.analyze({ sourceOverrides: { [link]: edited } });
  const direct = f.analyze({ sourceOverrides: { [target]: edited } });
  assert.equal(errors(linked, 'proto/explicit-bool-condition').length, 1);
  assert.ok(
    linked.sourceClosure.resolutionProbes.some(
      (probe) => probe.kind === 'file' && probe.path === link && probe.exists
    )
  );
  assert.notEqual(linked.sourceClosure.digest, disk.sourceClosure.digest);
  assert.equal(linked.sourceClosure.digest, direct.sourceClosure.digest);
  assert.throws(
    () => f.analyze({ sourceOverrides: { [target]: original, [link]: edited } }),
    /Conflicting sourceOverrides/
  );
  assert.equal(f.analyze().sourceClosure.digest, disk.sourceClosure.digest);
});

test('a physical editor override stays with its target when an import link moves', (t) => {
  const source = 'export const flag = true;';
  const f = fixture(t, {
    'entry.ts': 'import { flag } from "./active/flag"; if (flag) {}',
    'first/flag.ts': source,
    'second/flag.ts': source,
  });
  const active = f.file('active');
  const load = () =>
    createProtoProgram({
      currentDirectory: f.directory,
      rootNames: [f.file()],
      sourceOverrides: { [f.file('first/flag.ts')]: 'export const flag = 1;' },
    });
  symlinkSync(f.file('first'), active, directoryLink);
  const before = load();
  rmSync(active);
  symlinkSync(f.file('second'), active, directoryLink);
  const after = load();
  assert.equal(errors(analyzeProtoProgram(before), 'proto/explicit-bool-condition').length, 1);
  assert.deepEqual(errors(analyzeProtoProgram(after)), []);
});

test('a directory link cannot override the compiler prelude', (t) => {
  const f = fixture(t);
  symlinkSync(path.dirname(PRELUDE_PATH), f.file('linked'), directoryLink);
  const alias = f.file(`linked/${path.basename(PRELUDE_PATH)}`);
  assert.throws(
    () => f.analyze({ sourceOverrides: { [alias]: 'export {};' } }),
    /Prelude cannot be overridden/
  );
});

test('resolution probes preserve virtual editor files and directories without changing identical saved input', (t) => {
  const f = fixture(t, {
    'entry.ts': 'import { flag } from "./unsaved/helper"; if (flag) {}',
  });
  const helper = f.file('unsaved/helper.ts');
  const source = 'export const flag: boolean = true;';
  const editor = f.analyze({ sourceOverrides: { [helper]: source } });
  assert.deepEqual(errors(editor), []);
  assert.equal(editor.sourceClosure.complete, true);
  assert.ok(
    editor.sourceClosure.resolutionProbes.some(
      (probe) => probe.kind === 'file' && probe.path === helper && probe.exists
    )
  );
  assert.ok(
    editor.sourceClosure.resolutionProbes.some(
      (probe) => probe.kind === 'directory' && probe.path === path.dirname(helper) && probe.exists
    )
  );
  assert.equal(
    new Set(editor.sourceClosure.resolutionProbes.map((probe) => `${probe.kind}:${probe.path}`))
      .size,
    editor.sourceClosure.resolutionProbes.length
  );
  mkdirSync(path.dirname(helper));
  writeFileSync(helper, source);
  const disk = f.analyze();
  assert.equal(disk.sourceClosure.digest, editor.sourceClosure.digest);
});

test('diagnostic spans use one-based TypeScript UTF-16 positions', (t) => {
  const source = 'const label = "🙂"; if (1) {}';
  const result = fixture(t, { 'entry.ts': source }).analyze();
  const diagnostic = errors(result, 'proto/explicit-bool-condition')[0];
  assert.equal(diagnostic.location.line, 1);
  assert.equal(diagnostic.location.column, source.indexOf('(1)') + 2);
  assert.equal(diagnostic.location.length, 1);
});

test('uncontrolled editor Programs must be rebuilt through the Proto factory', (t) => {
  const f = fixture(t);
  const foreign = ts.createProgram([f.file()], { noEmit: true });
  assert.throws(() => analyzeProtoProgram(foreign), /ambient editor Programs/);
  assert.throws(
    () => createProtoProgram({ rootNames: [], sourceOverrides: { 'relative.ts': 'export {};' } }),
    /absolute paths/
  );
});

test('lint reports composite equality and mutation without a producer run', (t) => {
  const f = fixture(t, {
    'entry.ts': `type Pair = { left: string };
      export function same(a: Pair | null, b: Pair): boolean { return a === b; }
      export function names(a: string, b: string): boolean { return a === b; }
      export function bump(): number { const pair = { count: 1 }; pair.count++; return pair.count; }
      export function drop(): void { const bag: { item?: string } = { item: 'x' }; delete bag.item; }`,
  });
  const found = errors(f.analyze(), 'proto/composite-value-semantics');
  assert.deepEqual(
    found.map((item) => [item.code, item.location.line]),
    [
      ['PUI_COMPOSITE_OPERATOR_EQUALITY', 2],
      ['PUI_COMPOSITE_MUTATION', 4],
      ['PUI_COMPOSITE_MUTATION', 5],
    ]
  );
});

test('persistent capture diagnostics identify readers in shorthand assignment defaults', (t) => {
  const f = fixture(t, {
    'entry.ts': `let saved = 0;
      export function write() { saved = 1; }
      export function read() {
        let current: number;
        ({ current = saved } = {});
        return current;
      }`,
  });
  const [capture] = errors(f.analyze(), 'proto/persistent-capture-state');
  assert.match(capture.message, /written by function "write" and read by function "read"/);
});

test('a forwarded helper that only overwrites a shorthand loop target is not a reader', (t) => {
  const f = fixture(t, {
    'entry.ts': `let saved = 0;
      export function write() { saved = 1; }
      function overwrite() {
        for ({ saved = 0 } of [{ saved: 2 }]) {}
      }
      function later() {
        const call = forwarded;
        call();
      }
      const forwarded = overwrite;
      export { later };
      export function read() { return saved; }`,
  });
  const [capture] = errors(f.analyze(), 'proto/persistent-capture-state');
  assert.match(capture.message, /read by function "read"/);
});

test('lint reports module and setup bindings written by later invocations only', (t) => {
  const f = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      let total = 0;
      export function add(): void { total = total + 1; }
      export const definition = definePrototype({ name: 'definition', setup(def) {
        let hits = 0;
        const press = def.action('press', () => { hits += 1; });
        let label = 'ready';
        label = label + '!';
        def.expose.action('press', press);
        return (view) => view.el('span', {}, [label]);
      } });
      export function local(): number { let next = 0; const step = () => { next = next + 1; }; step(); return next; }`,
  });
  const found = errors(f.analyze(), 'proto/persistent-capture-state');
  assert.deepEqual(
    found.map((item) => [item.code, item.location.line]),
    [
      ['PUI_PERSISTENT_CAPTURE', 3],
      ['PUI_PERSISTENT_CAPTURE', 6],
    ]
  );
});

test('lint allows synchronous same-segment setup helpers while rejecting escaping and async helpers', (t) => {
  const f = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      export const allowed = definePrototype({
        name: 'sync-setup-helper',
        setup(def) {
          let count = 0;
          function inc(): void { count = count + 1; }
          const twice = () => { inc(); inc(); };
          twice();
          (() => { count += 1; })();
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const escapedViaAction = definePrototype({
        name: 'escaped-helper',
        setup(def) {
          let hits = 0;
          const bump = () => { hits = hits + 1; };
          bump();
          const action = def.action('bump', () => { bump(); });
          def.expose.action('bump', action);
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const asyncHelper = definePrototype({
        name: 'async-helper',
        setup(def) {
          let pending = 0;
          const later = async () => { pending = pending + 1; };
          void later();
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const nestedInCallback = definePrototype({
        name: 'nested-in-callback',
        setup(def) {
          let ticks = 0;
          const action = def.action('tick', () => {
            const step = () => { ticks = ticks + 1; };
            step();
          });
          def.expose.action('tick', action);
          return (r) => r.el('span', {}, ['ok']);
        },
      });`,
  });
  const found = errors(f.analyze(), 'proto/persistent-capture-state');
  assert.deepEqual(
    found.map((item) => [item.code, item.location.line]),
    [
      ['PUI_PERSISTENT_CAPTURE', 17],
      ['PUI_PERSISTENT_CAPTURE', 28],
      ['PUI_PERSISTENT_CAPTURE', 38],
    ]
  );
});

test('lint detects intersections inside unions as composite operands without flagging handles or branded primitives', (t) => {
  const f = fixture(t, {
    'entry.ts': `import type { StateHandle } from '@proto.ui/core/authoring';
      type A = { left: string };
      type B = { right: number };
      type BrandId = string & { readonly __brand: 'id' };
      export function unionOfIntersection(a: (A & B) | null, b: A & B): boolean { return a === b; }
      export function plainIntersection(a: A & B, b: A & B): boolean { return a !== b; }
      export function handleCompare(a: StateHandle<number>, b: StateHandle<number>): boolean { return a === b; }
      export function brandedCompare(a: BrandId, b: BrandId): boolean { return a === b; }`,
  });
  const result = f.analyze();
  const found = errors(result, 'proto/composite-value-semantics');
  assert.deepEqual(
    found.map((item) => [item.code, item.location.line]),
    [
      ['PUI_COMPOSITE_OPERATOR_EQUALITY', 5],
      ['PUI_COMPOSITE_OPERATOR_EQUALITY', 6],
    ]
  );
});

test('lint catches parenthesized writes, destructured targets, and quoted or computed setup keys', (t) => {
  const f = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      type Pair = { left: string; inner: { value: number } };
      export function destructuredMutations(pair: Pair): void {
        ({ a: pair.left } = { a: 'x' });
        [pair.left] = ['y'];
        ({ a: (pair.left) = 'z' } = {});
        const { inner } = pair;
        (inner.value)--;
      }
      export const quotedMethod = definePrototype({
        name: 'quoted-method',
        'setup'(def) {
          let n = 0;
          const dec = def.action('dec', () => { (n)--; });
          def.expose.action('dec', dec);
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const quotedProp = definePrototype({
        name: 'quoted-prop',
        'setup': (def) => {
          let { count } = { count: 0 };
          const set = def.action('set', () => { ({ count } = { count: 1 }); });
          def.expose.action('set', set);
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const computedProp = definePrototype({
        name: 'computed-prop',
        ['setup'](def) {
          let m = 0;
          const set = def.action('set', () => { [m] = [1]; });
          def.expose.action('set', set);
          return (r) => r.el('span', {}, ['ok']);
        },
      });`,
  });
  const result = f.analyze();
  assert.deepEqual(
    errors(result, 'proto/composite-value-semantics').map((item) => [
      item.code,
      item.location.line,
    ]),
    [
      ['PUI_COMPOSITE_MUTATION', 4],
      ['PUI_COMPOSITE_MUTATION', 5],
      ['PUI_COMPOSITE_MUTATION', 6],
      ['PUI_COMPOSITE_MUTATION', 8],
    ]
  );
  assert.deepEqual(
    errors(result, 'proto/persistent-capture-state').map((item) => [item.code, item.location.line]),
    [
      ['PUI_PERSISTENT_CAPTURE', 14],
      ['PUI_PERSISTENT_CAPTURE', 23],
      ['PUI_PERSISTENT_CAPTURE', 32],
    ]
  );
});

test('lint allows aliased and cast same-segment helpers and rejects escaping aliases', (t) => {
  const f = fixture(t, {
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      export const allowedAliasAndCast = definePrototype({
        name: 'alias-cast-ok',
        setup(def) {
          let n = 0;
          function bump() { (n)++; }
          const step = bump;
          const step2 = (step as () => void);
          step();
          step2();
          (bump as () => void)();
          ((() => { n = n + 1; }) as () => void)();
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const escapedViaAliasCall = definePrototype({
        name: 'alias-escape-call',
        setup(def) {
          let n = 0;
          function bump() { n++; }
          const step = bump;
          const act = def.action('act', () => { (step as () => void)(); });
          def.expose.action('act', act);
          return (r) => r.el('span', {}, ['ok']);
        },
      });
      export const escapedViaAliasValue = definePrototype({
        name: 'alias-escape-value',
        setup(def) {
          let n = 0;
          const bump = () => { (n)++; };
          const step = bump;
          const act = def.action('act', step);
          def.expose.action('act', act);
          return (r) => r.el('span', {}, ['ok']);
        },
      });`,
  });
  const found = errors(f.analyze(), 'proto/persistent-capture-state');
  assert.deepEqual(
    found.map((item) => [item.code, item.location.line]),
    [
      ['PUI_PERSISTENT_CAPTURE', 20],
      ['PUI_PERSISTENT_CAPTURE', 31],
    ]
  );
});

test('lint catches non-null/as write wrappers, for-let captures, cross-file setup, and ignores non-Proto setup objects', (t) => {
  const f = fixture(t, {
    'shared-setup.ts': `import type { Definition } from '@proto.ui/core/authoring';
      export function importedSetup(def: Definition) {
        let count = 0;
        const bump = def.action('bump', () => { count++; });
        def.expose.action('bump', bump);
        return (r: Parameters<ReturnType<Definition['action']>> extends never ? never : any) => r.el('span', {}, ['ok']);
      }`,
    'entry.ts': `import { definePrototype } from '@proto.ui/core/authoring';
      import { importedSetup } from './shared-setup';
      type Box = { x?: number };
      export const nonProtoObject = {
        setup() {
          let hits = 0;
          const inc = () => { hits += 1; };
          return { inc };
        },
      };
      export const crossFile = definePrototype({ name: 'cross-file', setup: importedSetup });
      export const wrappersAndForLet = definePrototype({
        name: 'wrappers-for-let',
        setup(def) {
          let n: number | undefined = 0;
          let m: number | undefined = 0;
          const box: Box = { x: 1 };
          const a1 = def.action('a1', () => { n! = 1; });
          const a2 = def.action('a2', () => { m!++; });
          const a3 = def.action('a3', () => { (box.x as number)++; });
          const a4 = def.action('a4', () => { box.x!++; });
          for (let i = 0; i < 1; i++) {
            const a5 = def.action('a5', () => { i++; });
            def.expose.action('a5', a5);
          }
          def.expose.action('a1', a1);
          def.expose.action('a2', a2);
          def.expose.action('a3', a3);
          def.expose.action('a4', a4);
          return (r) => r.el('span', {}, ['ok']);
        },
      });`,
  });
  const result = f.analyze();
  assert.deepEqual(
    errors(result, 'proto/persistent-capture-state').map((item) => [
      path.basename(item.location.file),
      item.code,
      item.location.line,
    ]),
    [
      ['entry.ts', 'PUI_PERSISTENT_CAPTURE', 18],
      ['entry.ts', 'PUI_PERSISTENT_CAPTURE', 19],
      ['entry.ts', 'PUI_PERSISTENT_CAPTURE', 23],
      ['shared-setup.ts', 'PUI_PERSISTENT_CAPTURE', 4],
    ]
  );
  assert.deepEqual(
    errors(result, 'proto/composite-value-semantics').map((item) => [
      path.basename(item.location.file),
      item.code,
      item.location.line,
    ]),
    [
      ['entry.ts', 'PUI_COMPOSITE_MUTATION', 20],
      ['entry.ts', 'PUI_COMPOSITE_MUTATION', 21],
    ]
  );
});

test('sourceBinding keyed cache isolates keys on one node and caches negative lookups as undefined', (t) => {
  const f = fixture(t, {
    'entry.ts': [
      "const setupFn = () => 'setup-value';",
      "const pdFn = () => 'prevent-value';",
      'export const cfg = { setup: setupFn, preventDefault: pdFn };',
    ].join('\n'),
  });
  const fileName = f.file();
  const program = createProtoProgram({ rootNames: [fileName], currentDirectory: f.directory });
  getAuthoringLookup(program);
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(fileName);
  assert.ok(sf, 'entry source file loaded');
  let cfgObj, setupInit, pdInit;
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      if (n.name.text === 'cfg' && n.initializer && ts.isObjectLiteralExpression(n.initializer))
        cfgObj = n.initializer;
      if (n.name.text === 'setupFn' && n.initializer && ts.isArrowFunction(n.initializer))
        setupInit = n.initializer;
      if (n.name.text === 'pdFn' && n.initializer && ts.isArrowFunction(n.initializer))
        pdInit = n.initializer;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.ok(cfgObj && setupInit && pdInit, 'cfg literal and setupFn/pdFn arrow initializers found');
  assert.equal(sourceBinding(checker, cfgObj, 'setup'), setupInit);
  assert.equal(sourceBinding(checker, cfgObj, 'missing'), undefined);
  assert.equal(sourceBinding(checker, cfgObj, 'missing'), undefined);
  assert.equal(sourceBinding(checker, cfgObj, 'preventDefault'), pdInit);
  assert.equal(sourceBinding(checker, cfgObj, 'setup'), setupInit);
  assert.equal(sourceBinding(checker, cfgObj, 'preventDefault'), pdInit);
  assert.equal(sourceBinding(checker, cfgObj), cfgObj);
});

test('legacy NumberField barrels resolve their actual type-only formatting declarations', () => {
  const repo = path.resolve(import.meta.dirname, '../../..');
  const families = ['base', 'brutalist'];
  const files = families.map((family) =>
    path.join(repo, 'packages/prototypes', family, 'src/number-field/index.ts')
  );
  const program = createProtoProgram({
    rootNames: files,
    project: path.join(repo, 'tsconfig.json'),
    currentDirectory: repo,
  });
  assert.deepEqual(analyzeProtoProgram(program).diagnostics, []);
  for (const [index, family] of families.entries())
    for (const part of ['Root', 'Label', 'Input', 'Control', 'Increment', 'Decrement']) {
      const result = produceComponentIR(program, {
        fileName: files[index],
        exportName: 'numberField' + part,
        publicName: family + 'NumberField' + part,
      });
      assert.equal(result.status, 'produced', JSON.stringify(result.diagnostics));
      assert.deepEqual(result.diagnostics, []);
    }
});

test('NumberFormatOptions and Omit are type-only carriers, not a runtime Intl capability', (t) => {
  const accepted = fixture(t, {
    'entry.ts': `
      type Shape = Omit<Pick<Intl.NumberFormatOptions, 'style' | 'currency' | 'useGrouping' | 'signDisplay'>, 'style'>;
      type Check<T extends true> = T;
      export type Removed = Check<'style' extends keyof Shape ? false : true>;
      export type Grouping = Check<'min2' extends Shape['useGrouping'] ? true : false>;
      export type Sign = Check<'negative' extends Shape['signDisplay'] ? true : false>;
    `,
  });
  assert.deepEqual(accepted.analyze().diagnostics, []);
  const invalidKey = fixture(t, {
    'entry.ts': `export type Bad = Pick<Intl.NumberFormatOptions, 'unknownField'>;`,
  });
  assert.ok(invalidKey.analyze().diagnostics.some((item) => item.code === 'PUI_TYPESCRIPT_2344'));

  const runtime = fixture(t, {
    'entry.ts': `
      import { definePrototype } from '@proto.ui/core/authoring';
      export default definePrototype({
        name: 'no-intl-runtime',
        setup(def) {
          def.expose.action('format', def.action<[], string>('format', () => {
            return new Intl.NumberFormat('en-US').format(12);
          }));
          return r => r.el('div', {}, []);
        }
      });
    `,
  });
  const program = createProtoProgram({
    rootNames: [runtime.file()],
    currentDirectory: runtime.directory,
  });
  assert.ok(
    analyzeProtoProgram(program).diagnostics.some(
      (item) => item.code === 'PUI_TYPESCRIPT_2708' && /Intl/.test(item.message)
    )
  );
  const result = produceComponentIR(program, {
    fileName: runtime.file(),
    publicName: 'NoIntlRuntime',
  });
  assert.notEqual(result.status, 'produced');
});
