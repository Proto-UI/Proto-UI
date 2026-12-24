import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  collectWebsiteProductionBundleIssues,
  validateWebsiteProductionBundle,
} from '../check-website-production-bundle.mjs';

const HOME_DEMO_FACADE =
  'apps/www/src/components/PrototypePreviewer/HomeDemoPreviewer.astro?astro&type=script&index=0&lang.ts';
const PREVIEWER_FACADE =
  'apps/www/src/components/PrototypePreviewer/PrototypePreviewer.astro?astro&type=script&index=0&lang.ts';
const PREVIEWER_CLIENT_FACADE = 'apps/www/src/components/PrototypePreviewer/previewer-client.ts';
const STYLE_ISOLATION_FACADE =
  'apps/www/src/pages/en/test/style-isolation.astro?astro&type=script&index=0&lang.ts';

function chunk(
  fileName,
  {
    name = fileName,
    isEntry = false,
    isDynamicEntry = false,
    facadeModuleId = null,
    imports = [],
    dynamicImports = [],
    moduleIds = [],
  } = {}
) {
  return {
    fileName,
    name,
    isEntry,
    isDynamicEntry,
    facadeModuleId,
    imports,
    dynamicImports,
    moduleIds,
  };
}

test('pointer contact is an actual router-owned leaf with no optical dependency', async () => {
  const { readFileSync } = await import('node:fs');
  const router = readFileSync(
    new URL('../../../packages/adapters/base/src/events/web-event-router.ts', import.meta.url),
    'utf8'
  );
  const contact = readFileSync(
    new URL('../../../packages/adapters/base/src/events/pointer-contact.ts', import.meta.url),
    'utf8'
  );
  assert.match(
    router,
    /import \{ createWebPointerContactWriter, type WebPointerContact \} from '\.\/pointer-contact'/
  );
  assert.doesNotMatch(contact, /^\s*import\b|\bimport\s*\(|\bfrom\s*['"]/m);
});

const RECONCILED_DEMO_FACADES = [
  'apps/www/src/pages/en/test/button-boundaries/[runtime].astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/button-ghost/[runtime].astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/shadcn-card-compat/[runtime].astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/command-no-addon.astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/command-width.astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/liquid-glass-hover.astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/liquid-glass-portal.astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/liquid-glass-prominent-tint.astro?astro&type=script&index=0&lang.ts',
  'apps/www/src/pages/en/test/liquid-glass-toggle.astro?astro&type=script&index=0&lang.ts',
];

function graphFixture() {
  return {
    version: 1,
    chunks: [
      chunk('_astro/search.js', {
        isEntry: true,
        facadeModuleId:
          'apps/www/src/components/override/Search.astro?astro&type=script&index=0&lang.ts',
        imports: ['_astro/site-shadcn-controls.js'],
        moduleIds: ['apps/www/src/components/override/Search.astro'],
      }),
      chunk('_astro/site-shadcn-controls.js', {
        moduleIds: ['apps/www/src/components/site-shadcn-controls.ts'],
      }),
      chunk('_astro/home-demo.js', {
        isEntry: true,
        facadeModuleId: HOME_DEMO_FACADE,
        imports: ['_astro/wc-host.js'],
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
        moduleIds: ['apps/www/src/components/PrototypePreviewer/HomeDemoPreviewer.astro'],
      }),
      chunk('_astro/previewer.js', {
        isEntry: true,
        facadeModuleId: PREVIEWER_FACADE,
        dynamicImports: [
          '_astro/previewer-client.js',
          '_astro/react.js',
          '_astro/vue.js',
          '_astro/vue2.js',
        ],
        moduleIds: ['apps/www/src/components/PrototypePreviewer/PrototypePreviewer.astro'],
      }),
      chunk('_astro/previewer-client.js', {
        isDynamicEntry: true,
        facadeModuleId: PREVIEWER_CLIENT_FACADE,
        moduleIds: ['apps/www/src/components/PrototypePreviewer/previewer-client.ts'],
      }),
      chunk('_astro/style-isolation.js', {
        isEntry: true,
        facadeModuleId: STYLE_ISOLATION_FACADE,
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
        moduleIds: ['apps/www/src/pages/en/test/style-isolation.astro'],
      }),
      chunk('_astro/new-projection-families.js', {
        isEntry: true,
        facadeModuleId:
          'apps/www/src/pages/en/test/new-projection-families.astro?astro&type=script&index=0&lang.ts',
        imports: ['_astro/wc-host.js'],
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
        moduleIds: ['apps/www/src/pages/en/test/new-projection-families.astro'],
      }),
      chunk('_astro/bootstrap-state-controls.js', {
        isEntry: true,
        facadeModuleId:
          'apps/www/src/pages/en/test/bootstrap-state-controls.astro?astro&type=script&index=0&lang.ts',
        imports: ['_astro/wc-host.js'],
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
        moduleIds: ['apps/www/src/pages/en/test/bootstrap-state-controls.astro'],
      }),
      chunk('_astro/liquid-library-card.js', {
        isEntry: true,
        facadeModuleId:
          'apps/www/src/components/LibraryLiquidCandidatePage.astro?astro&type=script&index=0&lang.ts',
        imports: ['_astro/wc-host.js'],
        moduleIds: [
          'apps/www/src/components/library-liquid-card-client.ts',
          'apps/www/src/components/library-liquid-scene.ts',
        ],
      }),
      chunk('_astro/liquid-glass-material.js', {
        isEntry: true,
        facadeModuleId:
          'apps/www/src/pages/en/test/liquid-glass-material.astro?astro&type=script&index=0&lang.ts',
        imports: ['_astro/wc-host.js'],
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
        moduleIds: ['apps/www/src/pages/en/test/liquid-glass-material.astro'],
      }),
      chunk('_astro/wc-host.js', {
        name: 'wc-host',
        moduleIds: [
          'apps/www/src/components/PrototypePreviewer/wc-registry.ts?used',
          'packages/adapters/web-component/src/adapt.ts?used',
        ],
      }),
      chunk('_astro/react.js', {
        name: 'react-runtime',
        isDynamicEntry: true,
        moduleIds: [
          'apps/www/src/components/PrototypePreviewer/runtimes/react-runtime.ts',
          'packages/adapters/react/src/index.ts',
          'node_modules/react/index.js',
        ],
      }),
      chunk('_astro/vue.js', {
        name: 'vue-runtime',
        isDynamicEntry: true,
        moduleIds: [
          'apps/www/src/components/PrototypePreviewer/runtimes/vue-runtime.ts',
          'packages/adapters/vue/src/index.ts',
          'node_modules/vue/dist/vue.runtime.esm.js',
        ],
      }),
      chunk('_astro/vue2.js', {
        name: 'vue2-runtime',
        isDynamicEntry: true,
        moduleIds: [
          'apps/www/src/components/PrototypePreviewer/runtimes/vue2-runtime.ts',
          'packages/adapters/vue2/src/index.ts',
        ],
      }),
      ...RECONCILED_DEMO_FACADES.map((facadeModuleId, index) =>
        chunk(`_astro/reconciled-demo-${index}.js`, {
          isEntry: true,
          facadeModuleId,
          imports: ['_astro/wc-host.js'],
          dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
          moduleIds: [facadeModuleId.split('?', 1)[0]],
        })
      ),
    ],
  };
}

test('accepts module-proven demo runtimes isolated from shell static closures', () => {
  assert.deepEqual(validateWebsiteProductionBundle({ graph: graphFixture() }), {
    shellRuntime: 'native/static with source-owned lazy runtime consumers',
    primaryDemonstrationHost: 'web-component',
    isolatedDemonstrationRuntimes: 3,
  });
});

test('Bootstrap state-control fixture keeps framework runtimes lazy in its exact demonstration entry', () => {
  const graph = graphFixture();
  const facade =
    'apps/www/src/pages/en/test/bootstrap-state-controls.astro?astro&type=script&index=0&lang.ts';
  const entry = graph.chunks.find((candidate) => candidate.facadeModuleId === facade);
  assert.ok(entry, 'the canonical graph already includes the approved Bootstrap fixture');
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  entry.imports.push('_astro/react.js');
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some(
      (issue) => issue.includes(facade) && issue.includes('statically includes the react Adapter')
    )
  );
});

for (const facade of RECONCILED_DEMO_FACADES) {
  test(`reviewed demo ${facade} retains lazy framework acquisition`, () => {
    const graph = graphFixture();
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    const entry = graph.chunks.find((candidate) => candidate.facadeModuleId === facade);
    entry.imports.push('_astro/react.js');
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes(facade) && issue.includes('statically includes the react Adapter')
      )
    );
  });
  test(`reviewed demo ${facade} does not admit an adjacent facade`, () => {
    const graph = graphFixture();
    const entry = graph.chunks.find((candidate) => candidate.facadeModuleId === facade);
    const unknown = facade.replace('.astro?', '-unreviewed.astro?');
    entry.facadeModuleId = unknown;
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes(unknown) && issue.includes('dynamically reaches forbidden')
      )
    );
  });
}

test('requires every approved demonstration facade in the production graph', () => {
  for (const facadeModuleId of [
    PREVIEWER_FACADE,
    PREVIEWER_CLIENT_FACADE,
    STYLE_ISOLATION_FACADE,
    ...RECONCILED_DEMO_FACADES,
  ]) {
    const graph = graphFixture();
    graph.chunks = graph.chunks.filter((candidate) => candidate.facadeModuleId !== facadeModuleId);

    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).includes(
        `production bundle graph must contain exactly one approved demonstration entry for \`${facadeModuleId}\` (found 0)`
      )
    );
  }
});

test('accepts coalesced module-proven demo runtime chunks', () => {
  const graph = graphFixture();
  const runtimeFileNames = new Set(['_astro/react.js', '_astro/vue.js', '_astro/vue2.js']);
  const runtimeChunks = graph.chunks.filter((candidate) =>
    runtimeFileNames.has(candidate.fileName)
  );
  graph.chunks = graph.chunks.filter((candidate) => !runtimeFileNames.has(candidate.fileName));
  for (const routeRoot of graph.chunks.filter((candidate) => candidate.isEntry)) {
    routeRoot.dynamicImports = routeRoot.dynamicImports.map((fileName) =>
      runtimeFileNames.has(fileName) ? '_astro/coalesced-runtimes.js' : fileName
    );
  }
  graph.chunks.push(
    chunk('_astro/coalesced-runtimes.js', {
      isDynamicEntry: true,
      moduleIds: runtimeChunks.flatMap((candidate) => candidate.moduleIds),
    })
  );

  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
});

test('rejects framework Adapter modules statically owned by a route demo', () => {
  const graph = graphFixture();
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/home-demo.js')
    .imports.push('_astro/react.js');

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('statically includes the react Adapter')
    )
  );
});

test('rejects runtime chunks that are not dynamically reachable from a route demo', () => {
  const graph = graphFixture();
  graph.chunks.find((candidate) => candidate.fileName === '_astro/home-demo.js').dynamicImports =
    [];

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('does not dynamically reach a react Adapter runtime chunk')
    )
  );
});

test('rejects a graph without route-owned Web Component host provenance', () => {
  const graph = graphFixture();
  for (const route of [
    '_astro/home-demo.js',
    '_astro/new-projection-families.js',
    '_astro/liquid-glass-material.js',
    '_astro/bootstrap-state-controls.js',
    '_astro/liquid-library-card.js',
    ...RECONCILED_DEMO_FACADES.map((_, index) => `_astro/reconciled-demo-${index}.js`),
  ]) {
    const entry = graph.chunks.find((candidate) => candidate.fileName === route);
    entry.imports = entry.imports.filter((fileName) => fileName !== '_astro/wc-host.js');
  }

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).includes(
      'production bundle graph has no route-owned demonstration entry with static module-level evidence for both the reviewed Web Component facade registry and Web Component Adapter'
    )
  );
});

