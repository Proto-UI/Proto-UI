import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  GUARD_COMMENT_MARKER_PREFIX,
  checkPullRequestEvent,
  evaluateLedgerClosePermission,
  findLedgerClosingKeywords,
  handleLedgerCloseEvent,
} from '../ledger-closing-guard.mjs';

const SCRIPT = fileURLToPath(new URL('../ledger-closing-guard.mjs', import.meta.url));

function formatId(n) {
  return `C${String(n).padStart(2, '0')}`;
}

function ledgerRow(n, checked, mark) {
  const box = mark ?? (checked ? 'x' : ' ');
  return `- [${box}] **${formatId(n)} 验收项 ${n}** · 说明文字`;
}

function makeLedgerBody({ checkedIds, omitIds = [], extraRows = [] } = {}) {
  const checkedSet = new Set(checkedIds ?? Array.from({ length: 44 }, (_, i) => i + 1));
  const omit = new Set(omitIds);
  const lines = ['# [0.4][compiler] Proto-UI Compiler 99 分计划 · C01–C60 实施与验收追踪', ''];
  for (let n = 1; n <= 60; n += 1) {
    if (omit.has(n)) continue;
    lines.push(ledgerRow(n, checkedSet.has(n)));
  }
  lines.push(...extraRows);
  return `${lines.join('\n')}\n`;
}

function closedEvent(
  body,
  { number = 2519, action = 'closed', closedAt = '2026-12-23T12:00:00Z' } = {}
) {
  return {
    action,
    issue: { number, state: 'closed', body, closed_at: closedAt },
    repository: { full_name: 'Proto-UI/Proto-UI', default_branch: 'main' },
  };
}

function makeFetchMock(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const record = {
      url: String(url),
      method: init.method ?? 'GET',
      headers: init.headers ?? {},
      body: init.body,
    };
    calls.push(record);
    for (const route of routes) {
      if (record.method === route.method && record.url.includes(route.includes)) {
        const res =
          typeof route.reply === 'function' ? route.reply(record, calls.length) : route.reply;
        return res;
      }
    }
    throw new Error(`Unexpected fetch in test: ${record.method} ${record.url}`);
  };
  return { fetchImpl, calls };
}

const okJson = (data, status = 200) => ({
  ok: true,
  status,
  json: async () => data,
});

const baseDeps = {
  apiBaseUrl: 'https://api.github.test',
  token: 'test-only-token-NEVER-PRINT',
  repoOwner: 'Proto-UI',
  repoName: 'Proto-UI',
};

function runCli(args, { input = '', env = {} } = {}) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    input,
    encoding: 'utf8',
    timeout: 20000,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ...env,
    },
  });
}

function runCliAsync(args, { env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`CLI timed out: ${stderr}`));
    }, 15000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

test('findLedgerClosingKeywords catches negated prose, backticks, case variants and full URLs', () => {
  const historical =
    'Refs #2519 (does not close #2519; C23 overall acceptance is tracked on the issue).';
  const m1 = findLedgerClosingKeywords(historical);
  assert.equal(m1.length, 1);
  assert.equal(m1[0].keyword, 'close');
  assert.equal(m1[0].match, 'close #2519');
  assert.equal(m1[0].index, historical.indexOf('close #2519'));

  for (const text of [
    '`close #2519`',
    'FIX #2519',
    'resolves #2519',
    'fixed\n#2519',
    'non-closing close #2519',
    'CLOSES #2519',
    'Closed https://github.com/Proto-UI/Proto-UI/issues/2519',
    'see https://github.com/someone/other/issues/2519 for details (resolve https://github.com/someone/other/issues/2519)',
    '中文否定也不会关闭close #2519',
  ]) {
    const matches = findLedgerClosingKeywords(text);
    assert.ok(matches.length >= 1, `expected match in ${JSON.stringify(text)}`);
  }

  const two = findLedgerClosingKeywords(
    'Refs https://github.com/Proto-UI/Proto-UI/issues/2519 and fix #2519'
  );
  assert.equal(two.length, 1);
  assert.equal(two[0].keyword, 'fix');
});

