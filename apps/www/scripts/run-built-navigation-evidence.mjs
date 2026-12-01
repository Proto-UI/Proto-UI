import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTION_BUILT_NAVIGATION_SUITES as suites } from '../../../scripts/test/runtime-test-plan.mjs';
import { waitForServerReadiness } from '../../../scripts/test/server-readiness.mjs';
import { startStrictPreview } from './search-production-preview.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const app = resolve(root, 'apps/www');
const port = 4398;
const base = `http://127.0.0.1:${port}`;
const sha = process.env.PROTO_UI_EXPECTED_HEAD_SHA;
const dir = process.env.PROTO_UI_BUILT_NAVIGATION_EVIDENCE_DIR;
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

if (!dir || !/^[a-f0-9]{40}$/.test(sha ?? '') || git('rev-parse', 'HEAD') !== sha ||
    git('status', '--porcelain')) {
  throw new Error('Built navigation evidence requires a clean exact-head checkout and a directory');
}

const startup = resolve(dir, 'startup');
const language = resolve(dir, 'language');
const report = resolve(dir, 'vitest.json');
await Promise.all([mkdir(startup, { recursive: true }), mkdir(language, { recursive: true })]);
await writeFile(resolve(dir, 'source-sha.txt'), sha + '\n');

const preview = await startStrictPreview({ root: app, port });
try {
  for (const route of ['/zh-cn/', '/en/ui-libraries/shadcn/button/']) {
    await waitForServerReadiness(base + route, { timeoutMs: 30_000, rejectRedirects: true });
  }
  await new Promise((resolveRun, reject) => {
    const child = spawn('corepack', [
      'pnpm@10.32.1', 'exec', 'vitest', 'run', '--no-file-parallelism',
      '--reporter=default', '--reporter=json', '--outputFile.json=' + report,
      ...suites,
    ], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        PROTO_UI_BROWSER_BASE_URL: base,
        PROTO_UI_EXPECTED_HEAD: sha,
        PROTO_UI_STARTUP_SUBJECT: 'candidate',
        PROTO_UI_STARTUP_EVIDENCE_DIR: startup,
        PROTO_UI_LANGUAGE_EVIDENCE_DIR: language,
      },
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolveRun();
      else reject(new Error(`Built navigation Vitest failed: exit=${code}, signal=${signal}`));
    });
  });

  const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
  const tests = await json(report);
  const startupResult = await json(resolve(startup, 'observations.json'));
  const languageSource = await json(resolve(language, 'source.json'));
  if (
    !tests.success || tests.numTotalTests !== tests.numPassedTests ||
    tests.testResults.length !== suites.length ||
    suites.some((suite) => !tests.testResults.some((run) =>
      run.name.endsWith('/' + suite) && run.assertionResults.length > 0 &&
      run.assertionResults.every((result) => result.status === 'passed')
    )) ||
    startupResult.revision !== sha || startupResult.baseline !== false ||
    !startupResult.records.length || languageSource.revision !== sha || languageSource.dirty !== ''
  ) {
    throw new Error('Built navigation evidence is incomplete or from another revision');
  }
} finally {
  await preview.stop();
}