test('does not mistake an orphaned WC runtime for primary host provenance', () => {
  const graph = graphFixture();
  for (const route of [
    '_astro/home-demo.js',
    '_astro/new-projection-families.js',
    '_astro/liquid-glass-material.js',
    '_astro/bootstrap-state-controls.js',
    '_astro/liquid-library-card.js',
    ...RECONCILED_DEMO_FACADES.map((_, index) => `_astro/reconciled-demo-${index}.js`),
  ]) {
    const entry = graph.chunks.find((candidate) => candidate.fileName === route);
    entry.imports = entry.imports.filter((fileName) => fileName !== '_astro/wc-host.js');
  }
  graph.chunks.push(
    chunk('_astro/wc-runtime.js', {
      isDynamicEntry: true,
      facadeModuleId: 'apps/www/src/components/PrototypePreviewer/runtimes/wc-runtime.ts',
      moduleIds: [
        'apps/www/src/components/PrototypePreviewer/wc-registry.ts',
        'packages/adapters/web-component/src/adapt.ts',
      ],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('no route-owned demonstration entry with static module-level evidence')
    )
  );
});

test('rejects an extra orphaned Web Component runtime entry', () => {
  const graph = graphFixture();
  const facadeModuleId = 'apps/www/src/components/PrototypePreviewer/runtimes/wc-runtime.ts';
  graph.chunks.push(
    chunk('_astro/orphaned-wc-runtime.js', {
      isDynamicEntry: true,
      facadeModuleId,
      moduleIds: [
        'apps/www/src/components/PrototypePreviewer/wc-registry.ts',
        'packages/adapters/web-component/src/adapt.ts',
      ],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).includes(
      `reviewed demonstration runtime entry \`${facadeModuleId}\` is orphaned from shell or route-owned entry reachability`
    )
  );
});

test('requires registry and Adapter provenance in the same route-owned demo closure', () => {
  const graph = graphFixture();
  graph.chunks.find((candidate) => candidate.fileName === '_astro/wc-host.js').moduleIds = [
    'apps/www/src/components/PrototypePreviewer/wc-registry.ts',
  ];
  graph.chunks.push(
    chunk('_astro/second-demo.js', {
      isEntry: true,
      facadeModuleId:
        'apps/www/src/components/PrototypePreviewer/PrototypePreviewer.astro?astro&type=script&index=0&lang.ts',
      moduleIds: ['packages/adapters/web-component/src/adapt.ts'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('no route-owned demonstration entry with static module-level evidence')
    )
  );
});
test('requires the Vue Adapter in every route-owned demo closure', () => {
  const graph = graphFixture();
  const styleIsolationRoot = graph.chunks.find(
    (candidate) => candidate.facadeModuleId === STYLE_ISOLATION_FACADE
  );
  styleIsolationRoot.dynamicImports = ['_astro/vue-framework-only.js'];
  graph.chunks.push(
    chunk('_astro/vue-framework-only.js', {
      isDynamicEntry: true,
      moduleIds: ['node_modules/vue/dist/vue.runtime.esm.js'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes(
        `route-owned demonstration entry \`${STYLE_ISOLATION_FACADE}\` does not dynamically reach a vue Adapter runtime chunk`
      )
    )
  );
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph: graphFixture() }), []);
});

test('rejects renamed or inlined framework modules in a shell chunk', () => {
  const graph = graphFixture();
  graph.chunks.push(
    chunk('_astro/innocent-helper.js', {
      name: 'innocent-helper',
      moduleIds: ['node_modules/.pnpm/react@19.2.0/node_modules/react/jsx-runtime.js'],
    })
  );
  graph.chunks[0].imports.push('_astro/innocent-helper.js');

  const issues = collectWebsiteProductionBundleIssues({ graph });
  assert.ok(
    issues.some((issue) => issue.includes('statically reaches forbidden React/Vue module(s)'))
  );
  assert.ok(
    issues.some((issue) =>
      issue.includes('forbidden framework chunk `_astro/innocent-helper.js` is not owned')
    )
  );
});

test('rejects Web Component Adapter evidence inside the native/static shell closure', () => {
  const graph = graphFixture();
  graph.chunks.push(
    chunk('_astro/shell-wc.js', {
      moduleIds: ['packages/adapters/web-component/src/adapt.ts?used'],
    })
  );
  graph.chunks[0].imports.push('_astro/shell-wc.js');

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('Proto UI Adapter module(s)')
    )
  );
});

test('allows Adapter modules only in the exact reviewed site-control bridge chunk', () => {
  const graph = graphFixture();
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/site-shadcn-controls.js')
    .moduleIds.push(
      'packages/adapters/base/src/host/adapter-host.ts',
      'packages/adapters/base/src/platform/focus-order.ts?used',
      'packages/adapters/base/src/platform/web-preference-source.ts?used',
      'packages/adapters/base/src/platform/web-style-support-source.ts?used',
      'packages/adapters/web-component/src/adapt.ts?used'
    );

  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
});

test('rejects unreviewed Adapter modules inside the reviewed bridge chunk', () => {
  const graph = graphFixture();
  const unreviewedModules = [
    // This helper belongs to lazy framework adapters, not the sitewide WC
    // bridge. Do not make a barrel/chunk regression pass by admitting it here.
    'packages/adapters/base/src/host/instance-associations.ts',
    'packages/adapters/base/src/host/unreviewed-extension.ts',
    'packages/adapters/web-component/src/unreviewed-extension.ts',
  ];
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/site-shadcn-controls.js')
    .moduleIds.push(...unreviewedModules);

  const issues = collectWebsiteProductionBundleIssues({ graph });
  for (const moduleId of unreviewedModules) {
    assert.ok(
      issues.some((issue) => issue.includes(moduleId)),
      `unreviewed bridge module should be rejected: ${moduleId}`
    );
  }
});

function removedModule() {
  return {
    renderedLength: 0,
    renderedExports: [],
    removedExports: ['createWebShaderHost', 'createWebShaderScenePresenter'],
  };
}

function recordRenderedModules(target, overrides = {}) {
  target.moduleRenderInfo = Object.fromEntries(
    target.moduleIds.map((id) => [
      id,
      overrides[id] ?? { renderedLength: 1, renderedExports: [], removedExports: [] },
    ])
  );
}

function treeShakenShaderGraph() {
  const graph = graphFixture();
  const shader = 'packages/adapters/base/src/material/shader-scene-host.ts';
  const bridge = graph.chunks.find((item) => item.fileName === '_astro/site-shadcn-controls.js');
  bridge.moduleIds.push(shader);
  recordRenderedModules(bridge, { [shader]: removedModule() });
  return { graph, bridge, shader };
}

test('a complete zero-render record is not emitted shader code or a shader admission', () => {
  const { graph, bridge, shader } = treeShakenShaderGraph();
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  assert.ok(bridge.moduleIds.includes(shader), 'the original source inventory remains intact');
  bridge.moduleRenderInfo[shader].renderedLength = 1;
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some(
      (issue) => issue.includes('statically reaches forbidden') && issue.includes(shader)
    )
  );
});

for (const [name, mutate] of [
  ['absent chunk metadata', (bridge) => delete bridge.moduleRenderInfo],
  ['missing exact module record', (bridge, shader) => delete bridge.moduleRenderInfo[shader]],
  [
    'query-mismatched record',
    (bridge, shader) => {
      bridge.moduleRenderInfo[`${shader}?used`] = bridge.moduleRenderInfo[shader];
      delete bridge.moduleRenderInfo[shader];
    },
  ],
  [
    'null record',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader] = null;
    },
  ],
  [
    'array metadata',
    (bridge) => {
      bridge.moduleRenderInfo = [];
    },
  ],
  ['missing length', (bridge, shader) => delete bridge.moduleRenderInfo[shader].renderedLength],
  [
    'string length',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedLength = '0';
    },
  ],
  [
    'negative length',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedLength = -1;
    },
  ],
  [
    'fractional length',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedLength = 0.5;
    },
  ],
  [
    'non-finite length',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedLength = NaN;
    },
  ],
  ['missing exports', (bridge, shader) => delete bridge.moduleRenderInfo[shader].renderedExports],
  ['missing removals', (bridge, shader) => delete bridge.moduleRenderInfo[shader].removedExports],
  [
    'non-string export',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedExports = [0];
    },
  ],
  [
    'duplicate removals',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].removedExports = ['x', 'x'];
    },
  ],
  [
    'contradictory exports',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].renderedExports = ['createWebShaderHost'];
    },
  ],
  [
    'unknown record field',
    (bridge, shader) => {
      bridge.moduleRenderInfo[shader].ignore = true;
    },
  ],
]) {
  test(`zero-render evidence fails closed with ${name}`, () => {
    const { graph, bridge, shader } = treeShakenShaderGraph();
    mutate(bridge, shader);
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('statically reaches forbidden') && issue.includes(shader)
      )
    );
  });
}

test('metadata must cover exactly the modules in its own chunk', () => {
  const { graph, bridge } = treeShakenShaderGraph();
  bridge.moduleRenderInfo['foreign-module.ts'] = removedModule();
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('moduleRenderInfo must cover its exact moduleIds')
    )
  );
});

test('a retained export remains subject to the wall even when its rendered length is zero', () => {
  const { graph, bridge, shader } = treeShakenShaderGraph();
  bridge.moduleRenderInfo[shader] = {
    renderedLength: 0,
    renderedExports: ['createWebShaderHost'],
    removedExports: ['createWebShaderScenePresenter'],
  };
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) => issue.includes(shader))
  );
});

test('one zero-render record cannot hide the same source retained in another chunk', () => {
  const { graph, shader } = treeShakenShaderGraph();
  const sibling = chunk('_astro/retained-shader.js', { moduleIds: [shader] });
  recordRenderedModules(sibling);
  graph.chunks.push(sibling);
  graph.chunks[0].imports.push(sibling.fileName);
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) => issue.includes(shader))
  );
  delete sibling.moduleRenderInfo;
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) => issue.includes(shader))
  );
});

test('zero-render metadata does not authorize an additional retained Adapter', () => {
  const { graph, bridge } = treeShakenShaderGraph();
  const unexpected = 'packages/adapters/base/src/host/instance-associations.ts';
  bridge.moduleIds.push(unexpected);
  bridge.moduleRenderInfo[unexpected] = {
    renderedLength: 1,
    renderedExports: [],
    removedExports: [],
  };
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) => issue.includes(unexpected))
  );
});

test('accepted Shadow resources stay limited to the exact WC bridge chunk', () => {
  for (const moduleId of [
    'packages/adapters/web-component/src/shadow-profile.ts',
    'packages/adapters/web-component/src/shadow-split-effects.ts',
    'packages/adapters/web-component/src/color-scheme-source.ts',
    'packages/adapters/web-component/src/shadow-percentage-source.ts',
  ]) {
    const graph = graphFixture();
    const bridge = graph.chunks.find(
      (candidate) => candidate.fileName === '_astro/site-shadcn-controls.js'
    );
    bridge.moduleIds.push(moduleId);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    bridge.moduleIds.pop();
    graph.chunks[0].imports.push('_astro/misplaced-shadow.js');
    graph.chunks.push(chunk('_astro/misplaced-shadow.js', { moduleIds: [moduleId] }));
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) => issue.includes(moduleId))
    );
  }
});

test('does not let the reviewed site-control bridge exempt a sibling Adapter chunk', () => {
  const graph = graphFixture();
  graph.chunks[0].imports.push('_astro/sibling-adapter.js');
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/site-shadcn-controls.js')
    .moduleIds.push('packages/adapters/web-component/src/adapt.ts?used');
  graph.chunks.push(
    chunk('_astro/sibling-adapter.js', {
      moduleIds: ['packages/adapters/web-component/src/runtime/session.ts'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('packages/adapters/web-component/src/runtime/session.ts')
    )
  );
});

test('does not exempt the reviewed Focus order module in a sibling chunk', () => {
  const graph = graphFixture();
  graph.chunks[0].imports.push('_astro/sibling-focus-order.js');
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/site-shadcn-controls.js')
    .moduleIds.push('packages/adapters/base/src/platform/focus-order.ts?used');
  graph.chunks.push(
    chunk('_astro/sibling-focus-order.js', {
      moduleIds: ['packages/adapters/base/src/platform/focus-order.ts?used'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('packages/adapters/base/src/platform/focus-order.ts?used')
    )
  );
});

test('rejects Adapter modules in chunks statically imported by the reviewed site-control bridge chunk', () => {
  const graph = graphFixture();
  graph.chunks.find(
    (candidate) => candidate.fileName === '_astro/site-shadcn-controls.js'
  ).imports = ['_astro/shared-adapter.js'];
  graph.chunks.push(
    chunk('_astro/shared-adapter.js', {
      moduleIds: [
        'packages/adapters/base/src/host/adapter-host.ts',
        'packages/adapters/web-component/src/adapt.ts?used',
      ],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('packages/adapters/web-component/src/adapt.ts?used')
    )
  );
});

test('does not exempt a bridge dependency that the shell reaches without the bridge', () => {
  const graph = graphFixture();
  graph.chunks[0].imports.push('_astro/shared-adapter.js');
  graph.chunks.find(
    (candidate) => candidate.fileName === '_astro/site-shadcn-controls.js'
  ).imports = ['_astro/shared-adapter.js'];
  graph.chunks.push(
    chunk('_astro/shared-adapter.js', {
      moduleIds: ['packages/adapters/web-component/src/adapt.ts?used'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('packages/adapters/web-component/src/adapt.ts?used')
    )
  );
});

test('rejects framework modules even downstream of the reviewed site-control bridge chunk', () => {
  const graph = graphFixture();
  graph.chunks.find(
    (candidate) => candidate.fileName === '_astro/site-shadcn-controls.js'
  ).imports = ['_astro/shared-adapter.js'];
  graph.chunks.push(
    chunk('_astro/shared-adapter.js', {
      moduleIds: ['node_modules/.pnpm/react@19.2.0/node_modules/react/jsx-runtime.js'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('statically reaches forbidden React/Vue module(s)')
    )
  );
});

test('requires one reviewed control bridge that a Website shell statically reaches', () => {
  const missing = graphFixture();
  missing.chunks = missing.chunks.filter(
    (candidate) => candidate.fileName !== '_astro/site-shadcn-controls.js'
  );
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: missing }).some((issue) =>
      issue.includes('exactly one reviewed Website control bridge chunk (found 0)')
    )
  );

  const orphaned = graphFixture();
  orphaned.chunks[0].imports = orphaned.chunks[0].imports.filter(
    (fileName) => fileName !== '_astro/site-shadcn-controls.js'
  );
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: orphaned }).some((issue) =>
      issue.includes('no Website shell statically reaches the reviewed Website control bridge')
    )
  );
});

test('treats an unproven null-facade entry as a shell root', () => {
  const graph = graphFixture();
  graph.chunks.push(
    chunk('_astro/mystery.js', {
      name: 'mystery',
      isEntry: true,
      moduleIds: ['node_modules/.pnpm/react-dom@19.2.0/node_modules/react-dom/client.js'],
    })
  );
  graph.chunks
    .find((candidate) => candidate.fileName === '_astro/home-demo.js')
    .imports.push('_astro/mystery.js');

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes(
        'Website shell entry `<null facade: _astro/mystery.js>` statically reaches forbidden React/Vue module(s)'
      )
    )
  );
});

test('does not accept benign named runtime wrappers without module-level Adapter evidence', () => {
  const graph = graphFixture();
  for (const fileName of ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js']) {
    graph.chunks.find((candidate) => candidate.fileName === fileName).moduleIds = [
      'apps/www/src/components/PrototypePreviewer/safe-wrapper.ts',
    ];
  }

  const issues = collectWebsiteProductionBundleIssues({ graph });
  for (const family of ['react', 'vue', 'vue2']) {
    assert.ok(
      issues.includes(
        `production bundle graph has no module-level evidence for the ${family} Adapter`
      )
    );
  }
});

test('treats an unreviewed entry under PrototypePreviewer as an ordinary shell root', () => {
  const graph = graphFixture();
  graph.chunks.push(
    chunk('_astro/unreviewed.js', {
      isEntry: true,
      facadeModuleId:
        'apps/www/src/components/PrototypePreviewer/Unreviewed.astro?astro&type=script&index=0&lang.ts',
      moduleIds: ['node_modules/.pnpm/vue@3.5.0/node_modules/vue/dist/vue.runtime.esm.js'],
    })
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes(
        'Website shell entry `apps/www/src/components/PrototypePreviewer/Unreviewed.astro'
      )
    )
  );
});

