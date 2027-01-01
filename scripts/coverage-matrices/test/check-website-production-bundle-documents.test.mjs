import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectWebsiteDocumentIssues,
  collectWebsiteProductionBundleIssues,
} from '../check-website-production-bundle.mjs';

const GRAPH_PATH = 'apps/www/dist/proto-ui-bundle-graph.json';
const REACT_MODULE = 'packages/adapters/react/src/index.ts';
const REACT_DEPENDENCY = 'node_modules/.pnpm/react@19.0.0/node_modules/react/index.js';
const VUE_MODULE = 'packages/adapters/vue/src/index.ts';
const WC_MODULE = 'packages/adapters/web-component/src/adapt.ts';

function chunk(fileName, { imports = [], moduleIds = [] } = {}) {
  return {
    fileName,
    name: fileName,
    isEntry: false,
    isDynamicEntry: false,
    facadeModuleId: null,
    imports,
    dynamicImports: [],
    moduleIds,
  };
}

const graph = {
  version: 1,
  chunks: [
    chunk('_astro/shell.js', {
      imports: ['_astro/wc.js'],
      moduleIds: ['apps/www/src/components/site-header-surface.ts'],
    }),
    chunk('_astro/wc.js', { moduleIds: [WC_MODULE] }),
    chunk('_astro/react-runtime.js', {
      imports: ['_astro/react-support.js'],
      moduleIds: [REACT_MODULE],
    }),
    chunk('_astro/react-support.js', { moduleIds: [REACT_DEPENDENCY] }),
    chunk('_astro/shell-lazy.js', {
      imports: ['_astro/react-support.js'],
      moduleIds: ['apps/www/src/components/site-copy-client.ts'],
    }),
    chunk('_astro/vue-runtime.js', { moduleIds: [VUE_MODULE] }),
  ],
};

function workspace(documents, { native = false } = {}) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'website-documents-'));
  const distDir = path.join(rootDir, 'apps/www/dist');
  fs.mkdirSync(distDir, { recursive: true });
  for (const [name, html] of Object.entries(documents)) {
    const target = path.join(distDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, html);
  }
  if (native) fs.mkdirSync(path.join(distDir, 'native-preview'), { recursive: true });
  return rootDir;
}

function documentIssues(rootDir) {
  return collectWebsiteDocumentIssues({ rootDir, graphPath: GRAPH_PATH, graph });
}

test('a build without emitted documents reports no document issue', () => {
  assert.deepEqual(documentIssues(workspace({})), []);
});

test('the default Web Component path keeps lazy runtimes out of the document', () => {
  const rootDir = workspace({
    'en/ui-libraries/shadcn/button/index.html':
      '<html><head><script type="module" src="/_astro/shell.js"></script>' +
      '<link rel="modulepreload" href="/_astro/wc.js"></head><body></body></html>',
  });
  assert.deepEqual(documentIssues(rootDir), []);
});

test('a static entry reaching a lazy React runtime is a document issue', () => {
  const rootDir = workspace({
    'en/index.html': '<html><head><script src="/_astro/react-runtime.js"></script></head></html>',
  });
  const issues = documentIssues(rootDir);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /emitted document `en\/index\.html` statically references/);
  assert.match(issues[0], /react \(packages\/adapters\/react\/src\/index\.ts\)/);
});

test('a preload hint reaching a lazy runtime through a static import is an issue', () => {
  const html = '<html><head><link rel="modulepreload" href="/_astro/shell-lazy.js">';
  const rootDir = workspace({ 'zh-cn/index.html': `${html}</head></html>` });
  const issues = documentIssues(rootDir);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /zh-cn\/index\.html/);
  assert.match(issues[0], /react \(node_modules\/\.pnpm\/react@19\.0\.0/);
});

test('a runtime that Rollup removed from the chunk is no document issue', () => {
  const rootDir = workspace({
    'en/index.html': '<html><head><script src="/_astro/shell.js"></script></head></html>',
  });
  const issues = (info) =>
    collectWebsiteDocumentIssues({
      rootDir,
      graphPath: GRAPH_PATH,
      graph: {
        version: 1,
        chunks: [
          {
            ...chunk('_astro/shell.js', { moduleIds: [REACT_MODULE] }),
            moduleRenderInfo: { [REACT_MODULE]: info },
          },
        ],
      },
    }).length;
  const removed = { renderedLength: 0, renderedExports: [], removedExports: ['AdaptToReact'] };
  assert.equal(issues(removed), 0);
  assert.equal(issues({ ...removed, renderedExports: ['AdaptToReact'] }), 1);
  assert.equal(issues({ ...removed, renderedLength: 12 }), 1);
});

test('a default build must not reference a native preview asset', () => {
  const name = 'en/ui-libraries/liquid-glass/toggle/index.html';
  const html =
    '<html><body><iframe src="/native-preview/flutter/index.html"></iframe></body></html>';
  const issues = documentIssues(workspace({ [name]: html }));
  assert.equal(issues.length, 1);
  assert.match(
    issues[0],
    /references native preview asset `\/native-preview\/flutter\/index\.html`/
  );

  const staged = workspace({ [name]: html }, { native: true });
  assert.deepEqual(documentIssues(staged), []);
});

test('document issues require the explicit opt-in', () => {
  const rootDir = workspace({
    'en/index.html': '<html><head><script src="/_astro/vue-runtime.js"></script></head></html>',
  });
  const prefix = 'emitted document `en/index.html` statically references';
  const base = { rootDir, graphPath: GRAPH_PATH, graph };
  const withoutDocuments = collectWebsiteProductionBundleIssues(base);
  const withDocuments = collectWebsiteProductionBundleIssues({ ...base, documents: true });
  assert.ok(!withoutDocuments.some((issue) => issue.startsWith(prefix)));
  assert.ok(withDocuments.some((issue) => issue.startsWith(prefix)));
});
