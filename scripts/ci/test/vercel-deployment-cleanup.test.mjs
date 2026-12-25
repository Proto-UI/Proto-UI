import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_KEEP_PREVIEW,
  VercelApiError,
  buildSummaryMarkdown,
  collectDeploymentIds,
  deleteDeployment,
  fetchStorageUsage,
  fetchWithRetry,
  formatBytes,
  listProjectDeployments,
  pacificDayStart,
  readConfig,
  runCleanup,
  selectCandidateDeployments,
  toStorageBytes,
} from '../vercel-deployment-cleanup.mjs';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-25T12:00:00Z');

function deployment(id, { target = null, state = 'READY', hoursAgo = 1, ...rest } = {}) {
  return {
    uid: id,
    id,
    url: `${id}.vercel.app`,
    target,
    state,
    readyState: state,
    createdAt: NOW - hoursAgo * HOUR,
    projectId: 'prj_test',
    ...rest,
  };
}

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function config(overrides = {}) {
  return {
    token: 'test-token',
    projectId: 'prj_test',
    teamId: 'team_test',
    apiBaseUrl: 'https://api.vercel.test',
    dryRun: false,
    keepPreview: 1,
    keepProduction: 1,
    minAgeHours: 0,
    maxDelete: 10,
    maxPages: 5,
    requestDelayMs: 0,
    ...overrides,
  };
}

const silentLogger = { log() {}, warn() {} };

function createMockVercel({
  deployments,
  project,
  aliasesById = {},
  deleteStatusById = {},
  storageMetrics = {},
  billingCosts = null,
}) {
  const requests = [];
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({
      method,
      pathname: parsed.pathname,
      searchParams: parsed.searchParams,
      body,
    });
    if (method === 'POST' && parsed.pathname === '/v2/billing/costs') {
      if (billingCosts) return jsonResponse(billingCosts);
      return jsonResponse(
        { error: { code: 'not_found', message: 'costs_not_found' } },
        { status: 404 }
      );
    }
    if (method === 'POST' && parsed.pathname === '/v1/usage-metrics/query') {
      const metric = storageMetrics[body?.metric] ?? { total: 0, project: 0 };
      const rows = [
        {
          dimensionValues: { resourceId: project.id },
          totalValue: metric.project,
        },
      ];
      return jsonResponse({
        metric: {
          slug: body?.metric,
          title: body?.metric,
          unit: { kind: 'digitalStorage', name: 'byte' },
        },
        results: {
          format: 'scalar',
          totalValue: metric.total,
          views: {
            total: { groupBy: [], results: [] },
            byGroup: { groupBy: ['resourceId'], results: rows },
            summary: { groupBy: ['resourceId'], results: rows },
          },
        },
      });
    }
    if (method === 'GET' && parsed.pathname === '/v7/deployments') {
      return jsonResponse({
        deployments,
        pagination: { count: deployments.length, next: null, prev: null },
      });
    }
    if (method === 'GET' && parsed.pathname === `/v9/projects/${project.id}`) {
      return jsonResponse(project);
    }
    const aliasMatch = parsed.pathname.match(/^\/v2\/deployments\/([^/]+)\/aliases$/u);
    if (method === 'GET' && aliasMatch) {
      const id = decodeURIComponent(aliasMatch[1]);
      return jsonResponse({ aliases: aliasesById[id] ?? [] });
    }
    const deleteMatch = parsed.pathname.match(/^\/v13\/deployments\/([^/]+)$/u);
    if (method === 'DELETE' && deleteMatch) {
      const id = decodeURIComponent(deleteMatch[1]);
      const status = deleteStatusById[id] ?? 200;
      return jsonResponse(
        status === 200 ? { uid: id, id } : { error: { message: 'delete failed' } },
        { status }
      );
    }
    return jsonResponse(
      { error: { message: `unexpected ${method} ${parsed.pathname}` } },
      { status: 500 }
    );
  };
  return { fetchImpl, requests };
}