test('validates dynamic import fields and references', () => {
  const malformed = graphFixture();
  malformed.chunks[0].dynamicImports = 'not-an-array';
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: malformed }).some((issue) =>
      issue.includes('must have a string-array dynamicImports field')
    )
  );

  const missing = graphFixture();
  missing.chunks[0].dynamicImports.push('_astro/missing-demo.js');
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: missing }).includes(
      'production bundle graph chunk `_astro/search.js` dynamicImports references missing chunk `_astro/missing-demo.js`'
    )
  );
});

test('rejects an orphaned dynamic demonstration entry', () => {
  const graph = graphFixture();
  const previewerRoot = graph.chunks.find(
    (candidate) => candidate.facadeModuleId === PREVIEWER_FACADE
  );
  previewerRoot.dynamicImports = previewerRoot.dynamicImports.filter(
    (fileName) => fileName !== '_astro/previewer-client.js'
  );

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).includes(
      `approved demonstration entry \`${PREVIEWER_CLIENT_FACADE}\` is orphaned from shell or route-owned entry reachability`
    )
  );
});

test('rejects shell dynamic imports of demo-owned framework chunks', () => {
  const graph = graphFixture();
  graph.chunks[0].dynamicImports.push('_astro/react.js');

  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes(
        'Website shell entry `apps/www/src/components/override/Search.astro?astro&type=script&index=0&lang.ts` dynamically reaches forbidden React/Vue module(s)'
      )
    )
  );
});

test('admits only the reviewed new-family demonstration route with isolated runtimes', () => {
  const graph = graphFixture();
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  const fixture = graph.chunks.find(
    (chunk) => chunk.fileName === '_astro/new-projection-families.js'
  );
  fixture.facadeModuleId =
    'apps/www/src/pages/en/test/CopiedFamilies.astro?astro&type=script&index=0&lang.ts';
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('Website shell entry')
    )
  );
});

test('keeps accepted stage-zero material sources inside their exact demonstration and bridge boundaries', () => {
  const graph = graphFixture();
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  graph.chunks.find(
    (entry) => entry.fileName === '_astro/liquid-glass-material.js'
  ).facadeModuleId =
    'apps/www/src/pages/en/test/CopiedMaterial.astro?astro&type=script&index=0&lang.ts';
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('Website shell entry')
    )
  );
  for (const module of [
    'packages/adapters/base/src/platform/web-preference-source.ts',
    'packages/adapters/base/src/platform/web-style-support-source.ts',
  ]) {
    const outside = graphFixture();
    outside.chunks[0].imports.push('_astro/sibling-source.js');
    outside.chunks.push(chunk('_astro/sibling-source.js', { moduleIds: [module] }));
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph: outside }).some((issue) =>
        issue.includes(module)
      )
    );
  }
});

for (const family of ['react', 'vue', 'vue2'])
  for (const dynamic of [false, true])
    test(`runtime entry flags: ${family} rejects direct entry with dynamic=${dynamic}`, () => {
      const graph = graphFixture();
      const runtime = graph.chunks.find((chunk) => chunk.fileName === `_astro/${family}.js`);
      runtime.isEntry = true;
      runtime.isDynamicEntry = dynamic;
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          /runtime chunk.*must be dynamic-only/u.test(issue)
        )
      );
    });
for (const family of ['react', 'vue', 'vue2', 'wc'])
  for (const isEntry of [false, true])
    test(`runtime entry flags: named ${family} facade ${isEntry ? 'rejects dual entry' : 'allows dynamic only'}`, () => {
      const graph = graphFixture();
      const name = `_astro/named-${family}.js`;
      graph.chunks.push(
        chunk(name, {
          isEntry,
          isDynamicEntry: true,
          facadeModuleId: `apps/www/src/components/PrototypePreviewer/runtimes/${family}-runtime.ts`,
          moduleIds: [],
        })
      );
      graph.chunks
        .find((chunk) => chunk.fileName === '_astro/home-demo.js')
        .dynamicImports.push(name);
      const issues = collectWebsiteProductionBundleIssues({ graph });
      if (isEntry)
        assert.ok(issues.some((issue) => /runtime chunk.*must be dynamic-only/u.test(issue)));
      else assert.deepEqual(issues, []);
    });

const reviewedShaderProviders = [
  'packages/adapters/base/src/material/shader-webgl2.ts',
  'packages/adapters/base/src/material/shader-webgl2-host.ts',
];
const reviewedWcHelpers = [
  ...reviewedShaderProviders,
  'packages/adapters/base/src/host/synchronous-steps.ts',
  'packages/adapters/base/src/motion/web-motion-style-ownership.ts',
  'packages/adapters/base/src/platform/web-owned-decoration-stage.ts',
  'packages/adapters/base/src/platform/web-material-paint-reservation.ts',
  'packages/adapters/base/src/events/keyboard-press-owner.ts',
  'packages/adapters/base/src/events/pointer-sample.ts',
  'packages/adapters/base/src/platform/portal-direction.ts',
  'packages/adapters/web-component/src/focus-scope-targets.ts',
  'packages/adapters/web-component/src/native-focus-candidate.ts',
  'packages/adapters/web-component/src/keyed-meta-sources.ts',
  'packages/adapters/web-component/src/portal-conceal.ts',
  'packages/adapters/web-component/src/portal-mount.ts',
  'packages/adapters/web-component/src/shadow-color-scheme-environment.ts',
  'packages/adapters/web-component/src/shadow-inner-surface.ts',
  'packages/adapters/web-component/src/shadow-owner-shell.ts',
  'packages/adapters/web-component/src/shadow-percentage-source.ts',
  'packages/adapters/web-component/src/shadow-profile.ts',
  'packages/adapters/web-component/src/shadow-split-effects.ts',
  'packages/adapters/web-component/src/shadow-split-meta.ts',
  'packages/adapters/web-component/src/shadow-split-resources.ts',
  'packages/adapters/web-component/src/shadow-style-artifact.ts',
  'packages/adapters/web-component/src/shadow-stylesheet-owner.ts',
  'packages/adapters/web-component/src/shadow-text-control-surface.ts',
  'packages/adapters/base/src/gestures/web-axis-input-host.ts',
  'packages/adapters/base/src/gestures/web-move-click-arbitration.ts',
  'packages/adapters/base/src/motion/web-presence-presentation.ts',
  'packages/adapters/base/src/motion/web-resident-motion.ts',
  'packages/adapters/base/src/platform/portal-destination.ts',
  'packages/adapters/base/src/platform/portal-inline-size.ts',
  'packages/adapters/base/src/platform/web-owned-decoration-portal.ts',
  'packages/adapters/base/src/platform/web-owned-decoration.ts',
  'packages/adapters/base/src/platform/web-viewport-source.ts',
  'packages/adapters/web-component/src/native-text-layout.ts',
  'packages/adapters/web-component/src/owned-decoration.ts',
  'packages/adapters/web-component/src/owned-relocation.ts',
  'packages/adapters/web-component/src/runtime/focus-entry-observer.ts',
  'packages/adapters/web-component/src/runtime/focus-entry-selector.ts',
  'packages/adapters/web-component/src/runtime/focus-entry-window-watches.ts',
  'packages/adapters/web-component/src/runtime/scroll-target.ts',
];

test('the three reconciled WC leaves retain their exact existing source owners', () => {
  const edges = [
    ['host/view-epoch-owner.ts', 'host/synchronous-steps.ts'],
    ['motion/web-presence-presentation.ts', 'host/synchronous-steps.ts'],
    ['motion/web-presence-presentation.ts', 'motion/web-motion-style-ownership.ts'],
    ['motion/web-resident-motion.ts', 'motion/web-motion-style-ownership.ts'],
    ['platform/web-owned-decoration.ts', 'platform/web-owned-decoration-stage.ts'],
  ];
  const base = fileURLToPath(new URL('../../../packages/adapters/base/src/', import.meta.url));
  const parse = (file) =>
    ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const valueImports = (source) =>
    source.statements.filter(
      (node) =>
        ts.isImportDeclaration(node) &&
        !node.importClause?.isTypeOnly &&
        ts.isStringLiteral(node.moduleSpecifier)
    );
  for (const [owner, leaf] of edges) {
    const file = path.join(base, owner);
    const imports = valueImports(parse(file)).map((node) =>
      path.resolve(path.dirname(file), `${node.moduleSpecifier.text}.ts`)
    );
    assert.ok(
      imports.includes(path.join(base, leaf)),
      `${owner} must retain its direct ${leaf} edge`
    );
  }
  for (const leaf of new Set(edges.map(([, leaf]) => leaf))) {
    const source = parse(path.join(base, leaf));
    assert.deepEqual(valueImports(source), [], `${leaf} admits no further runtime dependency`);
    const dynamicImports = [];
    const visit = (node) => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
        dynamicImports.push(node);
      ts.forEachChild(node, visit);
    };
    visit(source);
    assert.deepEqual(dynamicImports, [], `${leaf} admits no lazy provider`);
  }
});

test('the public material reservation ref reaches one synchronous owner without optical geometry', () => {
  const base = fileURLToPath(new URL('../../../packages/adapters/base/src/', import.meta.url));
  const parse = (file) =>
    ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const index = parse(path.join(base, 'index.ts'));
  const owner = './platform/web-material-paint-reservation';
  const refExport = index.statements.find(
    (node) =>
      ts.isExportDeclaration(node) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause) &&
      node.exportClause.elements.some(
        (item) => item.name.text === 'createWebMaterialPaintReservationRef'
      )
  );
  assert.equal(refExport?.moduleSpecifier?.text, owner);
  const source = parse(path.join(base, `${owner}.ts`));
  const valueImports = source.statements.filter(
    (node) =>
      ts.isImportDeclaration(node) &&
      !node.importClause?.isTypeOnly &&
      ts.isStringLiteral(node.moduleSpecifier)
  );
  assert.deepEqual(
    valueImports.map((node) => node.moduleSpecifier.text),
    ['@proto.ui/module-feedback']
  );
  assert.deepEqual(
    valueImports[0].importClause.namedBindings.elements.map((node) => node.name.text),
    ['prepareMaterialPaintReservationPart']
  );
  const legacy = parse(path.join(base, 'material/paint-reservation.ts'));
  const dependency = legacy.statements.find(
    (node) =>
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '../platform/web-material-paint-reservation'
  );
  assert.ok(dependency, 'lazy geometry must read the same physical owner');
});