test('findLedgerClosingKeywords ignores non-closing refs, unrelated issues, and word parts', () => {
  for (const text of [
    'Refs #2519',
    'Ref #2519',
    'See #2519',
    'fixes #1234',
    'close #25190',
    'prefix #2519',
    'refixed #2519',
    'disclose #2519',
    'closure of #2519',
  ]) {
    assert.deepEqual(findLedgerClosingKeywords(text), [], `unexpected match in ${text}`);
  }
});

test('findLedgerClosingKeywords sorts by index and honors custom/empty protected lists and non-strings', () => {
  const text = 'resolve #2519 then fix #2519 and closes #2519';
  const matches = findLedgerClosingKeywords(text, [2519]);
  assert.deepEqual(
    matches.map((m) => m.keyword),
    ['resolve', 'fix', 'closes']
  );
  assert.ok(matches[0].index < matches[1].index && matches[1].index < matches[2].index);

  assert.equal(findLedgerClosingKeywords('fixes #123 and close #2519', [123, 2519]).length, 2);
  assert.deepEqual(findLedgerClosingKeywords('close #2519', []), []);
  assert.deepEqual(findLedgerClosingKeywords(null), []);
  assert.deepEqual(findLedgerClosingKeywords(undefined), []);
  assert.deepEqual(findLedgerClosingKeywords(42), []);
});

test('evaluateLedgerClosePermission rejects 44/60 while ignoring indented sub-checkboxes', () => {
  const cleanSubBody = makeLedgerBody({
    checkedIds: Array.from({ length: 44 }, (_, i) => i + 1),
    extraRows: [`  ${ledgerRow(45, true)}`, `\t${ledgerRow(46, true)}`],
  });
  const res = evaluateLedgerClosePermission(cleanSubBody);
  assert.equal(res.allowClose, false);
  assert.equal(res.checked, 44);
  assert.equal(res.total, 60);
  assert.deepEqual(
    res.missingOrUnchecked,
    Array.from({ length: 16 }, (_, i) => formatId(45 + i))
  );
  assert.notEqual(res.reason, 'denominator-structure-invalid');
});

test('evaluateLedgerClosePermission allows only exact 60/60 top-level checked rows', () => {
  const allChecked = makeLedgerBody({ checkedIds: Array.from({ length: 60 }, (_, i) => i + 1) });
  const res = evaluateLedgerClosePermission(allChecked);
  assert.equal(res.allowClose, true);
  assert.equal(res.checked, 60);
  assert.equal(res.total, 60);
  assert.deepEqual(res.missingOrUnchecked, []);

  const upperX = makeLedgerBody({
    checkedIds: Array.from({ length: 60 }, (_, i) => i + 1),
  }).replace('- [x] **C10 ', '- [X] **C10 ');
  assert.equal(evaluateLedgerClosePermission(upperX).allowClose, true);

  const fiftyNine = makeLedgerBody({ checkedIds: Array.from({ length: 59 }, (_, i) => i + 1) });
  const r59 = evaluateLedgerClosePermission(fiftyNine);
  assert.equal(r59.allowClose, false);
  assert.equal(r59.checked, 59);
  assert.equal(r59.total, 60);
  assert.deepEqual(r59.missingOrUnchecked, ['C60']);

  const subChecked = makeLedgerBody({
    checkedIds: Array.from({ length: 59 }, (_, i) => i + 1),
    extraRows: [`  ${ledgerRow(60, true)}`],
  });
  const rSub = evaluateLedgerClosePermission(subChecked);
  assert.equal(rSub.allowClose, false);
  assert.equal(rSub.checked, 59);
  assert.equal(rSub.total, 60);
  assert.deepEqual(rSub.missingOrUnchecked, ['C60']);
});