test('selectCandidateDeployments applies retention counts, age, state, and protected ids', () => {
  const deployments = [
    deployment('dpl_preview_young', { hoursAgo: 0.5 }),
    deployment('dpl_preview_recent', { hoursAgo: 1 }),
    deployment('dpl_preview_mid', { hoursAgo: 5 }),
    deployment('dpl_preview_old', { hoursAgo: 20 }),
    deployment('dpl_prod_recent', { target: 'production', hoursAgo: 2 }),
    deployment('dpl_prod_old', { target: 'production', hoursAgo: 30 }),
    deployment('dpl_protected', { hoursAgo: 100 }),
    deployment('dpl_building', { state: 'BUILDING', hoursAgo: 200 }),
    deployment('dpl_soft_deleted', { hoursAgo: 300, softDeletedByRetention: true }),
    deployment('dpl_rolling', { target: 'production', hoursAgo: 400, readySubstate: 'ROLLING' }),
  ];
  const result = selectCandidateDeployments(deployments, {
    keepPreview: 1,
    keepProduction: 1,
    minAgeHours: 2,
    now: NOW,
    protectedIds: new Set(['dpl_protected']),
    projectId: 'prj_test',
  });

  assert.deepEqual(
    result.candidates.map((item) => item.uid),
    ['dpl_prod_old', 'dpl_preview_old', 'dpl_preview_mid']
  );
  assert.deepEqual(result.kept, { preview: 1, production: 1 });
  assert.equal(result.skipped.tooYoung, 1);
  assert.equal(result.skipped.projectProtected, 1);
  assert.equal(result.skipped.nonTerminal, 1);
  assert.equal(result.skipped.softDeleted, 1);
  assert.equal(result.skipped.rollbackSubstate, 1);
});

test('preview STAGED deployments remain deletable while production rollback substates are protected', () => {
  const result = selectCandidateDeployments(
    [
      deployment('dpl_prod_rolling', {
        target: 'production',
        hoursAgo: 30,
        readySubstate: 'ROLLING',
      }),
      deployment('dpl_preview_staged', {
        target: null,
        hoursAgo: 20,
        readySubstate: 'STAGED',
      }),
    ],
    { keepPreview: 0, keepProduction: 0, minAgeHours: 0, now: NOW }
  );

  assert.deepEqual(
    result.candidates.map((item) => item.uid),
    ['dpl_preview_staged']
  );
  assert.equal(result.skipped.rollbackSubstate, 1);
});

test('selectCandidateDeployments treats non-production targets as previews and rejects unknown dates', () => {
  const deployments = [
    deployment('dpl_null', { target: null, hoursAgo: 1 }),
    deployment('dpl_staging', { target: 'staging', hoursAgo: 2 }),
    deployment('dpl_old_preview', { target: undefined, hoursAgo: 10 }),
    { uid: 'dpl_no_date', state: 'READY', target: null },
    {
      uid: 'dpl_other_project',
      state: 'READY',
      target: null,
      createdAt: NOW - 50 * HOUR,
      projectId: 'prj_other',
    },
    { uid: 'dpl_created_field', state: 'READY', target: null, created: NOW - 30 * HOUR },
  ];
  const result = selectCandidateDeployments(deployments, {
    keepPreview: 1,
    keepProduction: 0,
    minAgeHours: 0,
    now: NOW,
    projectId: 'prj_test',
  });

  assert.deepEqual(
    result.candidates.map((item) => item.uid),
    ['dpl_created_field', 'dpl_old_preview', 'dpl_staging']
  );
  assert.equal(result.skipped.otherProject, 1);
  assert.equal(result.skipped.unknownCreatedAt, 1);
});

test('collectDeploymentIds collects dpl ids from project targets and latest deployments', () => {
  const ids = collectDeploymentIds({
    id: 'prj_test',
    targets: {
      production: { id: 'dpl_prod', alias: ['www.proto-ui.com'] },
      preview: { deployment: { uid: 'dpl_preview' } },
    },
    alias: [{ domain: 'www.proto-ui.com', deployment: { id: 'dpl_prod' } }],
    latestDeployments: [{ uid: 'dpl_latest_1' }, { id: 'dpl_latest_2' }],
    other: { id: 'not-a-deployment' },
  });

  assert.deepEqual([...ids].sort(), ['dpl_latest_1', 'dpl_latest_2', 'dpl_preview', 'dpl_prod']);
});