const siteOwners = [
  ['UiLibraryGallery.astro', 'library-card-client.ts'],
  ['Homepage/HomepageRuntime.astro', 'Homepage/homepage-runtime-client.ts'],
  ['override/Header.astro', 'site-header-surface.ts'],
  ['override/Search.astro', 'site-search-commands.ts'],
  ['SiteCopyBootstrap.astro', 'site-copy-client.ts'],
  ['SiteTypographyBootstrap.astro', 'site-typography-client.ts'],
];
for (const [entry, owner] of siteOwners) {
  function siteGraph() {
    const graph = graphFixture();
    const facade = `apps/www/src/components/${entry}?astro&type=script&index=0&lang.ts`;
    const root =
      graph.chunks.find((item) => item.facadeModuleId === facade) ??
      chunk('_astro/site-owner.js', {
        isEntry: true,
        facadeModuleId: facade,
        imports: ['_astro/site-shadcn-controls.js'],
      });
    if (!graph.chunks.includes(root)) graph.chunks.push(root);
    root.moduleIds.push(`apps/www/src/components/${owner}`);
    root.imports.push('_astro/shared-renderer.js');
    graph.chunks.push(
      chunk('_astro/shared-renderer.js', {
        moduleIds: ['apps/www/src/components/PrototypePreviewer/demo-renderer.ts'],
        dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
      })
    );
    graph.modules = graph.chunks
      .flatMap((item) => item.moduleIds)
      .map((id) => ({
        id,
        imports: [],
        dynamicImports: [],
      }));
    graph.modules.find((item) => item.id.endsWith('/demo-renderer.ts')).dynamicImports = [
      'react',
      'vue',
      'vue2',
    ].map((family) => `apps/www/src/components/PrototypePreviewer/runtimes/${family}-runtime.ts`);
    for (const family of ['react', 'vue', 'vue2']) {
      const runtime = `apps/www/src/components/PrototypePreviewer/runtimes/${family}-runtime.ts`;
      graph.modules.find((item) => item.id === runtime).imports = graph.chunks
        .find((item) => item.fileName === `_astro/${family}.js`)
        .moduleIds.filter((id) => id !== runtime);
    }
    return { graph, root };
  }
  function addReviewedBridgeTarget(graph, target) {
    const bridge = graph.chunks.find((item) => item.fileName === '_astro/site-shadcn-controls.js');
    bridge.moduleIds.push(target);
    graph.modules.push({ id: target, imports: [], dynamicImports: [] });
    graph.modules
      .find((item) => item.id === 'apps/www/src/components/site-shadcn-controls.ts')
      .imports.push(target);
    return bridge;
  }
  test(`tree-shaken barrel: ${entry} retains source ownership without inventing emitted shader`, () => {
    const { graph, root } = siteGraph();
    const base = 'packages/adapters/base/src/index.ts';
    const shader = 'packages/adapters/base/src/material/shader-scene-host.ts';
    const bridge = addReviewedBridgeTarget(graph, base);
    bridge.moduleIds.push(shader);
    graph.modules.push({ id: shader, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === base).imports.push(shader);
    root.moduleIds.push(root.facadeModuleId);
    graph.modules.push({
      id: root.facadeModuleId,
      imports: ['apps/www/src/components/site-shadcn-controls.ts'],
      dynamicImports: [],
    });
    recordRenderedModules(bridge, { [shader]: removedModule() });
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    bridge.moduleRenderInfo[shader].renderedLength = 1;
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(shader)
      )
    );
  });
  test(`bridge origin: ${entry} admits the exact WC shader provider chain`, () => {
    const { graph } = siteGraph();
    const modules = 'packages/adapters/web-component/src/runtime/modules.ts';
    const [provider, host] = reviewedShaderProviders;
    const bridge = addReviewedBridgeTarget(graph, modules);
    bridge.moduleIds.push(provider, host);
    graph.modules.push(
      { id: provider, imports: [host], dynamicImports: [] },
      { id: host, imports: [], dynamicImports: [] }
    );
    graph.modules.find((item) => item.id === modules).imports.push(provider);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    // A nearby legacy material program has not acquired this owner allowance.
    const adjacent = 'packages/adapters/base/src/material/program.ts';
    bridge.moduleIds.push(adjacent);
    graph.modules.push({ id: adjacent, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === provider).imports.push(adjacent);
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(adjacent)
      )
    );
  });
  for (const target of reviewedShaderProviders) {
    const forms =
      owner === 'library-card-client.ts'
        ? ['query API lookalike']
        : ['direct owner', 'query API lookalike'];
    for (const form of forms) {
      test(`bridge origin: ${entry} rejects ${form} shader access: ${target}`, () => {
        const { graph, root } = siteGraph();
        addReviewedBridgeTarget(graph, target);
        const importer =
          form === 'direct owner'
            ? `apps/www/src/components/${owner}`
            : 'apps/www/src/components/site-shadcn-controls.ts?foreign';
        let source = graph.modules.find((item) => item.id === importer);
        if (!source) {
          source = { id: importer, imports: [], dynamicImports: [] };
          graph.modules.push(source);
          root.moduleIds.push(importer);
        }
        source.imports.push(target);
        const issues = collectWebsiteProductionBundleIssues({ graph });
        assert.ok(
          issues.some((issue) => issue.includes('unowned importer edge') && issue.includes(target)),
          issues.join('\n')
        );
      });
    }
  }
  test(`bridge origin: ${entry} admits router-owned pointer contact transitively`, () => {
    const { graph } = siteGraph();
    const router = 'packages/adapters/base/src/events/web-event-router.ts';
    const contact = 'packages/adapters/base/src/events/pointer-contact.ts';
    const bridge = addReviewedBridgeTarget(graph, router);
    bridge.moduleIds.push(contact);
    graph.modules.push({ id: contact, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === router).imports.push(contact);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    const unknown = 'packages/adapters/base/src/events/pointer-contact-unreviewed.ts';
    bridge.moduleIds.push(unknown);
    graph.modules.push({ id: unknown, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === router).imports.push(unknown);
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(unknown)
      )
    );
  });
  test(`bridge origin: ${entry} admits the exact WC-owned color scheme provider transitively`, () => {
    const { graph } = siteGraph();
    const adapter = 'packages/adapters/web-component/src/adapt.ts';
    const source = 'packages/adapters/web-component/src/color-scheme-source.ts';
    const bridge = addReviewedBridgeTarget(graph, adapter);
    bridge.moduleIds.push(source);
    graph.modules.push({ id: source, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === adapter).imports.push(source);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    // Reviewing this exact provider never admits adjacent or similarly named helpers.
    const unknown = 'packages/adapters/web-component/src/color-scheme-source-unreviewed.ts';
    bridge.moduleIds.push(unknown);
    graph.modules.push({ id: unknown, imports: [], dynamicImports: [] });
    graph.modules.find((item) => item.id === adapter).imports.push(unknown);
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(unknown)
      )
    );
  });
  for (const target of [
    'packages/adapters/base/src/events/pointer-contact.ts',
    ...reviewedWcHelpers,
    'packages/adapters/web-component/src/color-scheme-source.ts',
    'packages/adapters/web-component/src/adapt.ts',
    'packages/adapters/web-component/src/material/owned-texture-sink.ts',
    'packages/adapters/web-component/src/runtime/experimental-visual-consumer.ts',
    'packages/adapters/web-component/src/visual-surface.ts',
  ]) {
    for (const placement of ['owner', 'bridge', 'renderer']) {
      for (const field of ['imports', 'dynamicImports']) {
        test(`bridge origin: ${entry} rejects ${placement} ${field} bypass to ${target}`, () => {
          const { graph, root } = siteGraph();
          const bridge = addReviewedBridgeTarget(graph, target);
          assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
          const container =
            placement === 'owner'
              ? root
              : placement === 'bridge'
                ? bridge
                : graph.chunks.find((item) => item.fileName === '_astro/shared-renderer.js');
          const foreign = 'apps/www/src/components/unrelated-bridge-feature.ts';
          container.moduleIds.push(foreign);
          graph.modules.push({ id: foreign, imports: [], dynamicImports: [], [field]: [target] });
          assert.ok(
            collectWebsiteProductionBundleIssues({ graph }).some(
              (issue) =>
                issue.includes('unowned importer edge') &&
                issue.includes(foreign) &&
                issue.includes(target)
            )
          );
        });
      }
    }
  }
  for (const api of ['site-shadcn-controls.ts', 'library-card-client.ts']) {
    test(`bridge origin: ${entry} accepts exact ${api} and its helper but rejects helper bypass`, () => {
      const { graph, root } = siteGraph();
      const target = 'packages/adapters/web-component/src/adapt.ts';
      const bridge = addReviewedBridgeTarget(graph, target);
      const id = `apps/www/src/components/${api}`;
      let ownerRecord = graph.modules.find((item) => item.id === id);
      if (!ownerRecord) {
        ownerRecord = { id, imports: [], dynamicImports: [] };
        graph.modules.push(ownerRecord);
        bridge.moduleIds.push(id);
      }
      const helper = 'apps/www/src/components/reviewed-bridge-helper.ts';
      bridge.moduleIds.push(helper);
      graph.modules.push({ id: helper, imports: [target], dynamicImports: [] });
      ownerRecord.imports.push(helper);
      graph.modules.find((item) => item.id === `apps/www/src/components/${owner}`).imports.push(id);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
      const foreign = 'apps/www/src/components/unrelated-helper-caller.ts';
      root.moduleIds.push(foreign);
      graph.modules.push({ id: foreign, imports: [helper], dynamicImports: [] });
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes(foreign) && issue.includes(target)
        )
      );
    });
    test(`bridge origin: ${entry} rejects ${api} query lookalike`, () => {
      const { graph, root } = siteGraph();
      const target = 'packages/adapters/web-component/src/adapt.ts';
      addReviewedBridgeTarget(graph, target);
      const id = `apps/www/src/components/${api}?foreign`;
      root.moduleIds.push(id);
      graph.modules.push({ id, imports: [target], dynamicImports: [] });
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes(id) && issue.includes(target)
        )
      );
    });
  }
  for (const retiredApi of ['site-native-controls.ts']) {
    test(`bridge origin: ${entry} rejects retired adapter API ${retiredApi}`, () => {
      const { graph, root } = siteGraph();
      const target = 'packages/adapters/web-component/src/adapt.ts';
      addReviewedBridgeTarget(graph, target);
      const id = `apps/www/src/components/${retiredApi}`;
      let source = graph.modules.find((item) => item.id === id);
      if (!source) {
        source = { id, imports: [], dynamicImports: [] };
        graph.modules.push(source);
        root.moduleIds.push(id);
      }
      source.imports.push(target);
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes(id) && issue.includes(target)
        )
      );
    });
  }
  test(`bridge origin: ${entry} does not let controls API acquire an unreviewed framework target`, () => {
    const { graph, root } = siteGraph();
    const target = 'packages/adapters/web-component/src/adapt.ts';
    addReviewedBridgeTarget(graph, target);
    const api = graph.modules.find(
      (item) => item.id === 'apps/www/src/components/site-shadcn-controls.ts'
    );
    api.dynamicImports.push('packages/adapters/react/src/index.ts');
    root.dynamicImports.push('_astro/react.js');
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) =>
          issue.includes('site-shadcn-controls.ts') &&
          issue.includes('packages/adapters/react/src/index.ts')
      )
    );
  });
  test(`bridge origin: ${entry} permits an unemitted foreign record and inert cycle`, () => {
    const { graph } = siteGraph();
    const target = 'packages/adapters/web-component/src/adapt.ts';
    addReviewedBridgeTarget(graph, target);
    graph.modules.push(
      { id: 'unemitted-one', imports: ['unemitted-two', target], dynamicImports: [] },
      { id: 'unemitted-two', imports: ['unemitted-one'], dynamicImports: [] }
    );
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  test(`site runtime exact owner: ${entry}`, () => {
    const { graph } = siteGraph();
    assert.doesNotThrow(() => validateWebsiteProductionBundle({ graph }));
  });
  for (const placement of ['renderer', 'runtime', 'runtime-static-helper']) {
    test(`site module ownership: ${entry} rejects shared ${placement} foreign adapter edge`, () => {
      const { graph } = siteGraph();
      const renderer = graph.chunks.find((item) => item.fileName === '_astro/shared-renderer.js');
      const runtime = graph.chunks.find((item) => item.fileName === '_astro/react.js');
      let importer = placement === 'renderer' ? renderer : runtime;
      if (placement === 'runtime-static-helper') {
        importer = chunk('_astro/shared-helper.js');
        graph.chunks.push(importer);
        runtime.imports.push(importer.fileName);
      }
      const foreign = 'apps/www/src/components/unrelated-feature.ts';
      const adapter = 'packages/adapters/react/src/unreviewed.ts';
      importer.moduleIds.push(foreign);
      importer.dynamicImports.push('_astro/unreviewed.js');
      graph.chunks.push(
        chunk('_astro/unreviewed.js', { isDynamicEntry: true, moduleIds: [adapter] })
      );
      graph.modules.push(
        { id: foreign, imports: [], dynamicImports: [adapter] },
        { id: adapter, imports: [], dynamicImports: [] }
      );
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('outside its renderer closure') && issue.includes(adapter)
        )
      );
    });
  }
  for (const placement of ['renderer', 'runtime', 'helper']) {
    for (const field of ['imports', 'dynamicImports']) {
      for (const targetKind of ['adapter', 'runtime', 'shared-barrel']) {
        test(`site importer edge: ${entry} rejects ${placement} ${field} to existing ${targetKind}`, () => {
          const { graph } = siteGraph();
          const renderer = graph.chunks.find(
            (item) => item.fileName === '_astro/shared-renderer.js'
          );
          const runtime = graph.chunks.find((item) => item.fileName === '_astro/react.js');
          let shared = placement === 'renderer' ? renderer : runtime;
          if (placement === 'helper') {
            shared = chunk('_astro/helper.js');
            graph.chunks.push(shared);
            runtime.imports.push(shared.fileName);
          }
          const foreign = 'apps/www/src/components/unrelated-feature.ts';
          const adapterId = 'packages/adapters/react/src/index.ts';
          const runtimeId = 'apps/www/src/components/PrototypePreviewer/runtimes/react-runtime.ts';
          let target = targetKind === 'runtime' ? runtimeId : adapterId;
          if (targetKind === 'shared-barrel') {
            target = 'apps/www/src/components/runtime-barrel.ts';
            runtime.moduleIds.push(target);
            graph.modules.push({ id: target, imports: [adapterId], dynamicImports: [] });
            graph.modules.find((item) => item.id === runtimeId).imports.push(target);
          }
          shared.moduleIds.push(foreign);
          shared[field].push(runtime.fileName);
          graph.modules.push({ id: foreign, imports: [], dynamicImports: [], [field]: [target] });
          assert.ok(
            collectWebsiteProductionBundleIssues({ graph }).some(
              (issue) =>
                issue.includes('unowned importer edge') &&
                issue.includes(foreign) &&
                issue.includes(adapterId)
            )
          );
        });
      }
    }
  }
  test(`site importer edge: ${entry} rejects owner bypass directly to existing Adapter`, () => {
    const { graph, root } = siteGraph();
    const ownerId = `apps/www/src/components/${owner}`;
    graph.modules
      .find((item) => item.id === ownerId)
      .dynamicImports.push('packages/adapters/react/src/index.ts');
    root.dynamicImports.push('_astro/react.js');
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(ownerId)
      )
    );
  });
  test(`site importer edge: ${entry} preserves renderer API boundary and inert cycles`, () => {
    const { graph } = siteGraph();
    const renderer = graph.chunks.find((item) => item.fileName === '_astro/shared-renderer.js');
    const one = 'apps/www/src/components/inert-one.ts',
      two = 'apps/www/src/components/inert-two.ts';
    renderer.moduleIds.push(one, two);
    graph.modules.push(
      { id: one, imports: [two], dynamicImports: [] },
      {
        id: two,
        imports: [one, 'apps/www/src/components/PrototypePreviewer/demo-renderer.ts'],
        dynamicImports: [],
      }
    );
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  test(`site importer edge: ${entry} rejects missing co-located importer provenance`, () => {
    const { graph } = siteGraph();
    graph.chunks
      .find((item) => item.fileName === '_astro/shared-renderer.js')
      .moduleIds.push('apps/www/src/components/unrecorded.ts');
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
        issue.includes('module-edge provenance')
      )
    );
  });
  test(`site importer edge: ${entry} renderer query lookalike is not an API boundary`, () => {
    const { graph } = siteGraph();
    const id = 'apps/www/src/components/PrototypePreviewer/demo-renderer.ts?foreign';
    graph.chunks.find((item) => item.fileName === '_astro/shared-renderer.js').moduleIds.push(id);
    graph.modules.push({
      id,
      imports: [],
      dynamicImports: ['packages/adapters/react/src/index.ts'],
    });
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) => issue.includes('unowned importer edge') && issue.includes(id)
      )
    );
  });
  for (const defect of ['missing', 'duplicate', 'dangling', 'malformed', 'missing-renderer']) {
    test(`site module provenance: ${entry} rejects ${defect}`, () => {
      const { graph } = siteGraph();
      if (defect === 'missing') delete graph.modules;
      if (defect === 'duplicate') graph.modules.push(graph.modules[0]);
      if (defect === 'dangling') graph.modules[0].imports.push('missing-module');
      if (defect === 'malformed') graph.modules[0].imports = 'not-an-array';
      if (defect === 'missing-renderer')
        graph.modules = graph.modules.filter((item) => !item.id.endsWith('/demo-renderer.ts'));
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          issue.includes('module-edge provenance')
        )
      );
    });
  }
  test(`site module ownership: ${entry} allows unrelated inert co-location`, () => {
    const { graph } = siteGraph();
    graph.chunks
      .find((item) => item.fileName === '_astro/shared-renderer.js')
      .moduleIds.push('apps/www/src/components/inert-feature.ts');
    graph.modules.push({
      id: 'apps/www/src/components/inert-feature.ts',
      imports: [],
      dynamicImports: [],
    });
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  for (const defect of [
    'missing owner',
    'missing renderer',
    'copied facade',
    'static framework',
    'unowned dynamic adapter',
  ]) {
    test(`site runtime boundary: ${entry} rejects ${defect}`, () => {
      const { graph, root } = siteGraph();
      if (defect === 'missing owner') root.moduleIds = [];
      if (defect === 'missing renderer')
        graph.chunks.find((item) => item.fileName === '_astro/shared-renderer.js').moduleIds = [];
      if (defect === 'copied facade')
        root.facadeModuleId = root.facadeModuleId.replace(entry, `Copied${entry}`);
      if (defect === 'static framework') root.imports.push('_astro/react.js');
      if (defect === 'unowned dynamic adapter') {
        root.dynamicImports.push('_astro/unowned.js');
        graph.chunks.push(
          chunk('_astro/unowned.js', {
            isDynamicEntry: true,
            moduleIds: ['packages/adapters/react/src/unreviewed.ts'],
          })
        );
      }
      const issues = collectWebsiteProductionBundleIssues({ graph });
      assert.ok(
        issues.some((issue) => /Website.*(?:forbidden|outside its renderer closure)/u.test(issue)),
        issues.join('\n')
      );
    });
  }
}
test('accepts exact runtime facade identities with the same module-level evidence', () => {
  const graph = graphFixture();
  for (const runtime of ['react', 'vue', 'vue2']) {
    graph.chunks.find((item) => item.fileName === `_astro/${runtime}.js`).facadeModuleId =
      `apps/www/src/components/PrototypePreviewer/runtimes/${runtime}-runtime.ts`;
  }
  assert.doesNotThrow(() => validateWebsiteProductionBundle({ graph }));
});

test('rejects a runtime facade paired with another runtime source identity', () => {
  const graph = graphFixture();
  graph.chunks.find((item) => item.fileName === '_astro/react.js').facadeModuleId =
    'apps/www/src/components/PrototypePreviewer/runtimes/vue-runtime.ts';
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some(
      (issue) => issue.includes('react-runtime.ts') && issue.includes('found 0')
    )
  );
});

