import assert from 'node:assert/strict';
import fs, { globSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter, getEventListeners } from 'node:events';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import YAML from 'yaml';
import './runtime-process-tree.test.mjs';
// Synthetic clean-source controls; these are not execution evidence.
const cleanSourceControl = (sha) => {
  const snapshot = {
    checkoutSha: sha,
    treeSha: 'b'.repeat(40),
    dirty: false,
    worktreeSha256: 'c'.repeat(64),
  };
  return { before: snapshot, after: { ...snapshot } };
};
import {
  assertNoContentDocsTests,
  createCiPlan,
  runtimeSelection,
  assertVitestReport,
  assertRuntimeGate,
  runtimeRoot,
  ciContext,
  checkoutSha,
  runtimeSlots,
  artifactName,
  assertCiGate,
  finishCiSlot,
  writeJson,
} from './runtime-ci.mjs';
import { waitForServerReadiness } from './server-readiness.mjs';
import { fileURLToPath } from 'node:url';
import { safeError, safeUrl } from './search-startup-profile.mjs';
import { generalJobPlan } from './general-check-plan.mjs';

// Synthetic complete producer controls, never execution or browser evidence.
const generalCheckControl = (job, sha, specBase = null) => {
  const steps = generalJobPlan(
    JSON.parse(readFileSync(path.join(runtimeRoot, 'package.json'), 'utf8')),
    job,
    specBase
  );
  const source = cleanSourceControl(sha);
  return {
    job,
    specBase,
    steps,
    sourceBefore: source.before,
    sourceAfter: source.after,
    sourceStable: true,
    passed: true,
    results: steps.map((step) => ({
      ...step,
      passed: true,
      exitCode: 0,
      signal: null,
      startedAt: '2026-11-23T00:00:00.000Z',
      finishedAt: '2026-11-23T00:00:01.000Z',
      logFile: `${step.id.replaceAll(':', '-')}.log`,
    })),
  };
};

import {
  BROWSER_SUITES,
  BROWSER_SHARD_COUNT,
  GENERAL_SHARD_COUNT,
  assertBrowserInventory,
  browserShards,
  discoverGeneralSuites,
  generalShards,
  selectBrowserShard,
  selectGeneralShard,
  PRODUCTION_BROWSER_SUITES,
  PRODUCTION_BROWSER_OWNERS,
  corepackInvocation,
  createRuntimeTestPlan,
  READY_ROUTES,
} from './runtime-test-plan.mjs';
import {
  observeReadinessFailures,
  observeRuntimeServer,
  runtimeServerSnapshot,
} from './runtime-server-diagnostics.mjs';

describe('native-link browser evidence mutation controls (no browser or server)', () => {
  // Execute the exact pure function imported by the browser suite. Compilation
  // and VM evaluation avoid booting Vite, a websocket, or a DOM simulator.
  const source = readFileSync(
    new URL('../../apps/www/test/docs/site-native-link-evidence.ts', import.meta.url),
    'utf8'
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  runInNewContext(compiled, { module, exports: module.exports });
  const check = module.exports.nativeLinkEvidenceIssues;
  const expected = {
    href: 'https://github.com/Proto-UI/Proto-UI',
    name: 'GitHub',
    target: '_blank',
    rel: 'noreferrer',
  };
  const fixture = () => ({
    ...expected,
    tag: 'A',
    role: null,
    nestedFocus: 0,
    centerHitIsAnchor: true,
    cornerHitIsAnchor: true,
    anchorRect: { left: 10, top: 20, right: 54, bottom: 64 },
    surfaceRect: { left: 10, top: 20, right: 54, bottom: 64 },
  });
  it('accepts a real-anchor snapshot and the explicit subpixel containment tolerance', () => {
    assert.equal(check(fixture(), expected).length, 0);
    const near = fixture();
    near.surfaceRect.right += 0.49;
    assert.equal(check(near, expected).length, 0);
  });
  for (const [name, mutate, rejected] of [
    [
      'descendant SVG center hit',
      (f) => {
        f.centerHitIsAnchor = false;
      },
      'exact hit target',
    ],
    [
      'descendant corner hit',
      (f) => {
        f.cornerHitIsAnchor = false;
      },
      'exact hit target',
    ],
    [
      'oversized visual',
      (f) => {
        f.surfaceRect.right += 3;
      },
      'outside native hit box',
    ],
    [
      'shifted visual',
      (f) => {
        f.surfaceRect.top -= 3;
      },
      'outside native hit box',
    ],
    [
      'invalid geometry',
      (f) => {
        f.surfaceRect.right = NaN;
      },
      'outside native hit box',
    ],
    [
      'wrong href',
      (f) => {
        f.href = 'https://example.invalid/';
      },
      'href mismatch',
    ],
    [
      'wrong aria name',
      (f) => {
        f.name = 'Wrong';
      },
      'name mismatch',
    ],
    [
      'fake button role',
      (f) => {
        f.role = 'button';
      },
      'unexpected role',
    ],
    [
      'non-anchor root',
      (f) => {
        f.tag = 'DIV';
      },
      'native anchor tag',
    ],
    [
      'nested focus owner',
      (f) => {
        f.nestedFocus = 1;
      },
      'nested focus owner',
    ],
    [
      'lost new-tab target',
      (f) => {
        f.target = null;
      },
      'target mismatch',
    ],
    [
      'lost rel',
      (f) => {
        f.rel = null;
      },
      'rel mismatch',
    ],
  ]) {
    it(`rejects ${name}`, () => {
      const actual = fixture();
      mutate(actual);
      assert.ok(check(actual, expected).some((issue) => issue.includes(rejected)));
    });
  }
});

it('registers every discovered browser suite exactly once in its explicit browser phase', () => {
  // Mirror the runtime Vitest include roots, retaining newly added browser suites.
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const discovered = globSync(
    [
      'packages/**/*.browser.test.ts',
      'internal/contracts/__tests__/**/*.browser.test.ts',
      'apps/**/test/**/*.browser.test.ts',
      'apps/www/src/**/*.browser.test.ts',
    ],
    { cwd: root, exclude: ['**/node_modules/**', '**/dist/**'] }
  ).map((suite) => suite.replaceAll('\\', '/'));
  assert.deepEqual(
    [...BROWSER_SUITES, ...PRODUCTION_BROWSER_SUITES].sort(),
    [...new Set(discovered)].sort()
  );
  const [general, browser] = createRuntimeTestPlan([]);
  assert.equal(browser.needsServer, true);
  assert.ok(browser.args.includes('--no-file-parallelism'));
  for (const suite of discovered) {
    assert.equal(general.args.filter((arg) => arg === suite).length, 1);
    assert.equal(general.args[general.args.indexOf(suite) - 1], '--exclude');
    assert.equal(
      browser.args.filter((arg) => arg === suite).length,
      PRODUCTION_BROWSER_SUITES.includes(suite) ? 0 : 1
    );
  }
});

it('excludes the Liquid candidate producer from the general and shared-dev phases', () => {
  const suite = 'apps/www/test/docs/library-liquid-card-producer.browser.test.ts';
  assert.ok(PRODUCTION_BROWSER_SUITES.includes(suite));
  assert.ok(!BROWSER_SUITES.includes(suite));
  const plan = createRuntimeTestPlan([]);
  assert.ok(plan[0].args.includes(suite));
  assert.equal(plan[0].args[plan[0].args.indexOf(suite) - 1], '--exclude');
  assert.ok(!plan[1].args.includes(suite));
  // An accidental registration in both buckets fails closed rather than running it twice.
  assert.throws(
    () =>
      assertBrowserInventory(
        [...BROWSER_SUITES, ...PRODUCTION_BROWSER_SUITES],
        [...BROWSER_SUITES, suite],
        PRODUCTION_BROWSER_SUITES
      ),
    /Duplicate browser suite registration/
  );
});

describe('runtime test plan', () => {
  it('warms both Table locales before shared-server browser navigation', () => {
    for (const route of ['/en/ui-libraries/base/table/', '/zh-cn/ui-libraries/base/table/']) {
      assert.ok(READY_ROUTES.includes(route), `Missing readiness route: ${route}`);
    }
  });
  it('runs both Table browser suites in the sequential shared-server bucket', () => {
    for (const suite of [
      'apps/www/test/docs/demo-base-table.browser.test.ts',
      'apps/www/test/docs/table-react19.browser.test.ts',
    ])
      assert.ok(BROWSER_SUITES.includes(suite), suite);
  });
  it('keeps forwarded Vitest arguments out of the Windows command shell', () => {
    const source = fs.readFileSync(new URL('./run-runtime-tests.mjs', import.meta.url), 'utf8');
    const runVitest = source.match(/async function runVitest[\s\S]*?\n\}\n/u)?.[0] ?? '';
    assert.match(runVitest, /spawn\(process\.execPath,[\s\S]*?shell: false/u);
    assert.doesNotMatch(runVitest, /shell:\s*process\.platform/u);
  });

  it('keeps the direct Node and Astro child out of the Windows command shell', () => {
    const source = fs.readFileSync(new URL('./run-runtime-tests.mjs', import.meta.url), 'utf8');
    const startServer = source.match(/async function startServer[\s\S]*?\n\}\n/u)?.[0] ?? '';
    assert.match(startServer, /spawn\(\s*process\.execPath,\s*\[astroCli,[\s\S]*?shell: false/u);
    assert.doesNotMatch(startServer, /shell:\s*process\.platform/u);
  });

  it('launches the Windows Corepack shim through a shell', () => {
    assert.deepEqual(corepackInvocation('win32'), {
      executable: 'corepack.cmd',
      shell: true,
    });
    assert.deepEqual(corepackInvocation('linux'), {
      executable: 'corepack',
      shell: false,
    });
  });

  it('classifies every website browser suite into the shared-server phase', () => {
    const scan = (directory) =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory()
          ? ['node_modules', 'dist', '.astro'].includes(entry.name) ||
            entry.name.startsWith('dist.')
            ? []
            : scan(file)
          : file.endsWith('.browser.test.ts')
            ? [file.replaceAll(path.sep, '/')]
            : [];
      });
    for (const file of scan('apps/www')) {
      assert.ok(
        [...BROWSER_SUITES, ...PRODUCTION_BROWSER_SUITES].includes(file),
        `${file} must not run in the parallel unit phase`
      );
    }
  });
  it('reserves generated Pagefind evidence for the mandatory production runner', () => {
    const plan = createRuntimeTestPlan([]);
    for (const suite of PRODUCTION_BROWSER_SUITES) {
      assert.ok(plan[0].args.includes(suite));
      assert.ok(!plan[1].args.includes(suite));
      assert.ok(existsSync(PRODUCTION_BROWSER_OWNERS[suite]));
    }
  });
  it('preserves focused Vitest arguments without starting the documentation server', () => {
    assert.deepEqual(
      createRuntimeTestPlan(['--', 'packages/spec/fixtures/test/context-fixtures.test.ts']),
      [
        {
          needsServer: false,
          args: ['packages/spec/fixtures/test/context-fixtures.test.ts'],
        },
      ]
    );
  });

  it('lets an exact single browser suite use its standalone server', () => {
    const suite = BROWSER_SUITES[0];

    for (const filter of [suite, `./${suite}`, path.resolve(suite)]) {
      for (const args of [[filter], ['--reporter=dot', filter], [filter, '--reporter=dot']]) {
        assert.deepEqual(createRuntimeTestPlan(args), [
          {
            needsServer: false,
            args,
          },
        ]);
      }
    }
  });

  it('isolates browser suites behind one shared documentation server in a full run', () => {
    assert.deepEqual(createRuntimeTestPlan([]), [
      {
        needsServer: false,
        args: [
          '--minWorkers=1',
          '--maxWorkers=2',
          ...[...BROWSER_SUITES, ...PRODUCTION_BROWSER_SUITES].flatMap((suite) => [
            '--exclude',
            suite,
          ]),
        ],
      },
      {
        needsServer: true,
        // Sequential, because every suite drives the same dev server.
        args: ['--no-file-parallelism', ...BROWSER_SUITES],
      },
    ]);
  });
});