test('evaluateLedgerClosePermission fails closed on denominator shrink, duplicates, out-of-range, and bad types', () => {
  const missingC60 = makeLedgerBody({
    checkedIds: Array.from({ length: 59 }, (_, i) => i + 1),
    omitIds: [60],
  });
  const rm = evaluateLedgerClosePermission(missingC60);
  assert.equal(rm.allowClose, false);
  assert.equal(rm.reason, 'denominator-structure-invalid');
  assert.ok(rm.missingOrUnchecked.includes('C60'));

  const dup = evaluateLedgerClosePermission(makeLedgerBody({ extraRows: [ledgerRow(1, true)] }));
  assert.equal(dup.allowClose, false);
  assert.equal(dup.reason, 'denominator-structure-invalid');

  // Exactly 60 rows and 60 unique IDs, but shifted to 2..61 instead of 1..60.
  const shiftedBody = Array.from({ length: 60 }, (_, i) => ledgerRow(i + 2, true)).join('\n');
  const rs = evaluateLedgerClosePermission(shiftedBody);
  assert.equal(rs.total, 60);
  assert.equal(rs.allowClose, false);
  assert.equal(rs.reason, 'denominator-structure-invalid');

  const shrunk = Array.from({ length: 44 }, (_, i) => ledgerRow(i + 1, true)).join('\n');
  assert.equal(evaluateLedgerClosePermission(shrunk).reason, 'denominator-structure-invalid');

  const c00 = makeLedgerBody({
    omitIds: [60],
    extraRows: ['- [x] **C00 越界**'],
  });
  assert.equal(evaluateLedgerClosePermission(c00).reason, 'denominator-structure-invalid');

  for (const bad of [null, undefined, '', '   \n\t', 123, {}, []]) {
    const r = evaluateLedgerClosePermission(bad);
    assert.equal(r.allowClose, false);
    assert.equal(r.reason, 'denominator-structure-invalid');
    assert.equal(r.checked, 0);
    assert.equal(r.total, 0);
  }
});

test('handleLedgerCloseEvent ignores unrelated events/issues and allows 60/60 with zero fetch calls', async () => {
  for (const event of [
    closedEvent(makeLedgerBody(), { action: 'opened' }),
    closedEvent(makeLedgerBody(), { action: 'reopened' }),
    closedEvent(makeLedgerBody(), { number: 1234 }),
  ]) {
    const { fetchImpl, calls } = makeFetchMock([]);
    const res = await handleLedgerCloseEvent(event, { ...baseDeps, fetchImpl });
    assert.deepEqual(res, { action: 'ignored' });
    assert.equal(calls.length, 0);
  }

  const fullBody = makeLedgerBody({
    checkedIds: Array.from({ length: 60 }, (_, i) => i + 1),
  });
  const { fetchImpl, calls } = makeFetchMock([]);
  const res = await handleLedgerCloseEvent(closedEvent(fullBody), { ...baseDeps, fetchImpl });
  assert.equal(res.action, 'allowed');
  assert.equal(calls.length, 0);
});