test('listProjectDeployments paginates with until and deduplicates', async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed);
    const until = parsed.searchParams.get('until');
    if (until === '1000') {
      return jsonResponse({
        deployments: [deployment('dpl_2'), deployment('dpl_3')],
        pagination: { count: 2, next: null, prev: null },
      });
    }
    return jsonResponse({
      deployments: [deployment('dpl_1'), deployment('dpl_2')],
      pagination: { count: 2, next: 1000, prev: null },
    });
  };

  const result = await listProjectDeployments({
    config: config({ maxPages: 5 }),
    fetchImpl,
    sleepImpl: async () => {},
  });

  assert.deepEqual(
    result.deployments.map((item) => item.uid),
    ['dpl_1', 'dpl_2', 'dpl_3']
  );
  assert.equal(result.pages, 2);
  assert.equal(result.truncated, false);
  assert.equal(requests[0].searchParams.get('projectId'), 'prj_test');
  assert.equal(requests[0].searchParams.get('teamId'), 'team_test');
  assert.equal(requests[0].searchParams.get('limit'), '100');
  assert.equal(requests[0].searchParams.get('until'), null);
  assert.equal(requests[1].searchParams.get('until'), '1000');
});

test('listProjectDeployments marks maxPages truncation', async () => {
  const fetchImpl = async () =>
    jsonResponse({
      deployments: [deployment('dpl_1')],
      pagination: { count: 1, next: 1000, prev: null },
    });

  const result = await listProjectDeployments({
    config: config({ maxPages: 1 }),
    fetchImpl,
    sleepImpl: async () => {},
  });

  assert.equal(result.pages, 1);
  assert.equal(result.truncated, true);
});

test('runCleanup deletes only non-aliased eligible deployments and respects maxDelete', async () => {
  const deployments = [
    deployment('dpl_preview_new', { hoursAgo: 1 }),
    deployment('dpl_preview_aliased', { hoursAgo: 75 }),
    deployment('dpl_preview_old', { hoursAgo: 50 }),
    deployment('dpl_preview_older', { hoursAgo: 60 }),
    deployment('dpl_prod_new', { target: 'production', hoursAgo: 2 }),
    deployment('dpl_prod_old', { target: 'production', hoursAgo: 70 }),
    deployment('dpl_project_target', { hoursAgo: 80 }),
  ];
  const project = {
    id: 'prj_test',
    targets: {
      production: { id: 'dpl_prod_new' },
      preview: { id: 'dpl_project_target' },
    },
    alias: [],
    latestDeployments: [],
  };
  const aliasesById = {
    dpl_preview_aliased: [{ alias: 'proto-ui-git-branch-proto-ui.vercel.app' }],
  };
  const mock = createMockVercel({ deployments, project, aliasesById });

  const result = await runCleanup({
    config: config({ keepPreview: 1, keepProduction: 1, minAgeHours: 0, maxDelete: 2 }),
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    now: NOW,
    logger: silentLogger,
  });

  const deletedIds = mock.requests
    .filter((request) => request.method === 'DELETE')
    .map((request) => request.pathname.split('/').pop());
  assert.deepEqual(deletedIds, ['dpl_prod_old', 'dpl_preview_older']);
  assert.equal(result.deleted, 2);
  assert.equal(result.aliased, 1);
  assert.equal(result.remainingEligible, 1);
  assert.equal(result.failures.length, 0);
  assert.equal(result.gone, 0);
  assert.match(buildSummaryMarkdown(result), /Deleted: 2/);
  assert.match(buildSummaryMarkdown(result), /dpl_prod_old/);
});

test('runCleanup dry run reports planned deletions without calling DELETE', async () => {
  const deployments = [
    deployment('dpl_keep', { hoursAgo: 1 }),
    deployment('dpl_old', { hoursAgo: 20 }),
  ];
  const project = { id: 'prj_test', targets: {}, alias: [], latestDeployments: [] };
  const mock = createMockVercel({ deployments, project });

  const result = await runCleanup({
    config: config({ dryRun: true, keepPreview: 1, keepProduction: 0, maxDelete: 5 }),
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    now: NOW,
    logger: silentLogger,
  });

  assert.equal(result.planned, 1);
  assert.equal(result.deleted, 0);
  assert.equal(
    mock.requests.some((request) => request.method === 'DELETE'),
    false
  );
  assert.match(buildSummaryMarkdown(result), /dry run/);
});