for (const moduleId of [
  ...reviewedWcHelpers,
  'packages/adapters/web-component/src/material/owned-texture-sink.ts',
  'packages/adapters/web-component/src/runtime/experimental-visual-consumer.ts',
  'packages/adapters/web-component/src/visual-surface.ts',
]) {
  test(`accepted WC support stays in exact bridge: ${moduleId}`, () => {
    const graph = graphFixture();
    graph.chunks
      .find((item) => item.fileName === '_astro/site-shadcn-controls.js')
      .moduleIds.push(moduleId);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  for (const placement of ['sibling', 'bridge-dependency', 'lookalike']) {
    test(`accepted WC support rejects ${placement}: ${moduleId}`, () => {
      const graph = graphFixture();
      const bridge = graph.chunks.find(
        (item) => item.fileName === '_astro/site-shadcn-controls.js'
      );
      if (placement === 'lookalike')
        bridge.moduleIds.push(moduleId.replace('.ts', '-unreviewed.ts'));
      else {
        graph.chunks.push(chunk('_astro/foreign-support.js', { moduleIds: [moduleId] }));
        (placement === 'sibling' ? graph.chunks[0] : bridge).imports.push(
          '_astro/foreign-support.js'
        );
      }
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          issue.includes('statically reaches forbidden')
        )
      );
    });
  }
}

test('Bootstrap state-controls admission is exact and keeps frameworks lazy', () => {
  const graph = graphFixture();
  const route = graph.chunks.find(
    (entry) => entry.fileName === '_astro/bootstrap-state-controls.js'
  );
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  route.imports.push('_astro/react.js');
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('statically includes the react Adapter')
    )
  );
  route.imports.pop();
  route.facadeModuleId =
    'apps/www/src/pages/en/test/copied-bootstrap-state-controls.astro?astro&type=script&index=0&lang.ts';
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
      issue.includes('Website shell entry')
    )
  );
});

function liquidStateControlsGraph() {
  const graph = graphFixture();
  graph.chunks.push(
    chunk('_astro/liquid-glass-state-controls.js', {
      isEntry: true,
      facadeModuleId:
        'apps/www/src/pages/en/test/liquid-glass-state-controls.astro?astro&type=script&index=0&lang.ts',
      imports: ['_astro/wc-host.js'],
      dynamicImports: ['_astro/react.js', '_astro/vue.js', '_astro/vue2.js'],
      moduleIds: ['apps/www/src/pages/en/test/liquid-glass-state-controls.astro'],
    })
  );
  return graph;
}

test('Sprint 6 Liquid state-controls admits the exact four-runtime demonstration', () => {
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph: liquidStateControlsGraph() }), []);
});

for (const scenario of ['static-react', 'copied-entry', 'ordinary-shell-import']) {
  test(`Sprint 6 Liquid state-controls still rejects ${scenario}`, () => {
    const graph = liquidStateControlsGraph();
    const entry = graph.chunks.find(
      (candidate) => candidate.fileName === '_astro/liquid-glass-state-controls.js'
    );
    if (scenario === 'static-react') entry.imports.push('_astro/react.js');
    else if (scenario === 'copied-entry')
      entry.facadeModuleId =
        'apps/www/src/pages/en/test/copied-liquid-glass-state-controls.astro?astro&type=script&index=0&lang.ts';
    else graph.chunks[0].imports.push(entry.fileName);
    const issues = collectWebsiteProductionBundleIssues({ graph });
    assert.ok(
      issues.some((issue) =>
        scenario === 'static-react'
          ? issue.includes('liquid-glass-state-controls.astro') &&
            issue.includes('statically includes the react Adapter')
          : issue.includes('Website shell entry') && issue.includes('reaches forbidden')
      ),
      issues.join('\n')
    );
  });
}

for (const diagnostic of ['liquid-tint-stage-diagnostic', 'liquid-visible-refraction-diagnostic']) {
  test(`Sprint 6 fixture classification retains static Adapter rejection for ${diagnostic}`, () => {
    const graph = graphFixture();
    const facade = `apps/www/src/pages/en/test/${diagnostic}.astro?astro&type=script&index=0&lang.ts`;
    const producer = `apps/www/test/fixtures/${diagnostic}.ts`;
    const program = 'packages/adapters/base/src/material/program.ts';
    graph.chunks.push(
      chunk(`_astro/${diagnostic}.js`, {
        isEntry: true,
        facadeModuleId: facade,
        moduleIds: [facade, producer, program],
      })
    );
    graph.modules = [
      { id: facade, imports: [producer], dynamicImports: [] },
      { id: producer, imports: [program], dynamicImports: [] },
      { id: program, imports: [], dynamicImports: [] },
    ];
    // Complete owner provenance makes this a material bypass control, rather
    // than an incidental rejection of missing module metadata.
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    graph.modules[0].imports.push(program);
    const issues = collectWebsiteProductionBundleIssues({ graph });
    assert.deepEqual(issues, [
      `material diagnostic entry \`${facade}\` bypasses its exact producer: ${program}`,
    ]);
  });
}

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const configSource = ts.createSourceFile(
  'astro.config.mjs',
  fs.readFileSync(path.join(repositoryRoot, 'apps/www/astro.config.mjs'), 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS
);
const normalizeFunction = configSource.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'normalizedBundleModuleId'
);
assert.ok(normalizeFunction);
const normalizeBundleId = vm.runInNewContext(`(${normalizeFunction.getText(configSource)})`, {
  path,
  repositoryRoot,
});
test('the canonical graph producer retains exact per-chunk zero-render evidence and source edges', () => {
  const producer = configSource.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'websiteBundleGraphPlugin'
  );
  assert.ok(producer);
  const createPlugin = vm.runInNewContext(`(${producer.getText(configSource)})`, {
    normalizedBundleModuleId: normalizeBundleId,
  });
  const plugin = createPlugin();
  plugin.configResolved({ build: { ssr: false } });
  const base = 'packages/adapters/base/src/index.ts';
  const shader = 'packages/adapters/base/src/material/shader-scene-host.ts';
  let asset;
  plugin.generateBundle.call(
    {
      emitFile(value) {
        asset = value;
      },
      getModuleIds: () => [base, shader],
      getModuleInfo: (id) => ({
        importedIds: id === base ? [shader] : [],
        dynamicallyImportedIds: [],
      }),
    },
    {},
    {
      bridge: {
        type: 'chunk',
        ...chunk('_astro/bridge.js'),
        modules: {
          [base]: { renderedLength: 0, renderedExports: [], removedExports: [] },
          [shader]: removedModule(),
        },
      },
    }
  );
  assert.equal(asset.fileName, 'proto-ui-bundle-graph.json');
  const graph = JSON.parse(asset.source);
  assert.deepEqual(graph.chunks[0].moduleRenderInfo[shader], removedModule());
  assert.ok(graph.chunks[0].moduleIds.includes(shader));
  assert.deepEqual(graph.modules.find((record) => record.id === base).imports, [shader]);
});

test('bundle graph keeps virtual dependency IDs portable and distinct', () => {
  const dependency = 'node_modules/.pnpm/react@18.3.1/node_modules/react/index.js';
  const absolute = path.join(repositoryRoot, dependency);
  const query = '?commonjs-module';
  assert.equal(normalizeBundleId(`\0${absolute}${query}`), `virtual:${dependency}${query}`);
  assert.equal(normalizeBundleId(`${absolute}${query}`), `${dependency}${query}`);
  assert.equal(normalizeBundleId('\0commonjsHelpers.js'), 'virtual:commonjsHelpers.js');
  assert.equal(normalizeBundleId(null), null);
});

const chunkFunction = configSource.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'websiteManualChunk'
);
assert.ok(chunkFunction);
const classifyChunk = vm.runInNewContext(`(${chunkFunction.getText(configSource)})`, {
  normalizedBundleModuleId: (id) => id,
});
const configDefinition = configSource.statements.find(ts.isExportAssignment).expression
  .arguments[0];
