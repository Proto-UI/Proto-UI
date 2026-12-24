import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  corepackInvocation,
  LIQUID_ELEVATION_PRODUCTION_SUITE,
  OPT_IN_PRODUCTION_BROWSER_OWNERS,
  PRODUCTION_BOOTSTRAP_NAVBAR_SUITE,
  PRODUCTION_BROWSER_SUITES,
  PRODUCTION_BUILT_NAVIGATION_SUITES,
} from './runtime-test-plan.mjs';

const SEARCH_PRODUCTION_SUITE = 'apps/www/test/docs/site-search-production.browser.test.ts';
const PRODUCTION_BASE_SHARDS = 4;
const ISOLATED_PRODUCTION_SUITES = [
  'apps/www/test/docs/representative-features.browser.test.ts',
  'apps/www/test/docs/demo-liquid-glass-hover.browser.test.ts',
];
const TOGGLE_EVIDENCE_SUITE = 'apps/www/test/docs/shadcn-toggle.browser.test.ts';

export function selectProductionBrowserShard(shardIndex, shardTotal) {
  if (!Number.isInteger(shardIndex) || !Number.isInteger(shardTotal)) {
    throw new Error(`Invalid shard specification: ${shardIndex}/${shardTotal}`);
  }
  if (shardTotal < 1 || shardIndex < 1 || shardIndex > shardTotal) {
    throw new Error(`Shard index ${shardIndex} out of bounds for total ${shardTotal}`);
  }
  // Keep the existing four assignments apart from the measured long suites.
  // Additional jobs own one complete suite each, without moving other files.
  const isolatedCount = shardTotal - PRODUCTION_BASE_SHARDS;
  if (isolatedCount > 0 && isolatedCount <= ISOLATED_PRODUCTION_SUITES.length) {
    const isolated = ISOLATED_PRODUCTION_SUITES.slice(0, isolatedCount);
    if (shardIndex > PRODUCTION_BASE_SHARDS)
      return [isolated[shardIndex - PRODUCTION_BASE_SHARDS - 1]];
    return selectProductionBrowserShard(shardIndex, PRODUCTION_BASE_SHARDS).filter(
      (suite) => !isolated.includes(suite)
    );
  }
  const suites = PRODUCTION_BROWSER_SUITES.filter((suite) => suite !== SEARCH_PRODUCTION_SUITE);
  return suites.filter(
    (suite, index) =>
      index % shardTotal === shardIndex - 1 &&
      suite !== PRODUCTION_BOOTSTRAP_NAVBAR_SUITE &&
      !PRODUCTION_BUILT_NAVIGATION_SUITES.includes(suite) &&
      suite !== LIQUID_ELEVATION_PRODUCTION_SUITE &&
      !Object.hasOwn(OPT_IN_PRODUCTION_BROWSER_OWNERS, suite)
  );
}

function parseShardArg(argv) {
  const flagIndex = argv.indexOf('--shard');
  const raw = flagIndex === -1 ? '1/1' : (argv[flagIndex + 1] ?? '');
  const match = /^(\d+)\/(\d+)$/.exec(raw);
  if (!match) throw new Error(`Expected --shard <index>/<total>, got "${raw}"`);
  return { index: Number(match[1]), total: Number(match[2]) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { index, total } = parseShardArg(process.argv.slice(2));
  const suites = selectProductionBrowserShard(index, total);
  if (suites.length === 0) {
    console.log(`[production-browser] shard ${index}/${total}: 0 suites`);
    process.exit(0);
  }
  console.log(`[production-browser] shard ${index}/${total}: running ${suites.length} suites`);
  const { executable, shell } = corepackInvocation();
  const run = (files, env = process.env) =>
    spawnSync(
      executable,
      ['pnpm@10.32.1', 'exec', 'vitest', 'run', '--no-file-parallelism', ...files],
      { env, stdio: 'inherit', shell }
    ).status ?? 1;
  const toggleEvidence = process.env.PROTO_UI_PRODUCTION_FINF_TOGGLE_EVIDENCE_DIR;
  if (!toggleEvidence || !suites.includes(TOGGLE_EVIDENCE_SUITE)) process.exit(run(suites));

  // The native Toggle owns its server and its evidence; don't redirect other evidence producers.
  const toggleStatus = run([TOGGLE_EVIDENCE_SUITE], {
    ...process.env,
    PUI_FINF_FEATURE_EVIDENCE_DIR: toggleEvidence,
  });
  const remaining = suites.filter((suite) => suite !== TOGGLE_EVIDENCE_SUITE);
  const remainingStatus = remaining.length ? run(remaining) : 0;
  process.exit(toggleStatus || remainingStatus);
}