test('fetchStorageUsage prefers billing costs and aggregates project and team storage series', async () => {
  const project = { id: 'prj_test' };
  const billingCosts = {
    metrics: [
      { slug: 'gross_cost', title: 'Gross Cost', unit: { kind: 'currency', singular: 'USD' } },
      {
        slug: 'quantity',
        title: 'Quantity',
        unit: { kind: 'digitalStorage', name: 'gigabyte' },
      },
    ],
    results: {
      granularity: { unit: 'day', step: 1 },
      times: ['2026-12-24', '2026-12-25'],
      dimensionsMeta: {
        product: {
          values: {
            'deployment-storage': { title: 'Deployment Storage' },
            'functions-storage': { title: 'Functions Storage' },
          },
        },
        project: { values: { prj_test: { title: 'proto-ui' } } },
        region: {
          values: {
            iad1: { title: 'Washington, D.C.' },
            sfo1: { title: 'San Francisco' },
          },
        },
      },
      views: {
        byProduct: {
          groupBy: ['product'],
          results: [
            {
              dimensionValues: { product: 'deployment-storage' },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [1, 30],
                [2, 25],
              ],
              totalValue: [3, 55],
            },
            {
              dimensionValues: { product: 'functions-storage' },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [0.5, 2],
                [0.5, 3],
              ],
              totalValue: [1, 5],
            },
          ],
        },
        byProductRegionProject: {
          groupBy: ['product', 'region', 'project'],
          results: [
            {
              dimensionValues: {
                product: 'deployment-storage',
                region: 'iad1',
                project: 'prj_test',
              },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [1, 30],
                [2, 20],
              ],
              totalValue: [3, 50],
            },
            {
              dimensionValues: {
                product: 'deployment-storage',
                region: 'sfo1',
                project: 'prj_test',
              },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [0, 0],
                [0, 5],
              ],
              totalValue: [0, 5],
            },
            {
              dimensionValues: {
                product: 'deployment-storage',
                region: 'iad1',
                project: 'prj_other',
              },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [0, 0],
                [0, 0],
              ],
              totalValue: [0, 0],
            },
            {
              dimensionValues: {
                product: 'functions-storage',
                region: 'iad1',
                project: 'prj_test',
              },
              metrics: ['gross_cost', 'quantity'],
              values: [
                [0.5, 2],
                [0.5, 3],
              ],
              totalValue: [1, 5],
            },
          ],
        },
      },
    },
  };
  const mock = createMockVercel({ deployments: [], project, billingCosts });

  const result = await fetchStorageUsage({
    config: config(),
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    now: NOW,
  });

  assert.equal(result.source, 'billing-costs');
  assert.deepEqual(result.productTitles, ['Deployment Storage', 'Functions Storage']);
  const deployment = result.metrics.find((entry) => entry.key === 'deployment_storage_size');
  assert.equal(deployment.available, true);
  assert.equal(deployment.project.latestBytes, 25_000_000_000);
  assert.equal(deployment.project.peakBytes, 30_000_000_000);
  assert.equal(deployment.team.latestBytes, 25_000_000_000);
  assert.equal(deployment.team.peakBytes, 30_000_000_000);
  assert.equal(formatBytes(deployment.project.peakBytes), '30.00 GB');

  const functions = result.metrics.find((entry) => entry.key === 'deployment_lambda_storage_size');
  assert.equal(functions.project.latestBytes, 3_000_000_000);
  assert.equal(functions.team.latestBytes, 3_000_000_000);

  const costRequest = mock.requests.find(
    (request) => request.method === 'POST' && request.pathname === '/v2/billing/costs'
  );
  assert.equal(costRequest.searchParams.get('teamId'), 'team_test');
  assert.equal(costRequest.body.format, 'timeseries');
  assert.deepEqual(costRequest.body.views.byProductRegionProject.groupBy, [
    'product',
    'region',
    'project',
  ]);
});

