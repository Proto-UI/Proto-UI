import { spawnSync } from 'node:child_process';
import process from 'node:process';
import {
  corepackInvocation,
  LIQUID_ELEVATION_PRODUCTION_SUITE,
  OPT_IN_PRODUCTION_BROWSER_OWNERS,
  PRODUCTION_BOOTSTRAP_NAVBAR_SUITE,
  PRODUCTION_BROWSER_SUITES,
} from './runtime-test-plan.mjs';

const SEARCH_PRODUCTION_SUITE =
  'apps/www/src/content/docs/zh-cn/site-search-production.browser.test.ts';

export function selectProductionBrowserShard(shardIndex, shardTotal) {
  if (!Number.isInteger(shardIndex) || !Number.isInteger(shardTotal)) {
    throw new Error(`Invalid shard specification: ${shardIndex}/${shardTotal}`);
  }
  if (shardTotal < 1 || shardIndex < 1 || shardIndex > shardTotal) {
    throw new Error(`Shard index ${shardIndex} out of bounds for total ${shardTotal}`);
  }
  const suites = PRODUCTION_BROWSER_SUITES.filter((suite) => suite !== SEARCH_PRODUCTION_SUITE);
  return suites.filter(
    (suite, index) =>
      index % shardTotal === shardIndex - 1 &&
      suite !== PRODUCTION_BOOTSTRAP_NAVBAR_SUITE &&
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const { index, total } = parseShardArg(process.argv.slice(2));
  const suites = selectProductionBrowserShard(index, total);
  if (suites.length === 0) {
    console.log(`[production-browser] shard ${index}/${total}: 0 suites`);
    process.exit(0);
  }
  console.log(`[production-browser] shard ${index}/${total}: running ${suites.length} suites`);
  const { executable, shell } = corepackInvocation();
  const result = spawnSync(
    executable,
    ['pnpm@10.32.1', 'exec', 'vitest', 'run', '--no-file-parallelism', ...suites],
    { stdio: 'inherit', shell }
  );
  process.exit(result.status ?? 1);
}