const propertyValue = (object, name) =>
  object.properties.find((property) => property.name?.getText(configSource) === name)?.initializer;
const configuredOutput = ['vite', 'build', 'rollupOptions', 'output'].reduce(
  propertyValue,
  configDefinition
);
const outputOptions = vm.runInNewContext(`(${configuredOutput.getText(configSource)})`, {
  websiteManualChunk: classifyChunk,
});
const clientChunkImport = configSource.statements.find(
  (node) =>
    ts.isImportDeclaration(node) &&
    node.moduleSpecifier.text === './scripts/client-chunk-isolation.mjs'
);
const clientChunkFactoryName = clientChunkImport?.importClause?.namedBindings?.elements.find(
  (binding) => (binding.propertyName ?? binding.name).text === 'websiteClientChunkIsolation'
)?.name.text;
const clientChunkIntegrationCall = propertyValue(configDefinition, 'integrations').elements.find(
  (node) =>
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === clientChunkFactoryName &&
    node.arguments.length === 0
);
const { websiteClientChunkIsolation } = await import(
  new URL('../../../apps/www/scripts/client-chunk-isolation.mjs', import.meta.url)
);
const clientChunkIntegration = clientChunkIntegrationCall ? websiteClientChunkIsolation() : null;

// Execute the installed Website bundler: a classifier returning undefined does
// not by itself stop Rollup from moving a barrel's dependencies into its chunk.
const wwwRequire = createRequire(new URL('../../../apps/www/package.json', import.meta.url));
const astroRoot = path.dirname(wwwRequire.resolve('astro/package.json'));
const astroRequire = createRequire(path.join(astroRoot, 'package.json'));
const { rollup } = astroRequire('rollup');
const { runHookBuildSetup } = await import(
  pathToFileURL(path.join(astroRoot, 'dist/integrations/hooks.js'))
);
const { Logger } = await import(pathToFileURL(path.join(astroRoot, 'dist/core/logger/core.js')));
async function outputOptionsForTarget(target) {
  const config = await runHookBuildSetup({
    config: { integrations: clientChunkIntegration ? [clientChunkIntegration] : [] },
    vite: { build: { ssr: target === 'server', rollupOptions: { output: { ...outputOptions } } } },
    pages: new Map(),
    target,
    logger: new Logger({ level: 'silent', dest: { write() {} } }),
  });
  return config.build.rollupOptions.output;
}
const optionalSceneModule = 'packages/adapters/base/src/material/shader-scene-host.ts';
async function buildOptionalSceneFixture(
  lazy,
  overrides = {},
  target = 'client',
  { reexportScene = false } = {}
) {
  const header = 'apps/www/src/components/override/Header.astro';
  const controls = 'apps/www/src/components/site-shadcn-controls.ts';
  const barrel = 'packages/adapters/base/src/index.ts';
  const host = 'packages/adapters/base/src/host/adapter-host.ts';
  const preview = 'apps/www/src/components/PrototypePreviewer/preview-material-scene.ts';
  const files = new Map([
    [
      header,
      `import { mount } from '${controls}'; export const ready = mount();` +
        (lazy ? ` export const loadScene = () => import('${preview}');` : ''),
    ],
    [controls, `export { mount } from '${barrel}';`],
    [barrel, `export { mount } from '${host}'; export { scene } from '${optionalSceneModule}';`],
    [host, 'export function mount() { return "ordinary-control"; }'],
    [optionalSceneModule, 'export function scene() { return "optional-scene-code"; }'],
    [preview, `import { scene } from '${optionalSceneModule}'; export const render = scene;`],
  ]);
  if (reexportScene) {
    const shared = 'packages/adapters/base/src/material/shader-webgl2-host.ts';
    files.set(
      host,
      `import { webgl } from '${shared}'; export function mount() { return webgl(); }`
    );
    files.set(
      optionalSceneModule,
      `import { webgl } from '${shared}'; export function scene() { return "optional-scene-code" + webgl(); }`
    );
    files.set(shared, 'export function webgl() { return "shared-host"; }');
    files.set(preview, `export { scene as render } from '${optionalSceneModule}';`);
  }
  const bundle = await rollup({
    input: header,
    plugins: [
      {
        name: 'optional-scene-regression-fixture',
        resolveId: (id) => (files.has(id) ? id : null),
        load: (id) => files.get(id) ?? null,
      },
    ],
  });
  try {
    return (
      await bundle.generate({
        format: 'es',
        ...(await outputOptionsForTarget(target)),
        ...overrides,
      })
    ).output;
  } finally {
    await bundle.close();
  }
}

test('Astro applies explicit manual chunks only to the client build', async () => {
  assert.equal(outputOptions.onlyExplicitManualChunks, undefined);
  assert.ok(clientChunkIntegration, 'The client boundary must be installed in the actual config.');
  const server = await outputOptionsForTarget('server');
  assert.deepEqual(server, { ...outputOptions });
  const client = await outputOptionsForTarget('client');
  assert.deepEqual(client, { ...outputOptions, onlyExplicitManualChunks: true });
  assert.deepEqual(await outputOptionsForTarget('server'), server);
  assert.equal(outputOptions.onlyExplicitManualChunks, undefined);

  const actual = await buildOptionalSceneFixture(true, {}, 'server');
  const baseline = await buildOptionalSceneFixture(
    true,
    { onlyExplicitManualChunks: false },
    'server'
  );
  assert.deepEqual(actual, baseline, 'Server grouping must retain the baseline Rollup strategy.');
});

test('manual chunks exclude an unreferenced scene from the emitted control graph', async () => {
  const inherited = await buildOptionalSceneFixture(false, { onlyExplicitManualChunks: false });
  const oldScene = inherited.find((output) => optionalSceneModule in (output.modules ?? {}));
  assert.ok(oldScene, 'The old grouping must reproduce the empty eager module record.');
  assert.equal(oldScene.modules[optionalSceneModule].renderedLength, 0);
  assert.equal(oldScene.modules[optionalSceneModule].code, null);
  assert.ok(inherited.every((output) => !output.code.includes('optional-scene-code')));

  const actual = await buildOptionalSceneFixture(false);
  assert.ok(actual.every((output) => !(optionalSceneModule in output.modules)));
  assert.deepEqual(
    actual.map((output) => output.code),
    inherited.map((output) => output.code),
    'Removing an empty graph record must not be confused with removing emitted shader code.'
  );
});

test('manual chunks retain a reached optional scene only in its lazy consumer', async () => {
  const inherited = await buildOptionalSceneFixture(true, { onlyExplicitManualChunks: false });
  const previousBridge = inherited.find((output) => output.name === 'site-shadcn-controls');
  assert.ok(previousBridge.modules[optionalSceneModule].renderedLength > 0);

  const actual = await buildOptionalSceneFixture(true);
  const bridge = actual.find((output) => output.name === 'site-shadcn-controls');
  const scene = actual.find((output) => optionalSceneModule in output.modules);
  assert.ok(scene?.isDynamicEntry);
  assert.ok(scene.modules[optionalSceneModule].renderedLength > 0);
  assert.ok(!(optionalSceneModule in bridge.modules));
  const chunks = new Map(actual.map((output) => [output.fileName, output]));
  const pending = actual.filter((output) => output.isEntry).map((output) => output.fileName);
  const staticChunks = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (staticChunks.has(file)) continue;
    staticChunks.add(file);
    pending.push(...chunks.get(file).imports);
  }
  assert.ok(!staticChunks.has(scene.fileName), 'No eager chunk may import the optional scene.');
});

function staticChunkClosure(output, roots = output.filter((chunk) => chunk.isEntry)) {
  const chunks = new Map(output.map((chunk) => [chunk.fileName, chunk]));
  const pending = roots.map((chunk) => chunk.fileName);
  const visited = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    const chunk = chunks.get(file);
    assert.ok(chunk, `The static dependency ${file} must exist in the emitted graph.`);
    visited.add(file);
    pending.push(...chunk.imports);
  }
  return [...visited].map((file) => chunks.get(file));
}

test('manual chunks keep a pure scene re-export lazy with a shared eager host', async () => {
  const fixture = { reexportScene: true };
  assert.equal(
    classifyChunk('packages/adapters/base/src/material/shader-webgl2-host.ts'),
    'site-shadcn-controls'
  );
  for (const manualChunks of [
    classifyChunk,
    (id) => (id === optionalSceneModule ? 'site-optional-scene' : classifyChunk(id)),
  ]) {
    const inherited = await buildOptionalSceneFixture(
      true,
      { manualChunks, onlyExplicitManualChunks: false },
      'client',
      fixture
    );
    const eagerScene = staticChunkClosure(inherited).find(
      (chunk) => chunk.modules[optionalSceneModule]?.renderedLength > 0
    );
    assert.ok(
      eagerScene,
      'Both implicit grouping and the exact named-scene alternative must reproduce eager retained code.'
    );
  }

  const actual = await buildOptionalSceneFixture(true, {}, 'client', fixture);
  const scene = actual.find((chunk) => chunk.modules[optionalSceneModule]?.renderedLength > 0);
  assert.ok(scene, 'The lazy consumer must retain the actual scene implementation.');
  const eager = staticChunkClosure(actual);
  assert.ok(!eager.includes(scene), 'The Header static closure must not load the scene.');
  const lazyFiles = new Set(eager.flatMap((chunk) => chunk.dynamicImports));
  assert.ok(lazyFiles.size > 0, 'The dynamic consumer must remain a real import.');
  const lazy = staticChunkClosure(
    actual,
    actual.filter((chunk) => lazyFiles.has(chunk.fileName))
  );
  assert.ok(lazy.includes(scene), 'The dynamic consumer closure must reach the scene.');
});

async function buildConceptFixture(manualChunks) {
  const framePath = 'apps/www/src/components/override/PageFrame.astro';
  const frame = `${framePath}?astro&type=script&index=1&lang.ts`;
  const concept = 'apps/www/src/scripts/proto-concept.ts';
  const data = 'apps/www/src/data/concepts.ts';
  const frameSource = fs.readFileSync(path.join(repositoryRoot, framePath), 'utf8');
  const conceptScript = [...frameSource.matchAll(/<script>([\s\S]*?)<\/script>/gu)]
    .map((match) => match[1])
    .find((source) => source.includes('../../scripts/proto-concept'));
  assert.ok(conceptScript, 'Use the real PageFrame concept bootstrap entry.');
  const files = new Map([
    [frame, conceptScript],
    ...[concept, data].map((id) => [
      id,
      ts.transpileModule(fs.readFileSync(path.join(repositoryRoot, id), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
      }).outputText,
    ]),
  ]);
  const warnings = [];
  const bundle = await rollup({
    input: frame,
    preserveEntrySignatures: 'exports-only',
    onwarn: (warning) => warnings.push(warning.code),
    plugins: [
      {
        name: 'concept-source-regression-fixture',
        resolveId(id, importer) {
          if (files.has(id)) return id;
          if (!importer || !id.startsWith('.')) return null;
          const relative = path.posix.normalize(path.posix.join(path.posix.dirname(importer), id));
          return [relative, `${relative}.ts`].find((candidate) => files.has(candidate)) ?? null;
        },
        load: (id) => files.get(id) ?? null,
      },
    ],
  });
  try {
    const { output } = await bundle.generate({
      format: 'es',
      ...(await outputOptionsForTarget('client')),
      manualChunks,
    });
    return { output, warnings };
  } finally {
    await bundle.close();
  }
}

test('client concept chunk keeps its data out of the importing page entry', async () => {
  const data = 'apps/www/src/data/concepts.ts';
  const inherited = await buildConceptFixture((id) =>
    id === data ? undefined : classifyChunk(id)
  );
  assert.ok(inherited.warnings.includes('CIRCULAR_CHUNK'));
  assert.ok(inherited.output.some((chunk) => chunk.imports.includes(chunk.fileName)));

  const actual = await buildConceptFixture(classifyChunk);
  assert.ok(!actual.warnings.includes('CIRCULAR_CHUNK'));
  assert.ok(actual.output.every((chunk) => !chunk.imports.includes(chunk.fileName)));
  const concepts = actual.output.find((chunk) => chunk.name === 'site-concepts');
  assert.ok(concepts.modules[data].renderedLength > 0);
  assert.ok(concepts.modules['apps/www/src/scripts/proto-concept.ts'].renderedLength > 0);
  assert.deepEqual(concepts.imports, []);
});
const materialBoundary = chunkFunction.body.statements.find(
  (node) =>
    ts.isIfStatement(node) &&
    node.getText(configSource).includes("startsWith('packages/adapters/base/src/material/')")
);
assert.ok(materialBoundary);
const regroupMaterial = vm.runInNewContext(
  `(${chunkFunction.getText(configSource).replace(materialBoundary.getText(configSource), '')})`,
  { normalizedBundleModuleId: (id) => id }
);
const optionalMaterialSources = fs
  .readdirSync(path.join(repositoryRoot, 'packages/adapters/base/src/material'))
  .filter((name) => name.endsWith('.ts'))
  .map((name) => `packages/adapters/base/src/material/${name}`)
  .filter((moduleId) => !reviewedShaderProviders.includes(moduleId));