test('fetchStorageUsage falls back to usage metrics when billing costs are unavailable', async () => {
  const project = { id: 'prj_test' };
  const mock = createMockVercel({
    deployments: [],
    project,
    storageMetrics: {
      deployment_storage_size: { total: 25_170_000_000, project: 25_170_000_000 },
      deployment_lambda_storage_size: { total: 3_000_000_000, project: 2_000_000_000 },
    },
  });

  const result = await fetchStorageUsage({
    config: config(),
    fetchImpl: mock.fetchImpl,
    sleepImpl: async () => {},
    now: NOW,
  });

  assert.equal(result.source, 'usage-metrics');
  const deployment = result.metrics.find((entry) => entry.key === 'deployment_storage_size');
  assert.equal(deployment.available, true);
  assert.equal(deployment.project.latestBytes, 25_170_000_000);
  assert.equal(deployment.project.peakBytes, 25_170_000_000);
  assert.equal(deployment.team.latestBytes, 25_170_000_000);

  const functions = result.metrics.find((entry) => entry.key === 'deployment_lambda_storage_size');
  assert.equal(functions.project.peakBytes, 2_000_000_000);
  assert.equal(functions.team.peakBytes, 3_000_000_000);

  const metricRequest = mock.requests.find(
    (request) => request.method === 'POST' && request.pathname === '/v1/usage-metrics/query'
  );
  assert.equal(metricRequest.searchParams.get('teamId'), 'team_test');
  assert.equal(metricRequest.body.format, 'scalar');
  assert.deepEqual(metricRequest.body.views.byGroup.groupBy, ['resourceId']);
});

test('pacificDayStart and toStorageBytes normalize usage values', () => {
  assert.equal(new Date(pacificDayStart(NOW)).toISOString(), '2026-12-25T08:00:00.000Z');
  assert.equal(toStorageBytes(2, { kind: 'digitalStorage', name: 'gigabyte' }), 2_000_000_000);
  assert.equal(toStorageBytes(1536, { kind: 'digitalStorage', name: 'byte' }), 1536);
});

test('readConfig validates required values and bounds', () => {
  assert.throws(() => readConfig({}), /VERCEL_TOKEN is required/);
  assert.throws(
    () =>
      readConfig({
        VERCEL_TOKEN: 'tok',
        VERCEL_PROJECT_ID: 'prj_test',
        VERCEL_TEAM_ID: 'team_test',
        KEEP_PREVIEW: '-1',
      }),
    /KEEP_PREVIEW/
  );

  const parsed = readConfig({
    VERCEL_TOKEN: 'tok',
    VERCEL_PROJECT_ID: 'prj_test',
    VERCEL_TEAM_ID: 'team_test',
    DRY_RUN: 'true',
    MAX_DELETE: '25',
  });
  assert.equal(parsed.apiBaseUrl, DEFAULT_API_BASE_URL);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.maxDelete, 25);
  assert.equal(parsed.keepPreview, DEFAULT_KEEP_PREVIEW);
});

test('fetchWithRetry honors Retry-After and retries server errors', async () => {
  const sleeps = [];
  let calls = 0;
  const responses = [
    new Response('rate limited', { status: 429, headers: { 'retry-after': '2' } }),
    new Response('server error', { status: 503 }),
    jsonResponse({ ok: true }),
  ];
  const fetchImpl = async () => responses[calls++];

  const response = await fetchWithRetry(
    fetchImpl,
    'https://api.vercel.test/x',
    {},
    {
      maxAttempts: 5,
      sleepImpl: async (ms) => {
        sleeps.push(ms);
      },
      baseDelayMs: 10,
      maxDelayMs: 5000,
    }
  );

  assert.equal(response.status, 200);
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [2000, 20]);
});

test('deleteDeployment distinguishes deleted, gone, conflict, and auth errors', async () => {
  const base = config();
  const withStatus = (status) => async () => jsonResponse({}, { status });

  assert.equal(
    (
      await deleteDeployment({
        config: base,
        id: 'dpl_a',
        fetchImpl: withStatus(200),
        sleepImpl: async () => {},
      })
    ).outcome,
    'deleted'
  );
  assert.equal(
    (
      await deleteDeployment({
        config: base,
        id: 'dpl_a',
        fetchImpl: withStatus(404),
        sleepImpl: async () => {},
      })
    ).outcome,
    'gone'
  );
  assert.equal(
    (
      await deleteDeployment({
        config: base,
        id: 'dpl_a',
        fetchImpl: withStatus(409),
        sleepImpl: async () => {},
      })
    ).outcome,
    'conflict'
  );
  await assert.rejects(
    () =>
      deleteDeployment({
        config: base,
        id: 'dpl_a',
        fetchImpl: withStatus(403),
        sleepImpl: async () => {},
      }),
    (error) => error instanceof VercelApiError && error.status === 403
  );
});