describe('shared browser server diagnostics', () => {
  it('prints the current bounded output even when the wrapper process has not exited', () => {
    const message = runtimeServerSnapshot(
      { pid: 123, exitCode: null, signalCode: null },
      'browser readiness failed',
      'old output' + 'x'.repeat(20_000) + '\n[500] /ready/'
    );
    assert.match(message, /pid=123; exitCode=null; signal=null/);
    assert.match(message, /\[500\] \/ready\/$/);
    assert.equal(message.includes('old output'), false);
    assert.equal(message.split('characters):\n')[1].length, 20_000);
  });

  it('recognizes a readiness failure across output chunks and reports it only once', () => {
    let reports = 0;
    const inspect = observeReadinessFailures(() => reports++);
    inspect(Buffer.from('normal browser output\n[browser-har'));
    assert.equal(reports, 0);
    inspect(Buffer.from('ness] readiness failed: Last readiness result: HTTP 500'));
    assert.equal(reports, 1);
    inspect(Buffer.from('\n[browser-harness] readiness failed: again'));
    assert.equal(reports, 1);
  });

  function fixture() {
    const server = new EventEmitter();
    const reports = [];
    let shuttingDown = false;
    let output = 'startup output';
    const dispose = observeRuntimeServer(server, {
      isShuttingDown: () => shuttingDown,
      readOutput: () => output,
      report: (message) => reports.push(message),
    });
    return {
      server,
      reports,
      dispose,
      shutdown: () => (shuttingDown = true),
      output: (value) => (output = value),
    };
  }

  it('reports unexpected signal exit immediately with bounded current server output', () => {
    const probe = fixture();
    probe.output('old output' + 'x'.repeat(20_000) + '\nFATAL ERROR: heap exhausted');
    probe.server.emit('exit', null, 'SIGKILL');
    assert.equal(probe.reports.length, 1);
    assert.match(probe.reports[0], /exitCode=null; signal=SIGKILL/);
    assert.match(probe.reports[0], /FATAL ERROR: heap exhausted$/);
    assert.equal(probe.reports[0].includes('old output'), false);
    assert.equal(probe.reports[0].split('characters):\n')[1].length, 20_000);
    probe.dispose();
  });

  it('reports an unexpected nonzero or clean early exit', () => {
    for (const code of [1, 0]) {
      const probe = fixture();
      probe.server.emit('exit', code, null);
      assert.equal(probe.reports.length, 1);
      assert.match(probe.reports[0], new RegExp(`exitCode=${code}; signal=null`));
      probe.dispose();
    }
  });

  it('reports error followed by exit only once', () => {
    const probe = fixture();
    probe.server.emit('error', new Error('server process error'));
    probe.server.emit('exit', 1, null);
    assert.equal(probe.reports.length, 1);
    assert.match(probe.reports[0], /error=server process error/);
    probe.dispose();
  });

  it('keeps normal completion and signal cleanup silent and removes its listeners', () => {
    for (const signal of [null, 'SIGTERM', 'SIGKILL']) {
      const probe = fixture();
      probe.shutdown();
      probe.server.emit('error', new Error('shutdown error'));
      probe.server.emit('exit', signal ? null : 0, signal);
      assert.deepEqual(probe.reports, []);
      probe.dispose();
      assert.equal(probe.server.listenerCount('exit'), 0);
      assert.equal(probe.server.listenerCount('error'), 0);
    }
  });
});

it('runs the Brutalist Spinner only in the shared sequential browser phase', () => {
  const spinner = 'apps/www/test/docs/demo-brutalist-spinner.browser.test.ts';
  const plan = createRuntimeTestPlan([]);
  assert.equal(BROWSER_SUITES.filter((suite) => suite === spinner).length, 1);
  assert.equal(plan[0].args[plan[0].args.indexOf(spinner) - 1], '--exclude');
  assert.equal(plan[1].needsServer, true);
  assert.ok(plan[1].args.includes('--no-file-parallelism'));
  assert.equal(plan[1].args.filter((suite) => suite === spinner).length, 1);
});