for (const moduleId of reviewedShaderProviders) {
  test(`manual chunk binds the reviewed default shader provider: ${moduleId}`, () => {
    assert.equal(classifyChunk(moduleId), 'site-shadcn-controls');
    assert.equal(classifyChunk(`${moduleId}?used`), 'site-shadcn-controls');
    assert.equal(classifyChunk(moduleId.replace('.ts', '-unreviewed.ts')), undefined);
  });
}
for (const moduleId of optionalMaterialSources) {
  test(`manual chunk preserves existing lazy material boundary: ${moduleId}`, () => {
    assert.equal(classifyChunk(moduleId), undefined);
    assert.equal(
      regroupMaterial(moduleId),
      'site-shadcn-controls',
      'Removing the precise exclusion must reproduce eager regrouping.'
    );
  });
  for (const via of ['same bridge chunk', 'static dependency chunk']) {
    test(`material remains forbidden in ordinary shells through ${via}: ${moduleId}`, () => {
      const graph = graphFixture();
      const bridge = graph.chunks.find(
        (item) => item.fileName === '_astro/site-shadcn-controls.js'
      );
      if (via === 'same bridge chunk') bridge.moduleIds.push(moduleId);
      else {
        graph.chunks.push(chunk('_astro/forbidden-material.js', { moduleIds: [moduleId] }));
        bridge.imports.push('_astro/forbidden-material.js');
      }
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('statically reaches forbidden') && issue.includes(moduleId)
        )
      );
    });
  }
}
test('manual chunk keeps reviewed WC controls grouped and framework-only associations outside', () => {
  for (const id of [
    'apps/www/src/components/site-shadcn-controls.ts',
    'packages/adapters/web-component/src/adapt.ts',
    ...reviewedWcHelpers,
  ])
    assert.equal(classifyChunk(id), 'site-shadcn-controls');
  assert.equal(
    classifyChunk('packages/adapters/base/src/host/instance-associations.ts'),
    undefined
  );
});
test('all additionally reviewed WC helpers are statically owned by the actual public entry', () => {
  const seen = new Set();
  const queue = ['packages/adapters/web-component/src/index.ts'];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    const file = path.join(repositoryRoot, id);
    const source = ts.createSourceFile(
      id,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true
    );
    for (const node of source.statements) {
      if (
        !(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ||
        !node.moduleSpecifier ||
        !ts.isStringLiteral(node.moduleSpecifier)
      )
        continue;
      if (node.isTypeOnly || (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly))
        continue;
      const specifier = node.moduleSpecifier.text;
      let target;
      if (specifier.startsWith('.')) target = path.resolve(path.dirname(file), specifier);
      else if (specifier === '@proto.ui/adapter-base')
        target = path.join(repositoryRoot, 'packages/adapters/base/src/index');
      else continue;
      const resolved = [`${target}.ts`, path.join(target, 'index.ts')].find((candidate) =>
        fs.existsSync(candidate)
      );
      if (resolved) queue.push(path.relative(repositoryRoot, resolved));
    }
  }
  for (const id of reviewedWcHelpers)
    assert.ok(seen.has(id), `Missing actual public Adapter ownership: ${id}`);
});

for (const source of [
  'apps/www/src/components/snapshot-prototype-style.ts',
  'apps/www/src/components/site-startup-paint.ts',
  'packages/cli/src/services/proto-style-css.ts',
]) {
  for (const dynamic of [false, true]) {
    for (const [form, moduleId] of [
      ['plain', source],
      ['query', `${source}?used`],
      ['windows', source.replaceAll('/', '\\')],
      ['windows-query', `${source.replaceAll('/', '\\')}?used`],
    ]) {
      test(`startup prerender stays server-only: ${source} dynamic=${dynamic} ${form}`, () => {
        const graph = graphFixture();
        graph.chunks.push(
          chunk('_astro/prerender-leak.js', {
            isEntry: !dynamic,
            isDynamicEntry: dynamic,
            moduleIds: [moduleId],
          })
        );
        assert.ok(
          collectWebsiteProductionBundleIssues({ graph }).some(
            (issue) => issue.includes('server-only prerender module') && issue.includes(moduleId)
          )
        );
      });
    }
  }
}

// A new private route is an exact entry, never a directory-wide shell exemption.
test('Liquid Card producer requires its exact route facade and stays outside ordinary shells', () => {
  const good = graphFixture();
  assert.deepEqual(collectWebsiteProductionBundleIssues({ graph: good }), []);
  const missing = structuredClone(good);
  missing.chunks = missing.chunks.filter(
    (chunk) => chunk.fileName !== '_astro/liquid-library-card.js'
  );
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: missing }).some((issue) =>
      issue.includes('LibraryLiquidCandidatePage.astro')
    )
  );
  const renamed = structuredClone(good);
  renamed.chunks.find(
    (chunk) => chunk.fileName === '_astro/liquid-library-card.js'
  ).facadeModuleId =
    'apps/www/src/pages/[locale]/test/foreign-card.astro?astro&type=script&index=0&lang.ts';
  assert.ok(collectWebsiteProductionBundleIssues({ graph: renamed }).length > 0);
  const missingOwner = structuredClone(good);
  missingOwner.chunks.find(
    (chunk) => chunk.fileName === '_astro/liquid-library-card.js'
  ).moduleIds = [];
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: missingOwner }).some((issue) =>
      issue.includes('exact client')
    )
  );
  const foreignRuntime = structuredClone(good);
  foreignRuntime.chunks.find(
    (chunk) => chunk.fileName === '_astro/liquid-library-card.js'
  ).dynamicImports = ['_astro/react.js'];
  assert.ok(
    collectWebsiteProductionBundleIssues({ graph: foreignRuntime }).some((issue) =>
      issue.includes('only WC')
    )
  );
});

// These are source-edge graph controls, not rendered GPU acceptance evidence.
const diagnosticSourceTone = 'packages/adapters/base/src/material/style-tint-source.ts';
const diagnosticMaterialModules = [
  'contact-profile.ts',
  'liquidgl-kernel.generated.ts',
  'program-inputs.ts',
  'program.ts',
  'style-tint-profile.ts',
  'style-tint-source.ts',
  'style.ts',
].map((name) => `packages/adapters/base/src/material/${name}`);
function materialDiagnosticGraph(kind, dynamic = false) {
  const graph = graphFixture();
  const facade = `apps/www/src/pages/en/test/liquid-${kind}-diagnostic.astro?astro&type=script&index=0&lang.ts`;
  const producer = `apps/www/test/fixtures/liquid-${kind}-diagnostic.ts`;
  const entry = chunk('_astro/material-diagnostic.js', {
    isEntry: true,
    facadeModuleId: facade,
    moduleIds: [facade, producer],
    imports: dynamic ? [] : ['_astro/material-diagnostic-program.js'],
    dynamicImports: dynamic ? ['_astro/material-diagnostic-program.js'] : [],
  });
  graph.chunks.push(
    entry,
    chunk('_astro/material-diagnostic-program.js', {
      moduleIds: [...diagnosticMaterialModules],
    })
  );
  graph.modules = [
    { id: facade, imports: [producer], dynamicImports: [] },
    {
      id: producer,
      imports: dynamic ? [] : diagnosticMaterialModules.filter((id) => id !== diagnosticSourceTone),
      dynamicImports: dynamic
        ? diagnosticMaterialModules.filter((id) => id !== diagnosticSourceTone)
        : [],
    },
    ...diagnosticMaterialModules.map((id) => ({
      id,
      imports:
        id === 'packages/adapters/base/src/material/program.ts' ? [diagnosticSourceTone] : [],
      dynamicImports: [],
    })),
  ];
  return { graph, entry, facade, producer };
}
const diagnosticTintSourceModule = 'packages/adapters/base/src/material/style-tint-source.ts';
function materialDiagnosticTintSourceGraph(kind, dynamic = false) {
  const fixture = materialDiagnosticGraph(kind, dynamic);
  const program = 'packages/adapters/base/src/material/program.ts';
  const tintSourceChunk = '_astro/material-diagnostic-tint-source.js';
  // The common graph already owns this exact source through program.ts.
  // Model a split emitted chunk without duplicating that source record or edge.
  const programChunk = fixture.graph.chunks.find(
    (record) => record.fileName === '_astro/material-diagnostic-program.js'
  );
  programChunk.moduleIds = programChunk.moduleIds.filter((id) => id !== diagnosticTintSourceModule);
  programChunk.imports.push(tintSourceChunk);
  fixture.graph.chunks.push(chunk(tintSourceChunk, { moduleIds: [diagnosticTintSourceModule] }));
  return { ...fixture, program, tintSourceChunk };
}
for (const kind of ['tint-stage', 'visible-refraction']) {
  for (const dynamic of [false, true]) {
    test(`material diagnostic ${kind} admits its program-owned tint source through ${dynamic ? 'dynamic' : 'static'} edges`, () => {
      const { graph } = materialDiagnosticTintSourceGraph(kind, dynamic);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    });
  }
  for (const field of ['imports', 'dynamicImports']) {
    for (const via of ['direct', 'intermediate']) {
      test(`material diagnostic ${kind} rejects ${field} ${via} bypass to its same tint source`, () => {
        const { graph, facade } = materialDiagnosticTintSourceGraph(kind);
        assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
        const root = graph.modules.find((record) => record.id === facade);
        if (via === 'direct') root[field].push(diagnosticTintSourceModule);
        else {
          const importer = 'unreviewed-tint-source-importer.ts';
          root[field].push(importer);
          graph.modules.push({
            id: importer,
            imports: [diagnosticTintSourceModule],
            dynamicImports: [],
          });
        }
        assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), [
          `material diagnostic entry \`${facade}\` bypasses its exact producer: ${diagnosticTintSourceModule}`,
        ]);
      });
    }
    test(`material diagnostic ${kind} does not authorize ordinary shell ${field} to its tint source`, () => {
      const { graph, tintSourceChunk } = materialDiagnosticTintSourceGraph(kind);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
      const shell = graph.chunks[0];
      shell[field].push(tintSourceChunk);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), [
        `Website shell entry \`${shell.facadeModuleId}\` ${field === 'imports' ? 'statically' : 'dynamically'} reaches forbidden React/Vue module(s) or Proto UI Adapter module(s): ${diagnosticTintSourceModule}`,
      ]);
    });
  }
  test(`material diagnostic ${kind} rejects tint source chunk presence without program ownership`, () => {
    const { graph, program, facade } = materialDiagnosticTintSourceGraph(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    graph.modules.find((record) => record.id === program).imports = [];
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), [
      `material diagnostic entry ${facade} emits material outside its producer boundary: ${diagnosticTintSourceModule}`,
    ]);
  });
}
// A shared static bridge retains its finite shell permission. Co-location never
// authorizes source imports by the material diagnostic itself.
function materialDiagnosticWithStaticBridge(kind) {
  const result = materialDiagnosticGraph(kind);
  const bridge = result.graph.chunks.find(
    (entry) => entry.fileName === '_astro/site-shadcn-controls.js'
  );
  const api = 'apps/www/src/components/site-shadcn-controls.ts';
  const wc = 'packages/adapters/web-component/src/index.ts';
  bridge.moduleIds.push(wc);
  result.entry.imports.push(bridge.fileName);
  result.graph.modules.push(
    { id: api, imports: [wc], dynamicImports: [] },
    { id: wc, imports: [], dynamicImports: [] }
  );
  return { ...result, bridge, api, wc };
}
const diagnosticPercentageSource =
  'packages/adapters/web-component/src/shadow-percentage-source.ts';
function materialDiagnosticWithPercentageBridge(kind) {
  const fixture = materialDiagnosticWithStaticBridge(kind);
  const adapt = 'packages/adapters/web-component/src/adapt.ts';
  fixture.bridge.moduleIds.push(adapt, diagnosticPercentageSource);
  fixture.graph.modules.find((record) => record.id === fixture.wc).imports.push(adapt);
  fixture.graph.modules.push(
    { id: adapt, imports: [diagnosticPercentageSource], dynamicImports: [] },
    { id: diagnosticPercentageSource, imports: [], dynamicImports: [] }
  );
  return { ...fixture, adapt };
}
for (const kind of ['tint-stage', 'visible-refraction']) {
  test(`material diagnostic ${kind} retains percentage only in the owned static WC bridge`, () => {
    const { graph } = materialDiagnosticWithPercentageBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  for (const origin of ['route', 'producer']) {
    for (const field of ['imports', 'dynamicImports']) {
      test(`material diagnostic ${kind} rejects ${origin} ${field} to the same percentage helper`, () => {
        const { graph, facade, producer } = materialDiagnosticWithPercentageBridge(kind);
        assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
        graph.modules
          .find((record) => record.id === (origin === 'route' ? facade : producer))
          [field].push(diagnosticPercentageSource);
        const expected = [
          `material diagnostic entry \`${facade}\` reaches a module outside its producer boundary: ${diagnosticPercentageSource}`,
        ];
        if (origin === 'route')
          expected.push(
            `material diagnostic entry \`${facade}\` bypasses its exact producer: ${diagnosticPercentageSource}`
          );
        assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), expected);
      });
    }
  }
  test(`material diagnostic ${kind} rejects percentage co-location without its actual API import path`, () => {
    const { graph, facade, adapt } = materialDiagnosticWithPercentageBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    graph.modules.find((record) => record.id === adapt).imports = [];
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), [
      `material diagnostic entry \`${facade}\` reaches an unreviewed runtime or Adapter module: ${diagnosticPercentageSource}`,
    ]);
  });
  test(`material diagnostic ${kind} rejects the same owned percentage helper emitted outside its bridge`, () => {
    const { graph, facade, bridge, entry } = materialDiagnosticWithPercentageBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    bridge.moduleIds = bridge.moduleIds.filter((id) => id !== diagnosticPercentageSource);
    const outside = chunk('_astro/unowned-percentage.js', {
      moduleIds: [diagnosticPercentageSource],
    });
    graph.chunks.push(outside);
    entry.imports.push(outside.fileName);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), [
      `material diagnostic entry \`${facade}\` reaches an unreviewed runtime or Adapter module: ${diagnosticPercentageSource}`,
    ]);
  });
  test(`material diagnostic ${kind} rejects percentage through a dynamic-only WC bridge`, () => {
    const { graph, facade, bridge, entry, wc, adapt } =
      materialDiagnosticWithPercentageBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    entry.imports = entry.imports.filter((name) => name !== bridge.fileName);
    entry.dynamicImports.push(bridge.fileName);
    assert.deepEqual(
      collectWebsiteProductionBundleIssues({ graph }),
      [wc, adapt, diagnosticPercentageSource].map(
        (id) =>
          `material diagnostic entry \`${facade}\` reaches an unreviewed runtime or Adapter module: ${id}`
      )
    );
  });
}
const shadowPercentageSource = 'packages/adapters/web-component/src/shadow-percentage-source.ts';
function materialDiagnosticWithPercentageDependencyBridge(kind) {
  const fixture = materialDiagnosticWithStaticBridge(kind);
  const adapt = 'packages/adapters/web-component/src/adapt.ts';
  const exposeState = 'packages/modules/expose-state/src/index.ts';
  fixture.graph.modules.find((entry) => entry.id === fixture.wc).imports.push(adapt);
  fixture.graph.modules.push(
    { id: adapt, imports: [shadowPercentageSource], dynamicImports: [] },
    { id: shadowPercentageSource, imports: [exposeState], dynamicImports: [] },
    { id: exposeState, imports: [], dynamicImports: [] }
  );
  fixture.bridge.moduleIds.push(adapt, shadowPercentageSource, exposeState);
  return fixture;
}