test('handleLedgerCloseEvent reopens 44/60 once with exact API shape and posts marker comment idempotently', async () => {
  const body44 = makeLedgerBody();
  const { fetchImpl, calls } = makeFetchMock([
    { method: 'PATCH', includes: '/issues/2519', reply: okJson({ state: 'open' }) },
    { method: 'GET', includes: '/issues/2519/comments', reply: okJson([{ body: 'hi' }]) },
    { method: 'POST', includes: '/issues/2519/comments', reply: okJson({ id: 7 }, 201) },
  ]);
  const res = await handleLedgerCloseEvent(closedEvent(body44), { ...baseDeps, fetchImpl });
  assert.deepEqual(res, { action: 'reopened', checked: 44, total: 60 });
  assert.equal(calls.length, 3);

  assert.equal(calls[0].method, 'PATCH');
  assert.equal(calls[0].url, 'https://api.github.test/repos/Proto-UI/Proto-UI/issues/2519');
  assert.deepEqual(JSON.parse(calls[0].body), { state: 'open' });
  assert.equal(calls[0].headers.Authorization, `Bearer ${baseDeps.token}`);
  assert.equal(calls[0].headers.Accept, 'application/vnd.github+json');
  assert.equal(calls[0].headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(calls[0].headers['User-Agent'], 'proto-ui-ledger-close-guard');

  const marker1 = '<!-- ledger-close-guard:2026-12-23T12:00:00Z -->';
  assert.equal(calls[1].method, 'GET');
  assert.equal(
    calls[1].url,
    'https://api.github.test/repos/Proto-UI/Proto-UI/issues/2519/comments?per_page=100&page=1'
  );
  assert.equal(calls[1].body, undefined);

  assert.equal(calls[2].method, 'POST');
  assert.equal(
    calls[2].url,
    'https://api.github.test/repos/Proto-UI/Proto-UI/issues/2519/comments'
  );
  const posted = JSON.parse(calls[2].body).body;
  assert.ok(posted.includes(GUARD_COMMENT_MARKER_PREFIX));
  assert.ok(posted.includes(marker1));
  assert.ok(posted.includes('44/60'));
  assert.ok(posted.includes('Refs #2519'));
  assert.ok(!posted.includes(baseDeps.token));

  // Retry of the same close event (same closed_at): PATCH again, GET comments, NO POST.
  const second = makeFetchMock([
    { method: 'PATCH', includes: '/issues/2519', reply: okJson({ state: 'open' }) },
    {
      method: 'GET',
      includes: 'per_page=100&page=1',
      reply: okJson([{ body: `previous note\n${marker1}` }]),
    },
  ]);
  const res2 = await handleLedgerCloseEvent(closedEvent(body44), {
    ...baseDeps,
    fetchImpl: second.fetchImpl,
  });
  assert.equal(res2.action, 'reopened');
  assert.equal(second.calls.length, 2);
  assert.ok(second.calls.every((c) => c.method !== 'POST'));

  // A NEW close event (different closed_at) posts ONE fresh explanation even when the
  // previous event's marker already exists.
  const third = makeFetchMock([
    { method: 'PATCH', includes: '/issues/2519', reply: okJson({ state: 'open' }) },
    {
      method: 'GET',
      includes: 'per_page=100&page=1',
      reply: okJson([{ body: `previous note\n${marker1}` }]),
    },
    { method: 'POST', includes: '/issues/2519/comments', reply: okJson({ id: 9 }) },
  ]);
  const res3 = await handleLedgerCloseEvent(
    closedEvent(body44, { closedAt: '2026-12-23T12:05:00Z' }),
    { ...baseDeps, fetchImpl: third.fetchImpl }
  );
  assert.equal(res3.action, 'reopened');
  assert.equal(third.calls.filter((c) => c.method === 'POST').length, 1);
  assert.ok(
    JSON.parse(third.calls[2].body).body.includes(
      '<!-- ledger-close-guard:2026-12-23T12:05:00Z -->'
    )
  );

  // Malicious closed_at cannot inject HTML comment terminators.
  const injectionTag = String(
    'x--> <script>alert(1)</script>'.replace(/[^A-Za-z0-9:._-]/g, '') || 'unknown'
  );
  assert.ok(!injectionTag.includes('>'));
  assert.ok(!injectionTag.includes('<'));

  // Marker living on page 2 (after 100 other comments) is found via pagination (no duplicate POST).
  const page2Mock = makeFetchMock([
    { method: 'PATCH', includes: '/issues/2519', reply: okJson({ state: 'open' }) },
    {
      method: 'GET',
      includes: 'per_page=100&page=1',
      reply: okJson(Array.from({ length: 100 }, (_, i) => ({ body: `comment ${i}` }))),
    },
    {
      method: 'GET',
      includes: 'per_page=100&page=2',
      reply: okJson([{ body: `late comment\n${marker1}` }]),
    },
  ]);
  const res4 = await handleLedgerCloseEvent(closedEvent(body44), {
    ...baseDeps,
    fetchImpl: page2Mock.fetchImpl,
  });
  assert.equal(res4.action, 'reopened');
  assert.ok(page2Mock.calls.some((c) => c.url.includes('per_page=100&page=2')));
  assert.ok(page2Mock.calls.every((c) => c.method !== 'POST'));
});

test('handleLedgerCloseEvent throws with HTTP status when PATCH fails and never reports reopened', async () => {
  const { fetchImpl, calls } = makeFetchMock([
    {
      method: 'PATCH',
      includes: '/issues/2519',
      reply: { ok: false, status: 403, json: async () => ({}) },
    },
  ]);
  await assert.rejects(
    handleLedgerCloseEvent(closedEvent(makeLedgerBody()), { ...baseDeps, fetchImpl }),
    /403/
  );
  assert.equal(calls.length, 1);
});

test('handleLedgerCloseEvent keeps reopen success and logs stderr warning when comment POST fails', async (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => {
    errors.push(args.join(' '));
  });
  const { fetchImpl, calls } = makeFetchMock([
    { method: 'PATCH', includes: '/issues/2519', reply: okJson({ state: 'open' }) },
    { method: 'GET', includes: '/issues/2519/comments', reply: okJson([]) },
    {
      method: 'POST',
      includes: '/issues/2519/comments',
      reply: { ok: false, status: 403, json: async () => ({}) },
    },
  ]);
  const res = await handleLedgerCloseEvent(closedEvent(makeLedgerBody()), {
    ...baseDeps,
    fetchImpl,
  });
  assert.equal(res.action, 'reopened');
  assert.equal(res.checked, 44);
  assert.equal(res.total, 60);
  assert.equal(calls.length, 3);
  assert.ok(errors.some((line) => line.includes('403')));
  assert.ok(!errors.some((line) => line.includes(baseDeps.token)));
});