describe('bounded documentation readiness', () => {
  it('wires every documentation readiness owner to the same bounded helper', () => {
    const runner = readFileSync('scripts/test/run-runtime-tests.mjs', 'utf8');
    assert.match(runner, /const READY_TIMEOUT_MS = 180_000/);
    assert.match(runner, /waitForServerReadiness\(url, \{\s*timeoutMs: READY_TIMEOUT_MS/);
    for (const file of [
      'helpers/browser-harness.ts',
      'docs/demo-base-controls.browser.test.ts',
      'docs/demo-brutalist-controls.browser.test.ts',
    ]) {
      const source = readFileSync(`apps/www/test/${file}`, 'utf8');
      assert.match(source, /waitForServerReadiness\(url, \{\s*timeoutMs: 120_000/);
      assert.match(source, /\[browser-harness\] readiness failed:/);
      assert.doesNotMatch(source, /AbortSignal\.timeout\(2_000\)/);
    }
    // The process-owning runner retains its existing finally cleanup. Helper
    // tests below prove request/timer cleanup; this is only a wiring guard.
    assert.match(runner, /finally \{\s*await finalizeExit\(\)/);
  });

  it('keeps the style generation outside every browser readiness window', () => {
    const harness = readFileSync('apps/www/test/helpers/browser-harness.ts', 'utf8');
    assert.match(harness, /export function createStyleGenerationOwner\(/);
    for (const file of [
      'helpers/browser-harness.ts',
      'docs/demo-base-controls.browser.test.ts',
      'docs/demo-brutalist-controls.browser.test.ts',
    ]) {
      const source = readFileSync(`apps/www/test/${file}`, 'utf8');
      // Each browser readiness owner uses the shared generation owner, and no
      // owner folds the generation back into the dev-server spawn, so the
      // readiness budget never pays for build tooling it does not measure.
      assert.match(source, /createStyleGenerationOwner/);
      assert.match(source, /await generation\.run\(/);
      // A folded spawn must be rejected however its arguments are laid out.
      assert.doesNotMatch(source, /'apps-www',\s*'dev',/);
    }
  });

  it('runs the startup ownership suite in the general phase', () => {
    const plan = createRuntimeTestPlan([]);
    const general = plan[0];
    // The general phase excludes the browser suites instead of naming files,
    // so every configured non-browser test file is collected by that phase.
    const positional = general.args.filter(
      (argument, index) => !argument.startsWith('--') && general.args[index - 1] !== '--exclude'
    );
    assert.deepEqual(positional, [], 'The general phase must not name test files.');
    const excluded = general.args.filter(
      (argument, index) => general.args[index - 1] === '--exclude'
    );
    const suite = 'apps/www/test/docs/browser-harness-startup.test.ts';
    assert.ok(!excluded.includes(suite));
    assert.ok(existsSync(suite), 'The startup ownership suite must exist.');
    const config = readFileSync('vitest.config.ts', 'utf8');
    assert.match(config, /include:\s*\[\.\.\.RUNTIME_TEST_INCLUDES\]/);
    assert.ok(
      createCiPlan().general.includes(suite),
      'The shared inventory must collect startup ownership.'
    );
  });

  // Execute the production helper with a deterministic clock and HTTP
  // transport. No socket or browser is started by these negative controls.
  function fixture(t, replies) {
    let now = 0;
    let nextId = 0;
    const timers = new Map();
    t.mock.method(Date, 'now', () => now);
    t.mock.method(globalThis, 'setTimeout', (callback, delay = 0) => {
      const id = ++nextId;
      timers.set(id, { at: now + delay, callback });
      return id;
    });
    t.mock.method(globalThis, 'clearTimeout', (id) => timers.delete(id));
    const flush = async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    };
    const advance = async (duration) => {
      const target = now + duration;
      await flush();
      while (true) {
        const entry = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!entry) break;
        const [id, timer] = entry;
        now = timer.at;
        timers.delete(id);
        timer.callback();
        await flush();
      }
      now = target;
      await flush();
    };
    const server = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
    const requests = [];
    const active = new Set();
    const cancelledBodies = [];
    const reports = [];
    t.mock.method(globalThis, 'fetch', (_url, { signal }) => {
      const reply = replies[Math.min(requests.length, replies.length - 1)];
      const request = { signal, at: now, aborted: false };
      requests.push(request);
      active.add(request);
      return new Promise((resolve, reject) => {
        let timer;
        const cleanup = () => {
          clearTimeout(timer);
          signal.removeEventListener('abort', aborted);
          active.delete(request);
        };
        const aborted = () => {
          request.aborted = true;
          cleanup();
          reject(signal.reason);
        };
        signal.addEventListener('abort', aborted, { once: true });
        if (reply.delay !== null) {
          timer = setTimeout(() => {
            cleanup();
            if (reply.error) return reject(reply.error);
            resolve({
              ok: reply.status === 200,
              status: reply.status,
              statusText: reply.status === 200 ? 'OK' : 'Service Unavailable',
              body: {
                cancel: async () => {
                  cancelledBodies.push(reply.status);
                  if (reply.hangingBody) await new Promise(() => {});
                },
              },
            });
          }, reply.delay);
        }
      });
    });
    const run = (timeoutMs = 120_000) =>
      waitForServerReadiness('http://documentation.test/ready/', {
        timeoutMs,
        server,
        readOutput: () => 'current server output',
        report: (message) => reports.push(message),
      }).then(
        () => 'ready',
        (error) => error
      );
    const assertClean = () => {
      assert.equal(timers.size, 0, 'no deadline, transport, or retry timer remains');
      assert.equal(active.size, 0, 'no active simulated request remains');
      assert.equal(server.listenerCount('exit'), 0);
      assert.equal(server.listenerCount('error'), 0);
      for (const { signal } of requests) assert.equal(getEventListeners(signal, 'abort').length, 0);
    };
    return { advance, server, requests, cancelledBodies, reports, run, assertClean };
  }

  for (const timeoutMs of [120_000, 180_000]) {
    it(`accepts a 3.6s HTTP 200 within the unchanged ${timeoutMs}ms budget`, async (t) => {
      const f = fixture(t, [{ delay: 3_600, status: 200 }]);
      const result = f.run(timeoutMs);
      await f.advance(3_600);
      assert.equal(await result, 'ready');
      assert.equal(f.requests.length, 1);
      assert.deepEqual(f.cancelledBodies, [200]);
      assert.match(f.reports[0], /attempt=1 requestMs=3600 totalMs=3600 HTTP 200 OK/);
      f.assertClean();
    });

    it(`aborts a hanging request at exactly ${timeoutMs}ms without more requests`, async (t) => {
      const f = fixture(t, [{ delay: null }]);
      let outcome;
      const result = f.run(timeoutMs).then((value) => {
        outcome = value;
        return value;
      });
      await f.advance(timeoutMs - 1);
      assert.equal(outcome, undefined);
      await f.advance(1);
      assert.match((await result).message, /Last readiness result: TimeoutError/);
      assert.equal(f.requests[0].aborted, true);
      assert.match(f.reports[0], new RegExp(`requestMs=${timeoutMs} totalMs=${timeoutMs}`));
      f.assertClean();
      await f.advance(timeoutMs);
      assert.equal(f.requests.length, 1);
    });
  }

  it('records a slow HTTP 503 and retries without resetting the total budget', async (t) => {
    const f = fixture(t, [
      { delay: 3_600, status: 503 },
      { delay: 3_600, status: 200 },
    ]);
    const result = f.run();
    await f.advance(7_450);
    assert.equal(await result, 'ready');
    assert.deepEqual(
      f.requests.map((request) => request.at),
      [0, 3_850]
    );
    assert.deepEqual(f.cancelledBodies, [503, 200]);
    assert.match(f.reports[0], /requestMs=3600 totalMs=3600 HTTP 503 Service Unavailable/);
    assert.match(f.reports[1], /requestMs=3600 totalMs=7450 HTTP 200 OK/);
    f.assertClean();
  });

  it('bounds the final retry delay and retains the last slow HTTP status', async (t) => {
    const f = fixture(t, [{ delay: 119_950, status: 503 }]);
    const result = f.run();
    await f.advance(120_000);
    assert.match((await result).message, /HTTP 503 Service Unavailable/);
    assert.equal(f.requests.length, 1);
    assert.match(f.reports[0], /requestMs=119950 totalMs=119950 HTTP 503/);
    f.assertClean();
  });

  it('bounds repeated HTTP failures and starts no request after the deadline', async (t) => {
    const f = fixture(t, [{ delay: 0, status: 503 }]);
    const result = f.run();
    await f.advance(120_000);
    assert.match((await result).message, /HTTP 503 Service Unavailable/);
    assert.equal(f.requests.length, 480);
    assert.equal(f.reports.length, 480);
    assert.equal(f.requests.at(-1).at, 119_750);
    f.assertClean();
    await f.advance(120_000);
    assert.equal(f.requests.length, 480);
  });

  it('gives a retried hanging request only the remaining total time', async (t) => {
    const f = fixture(t, [{ delay: 119_000, status: 503 }, { delay: null }]);
    const result = f.run();
    await f.advance(120_000);
    assert.match((await result).message, /TimeoutError/);
    assert.equal(f.requests.length, 2);
    assert.equal(f.requests[1].aborted, true);
    assert.match(f.reports[1], /requestMs=750 totalMs=120000 TimeoutError/);
    f.assertClean();
  });

  it('does not accept a response arriving at the total deadline', async (t) => {
    const f = fixture(t, [{ delay: 120_000, status: 200 }]);
    const result = f.run();
    await f.advance(120_000);
    assert.match((await result).message, /Timed out waiting/);
    assert.equal(f.requests[0].aborted, true);
    assert.deepEqual(f.cancelledBodies, []);
    f.assertClean();
  });

  it('bounds a stalled response-body release instead of reporting readiness', async (t) => {
    const f = fixture(t, [{ delay: 3_600, status: 200, hangingBody: true }]);
    const result = f.run();
    await f.advance(120_000);
    assert.match((await result).message, /TimeoutError/);
    assert.deepEqual(f.cancelledBodies, [200]);
    f.assertClean();
  });

  for (const [code, signal] of [
    [1, null],
    [null, 'SIGKILL'],
    [0, null],
  ]) {
    it(`aborts pending readiness immediately on child exit ${code}/${signal}`, async (t) => {
      const f = fixture(t, [{ delay: null }]);
      const result = f.run();
      await f.advance(100);
      f.server.emit('exit', code, signal);
      await f.advance(0);
      assert.match((await result).message, /Documentation dev server exited early/);
      assert.match((await result).message, /current server output/);
      assert.equal(f.requests[0].aborted, true);
      assert.match(f.reports[0], /requestMs=100 totalMs=100/);
      f.assertClean();
    });
  }

  it('rejects an already exited child without opening a request', async (t) => {
    const f = fixture(t, [{ delay: null }]);
    f.server.exitCode = 1;
    assert.match((await f.run()).message, /exitCode=1/);
    assert.equal(f.requests.length, 0);
    f.assertClean();
  });

  it('aborts and cleans listeners on a child error during a retry delay', async (t) => {
    const f = fixture(t, [{ delay: 100, status: 503 }]);
    const result = f.run();
    await f.advance(150);
    f.server.emit('error', new Error('spawn failure'));
    await f.advance(0);
    assert.match((await result).message, /spawn failure/);
    assert.equal(f.requests.length, 1);
    f.assertClean();
  });

  it('keeps transport error causes in timed attempt diagnostics', async (t) => {
    const failure = new TypeError('fetch failed', { cause: new Error('ECONNREFUSED') });
    const f = fixture(t, [{ delay: 100, error: failure }]);
    const result = f.run(200);
    await f.advance(200);
    assert.match((await result).message, /TypeError: fetch failed; cause=Error: ECONNREFUSED/);
    assert.match(f.reports[0], /requestMs=100 totalMs=100 TypeError: fetch failed/);
    f.assertClean();
  });
});

describe('native navigation observation contracts (no browser or server)', () => {
  const browserSource = readFileSync(
    'apps/www/test/docs/site-native-links.browser.test.ts',
    'utf8'
  );
  const ast = ts.createSourceFile(
    'site-native-links.browser.test.ts',
    browserSource,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const arrows = [];
  const visit = (node) => {
    if (ts.isArrowFunction(node)) arrows.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const expression = (node) =>
    ts.transpileModule(`(${node.getText(ast)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;

  it('accepts false aria-current values without treating the current page as inactive', async () => {
    const { Window } = await import('happy-dom');
    const window = new Window();
    try {
      window.document.body.innerHTML =
        '<a data-site-link-enhanced aria-current="page"></a><a data-site-link-enhanced aria-current="false"></a><a data-site-link-enhanced></a>';
      const selector = 'a[data-site-link-enhanced]:not([aria-current="page"])';
      assert.equal(window.document.querySelectorAll(selector).length, 2);
      assert.equal(window.document.querySelector(selector).getAttribute('aria-current'), 'false');
      assert.equal(
        (browserSource.match(/:not\(\[aria-current="page"\]\):visible/g) ?? []).length,
        3
      );
      assert.doesNotMatch(browserSource, /:not\(\[aria-current\]\)/);
    } finally {
      window.happyDOM.abort();
    }
  });

  it('redacts URL-bearing errors at all CSSOM fixture diagnostic exits while preserving the failure', async () => {
    let diagnosticCatch;
    const findCatch = (node) => {
      if (
        ts.isCatchClause(node) &&
        node.getText(ast).includes('CSSOM fixture diagnostic capture failed')
      )
        diagnosticCatch = node;
      ts.forEachChild(node, findCatch);
    };
    findCatch(ast);
    assert.ok(diagnosticCatch);
    const baseUrl = 'http://127.0.0.1:4321';
    for (const url of [
      `${baseUrl}/docs/?token=secret#fragment`,
      'http://username:password@127.0.0.1:4321/docs/?token=secret#fragment',
      'ws://127.0.0.1:4321/socket?token=secret#fragment',
      'https://outside.invalid/?token=secret#fragment',
    ]) {
      const original = new Error(`navigation failed ${url}`);
      const diagnosticError = new Error(`diagnostic failed ${url}`);
      const captureError = new Error(`capture failed ${url}`);
      const logs = [];
      let evidence;
      const capture = runInNewContext(
        ts.transpileModule(`(async (error) => ${diagnosticCatch.block.getText(ast)})`, {
          compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText,
        {
          baseUrl,
          safeError,
          phase: 'precondition',
          page: { evaluate: () => Promise.reject(diagnosticError) },
          captureLinks: async (...args) => {
            evidence = args[5];
            throw captureError;
          },
          console: { error: (...args) => logs.push(args) },
        }
      );
      await assert.rejects(capture(original), (error) => error === original);
      assert.equal(evidence.error, safeError(original, baseUrl));
      assert.equal(evidence.sidebar.diagnosticError, safeError(diagnosticError, baseUrl));
      assert.equal(logs[0][1], safeError(captureError, baseUrl));
      assert.doesNotMatch(
        JSON.stringify({ evidence, logs }),
        /secret|fragment|username|password|token=/
      );
    }
  });

  it('redacts captured page URLs through the shared URL sanitizer', async () => {
    const captureFunction = ast.statements.find(
      (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'captureLinks'
    );
    assert.ok(captureFunction);
    const baseUrl = 'http://127.0.0.1:4321';
    for (const url of [
      `${baseUrl}/docs/?token=secret#fragment`,
      'http://username:password@127.0.0.1:4321/docs/?token=secret#fragment',
      'ws://127.0.0.1:4321/socket?token=secret',
      'https://outside.invalid/?token=secret',
    ]) {
      let evidence;
      const capture = runInNewContext(expression(captureFunction), {
        baseUrl,
        safeUrl,
        path,
        evidenceDirectory: '/tmp/fixture-evidence',
        evidenceSource: {},
        mkdir: async () => {},
        writeFile: async (_file, contents) => {
          evidence = JSON.parse(contents);
        },
      });
      await capture(
        {
          screenshot: async () => {},
          evaluate: async () => ({}),
          url: () => url,
          viewportSize: () => ({}),
        },
        'case',
        'shadcn',
        'wc',
        'failed'
      );
      assert.equal(evidence.url, safeUrl(url, baseUrl));
      assert.doesNotMatch(evidence.url, /secret|fragment|username|password|token=/);
    }
  });

  const focusPoll = arrows.find((node) => {
    const value = node.getText(ast);
    return (
      value.includes('const observed = await read()') &&
      value.includes('observed.focused &&') &&
      !value.includes('const baseline =')
    );
  });
  const baseline = {
    focused: false,
    visible: true,
    outline: 'black solid 2px',
    shadow: '2px 2px black',
  };
  for (const [label, sample, expected] of [
    ['unchanged current-link outline and hard shadow', { ...baseline, focused: true }, false],
    [
      'paint changed without native keyboard focus',
      { ...baseline, outline: 'white solid 3px' },
      false,
    ],
    [
      'focused paint is obscured',
      { ...baseline, focused: true, visible: false, outline: 'white solid 3px' },
      false,
    ],
    [
      'actual visible focused paint changed',
      { ...baseline, focused: true, outline: 'white solid 3px' },
      true,
    ],
  ]) {
    it(`actual focus poll ${expected ? 'accepts' : 'rejects'} ${label}`, async () => {
      assert.ok(
        focusPoll,
        'the actual browser poll retains focus, hit visibility, and paint delta'
      );
      const check = runInNewContext(expression(focusPoll), { baseline, read: async () => sample });
      assert.equal(await check(), expected);
    });
  }

  it('captures failed no-JS paint and exact homepage hit nodes before losing the evidence', () => {
    assert.match(browserSource, /focusPassed \? '' : '-failure'/);
    assert.match(
      browserSource,
      /finally \{\s*await captureLinks\([\s\S]*?observed: await read\(\)/
    );
    assert.match(browserSource, /document\.elementsFromPoint\(x, y\)\.slice\(0, 6\)/);
    assert.match(browserSource, /centerHitIsAnchor: centerHit\.isAnchor/);
    assert.match(browserSource, /cornerHitIsAnchor: cornerHit\.isAnchor/);
    assert.ok(
      browserSource.indexOf('`homepage-${family}-${runtime}-native-hit-targets`') <
        browserSource.indexOf('nativeLinkEvidenceIssues(footprint, footprint.expected)')
    );
  });

  it('uses an actual visible pointer point without locator-triggered ancestor scrolling', () => {
    const pointer = arrows.find(
      (node) =>
        node
          .getText(ast)
          .includes("throw new Error('Current article has no visible pointer target')") &&
        !node.getText(ast).includes('await current.evaluate')
    );
    assert.ok(pointer);
    const link = {
      outerHTML: '<a aria-current="page">Current article</a>',
      getBoundingClientRect: () => ({ left: 80, right: 310, top: 857, bottom: 901 }),
    };
    const check = runInNewContext(expression(pointer), {
      innerWidth: 1440,
      innerHeight: 900,
      document: { elementFromPoint: () => link },
    });
    const point = check(link);
    assert.equal(point.hitIsCurrent, true);
    assert.equal(point.y, 878.5);
    assert.ok(point.y < 900);
    assert.doesNotMatch(browserSource, /await current\.hover\(\)/);
    assert.match(browserSource, /await page\.mouse\.move\(pointer\.x, pointer\.y\)/);
  });

  it('desktop sidebar height compensates its actual sticky top offset', () => {
    const frame = readFileSync('apps/www/src/components/override/PageFrame.astro', 'utf8');
    const desktop = frame.slice(frame.indexOf('@media (min-width: 64rem)'));
    const topExtra = Number(
      desktop.match(/top:\s*calc\(var\(--header-height\)\s*\+\s*(\d+)px\)/)?.[1]
    );
    const height = desktop.match(
      /height:\s*calc\(100svh\s*-\s*var\(--header-height\)(?:\s*-\s*(\d+)px)?\)/
    );
    assert.ok(height, 'height must remain viewport-relative');
    const heightExtra = Number(height[1] ?? 0);
    for (const viewport of [900, 1000])
      for (const header of [64, 104, 112]) {
        const bottom = header + topExtra + (viewport - header - heightExtra);
        assert.equal(
          bottom,
          viewport,
          'source-derived sidebar bottom must equal the real viewport bottom'
        );
      }
  });

  it('Brutalist current no-JS links have an explicit distinct focus ring only in the fallback owner', () => {
    const css = readFileSync('apps/www/src/styles/site-library-family.css', 'utf8');
    const focus = css.match(
      /\[data-site-library-family='brutalist'\]\s*\.sidebar-pane\s*\.top-level\s*a:not\(\[data-site-link-enhanced\]\)\[aria-current='page'\]:focus-visible\s*\{([^}]+)\}/
    );
    assert.ok(focus, 'unlayered current decoration needs an equally owned focus-visible rule');
    assert.match(focus[1], /outline:\s*3px solid var\(--site-brutalist-ring\)/);
    assert.match(focus[1], /outline-offset:\s*2px/);
    assert.doesNotMatch(focus[1], /background|box-shadow/);
  });
});

describe('native navigation precondition evidence', () => {
  const source = readFileSync('apps/www/test/docs/site-native-links.browser.test.ts', 'utf8');

  it('waits for the actual option portal to close and propagates a stuck closing surface', async () => {
    const parsed = ts.createSourceFile('native.ts', source, ts.ScriptTarget.Latest, true);
    const helper = parsed.statements.find(
      (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'choose'
    );
    assert.ok(helper);
    const headerSource = readFileSync(
      new URL('../../apps/www/test/docs/site-header-browser.ts', import.meta.url),
      'utf8'
    );
    const headerParsed = ts.createSourceFile(
      'header.ts',
      headerSource,
      ts.ScriptTarget.Latest,
      true
    );
    const headerHelpers = headerParsed.statements.filter(
      (node) =>
        ts.isFunctionDeclaration(node) &&
        ['hasCommittedHeaderPreferencesDock', 'revealHeaderPreferences'].includes(node.name?.text)
    );
    assert.equal(headerHelpers.length, 2);
    const context = { result: undefined };
    runInNewContext(
      ts.transpileModule(
        `${headerHelpers.map((node) => node.getText(headerParsed).replace(/^export /, '')).join('; ')}; ${helper.getText(parsed)}; result = choose;`,
        {
          compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
        }
      ).outputText,
      context
    );
    for (const [compact, stuck] of [
      [false, false],
      [false, true],
      [true, false],
      [true, true],
    ]) {
      const order = [];
      const portal = {
        getByRole(role, options) {
          assert.equal(role, 'option');
          assert.equal(options.name, 'Web Components');
          return {
            click: async () => {
              order.push('select-current');
            },
          };
        },
        async waitFor(options) {
          assert.equal(options.state, 'hidden');
          order.push('actual-portal-hidden');
          if (stuck) throw new Error('closing surface remained visible');
        },
      };
      const trigger = {
        click: async () => {
          order.push('open');
        },
        getAttribute: async (name) => {
          assert.equal(name, 'aria-controls');
          return 'runtime-options';
        },
      };
      const preferences = {
        count: async () => (compact ? 1 : 0),
        isVisible: async () => false,
        evaluate: async (read) =>
          read({
            closest(selector) {
              assert.equal(selector, '[data-site-header-compact-context]');
              return compact ? {} : null;
            },
          }),
        async waitFor(options) {
          assert.equal(options.state, 'visible');
          order.push('preferences-visible');
        },
      };
      const menu = {
        getAttribute: async () => 'false',
        click: async () => {
          order.push('open-menu');
        },
      };
      const page = {
        async waitForFunction(predicate) {
          assert.equal(predicate.name, 'hasCommittedHeaderPreferencesDock');
          order.push('preferences-docked');
        },
        locator(selector) {
          if (selector === '[data-site-header] [data-site-header-preferences]') return preferences;
          if (selector.includes('home-menu')) return menu;
          return selector.startsWith('[id=') ? portal : trigger;
        },
      };
      const result = context.result(page, 'runtime-owner', 'Web Components');
      if (stuck) await assert.rejects(result, /closing surface remained visible/);
      else await result;
      assert.deepEqual(order, [
        ...(compact ? ['preferences-docked', 'open-menu', 'preferences-visible'] : []),
        'open',
        'select-current',
        'actual-portal-hidden',
      ]);
    }
  });
});

describe('bounded CI runtime shards (no browser or server)', () => {
  const sha = 'a'.repeat(40);
  const needs = Object.fromEntries(
    ['test-plan', 'test-general', 'test-browser'].map((job) => [job, { result: 'success' }])
  );
  const plan = createCiPlan(sha);
  const selections = [
    ...plan.generalShards.map((_, index) =>
      runtimeSelection('general', `${index + 1}/${GENERAL_SHARD_COUNT}`, plan)
    ),
    ...plan.browser.map((_, index) =>
      runtimeSelection('browser', `${index + 1}/${BROWSER_SHARD_COUNT}`, plan)
    ),
  ];
  const firstBrowserSelectionIndex = GENERAL_SHARD_COUNT;
  const report = (selection) => ({
    success: true,
    numFailedTests: 0,
    numFailedTestSuites: 0,
    numPassedTests: selection.suites.length,
    testResults: selection.suites.map((suite) => ({
      name: path.join(runtimeRoot, suite),
      status: 'passed',
      assertionResults: [{ status: 'passed', fullName: 'simulated gate control' }],
    })),
  });
  const receipts = () =>
    selections.map((selection) => ({
      ...selection,
      source: cleanSourceControl(selection.checkoutSha),
      report: report(selection),
      ...(selection.phase === 'general'
        ? { generalChecks: generalCheckControl('general', selection.checkoutSha) }
        : {}),
    }));
  it('registers standalone Neo Input once and preserves its captures in the uploaded runtime directory', () => {
    const suite = 'apps/www/test/docs/demo-brutalist-input.browser.test.ts';
    assert.equal(BROWSER_SUITES.filter((entry) => entry === suite).length, 1);
    assert.ok(READY_ROUTES.includes('/en/ui-libraries/brutalist/components/input/'));
    assert.equal(
      browserShards()
        .flat()
        .filter((entry) => entry === suite).length,
      1
    );
    const source = readFileSync(path.join(runtimeRoot, suite), 'utf8');
    assert.ok(source.includes("join(process.env.PROTO_UI_RUNTIME_EVIDENCE_DIR, 'neo-input')"));
    assert.ok(source.includes('sourceTreeSha256'));
    assert.ok(source.includes('screenshotSha256'));
    const workflow = YAML.parse(
      readFileSync(path.join(runtimeRoot, '.github/workflows/ci.yml'), 'utf8')
    );
    assert.ok(
      workflow.jobs['test-browser'].steps.some(
        (step) =>
          step.uses === 'actions/upload-artifact@v4' &&
          step.with.path === '${{ runner.temp }}/runtime-ci'
      )
    );
  });
  it('registers the homepage Button contract in development and exactly one ordinary browser shard', () => {
    const suite = 'apps/www/test/docs/homepage-button-contract.browser.test.ts';
    assertBrowserInventory();
    assert.equal(BROWSER_SUITES.filter((entry) => entry === suite).length, 1);
    assert.ok(!PRODUCTION_BROWSER_SUITES.includes(suite));
    assert.ok(READY_ROUTES.includes('/zh-cn/'));
    const [general, browser] = createRuntimeTestPlan([]);
    assert.equal(general.args[general.args.indexOf(suite) - 1], '--exclude');
    assert.equal(browser.needsServer, true);
    assert.equal(browser.args.filter((entry) => entry === suite).length, 1);
    const shards = browserShards();
    assert.equal(shards.flat().filter((entry) => entry === suite).length, 1);
    const owner = shards.findIndex((entries) => entries.includes(suite));
    assert.equal(
      selectBrowserShard(`${owner + 1}/${BROWSER_SHARD_COUNT}`).filter((entry) => entry === suite)
        .length,
      1
    );
  });
  it('keeps all development suites exactly once in deterministic nonempty bounded shards', () => {
    const shards = browserShards();
    assert.equal(shards.length, BROWSER_SHARD_COUNT);
    assert.deepEqual(shards.flat().sort(), [...BROWSER_SUITES].sort());
    assert.deepEqual(shards, browserShards([...BROWSER_SUITES].reverse()));
    assert.ok(
      shards.every(
        (suites) =>
          suites.length > 0 &&
          suites.length <= Math.ceil(BROWSER_SUITES.length / BROWSER_SHARD_COUNT)
      )
    );
    for (let index = 0; index < shards.length; index += 1) {
      const [browser] = createRuntimeTestPlan([], {
        phase: 'browser',
        shard: `${index + 1}/${shards.length}`,
      });
      assert.equal(browser.needsServer, true);
      assert.deepEqual(browser.args, ['--no-file-parallelism', ...shards[index]]);
    }
    const generalInventory = discoverGeneralSuites();
    const general = generalShards();
    assert.equal(GENERAL_SHARD_COUNT, 4);
    assert.equal(general.length, GENERAL_SHARD_COUNT);
    assert.deepEqual(general.flat().sort(), generalInventory);
    assert.equal(new Set(general.flat()).size, generalInventory.length);
    assert.deepEqual(general, generalShards([...generalInventory].reverse()));
    assert.deepEqual(general, plan.generalShards);
    const sizes = general.map((suites) => suites.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    for (let index = 0; index < general.length; index += 1) {
      assert.ok(general[index].length > 0);
      assert.deepEqual(general[index], [...general[index]].sort());
      assert.deepEqual(selectGeneralShard(`${index + 1}/${GENERAL_SHARD_COUNT}`), general[index]);
      const [runtime] = createRuntimeTestPlan([], {
        phase: 'general',
        shard: `${index + 1}/${GENERAL_SHARD_COUNT}`,
      });
      assert.equal(runtime.needsServer, false);
      assert.deepEqual(runtime.args, ['--minWorkers=1', '--maxWorkers=2', ...general[index]]);
    }
  });
  it('binds general selection to the captured plan instead of rediscovering the filesystem', () => {
    const syntheticPlan = {
      ...createCiPlan(sha),
      general: ['synthetic.test.ts'],
      generalShards: [
        ['synthetic-1.test.ts'],
        ['synthetic-2.test.ts'],
        ['synthetic-3.test.ts'],
        ['synthetic-4.test.ts'],
      ],
    };
    assert.deepEqual(runtimeSelection('general', '1/4', syntheticPlan), {
      checkoutSha: sha,
      phase: 'general',
      shard: '1/4',
      suites: ['synthetic-1.test.ts'],
    });
  });
  it('rejects newly discovered unregistered files, stale entries and duplicate ownership', () => {
    const inventory = [...BROWSER_SUITES, ...PRODUCTION_BROWSER_SUITES];
    assert.throws(
      () =>
        assertBrowserInventory([
          ...inventory,
          'apps/www/test/pending-code-surface.browser.test.ts',
        ]),
      /unregistered/
    );
    assert.throws(() => assertBrowserInventory(inventory.slice(1)), /missing=/);
    assert.throws(
      () => assertBrowserInventory(inventory, [...BROWSER_SUITES, BROWSER_SUITES[0]]),
      /Duplicate/
    );
    assert.throws(
      () =>
        assertBrowserInventory(inventory, BROWSER_SUITES, [
          ...PRODUCTION_BROWSER_SUITES,
          BROWSER_SUITES[0],
        ]),
      /Duplicate/
    );
    const added = 'apps/www/test/pending-code-surface.browser.test.ts';
    assert.doesNotThrow(() =>
      assertBrowserInventory([...inventory, added], [...BROWSER_SUITES, added])
    );
    assert.equal(
      browserShards([...BROWSER_SUITES, added])
        .flat()
        .filter((suite) => suite === added).length,
      1
    );
  });
  it('forbids test and spec files inside apps/www/src/content/docs/', (t) => {
    const tmpRoot = mkdtempSync(path.join(tmpdir(), 'pui-content-docs-test-guard-'));
    t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));
    const docsDir = path.join(tmpRoot, 'apps/www/src/content/docs/en');
    mkdirSync(docsDir, { recursive: true });
    fs.writeFileSync(path.join(docsDir, 'guide.mdx'), '# Guide\n');
    fs.writeFileSync(path.join(tmpRoot, 'apps/www/src/content/docs/demo.demo.ts'), 'export {};\n');
    assert.doesNotThrow(() => assertNoContentDocsTests(tmpRoot));

    fs.writeFileSync(path.join(docsDir, 'accidental.test.ts'), 'export {};\n');
    assert.throws(
      () => assertNoContentDocsTests(tmpRoot),
      /apps\/www\/src\/content\/docs\/en\/accidental\.test\.ts/
    );

    rmSync(path.join(docsDir, 'accidental.test.ts'));
    fs.writeFileSync(path.join(docsDir, 'accidental.spec.mjs'), 'export {};\n');
    assert.throws(
      () => assertNoContentDocsTests(tmpRoot),
      /apps\/www\/src\/content\/docs\/en\/accidental\.spec\.mjs/
    );
  });
  it('rejects empty shards, unknown phases, ambiguous filters and invalid shard selections', () => {
    for (const shard of [
      undefined,
      '',
      `0/${BROWSER_SHARD_COUNT}`,
      `${BROWSER_SHARD_COUNT + 1}/${BROWSER_SHARD_COUNT}`,
      `1/${BROWSER_SHARD_COUNT - 1}`,
      `1/${BROWSER_SHARD_COUNT + 1}`,
      '1/7',
      '1/99',
      'x/10',
    ])
      assert.throws(() => selectBrowserShard(shard), /Expected browser shard/);
    for (const shard of [undefined, '', '0/4', '5/4', '1/3', '1/5', '1/4/extra', 'x/4', '1.5/4'])
      assert.throws(() => selectGeneralShard(shard), /Expected general shard/);
    assert.throws(() => browserShards([], 10), /nonempty/);
    assert.throws(() => browserShards(['same', 'same'], 2), /unique/);
    assert.throws(() => generalShards([], GENERAL_SHARD_COUNT), /nonempty/);
    assert.throws(() => generalShards(['same', 'same'], 2), /unique/);
    for (const count of [0, -1, 1.5, Number.NaN, 3])
      assert.throws(() => generalShards(['a.test.ts', 'b.test.ts'], count), /count/);
    for (const suites of [[null], [''], ['../x.test.ts'], ['a\\b.test.ts']])
      assert.throws(() => generalShards(suites, 1), /normalized/);
    assert.throws(() => createRuntimeTestPlan([], { phase: 'typo' }), /Unknown/);
    assert.throws(() => createRuntimeTestPlan([], { phase: 'general' }), /requires a shard/);
    assert.throws(
      () => createRuntimeTestPlan([], { phase: 'general', shard: '5/4' }),
      /Expected general shard/
    );
    assert.throws(() => runtimeSelection('general', undefined, plan), /requires a shard/);
    assert.throws(() => runtimeSelection('general', '1/3', plan), /Expected general shard/);
    assert.throws(
      () => createRuntimeTestPlan(['some-filter'], { phase: 'general' }),
      /cannot be combined/
    );
  });
  it('accepts complete simulated receipts and retains explicitly authored general todo coverage', () => {
    assert.doesNotThrow(() => assertRuntimeGate(needs, plan, receipts(), sha));
    const general = report(selections[0]);
    general.testResults[0].assertionResults.push({ status: 'todo' });
    assert.doesNotThrow(() => assertVitestReport(general, selections[0]));
  });
  for (const state of ['failure', 'cancelled', 'skipped', '']) {
    for (const job of Object.keys(needs))
      it(`rejects ${state || 'unknown'} ${job} even with complete receipts`, () => {
        assert.throws(
          () => assertRuntimeGate({ ...needs, [job]: { result: state } }, plan, receipts(), sha),
          /did not succeed/
        );
      });
  }
  it('rejects missing jobs, receipts, duplicate receipts and checkout drift', () => {
    const { 'test-browser': omitted, ...missing } = needs;
    assert.throws(() => assertRuntimeGate(missing, plan, receipts(), sha));
    assert.throws(
      () => assertRuntimeGate(needs, plan, receipts().slice(1), sha),
      /exactly one receipt/
    );
    const duplicate = receipts();
    duplicate[2] = duplicate[1];
    assert.throws(() => assertRuntimeGate(needs, plan, duplicate, sha), /Missing\/duplicate/);
    const stale = receipts();
    stale[1].checkoutSha = 'b'.repeat(40);
    assert.throws(() => assertRuntimeGate(needs, plan, stale, sha), /checkout SHA/);
    assert.throws(
      () => assertRuntimeGate(needs, plan, receipts(), 'b'.repeat(40)),
      /gate checkout/
    );
  });
  for (const [label, mutate] of [
    [
      'empty job',
      (r) => {
        r.numPassedTests = 0;
        r.testResults = [];
      },
    ],
    [
      'missing suite',
      (r) => {
        r.testResults.pop();
      },
    ],
    [
      'duplicate suite',
      (r) => {
        r.testResults[1] = r.testResults[0];
      },
    ],
    [
      'empty suite',
      (r) => {
        r.testResults[0].assertionResults = [];
      },
    ],
    [
      'failed suite',
      (r) => {
        r.testResults[0].status = 'failed';
      },
    ],
    [
      'failed test',
      (r) => {
        r.numFailedTests = 1;
      },
    ],
    [
      'skipped test',
      (r) => {
        r.testResults[0].assertionResults[0].status = 'skipped';
      },
    ],
    [
      'todo browser test',
      (r) => {
        r.testResults[0].assertionResults[0].status = 'todo';
      },
    ],
    [
      'cancelled assertion',
      (r) => {
        r.testResults[0].assertionResults[0].status = 'cancelled';
      },
    ],
    [
      'false success',
      (r) => {
        r.success = false;
      },
    ],
    [
      'false count',
      (r) => {
        r.numPassedTests += 1;
      },
    ],
  ])
    it(`rejects a ${label} in an otherwise successful matrix job`, () => {
      const actual = receipts();
      mutate(actual[firstBrowserSelectionIndex].report);
      assert.throws(() => assertRuntimeGate(needs, plan, actual, sha));
    });
  it('keeps production Search outside every general/dev selection and fails altered plans', () => {
    for (const suite of PRODUCTION_BROWSER_SUITES) {
      assert.ok(!selections.some((selection) => selection.suites.includes(suite)));
      assert.ok(existsSync(PRODUCTION_BROWSER_OWNERS[suite]));
    }
    const changed = structuredClone(plan);
    changed.browser[0].pop();
    assert.throws(
      () => assertRuntimeGate(needs, changed, receipts(), sha),
      /complete current inventory/
    );
  });
  it('bounds real font setup without relaxing browser execution or failure gates', () => {
    const { jobs } = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
    const browser = jobs['test-browser'];
    assert.equal(browser['timeout-minutes'], 20);
    assert.equal(browser['continue-on-error'], undefined);
    const fontSteps = browser.steps.filter(
      (step) => step.name === 'Install real CJK fallback for typography glyph evidence'
    );
    assert.equal(fontSteps.length, 1);
    const save = browser.steps.find(
      (step) => step.name === 'Save the verified browser font package'
    );
    assert.ok(save, 'A later browser failure must not prevent retention of verified font bytes');
    // The shared helper verifies the exact package, selected face and glyphs;
    // a cache never bypasses those checks or grants more browser execution time.
    assert.deepEqual(fontSteps[0], {
      name: 'Install real CJK fallback for typography glyph evidence',
      id: 'prepare-browser-fonts',
      'timeout-minutes': 3,
      env: { FONT_EVIDENCE_DIR: '${{ runner.temp }}/runtime-ci/font-preparation' },
      run: 'bash apps/www/scripts/prepare-homepage-composition-fonts.sh',
    });
    const cache = browser.steps.find(
      (step) => step.name === 'Restore the exact browser font package only'
    );
    assert.deepEqual(cache, {
      name: 'Restore the exact browser font package only',
      id: 'browser-font-cache',
      'timeout-minutes': 1,
      uses: 'actions/cache/restore@v4',
      with: {
        path: '${{ runner.temp }}/homepage-font-cache/fonts-noto-cjk_20230817+repack1-3_all.deb',
        key: 'ubuntu24-fonts-noto-cjk-7d64b985f6fe128c99eae5610d5c047338e572bdcfb2bb09736be01b824a7f6c',
      },
    });
    assert.ok(browser.steps.indexOf(cache) < browser.steps.indexOf(fontSteps[0]));
    const run = browser.steps.find(
      (step) => step.name === 'Run the bounded shard with its own documentation server'
    );
    assert.ok(run);
    assert.ok(browser.steps.indexOf(fontSteps[0]) < browser.steps.indexOf(run));
    assert.ok(browser.steps.indexOf(run) < browser.steps.indexOf(save));
    const upload = browser.steps.find(
      (step) => step.name === 'Preserve source-bound shard selection, results and failure output'
    );
    assert.ok(upload && browser.steps.indexOf(upload) < browser.steps.indexOf(save));
    assert.deepEqual(save, {
      name: 'Save the verified browser font package',
      if: "${{ !cancelled() && steps.prepare-browser-fonts.outcome == 'success' && steps.browser-font-cache.outputs.cache-hit != 'true' }}",
      'timeout-minutes': 1,
      'continue-on-error': true,
      uses: 'actions/cache/save@v4',
      with: {
        path: cache.with.path,
        key: '${{ steps.browser-font-cache.outputs.cache-primary-key }}',
      },
    });
    assert.equal(run.if, undefined);
    assert.equal(run['continue-on-error'], undefined);
    assert.match(run.run, /^set -euo pipefail$/m);
    assert.match(
      run.run,
      /^timeout --signal=TERM --kill-after=10s 900s \\\n  node scripts\/test\/run-runtime-tests\.mjs 2>&1 \| tee /m
    );
    assert.equal(jobs.test['continue-on-error'], undefined);
  });
});

describe('CI partial-rerun receipt protocol (no browser or server)', () => {
  const sha = 'a'.repeat(40);
  const specBase = 'd'.repeat(40);
  const context = { runId: '123456', attempt: 2, eventSha: sha, checkoutSha: sha };
  const needs = Object.fromEntries(
    ['cycle-plan', 'test-plan', 'test-governance', 'test-general', 'test-browser'].map((job) => [
      job,
      { result: 'success', ...(job === 'cycle-plan' ? { outputs: { spec_base: specBase } } : {}) },
    ])
  );
  const firstBrowserReceiptIndex = 1 + GENERAL_SHARD_COUNT;
  const complete = (binding = context, attempt = 1) => {
    const plan = createCiPlan(binding.checkoutSha);
    return runtimeSlots.map((slot) => {
      const selection =
        slot === 'plan' || slot === 'governance'
          ? null
          : slot.startsWith('general-')
            ? runtimeSelection('general', slot.slice('general-'.length).replace('-of-', '/'), plan)
            : runtimeSelection('browser', slot.slice('browser-'.length).replace('-of-', '/'), plan);
      const payload = selection
        ? {
            ...selection,
            source: cleanSourceControl(selection.checkoutSha),
            ...(selection.phase === 'general'
              ? { generalChecks: generalCheckControl('general', selection.checkoutSha) }
              : {}),
            report: {
              success: true,
              numFailedTests: 0,
              numFailedTestSuites: 0,
              numPassedTests: selection.suites.length,
              testResults: selection.suites.map((suite) => ({
                name: path.join(runtimeRoot, suite),
                status: 'passed',
                assertionResults: [
                  { status: 'passed', fullName: 'simulated rerun control, not browser evidence' },
                ],
              })),
            },
          }
        : slot === 'governance'
          ? generalCheckControl('governance', binding.checkoutSha, specBase)
          : plan;
      const receipt = { schemaVersion: 1, ...binding, attempt, slot, outcome: 'success', payload };
      return { name: artifactName(receipt), receipt };
    });
  };
  it('accepts an aggregate-only rerun with all original successful slots', () => {
    assert.doesNotThrow(() => assertCiGate(needs, complete(), context));
  });
  it('requires the independent complete governance receipt and the cycle-selected spec base', () => {
    const artifacts = complete();
    assert.throws(
      () =>
        assertCiGate(
          needs,
          artifacts.filter(({ receipt }) => receipt.slot !== 'governance'),
          context
        ),
      /Missing logical slot/
    );
    for (const mutate of [
      (r) => {
        r.payload.results.pop();
      },
      (r) => {
        r.payload.results[0].exitCode = 1;
      },
      (r) => {
        r.payload.specBase = sha;
      },
      (r) => {
        r.payload.sourceBefore.dirty = true;
        r.payload.sourceAfter.dirty = true;
      },
      (r) => {
        r.payload.sourceAfter.checkoutSha = specBase;
      },
    ]) {
      const altered = complete();
      mutate(altered.find(({ receipt }) => receipt.slot === 'governance').receipt);
      assert.throws(() => assertCiGate(needs, altered, context));
    }
    const wrongCycle = structuredClone(needs);
    wrongCycle['cycle-plan'].outputs.spec_base = sha;
    assert.throws(() => assertCiGate(wrongCycle, complete(), context), /Spec base drift/);
  });
  it('rejects a green Vitest report when general preparation is missing or failed', () => {
    for (const mutate of [
      (r) => {
        delete r.payload.generalChecks;
      },
      (r) => {
        r.payload.generalChecks.results[1].exitCode = 1;
      },
      (r) => {
        r.payload.generalChecks.results.splice(1, 1);
      },
      (r) => {
        r.payload.generalChecks.sourceAfter.worktreeSha256 = 'd'.repeat(64);
      },
    ]) {
      for (const slot of runtimeSlots.filter((name) => name.startsWith('general-'))) {
        const artifacts = complete();
        mutate(artifacts.find(({ receipt }) => receipt.slot === slot).receipt);
        assert.throws(() => assertCiGate(needs, artifacts, context));
      }
    }
  });
  it('allows a successful governance-only rerun but never falls back across its later cancellation', () => {
    const artifacts = complete();
    artifacts.find(({ receipt }) => receipt.slot === 'governance').receipt.outcome = 'failure';
    const later = complete(context, 2).find(({ receipt }) => receipt.slot === 'governance');
    artifacts.push(later);
    assert.doesNotThrow(() => assertCiGate(needs, artifacts, context));
    later.receipt.outcome = 'cancelled';
    assert.throws(
      () => assertCiGate(needs, artifacts, context),
      /Latest governance attempt did not succeed/
    );
    assert.throws(
      () =>
        assertCiGate({ ...needs, 'test-governance': { result: 'cancelled' } }, complete(), context),
      /Required job test-governance did not succeed/
    );
  });
  it('accepts only the failed shard rerunning while plan/general/other shards stay at attempt one', () => {
    const artifacts = complete();
    artifacts[firstBrowserReceiptIndex].receipt.outcome = 'failure';
    artifacts[firstBrowserReceiptIndex].receipt.payload = null;
    artifacts.push(complete(context, 2)[firstBrowserReceiptIndex]);
    assert.doesNotThrow(() => assertCiGate(needs, artifacts, context));
  });
  for (const outcome of ['failure', 'cancelled', 'skipped']) {
    it(`never falls back to earlier success after a later ${outcome}`, () => {
      const artifacts = complete();
      const later = complete(context, 2)[firstBrowserReceiptIndex];
      later.receipt.outcome = outcome;
      artifacts.push(later);
      assert.throws(() => assertCiGate(needs, artifacts, context), /Latest .* did not succeed/);
    });
    it(`blocks a hard ${outcome} without a new artifact through current needs`, () => {
      assert.throws(
        () => assertCiGate({ ...needs, 'test-browser': { result: outcome } }, complete(), context),
        /Required job/
      );
    });
  }
  it('rejects a later successful slot with no report instead of accepting its older report', () => {
    const artifacts = complete();
    const later = complete(context, 2)[firstBrowserReceiptIndex];
    later.receipt.payload = null;
    artifacts.push(later);
    assert.throws(() => assertCiGate(needs, artifacts, context), /no completed evidence/);
  });
  for (const [label, mutate] of [
    [
      'wrong run',
      (r) => {
        r.runId = '999';
      },
    ],
    [
      'wrong event SHA',
      (r) => {
        r.eventSha = 'b'.repeat(40);
      },
    ],
    [
      'wrong checkout SHA',
      (r) => {
        r.checkoutSha = 'b'.repeat(40);
      },
    ],
    [
      'future attempt',
      (r) => {
        r.attempt = 3;
      },
    ],
    [
      'zero attempt',
      (r) => {
        r.attempt = 0;
      },
    ],
    [
      'fractional attempt',
      (r) => {
        r.attempt = 1.5;
      },
    ],
    [
      'string attempt',
      (r) => {
        r.attempt = '1';
      },
    ],
    [
      'unknown slot',
      (r) => {
        r.slot = `browser-99-of-${BROWSER_SHARD_COUNT}`;
      },
    ],
    [
      'empty slot',
      (r) => {
        r.slot = '';
      },
    ],
    [
      'schema drift',
      (r) => {
        r.schemaVersion = 2;
      },
    ],
    [
      'nonterminal outcome',
      (r) => {
        r.outcome = 'running';
      },
    ],
    [
      'slot payload swap',
      (r) => {
        r.payload.shard = '2/10';
      },
    ],
  ])
    it(`rejects ${label}`, () => {
      const artifacts = complete();
      mutate(artifacts[firstBrowserReceiptIndex].receipt);
      assert.throws(() => assertCiGate(needs, artifacts, context));
    });
  it('rejects duplicate same-attempt slots, missing slots, artifact-name drift and plan drift', () => {
    const artifacts = complete();
    assert.throws(
      () => assertCiGate(needs, [...artifacts, artifacts[firstBrowserReceiptIndex]], context),
      /Duplicate slot\/attempt/
    );
    assert.throws(() => assertCiGate(needs, artifacts.slice(1), context), /Missing logical slot/);
    artifacts[firstBrowserReceiptIndex].name += '-unexpected';
    assert.throws(() => assertCiGate(needs, artifacts, context), /Artifact name/);
    const planDrift = complete();
    const later = complete(context, 2)[0];
    later.receipt.payload.browser[0].pop();
    planDrift.push(later);
    assert.throws(() => assertCiGate(needs, planDrift, context), /complete current inventory/);
  });
  it('requires real checkout HEAD to equal event SHA rather than merely agreeing receipts', () => {
    const env = { GITHUB_RUN_ID: '123456', GITHUB_RUN_ATTEMPT: '2', GITHUB_SHA: sha };
    assert.deepEqual(ciContext(env, sha), context);
    assert.throws(() => ciContext(env, 'b'.repeat(40)), /Actual checkout HEAD/);
    for (const key of Object.keys(env)) assert.throws(() => ciContext({ ...env, [key]: '' }, sha));
  });
  it('binds developer receipts to their own run identifier and candidate SHA', () => {
    const env = {
      PROTO_UI_INTEGRATION_EXECUTOR: 'developer',
      PROTO_UI_INTEGRATION_RUN_ID: 'b'.repeat(32),
      GITHUB_SHA: sha,
    };
    assert.deepEqual(ciContext(env, sha), { ...context, runId: 'b'.repeat(32), attempt: 1 });
    assert.throws(() => ciContext({ ...env, GITHUB_ACTIONS: 'true' }, sha));
    assert.throws(() => ciContext({ ...env, PROTO_UI_INTEGRATION_RUN_ID: '' }, sha));
    assert.throws(() => ciContext(env, 'b'.repeat(40)), /Actual checkout HEAD/);
  });
  it('exercises actual plan, always-finalizer and aggregate CLIs across reruns and rejects corrupt artifacts', (t) => {
    const directory = mkdtempSync(path.join(tmpdir(), 'runtime-ci-cli-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const actual = { ...context, eventSha: checkoutSha(), checkoutSha: checkoutSha() };
    const env = {
      ...process.env,
      GITHUB_RUN_ID: actual.runId,
      GITHUB_RUN_ATTEMPT: '2',
      GITHUB_SHA: actual.eventSha,
      RUNTIME_CI_NEEDS: JSON.stringify(needs),
    };
    const run = (command, dir, extra = {}, status = 0) => {
      const result = spawnSync(process.execPath, ['scripts/test/runtime-ci.mjs', command, dir], {
        cwd: runtimeRoot,
        env: { ...env, ...extra },
        encoding: 'utf8',
      });
      assert.equal(result.status, status, `${command}: ${result.stdout} ${result.stderr}`);
      return result;
    };
    const materialize = (artifacts) => {
      const dir = mkdtempSync(path.join(directory, 'artifacts-'));
      for (const { name, receipt } of artifacts)
        writeJson(path.join(dir, name, 'receipt.json'), receipt);
      return dir;
    };
    const first = complete(actual);
    run('gate', materialize(first)); // attempt one all green; only aggregate rerun
    const repaired = complete(actual);
    repaired[firstBrowserReceiptIndex].receipt.outcome = 'failure';
    repaired[firstBrowserReceiptIndex].receipt.payload = null;
    repaired.push(complete(actual, 2)[firstBrowserReceiptIndex]);
    run('gate', materialize(repaired));
    const laterFailed = [...first, complete(actual, 2)[firstBrowserReceiptIndex]];
    laterFailed.at(-1).receipt.outcome = 'failure';
    run('gate', materialize(laterFailed), {}, 1);
    run('gate', materialize(first.slice(1)), {}, 1);
    run('gate', materialize(first), { GITHUB_SHA: 'b'.repeat(40) }, 1);
    run(
      'gate',
      materialize(first),
      { RUNTIME_CI_NEEDS: JSON.stringify({ ...needs, 'test-browser': { result: 'cancelled' } }) },
      1
    );
    const empty = materialize(first);
    mkdirSync(
      path.join(empty, `runtime-ci-${actual.runId}-general-1-of-${GENERAL_SHARD_COUNT}-attempt-2`)
    );
    run('gate', empty, {}, 1);
    const planDir = path.join(directory, 'producer');
    run('plan', planDir, { GITHUB_OUTPUT: path.join(directory, 'output') });
    const outputs = Object.fromEntries(
      readFileSync(path.join(directory, 'output'), 'utf8')
        .trim()
        .split('\n')
        .map((line) => {
          const separator = line.indexOf('=');
          return [line.slice(0, separator), line.slice(separator + 1)];
        })
    );
    const matrix = JSON.parse(outputs.matrix);
    const generalMatrix = JSON.parse(outputs.general_matrix);
    assert.equal(matrix.include.length, BROWSER_SHARD_COUNT);
    assert.equal(matrix.include[0].slot, `browser-1-of-${BROWSER_SHARD_COUNT}`);
    assert.equal(generalMatrix.include.length, GENERAL_SHARD_COUNT);
    assert.equal(generalMatrix.include[0].slot, `general-1-of-${GENERAL_SHARD_COUNT}`);
    run('plan', path.join(directory, 'wrong-checkout'), { GITHUB_SHA: 'b'.repeat(40) }, 1);
    run('finish', planDir, { PROTO_UI_RUNTIME_SLOT: 'plan', RUNTIME_CI_OUTCOME: 'success' });
    const finished = JSON.parse(readFileSync(path.join(planDir, 'receipt.json'), 'utf8'));
    assert.equal(finished.attempt, 2);
    assert.equal(finished.checkoutSha, actual.eventSha);
    assert.equal(finished.outcome, 'success');
    const failedDir = path.join(directory, 'failed-before-vitest');
    run('finish', failedDir, {
      PROTO_UI_RUNTIME_SLOT: `browser-1-of-${BROWSER_SHARD_COUNT}`,
      RUNTIME_CI_OUTCOME: 'failure',
    });
    const failed = JSON.parse(readFileSync(path.join(failedDir, 'receipt.json'), 'utf8'));
    assert.equal(failed.payload, null);
    assert.equal(failed.outcome, 'failure');
    run(
      'finish',
      path.join(directory, 'missing-success'),
      { PROTO_UI_RUNTIME_SLOT: 'general', RUNTIME_CI_OUTCOME: 'success' },
      1
    );
  });
  it('uses same-run separated artifacts and always writes every producer outcome without token escalation', () => {
    const workflow = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
    const { jobs } = workflow;
    const download = jobs.test.steps.find((step) => step.uses === 'actions/download-artifact@v4');
    assert.equal(download.with.pattern, 'runtime-ci-${{ github.run_id }}-*');
    assert.equal(download.with['merge-multiple'], false);
    assert.equal(download.with['github-token'], undefined);
    assert.equal(workflow.permissions, undefined);
    for (const name of ['test-plan', 'test-governance', 'test-general', 'test-browser']) {
      const finish = jobs[name].steps.find((step) => step.run?.includes('runtime-ci.mjs finish'));
      assert.equal(finish.if, 'always()');
      assert.equal(finish.env.RUNTIME_CI_OUTCOME, '${{ job.status }}');
      const upload = jobs[name].steps.find((step) => step.uses === 'actions/upload-artifact@v4');
      assert.equal(upload.if, 'always()');
      assert.equal(
        upload.with.name,
        'runtime-ci-${{ github.run_id }}-${{ env.PROTO_UI_RUNTIME_SLOT }}-attempt-${{ github.run_attempt }}'
      );
      assert.equal(jobs[name].permissions, undefined);
    }
    assert.equal(jobs['test-browser'].env.PROTO_UI_RUNTIME_SLOT, '${{ matrix.slot }}');
  });
});

// GitHub's context-availability table excludes runner from jobs.<job_id>.env.
// YAML parsing alone does not validate these platform expression boundaries.
// https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability
// This targeted source guard is not a substitute for GitHub workflow admission.
describe('CI evidence directory context availability', () => {
  for (const name of ['test-governance', 'test-general', 'test-browser']) {
    it(`${name} resolves RUNNER_TEMP only after a runner is available`, () => {
      const job = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs[name];
      for (const [key, value] of Object.entries(job.env ?? {})) {
        assert.doesNotMatch(
          String(value),
          /\$\{\{[^}]*\brunner\./,
          `${name}.env.${key} cannot use runner context`
        );
      }
      assert.equal(job.env.PROTO_UI_RUNTIME_EVIDENCE_DIR, undefined);
      const run = job.steps.find((step) =>
        step.run?.includes('mkdir -p "$PROTO_UI_RUNTIME_EVIDENCE_DIR"')
      ).run;
      const declared = run.indexOf(
        'export PROTO_UI_RUNTIME_EVIDENCE_DIR="$RUNNER_TEMP/runtime-ci"'
      );
      assert.ok(
        declared >= 0,
        'Child runtime tests require an exported runner-local evidence directory'
      );
      assert.ok(declared < run.indexOf('mkdir -p "$PROTO_UI_RUNTIME_EVIDENCE_DIR"'));
      assert.ok(declared < run.indexOf('git rev-parse HEAD'));
    });
  }
});

it('the executable runtime runner parses before any test phase starts', () => {
  const result = spawnSync(
    process.execPath,
    ['--check', path.resolve('scripts/test/run-runtime-tests.mjs')],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
});

it('excludes Liquid elevation control from general and shared-dev execution', () => {
  const suite = 'apps/www/test/docs/liquid-elevation-control.browser.test.ts';
  assert.ok(PRODUCTION_BROWSER_SUITES.includes(suite));
  assert.ok(!BROWSER_SUITES.includes(suite));
  const plan = createRuntimeTestPlan([]);
  assert.ok(!plan[1].args.includes(suite));
  assert.equal(plan[0].args[plan[0].args.indexOf(suite) - 1], '--exclude');
});

it('default and opt-in owners route every production browser suite exactly once', async () => {
  const { selectProductionBrowserShard } = await import('./run-production-browser-shard.mjs');
  const cycle = YAML.parse(readFileSync('.github/workflows/ci-production-suites.yml', 'utf8'));
  const shardIds = cycle.jobs['production-browser'].strategy.matrix.shard;
  const sharded = shardIds.flatMap((index) => selectProductionBrowserShard(index, shardIds.length));
  const searchSuite = 'apps/www/test/docs/site-search-production.browser.test.ts';
  const navigation = ['site-startup-theme', 'language-select-navigation'].map(
    (name) => `apps/www/test/docs/${name}.browser.test.ts`
  );
  const elevation = 'apps/www/test/docs/liquid-elevation-control.browser.test.ts';
  const prominentTint = 'apps/www/test/docs/demo-liquid-glass-prominent-tint.browser.test.ts';
  const optIn = '.github/workflows/ci-prominent-tint.yml';
  assert.equal(PRODUCTION_BROWSER_OWNERS[prominentTint], optIn);
  const workflow = YAML.parse(readFileSync(optIn, 'utf8'));
  assert.deepEqual(Object.keys(workflow.on), ['workflow_call', 'workflow_dispatch']);
  const testStep = workflow.jobs['prominent-tint'].steps.find((step) =>
    step.run?.includes(prominentTint)
  );
  assert.equal(testStep.env.PUI_LIQUID_GLASS_INCLUDE_WIP, '1');
  const controls = 'apps/www/test/docs/demo-liquid-glass-state-controls.browser.test.ts';
  const controlsOwner = '.github/workflows/ci-liquid-state-controls.yml';
  assert.equal(PRODUCTION_BROWSER_OWNERS[controls], controlsOwner);
  const controlsWorkflow = YAML.parse(readFileSync(controlsOwner, 'utf8'));
  assert.deepEqual(Object.keys(controlsWorkflow.on), ['workflow_dispatch']);
  const controlsJob = controlsWorkflow.jobs['state-controls'];
  const target = controlsWorkflow.on.workflow_dispatch.inputs.target;
  assert.equal(target.default, 'state-controls');
  assert.deepEqual(target.options.slice(1), workflow.on.workflow_dispatch.inputs.runtime.options);
  assert.equal(controlsJob.if, "inputs.target == '' || inputs.target == 'state-controls'");
  const tintJob = controlsWorkflow.jobs['prominent-tint'];
  assert.equal(tintJob.uses, './' + optIn);
  assert.equal(tintJob.with.runtime, '${{ inputs.target }}');
  const allowedHosts = JSON.parse(tintJob.if.match(/fromJSON\('(.+)'\)/)[1]);
  assert.deepEqual(allowedHosts, target.options.slice(1));
  assert.equal(workflow.on.workflow_call.inputs.runtime.required, true);
  assert.equal(Object.hasOwn(controlsJob.env, 'PROTO_UI_LIQUID_CONTROLS_EVIDENCE_DIR'), false);
  const [setup] = controlsJob.steps;
  assert.match(
    setup.run,
    /PROTO_UI_LIQUID_CONTROLS_EVIDENCE_DIR=\$RUNNER_TEMP\/liquid-state-controls/
  );
  assert.match(setup.run, />> "\$GITHUB_ENV"/);
  const controlStep = controlsJob.steps.find((step) => step.run?.includes(controls));
  assert.equal(controlStep.env.PUI_LIQUID_GLASS_INCLUDE_WIP, '1');
  assert.equal(controlStep.env.PROTO_UI_LIQUID_CONTROLS_BROWSER_EVIDENCE, '1');
  assert.deepEqual(
    [
      ...sharded,
      searchSuite,
      prominentTint,
      controls,
      elevation,
      ...navigation,
      'apps/www/test/docs/bootstrap-navbar.browser.test.ts',
    ].sort(),
    [...PRODUCTION_BROWSER_SUITES].sort()
  );
  assert.ok(cycle.jobs['production-browser']);
  assert.ok(cycle.jobs['production-search']);
  for (const suite of navigation)
    assert.equal(PRODUCTION_BROWSER_OWNERS[suite], '.github/workflows/ci-built-navigation.yml');
  assert.equal(
    cycle.jobs['production-built-navigation'].uses,
    './.github/workflows/ci-built-navigation.yml'
  );
  const experiment = cycle.jobs['production-liquid-elevation'];
  const build = experiment.steps.find((step) => step.name?.startsWith('Build isolated'));
  const run = experiment.steps.find((step) => step.name?.startsWith('Run six'));
  const archive = experiment.steps.find((step) => step.uses?.startsWith('actions/upload-artifact'));
  assert.ok(build.run.includes('experiments/liquid-elevation-control'));
  assert.equal(run.env.PUI_LIQUID_CONTROL_DIST, build.env.PUI_LIQUID_CONTROL_DIST);
  assert.ok(run.env.PUI_LIQUID_CONTROL_EVIDENCE_DIR.endsWith('/evidence'));
  assert.ok(run.run.includes(elevation));
  assert.ok(run.run.includes('assert.equal(report.numPassedTests, 6)'));
  assert.equal(archive.if, 'always()');
  assert.ok(archive.with.name.includes('CANDIDATE_SHA'));
  const navbar = 'apps/www/test/docs/bootstrap-navbar.browser.test.ts';
  const owner = '.github/workflows/ci-bootstrap-navbar.yml';
  assert.equal(PRODUCTION_BROWSER_OWNERS[navbar], owner);
  assert.equal(cycle.jobs['production-bootstrap-navbar'].uses, './' + owner);
  const navbarWorkflow = YAML.parse(readFileSync(owner, 'utf8'));
  const step = navbarWorkflow.jobs.navbar.steps.find((item) => item.run?.includes(navbar));
  assert.equal(step.env.PROTO_UI_BOOTSTRAP_NAVBAR_EVIDENCE, '1');
  const ci = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  assert.equal(ci.jobs['production-suites'].uses, './.github/workflows/ci-production-suites.yml');
  assert.ok(Object.values(ci.jobs).some((job) => job.needs?.includes?.('production-suites')));
});