for (const kind of ['tint-stage', 'visible-refraction']) {
  test(`shadow percentage source ${kind} remains owned by the existing static WC bridge`, () => {
    const { graph } = materialDiagnosticWithPercentageDependencyBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
  });
  for (const origin of ['route', 'producer']) {
    for (const field of ['imports', 'dynamicImports']) {
      test(`shadow percentage source ${kind} refuses ${origin} ${field} bypass into the bridge`, () => {
        const { graph, facade, producer } = materialDiagnosticWithPercentageDependencyBridge(kind);
        assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
        graph.modules
          .find((entry) => entry.id === (origin === 'route' ? facade : producer))
          [field].push(shadowPercentageSource);
        assert.ok(
          collectWebsiteProductionBundleIssues({ graph }).some(
            (issue) =>
              issue.includes('outside its producer boundary') &&
              issue.includes(shadowPercentageSource)
          )
        );
      });
    }
  }
  test(`shadow percentage source ${kind} cannot borrow bridge identity without its source edge`, () => {
    const { graph, wc } = materialDiagnosticWithPercentageDependencyBridge(kind);
    assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    graph.modules.find((entry) => entry.id === wc).imports = [];
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) =>
          issue.includes('unreviewed runtime or Adapter module') &&
          issue.includes(shadowPercentageSource)
      )
    );
  });
}

for (const kind of ['tint-stage', 'visible-refraction']) {
  test(
    'material diagnostic ' + kind + ' retains only the existing owned static bridge placement',
    () => {
      const { graph } = materialDiagnosticWithStaticBridge(kind);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    }
  );
  for (const origin of ['route', 'producer']) {
    for (const field of ['imports', 'dynamicImports']) {
      test(
        'material diagnostic ' +
          kind +
          ' forbids ' +
          origin +
          ' ' +
          field +
          ' into a permitted bridge module',
        () => {
          const { graph, wc } = materialDiagnosticWithStaticBridge(kind);
          graph.modules[origin === 'route' ? 0 : 1][field].push(wc);
          assert.ok(
            collectWebsiteProductionBundleIssues({ graph }).some(
              (issue) =>
                issue.includes('material diagnostic entry') &&
                issue.includes('outside its producer boundary') &&
                issue.includes(wc)
            )
          );
        }
      );
    }
  }
  test(
    'material diagnostic ' +
      kind +
      ' rejects bridge co-location without actual bridge API ownership',
    () => {
      const { graph, api, wc } = materialDiagnosticWithStaticBridge(kind);
      graph.modules.find((entry) => entry.id === api).imports = [];
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('unreviewed runtime or Adapter module') && issue.includes(wc)
        )
      );
    }
  );
  test(
    'material diagnostic ' + kind + ' rejects an owned bridge reachable only dynamically',
    () => {
      const { graph, entry, bridge, wc } = materialDiagnosticWithStaticBridge(kind);
      entry.imports = entry.imports.filter((id) => id !== bridge.fileName);
      entry.dynamicImports.push(bridge.fileName);
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('unreviewed runtime or Adapter module') && issue.includes(wc)
        )
      );
    }
  );
  test(
    'material diagnostic ' + kind + ' rejects the same bridge module emitted in an unrelated chunk',
    () => {
      const { graph, entry, wc } = materialDiagnosticWithStaticBridge(kind);
      graph.chunks.push(chunk('_astro/copied-bridge-module.js', { moduleIds: [wc] }));
      entry.imports.push('_astro/copied-bridge-module.js');
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('unreviewed runtime or Adapter module') && issue.includes(wc)
        )
      );
    }
  );
  for (const id of [
    'node_modules/react/index.js',
    'node_modules/vue/dist/vue.runtime.esm.js',
    'packages/adapters/base/src/material/unreviewed.ts',
  ]) {
    test('material diagnostic ' + kind + ' does not widen the static bridge to ' + id, () => {
      const { graph, bridge, api } = materialDiagnosticWithStaticBridge(kind);
      bridge.moduleIds.push(id);
      graph.modules.push({ id, imports: [], dynamicImports: [] });
      graph.modules.find((entry) => entry.id === api).imports.push(id);
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('unreviewed runtime or Adapter module') && issue.includes(id)
        )
      );
    });
  }
  for (const broken of ['duplicate', 'dangling', 'missing', 'duplicate-bridge']) {
    test(
      'material diagnostic ' +
        kind +
        ' keeps complete provenance with ' +
        broken +
        ' static bridge evidence',
      () => {
        const { graph, entry, bridge, api, wc } = materialDiagnosticWithStaticBridge(kind);
        if (broken === 'duplicate')
          graph.modules.push({ id: api, imports: [], dynamicImports: [] });
        if (broken === 'dangling')
          graph.modules.find((entry) => entry.id === api).imports.push('missing-bridge-source.ts');
        if (broken === 'missing') graph.modules = graph.modules.filter((entry) => entry.id !== wc);
        if (broken === 'duplicate-bridge') {
          graph.chunks.push({ ...bridge, fileName: '_astro/duplicate-static-bridge.js' });
          entry.imports.push('_astro/duplicate-static-bridge.js');
        }
        assert.ok(
          collectWebsiteProductionBundleIssues({ graph }).some(
            (issue) =>
              issue.includes('material diagnostic entry') &&
              (issue.includes('provenance') || issue.includes('unreviewed runtime'))
          )
        );
      }
    );
  }
}
for (const kind of ['tint-stage', 'visible-refraction']) {
  for (const dynamic of [false, true]) {
    test(`material diagnostic admits only its exact ${kind} producer with ${dynamic ? 'dynamic' : 'static'} edges`, () => {
      const { graph } = materialDiagnosticGraph(kind, dynamic);
      assert.deepEqual(collectWebsiteProductionBundleIssues({ graph }), []);
    });
  }
  test(`material diagnostic ${kind} rejects emitted source tone without its program edge`, () => {
    const { graph } = materialDiagnosticGraph(kind);
    graph.modules.find(
      (entry) => entry.id === 'packages/adapters/base/src/material/program.ts'
    ).imports = [];
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
        issue.includes('emits material outside its producer boundary: ' + diagnosticSourceTone)
      )
    );
  });
  for (const via of ['direct', 'intermediate']) {
    test(`material diagnostic ${kind} rejects ${via} bypass to the source tone helper`, () => {
      const { graph } = materialDiagnosticGraph(kind);
      if (via === 'direct') graph.modules[0].imports.push(diagnosticSourceTone);
      else {
        graph.modules[0].dynamicImports.push('unreviewed-source-tone-importer.ts');
        graph.modules.push({
          id: 'unreviewed-source-tone-importer.ts',
          imports: [diagnosticSourceTone],
          dynamicImports: [],
        });
      }
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          issue.includes('bypasses its exact producer: ' + diagnosticSourceTone)
        )
      );
    });
  }
  for (const mutation of [
    'missing graph',
    'duplicate record',
    'dangling edge',
    'missing emitted record',
    'missing root',
    'missing producer',
  ]) {
    test(`material diagnostic ${kind} rejects ${mutation}`, () => {
      const { graph, facade, producer } = materialDiagnosticGraph(kind);
      if (mutation === 'missing graph') delete graph.modules;
      if (mutation === 'duplicate record') graph.modules.push({ ...graph.modules[0] });
      if (mutation === 'dangling edge') graph.modules[1].imports.push('missing-source.ts');
      if (mutation === 'missing emitted record') graph.modules.pop();
      if (mutation === 'missing root')
        graph.modules = graph.modules.filter((entry) => entry.id !== facade);
      if (mutation === 'missing producer')
        graph.modules = graph.modules.filter((entry) => entry.id !== producer);
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          issue.includes('requires complete unique module-edge provenance')
        )
      );
    });
  }
  test(`material diagnostic ${kind} rejects producer presence without a source import`, () => {
    const { graph } = materialDiagnosticGraph(kind);
    graph.modules[0].imports = [];
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
        issue.includes('must actually import its exact producer')
      )
    );
  });
  for (const via of ['direct', 'intermediate']) {
    test(`material diagnostic ${kind} rejects ${via} bypass to its producer's same material`, () => {
      const { graph } = materialDiagnosticGraph(kind);
      const material = diagnosticMaterialModules[3];
      if (via === 'direct') graph.modules[0].imports.push(material);
      else {
        graph.modules[0].dynamicImports.push('unreviewed-importer.ts');
        graph.modules.push({
          id: 'unreviewed-importer.ts',
          imports: [material],
          dynamicImports: [],
        });
      }
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
          issue.includes('bypasses its exact producer')
        )
      );
    });
  }
  for (const id of [
    'packages/adapters/web-component/src/index.ts',
    'node_modules/react/index.js',
    'node_modules/vue/dist/vue.runtime.esm.js',
    'packages/adapters/base/src/material/unreviewed.ts',
  ]) {
    for (const dynamic of [false, true]) {
      test(`material diagnostic ${kind} rejects ${dynamic ? 'dynamic' : 'static'} runtime or unreviewed module ${id}`, () => {
        const { graph, entry } = materialDiagnosticGraph(kind);
        entry[dynamic ? 'dynamicImports' : 'imports'].push('_astro/foreign-diagnostic.js');
        graph.chunks.push(chunk('_astro/foreign-diagnostic.js', { moduleIds: [id] }));
        graph.modules[1][dynamic ? 'dynamicImports' : 'imports'].push(id);
        graph.modules.push({ id, imports: [], dynamicImports: [] });
        assert.ok(
          collectWebsiteProductionBundleIssues({ graph }).some(
            (issue) =>
              issue.includes('reaches an unreviewed runtime or Adapter module') &&
              issue.includes(id)
          )
        );
      });
    }
  }
  test(`material diagnostic ${kind} does not admit a copied route`, () => {
    const { graph, entry } = materialDiagnosticGraph(kind);
    entry.facadeModuleId = entry.facadeModuleId.replace(
      '-diagnostic.astro',
      '-diagnostic-copy.astro'
    );
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some(
        (issue) =>
          issue.includes('Website shell entry') && issue.includes('statically reaches forbidden')
      )
    );
  });
  for (const field of ['imports', 'dynamicImports']) {
    test(`material diagnostic ${kind} does not authorize ordinary shell ${field}`, () => {
      const { graph } = materialDiagnosticGraph(kind);
      graph.chunks[0][field].push('_astro/material-diagnostic-program.js');
      assert.ok(
        collectWebsiteProductionBundleIssues({ graph }).some(
          (issue) => issue.includes('Website shell entry') && issue.includes('reaches forbidden')
        )
      );
    });
  }
  test(`material diagnostic ${kind} keeps the global server-only wall`, () => {
    const { graph, entry } = materialDiagnosticGraph(kind);
    const id = 'apps/www/src/components/snapshot-prototype-style.ts';
    entry.moduleIds.push(id);
    graph.modules[1].imports.push(id);
    graph.modules.push({ id, imports: [], dynamicImports: [] });
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
        issue.includes('server-only prerender module')
      )
    );
  });
  test(`material diagnostic ${kind} rejects duplicate route entries`, () => {
    const { graph, entry } = materialDiagnosticGraph(kind);
    graph.chunks.push({ ...entry, fileName: '_astro/duplicate-diagnostic.js' });
    assert.ok(
      collectWebsiteProductionBundleIssues({ graph }).some((issue) =>
        issue.includes('one unique route entry')
      )
    );
  });
}