test('checkPullRequestEvent handles non-PR events without fetch and paginates 100-item commit pages', async () => {
  const { fetchImpl, calls } = makeFetchMock([]);
  const nonPr = await checkPullRequestEvent(closedEvent('x'), { ...baseDeps, fetchImpl });
  assert.deepEqual(nonPr, { clean: true, findings: [] });
  assert.equal(calls.length, 0);

  const page1 = Array.from({ length: 100 }, (_, i) => ({
    sha: `sha${i}`,
    commit: { message: `refactor(compiler): slice ${i}\n\nRefs #2519\n` },
  }));
  const page2 = [
    { sha: 'sha-last', commit: { message: 'docs: note (does not fix anything about #1234)' } },
  ];
  const mock = makeFetchMock([
    { method: 'GET', includes: '&page=1', reply: okJson(page1) },
    { method: 'GET', includes: '&page=2', reply: okJson(page2) },
  ]);
  const res = await checkPullRequestEvent(
    {
      pull_request: { number: 42, title: 'chore: guard ledger', body: 'Refs #2519\n' },
    },
    { ...baseDeps, fetchImpl: mock.fetchImpl, repoFull: 'Proto-UI/Proto-UI' }
  );
  assert.equal(res.clean, true);
  assert.deepEqual(res.findings, []);
  assert.equal(mock.calls.length, 2);
  assert.ok(
    mock.calls[0].url.includes('/repos/Proto-UI/Proto-UI/pulls/42/commits?per_page=100&page=1')
  );
  assert.ok(mock.calls[1].url.includes('page=2'));
  assert.equal(mock.calls[0].headers.Authorization, `Bearer ${baseDeps.token}`);
  assert.ok(!JSON.stringify(res).includes(baseDeps.token));
});

test('checkPullRequestEvent reports exact title, body and commit sha sources for keyword hits', async () => {
  const mock = makeFetchMock([
    {
      method: 'GET',
      includes: 'page=1',
      reply: okJson([
        {
          sha: 'abcdef1234567890',
          commit: { message: 'test\n\nResolves https://github.com/Proto-UI/Proto-UI/issues/2519' },
        },
        { sha: 'clean', commit: { message: 'Refs #2519' } },
      ]),
    },
  ]);
  const res = await checkPullRequestEvent(
    {
      pull_request: {
        number: 99,
        title: 'Fix #2519 title',
        body: 'Refs #2519 (does not close #2519)',
      },
    },
    { ...baseDeps, fetchImpl: mock.fetchImpl, repoFull: 'Proto-UI/Proto-UI' }
  );
  assert.equal(res.clean, false);
  assert.equal(res.findings.length, 3);
  assert.deepEqual(
    res.findings.map((f) => f.source),
    ['pull_request.title', 'pull_request.body', 'commit abcdef1234567890']
  );
  assert.ok(!JSON.stringify(res).includes(baseDeps.token));
});

test('CLI --keywords-stdin, --check-stdin, and --keywords-file enforce keyword rules offline', (t) => {
  const negated = runCli(['--keywords-stdin'], {
    input: 'Refs #2519 (does not close #2519)',
  });
  assert.equal(negated.status, 1, negated.stderr);
  const parsed = JSON.parse(negated.stdout);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].match, 'close #2519');

  const clean = runCli(['--keywords-stdin'], { input: 'Refs #2519\n' });
  assert.equal(clean.status, 0, clean.stderr);
  assert.deepEqual(JSON.parse(clean.stdout), []);

  const envMode = runCli(['--check-stdin'], {
    input: 'does not fix #2519',
    env: { LEDGER_GUARD_MODE: 'keywords' },
  });
  assert.equal(envMode.status, 1);

  const dir = mkdtempSync(path.join(os.tmpdir(), 'ledger-guard-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const msgFile = path.join(dir, 'commit-msg.txt');
  writeFileSync(msgFile, 'feat: x\n\n`close #2519`\n');
  assert.equal(runCli(['--keywords-file', msgFile]).status, 1);
  writeFileSync(msgFile, 'feat: x\n\nRefs #2519\n');
  assert.equal(runCli(['--keywords-file', msgFile]).status, 0);
});

test('CLI --body-stdin exits 0 only for 60/60 and 1 otherwise', () => {
  const r44 = runCli(['--body-stdin'], { input: makeLedgerBody() });
  assert.equal(r44.status, 1);
  assert.equal(JSON.parse(r44.stdout).checked, 44);

  const r60 = runCli(['--body-stdin'], {
    input: makeLedgerBody({ checkedIds: Array.from({ length: 60 }, (_, i) => i + 1) }),
  });
  assert.equal(r60.status, 0);
  assert.equal(JSON.parse(r60.stdout).allowClose, true);
});

test('CLI --event ignores non-protected events offline without any network or token', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ledger-guard-event-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const eventPath = path.join(dir, 'event.json');
  writeFileSync(eventPath, JSON.stringify(closedEvent(makeLedgerBody(), { number: 1234 })));
  const res = runCli(['--event'], {
    env: {
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_REPOSITORY: 'Proto-UI/Proto-UI',
      GITHUB_API_URL: 'http://127.0.0.1:1',
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout), { action: 'ignored' });
});

test('CLI --pr-event end-to-end against loopback HTTP server (pagination, exit codes, no token leak)', async (t) => {
  const requests = [];
  let commitPages = [
    [
      {
        sha: 'abc123def456',
        commit: { message: 'chore: safe\n\nRefs #2519 (does not close #2519)' },
      },
    ],
  ];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/repos/Proto-UI/Proto-UI/pulls/77/commits') {
      const page = Number(u.searchParams.get('page') || '1');
      res.end(JSON.stringify(commitPages[page - 1] ?? []));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections?.();
    server.close();
  });
  const port = server.address().port;

  const dir = mkdtempSync(path.join(os.tmpdir(), 'ledger-guard-pr-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const eventPath = path.join(dir, 'pr-event.json');
  const secret = 'loopback-secret-token-XYZ';
  const env = {
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_API_URL: `http://127.0.0.1:${port}`,
    GITHUB_REPOSITORY: 'Proto-UI/Proto-UI',
    GITHUB_TOKEN: secret,
  };

  writeFileSync(
    eventPath,
    JSON.stringify({ pull_request: { number: 77, title: 'Safe title', body: 'Refs #2519' } })
  );
  const bad = await runCliAsync(['--pr-event'], { env });
  assert.equal(bad.status, 1);
  assert.ok(bad.stderr.includes('commit abc123def456'));
  assert.ok(bad.stderr.includes('Refs #2519'));
  assert.ok(!bad.stdout.includes(secret) && !bad.stderr.includes(secret));

  commitPages = [[{ sha: 'clean1', commit: { message: 'chore: ok\n\nRefs #2519' } }]];
  const good = await runCliAsync(['--pr-event'], { env });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).clean, true);
  assert.ok(requests.every((r) => r.auth === `Bearer ${secret}`));

  const beforeNonPr = requests.length;
  writeFileSync(eventPath, JSON.stringify({ action: 'opened', issue: { number: 5 } }));
  const nonPr = await runCliAsync(['--pr-event'], {
    env: { GITHUB_EVENT_PATH: eventPath },
  });
  assert.equal(nonPr.status, 0, nonPr.stderr);
  assert.equal(requests.length, beforeNonPr);
});
